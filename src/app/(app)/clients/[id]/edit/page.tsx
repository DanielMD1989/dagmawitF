import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { CancelLink } from '@/components/BackLink';
import { isUuid } from '@/domain/form-input';
import { loadClient } from '@/server/clients';
import { requireUser } from '@/server/session';
import { createSupabase } from '@/server/supabase';
import { ClientForm } from '../../ClientForm';

export const metadata: Metadata = { title: 'Edit client' };

/**
 * Correcting a client's name, phone or notes (decision 0112): the same client, changed where she is. Her orders,
 * measurements and history are hers by who she is, not by her name, so they show the corrected name everywhere.
 */
export default async function EditClientPage({ params }: { params: Promise<{ id: string }> }) {
  await requireUser();
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const client = await loadClient(await createSupabase(), id);
  if (!client) notFound();

  return (
    <div className="form-screen">
      <div className="page-head">
        <CancelLink href={`/clients/${client.id}`} />
        <h1>Edit client</h1>
      </div>
      <ClientForm client={client} />
    </div>
  );
}
