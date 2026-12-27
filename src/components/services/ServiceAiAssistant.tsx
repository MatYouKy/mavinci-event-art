'use client';

import { useState } from 'react';
import { Check, Loader2, Plus, Sparkles, X } from 'lucide-react';
import { supabase } from '@/lib/supabase/browser';
import {
  SERVICE_AI_FIELDS, SERVICE_AI_LABELS, SERVICE_AI_LIMITS, type ServiceAiField, type ServiceAiResult, type ServiceAiSpec,
} from '@/lib/services/serviceAiShared';

/** Bieżące (niezapisane) wartości edytora usługi — z nich asystent bierze fakty. */
export type ServiceAiForm = {
  name: string;
  description: string;
  longDescription: string;
  features: string[];
  technicalSpecs: Record<string, string>;
  seoTitle: string;
  seoDescription: string;
  seoKeywords: string;
};

/** Wstawienie propozycji: `replace` — zamiast obecnej treści, `append` — dopisanie (punkty, specyfikacja, słowa kluczowe). */
export type ServiceAiApply =
  | { field: 'longDescription' | 'seoTitle' | 'seoDescription'; value: string }
  | { field: 'features'; value: string[]; mode: 'replace' | 'append' }
  | { field: 'technicalSpecs'; value: ServiceAiSpec[]; mode: 'replace' | 'append' }
  | { field: 'seoKeywords'; value: string[]; mode: 'replace' | 'append' };

async function assist(body: Record<string, unknown>): Promise<ServiceAiResult> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error('Sesja wygasła. Zaloguj się ponownie.');
  const response = await fetch('/bridge/native/v1/website', {
    method: 'POST', cache: 'no-store',
    headers: { Authorization: `Bearer ${token}`, 'x-mavinci-client': 'web', 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...body, op: 'serviceAssist' }),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload?.error || 'Asystent AI nie odpowiedział.');
  return payload as ServiceAiResult;
}

const isEmpty = (form: ServiceAiForm, field: ServiceAiField) => {
  if (field === 'features') return form.features.length === 0;
  if (field === 'technicalSpecs') return Object.keys(form.technicalSpecs).length === 0;
  return !String(form[field] || '').trim();
};

const box = 'rounded-xl border border-[#d3bb73]/15 bg-[#0f1119] p-4';
const ghost = 'inline-flex items-center gap-1.5 rounded-lg border border-[#d3bb73]/25 px-3 py-1.5 text-sm text-[#d3bb73] hover:bg-[#d3bb73]/10 disabled:opacity-40';
const gold = 'inline-flex items-center gap-1.5 rounded-lg bg-[#d3bb73] px-3 py-1.5 text-sm text-[#1c1f33] hover:bg-[#d3bb73]/90 disabled:opacity-40';

/**
 * Asystent AI edytora usługi (u556): wskazówki + wybór pól → propozycje do wstawienia (nic nie zapisuje — zapis przyciskiem
 * „Zapisz” usługi). Specyfikacja techniczna jest opcjonalna — przy usługach organizacyjnych asystent wyjaśnia, że jej nie trzeba.
 */
