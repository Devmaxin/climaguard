"""ClimaGuard climate ingestion.

Downloads ECMWF IFS Open Data for the launch cities, normalises it, and
upserts it into Supabase. Runs from GitHub Actions on a schedule, authenticated
as service_role.

Design notes
------------
* The forecast cycle is *discovered* (`Client.latest`), never assumed. ECMWF
  publishes between 7 and 9 hours after initialisation and gives no
  exact-time guarantee, so the workflow is scheduled well past that window
  and this script picks whatever the newest published cycle actually is.
* Re-running the same cycle is cheap and harmless: the script checks the
  ingest log first and exits without downloading if that cycle already
  succeeded.
* Nothing is deleted until the whole cycle has been written. A failure part
  way through leaves the previous good forecast in place.
* Errors written to the log are sanitised: no keys, no auth headers, no
  credential-bearing URLs.
"""

from __future__ import annotations

import argparse
import math
import os
import re
import signal
import sys
import tempfile
import time
from datetime import datetime, timedelta, timezone
from typing import Any, Sequence

import eccodes
import numpy as np
import requests
import xarray as xr
from ecmwf.opendata import Client

from precipitation import CUMULATIVE, detect_mode, interval_totals, to_millimetres

# ---------------------------------------------------------------------------
# Scope
# ---------------------------------------------------------------------------

CITIES: dict[str, tuple[float, float]] = {
    "lagos": (6.45, 3.39),
    "metro_manila": (14.60, 120.98),
    "dhaka": (23.81, 90.41),
}

STEPS: list[int] = list(range(0, 73, 3))

SOURCE_LABEL = "ECMWF Open Data (IFS 0.25°)"
LICENCE = "CC BY 4.0"
RETENTION_RUNS = 2

# The client defaults to 500 tries with a fixed 120-second wait, which outlives
# the workflow's job timeout. Keep individual requests bounded instead. Six
# attempts ride out both a stale connection and a short upstream 503.
RETRY_TRIES = 6
RETRY_BACKOFF = (5.0, 30.0, 2.0)

# Wall-clock ceiling for one parameter download, retries included. The client
# exposes no transfer timeout, so without this a stalled socket is bounded only
# by the job timeout, which would block the workflow's concurrency queue.
DOWNLOAD_DEADLINE_SECONDS = 240

# Supabase REST retries. PostgREST occasionally answers with a transient 5xx;
# failing a fully downloaded cycle over one of those wastes the whole run.
REST_ATTEMPTS = 3
REST_BACKOFF_SECONDS = 2.0

# Sanity bounds. A value outside these means something went wrong upstream and
# the run should fail loudly instead of writing nonsense to the database.
PLAUSIBLE = {
    "temperature_2m": (-40.0, 60.0),
    "wind_speed": (0.0, 400.0),
    "wind_direction": (0.0, 360.0),
    "precipitation": (0.0, 1000.0),
    "pressure_msl": (800.0, 1100.0),
}


class IngestError(RuntimeError):
    """Raised for any condition that should abort the run."""


# ---------------------------------------------------------------------------
# Small pure helpers (unit tested indirectly through the pipeline)
# ---------------------------------------------------------------------------


def to_utc(value: datetime) -> datetime:
    return value.replace(tzinfo=timezone.utc) if value.tzinfo is None else value.astimezone(timezone.utc)


def iso(value: datetime) -> str:
    # "Z" rather than "+00:00": these strings also travel inside PostgREST
    # query parameters, where a literal "+" would be decoded as a space.
    return to_utc(value).strftime("%Y-%m-%dT%H:%M:%SZ")


def wind_direction_deg(u: float, v: float) -> float:
    """Meteorological wind direction: the bearing the wind blows *from*."""
    return (270.0 - math.degrees(math.atan2(v, u))) % 360.0


def check_plausible(variable: str, value: float) -> float:
    low, high = PLAUSIBLE[variable]
    if not math.isfinite(value):
        raise IngestError(f"{variable}: non-finite value {value!r}")
    if not (low <= value <= high):
        raise IngestError(f"{variable}: {value} outside plausible range [{low}, {high}]")
    return value


