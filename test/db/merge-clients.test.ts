import { describe, expect, it } from 'vitest';
import type { PoolClient } from 'pg';
import { actAs, attempt, createUser, inTransaction } from './helpers';

// A client added twice is merged into one (decision 0111).

const one = async <T = Record<string, unknown>>(c: PoolClient, sql: string, params: unknown[] = []) =>
  (await c.query(sql, params)).rows[0] as T;

async function signedIn<T>(fn: (c: PoolClient, me: string) => Promise<T>) {
  return inTransaction(async (c) => {
    const me = await createUser(c, 'a@example.test', 'Dagmawit');
    await actAs(c, me);
    return fn(c, me);
  });
}

const client = async (c: PoolClient, name: string, phone = '', notes = '') =>
  (
    await one<{ id: string }>(
      c,
      `insert into public.client (name, phone, notes) values ($1, $2, $3) returning id`,
      [name, phone, notes],
    )
  ).id;

const order = async (c: PoolClient, clientId: string) =>
  (
    await one<{ id: string }>(
      c,
      `insert into public.orders (client_id, delivery_on) values ($1, app.today_for((select auth.uid())) + 5)
       returning id`,
      [clientId],
    )
  ).id;

const measured = (c: PoolClient, clientId: string, takenOn: string, bust: number) =>
  one<{ id: string }>(
    c,
    `insert into public.measurement_set (client_id, taken_on, unit, measures)
     values ($1, $2, 'cm', jsonb_build_object('bust', $3::int)) returning id`,
    [clientId, takenOn, bust],
  );

const merge = (c: PoolClient, duplicate: string, keep: string) =>
  attempt(c, `select public.merge_client($1, $2)`, [duplicate, keep]);

