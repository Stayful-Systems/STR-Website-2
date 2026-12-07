-- Batch 69 checks: ad report accounts, blocks, slots and their functions. Run AFTER
-- schema.sql (by hand or by CI). One transaction, rolled back at the end.
begin;

do $$
declare
  u uuid := gen_random_uuid();
  u2 uuid := gen_random_uuid();
  l1 uuid := gen_random_uuid();
  l2 uuid := gen_random_uuid();
  l3 uuid := gen_random_uuid();
  r jsonb;
  b jsonb;
  n integer;
  i integer;
  ls uuid[] := '{}';
  lx uuid;
begin
  -- RLS on, no policies, no browser access.
  select count(*) into n from pg_class c join pg_namespace s on s.oid = c.relnamespace
   where s.nspname = 'public' and c.relrowsecurity
     and c.relname in ('ad_report_accounts', 'ad_report_blocks', 'ad_report_slots', 'ad_report_leads', 'ad_report_alerts');
  if n <> 5 then raise exception 'all 5 ad_report tables need RLS (found %)', n; end if;
  if has_table_privilege('anon', 'public.ad_report_accounts', 'select')
     or has_table_privilege('authenticated', 'public.ad_report_blocks', 'insert') then
    raise exception 'anon/authenticated must have no access';
  end if;

  insert into auth.users (id) values (u), (u2);
  insert into public.profiles (id) values (u), (u2) on conflict (id) do nothing;
  insert into public.leads (id, user_id, status) values (l1, u, 'new'), (l2, u, 'new'), (l3, u, 'new');
  insert into public.ad_report_leads (lead_id, owner_id, pack_code) values (l1, u, 'SI-1-5b-1'), (l2, u, 'SI-1-5b-1'), (l3, u, 'SI-1-5b-1');

  -- No account yet: held_off. Not an ad lead: not_ad.
  r := public.ad_report_reserve(l1);
  if r->>'result' <> 'held_off' then raise exception 'no account should be held_off, got %', r; end if;
  if (public.ad_report_reserve(gen_random_uuid()))->>'result' <> 'not_ad' then raise exception 'unknown lead should be not_ad'; end if;

  -- One slot, two leads: the first is reserved, the second is held_slots.
  insert into public.ad_report_accounts (owner_id, switched_on, state, slots_paid) values (u, true, 'active', 1);
  r := public.ad_report_reserve(l1);
  if r->>'result' <> 'reserved' then raise exception 'first reserve should be reserved, got %', r; end if;
  r := public.ad_report_reserve(l2);
  if r->>'result' <> 'held_slots' then raise exception 'second reserve should be held_slots, got %', r; end if;
  if (public.ad_report_reserve(l1))->>'result' <> 'already' then raise exception 'a running lead reserves once'; end if;

  -- A lead already charged by the funnel is refused.
  insert into public.funnel_lead_charges (lead_id, owner_id, month) values (l3, u, date_trunc('month', now())::date);
  r := public.ad_report_consume(l3);
  if r->>'result' <> 'charged_by_funnel' then raise exception 'funnel-charged lead should be refused, got %', r; end if;

  -- Consume twice: consumed, then already.
  r := public.ad_report_consume(l1);
  if r->>'result' <> 'consumed' then raise exception 'consume should be consumed, got %', r; end if;
  r := public.ad_report_consume(l1);
  if r->>'result' <> 'already' then raise exception 'second consume should be already, got %', r; end if;
  select slots_used, slots_reserved into n, i from public.ad_report_accounts where owner_id = u;
  if n <> 1 or i <> 0 then raise exception 'used/reserved wrong: % %', n, i; end if;
  -- No slot left and no reservation: no_slot, and no slot row stays.
  r := public.ad_report_consume(l2);
  if r->>'result' <> 'no_slot' then raise exception 'consume with no slot should be no_slot, got %', r; end if;
  if exists (select 1 from public.ad_report_slots where lead_id = l2) then raise exception 'a refused consume left a slot row'; end if;

  -- Block lifecycle: paid twice adds the slots once; failed marks payment_failed; paid heals.
  b := public.ad_report_block_open(u, 10, 350, 0);
  if (b->>'existing')::boolean or (b->>'block_no')::int <> 1 or (b->>'attempt')::int <> 1 then raise exception 'first block wrong: %', b; end if;
  r := public.ad_report_block_failed((b->>'block_id')::uuid, 'card_declined');
  if not (r->>'applied')::boolean or not (r->>'first_failure')::boolean then raise exception 'failure should be first, got %', r; end if;
  if (select state from public.ad_report_accounts where owner_id = u) <> 'payment_failed' then raise exception 'account should be payment_failed'; end if;
  if (select failed_at from public.ad_report_accounts where owner_id = u) is null then raise exception 'failed_at missing'; end if;
  b := public.ad_report_block_open(u, 10, 350, 0);
  if not (b->>'existing')::boolean or (b->>'attempt')::int <> 2 then raise exception 'retry should reuse the block: %', b; end if;
  if (b->>'in_flight')::boolean then raise exception 'a retry after a failure is not in flight: %', b; end if;
  -- A second open while the attempt is pending is in flight: no new attempt.
  r := public.ad_report_block_open(u, 10, 350, 0);
  if not (r->>'in_flight')::boolean or (r->>'attempt')::int <> 2 then raise exception 'second open should be in_flight, attempt 2: %', r; end if;
  -- A stale pending attempt (over 15 minutes) may start again.
  update public.ad_report_blocks set attempt_started_at = now() - interval '16 minutes' where id = (b->>'block_id')::uuid;
  r := public.ad_report_block_open(u, 10, 350, 0);
  if (r->>'in_flight')::boolean or (r->>'attempt')::int <> 3 then raise exception 'a stale attempt should restart as attempt 3: %', r; end if;
  b := r;
  r := public.ad_report_block_paid((b->>'block_id')::uuid, 'pi_1');
  if not (r->>'applied')::boolean then raise exception 'paid should apply'; end if;
  r := public.ad_report_block_paid((b->>'block_id')::uuid, 'pi_1');
  if (r->>'applied')::boolean then raise exception 'paid twice must not apply twice'; end if;
  select slots_paid into n from public.ad_report_accounts where owner_id = u;
  if n <> 11 then raise exception 'slots_paid should be 11, got %', n; end if;
  if (select state from public.ad_report_accounts where owner_id = u) <> 'active' then raise exception 'paid should return to active'; end if;
  -- A decline of a paid block does nothing.
  r := public.ad_report_block_failed((b->>'block_id')::uuid, 'late');
  if (r->>'applied')::boolean then raise exception 'a paid block cannot fail'; end if;

  -- Recharge: 10 slots from a fresh account, the 8th consume is recharge_due; block_open then stays one block.
  insert into public.ad_report_accounts (owner_id, switched_on, state, slots_paid) values (u2, true, 'active', 10);
  for i in 1..9 loop
    lx := gen_random_uuid();
    insert into public.leads (id, user_id, status) values (lx, u2, 'new');
    insert into public.ad_report_leads (lead_id, owner_id, pack_code) values (lx, u2, 'SI-2-5b-1');
    ls := ls || lx;
  end loop;
  for i in 1..9 loop
    r := public.ad_report_reserve(ls[i]);
    if r->>'result' <> 'reserved' then raise exception 'reserve % got %', i, r; end if;
    r := public.ad_report_consume(ls[i]);
    if i < 8 and (r->>'recharge_due')::boolean then raise exception 'consume % must not be recharge_due', i; end if;
    if i = 8 then
      if not (r->>'recharge_due')::boolean then raise exception '8th consume must be recharge_due, got %', r; end if;
      b := public.ad_report_block_open(u2, 10, 350, 0);
      if (b->>'existing')::boolean then raise exception 'first block of u2 is new'; end if;
    end if;
    if i = 9 then
      if (r->>'recharge_due')::boolean then raise exception 'recharge_due must stop once a block is open'; end if;
      b := public.ad_report_block_open(u2, 10, 350, 0);
      if not (b->>'existing')::boolean or not (b->>'in_flight')::boolean then raise exception 'a second open must return the existing block in flight'; end if;
    end if;
  end loop;
  select count(*) into n from public.ad_report_blocks where owner_id = u2;
  if n <> 1 then raise exception 'u2 must have exactly one block, got %', n; end if;

  -- Release gives the reservation back.
  update public.ad_report_accounts set slots_paid = 20 where owner_id = u2;
  lx := gen_random_uuid();
  insert into public.leads (id, user_id, status) values (lx, u2, 'new');
  insert into public.ad_report_leads (lead_id, owner_id, pack_code) values (lx, u2, 'SI-2-5b-1');
  perform public.ad_report_reserve(lx);
  perform public.ad_report_release(lx, 'unavailable', 'no_data');
  select slots_reserved into n from public.ad_report_accounts where owner_id = u2;
  if n <> 0 then raise exception 'release should free the reservation, got %', n; end if;
  if (select state from public.ad_report_leads where lead_id = lx) <> 'unavailable' then raise exception 'lead should be unavailable'; end if;

  -- Daily cap: with a cap of 2, the third reserve in one UK day is held_cap.
  update public.billing_settings set value = '2'::jsonb where key = 'ad_report_daily_cap';
  update public.ad_report_accounts set slots_paid = 50, slots_used = 0, slots_reserved = 0 where owner_id = u2;
  update public.ad_report_leads set state = 'held', started_at = null where owner_id = u2;
  for i in 1..3 loop
    r := public.ad_report_reserve(ls[i]);
    if i < 3 and r->>'result' <> 'reserved' then raise exception 'cap reserve % got %', i, r; end if;
    if i = 3 and r->>'result' <> 'held_cap' then raise exception 'third reserve should be held_cap, got %', r; end if;
  end loop;

  -- Stale run recovery: ls[1] and ls[2] are running (cap 2, both reserved). One stuck for 11 minutes goes back to held.
  select slots_reserved into n from public.ad_report_accounts where owner_id = u2;
  if n <> 2 then raise exception 'two reservations expected before recovery, got %', n; end if;
  update public.ad_report_leads set started_at = now() - interval '11 minutes' where lead_id = ls[1];
  if public.ad_report_recover_stale(10) <> 1 then raise exception 'one stale run should be recovered'; end if;
  if (select state from public.ad_report_leads where lead_id = ls[1]) <> 'held'
     or (select started_at from public.ad_report_leads where lead_id = ls[1]) is not null
     or (select reason from public.ad_report_leads where lead_id = ls[1]) <> 'stale_run' then
    raise exception 'a recovered lead must be held, started_at null, reason stale_run';
  end if;
  select slots_reserved into n from public.ad_report_accounts where owner_id = u2;
  if n <> 1 then raise exception 'recovery must give one reservation back, got %', n; end if;
  if public.ad_report_recover_stale(10) <> 0 then raise exception 'recovery is idempotent'; end if;
  if (select state from public.ad_report_leads where lead_id = ls[2]) <> 'running' then raise exception 'a fresh run must be left alone'; end if;
  -- The reset lead no longer counts toward the day's cap (1 running now, cap 2): it can be reserved again.
  r := public.ad_report_reserve(ls[1]);
  if r->>'result' <> 'reserved' then raise exception 'a recovered lead should reserve again under the cap, got %', r; end if;

  -- A failure for an earlier PaymentIntent is ignored; the block's current one applies.
  b := public.ad_report_block_open(u2, 10, 350, 0);
  if b->>'payment_intent_id' is not null then raise exception 'no PaymentIntent saved yet'; end if;
  update public.ad_report_blocks set payment_intent_id = 'pi_new' where id = (b->>'block_id')::uuid;
  r := public.ad_report_block_failed((b->>'block_id')::uuid, 'card_declined', false, 'pi_old');
  if (r->>'applied')::boolean then raise exception 'a failure for an earlier PaymentIntent must be ignored'; end if;
  if (select status from public.ad_report_blocks where id = (b->>'block_id')::uuid) <> 'pending' then raise exception 'the block must stay pending'; end if;
  r := public.ad_report_block_failed((b->>'block_id')::uuid, 'card_declined', false, 'pi_new');
  if not (r->>'applied')::boolean then raise exception 'a failure for the current PaymentIntent applies'; end if;
  b := public.ad_report_block_open(u2, 10, 350, 0);
  if b->>'payment_intent_id' <> 'pi_new' then raise exception 'a retry must see the earlier PaymentIntent id, got %', b; end if;

  -- switch_on_pending defaults to false.
  if (select switch_on_pending from public.ad_report_accounts where owner_id = u2) then raise exception 'switch_on_pending defaults to false'; end if;

  -- Settings seeded.
  select count(*) into n from public.billing_settings where key in
    ('ad_report_price_pence', 'ad_report_block_size', 'ad_report_recharge_at', 'ad_report_daily_cap', 'ad_report_grace_hours');
  if n <> 5 then raise exception 'the 5 ad_report settings must be seeded'; end if;

  -- A purged lead keeps its slot and block records.
  delete from public.leads where id = l1;
  if not exists (select 1 from public.ad_report_slots where lead_id = l1) then raise exception 'slot must outlive the lead'; end if;
  if exists (select 1 from public.ad_report_leads where lead_id = l1) then raise exception 'ad_report_leads row should cascade'; end if;

  raise notice 'batch-69 ad reports smoke: ok';
end $$;

rollback;
