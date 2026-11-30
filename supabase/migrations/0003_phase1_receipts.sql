-- ============================================================================
-- ClimaGuard — Phase 1.2 receipt relayer state
--
-- WHAT THIS MIGRATION DOES
--   Creates the durable state the relayer needs before it may sign anything:
--     * `receipt_requests` — one row per idempotency key, with a unique nonce.
--     * `receipt_rate_windows` — a fixed-window rate limiter.
--     * `claim_receipt_request(...)` — atomic nonce + idempotency claim.
--     * `consume_receipt_rate_limit(...)` — atomic window increment.
--
-- SECURITY MODEL
--   * RLS is enabled on both tables and no policy is created, so anon and
--     authenticated can read nothing.
--   * Table privileges are revoked from anon/authenticated; the functions are
--     revoked from PUBLIC and granted to service_role only.
--   * The relayer is the only caller, and it authenticates as service_role.
--     The service-role key stays in the Edge Function's server-side secrets.
--   * Nonce replay protection is a UNIQUE constraint, not isolate memory.
--     Idempotency is a UNIQUE constraint, not a cache.
--
-- SAFETY
--   * One transaction; idempotent object creation.
--   * Touches no existing Phase 2/3 object.
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1. receipt_requests — durable claim + outcome for one signed request.
-- ----------------------------------------------------------------------------
create table if not exists public.receipt_requests (
  id bigint generated always as identity primary key,
  idempotency_key text not null
    constraint receipt_requests_idempotency_key_format
    check (idempotency_key ~ '^0x[0-9a-f]{64}$'),
  nonce text not null
    constraint receipt_requests_nonce_format
    check (nonce ~ '^0x[0-9a-f]{32}$'),
  -- 'submitting' is a short lease taken before the transaction is signed. A
  -- crash between signing and the hash update leaves it here on purpose: the
  -- relayer refuses to sign a second transaction for the same request.
  status text not null default 'submitting'
    constraint receipt_requests_status_valid
    check (status in ('submitting', 'submitted', 'confirmed', 'failed', 'unknown')),
  tx_hash text
    constraint receipt_requests_tx_hash_format
    check (tx_hash is null or tx_hash ~ '^0x[0-9a-f]{64}$'),
  policy_id text not null,
  policy_version integer not null,
  processor text not null
    constraint receipt_requests_processor_format
    check (processor ~ '^0x[0-9a-fA-F]{40}$'),
  circuit_id bigint not null
    constraint receipt_requests_circuit_id_positive
    check (circuit_id > 0),
  inputs text not null
    constraint receipt_requests_inputs_format
    check (inputs ~ '^0x[0-9a-fA-F]{6}$'),
  evidence_hash text not null
    constraint receipt_requests_evidence_hash_format
    check (evidence_hash ~ '^0x[0-9a-fA-F]{64}$'),
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  constraint receipt_requests_idempotency_key_unique unique (idempotency_key),
  constraint receipt_requests_nonce_unique unique (nonce)
);

create index if not exists receipt_requests_status_idx
  on public.receipt_requests (status, updated_at);

alter table public.receipt_requests enable row level security;
revoke all on public.receipt_requests from anon, authenticated;
revoke all on sequence public.receipt_requests_id_seq from anon, authenticated;

-- ----------------------------------------------------------------------------
-- 2. receipt_rate_windows — fixed-window counter.
-- ----------------------------------------------------------------------------
create table if not exists public.receipt_rate_windows (
  bucket text primary key,
  window_start timestamptz not null default now(),
  hits integer not null default 0
);

alter table public.receipt_rate_windows enable row level security;
revoke all on public.receipt_rate_windows from anon, authenticated;

