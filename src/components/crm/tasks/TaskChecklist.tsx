'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, CornerDownRight, CornerUpLeft, ListChecks, Loader2, Plus, Trash2, X } from 'lucide-react';
import { supabase } from '@/lib/supabase/browser';
import {
  addChecklistItem, checklistProgress, deleteChecklistItem, loadChecklist, renameChecklistItem, saveChecklist, setChecklistItemDone,
  type ChecklistItem,
} from '@/lib/CRM/tasks/taskChecklist';

/*
 * Lista do odhaczenia w zadaniu (u536) — CRM. Te same dane co telefon, tablet i Mac (`task_checklist_items`, RLS jak zadanie).
 *  - `TaskChecklistPanel` — karta zadania: odhaczanie, dodawanie punktów i podpunktów, zmiana treści (kliknij tekst), usuwanie.
 *  - `ChecklistDraftEditor` + `useChecklistDraft` — formularz zadania: lista zapisuje się razem z zadaniem (`saveChecklist`).
 */

export type ChecklistDraftRow = { key: string; id: string | null; content: string; done: boolean; children: ChecklistDraftRow[] };

let seq = 0;
const newKey = () => `new-${Date.now().toString(36)}-${(seq += 1)}`;
const emptyRow = (): ChecklistDraftRow => ({ key: newKey(), id: null, content: '', done: false, children: [] });
const toDrafts = (items: ChecklistItem[]): ChecklistDraftRow[] => items.map((item) => ({
  key: item.id, id: item.id, content: item.content, done: item.done,
  children: item.children.map((child) => ({ key: child.id, id: child.id, content: child.content, done: child.done, children: [] })),
}));

function Box({ checked, onClick, small, disabled }: { checked: boolean; onClick?: () => void; small?: boolean; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      disabled={disabled || !onClick}
      onClick={onClick}
      className={`flex shrink-0 items-center justify-center rounded border-[1.5px] transition-colors ${small ? 'h-4 w-4' : 'h-[18px] w-[18px]'} ${
        checked ? 'border-[#d3bb73] bg-[#d3bb73] text-[#0f1119]' : 'border-[#e5e4e2]/35 hover:border-[#d3bb73]/70'
      }`}
    >
      {checked ? <Check className={small ? 'h-3 w-3' : 'h-3.5 w-3.5'} strokeWidth={3} /> : null}
    </button>
  );
}

