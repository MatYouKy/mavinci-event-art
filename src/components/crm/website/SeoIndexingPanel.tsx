'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { AlertTriangle, ArrowLeft, CheckCircle2, Copy, ExternalLink, Map as MapIcon, RefreshCw, Search, Send, XCircle } from 'lucide-react';
import { supabase } from '@/lib/supabase/browser';
import { useSnackbar } from '@/contexts/SnackbarContext';
import { useGlobalLoader } from '@/contexts/GlobalLoaderContext';
import SeoAiPanel from './SeoAiPanel';
import SeoSchedulePanel, { type SeoSchedule } from './SeoSchedulePanel';

/*
 * Strona → „SEO i indeksowanie”: harmonogram zgłoszeń do Google (lista na dziś i plan kolejnych dni — `SeoSchedulePanel`),
 * analiza AI, lista kontrolna SEO i adresy z map strony do zgłoszenia w Google Search Console („Sprawdź adres URL” →
 * „Poproś o zindeksowanie”). Ten sam widok na Macu (Strona → SEO i indeksowanie); lista na dziś — także w telefonie.
 * Strony marek (u350): mavinci.pl i domeny marek z „Moje firmy” (eventrulers.pl, nastrojowo-event.pl…) — wybór strony
 * w nagłówku (`?site=` w adresie, np. z powiadomienia); każda ma własne zgłoszenia, harmonogram i analizy.
 */

type Status = 'new' | 'changed' | 'stale' | 'requested' | 'indexed' | 'problem' | 'unknown';
type SeoUrl = {
  url: string; path: string; group: string; lastmod: string | null; status: Status; requestedAt: string | null; requestedByName: string | null;
  google: { verdict: string | null; state: string | null; lastCrawl: string | null; checkedAt: string | null } | null;
};
type SeoCheck = { id: string; level: 'ok' | 'warning' | 'problem'; title: string; detail: string; href: string | null };
type GoogleSitemap = { path: string; lastSubmitted: string | null; lastDownloaded: string | null; pending: boolean; errors: number; warnings: number; submitted: number; indexed: number | null };
type SeoState = {
  site: string; sites: SeoSite[];
  access: { canEdit: boolean }; google: { connected: boolean; problem: string | null; property: string | null; via: string | null };
  inspectBase: string; dailyLimit: number; requestedToday: number; urls: SeoUrl[]; checks: SeoCheck[]; inspectProblem?: string | null;
  sitemapsConsoleUrl: string; sitemapFiles: Array<{ url: string; label: string }>; googleSitemaps: GoogleSitemap[] | null; canSubmitSitemap: boolean;
  schedule: SeoSchedule | null; scheduleProblem: string | null;
};
type SeoSite = { key: string; name: string; origin: string; own: boolean };
type Filter = 'todo' | 'unknown' | 'requested' | 'indexed' | 'all';

const STATUS: Record<Status, { label: string; className: string }> = {
  new: { label: 'Pilne — nowa lub zmieniona', className: 'bg-amber-400/15 text-amber-200' },
  changed: { label: 'Pilne — zmieniona po zgłoszeniu', className: 'bg-amber-400/15 text-amber-200' },
  stale: { label: 'Pilne — zmieniona po pobraniu przez Google', className: 'bg-amber-400/15 text-amber-200' },
  problem: { label: 'Pilne — nie ma jej w Google', className: 'bg-red-500/15 text-red-200' },
  unknown: { label: 'Niezgłaszana (starsza)', className: 'bg-white/10 text-[#e5e4e2]/70' },
  requested: { label: 'Zgłoszona', className: 'bg-sky-400/15 text-sky-200' },
  indexed: { label: 'W indeksie Google', className: 'bg-emerald-500/15 text-emerald-200' },
};
const FILTERS: Array<[Filter, string]> = [['todo', 'Pilne do zgłoszenia'], ['unknown', 'Niezgłaszane'], ['requested', 'Zgłoszone'], ['indexed', 'W indeksie'], ['all', 'Wszystkie']];
const TODO: Status[] = ['new', 'changed', 'stale', 'problem'];
const button = 'inline-flex items-center gap-1.5 rounded-lg border border-[#d3bb73]/20 bg-[#d3bb73]/5 px-2.5 py-1.5 text-xs text-[#d3bb73] hover:bg-[#d3bb73]/15 disabled:opacity-40';
const date = (value: string | null) => (value ? new Date(value).toLocaleDateString('pl-PL') : '');

