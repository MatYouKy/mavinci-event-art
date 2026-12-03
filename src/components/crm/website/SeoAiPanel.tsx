'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Copy, Sparkles } from 'lucide-react';
import { supabase } from '@/lib/supabase/browser';
import { useSnackbar } from '@/contexts/SnackbarContext';
import { useGlobalLoader } from '@/contexts/GlobalLoaderContext';

/*
 * SEO i indeksowanie → „Analiza AI”: raport z danych Google Search Console (28 dni), treści stron i wyszukiwania konkurencji —
 * priorytety, strony z za małą treścią, poprawki tytułów i opisów, pomysły na treści, wnioski z konkurencji. Mac — to samo.
 */

type Report = {
  summary: string;
  priorities: Array<{ title: string; why: string; action: string; pages: string[]; impact: string }>;
  thinContent: Array<{ page: string; problem: string; add: string }>;
  titleFixes: Array<{ page: string; title: string; description: string; reason: string }>;
  contentIdeas: Array<{ topic: string; type: string; queries: string[]; why: string }>;
  competitors: Array<{ query: string; competitor: string; url: string; strengths: string; action: string }>;
};
type Totals = { clicks: number; impressions: number };
type Current = {
  status: 'running' | 'ready' | 'failed'; error: string | null; id: string; createdAt: string; createdByName: string | null; periodStart: string; periodEnd: string; model: string; report: Report;
  data: { totals?: Totals; previousTotals?: Totals; sitemap?: { urls: number; withoutImpressions: number }; competitorProblem?: string | null };
};
type State = { canRun: boolean; runProblem: string | null; reports: Array<{ id: string; createdAt: string; status: string; createdByName: string | null }>; current: Current | null };

const IMPACT: Record<string, string> = { wysoki: 'bg-red-500/15 text-red-200', średni: 'bg-amber-400/15 text-amber-200', niski: 'bg-white/10 text-[#e5e4e2]/70' };
const button = 'inline-flex items-center gap-1.5 rounded-lg border border-[#d3bb73]/20 bg-[#d3bb73]/5 px-2.5 py-1.5 text-xs text-[#d3bb73] hover:bg-[#d3bb73]/15 disabled:opacity-40';
const when = (value: string) => new Date(value).toLocaleString('pl-PL', { dateStyle: 'short', timeStyle: 'short' });
const change = (now = 0, before = 0) => (before ? `${now >= before ? '+' : ''}${Math.round(((now - before) / before) * 100)}%` : '—');

