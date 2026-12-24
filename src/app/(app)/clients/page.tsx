import type { Metadata } from 'next';
import Link from 'next/link';
import { AddLink, PageTitle } from '@/components/PageTitle';
import { sameNameGroups } from '@/domain/clients/search';
import { loadClients } from '@/server/clients';
import { requireUser } from '@/server/session';
import { createSupabase } from '@/server/supabase';
import { ClientSearch } from './ClientSearch';

export const metadata: Metadata = { title: 'Clients' };

export default async function ClientsPage() {
  await requireUser();
  const clients = await loadClients(await createSupabase());
  // Clients that look added twice, each a tap from being merged (decision 0111).
  const twins = sameNameGroups(clients);

  return (
    <>
      <PageTitle title="Clients" action={<AddLink href="/clients/new" label="New client" />} />

      {clients.length === 0 ? (
        <div className="card">
          <p>No clients yet. A client is added here, or while taking her first order.</p>
        </div>
      ) : (
        <>
          {twins.length > 0 && (
            <section className="twins" aria-labelledby="twins-heading">
              <h2 id="twins-heading">Added twice?</h2>
              <ul className="rows rows--links">
                {twins.map((g) => (
                  <li key={g[0]!.id}>
                    <Link href={`/clients/${g[0]!.id}/merge?with=${g[1]!.id}`} className="row-link">
                      <span className="row-link__title">{g[0]!.name}</span>
                      <span className="hint">{g.length} clients with this name · Merge</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}
          <ClientSearch clients={clients} />
        </>
      )}
    </>
  );
}