-- ----------------------------------------------------------------------------
-- 3. claim_receipt_request — one atomic decision per request.
--
-- Returns exactly one row:
--   claimed                — the request was new; the caller may sign.
--   duplicate              — same idempotency key, same payload; replay the
--                            recorded status/tx_hash instead of signing again.
--   idempotency_conflict   — same key, different payload; reject.
--   replay                 — the nonce was already used; reject.
-- ----------------------------------------------------------------------------
create or replace function public.claim_receipt_request(
  p_idempotency_key text,
  p_nonce text,
  p_policy_id text,
  p_policy_version integer,
  p_processor text,
  p_circuit_id bigint,
  p_inputs text,
  p_evidence_hash text
)
returns table (outcome text, request_status text, request_tx_hash text)
language plpgsql
security definer
-- Empty, not `public`: a definer function must not let `pg_temp` (which is
-- searched first when it is not listed) or a future public object shadow
-- anything. Every relation below is schema-qualified, and pg_catalog is always
-- searched implicitly.
set search_path = ''
as $$
declare
  existing public.receipt_requests;
begin
  insert into public.receipt_requests (
    idempotency_key, nonce, status, policy_id, policy_version,
    processor, circuit_id, inputs, evidence_hash
  )
  values (
    lower(p_idempotency_key), lower(p_nonce), 'submitting', p_policy_id,
    p_policy_version, lower(p_processor), p_circuit_id, lower(p_inputs),
    lower(p_evidence_hash)
  )
  on conflict do nothing;

  if found then
    return query select 'claimed'::text, 'submitting'::text, null::text;
    return;
  end if;

  select * into existing
  from public.receipt_requests r
  where r.idempotency_key = lower(p_idempotency_key);

  if found then
    if existing.inputs <> lower(p_inputs)
       or existing.evidence_hash <> lower(p_evidence_hash)
       or existing.processor <> lower(p_processor)
       or existing.circuit_id <> p_circuit_id then
      return query select 'idempotency_conflict'::text, existing.status, existing.tx_hash;
      return;
    end if;

    return query select 'duplicate'::text, existing.status, existing.tx_hash;
    return;
  end if;

  -- The nonce exists on a different request.
  return query select 'replay'::text, 'replay'::text, null::text;
end;
$$;

-- ----------------------------------------------------------------------------
-- 4. consume_receipt_rate_limit — atomic fixed-window increment.
-- ----------------------------------------------------------------------------
create or replace function public.consume_receipt_rate_limit(
  p_bucket text,
  p_limit integer,
  p_window_seconds integer
)
returns table (allowed boolean, hits integer, window_start timestamptz)
language plpgsql
security definer
-- Empty, not `public`: a definer function must not let `pg_temp` (which is
-- searched first when it is not listed) or a future public object shadow
-- anything. Every relation below is schema-qualified, and pg_catalog is always
-- searched implicitly.
set search_path = ''
as $$
declare
  current_row public.receipt_rate_windows;
begin
  insert into public.receipt_rate_windows (bucket, window_start, hits)
  values (p_bucket, now(), 1)
  on conflict (bucket) do update
    set hits = case
          when public.receipt_rate_windows.window_start <= now() - make_interval(secs => p_window_seconds)
            then 1
          else public.receipt_rate_windows.hits + 1
        end,
        window_start = case
          when public.receipt_rate_windows.window_start <= now() - make_interval(secs => p_window_seconds)
            then now()
          else public.receipt_rate_windows.window_start
        end
  returning * into current_row;

  return query
    select current_row.hits <= p_limit, current_row.hits, current_row.window_start;
end;
$$;

-- ----------------------------------------------------------------------------
-- 5. Privileges: service_role only.
-- ----------------------------------------------------------------------------
revoke all on function public.claim_receipt_request(
  text, text, text, integer, text, bigint, text, text
) from public, anon, authenticated;
revoke all on function public.consume_receipt_rate_limit(text, integer, integer)
  from public, anon, authenticated;

grant execute on function public.claim_receipt_request(
  text, text, text, integer, text, bigint, text, text
) to service_role;
grant execute on function public.consume_receipt_rate_limit(text, integer, integer)
  to service_role;

revoke all on public.receipt_requests from service_role;
grant select, update on public.receipt_requests to service_role;
revoke all on public.receipt_rate_windows from service_role;
grant select on public.receipt_rate_windows to service_role;

commit;
