'use client';

import { useEffect } from 'react';
import { CalendarClock, CheckCircle2, Copy, ExternalLink, Flag, History, Loader2, RotateCcw, Search, Send, Wrench } from 'lucide-react';

/*
 * SEO i indeksowanie → „Harmonogram zgłoszeń do Google” (u349; Mac — `WebsiteSeoScheduleView.swift`, telefon —
 * `SeoIndexingScreen.tsx`). Google przyjmuje ok. 10 próśb o zindeksowanie dziennie, więc codziennie o wybranej godzinie
 * CRM układa listę kolejnych stron według znaczenia dla ruchu, sprawdza w Google, których jeszcze nie ma w indeksie,
 * i wysyła powiadomienie. Przy każdej stronie „Zgłoś w Google” (Search Console → „Poproś o zindeksowanie”). Niżej — plan
 * kolejnych dni i strony, którym zgłoszenie nie pomoże, dopóki ich nie poprawimy (`websiteSeoSchedule.server.ts`).
 * u351: podsumowanie (w indeksie, czeka na Google, do zgłoszenia, błędy), faza harmonogramu (wszystko zgłoszone / indeksowanie
 * zakończone), „Błędy i problemy” z opisem, co się stało, i dziennik zdarzeń.
 */

export type SeoPlanItem = {
  url: string; path: string; label: string; reason: string; score: number; status: string; done: boolean; indexed: boolean; requestedAt: string | null;
  since?: string | null;
};
export type SeoIndexEvent = { id: string; at: string; kind: string; url: string | null; path: string | null; message: string; byName: string | null };
export type SeoSchedule = {
  enabled: boolean; dailyLimit: number; sendHour: number; recipients: Array<{ id: string; name: string }>; notifyMe: boolean;
  canEdit: boolean; googleConnected: boolean;
  today: {
    day: string; status: 'none' | 'preparing' | 'ready' | 'failed'; error: string | null; items: SeoPlanItem[]; source: string | null;
    createdByName: string | null; finishedAt: string | null; checked: number; skipped: number;
  };
  upcoming: Array<{ day: string; items: SeoPlanItem[] }>; remaining: number; daysNeeded: number; needsFix: SeoPlanItem[];
  phase?: 'active' | 'submitted' | 'done'; phaseAt?: string | null;
  summary?: { total: number; indexed: number; waiting: number; queue: number; errors: number };
  events?: SeoIndexEvent[];
};

type Props = {
  schedule: SeoSchedule;
  /** mavinci.pl (kolejność: Olsztyn, region, oferty MAVINCI) — inne strony marek mają kolejność ogólną. */
  own: boolean;
  requestedToday: number;
  inspectBase: string;
  onRun: (title: string, body: Record<string, unknown>, success: string) => Promise<void>;
  onSubmit: (url: string) => void;
  onCopy: (url: string) => void;
  /** Stan listy na dziś (lekkie odpytywanie w czasie przygotowania). */
  onPoll: () => Promise<string>;
  onReload: () => Promise<void>;
};

const button = 'inline-flex items-center gap-1.5 rounded-lg border border-[#d3bb73]/20 bg-[#d3bb73]/5 px-2.5 py-1.5 text-xs text-[#d3bb73] hover:bg-[#d3bb73]/15 disabled:opacity-40';
const submitButton = `${button} border-emerald-400/40 bg-emerald-500/10 text-emerald-200`;
const HOURS = [8, 9, 10, 11, 12, 13, 14];
const LIMITS = Array.from({ length: 12 }, (_, index) => index + 1);