def sanitize_error(exc: BaseException) -> str:
    """Strip anything credential-shaped before an error reaches the database."""
    text = f"{type(exc).__name__}: {exc}"
    text = re.sub(r"(?i)(authorization|apikey|api_key|token|key)=\S+", r"\1=[redacted]", text)
    text = re.sub(r"(?i)bearer\s+\S+", "Bearer [redacted]", text)
    text = re.sub(r"eyJ[A-Za-z0-9_\-\.]{10,}", "[jwt]", text)
    return text[:1000]


RETRYABLE_STATUS = frozenset({429, 500, 502, 503, 504})


def request_with_retry(
    method: str, url: str, *, attempts: int = REST_ATTEMPTS, **kwargs: Any
) -> requests.Response:
    """Issue one Supabase REST call, retrying transient failures.

    Every call routed through here is idempotent — reads, the merge-duplicates
    upsert and the retention delete all reach the same end state when repeated.
    Non-retryable responses are returned for the caller to interpret.
    """
    failure: Exception | None = None
    for attempt in range(attempts):
        try:
            response = requests.request(method, url, **kwargs)
        except (requests.ConnectionError, requests.Timeout) as exc:
            failure = exc
        else:
            if response.status_code not in RETRYABLE_STATUS:
                return response
            failure = IngestError(f"{method} {url} returned {response.status_code}")
        if attempt + 1 < attempts:
            time.sleep(REST_BACKOFF_SECONDS * (2**attempt))

    raise IngestError(
        f"{method} request failed after {attempts} attempts: "
        f"{sanitize_error(failure or IngestError('no response'))}"
    )


# ---------------------------------------------------------------------------
# ECMWF retrieval
# ---------------------------------------------------------------------------


def make_client() -> Client:
    return Client(
        source="ecmwf",
        model="ifs",
        resol="0p25",
        maximum_retries=RETRY_TRIES,
        retry_after=RETRY_BACKOFF,
        use_server_retry_after=False,
    )


def discover_latest_cycle(client: Client) -> datetime:
    """Ask ECMWF for the newest published cycle without downloading data.

    `Client.latest` is documented to return the date of the most recent
    matching forecast. The call signature has varied between client releases,
    so a couple of variants are attempted before giving up.
    """
    attempts: list[dict[str, Any]] = [
        {"type": "fc", "step": STEPS[-1], "param": ["2t"]},
        {"type": "fc", "step": STEPS[-1], "param": ["2t"], "target": "latest.grib2"},
    ]

    last_error: BaseException | None = None
    for kwargs in attempts:
        try:
            result = client.latest(**kwargs)
        except TypeError as exc:  # signature mismatch between client versions
            last_error = exc
            continue

        if isinstance(result, datetime):
            return to_utc(result)
        if isinstance(result, str):
            return to_utc(datetime.fromisoformat(result.replace("Z", "+00:00")))

        last_error = IngestError(f"Client.latest returned {type(result).__name__}: {result!r}")
        break

    raise IngestError(f"could not discover the latest ECMWF cycle: {last_error}")


def _download_with_deadline(client: Client, param: str, cycle: datetime, target: str) -> None:
    """Run one retrieve under a hard wall-clock deadline.

    The client offers neither a transfer timeout nor request kwargs, so a
    stalled socket would otherwise run until the workflow job is killed.
    """
    if not hasattr(signal, "SIGALRM"):  # POSIX only; Windows dev boxes skip this
        client.retrieve(
            target=target,
            date=cycle.strftime("%Y%m%d"),
            time=cycle.hour,
            type="fc",
            step=STEPS,
            param=[param],
        )
        return

    def expire(signum: int, frame: Any) -> None:
        raise IngestError(
            f"{param}: download exceeded {DOWNLOAD_DEADLINE_SECONDS}s deadline"
        )

    previous = signal.signal(signal.SIGALRM, expire)
    signal.setitimer(signal.ITIMER_REAL, DOWNLOAD_DEADLINE_SECONDS)
    try:
        client.retrieve(
            target=target,
            date=cycle.strftime("%Y%m%d"),
            time=cycle.hour,
            type="fc",
            step=STEPS,
            param=[param],
        )
    finally:
        signal.setitimer(signal.ITIMER_REAL, 0)
        signal.signal(signal.SIGALRM, previous)