describe('merging a client added twice', () => {
  it('moves her orders, finished ones too, and removes the duplicate', async () => {
    await signedIn(async (c) => {
      const keep = await client(c, 'Selam Bekele');
      const dup = await client(c, 'Selam Bekele');
      const open = await order(c, dup);
      const done = await order(c, dup);
      await c.query(`update public.orders set status = 'active' where id = any($1)`, [[open, done]]);
      await c.query(
        `update public.orders set status = 'delivered', delivered_on = app.today_for((select auth.uid()))
         where id = $1`,
        [done],
      );

      expect(await merge(c, dup, keep)).toMatchObject({ ok: true });
      const { rows } = await c.query(`select id, client_id, status from public.orders order by status`);
      expect(rows).toEqual([
        { id: open, client_id: keep, status: 'active' },
        { id: done, client_id: keep, status: 'delivered' },
      ]);
      expect((await one<{ n: number }>(c, `select count(*)::int as n from public.client`)).n).toBe(1);
    });
  });

  it('still keeps a finished order unchangeable outside a merge', async () => {
    await signedIn(async (c) => {
      const a = await client(c, 'Hana');
      const b = await client(c, 'Liya');
      const id = await order(c, a);
      await c.query(`update public.orders set status = 'active' where id = $1`, [id]);
      await c.query(
        `update public.orders set status = 'delivered', delivered_on = app.today_for((select auth.uid()))
         where id = $1`,
        [id],
      );
      // The mark is only good for the transaction that set it: one set by hand to another value does nothing.
      await c.query(`select set_config('app.merging_clients', 'yes', true)`);
      expect(
        await attempt(c, `update public.orders set client_id = $2 where id = $1`, [id, b]),
      ).toMatchObject({
        ok: false,
        code: '23514',
      });
    });
  });

  it('joins her measurements, numbered again by the day each was taken', async () => {
    await signedIn(async (c) => {
      const keep = await client(c, 'Selam');
      const dup = await client(c, 'Selam');
      await measured(c, keep, '2026-10-01', 90);
      await measured(c, dup, '2026-09-01', 88);
      await measured(c, dup, '2026-11-01', 92);

      expect(await merge(c, dup, keep)).toMatchObject({ ok: true });
      const { rows } = await c.query(
        `select version, taken_on::text as day, (measures->>'bust')::int as bust
         from public.measurement_set where client_id = $1 order by version`,
        [keep],
      );
      expect(rows).toEqual([
        { version: 1, day: '2026-09-01', bust: 88 },
        { version: 2, day: '2026-10-01', bust: 90 },
        { version: 3, day: '2026-11-01', bust: 92 },
      ]);
      // Her history of recording them comes too.
      const log = await one<{ n: number }>(
        c,
        `select count(*)::int as n from public.activity_log where client_id = $1 and action = 'measurements_recorded'`,
        [keep],
      );
      expect(log.n).toBe(3);
    });
  });

  it('keeps her garments with the measurements they were made to', async () => {
    await signedIn(async (c) => {
      const keep = await client(c, 'Selam');
      const dup = await client(c, 'Selam');
      const set = await measured(c, dup, '2026-10-01', 90);
      const id = await order(c, dup);
      await c.query(
        `insert into public.order_item (order_id, garment_type, measurement_set_id) values ($1, 'Dress', $2)`,
        [id, set.id],
      );

      expect(await merge(c, dup, keep)).toMatchObject({ ok: true });
      const item = await one<{ m: string }>(
        c,
        `select measurement_set_id as m from public.order_item where order_id = $1`,
        [id],
      );
      expect(item.m).toBe(set.id);
    });
  });

  it('keeps her name and phone, takes the duplicate’s phone if she had none, and adds different notes', async () => {
    await signedIn(async (c) => {
      const keep = await client(c, 'Selam Bekele', '', 'Likes it loose');
      const dup = await client(c, 'Selam B', '0911 22 33 44', 'Allergic to wool');
      expect(await merge(c, dup, keep)).toMatchObject({ ok: true });
      expect(await one(c, `select name, phone, notes from public.client where id = $1`, [keep])).toEqual({
        name: 'Selam Bekele',
        phone: '0911 22 33 44',
        notes: 'Likes it loose\nAllergic to wool',
      });

      const third = await client(c, 'Selam', '0922 00 00 00', 'Likes it loose');
      expect(await merge(c, third, keep)).toMatchObject({ ok: true });
      expect(await one(c, `select phone, notes from public.client where id = $1`, [keep])).toEqual({
        phone: '0911 22 33 44',
        notes: 'Likes it loose\nAllergic to wool',
      });
    });
  });

  it('refuses a client into herself, one that does not exist, and one of another workspace', async () => {
    await inTransaction(async (c) => {
      const me = await createUser(c, 'a@example.test', 'Dagmawit');
      const other = await createUser(c, 'b@example.test', 'Someone else');
      await actAs(c, other);
      const theirs = await client(c, 'Selam');
      await actAs(c, me);
      const mine = await client(c, 'Selam');

      expect(await merge(c, mine, mine)).toMatchObject({ ok: false, code: '23514' });
      expect(await merge(c, mine, '00000000-0000-4000-8000-000000000000')).toMatchObject({
        ok: false,
        code: 'P0002',
      });
      expect(await merge(c, theirs, mine)).toMatchObject({ ok: false, code: 'P0002' });
      expect(await merge(c, mine, theirs)).toMatchObject({ ok: false, code: 'P0002' });
    });
  });

  it('leaves nothing done when it fails', async () => {
    await signedIn(async (c) => {
      const keep = await client(c, 'Selam');
      const dup = await client(c, 'Selam');
      const id = await order(c, dup);
      expect(await merge(c, dup, '00000000-0000-4000-8000-000000000000')).toMatchObject({ ok: false });
      expect(
        (await one<{ client_id: string }>(c, `select client_id from public.orders where id = $1`, [id]))
          .client_id,
      ).toBe(dup);
      expect(keep).toBeTruthy();
    });
  });
});
