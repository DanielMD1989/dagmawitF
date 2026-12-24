import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { CancelLink } from '@/components/BackLink';
import { asId, isUuid } from '@/domain/form-input';
import { loadClients } from '@/server/clients';
import { requireUser } from '@/server/session';
import { createSupabase } from '@/server/supabase';
import { MergeForm } from './MergeForm';

export const metadata: Metadata = { title: 'Merge clients' };

/** A client added twice, merged into one (decision 0111). Opened from her page, or from "Added twice?" on Clients. */
export default async function MergeClientPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ with?: string }>;
}) {
  await requireUser();
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const wanted = asId((await searchParams).with);

  const clients = await loadClients(await createSupabase());
  const client = clients.find((c) => c.id === id);
  if (!client) notFound();
  const other = wanted && wanted !== id ? (clients.find((c) => c.id === wanted) ?? null) : null;

  return (
    <div className="form-screen">
      <div className="page-head">
        <CancelLink href={`/clients/${client.id}`} />
        <h1>Merge clients</h1>
      </div>
      <MergeForm client={client} others={clients.filter((c) => c.id !== id)} initialOther={other} />
    </div>
  );
}
