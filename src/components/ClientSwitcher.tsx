'use client';

import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import { Building2, Check, ChevronsUpDown, Loader2, Plus } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { Organization, getActiveClientId, setActiveClientId } from '@/lib/activeClient';
import { createOrganization, listOrganizations } from '@/lib/organizationsApi';

/** "Acme India Ltd" → "acme-india-ltd", the short name a new client starts with. */
const toSlug = (name: string) =>
  name
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);

/** Switching reloads the page, so every screen fetches the new client's data. */
const switchTo = (id: string) => {
  setActiveClientId(id);
  window.location.reload();
};

/**
 * Which client's data the person is working in (BREAK-55). Breakfree admins
 * switch between clients and add new ones; someone with a single client sees
 * its name. Shows nothing until clients exist.
 */
export default function ClientSwitcher() {
  const { token, user } = useAuth();
  const isAdmin = user?.role?.toUpperCase() === 'ADMIN';
  const [clients, setClients] = useState<Organization[] | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [highlighted, setHighlighted] = useState(0);
  const [adding, setAdding] = useState(false);

  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const listId = useId();

  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    listOrganizations(token).then((result) => {
      if (cancelled || !result.ok) return;
      const list = result.data;
      const saved = getActiveClientId();
      // A saved client that's gone is dropped; a single client is chosen for you.
      let chosen = saved && list.some((c) => c.id === saved) ? saved : null;
      if (!chosen && list.length === 1) chosen = list[0].id;
      if (chosen !== saved) setActiveClientId(chosen);
      setClients(list);
      setActiveId(chosen);
    });
    return () => {
      cancelled = true;
    };
  }, [token]);

  const close = useCallback((returnFocus: boolean) => {
    setOpen(false);
    setAdding(false);
    if (returnFocus) triggerRef.current?.focus();
  }, []);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) close(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, [open, close]);

  useEffect(() => {
    if (open && !adding) listRef.current?.focus();
  }, [open, adding]);

  if (!clients || clients.length === 0) return null;

  const active = clients.find((c) => c.id === activeId) ?? null;

  if (clients.length === 1 && !isAdmin) {
    return (
      <div className="flex min-w-0 items-center gap-2 text-sm text-gray-700">
        <Building2 className="h-4 w-4 shrink-0 text-gray-400" aria-hidden />
        <span className="truncate font-medium text-gray-900">{clients[0].name}</span>
      </div>
    );
  }

  const openMenu = () => {
    setHighlighted(Math.max(0, clients.findIndex((c) => c.id === activeId)));
    setOpen(true);
  };

  const choose = (client: Organization) => {
    if (client.id === activeId) return close(true);
    switchTo(client.id);
  };

  const onListKeyDown = (event: React.KeyboardEvent) => {
    const last = clients.length - 1;
    const moves: Record<string, () => void> = {
      ArrowDown: () => setHighlighted((i) => Math.min(last, i + 1)),
      ArrowUp: () => setHighlighted((i) => Math.max(0, i - 1)),
      Home: () => setHighlighted(0),
      End: () => setHighlighted(last),
      Enter: () => choose(clients[highlighted]),
      ' ': () => choose(clients[highlighted]),
      Escape: () => close(true),
      Tab: () => close(false),
    };
    const move = moves[event.key];
    if (!move) return;
    if (event.key !== 'Tab') event.preventDefault();
    move();
  };

  const optionId = (index: number) => `${listId}-option-${index}`;

  return (
    <div ref={containerRef} className="relative min-w-0">
      <button
        ref={triggerRef}
        type="button"
        onClick={() => (open ? close(false) : openMenu())}
        onKeyDown={(e) => {
          if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && !open) {
            e.preventDefault();
            openMenu();
          }
        }}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        className={`flex h-10 min-w-0 max-w-[16rem] items-center gap-2 rounded-lg border px-3 text-left transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-gray-900 focus-visible:ring-offset-2 ${
          active
            ? 'border-gray-200 bg-white hover:bg-gray-50'
            : 'border-amber-300 bg-amber-50 hover:bg-amber-100'
        }`}
      >
        <Building2 className={`h-4 w-4 shrink-0 ${active ? 'text-gray-500' : 'text-amber-700'}`} aria-hidden />
        <span className="flex min-w-0 flex-col leading-tight">
          <span className={`text-[11px] ${active ? 'text-gray-500' : 'text-amber-800'}`}>Client</span>
          <span className={`truncate text-sm font-medium ${active ? 'text-gray-900' : 'text-amber-900'}`}>
            {active ? active.name : 'Choose a client'}
          </span>
        </span>
        <ChevronsUpDown className={`h-4 w-4 shrink-0 ${active ? 'text-gray-400' : 'text-amber-700'}`} aria-hidden />
      </button>

      {open && (
        <div className="absolute left-0 z-50 mt-2 w-72 overflow-hidden rounded-lg border border-gray-200 bg-white shadow-[0_8px_24px_-6px_rgba(17,24,39,0.18)]">
          {adding ? (
            <AddClientForm
              token={token}
              onCancel={() => setAdding(false)}
              onAdded={(client) => switchTo(client.id)}
            />
          ) : (
            <>
              <p className="px-3 pb-1 pt-3 text-xs text-gray-500">Work in</p>
              <ul
                ref={listRef}
                id={listId}
                role="listbox"
                tabIndex={-1}
                aria-label="Clients"
                aria-activedescendant={optionId(highlighted)}
                onKeyDown={onListKeyDown}
                className="max-h-72 overflow-y-auto px-1 pb-1 focus:outline-none"
              >
                {clients.map((client, index) => {
                  const selected = client.id === activeId;
                  return (
                    <li
                      key={client.id}
                      id={optionId(index)}
                      role="option"
                      aria-selected={selected}
                      onMouseEnter={() => setHighlighted(index)}
                      onClick={() => choose(client)}
                      className={`flex cursor-pointer items-center gap-2 rounded-md px-2 py-2 text-sm ${
                        index === highlighted ? 'bg-gray-100' : ''
                      }`}
                    >
                      <span className="min-w-0 flex-1">
                        <span className={`block truncate ${selected ? 'font-medium text-gray-900' : 'text-gray-700'}`}>
                          {client.name}
                        </span>
                        <span className="block truncate text-xs text-gray-500">{client.slug}</span>
                      </span>
                      <Check className={`h-4 w-4 shrink-0 text-gray-900 ${selected ? '' : 'invisible'}`} aria-hidden />
                    </li>
                  );
                })}
              </ul>
              {isAdmin && (
                <div className="border-t border-gray-100 p-1">
                  <button
                    type="button"
                    onClick={() => setAdding(true)}
                    className="flex w-full items-center gap-2 rounded-md px-2 py-2 text-sm text-gray-700 hover:bg-gray-100 focus:outline-none focus-visible:bg-gray-100"
                  >
                    <Plus className="h-4 w-4 text-gray-500" aria-hidden />
                    Add a client
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}

function AddClientForm({
  token,
  onCancel,
  onAdded,
}: {
  token: string | null;
  onCancel: () => void;
  onAdded: (client: Organization) => void;
}) {
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [slugEdited, setSlugEdited] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const ids = { name: useId(), slug: useId(), hint: useId(), error: useId() };

  useEffect(() => nameRef.current?.focus(), []);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!token || saving) return;
    setSaving(true);
    setError(null);
    const result = await createOrganization(token, { name: name.trim(), slug });
    if (result.ok) return onAdded(result.data);
    setSaving(false);
    setError(result.message);
  };

  const field =
    'mt-1 block w-full rounded-md border border-gray-300 px-2.5 py-1.5 text-sm text-gray-900 placeholder:text-gray-400 focus:border-gray-900 focus:outline-none focus:ring-1 focus:ring-gray-900';

  return (
    <form
      onSubmit={submit}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          onCancel();
        }
      }}
      className="space-y-3 p-3"
      noValidate
    >
      <p className="text-sm font-medium text-gray-900">Add a client</p>
      <div>
        <label htmlFor={ids.name} className="text-xs font-medium text-gray-700">
          Name
        </label>
        <input
          ref={nameRef}
          id={ids.name}
          value={name}
          onChange={(e) => {
            setName(e.target.value);
            if (!slugEdited) setSlug(toSlug(e.target.value));
          }}
          placeholder="Acme India"
          maxLength={120}
          className={field}
          aria-invalid={!!error}
          aria-describedby={error ? ids.error : undefined}
        />
      </div>
      <div>
        <label htmlFor={ids.slug} className="text-xs font-medium text-gray-700">
          Short name
        </label>
        <input
          id={ids.slug}
          value={slug}
          onChange={(e) => {
            setSlugEdited(true);
            setSlug(e.target.value.toLowerCase());
          }}
          placeholder="acme-india"
          maxLength={60}
          className={field}
          aria-describedby={ids.hint}
        />
        <p id={ids.hint} className="mt-1 text-xs text-gray-500">
          Lower-case letters, numbers and hyphens. Can&apos;t be changed later.
        </p>
      </div>
      {error && (
        <p id={ids.error} role="alert" className="text-xs text-red-700">
          {error}
        </p>
      )}
      <div className="flex justify-end gap-2 pt-1">
        <button
          type="button"
          onClick={onCancel}
          className="rounded-md px-3 py-1.5 text-sm text-gray-700 hover:bg-gray-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-gray-900"
        >
          Cancel
        </button>
        <button
          type="submit"
          disabled={saving || !name.trim() || !slug}
          className="inline-flex items-center gap-1.5 rounded-md bg-gray-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-gray-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-gray-900 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:bg-gray-300"
        >
          {saving && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
          {saving ? 'Adding…' : 'Add client'}
        </button>
      </div>
    </form>
  );
}