async function call<T>(query: string, body?: Record<string, unknown>): Promise<T> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error('Sesja wygasła. Zaloguj się ponownie.');
  const response = await fetch(body ? '/bridge/native/v1/website' : `/bridge/native/v1/website?${query}`, {
    method: body ? 'POST' : 'GET', cache: 'no-store',
    headers: { Authorization: `Bearer ${token}`, 'x-mavinci-client': 'web', ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload?.error || 'Operacja nie powiodła się.');
  return payload as T;
}

/** `site` — domena strony marki (analizy osobno dla każdej), `origin` — adres strony (linki do podstron), `own` — mavinci.pl. */
export default function SeoAiPanel({ googleConnected, site, origin, own }: { googleConnected: boolean; site: string; origin: string; own: boolean }) {
  const { showSnackbar } = useSnackbar();
  const { showLoader, hideLoader } = useGlobalLoader();
  const [state, setState] = useState<State | null>(null);
  const siteQuery = `&site=${encodeURIComponent(site)}`;

  const load = useCallback(async (id?: string) => {
    try {
      setState(await call<State>(`op=seoAi${siteQuery}${id ? `&id=${encodeURIComponent(id)}` : ''}`));
    } catch (cause) {
      showSnackbar(cause instanceof Error ? cause.message : 'Nie udało się pobrać analiz AI.', 'error');
    }
  }, [showSnackbar, siteQuery]);
  useEffect(() => { void load(); }, [load]);

  // Analiza w toku (2–5 minut, serwer liczy w tle) — odświeżanie co 6 s, aż będzie gotowa albo nieudana.
  const runningId = state?.current?.status === 'running' ? state.current.id : null;
  useEffect(() => {
    if (!runningId) return undefined;
    const timer = window.setInterval(() => {
      void call<State>(`op=seoAi${siteQuery}&id=${encodeURIComponent(runningId)}`).then((next) => {
        setState(next);
        if (next.current?.status === 'ready') showSnackbar('Analiza AI gotowa', 'success');
        if (next.current?.status === 'failed') showSnackbar(next.current.error || 'Analiza AI nie powiodła się.', 'error');
      }).catch(() => undefined);
    }, 6000);
    return () => window.clearInterval(timer);
  }, [runningId, showSnackbar, siteQuery]);

  const run = async () => {
    showLoader('Uruchamiam analizę AI');
    try {
      setState(await call<State>('', { op: 'seoAiRun', site }));
      showSnackbar('Analiza ruszyła — potrwa 2–5 minut, wynik pojawi się tutaj.', 'info');
    } catch (cause) {
      showSnackbar(cause instanceof Error ? cause.message : 'Analiza nie powiodła się.', 'error');
    } finally {
      hideLoader();
    }
  };
  const copy = (value: string) => void navigator.clipboard?.writeText(value).then(() => showSnackbar('Skopiowano', 'success'));

  const current = state?.current;
  const report = current?.report;
  const runDisabled = !state?.canRun || !googleConnected || Boolean(runningId);
  return (
    <section className="mb-6 rounded-xl border border-[#d3bb73]/20 bg-[#1c1f33] p-4" aria-labelledby="seo-ai">
      <div className="flex flex-wrap items-center gap-2">
        <h2 id="seo-ai" className="flex flex-1 items-center gap-2 text-lg font-light uppercase"><Sparkles className="h-4 w-4 text-[#d3bb73]" />Analiza AI</h2>
        {state && state.reports.length > 1 && <select value={current?.id || ''} onChange={(event) => void load(event.target.value)}
          className="rounded-lg border border-[#d3bb73]/15 bg-[#0f1119] px-3 py-1.5 text-sm">
          {state.reports.map((item) => <option key={item.id} value={item.id}>{when(item.createdAt)}{item.createdByName ? ` — ${item.createdByName}` : ''}{item.status === 'failed' ? ' (nieudana)' : item.status === 'running' ? ' (w toku)' : ''}</option>)}
        </select>}
        <button type="button" className={`${button} border-[#d3bb73]/50 bg-[#d3bb73]/15`} disabled={runDisabled} onClick={() => void run()}
          title={!googleConnected ? 'Najpierw połącz Google Search Console' : state?.runProblem || ''}><Sparkles className="h-3.5 w-3.5" />Analizuj z AI</button>
      </div>
      <p className="mt-2 text-xs text-[#e5e4e2]/55">
        AI analizuje dane z Google Search Console z ostatnich 28 dni (frazy, strony, pozycje, kliknięcia — wobec poprzednich 28 dni), treść naszych stron (długość, nagłówki, tytuły)
        i stronę konkurencji widoczną w wyszukiwaniu dla fraz, na których jesteśmy blisko pierwszej strony. Konkurencja to obraz z wyszukiwania w sieci, nie dokładne pozycje Google.
        {!googleConnected ? ' Analiza wymaga połączenia z Google Search Console.' : state?.runProblem ? ` ${state.runProblem}` : ''}
      </p>
      {!current && state && <p className="mt-3 text-sm text-[#e5e4e2]/60">Brak analiz — kliknij „Analizuj z AI”.</p>}
      {current?.status === 'running' && <p className="mt-3 flex items-center gap-2 rounded-lg bg-[#d3bb73]/10 p-3 text-sm text-[#d3bb73]">
        <Sparkles className="h-4 w-4 animate-pulse" />Analiza w toku (rozpoczęta {when(current.createdAt)}) — zwykle 2–5 minut. Możesz w tym czasie korzystać z CRM.</p>}
      {current?.status === 'failed' && <p role="alert" className="mt-3 rounded-lg border border-red-400/30 bg-red-500/10 p-3 text-sm text-red-200">{current.error || 'Analiza nie powiodła się.'}</p>}
      {current?.status === 'ready' && report && <div className="mt-4 space-y-5 text-sm">
        <div className="flex flex-wrap gap-2 text-xs">
          <span className="rounded-lg bg-white/5 px-2.5 py-1">Okres {current.periodStart} – {current.periodEnd}</span>
          {current.data.totals && <span className="rounded-lg bg-white/5 px-2.5 py-1">Kliknięcia {current.data.totals.clicks} ({change(current.data.totals.clicks, current.data.previousTotals?.clicks)})</span>}
          {current.data.totals && <span className="rounded-lg bg-white/5 px-2.5 py-1">Wyświetlenia {current.data.totals.impressions} ({change(current.data.totals.impressions, current.data.previousTotals?.impressions)})</span>}
          {current.data.sitemap && <span className="rounded-lg bg-white/5 px-2.5 py-1">Adresy bez wyświetleń: {current.data.sitemap.withoutImpressions} z {current.data.sitemap.urls}</span>}
          <span className="rounded-lg bg-white/5 px-2.5 py-1">{when(current.createdAt)}{current.createdByName ? ` · ${current.createdByName}` : ''}</span>
        </div>
        <p className="leading-6 text-[#e5e4e2]/85">{report.summary}</p>

        {report.priorities.length > 0 && <div>
          <h3 className="mb-2 text-xs uppercase tracking-widest text-[#d3bb73]">Priorytety</h3>
          <ol className="space-y-2">{report.priorities.map((item, index) => <li key={index} className="rounded-lg bg-[#0f1119] p-3">
            <div className="flex flex-wrap items-center gap-2"><span className="text-white">{index + 1}. {item.title}</span>
              <span className={`rounded-full px-2 py-0.5 text-[11px] ${IMPACT[item.impact] || IMPACT.niski}`}>wpływ: {item.impact}</span></div>
            <p className="mt-1 text-xs text-[#e5e4e2]/65">{item.why}</p>
            <p className="mt-1 text-xs text-[#e5e4e2]/85"><span className="text-[#d3bb73]">Co zrobić:</span> {item.action}</p>
            {item.pages.length > 0 && <p className="mt-1 text-[11px] text-[#e5e4e2]/45">{item.pages.join(' · ')}</p>}
          </li>)}</ol>
        </div>}

        {report.thinContent.length > 0 && <div>
          <h3 className="mb-2 text-xs uppercase tracking-widest text-[#d3bb73]">Strony z za małą treścią</h3>
          <ul className="space-y-2">{report.thinContent.map((item, index) => <li key={index} className="rounded-lg bg-[#0f1119] p-3">
            <a href={/^https?:\/\//.test(item.page) ? item.page : `${own ? '' : origin}/${item.page.replace(/^\/+/, '')}`} target="_blank" rel="noreferrer" className="text-white hover:text-[#d3bb73]">{item.page}</a>
            <p className="mt-1 text-xs text-[#e5e4e2]/65">{item.problem}</p>
            <p className="mt-1 text-xs text-[#e5e4e2]/85"><span className="text-[#d3bb73]">Dopisz:</span> {item.add}</p>
          </li>)}</ul>
        </div>}

        {report.titleFixes.length > 0 && <div>
          <h3 className="mb-2 text-xs uppercase tracking-widest text-[#d3bb73]">Tytuły i opisy w Google</h3>
          <ul className="space-y-2">{report.titleFixes.map((item, index) => <li key={index} className="rounded-lg bg-[#0f1119] p-3">
            <span className="text-white">{item.page}</span>
            <div className="mt-1 flex items-start gap-2 text-xs"><span className="flex-1"><span className="text-[#e5e4e2]/45">Tytuł ({item.title.length}): </span>{item.title}</span>
              <button type="button" className={button} onClick={() => copy(item.title)}><Copy className="h-3 w-3" /></button></div>
            <div className="mt-1 flex items-start gap-2 text-xs"><span className="flex-1"><span className="text-[#e5e4e2]/45">Opis ({item.description.length}): </span>{item.description}</span>
              <button type="button" className={button} onClick={() => copy(item.description)}><Copy className="h-3 w-3" /></button></div>
            <p className="mt-1 text-[11px] text-[#e5e4e2]/50">{item.reason}</p>
          </li>)}</ul>
          <p className="mt-1 text-[11px] text-[#e5e4e2]/45">Wklej w trybie edycji strony (Metadane strony); stronę główną zmienisz w Marketing → Social media → Wygląd marki.</p>
        </div>}

        {report.contentIdeas.length > 0 && <div>
          <h3 className="mb-2 text-xs uppercase tracking-widest text-[#d3bb73]">Pomysły na treści</h3>
          <ul className="space-y-2">{report.contentIdeas.map((item, index) => <li key={index} className="rounded-lg bg-[#0f1119] p-3">
            <div className="flex flex-wrap items-center gap-2"><span className="text-white">{item.topic}</span><span className="rounded-full bg-white/10 px-2 py-0.5 text-[11px]">{item.type}</span>
              {own && item.type === 'poradnik' && <Link href="/crm/marketing/poradniki" className="text-[11px] text-[#d3bb73] underline">Poradniki → Szkic z AI</Link>}
              {own && item.type === 'realizacja' && <Link href="/crm/marketing/portfolio" className="text-[11px] text-[#d3bb73] underline">Realizacje</Link>}</div>
            <p className="mt-1 text-xs text-[#e5e4e2]/65">{item.why}</p>
            {item.queries.length > 0 && <p className="mt-1 text-[11px] text-[#e5e4e2]/45">Frazy: {item.queries.join(', ')}</p>}
          </li>)}</ul>
        </div>}

        <div>
          <h3 className="mb-2 text-xs uppercase tracking-widest text-[#d3bb73]">Konkurencja w wyszukiwaniu</h3>
          {report.competitors.length === 0 ? <p className="text-xs text-[#e5e4e2]/55">{current.data.competitorProblem ? `Wyszukiwanie konkurencji nie powiodło się: ${current.data.competitorProblem}` : 'Brak wniosków z konkurencji w tej analizie.'}</p>
            : <ul className="space-y-2">{report.competitors.map((item, index) => <li key={index} className="rounded-lg bg-[#0f1119] p-3">
              <div className="flex flex-wrap items-center gap-2 text-xs"><span className="text-[#e5e4e2]/45">„{item.query}”</span>
                <a href={item.url} target="_blank" rel="noreferrer" className="text-white underline hover:text-[#d3bb73]">{item.competitor}</a></div>
              <p className="mt-1 text-xs text-[#e5e4e2]/65">{item.strengths}</p>
              <p className="mt-1 text-xs text-[#e5e4e2]/85"><span className="text-[#d3bb73]">U nas:</span> {item.action}</p>
            </li>)}</ul>}
        </div>
      </div>}
    </section>
  );
}
