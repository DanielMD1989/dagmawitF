-- Decision 0111. A client added twice is merged into one: the duplicate's orders, measurements and history move to
-- the client she keeps, and the duplicate is removed. One function does it all in one transaction, so a merge is
-- never left half done.
--
-- An order that is delivered or cancelled is a record and cannot change (its notes aside), and changing an order's
-- client frees its garments from the old client's measurements. Both are right for an ordinary change, and both are
-- wrong for a merge, where the client is the same person and her measurements come with her. So the merge marks its
-- own transaction, and only those two rules read the mark. The mark is the transaction's id, set by the function
-- itself with `set_config(..., true)`: it ends with the transaction and cannot be set through the API.
--
-- Safe for the live app: it adds a function and teaches two rules about the mark; nothing changes for anything else.

create function app.merging_clients() returns boolean
language sql stable
set search_path = ''
as $$
  select coalesce(current_setting('app.merging_clients', true), '') = txid_current()::text;
$$;
-- Read by the order rules, which run as her; it only reads.
revoke all on function app.merging_clients() from public, anon;
grant execute on function app.merging_clients() to authenticated;

-- As in 20261101090000_calendar_first.sql, but a merge may give a finished order the client she keeps.
create or replace function app.orders_before_update() returns trigger
language plpgsql
set search_path = ''
as $$
declare
  today date := app.today_for(new.owner_id);
begin
  if old.status in ('delivered', 'cancelled') and new.status = old.status
     and (to_jsonb(new) - 'notes' - 'updated_at') <> (to_jsonb(old) - 'notes' - 'updated_at')
     and not (app.merging_clients()
              and (to_jsonb(new) - 'notes' - 'updated_at' - 'client_id')
                  = (to_jsonb(old) - 'notes' - 'updated_at' - 'client_id')) then
    raise exception 'a % order can only have its notes changed; reopen it first', old.status
      using errcode = '23514';
  end if;

  if new.status <> old.status then
    if not app.order_move_allowed(old.status, new.status) then
      raise exception 'an order cannot go from % to %', old.status, new.status using errcode = '23514';
    end if;

    -- Leaving a status clears what belonged to it. (What the new status needs is checked by the table.)
    if old.status = 'on_hold' then new.hold_reason := ''; end if;
    if old.status = 'cancelled' then new.cancel_reason := ''; end if;
    if old.status = 'delivered' then new.delivered_on := null; end if;

    if new.status = 'active' and new.delivery_on < today then
      raise exception 'the handover day has passed; choose a new one' using errcode = '23514';
    end if;
    if new.status = 'delivered' and new.delivered_on > today then
      raise exception 'an order cannot be delivered in the future' using errcode = '23514';
    end if;
  elsif new.status = 'active' and new.delivery_on <> old.delivery_on and new.delivery_on < today then
    raise exception 'the handover day of an active order cannot be in the past' using errcode = '23514';
  end if;

  return new;
end;
$$;

-- As in 20261026090100_orders.sql, but in a merge the measurements move with her, so the garments keep them.
create or replace function app.orders_client_changed() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if app.merging_clients() then
    return null;
  end if;
  update public.order_item set measurement_set_id = null
  where owner_id = new.owner_id and order_id = new.id and measurement_set_id is not null;
  return null;
end;
$$;

-- Merges the client `p_duplicate` into `p_keep`, both of the caller's workspace:
--  - her orders, delivered and cancelled ones too, become the kept client's;
--  - her measurements join the kept client's, every version numbered again by the day it was taken, so the latest
--    is still the last one taken;
--  - her history (measurements recorded) goes with them;
--  - the kept client keeps her name; her phone, if she had none, is the duplicate's; the duplicate's notes, unless
--    already among hers, are added under them;
--  - the duplicate is removed.
create function public.merge_client(p_duplicate uuid, p_keep uuid) returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_owner uuid := app.workspace();
  v_dup public.client;
  v_keep public.client;
begin
  if v_owner is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  if p_duplicate = p_keep then
    raise exception 'a client cannot be merged into herself' using errcode = '23514';
  end if;

  select * into v_dup from public.client c where c.owner_id = v_owner and c.id = p_duplicate for update;
  select * into v_keep from public.client c where c.owner_id = v_owner and c.id = p_keep for update;
  if v_dup.id is null or v_keep.id is null then
    raise exception 'client not found' using errcode = 'P0002';
  end if;

  perform set_config('app.merging_clients', txid_current()::text, true);

  update public.orders o set client_id = p_keep where o.owner_id = v_owner and o.client_id = p_duplicate;

  -- Out of the way first, so numbering again never meets a version already taken.
  update public.measurement_set s set version = s.version + 1000000
  where s.owner_id = v_owner and s.client_id in (p_keep, p_duplicate);
  update public.measurement_set s set client_id = p_keep, version = r.n
  from (
    select m.id, row_number() over (order by m.taken_on, m.created_at, m.version) as n
    from public.measurement_set m
    where m.owner_id = v_owner and m.client_id in (p_keep, p_duplicate)
  ) r
  where s.id = r.id;

  update public.activity_log l set client_id = p_keep where l.owner_id = v_owner and l.client_id = p_duplicate;

  update public.client c set
    phone = case when c.phone = '' then v_dup.phone else c.phone end,
    notes = left(
      case
        when v_dup.notes = '' or strpos(c.notes, v_dup.notes) > 0 then c.notes
        when c.notes = '' then v_dup.notes
        else c.notes || E'\n' || v_dup.notes
      end, 2000)
  where c.owner_id = v_owner and c.id = p_keep;

  delete from public.client c where c.owner_id = v_owner and c.id = p_duplicate;

  perform set_config('app.merging_clients', '', true);
end;
$$;
revoke all on function public.merge_client(uuid, uuid) from public, anon;
grant execute on function public.merge_client(uuid, uuid) to authenticated;

create or replace function app.schema_version() returns text
language sql immutable
set search_path = ''
as $$ select '20261114090000'::text $$;