/** „Dziś — czwartek, 3 grudnia”, „Jutro — …”, „Sobota, 6 grudnia”. */
function dayLabel(day: string, today: string) {
  const at = (value: string) => Date.parse(`${value}T12:00:00Z`);
  const name = new Date(at(day)).toLocaleDateString('pl-PL', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
  const diff = Math.round((at(day) - at(today)) / 86_400_000);
  if (diff === 0) return `Dziś — ${name}`;
  if (diff === 1) return `Jutro — ${name}`;
  if (diff === 2) return `Pojutrze — ${name}`;
  return name.charAt(0).toUpperCase() + name.slice(1);
}

/** Rodzaje wpisów dziennika: nazwa i kolor. */
const EVENT_KINDS: Record<string, [string, string]> = {
  request: ['Zgłoszenie', 'text-sky-200'], request_undo: ['Cofnięcie', 'text-[#e5e4e2]/50'], indexed: ['W indeksie', 'text-emerald-200'],
  page_error: ['Błąd strony', 'text-amber-200'], page_fixed: ['Problem ustąpił', 'text-emerald-200'], inspect_error: ['Błąd sprawdzania', 'text-amber-200'],
  batch_failed: ['Nieudana lista', 'text-red-200'], phase: ['Harmonogram', 'text-[#d3bb73]'],
};
const stamp = (value: string | null | undefined) => (value
  ? new Date(value).toLocaleString('pl-PL', { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' }) : '');
const dateOnly = (value: string | null | undefined) => (value ? new Date(value).toLocaleDateString('pl-PL') : '');

const pages = (count: number) => (count === 1 ? 'strona' : [2, 3, 4].includes(count % 10) && ![12, 13, 14].includes(count % 100) ? 'strony' : 'stron');

export default function SeoSchedulePanel({ schedule, own, requestedToday, inspectBase, onRun, onSubmit, onCopy, onPoll, onReload }: Props) {
  const { today, canEdit } = schedule;
  const done = today.items.filter((item) => item.done || item.indexed).length;
  const limitReached = requestedToday >= schedule.dailyLimit;

  // Lista w przygotowaniu (sprawdzanie w Google) — co 5 s stan; po zakończeniu pełne odświeżenie panelu.
  useEffect(() => {
    if (today.status !== 'preparing') return undefined;
    let stopped = false;
    const timer = window.setInterval(() => {
      void onPoll().then((status) => {
        if (stopped || status === 'preparing') return;
        stopped = true;
        window.clearInterval(timer);
        void onReload();
      }).catch(() => undefined);
    }, 5000);
    return () => {
      stopped = true;
      window.clearInterval(timer);
    };
  }, [today.status, onPoll, onReload]);

  const save = (values: Record<string, unknown>, success: string) => onRun('Zapisuję harmonogram', { op: 'seoSchedule', ...values }, success);
  const prepare = () => onRun('Przygotowuję listę na dziś', { op: 'seoPlanPrepare' }, 'Przygotowuję listę — sprawdzam strony w Google.');

  const item = (entry: SeoPlanItem, index: number | null, compact: boolean) => (
    <div key={entry.url} className="flex flex-wrap items-start gap-3 border-b border-[#d3bb73]/10 px-4 py-2.5 last:border-b-0">
      {index !== null && <span className="mt-0.5 w-5 shrink-0 text-right text-xs text-[#e5e4e2]/40">{index + 1}.</span>}
      <div className="min-w-0 flex-1">
        <span className={`block ${compact ? 'text-sm' : 'text-sm font-medium'} text-white`}>{entry.label}</span>
        <a href={entry.url} target="_blank" rel="noreferrer" className="block truncate text-[11px] text-[#d3bb73]/80 hover:underline">{entry.path}</a>
        <span className="block text-[11px] leading-4 text-[#e5e4e2]/50">{entry.reason}</span>
      </div>
      {entry.indexed
        ? <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[11px] text-emerald-200">W indeksie Google</span>
        : entry.done
          ? <span className="inline-flex items-center gap-1 rounded-full bg-sky-400/15 px-2 py-0.5 text-[11px] text-sky-200"><CheckCircle2 className="h-3 w-3" />Zgłoszona</span>
          : null}
      <button type="button" className={button} title="Kopiuj adres" onClick={() => onCopy(entry.url)}><Copy className="h-3.5 w-3.5" /></button>
      {!entry.indexed && (entry.done
        ? <>
          <a href={`${inspectBase}${encodeURIComponent(entry.url)}`} target="_blank" rel="noreferrer" className={button}><ExternalLink className="h-3.5 w-3.5" />Search Console</a>
          {canEdit && <button type="button" className={button}
            onClick={() => void onRun('Cofam oznaczenie', { op: 'seoRequested', urls: [entry.url], requested: false }, 'Cofnięto oznaczenie zgłoszenia.')}>Cofnij</button>}
        </>
        : <button type="button" className={submitButton} onClick={() => onSubmit(entry.url)}
            title="Otwiera „Sprawdź adres URL” w Search Console, kopiuje adres i oznacza go jako zgłoszony"><Send className="h-3.5 w-3.5" />Zgłoś w Google</button>)}
    </div>
  );

  return (
    <section className="mb-6 rounded-xl border border-[#d3bb73]/20 bg-[#1c1f33] p-4" aria-labelledby="seo-schedule">
      <div className="flex flex-wrap items-center gap-2">
        <h2 id="seo-schedule" className="flex flex-1 items-center gap-2 text-lg font-light uppercase"><CalendarClock className="h-4 w-4 text-[#d3bb73]" />Harmonogram zgłoszeń do Google</h2>
        <span className={`rounded-full px-2.5 py-0.5 text-xs ${schedule.enabled ? 'bg-emerald-500/15 text-emerald-200' : 'bg-white/10 text-[#e5e4e2]/60'}`}>
          {schedule.enabled ? `Codziennie o ${schedule.sendHour}:00 — ${schedule.dailyLimit} ${pages(schedule.dailyLimit)}` : 'Wyłączony'}
        </span>
      </div>
      <p className="mt-2 max-w-4xl text-xs leading-5 text-[#e5e4e2]/60">
        Google przyjmuje ok. 10 próśb o zindeksowanie dziennie (osobno dla każdej domeny). Codziennie o wybranej godzinie CRM układa listę kolejnych stron —
        od najważniejszych dla ruchu: {own ? 'strona główna, Olsztyn i Warmia i Mazury, główne oferty, duże rynki' : 'strona główna, główne sekcje oferty, usługi i atrakcje'},
        strony z wyświetleniami w Google, nowe i zmienione — sprawdza w Google, których jeszcze nie ma w indeksie, i wysyła powiadomienie. Przy każdej stronie
        „Zgłoś w Google”, a w Search Console „Poproś o zindeksowanie” (Google nie pozwala zgłaszać zwykłych stron automatycznie).
        {!schedule.googleConnected ? ' Bez połączenia z Google Search Console lista nie sprawdza, które strony są już w indeksie — połącz Google w ustawieniach marketingu.' : ''}
      </p>

      {canEdit
        ? <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
          <label className="inline-flex items-center gap-2">
            <input type="checkbox" className="h-4 w-4 accent-[#d3bb73]" checked={schedule.enabled}
              onChange={(event) => void save({ enabled: event.target.checked }, event.target.checked ? 'Harmonogram włączony.' : 'Harmonogram wyłączony.')} />
            Codziennie przygotowuj listę
          </label>
          <label className="inline-flex items-center gap-2">Godzina
            <select value={schedule.sendHour} onChange={(event) => void save({ sendHour: Number(event.target.value) }, 'Zmieniono godzinę listy.')}
              className="rounded-lg border border-[#d3bb73]/15 bg-[#0f1119] px-2 py-1 text-sm">
              {HOURS.map((hour) => <option key={hour} value={hour}>{hour}:00</option>)}
            </select>
          </label>
          <label className="inline-flex items-center gap-2">Stron dziennie
            <select value={schedule.dailyLimit} onChange={(event) => void save({ dailyLimit: Number(event.target.value) }, 'Zmieniono liczbę stron dziennie.')}
              className="rounded-lg border border-[#d3bb73]/15 bg-[#0f1119] px-2 py-1 text-sm">
              {LIMITS.map((limit) => <option key={limit} value={limit}>{limit}</option>)}
            </select>
          </label>
          <label className="inline-flex items-center gap-2">
            <input type="checkbox" className="h-4 w-4 accent-[#d3bb73]" checked={schedule.notifyMe}
              onChange={(event) => void save({ notifyMe: event.target.checked }, event.target.checked ? 'Dostaniesz powiadomienie o liście.' : 'Wyłączono powiadomienie o liście.')} />
            Powiadamiaj mnie
          </label>
        </div>
        : <p className="mt-3 text-xs text-[#e5e4e2]/50">Harmonogram zmienia osoba z uprawnieniem do edycji strony WWW.</p>}
      <p className="mt-1.5 text-[11px] text-[#e5e4e2]/45">
        {schedule.recipients.length
          ? `Powiadomienie o liście: ${schedule.recipients.map((recipient) => recipient.name).join(', ')}. Dochodzi między 8:00 a 15:00.`
          : 'Nikt nie dostaje powiadomienia o liście — zaznacz „Powiadamiaj mnie”.'}
      </p>

      {schedule.summary && <div className="mt-4 flex flex-wrap gap-2 text-xs">
        <span className="rounded-full bg-emerald-500/15 px-2.5 py-1 text-emerald-200">W indeksie: {schedule.summary.indexed} z {schedule.summary.total}</span>
        <span className="rounded-full bg-sky-400/15 px-2.5 py-1 text-sky-200">Czeka na Google: {schedule.summary.waiting}</span>
        <span className="rounded-full bg-white/10 px-2.5 py-1 text-[#e5e4e2]/80">Do zgłoszenia: {schedule.summary.queue}</span>
        <span className={`rounded-full px-2.5 py-1 ${schedule.summary.errors ? 'bg-amber-400/15 text-amber-200' : 'bg-white/10 text-[#e5e4e2]/60'}`}>Błędy: {schedule.summary.errors}</span>
      </div>}
      {schedule.phase === 'submitted' && <p className="mt-3 flex items-start gap-2 rounded-lg border border-sky-400/30 bg-sky-500/10 px-3 py-2 text-sm text-sky-100">
        <Flag className="mt-0.5 h-4 w-4 shrink-0" />Wszystkie strony zgłoszone{schedule.phaseAt ? ` (${dateOnly(schedule.phaseAt)})` : ''} — czekam, aż Google je zindeksuje.
        Sprawdzam codziennie i dam znać, gdy indeksowanie się zakończy albo pojawi się błąd.
      </p>}
      {schedule.phase === 'done' && <p className="mt-3 flex items-start gap-2 rounded-lg border border-emerald-400/30 bg-emerald-500/10 px-3 py-2 text-sm text-emerald-100">
        <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />Indeksowanie zakończone{schedule.phaseAt ? ` ${dateOnly(schedule.phaseAt)}` : ''}.
        {schedule.summary?.errors ? ` Zostały błędy do poprawy: ${schedule.summary.errors} — niżej.` : ' Wszystkie strony są w indeksie Google.'}
        {' '}Harmonogram czuwa — wróci sam przy nowych lub zmienionych stronach i da znać o błędach.
      </p>}

      <div className="mt-4 overflow-hidden rounded-xl border border-[#d3bb73]/10 bg-[#0f1119]/60">
        <div className="flex flex-wrap items-center gap-3 border-b border-[#d3bb73]/10 px-4 py-3">
          <h3 className="flex-1 text-sm font-light uppercase text-white">{dayLabel(today.day, today.day)}</h3>
          {today.status === 'ready' && today.items.length > 0 && <>
            <span className="text-xs text-[#e5e4e2]/70">Zgłoszono {done} z {today.items.length}</span>
            <span className="h-1.5 w-32 overflow-hidden rounded-full bg-white/10">
              <span className="block h-full rounded-full bg-emerald-400" style={{ width: `${Math.round((done / today.items.length) * 100)}%` }} />
            </span>
          </>}
        </div>
        {today.status === 'preparing' && <p className="flex items-center gap-2 px-4 py-4 text-sm text-[#e5e4e2]/70">
          <Loader2 className="h-4 w-4 animate-spin text-[#d3bb73]" />Przygotowuję listę — sprawdzam w Google, których stron jeszcze nie ma w indeksie (zwykle do minuty).
        </p>}
        {today.status === 'failed' && <div className="flex flex-wrap items-center gap-3 px-4 py-4">
          <p className="flex-1 text-sm text-red-200">{today.error || 'Nie udało się przygotować listy.'}</p>
          {canEdit && <button type="button" className={button} onClick={() => void prepare()}><RotateCcw className="h-3.5 w-3.5" />Spróbuj ponownie</button>}
        </div>}
        {today.status === 'none' && <div className="flex flex-wrap items-center gap-3 px-4 py-4">
          <p className="flex-1 text-sm text-[#e5e4e2]/70">
            {schedule.enabled ? `Lista na dziś pojawi się o ${schedule.sendHour}:00 — podgląd w planie poniżej.` : 'Harmonogram jest wyłączony — listę na dziś możesz przygotować teraz.'}
          </p>
          {canEdit && <button type="button" className={button} onClick={() => void prepare()}><CalendarClock className="h-3.5 w-3.5" />Przygotuj listę na dziś teraz</button>}
        </div>}
        {today.status === 'ready' && today.items.length === 0 && <p className="px-4 py-4 text-sm text-[#e5e4e2]/70">
          {limitReached ? 'Dzisiejszy limit zgłoszeń jest już wykorzystany — kolejne strony jutro.'
            : schedule.phase === 'done' ? 'Indeksowanie zakończone — dziś nie ma nic do zgłoszenia.'
              : 'Wszystkie strony są w indeksie albo zgłoszone — dziś nie ma nic do zgłoszenia.'}
        </p>}
        {today.status === 'ready' && today.items.map((entry, index) => item(entry, index, false))}
        {today.status === 'ready' && <p className="border-t border-[#d3bb73]/10 px-4 py-2 text-[11px] text-[#e5e4e2]/45">
          {today.source === 'manual' ? `Przygotowana ręcznie${today.createdByName ? ` (${today.createdByName})` : ''}` : 'Przygotowana z harmonogramu'}
          {today.finishedAt ? ` o ${new Date(today.finishedAt).toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' })}` : ''}
          {schedule.googleConnected ? ` · sprawdzono w Google: ${today.checked}, pominięto już zindeksowane: ${today.skipped}` : ''}
          {' '}· dziś oznaczono jako zgłoszone: {requestedToday} / ok. {schedule.dailyLimit}
        </p>}
      </div>

      <div className="mt-4">
        <h3 className="text-sm font-light uppercase text-white">Plan na kolejne dni</h3>
        <p className="mt-1 text-xs text-[#e5e4e2]/55">
          {schedule.remaining
            ? `W kolejce ${schedule.remaining} ${pages(schedule.remaining)} — ok. ${schedule.daysNeeded} ${schedule.daysNeeded === 1 ? 'dzień' : 'dni'} przy ${schedule.dailyLimit} dziennie. Przed każdą listą CRM sprawdza w Google, które strony są już w indeksie, więc plan może się skrócić. Gdy zostanie dzienny limit, możesz zgłosić strony z kolejnych dni wcześniej.`
            : 'Kolejka jest pusta — nowe i zmienione strony wejdą do niej same.'}
        </p>
        <div className="mt-2 space-y-2">
          {schedule.upcoming.map((plan, index) => <details key={plan.day} open={index === 0} className="overflow-hidden rounded-xl border border-[#d3bb73]/10 bg-[#0f1119]/60">
            <summary className="cursor-pointer px-4 py-2 text-sm text-[#e5e4e2]/85">
              {dayLabel(plan.day, today.day)}{plan.day === today.day ? ' (podgląd)' : ''} — {plan.items.length} {pages(plan.items.length)}
            </summary>
            {plan.items.map((entry) => item(entry, null, true))}
          </details>)}
          {schedule.remaining > schedule.upcoming.reduce((sum, plan) => sum + plan.items.length, 0) && <p className="text-xs text-[#e5e4e2]/50">
            …i kolejne {schedule.remaining - schedule.upcoming.reduce((sum, plan) => sum + plan.items.length, 0)} w dalszych dniach.
          </p>}
        </div>
      </div>

      {schedule.needsFix.length > 0 && <div className="mt-4">
        <h3 className="flex items-center gap-2 text-sm font-light uppercase text-white"><Wrench className="h-4 w-4 text-amber-300" />Błędy i problemy ({schedule.needsFix.length})</h3>
        <p className="mt-1 text-xs text-[#e5e4e2]/55">
          Tych stron harmonogram nie zgłasza, dopóki nie usuniesz przyczyny — przy każdej opis, co się stało. Po poprawce kliknij „Sprawdź w Google”:
          gdy problem ustąpi, strona wróci do kolejki, a w dzienniku pojawi się wpis.
        </p>
        <div className="mt-2 overflow-hidden rounded-xl border border-amber-400/20 bg-[#0f1119]/60">
          {schedule.needsFix.map((entry) => <div key={entry.url} className="flex flex-wrap items-start gap-3 border-b border-[#d3bb73]/10 px-4 py-2.5 last:border-b-0">
            <div className="min-w-0 flex-1">
              <span className="block text-sm text-white">{entry.label}</span>
              <a href={entry.url} target="_blank" rel="noreferrer" className="block truncate text-[11px] text-[#d3bb73]/80 hover:underline">{entry.path}</a>
              <span className="block text-[11px] leading-4 text-amber-200/80">{entry.reason}</span>
              {entry.since && <span className="block text-[11px] text-[#e5e4e2]/40">od {dateOnly(entry.since)}</span>}
            </div>
            {canEdit && schedule.googleConnected && <button type="button" className={button}
              onClick={() => void onRun('Sprawdzam w Google', { op: 'seoInspect', urls: [entry.url] }, 'Sprawdzono w Google.')}><Search className="h-3.5 w-3.5" />Sprawdź w Google</button>}
            <a href={`${inspectBase}${encodeURIComponent(entry.url)}`} target="_blank" rel="noreferrer" className={button}><ExternalLink className="h-3.5 w-3.5" />Search Console</a>
          </div>)}
        </div>
      </div>}

      {schedule.events && schedule.events.length > 0 && <details className="mt-4 overflow-hidden rounded-xl border border-[#d3bb73]/10 bg-[#0f1119]/60">
        <summary className="flex cursor-pointer items-center gap-2 px-4 py-2 text-sm text-[#e5e4e2]/85"><History className="h-4 w-4 text-[#d3bb73]" />Dziennik harmonogramu (ostatnie {schedule.events.length})</summary>
        {schedule.events.map((event) => {
          const [kind, color] = EVENT_KINDS[event.kind] || [event.kind, 'text-[#e5e4e2]/70'];
          return <div key={event.id} className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 border-t border-[#d3bb73]/10 px-4 py-2 text-xs">
            <span className="w-24 shrink-0 text-[#e5e4e2]/45">{stamp(event.at)}</span>
            <span className={`w-28 shrink-0 ${color}`}>{kind}</span>
            <span className="min-w-0 flex-1 text-[#e5e4e2]/75">
              {event.path && <span className="mr-1.5 text-[#d3bb73]/80">{event.path}</span>}{event.message}{event.byName ? ` (${event.byName})` : ''}
            </span>
          </div>;
        })}
      </details>}
    </section>
  );
}
