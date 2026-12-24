'use client';

import { useMemo, useState } from 'react';
import { ConfirmAction } from '@/components/ConfirmAction';
import { enoughToSearch, findClients } from '@/domain/clients/search';
import { mergeClients } from '../../actions';

interface Mergeable {
  id: string;
  name: string;
  phone: string;
  orders: number;
}

const ordersWords = (n: number) => (n === 0 ? 'No orders' : n === 1 ? '1 order' : `${n} orders`);

/**
 * Two clients who are one person (decision 0111): she finds the other by typing, as anywhere else (decision 0109),
 * says which to keep, and confirms. The one she keeps keeps her name; everything of the other comes to her.
 */
export function MergeForm({
  client,
  others,
  initialOther,
}: {
  client: Mergeable;
  others: Mergeable[];
  initialOther: Mergeable | null;
}) {
  const [other, setOther] = useState<Mergeable | null>(initialOther);
  const [query, setQuery] = useState('');
  // The one with more orders is the likelier one to keep; she can choose the other.
  const [keepId, setKeepId] = useState<string>(() =>
    initialOther && initialOther.orders > client.orders ? initialOther.id : client.id,
  );
  const found = useMemo(() => findClients(others, query), [others, query]);

  if (!other)
    return (
      <section className="section" aria-labelledby="other-heading">
        <h2 id="other-heading">Who is {client.name} the same as?</h2>
        <div className="field">
          <label htmlFor="merge-find">The other client</label>
          <input
            id="merge-find"
            className="input"
            type="search"
            autoComplete="off"
            placeholder="Type her name or phone"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        {enoughToSearch(query) &&
          (found.length === 0 ? (
            <p className="hint">No other client called “{query.trim()}”.</p>
          ) : (
            <ul className="rows" aria-label="Clients found">
              {found.map((c) => (
                <li key={c.id}>
                  <button
                    type="button"
                    className="row-link row-link--button"
                    onClick={() => {
                      setOther(c);
                      setKeepId(c.orders > client.orders ? c.id : client.id);
                    }}
                  >
                    <span className="row-link__title">{c.name}</span>
                    <span className="hint">
                      {[c.phone || null, ordersWords(c.orders)].filter(Boolean).join(' · ')}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          ))}
      </section>
    );

  const pair = [client, other];
  const keep = pair.find((c) => c.id === keepId)!;
  const duplicate = pair.find((c) => c.id !== keepId)!;

  return (
    <>
      <fieldset className="section merge-choice">
        <legend>
          <h2>Which one do you keep?</h2>
        </legend>
        {pair.map((c) => (
          <label key={c.id} className="merge-choice__option">
            <input
              type="radio"
              name="keep-choice"
              value={c.id}
              checked={keepId === c.id}
              onChange={() => setKeepId(c.id)}
            />
            <span className="merge-choice__text">
              <span className="merge-choice__name">{c.name}</span>
              <span className="hint">{[c.phone || 'No phone', ordersWords(c.orders)].join(' · ')}</span>
            </span>
          </label>
        ))}
        <button type="button" className="btn btn--quiet btn--small" onClick={() => setOther(null)}>
          Choose another client
        </button>
      </fieldset>

      <section className="section" aria-labelledby="what-heading">
        <h2 id="what-heading" className="sr-only">
          What happens
        </h2>
        <p>
          The other one’s {duplicate.orders > 0 ? `${ordersWords(duplicate.orders).toLowerCase()} and ` : ''}
          measurements move to the one you keep
          {!keep.phone && duplicate.phone ? `, with her phone ${duplicate.phone}` : ''}. Then the other one is
          removed.
        </p>
        <ConfirmAction
          action={mergeClients}
          fields={{ duplicate: duplicate.id, keep: keep.id }}
          label={`Merge into ${keep.name}`}
          question={`Merge the two into ${keep.name}? This cannot be undone.`}
          confirmLabel="Yes, merge"
          pendingText="Merging…"
        />
      </section>
    </>
  );
}
