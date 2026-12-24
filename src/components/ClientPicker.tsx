'use client';

import { useId, useMemo, useState } from 'react';
import { enoughToSearch, findClients, sameName } from '@/domain/clients/search';

export interface PickableClient {
  id: string;
  name: string;
  phone: string;
}

/** What the field holds: one of her clients, or the name of a new one (possibly still empty). */
export type ClientChoice = { kind: 'existing'; id: string } | { kind: 'new'; name: string; another: boolean };

export const NO_CHOICE: ClientChoice = { kind: 'new', name: '', another: false };

/**
 * "Client name" (decisions 0109, 0110): she types her client's name. Two letters of it, or three digits of her phone,
 * show the few clients that match (six at most); tapping one picks her. What she typed and did not pick is the new
 * client's name: there is no second name box and no "add" to remember, so nothing she typed is lost by moving on.
 * A name that is exactly one of her clients' is not made new by itself: she says whether it is that client or
 * another with the same name, so a client is not doubled by accident.
 *
 * It sends `client` (the client's id, `newValue`, or '' while undecided) and `client-name`. A combobox: arrows move
 * through the matches, Enter picks, Escape closes them.
 */
export function ClientPicker({
  clients,
  choice,
  newValue,
  onChange,
  error,
}: {
  clients: readonly PickableClient[];
  choice: ClientChoice;
  newValue: string;
  onChange: (choice: ClientChoice) => void;
  /** A refusal of the client, or of the new client's name. */
  error?: string;
}) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const list = useId();
  const query = choice.kind === 'new' ? choice.name : '';
  const matches = useMemo(() => findClients(clients, query), [clients, query]);
  const chosen = choice.kind === 'existing' ? clients.find((c) => c.id === choice.id) : undefined;
  // The client already called exactly this, if she has not said this one is someone else.
  const twin =
    choice.kind === 'new' && !choice.another ? clients.find((c) => sameName(c.name, query)) : undefined;
  // With a name that is exactly a client's, the question under the field takes the place of the matches.
  const looking = open && !twin && enoughToSearch(query) && matches.length > 0;

  const pick = (c: PickableClient) => {
    onChange({ kind: 'existing', id: c.id });
    setOpen(false);
  };

  if (chosen)
    return (
      <div className="field">
        <span className="label" id={`${list}-label`}>
          Client name
        </span>
        <input type="hidden" name="client" value={chosen.id} />
        <div className="picked" aria-labelledby={`${list}-label`}>
          <span className="picked__name">{chosen.name}</span>
          {chosen.phone && <span className="picked__phone">{chosen.phone}</span>}
          <button type="button" className="picked__change" onClick={() => onChange(NO_CHOICE)}>
            Change<span className="sr-only"> the client</span>
          </button>
        </div>
      </div>
    );

  const name = query.trim();
  const status = !name ? null : twin ? 'twin' : 'new';
  const describedBy =
    [status && `${list}-status`, error && 'client-error'].filter(Boolean).join(' ') || undefined;

  return (
    <div className="field picker">
      <label htmlFor="client-search">Client name</label>
      <input type="hidden" name="client" value={status === 'new' ? newValue : ''} />
      <input type="hidden" name="client-name" value={name} />
      {/* The matches open over what follows, so closing them moves nothing she is about to tap. */}
      <div className="picker__box">
        <input
          id="client-search"
          className="input"
          type="text"
          role="combobox"
          autoComplete="off"
          autoCapitalize="words"
          enterKeyHint="next"
          placeholder="Type her name or phone"
          maxLength={120}
          value={query}
          aria-expanded={looking}
          aria-controls={list}
          aria-autocomplete="list"
          aria-activedescendant={looking ? `${list}-${active}` : undefined}
          aria-invalid={Boolean(error)}
          aria-describedby={describedBy}
          onChange={(e) => {
            onChange({ kind: 'new', name: e.target.value, another: false });
            setActive(0);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => setOpen(false)}
          onKeyDown={(e) => {
            if (!looking) return;
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              setActive((a) => (a + 1) % matches.length);
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              setActive((a) => (a - 1 + matches.length) % matches.length);
            } else if (e.key === 'Enter') {
              e.preventDefault();
              pick(matches[active]!);
            } else if (e.key === 'Escape') {
              setOpen(false);
            }
          }}
        />
        {looking && (
          <ul id={list} className="picker__list" role="listbox" aria-label="Your clients with this name">
            {matches.map((c, i) => (
              <li
                key={c.id}
                id={`${list}-${i}`}
                role="option"
                aria-selected={i === active}
                className="picker__option"
                // Picked on press, before the field loses focus and closes the list.
                onMouseDown={(e) => {
                  e.preventDefault();
                  pick(c);
                }}
              >
                <span className="picker__name">{c.name}</span>
                {c.phone && <span className="picker__phone">{c.phone}</span>}
              </li>
            ))}
          </ul>
        )}
      </div>
      {status === 'new' && (
        <p id={`${list}-status`} className="picker__status">
          <span className="picker__badge">New client</span> She will be added to your clients.
        </p>
      )}
      {status === 'twin' && twin && (
        <div id={`${list}-status`} className="picker__twin" role="group" aria-label="Same name as a client">
          <p>
            You already have a client called {twin.name}
            {twin.phone ? ` (${twin.phone})` : ''}.
          </p>
          <div className="btn-row">
            <button type="button" className="btn btn--small" onClick={() => pick(twin)}>
              It’s her
            </button>
            <button
              type="button"
              className="btn btn--small btn--quiet"
              onClick={() => onChange({ kind: 'new', name: query, another: true })}
            >
              Someone else
            </button>
          </div>
        </div>
      )}
      {error && (
        <p id="client-error" className="error">
          {error}
        </p>
      )}
    </div>
  );
}
