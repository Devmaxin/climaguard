-- ============================================================================
-- ClimaGuard — receipt relayer state verification (NOT EXECUTED BY CI)
--
-- WHAT THIS IS
--   A manual, repeatable check of the three properties the relayer depends on
--   and that no unit test can prove without a database:
--     1. a reused idempotency key with a different body is rejected
--     2. a reused nonce under a different key is rejected
--     3. the fixed-window rate limiter counts and denies deterministically
--
-- HOW TO RUN
--   Only after `0003_phase1_receipts.sql` has been applied to a database you
--   are allowed to write to (a local stack, or a project you own). It is wrapped
--   in `begin; … rollback;` and writes nothing permanently. It does not touch
--   production data:
--
--     psql "$DATABASE_URL" -f supabase/tests/0003_receipts_replay_check.sql
--
--   DO NOT run it against the ClimaGuard production project. The founder must
--   approve any run that is not a local stack.
--
-- CONCURRENCY (the part one session cannot show)
--   Atomicity comes from the UNIQUE constraints, not from this script. To see
--   it, run session A and hold its transaction open:
--
--     A> begin;
--     A> select * from claim_receipt_request(key, nonce, …same body…);
--     B> select * from claim_receipt_request(key, nonce, …same body…);  -- blocks
--     A> commit;
--         B now returns `duplicate` (not `claimed`), so the relayer signs once.
--
--   Repeat with a different idempotency key and the same nonce: B returns
--   `replay`.
-- ============================================================================

begin;

-- Isolated fixtures: these keys and nonces exist only inside this transaction.
do $$
declare
  key_one    constant text := '0x' || repeat('a1', 32);
  key_two    constant text := '0x' || repeat('a2', 32);
  nonce_one  constant text := '0x' || repeat('b1', 16);
  nonce_two  constant text := '0x' || repeat('b2', 16);
  evidence_a constant text := '0x' || repeat('c1', 32);
  evidence_b constant text := '0x' || repeat('c2', 32);
  processor  constant text := '0x' || repeat('11', 20);
  result     record;
begin
  -- 1. A new request is claimed exactly once.
  select * into result from claim_receipt_request(
    key_one, nonce_one, 'climaguard.wind_alert.v1', 1, processor, 1, '0x270001', evidence_a);
  if result.outcome <> 'claimed' then
    raise exception 'expected claimed, got %', result.outcome;
  end if;

  -- 2. Same key, same body: duplicate, with no hash to replay yet.
  select * into result from claim_receipt_request(
    key_one, nonce_one, 'climaguard.wind_alert.v1', 1, processor, 1, '0x270001', evidence_a);
  if result.outcome <> 'duplicate' or result.request_status <> 'submitting'
     or result.request_tx_hash is not null then
    raise exception 'expected duplicate/submitting, got %/%', result.outcome, result.request_status;
  end if;

  -- 3. Same key, different evidence: rejected as a conflict, not replayed.
  select * into result from claim_receipt_request(
    key_one, nonce_one, 'climaguard.wind_alert.v1', 1, processor, 1, '0x270001', evidence_b);
  if result.outcome <> 'idempotency_conflict' then
    raise exception 'expected idempotency_conflict, got %', result.outcome;
  end if;

  -- 4. Same nonce, different key: replay.
  select * into result from claim_receipt_request(
    key_two, nonce_one, 'climaguard.wind_alert.v1', 1, processor, 1, '0x270101', evidence_b);
  if result.outcome <> 'replay' then
    raise exception 'expected replay, got %', result.outcome;
  end if;

  -- 5. A different nonce and key is claimed normally.
  select * into result from claim_receipt_request(
    key_two, nonce_two, 'climaguard.wind_alert.v1', 1, processor, 1, '0x270101', evidence_b);
  if result.outcome <> 'claimed' then
    raise exception 'expected claimed on a fresh pair, got %', result.outcome;
  end if;

  raise notice 'receipt claim semantics: OK';
end;
$$;

-- 6. Rate limiter: three calls against a limit of two.
do $$
declare
  bucket  constant text := 'test:rate:' || gen_random_uuid()::text;
  allowed boolean;
  hits    integer;
begin
  select r.allowed, r.hits into allowed, hits
  from consume_receipt_rate_limit(bucket, 2, 60) r;
  if not allowed or hits <> 1 then raise exception 'first hit should be allowed (got %/%)', allowed, hits; end if;

  select r.allowed, r.hits into allowed, hits
  from consume_receipt_rate_limit(bucket, 2, 60) r;
  if not allowed or hits <> 2 then raise exception 'second hit should be allowed (got %/%)', allowed, hits; end if;

  select r.allowed, r.hits into allowed, hits
  from consume_receipt_rate_limit(bucket, 2, 60) r;
  if allowed or hits <> 3 then raise exception 'third hit should be denied (got %/%)', allowed, hits; end if;

  raise notice 'receipt rate window: OK';
end;
$$;

rollback;