def download(client: Client, param: str, cycle: datetime, target: str) -> str:
    _download_with_deadline(client, param, cycle, target)
    return target


def open_param(path: str, short_name: str) -> xr.DataArray:
    """Open the one parameter matching a GRIB shortName.

    cfgrib names the resulting variable after the GRIB `name`, not the
    `shortName` used to filter it ("2t" decodes to a variable called "t2m"),
    so the single data variable is taken by position instead.
    """
    dataset = xr.open_dataset(
        path,
        engine="cfgrib",
        backend_kwargs={"filter_by_keys": {"shortName": short_name}, "indexpath": ""},
    )
    names = list(dataset.data_vars)
    if len(names) != 1:
        raise IngestError(f"{short_name}: expected one data variable, found {names}")
    return dataset[names[0]]


def _build_step_metadata_dict(
    messages: list[dict[str, Any]], short_name: str
) -> dict[int, dict[str, Any]]:
    """Build a step-keyed metadata dict from GRIB messages, detecting duplicates.

    Preserves the original GRIB message order in the returned dict values.
    Raises IngestError if any endStep value appears more than once.
    """
    step_metadata: dict[int, dict[str, Any]] = {}
    for message in messages:
        step = message.pop("step")
        if step in step_metadata:
            raise IngestError(
                f"{short_name}: duplicate GRIB message endStep {step}"
            )
        step_metadata[step] = message
    return step_metadata


def _select_mode_metadata(
    step_metadata: dict[int, dict[str, Any]]
) -> dict[str, Any]:
    """Select the metadata entry that determines accumulation mode.

    Original semantics preserved:
    - If all messages have startStep == 0, return the first message (cumulative).
    - Otherwise, return the first message with a non-zero startStep (interval).
    - Empty metadata: returns empty dict (caller handles interval fallback).
    """
    if not step_metadata:
        return {}

    # Check if all startStep values are 0
    start_steps = {m["GRIB_startStep"] for m in step_metadata.values()}
    if start_steps == {0}:
        # All cumulative: return first message in original GRIB order
        return next(iter(step_metadata.values()))

    # Mixed or all interval: return first message with non-zero startStep
    return next(m for m in step_metadata.values() if m["GRIB_startStep"] != 0)


def read_grib_metadata(path: str, short_name: str) -> dict[int, dict[str, Any]]:
    """Read accumulation metadata from every GRIB message for a parameter.

    cfgrib merges every step of a parameter into one array and drops the
    attributes that differ between messages, so `startStep` and `stepRange`
    are absent from the merged variable. eccodes reads each message as
    encoded, which is what the accumulation mode has to be decided from.

    Returns a dict mapping forecast step (endStep) -> GRIB metadata for that message.
    This allows associating metadata with each decoded forecast step for diagnostics.
    """
    messages: list[dict[str, Any]] = []

    with open(path, "rb") as handle:
        while True:
            gid = eccodes.codes_grib_new_from_file(handle)
            if gid is None:
                break
            try:
                if eccodes.codes_get(gid, "shortName") != short_name:
                    continue
                try:
                    end_step = eccodes.codes_get(gid, "endStep")
                    start_step = eccodes.codes_get(gid, "startStep")
                    messages.append(
                        {
                            "step": int(end_step),
                            "GRIB_stepType": eccodes.codes_get(gid, "stepType"),
                            "GRIB_startStep": start_step,
                            "GRIB_endStep": end_step,
                            "GRIB_stepRange": eccodes.codes_get(gid, "stepRange"),
                        }
                    )
                except KeyError:  # message without accumulation keys
                    continue
            finally:
                eccodes.codes_release(gid)

    if not messages:
        raise IngestError(f"{short_name}: no GRIB messages found in {path}")

    # Build dict keyed by endStep (forecast step), detecting duplicates.
    return _build_step_metadata_dict(messages, short_name)