export function ServiceAiAssistant({ serviceId, form, onApply, onClose }: {
  serviceId: string;
  form: ServiceAiForm;
  onApply: (apply: ServiceAiApply) => void;
  onClose: () => void;
}) {
  const [brief, setBrief] = useState('');
  const [fields, setFields] = useState<ServiceAiField[]>(() => {
    const empty = SERVICE_AI_FIELDS.filter((field) => isEmpty(form, field));
    return empty.length ? empty : SERVICE_AI_FIELDS.filter((field) => field !== 'technicalSpecs');
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<ServiceAiResult | null>(null);
  const [used, setUsed] = useState<string[]>([]);

  const toggle = (field: ServiceAiField) => setFields((current) => (current.includes(field) ? current.filter((f) => f !== field) : [...current, field]));
  const run = async () => {
    setBusy(true);
    setError('');
    try {
      setResult(await assist({ serviceId, fields, brief, form }));
      setUsed([]);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Asystent AI nie odpowiedział.');
    } finally {
      setBusy(false);
    }
  };
  const apply = (key: string, value: ServiceAiApply) => { onApply(value); setUsed((current) => [...current, key]); };
  const done = (key: string) => used.includes(key);
  const usedButton = (key: string, label: string, action: () => void, primary = true) => (
    <button type="button" className={primary ? gold : ghost} disabled={done(key)} onClick={action}>
      {done(key) ? <Check className="h-4 w-4" /> : primary ? <Check className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
      {done(key) ? 'Wstawiono' : label}
    </button>
  );
  const counter = (value: string, min: number, max: number) => (
    <span className={`text-xs ${value.length < min || value.length > max ? 'text-amber-300' : 'text-[#e5e4e2]/50'}`}>{value.length} znaków (zalecane {min}–{max})</span>
  );

  const r = result;
  return (
    <div className="fixed inset-0 z-[120] flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
      <div className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-[#d3bb73]/20 bg-[#1c1f33]">
        <div className="flex items-center justify-between border-b border-[#d3bb73]/20 px-6 py-4">
          <h3 className="flex items-center gap-2 text-xl font-medium text-[#e5e4e2]"><Sparkles className="h-5 w-5 text-[#d3bb73]" />Asystent AI usługi</h3>
          <button type="button" onClick={onClose} className="text-[#e5e4e2]/60 hover:text-[#e5e4e2]" aria-label="Zamknij"><X className="h-6 w-6" /></button>
        </div>
        <div className="flex-1 space-y-5 overflow-y-auto p-6">
          <div>
            <label className="mb-2 block text-sm text-[#e5e4e2]/70">Wskazówki (opcjonalnie)</label>
            <textarea value={brief} onChange={(e) => setBrief(e.target.value)} rows={3} maxLength={1500}
              placeholder="Np. kierownik techniczny prowadzi próby, rider i harmonogram techniczny, koordynuje podwykonawców; akcent na konferencje i gale."
              className="w-full rounded-lg border border-[#d3bb73]/20 bg-[#0f1119] px-4 py-2 text-[#e5e4e2] focus:border-[#d3bb73] focus:outline-none" />
            <p className="mt-1 text-xs text-[#e5e4e2]/45">Asystent korzysta z nazwy, kategorii i tego, co już jest w formularzu (także niezapisanego). Nie podaje cen.</p>
          </div>
          <div>
            <p className="mb-2 text-sm text-[#e5e4e2]/70">Co przygotować</p>
            <div className="flex flex-wrap gap-2">
              {SERVICE_AI_FIELDS.map((field) => (
                <button key={field} type="button" onClick={() => toggle(field)}
                  className={`rounded-full border px-3 py-1.5 text-sm ${fields.includes(field) ? 'border-[#d3bb73] bg-[#d3bb73]/15 text-[#d3bb73]' : 'border-[#d3bb73]/20 text-[#e5e4e2]/60 hover:text-[#e5e4e2]'}`}>
                  {SERVICE_AI_LABELS[field]}{field === 'technicalSpecs' ? ' (opcjonalnie)' : ''}
                </button>
              ))}
            </div>
          </div>
          <div className="flex items-center gap-3">
            <button type="button" className={gold} disabled={busy || !fields.length} onClick={() => void run()}>
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
              {busy ? 'Przygotowuję…' : result ? 'Przygotuj ponownie' : 'Przygotuj propozycje'}
            </button>
            {error && <span className="text-sm text-red-300">{error}</span>}
          </div>

          {r?.longDescription !== undefined && r.longDescription && (
            <div className={box}>
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-medium text-[#e5e4e2]">{SERVICE_AI_LABELS.longDescription}</p>
                {usedButton('longDescription', 'Wstaw', () => apply('longDescription', { field: 'longDescription', value: r.longDescription! }))}
              </div>
              <p className="whitespace-pre-line text-sm leading-relaxed text-[#e5e4e2]/80">{r.longDescription}</p>
            </div>
          )}

          {r?.features && r.features.length > 0 && (
            <div className={box}>
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-medium text-[#e5e4e2]">{SERVICE_AI_LABELS.features}</p>
                <div className="flex gap-2">
                  {form.features.length > 0 && usedButton('features+', 'Dopisz', () => apply('features+', { field: 'features', value: r.features!, mode: 'append' }), false)}
                  {usedButton('features', form.features.length ? 'Zastąp' : 'Wstaw', () => apply('features', { field: 'features', value: r.features!, mode: 'replace' }))}
                </div>
              </div>
              <ul className="list-disc space-y-1 pl-5 text-sm text-[#e5e4e2]/80">{r.features.map((item) => <li key={item}>{item}</li>)}</ul>
            </div>
          )}

          {r?.technicalSpecs && (
            <div className={box}>
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-medium text-[#e5e4e2]">{SERVICE_AI_LABELS.technicalSpecs}</p>
                {r.technicalSpecs.applicable && (
                  <div className="flex gap-2">
                    {Object.keys(form.technicalSpecs).length > 0 && usedButton('specs+', 'Dopisz', () => apply('specs+', { field: 'technicalSpecs', value: r.technicalSpecs!.items, mode: 'append' }), false)}
                    {usedButton('specs', Object.keys(form.technicalSpecs).length ? 'Zastąp' : 'Wstaw', () => apply('specs', { field: 'technicalSpecs', value: r.technicalSpecs!.items, mode: 'replace' }))}
                  </div>
                )}
              </div>
              {r.technicalSpecs.applicable ? (
                <dl className="space-y-1 text-sm">
                  {r.technicalSpecs.items.map((item) => (
                    <div key={item.key} className="flex justify-between gap-4 border-b border-[#d3bb73]/10 pb-1 last:border-0">
                      <dt className="text-[#e5e4e2]/60">{item.key}</dt><dd className="text-right text-[#e5e4e2]">{item.value}</dd>
                    </div>
                  ))}
                </dl>
              ) : (
                <p className="text-sm text-[#e5e4e2]/70">Specyfikacja nie jest potrzebna{r.technicalSpecs.reason ? ` — ${r.technicalSpecs.reason}` : '.'} Sekcja na stronie pojawia się tylko, gdy ma pozycje.</p>
              )}
            </div>
          )}

          {(r?.seoTitle || r?.seoDescription || (r?.seoKeywords && r.seoKeywords.length > 0)) && (
            <div className={`${box} space-y-4`}>
              <p className="text-sm font-medium text-[#e5e4e2]">SEO</p>
              {r?.seoTitle && (
                <div>
                  <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs uppercase tracking-wide text-[#e5e4e2]/50">{SERVICE_AI_LABELS.seoTitle}</span>
                    {usedButton('seoTitle', 'Wstaw', () => apply('seoTitle', { field: 'seoTitle', value: r.seoTitle! }))}
                  </div>
                  <p className="text-sm text-[#e5e4e2]">{r.seoTitle}</p>
                  {counter(r.seoTitle, 30, SERVICE_AI_LIMITS.seoTitle)}
                </div>
              )}
              {r?.seoDescription && (
                <div>
                  <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs uppercase tracking-wide text-[#e5e4e2]/50">{SERVICE_AI_LABELS.seoDescription}</span>
                    {usedButton('seoDescription', 'Wstaw', () => apply('seoDescription', { field: 'seoDescription', value: r.seoDescription! }))}
                  </div>
                  <p className="text-sm text-[#e5e4e2]">{r.seoDescription}</p>
                  {counter(r.seoDescription, SERVICE_AI_LIMITS.seoDescriptionMin, SERVICE_AI_LIMITS.seoDescription)}
                </div>
              )}
              {r?.seoKeywords && r.seoKeywords.length > 0 && (
                <div>
                  <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs uppercase tracking-wide text-[#e5e4e2]/50">{SERVICE_AI_LABELS.seoKeywords}</span>
                    <div className="flex gap-2">
                      {form.seoKeywords.trim() && usedButton('kw+', 'Dopisz', () => apply('kw+', { field: 'seoKeywords', value: r.seoKeywords!, mode: 'append' }), false)}
                      {usedButton('kw', form.seoKeywords.trim() ? 'Zastąp' : 'Wstaw', () => apply('kw', { field: 'seoKeywords', value: r.seoKeywords!, mode: 'replace' }))}
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {r.seoKeywords.map((item) => <span key={item} className="rounded-full bg-[#d3bb73]/10 px-2.5 py-1 text-xs text-[#d3bb73]">{item}</span>)}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
        <div className="flex items-center justify-between gap-3 border-t border-[#d3bb73]/20 px-6 py-4">
          <p className="text-xs text-[#e5e4e2]/45">Wstawione propozycje trafiają do formularza — zapisz usługę przyciskiem „Zapisz”.</p>
          <button type="button" onClick={onClose} className="rounded-lg border border-[#d3bb73]/20 px-4 py-2 text-[#e5e4e2] hover:border-[#d3bb73]/40">Zamknij</button>
        </div>
      </div>
    </div>
  );
}