function Progress({ done, total }: { done: number; total: number }) {
  if (!total) return null;
  const complete = done === total;
  return (
    <div className="mb-2 flex items-center gap-3">
      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-[#e5e4e2]/10">
        <div className={`h-full rounded-full ${complete ? 'bg-green-500' : 'bg-[#d3bb73]'}`} style={{ width: `${Math.round((done / total) * 100)}%` }} />
      </div>
      <span className={`text-xs ${complete ? 'text-green-400' : 'text-[#e5e4e2]/60'}`}>{done}/{total}</span>
    </div>
  );
}

// MARK: Formularz zadania

/** Lista w formularzu: przy edycji wczytuje punkty zadania; `persist(taskId)` zapisuje całość po zapisie zadania. */
export function useChecklistDraft(taskId: string | null | undefined, open = true) {
  const [rows, setRows] = useState<ChecklistDraftRow[]>([]);
  const [loaded, setLoaded] = useState(!taskId);
  const [touched, setTouched] = useState(false);
  const initialCount = useRef(0);

  useEffect(() => {
    if (!open) return;
    setTouched(false);
    if (!taskId) { setRows([]); setLoaded(true); initialCount.current = 0; return; }
    let alive = true;
    setLoaded(false);
    loadChecklist(supabase as any, taskId)
      .then((items) => { if (alive) { setRows(toDrafts(items)); initialCount.current = items.length; setLoaded(true); } })
      .catch(() => { if (alive) { setRows([]); setLoaded(false); } });
    return () => { alive = false; };
  }, [taskId, open]);

  const change = useCallback((next: ChecklistDraftRow[]) => { setRows(next); setTouched(true); }, []);

  /** Zapis listy (gdy coś zmieniono albo nowe zadanie ma punkty). Bez wczytanej listy — nic nie nadpisuje. */
  const persist = useCallback(async (id: string) => {
    if (!loaded) return;
    const hasItems = rows.some((row) => row.content.trim());
    if (!touched && !(hasItems && !initialCount.current)) return;
    await saveChecklist(supabase as any, id, rows.map((row) => ({
      id: row.id, content: row.content, done: row.done,
      children: row.children.map((child) => ({ id: child.id, content: child.content, done: child.done })),
    })));
    setTouched(false);
  }, [loaded, rows, touched]);

  return { rows, setRows: change, loaded, persist };
}

type Path = { index: number; child?: number };

export function ChecklistDraftEditor({ value, onChange, disabled, loaded = true }: {
  value: ChecklistDraftRow[];
  onChange: (next: ChecklistDraftRow[]) => void;
  disabled?: boolean;
  loaded?: boolean;
}) {
  const [focus, setFocus] = useState<string | null>(null);
  const filled = value.flatMap((row) => [row, ...row.children]).filter((row) => row.content.trim());

  const update = (path: Path, change: Partial<ChecklistDraftRow>) => onChange(value.map((row, index) => {
    if (index !== path.index) return row;
    if (path.child === undefined) return { ...row, ...change };
    return { ...row, children: row.children.map((child, childIndex) => (childIndex === path.child ? { ...child, ...change } : child)) };
  }));
  const remove = (path: Path) => onChange(path.child === undefined
    ? value.filter((_, index) => index !== path.index)
    : value.map((row, index) => (index === path.index ? { ...row, children: row.children.filter((_, childIndex) => childIndex !== path.child) } : row)));
  const addAfter = (path?: Path) => {
    const row = emptyRow();
    setFocus(row.key);
    if (!path) return onChange([...value, row]);
    if (path.child === undefined) return onChange([...value.slice(0, path.index + 1), row, ...value.slice(path.index + 1)]);
    onChange(value.map((entry, index) => {
      if (index !== path.index) return entry;
      const children = [...entry.children];
      children.splice((path.child as number) + 1, 0, row);
      return { ...entry, children };
    }));
  };
  const addChild = (index: number) => {
    const row = emptyRow();
    setFocus(row.key);
    onChange(value.map((entry, entryIndex) => (entryIndex === index ? { ...entry, children: [...entry.children, row] } : entry)));
  };
  const indent = (path: Path) => {
    if (path.child === undefined) {
      const row = value[path.index];
      if (path.index === 0 || row.children.length) return;
      const next = value.filter((_, index) => index !== path.index);
      next[path.index - 1] = { ...next[path.index - 1], children: [...next[path.index - 1].children, { ...row, children: [] }] };
      return onChange(next);
    }
    const parent = value[path.index];
    const next = [...value];
    next.splice(path.index, 1, { ...parent, children: parent.children.slice(0, path.child) },
      { ...parent.children[path.child], children: parent.children.slice(path.child + 1) });
    onChange(next);
  };

  if (!loaded) return <p className="text-sm text-[#e5e4e2]/50">Wczytuję listę…</p>;

  const line = (row: ChecklistDraftRow, path: Path) => {
    const child = path.child !== undefined;
    const canIndent = child || (path.index > 0 && !row.children.length);
    return (
      <div key={row.key} className={`flex items-center gap-2 ${child ? 'pl-7' : ''}`}>
        <Box checked={row.done} small={child} disabled={disabled} onClick={() => update(path, { done: !row.done })} />
        <input
          value={row.content}
          autoFocus={focus === row.key}
          disabled={disabled}
          maxLength={500}
          onChange={(event) => update(path, { content: event.target.value })}
          onKeyDown={(event) => {
            if (event.key === 'Enter') { event.preventDefault(); if (row.content.trim()) addAfter(path); }
            if (event.key === 'Tab' && canIndent) { event.preventDefault(); if (event.shiftKey === child) indent(path); }
            if (event.key === 'Backspace' && !row.content) { event.preventDefault(); remove(path); }
          }}
          placeholder={child ? 'Podpunkt' : 'Punkt do zrobienia'}
          className={`min-w-0 flex-1 rounded-md border border-[#d3bb73]/10 bg-[#0f1119] px-3 py-1.5 text-sm focus:border-[#d3bb73]/30 focus:outline-none ${
            row.done ? 'text-[#e5e4e2]/45 line-through' : 'text-[#e5e4e2]'
          }`}
        />
        {!disabled && canIndent ? (
          <button type="button" onClick={() => indent(path)} title={child ? 'Zrób punktem głównym (Shift+Tab)' : 'Zrób podpunktem (Tab)'}
            className="rounded p-1 text-[#e5e4e2]/40 hover:bg-[#d3bb73]/10 hover:text-[#d3bb73]">
            {child ? <CornerUpLeft className="h-4 w-4" /> : <CornerDownRight className="h-4 w-4" />}
          </button>
        ) : null}
        {!disabled ? (
          <button type="button" onClick={() => remove(path)} title="Usuń punkt" className="rounded p-1 text-[#e5e4e2]/40 hover:bg-red-500/10 hover:text-red-400">
            <X className="h-4 w-4" />
          </button>
        ) : null}
      </div>
    );
  };

  return (
    <div className="space-y-1.5">
      <Progress done={filled.filter((row) => row.done).length} total={filled.length} />
      {value.map((row, index) => (
        <div key={row.key} className="space-y-1.5">
          {line(row, { index })}
          {row.children.map((child, childIndex) => line(child, { index, child: childIndex }))}
          {!disabled && row.content.trim() ? (
            <button type="button" onClick={() => addChild(index)} className="ml-7 flex items-center gap-1 text-xs text-[#e5e4e2]/40 hover:text-[#d3bb73]">
              <Plus className="h-3 w-3" /> Podpunkt
            </button>
          ) : null}
        </div>
      ))}
      {!disabled ? (
        <button type="button" onClick={() => addAfter()} className="flex items-center gap-2 py-1 text-sm text-[#d3bb73] hover:text-[#d3bb73]/80">
          <Plus className="h-4 w-4" /> {value.length ? 'Dodaj punkt' : 'Dodaj listę do odhaczenia'}
        </button>
      ) : null}
      {value.length ? <p className="text-xs text-[#e5e4e2]/35">Enter — kolejny punkt, Tab — podpunkt, Shift+Tab — z powrotem punkt główny.</p> : null}
    </div>
  );
}

// MARK: Karta zadania

export function TaskChecklistPanel({ taskId, compact = false, onError }: { taskId: string; compact?: boolean; onError?: (message: string) => void }) {
  const [items, setItems] = useState<ChecklistItem[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [adding, setAdding] = useState<{ parentId: string | null; text: string } | null>(null);
  const [editing, setEditing] = useState<{ id: string; text: string } | null>(null);

  const reload = useCallback(async () => {
    try { setItems(await loadChecklist(supabase as any, taskId)); } catch { setItems((current) => current ?? []); }
  }, [taskId]);

  useEffect(() => {
    void reload();
    // Zmiany innych osób (telefon, Mac) — od razu na karcie.
    const channel = supabase.channel(`task_checklist_${taskId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'task_checklist_items', filter: `task_id=eq.${taskId}` }, () => { void reload(); })
      .subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [taskId, reload]);

  const run = async (action: () => Promise<ChecklistItem[]>) => {
    setBusy(true);
    try { setItems(await action()); } catch (error) {
      const message = error instanceof Error ? error.message : 'Nie udało się zapisać listy.';
      if (onError) onError(message); else console.error('[task-checklist]', message);
      void reload();
    } finally { setBusy(false); }
  };

  const toggle = (item: ChecklistItem) => {
    setItems((current) => current?.map((entry) => (entry.id === item.id
      ? { ...entry, done: !item.done, children: entry.children.map((child) => ({ ...child, done: !item.done })) }
      : { ...entry, children: entry.children.map((child) => (child.id === item.id ? { ...child, done: !item.done } : child)) })) ?? null);
    void run(() => setChecklistItemDone(supabase as any, taskId, item.id, !item.done));
  };
  const submitAdd = () => {
    const text = adding?.text.trim();
    const parentId = adding?.parentId ?? null;
    if (!text) { setAdding(null); return; }
    setAdding({ parentId, text: '' });
    void run(() => addChecklistItem(supabase as any, taskId, text, parentId));
  };
  const submitEdit = (item: ChecklistItem) => {
    const text = editing?.text.trim() ?? '';
    setEditing(null);
    if (!text) { void run(() => deleteChecklistItem(supabase as any, taskId, item.id)); return; }
    if (text !== item.content) void run(() => renameChecklistItem(supabase as any, taskId, item.id, text));
  };

  const progress = useMemo(() => checklistProgress(items || []), [items]);
  const size = compact ? 'text-xs' : 'text-sm';

  const addInput = (parentId: string | null) => (
    <div className={`flex items-center gap-2 ${parentId ? 'pl-7' : ''}`}>
      <Plus className="h-4 w-4 shrink-0 text-[#d3bb73]" />
      <input
        autoFocus
        value={adding?.text ?? ''}
        maxLength={500}
        onChange={(event) => setAdding({ parentId, text: event.target.value })}
        onKeyDown={(event) => {
          if (event.key === 'Enter') { event.preventDefault(); submitAdd(); }
          if (event.key === 'Escape') setAdding(null);
        }}
        onBlur={() => { if (!adding?.text.trim()) setAdding(null); }}
        placeholder={parentId ? 'Nowy podpunkt — Enter dodaje' : 'Nowy punkt — Enter dodaje'}
        className={`min-w-0 flex-1 rounded-md border border-[#d3bb73]/15 bg-[#0f1119] px-3 py-1.5 ${size} text-[#e5e4e2] focus:border-[#d3bb73]/40 focus:outline-none`}
      />
    </div>
  );

  const line = (item: ChecklistItem, child: boolean) => (
    <div key={item.id} className={`group flex items-start gap-2 ${child ? 'pl-7' : ''}`}>
      <div className="pt-[3px]"><Box checked={item.done} small={child} onClick={() => toggle(item)} /></div>
      {editing?.id === item.id ? (
        <input
          autoFocus
          value={editing.text}
          maxLength={500}
          onChange={(event) => setEditing({ id: item.id, text: event.target.value })}
          onKeyDown={(event) => {
            if (event.key === 'Enter') { event.preventDefault(); submitEdit(item); }
            if (event.key === 'Escape') setEditing(null);
          }}
          onBlur={() => submitEdit(item)}
          className={`min-w-0 flex-1 rounded-md border border-[#d3bb73]/15 bg-[#0f1119] px-2 py-1 ${size} text-[#e5e4e2] focus:outline-none`}
        />
      ) : (
        <button type="button" onClick={() => setEditing({ id: item.id, text: item.content })} title="Kliknij, aby zmienić treść"
          className={`min-w-0 flex-1 text-left ${size} leading-6 ${item.done ? 'text-[#e5e4e2]/45 line-through' : 'text-[#e5e4e2]/90'}`}>
          {item.content}
          {item.done && item.doneByName ? <span className="ml-2 text-[11px] text-[#e5e4e2]/35 no-underline">{item.doneByName}</span> : null}
        </button>
      )}
      <div className="flex shrink-0 items-center opacity-60 transition-opacity group-hover:opacity-100">
        {!child ? (
          <button type="button" onClick={() => setAdding({ parentId: item.id, text: '' })} title="Dodaj podpunkt"
            className="rounded p-1 text-[#e5e4e2]/50 hover:bg-[#d3bb73]/10 hover:text-[#d3bb73]">
            <CornerDownRight className="h-3.5 w-3.5" />
          </button>
        ) : null}
        <button type="button" onClick={() => void run(() => deleteChecklistItem(supabase as any, taskId, item.id))}
          title={item.children.length ? 'Usuń punkt z podpunktami' : 'Usuń punkt'}
          className="rounded p-1 text-[#e5e4e2]/50 hover:bg-red-500/10 hover:text-red-400">
          <Trash2 className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );

  return (
    <div>
      <div className="mb-2 flex items-center gap-2">
        <ListChecks className={`${compact ? 'h-3.5 w-3.5' : 'h-4 w-4'} text-[#e5e4e2]/60`} />
        <h3 className={`${compact ? 'text-xs' : 'text-sm'} font-medium text-[#e5e4e2]/60`}>Do odhaczenia</h3>
        {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin text-[#d3bb73]" /> : null}
      </div>
      {items === null ? (
        <Loader2 className="h-4 w-4 animate-spin text-[#d3bb73]" />
      ) : (
        <div className="space-y-1">
          <Progress done={progress.done} total={progress.total} />
          {items.map((item) => (
            <div key={item.id} className="space-y-1">
              {line(item, false)}
              {item.children.map((child) => line(child, true))}
              {adding?.parentId === item.id ? addInput(item.id) : null}
            </div>
          ))}
          {adding && adding.parentId === null ? addInput(null) : (
            <button type="button" onClick={() => setAdding({ parentId: null, text: '' })} className={`flex items-center gap-2 py-1 ${size} text-[#d3bb73] hover:text-[#d3bb73]/80`}>
              <Plus className="h-4 w-4" /> {items.length ? 'Dodaj punkt' : 'Dodaj listę do odhaczenia'}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