def values_by_step(field: xr.DataArray, name: str) -> tuple[dict[int, Any], dict[str, Any]]:
    """Split a decoded parameter into per-step fields plus its GRIB metadata."""
    attrs = dict(field.attrs)

    if "step" in field.dims:
        per_step = {
            step: field.sel(step=np.timedelta64(step, "h"))
            for step in STEPS
            if np.timedelta64(step, "h") in field["step"].values
        }
    else:
        per_step = {0: field}

    if not per_step:
        raise IngestError(f"{name}: no forecast steps decoded")
    return per_step, attrs


def sample_point(field: Any, lat: float, lon: float, method: str) -> float:
    """Reduce a grid field to the value at one city coordinate."""
    longitudes = field["longitude"].values
    if longitudes.max() > 180 and lon < 0:
        lon = lon % 360

    if method == "nearest":
        picked = field.sel(latitude=lat, longitude=lon, method="nearest")
    else:
        picked = field.interp(latitude=lat, longitude=lon, method="linear")

    value = float(np.asarray(picked).ravel()[0])
    return value


# ---------------------------------------------------------------------------
# Supabase REST access
# ---------------------------------------------------------------------------


class Supabase:
    def __init__(self, url: str, key: str) -> None:
        if not url or not key:
            raise IngestError("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must both be set")
        self.base = url.rstrip("/") + "/rest/v1"
        self.headers = {
            "apikey": key,
            "Authorization": f"Bearer {key}",
            "Content-Type": "application/json",
        }

    def already_ingested(self, reference: datetime) -> bool:
        response = request_with_retry(
            "GET",
            f"{self.base}/climate_ingest_log",
            headers=self.headers,
            params={
                "select": "id",
                "status": "eq.success",
                "forecast_reference_time": f"eq.{iso(reference)}",
                "limit": "1",
            },
            timeout=30,
        )
        response.raise_for_status()
        return bool(response.json())

    def previous_reference(self, current: datetime) -> datetime | None:
        response = request_with_retry(
            "GET",
            f"{self.base}/climate_forecasts",
            headers=self.headers,
            params={
                "select": "forecast_reference_time",
                "forecast_reference_time": f"lt.{iso(current)}",
                "order": "forecast_reference_time.desc",
                "limit": "1",
            },
            timeout=30,
        )
        response.raise_for_status()
        rows = response.json()
        if not rows:
            return None
        return datetime.fromisoformat(rows[0]["forecast_reference_time"].replace("Z", "+00:00"))

    def upsert_forecasts(self, rows: Sequence[dict[str, Any]]) -> int:
        written = 0
        for start in range(0, len(rows), 500):
            batch = list(rows[start : start + 500])
            response = request_with_retry(
                "POST",
                f"{self.base}/climate_forecasts",
                headers={**self.headers, "Prefer": "resolution=merge-duplicates,return=minimal"},
                params={
                    "on_conflict": "city_key,variable,forecast_reference_time,valid_time"
                },
                json=batch,
                timeout=120,
            )
            if response.status_code >= 400:
                raise IngestError(
                    f"upsert failed ({response.status_code}): {sanitize_error(RuntimeError(response.text[:400]))}"
                )
            written += len(batch)
        return written

    def prune_older_than(self, keep: Sequence[datetime]) -> None:
        quoted = ",".join(f'"{iso(reference)}"' for reference in keep)
        response = request_with_retry(
            "DELETE",
            f"{self.base}/climate_forecasts",
            headers=self.headers,
            params={
                "city_key": f"in.({','.join(CITIES)})",
                "forecast_reference_time": f"not.in.({quoted})",
            },
            timeout=60,
        )
        if response.status_code >= 400:
            raise IngestError(
                f"retention delete failed ({response.status_code}): {response.text[:200]}"
            )

    def log(self, **row: Any) -> None:
        response = request_with_retry(
            "POST",
            f"{self.base}/climate_ingest_log",
            headers={**self.headers, "Prefer": "return=minimal"},
            json=row,
            timeout=30,
        )
        if response.status_code >= 400:
            raise IngestError(
                f"ingest log write failed ({response.status_code}): {response.text[:200]}"
            )