async function call<T>(method: 'GET' | 'POST', body?: Record<string, unknown>, op = 'seo', site = ''): Promise<T> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error('Sesja wygasła. Zaloguj się ponownie.');
  const query = `op=${op}${site ? `&site=${encodeURIComponent(site)}` : ''}`;
  const response = await fetch(method === 'GET' ? `/bridge/native/v1/website?${query}` : '/bridge/native/v1/website', {
    method, cache: 'no-store',
    headers: { Authorization: `Bearer ${token}`, 'x-mavinci-client': 'web', ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload?.error || 'Operacja nie powiodła się.');
  return payload as T;
}

export default function SeoIndexingPanel() {
  const { showSnackbar } = useSnackbar();
  const { showLoader, hideLoader } = useGlobalLoader();
  const [state, setState] = useState<SeoState | null>(null);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState<Filter>('todo');
  const [group, setGroup] = useState('');
  const [query, setQuery] = useState('');
  // Strona marki: null — jeszcze nieodczytana z adresu (`?site=`), '' — mavinci.pl.
  const [site, setSite] = useState<string | null>(null);
  useEffect(() => { setSite(new URLSearchParams(window.location.search).get('site') || ''); }, []);

  const load = useCallback(async () => {
    if (site === null) return;
    try {
      setState(await call<SeoState>('GET', undefined, 'seo', site));
      setError('');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Nie udało się pobrać danych SEO.');
    }
  }, [site]);
  useEffect(() => { void load(); }, [load]);
  const poll = useCallback(async () => (await call<{ status: string }>('GET', undefined, 'seoPlanStatus', site || '')).status, [site]);

  const changeSite = (key: string) => {
    const next = state?.sites.find((item) => item.key === key)?.own ? '' : key;
    setState(null);
    setGroup('');
    setQuery('');
    setSite(next);
    window.history.replaceState(null, '', next ? `?site=${encodeURIComponent(next)}` : window.location.pathname);
  };

  const run = async (title: string, body: Record<string, unknown>, success: string) => {
    showLoader(title);
    try {
      const next = await call<SeoState>('POST', { ...body, site: state?.site || site || undefined });
      setState(next);
      showSnackbar(next.inspectProblem ? `${success} Część adresów: ${next.inspectProblem}` : success, next.inspectProblem ? 'warning' : 'success');
    } catch (cause) {
      showSnackbar(cause instanceof Error ? cause.message : 'Operacja nie powiodła się.', 'error');
    } finally {
      hideLoader();
    }
  };

  const groups = useMemo(() => Array.from(new Set((state?.urls || []).map((item) => item.group))), [state]);
  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return (state?.urls || [])
      .filter((item) => filter === 'all' || (filter === 'todo' ? TODO.includes(item.status) : item.status === filter))
      .filter((item) => !group || item.group === group)
      .filter((item) => !needle || item.path.toLowerCase().includes(needle));
  }, [state, filter, group, query]);
  const counts = useMemo(() => ({
    todo: (state?.urls || []).filter((item) => TODO.includes(item.status)).length,
    unknown: (state?.urls || []).filter((item) => item.status === 'unknown').length,
    requested: (state?.urls || []).filter((item) => item.status === 'requested').length,
    indexed: (state?.urls || []).filter((item) => item.status === 'indexed').length,
    all: state?.urls.length || 0,
  }), [state]);

  // „Zgłoś”: od razu karta „Sprawdź adres URL” w Search Console (przed jakimkolwiek await — inaczej przeglądarka blokuje okno),
  // adres w schowku i oznaczenie jako zgłoszony. W Search Console zostaje jedno kliknięcie „Poproś o zindeksowanie”.
  const submit = (url: string) => {
    window.open(`${state?.inspectBase || ''}${encodeURIComponent(url)}`, '_blank', 'noopener,noreferrer');
    void navigator.clipboard?.writeText(url).catch(() => undefined);
    if (!canEdit) {
      showSnackbar('Adres skopiowany — w Search Console kliknij „Poproś o zindeksowanie”.', 'info');
      return;
    }
    void run('Zapisuję zgłoszenie', { op: 'seoRequested', urls: [url], requested: true },
      'Otwarto Search Console — kliknij tam „Poproś o zindeksowanie”. Adres oznaczony jako zgłoszony.');
  };
  const copy = (url: string) => void navigator.clipboard?.writeText(url).then(() => showSnackbar('Skopiowano adres', 'success'));

  const canEdit = Boolean(state?.access.canEdit);
  const limitReached = Boolean(state && state.requestedToday >= state.dailyLimit);

  return (
    <main className="min-h-screen bg-[#0f1119] p-4 text-[#e5e4e2] md:p-6">
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <Link href="/crm/page?tab=website" className="inline-flex items-center gap-1 text-sm text-[#d3bb73] hover:underline"><ArrowLeft className="h-4 w-4" />Strona</Link>
        <h1 className="flex-1 text-2xl font-light uppercase">SEO i indeksowanie</h1>
        {state && state.sites.length > 1 && <select value={state.site} onChange={(event) => changeSite(event.target.value)} aria-label="Strona marki"
          className="rounded-lg border border-[#d3bb73]/30 bg-[#0f1119] px-3 py-1.5 text-sm text-[#d3bb73]">
          {state.sites.map((item) => <option key={item.key} value={item.key}>{item.name} — {item.key}</option>)}
        </select>}
        <button type="button" className={button} onClick={() => void load()}><RefreshCw className="h-3.5 w-3.5" />Odśwież</button>
      </div>
      {error && <p role="alert" className="mb-4 rounded-lg border border-red-400/30 bg-red-500/10 p-3 text-sm text-red-200">{error}</p>}
      {!state && !error && <p className="text-sm text-[#e5e4e2]/50">Ładowanie…</p>}
      {state && <>
        {state.schedule && <SeoSchedulePanel schedule={state.schedule} own={Boolean(state.sites.find((item) => item.key === state.site)?.own)}
          requestedToday={state.requestedToday} inspectBase={state.inspectBase}
          onRun={run} onSubmit={submit} onCopy={copy} onPoll={poll} onReload={load} />}
        {!state.schedule && state.scheduleProblem && <p className="mb-4 rounded-lg border border-amber-400/30 bg-amber-500/10 p-3 text-sm text-amber-100">
          Harmonogram zgłoszeń jest niedostępny: {state.scheduleProblem}</p>}
        <SeoAiPanel key={state.site} googleConnected={state.google.connected} site={state.site}
          origin={state.sites.find((item) => item.key === state.site)?.origin || ''} own={Boolean(state.sites.find((item) => item.key === state.site)?.own)} />

        <section className="mb-6" aria-labelledby="seo-checks">
          <h2 id="seo-checks" className="mb-3 text-lg font-light uppercase">SEO — lista kontrolna</h2>
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {state.checks.map((item) => {
              const Icon = item.level === 'ok' ? CheckCircle2 : item.level === 'warning' ? AlertTriangle : XCircle;
              const color = item.level === 'ok' ? 'text-emerald-300' : item.level === 'warning' ? 'text-amber-300' : 'text-red-300';
              return <div key={item.id} className="rounded-xl border border-[#d3bb73]/10 bg-[#1c1f33] p-4">
                <div className="flex items-start gap-2"><Icon className={`mt-0.5 h-4 w-4 shrink-0 ${color}`} /><span className="text-sm text-white">{item.title}</span></div>
                <p className="mt-2 text-xs leading-5 text-[#e5e4e2]/65">{item.detail}</p>
                {item.href && <Link href={item.href} className="mt-2 inline-block text-xs text-[#d3bb73] underline">Przejdź</Link>}
              </div>;
            })}
          </div>
        </section>

        <section className="mb-6 rounded-xl border border-[#d3bb73]/10 bg-[#1c1f33] p-4" aria-labelledby="seo-sitemaps">
          <div className="flex flex-wrap items-center gap-2">
            <h2 id="seo-sitemaps" className="flex flex-1 items-center gap-2 text-lg font-light uppercase"><MapIcon className="h-4 w-4 text-[#d3bb73]" />Mapa strony</h2>
            <a href={state.sitemapsConsoleUrl} target="_blank" rel="noreferrer" className={button}><ExternalLink className="h-3.5 w-3.5" />Mapy witryn w Search Console</a>
            {canEdit && state.canSubmitSitemap && <button type="button" className={button}
              onClick={() => void run('Wysyłam mapę strony do Google', { op: 'seoSitemapSubmit' }, 'Mapa strony wysłana do Google.')}><Send className="h-3.5 w-3.5" />Wyślij mapę do Google</button>}
          </div>
          <p className="mt-2 text-xs text-[#e5e4e2]/55">
            Do Google wysyłasz jeden adres — indeks map (pierwszy poniżej); pozostałe Google pobiera sam.
            {state.google.connected && !state.canSubmitSitemap ? ' Aby wysyłać mapę z CRM, w ustawieniach marketingu kliknij „Odśwież dostęp” przy Google i zgódź się na zarządzanie Search Console.' : ''}
          </p>
          <div className="mt-3 grid gap-1.5 md:grid-cols-2">
            {state.sitemapFiles.map((file, index) => <div key={file.url} className={`flex items-center gap-2 rounded-lg px-3 py-1.5 text-sm ${index === 0 ? 'bg-[#d3bb73]/10' : 'bg-[#0f1119]'}`}>
              <span className="min-w-0 flex-1"><span className="block truncate text-white">{file.url}</span><span className="text-[11px] text-[#e5e4e2]/45">{file.label}</span></span>
              <button type="button" className={button} title="Kopiuj adres" onClick={() => void navigator.clipboard?.writeText(file.url).then(() => showSnackbar('Skopiowano adres mapy', 'success'))}><Copy className="h-3.5 w-3.5" />Kopiuj</button>
              <a href={file.url} target="_blank" rel="noreferrer" className={button} title="Otwórz"><ExternalLink className="h-3.5 w-3.5" /></a>
            </div>)}
          </div>
          {state.googleSitemaps && <div className="mt-3 space-y-1 text-xs text-[#e5e4e2]/70">
            {state.googleSitemaps.length === 0 && <p>Google nie ma jeszcze żadnej mapy tej strony — wyślij indeks map.</p>}
            {state.googleSitemaps.map((item) => <p key={item.path}>
              <span className="text-white">{item.path}</span> — wysłana {date(item.lastSubmitted) || '—'}, pobrana przez Google {date(item.lastDownloaded) || (item.pending ? 'w kolejce' : '—')},
              {' '}adresów {item.submitted}{item.indexed !== null ? `, w indeksie ${item.indexed}` : ''}{item.errors ? `, błędy: ${item.errors}` : ''}{item.warnings ? `, ostrzeżenia: ${item.warnings}` : ''}
            </p>)}
          </div>}
        </section>

        <section aria-labelledby="seo-indexing">
          <h2 id="seo-indexing" className="text-lg font-light uppercase">Indeksowanie w Google</h2>
          <p className="mt-2 max-w-4xl text-xs leading-5 text-[#e5e4e2]/60">
            Adresy z map strony. „Pilne” — strony nowe lub zmienione w ostatnich 30 dniach, zmienione po zgłoszeniu i takie, których Google nie indeksuje (najświeższe na górze).
            „Zgłoś w Google” otwiera „Sprawdź adres URL” w Search Console, kopiuje adres i oznacza go jako zgłoszony — w Search Console kliknij tylko „Poproś o zindeksowanie”.
            Google przyjmuje ok. {state.dailyLimit} zgłoszeń dziennie. Starsze, niezgłaszane strony Google zwykle zna z mapy strony — zgłaszaj je, gdy zostanie limit.
            {state.google.connected ? ' „Sprawdź w Google” pokazuje, czy adres jest już w indeksie.' : ' Po połączeniu Google w ustawieniach marketingu zobaczysz tu też, czy adres jest w indeksie.'}
          </p>
          <div className={`mt-3 inline-flex rounded-lg px-3 py-1.5 text-xs ${limitReached ? 'bg-amber-400/15 text-amber-200' : 'bg-white/5 text-[#e5e4e2]/70'}`}>
            Dziś oznaczono jako zgłoszone: {state.requestedToday} / ok. {state.dailyLimit}{limitReached ? ' — resztę zgłoś jutro' : ''}
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-2">
            {FILTERS.map(([id, label]) => <button key={id} type="button" onClick={() => setFilter(id)}
              className={`rounded-lg border px-3 py-1.5 text-sm ${filter === id ? 'border-[#d3bb73]/60 bg-[#d3bb73]/15 text-[#d3bb73]' : 'border-[#d3bb73]/15 text-[#e5e4e2]/70'}`}>{label} ({counts[id]})</button>)}
            <select value={group} onChange={(event) => setGroup(event.target.value)} className="rounded-lg border border-[#d3bb73]/15 bg-[#0f1119] px-3 py-1.5 text-sm">
              <option value="">Wszystkie sekcje</option>
              {groups.map((name) => <option key={name} value={name}>{name}</option>)}
            </select>
            <label className="relative"><Search className="absolute left-2.5 top-2 h-4 w-4 text-[#e5e4e2]/40" />
              <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Szukaj adresu" className="rounded-lg border border-[#d3bb73]/15 bg-[#0f1119] py-1.5 pl-8 pr-3 text-sm" /></label>
            {canEdit && state.google.connected && visible.length > 0 && <button type="button" className={button}
              onClick={() => void run('Sprawdzam adresy w Google', { op: 'seoInspect', urls: visible.slice(0, 40).map((item) => item.url) }, 'Sprawdzono w Google.')}>
              <Search className="h-3.5 w-3.5" />Sprawdź widoczne w Google{visible.length > 40 ? ' (40 pierwszych)' : ''}</button>}
          </div>
          <div className="mt-3 overflow-hidden rounded-xl border border-[#d3bb73]/10">
            {visible.length === 0 && <p className="p-6 text-center text-sm text-[#e5e4e2]/50">{filter === 'todo' ? 'Brak pilnych adresów — nowe i zmienione strony są zgłoszone.' : 'Brak adresów.'}</p>}
            {visible.map((item) => <div key={item.url} className="flex flex-wrap items-center gap-3 border-b border-[#d3bb73]/10 bg-[#1c1f33] px-4 py-2.5 last:border-b-0">
              <div className="min-w-0 flex-1">
                <a href={item.url} target="_blank" rel="noreferrer" className="block truncate text-sm text-white hover:text-[#d3bb73]">{item.path}</a>
                <span className="text-[11px] text-[#e5e4e2]/45">{item.group}{item.lastmod ? ` · zmiana ${date(item.lastmod)}` : ''}
                  {item.requestedAt ? ` · zgłoszona ${date(item.requestedAt)}${item.requestedByName ? ` (${item.requestedByName})` : ''}` : ''}
                  {item.google?.state ? ` · Google: ${item.google.state}${item.google.checkedAt ? ` (${date(item.google.checkedAt)})` : ''}` : ''}</span>
              </div>
              <span className={`rounded-full px-2 py-0.5 text-[11px] ${STATUS[item.status].className}`}>{STATUS[item.status].label}</span>
              <button type="button" className={button} title="Kopiuj adres" onClick={() => void navigator.clipboard?.writeText(item.url).then(() => showSnackbar('Skopiowano adres', 'success'))}><Copy className="h-3.5 w-3.5" /></button>
              {item.status === 'requested' || item.status === 'indexed'
                ? <a href={`${state.inspectBase}${encodeURIComponent(item.url)}`} target="_blank" rel="noreferrer" className={button}><ExternalLink className="h-3.5 w-3.5" />Search Console</a>
                : <button type="button" className={`${button} border-emerald-400/40 bg-emerald-500/10 text-emerald-200`} onClick={() => submit(item.url)}
                    title="Otwiera „Sprawdź adres URL” w Search Console, kopiuje adres i oznacza go jako zgłoszony"><Send className="h-3.5 w-3.5" />Zgłoś w Google</button>}
              {canEdit && state.google.connected && <button type="button" className={button}
                onClick={() => void run('Sprawdzam w Google', { op: 'seoInspect', urls: [item.url] }, 'Sprawdzono w Google.')}>Sprawdź w Google</button>}
              {canEdit && item.status === 'requested' && <button type="button" className={button}
                onClick={() => void run('Cofam oznaczenie', { op: 'seoRequested', urls: [item.url], requested: false }, 'Cofnięto oznaczenie zgłoszenia.')}>Cofnij zgłoszenie</button>}
            </div>)}
          </div>
        </section>
      </>}
    </main>
  );
}