# ---------------------------------------------------------------------------
# Pipeline
# ---------------------------------------------------------------------------


def build_rows(cycle: datetime, dataset_dir: str, client: Client) -> list[dict[str, Any]]:
    """Download, decode, interpolate and normalise one forecast cycle."""
    fields: dict[str, tuple[dict[int, Any], dict[str, Any]]] = {}
    precipitation_step_metadata: dict[int, dict[str, Any]] = {}

    for param in ("2t", "10u", "10v", "msl", "tp"):
        path = os.path.join(dataset_dir, f"{param}.grib2")
        download(client, param, cycle, path)
        field = open_param(path, param)
        fields[param] = values_by_step(field, param)
        if param == "tp":
            precipitation_step_metadata = read_grib_metadata(path, param)

    rows: list[dict[str, Any]] = []

    def add(city: str, variable: str, unit: str, step: int, value: float, method: str) -> None:
        rows.append(
            {
                "city_key": city,
                "variable": variable,
                "value": check_plausible(variable, value),
                "unit": unit,
                "valid_time": iso(cycle + timedelta(hours=step)),
                "forecast_reference_time": iso(cycle),
                "forecast_step": step,
                "source": SOURCE_LABEL,
                "source_licence": LICENCE,
                "interpolation": method,
                "fetched_at": iso(datetime.now(tz=timezone.utc)),
            }
        )

    for city, (lat, lon) in CITIES.items():
        for step, field in sorted(fields["2t"][0].items()):
            kelvin = sample_point(field, lat, lon, "bilinear")
            add(city, "temperature_2m", "degC", step, kelvin - 273.15, "bilinear")

        for step, field in sorted(fields["msl"][0].items()):
            pascals = sample_point(field, lat, lon, "bilinear")
            add(city, "pressure_msl", "hPa", step, pascals / 100.0, "bilinear")

        u_fields = fields["10u"][0]
        v_fields = fields["10v"][0]
        for step in sorted(set(u_fields) & set(v_fields)):
            u = sample_point(u_fields[step], lat, lon, "bilinear")
            v = sample_point(v_fields[step], lat, lon, "bilinear")
            add(city, "wind_speed", "kmh", step, math.hypot(u, v) * 3.6, "bilinear")
            add(city, "wind_direction", "deg", step, wind_direction_deg(u, v), "bilinear")

        tp_fields, _ = fields["tp"]
        steps = sorted(tp_fields)
        # cfgrib decodes `tp` in metres; every downstream step is in mm.
        raw_mm = to_millimetres(
            [sample_point(tp_fields[step], lat, lon, "nearest") for step in steps]
        )
        # Select mode metadata using shared helper (preserves original semantics).
        first_meta = _select_mode_metadata(precipitation_step_metadata)
        mode = detect_mode(first_meta)
        for step, millimetres in interval_totals(
            raw_mm, steps, mode, step_metadata=precipitation_step_metadata
        ):
            add(city, "precipitation", "mm", step, millimetres, "nearest")

    check_complete(rows)
    return rows


EXPECTED_VARIABLES = frozenset(
    {"temperature_2m", "pressure_msl", "wind_speed", "wind_direction", "precipitation"}
)


def check_complete(rows: Sequence[dict[str, Any]]) -> None:
    """Refuse to write a partial cycle.

    A truncated GRIB decode yields a reduced row set that would otherwise be
    written and logged as a success. Enforced: every city carries every
    variable at every step, the instantaneous variables cover the full STEPS
    window, and precipitation keeps its one-step-shorter accumulation span.
    """
    steps: dict[str, set[int]] = {}
    present: set[tuple[str, str, int]] = set()
    for row in rows:
        steps.setdefault(row["variable"], set()).add(row["forecast_step"])
        present.add((row["city_key"], row["variable"], row["forecast_step"]))

    absent = EXPECTED_VARIABLES - set(steps)
    if absent:
        raise IngestError(f"incomplete cycle: no data for {', '.join(sorted(absent))}")

    short = [
        f"{variable} ({len(steps[variable])}/{len(STEPS)} steps)"
        for variable in sorted(EXPECTED_VARIABLES - {"precipitation"})
        if steps[variable] != set(STEPS)
    ]
    if short:
        raise IngestError(f"incomplete cycle: truncated forecast window {', '.join(short)}")

    # Precipitation is accumulated, so it legitimately covers one step fewer —
    # but exactly one, or the window is either truncated or misaligned.
    expected_precipitation_steps = len(STEPS) - 1
    if len(steps["precipitation"]) != expected_precipitation_steps:
        raise IngestError(
            f"incomplete cycle: precipitation covers only "
            f"{len(steps['precipitation'])} of {expected_precipitation_steps} expected steps"
        )

    missing = [
        f"{city}/{variable}/{step}h"
        for city in sorted(CITIES)
        for variable in sorted(EXPECTED_VARIABLES)
        for step in sorted(steps[variable])
        if (city, variable, step) not in present
    ]
    if missing:
        raise IngestError(
            f"incomplete cycle: {len(missing)} rows missing "
            f"(e.g. {', '.join(missing[:5])})"
        )


def parse_args(argv: Sequence[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Ingest ECMWF forecasts into Supabase")
    parser.add_argument(
        "--force",
        action="store_true",
        help="re-ingest even if this cycle already succeeded",
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="download and normalise without writing to Supabase",
    )
    return parser.parse_args(argv)


def main(argv: Sequence[str] | None = None) -> int:
    args = parse_args(argv)

    url = os.environ.get("SUPABASE_URL", "").strip()
    key = os.environ.get("SUPABASE_SERVICE_ROLE_KEY", "").strip()

    started_at = iso(datetime.now(tz=timezone.utc))
    db: Supabase | None = None
    cycle: datetime | None = None

    try:
        if not args.dry_run:
            db = Supabase(url, key)

        client = make_client()
        cycle = discover_latest_cycle(client)
        print(f"latest published cycle: {iso(cycle)}", flush=True)

        if db is not None and not args.force and db.already_ingested(cycle):
            print(f"cycle {iso(cycle)} already ingested — nothing to do", flush=True)
            db.log(
                started_at=started_at,
                finished_at=iso(datetime.now(tz=timezone.utc)),
                status="skipped",
                forecast_reference_time=iso(cycle),
                rows_written=0,
            )
            return 0

        with tempfile.TemporaryDirectory() as workdir:
            rows = build_rows(cycle, workdir, client)

        print(f"normalised {len(rows)} rows", flush=True)

        if db is None:
            return 0

        written = db.upsert_forecasts(rows)

        keep = [cycle]
        previous = db.previous_reference(cycle)
        if previous is None:
            # Keep both cycles or none: without a confirmed predecessor this
            # delete would clear every older cycle for the three cities.
            print("no previous cycle found — skipping retention prune", flush=True)
        else:
            keep.append(previous)
            db.prune_older_than(keep[:RETENTION_RUNS])

        db.log(
            started_at=started_at,
            finished_at=iso(datetime.now(tz=timezone.utc)),
            status="success",
            forecast_reference_time=iso(cycle),
            rows_written=written,
        )
        print(f"wrote {written} rows for cycle {iso(cycle)}", flush=True)
        return 0

    except Exception as exc:  # noqa: BLE001 - top-level guard, logged sanitised
        message = sanitize_error(exc)
        print(f"ingest failed: {message}", file=sys.stderr, flush=True)
        if db is not None:
            try:
                db.log(
                    started_at=started_at,
                    finished_at=iso(datetime.now(tz=timezone.utc)),
                    status="failed",
                    forecast_reference_time=iso(cycle) if cycle else None,
                    rows_written=0,
                    error=message,
                )
            except Exception:  # noqa: BLE001 - logging must not mask the original error
                print("could not write ingest log", file=sys.stderr, flush=True)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
