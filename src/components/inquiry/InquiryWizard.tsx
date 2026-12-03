'use client';

import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { ArrowLeft, ArrowRight, Check, Loader2, Phone, Send, Sparkles } from 'lucide-react';
import { supabase } from '@/lib/supabase/browser';
import { trackMarketingLead } from '@/lib/marketing/trackLead.client';
import { SITE } from '@/lib/SEO/site';
import {
  CONTACT_PREFERENCES, DEFAULT_SCOPES, ESTIMATE_FEEDBACK, MAX_GUESTS, WIZARD_EVENT_TYPES, WIZARD_SCOPES, estimateRange,
  normalizeContact, normalizeEstimateInput, presetFromPath,
  type ContactPreference, type EstimateFeedback, type PublicEstimate, type WizardEventType, type WizardPreset, type WizardScope,
} from '@/lib/website/inquiryWizard';

/*
 * Kreator zapytania na stronie WWW (u352): 1) co i kiedy, 2) czego potrzebujesz, 3) kontakt — z orientacyjnymi widełkami
 * z asystenta (liczone z cennika, bez obietnic). Zapis przez serwer CRM (`/bridge/public/inquiry`): zapytanie trafia do lejka
 * z briefem w polach, kanałem „strona” i podstroną wejścia; klient dostaje potwierdzenie e-mailem. Anonimowa statystyka kroków
 * (`form_interactions`, bez danych osobowych) pokazuje, gdzie ludzie rezygnują.
 */

type Step = 1 | 2 | 3 | 'sent';
type Props = { preset?: WizardPreset; section?: string; onSent?: () => void; compact?: boolean };

const field = 'mt-2 w-full rounded-lg border border-white/10 bg-black/25 px-3 py-3 text-base text-white placeholder-white/35 focus-visible:border-[#d3bb73]/60 focus-visible:outline-none';
const chip = (active: boolean) => `flex min-h-11 items-center gap-2 rounded-lg border px-3 py-2 text-left text-sm transition-colors ${active
  ? 'border-[#d3bb73] bg-[#d3bb73]/15 text-[#f1e2b3]'
  : 'border-white/10 bg-white/[0.03] text-white/75 hover:border-[#d3bb73]/40'}`;
const primary = 'inline-flex min-h-12 items-center justify-center gap-2 rounded-full bg-[#d3bb73] px-6 py-3 text-sm font-medium text-[#190f1b] hover:bg-[#d3bb73]/90 disabled:opacity-60';
const secondary = 'inline-flex min-h-12 items-center justify-center gap-2 rounded-full px-4 py-3 text-sm text-white/70 hover:text-[#d3bb73]';

function trackStep(status: string) {
  if (typeof window === 'undefined') return;
  try {
    let session = sessionStorage.getItem('analytics_session_id');
    if (!session) {
      session = `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
      sessionStorage.setItem('analytics_session_id', session);
    }
    void supabase.from('form_interactions').insert({ session_id: session, form_name: 'inquiry-wizard', page_url: window.location.pathname, status, fields_filled: {} })
      .then(() => undefined, () => undefined);
  } catch {
    // Statystyka nigdy nie przerywa formularza.
  }
}

export default function InquiryWizard({ preset, section = '', onSent, compact = false }: Props) {
  const [step, setStep] = useState<Step>(1);
  const [eventType, setEventType] = useState<WizardEventType | ''>(preset?.eventType || '');
  const [date, setDate] = useState('');
  const [dateUnknown, setDateUnknown] = useState(false);
  const [city, setCity] = useState(preset?.city || '');
  const [guests, setGuests] = useState('');
  const [scopes, setScopes] = useState<WizardScope[]>(preset?.scopes || (preset?.eventType ? DEFAULT_SCOPES[preset.eventType] : []));
  const [scopesTouched, setScopesTouched] = useState(false);
  const [contact, setContact] = useState({ name: '', company: '', email: '', phone: '', preference: 'any' as ContactPreference, preferredTime: '', venue: '', note: preset?.note || '' });
  const [trap, setTrap] = useState('');
  const [estimate, setEstimate] = useState<PublicEstimate | null>(null);
  const [estimating, setEstimating] = useState(false);
  const [feedback, setFeedback] = useState<EstimateFeedback | ''>('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const requestId = useRef<string>('');
  const estimateKey = useRef('');
  const tracked = useRef(new Set<string>());
  const context = useRef({ landing: '/', referrer: '', utm: {} as Record<string, string> });
  const today = useMemo(() => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Warsaw' }).format(new Date()), []);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const utm: Record<string, string> = {};
    for (const key of ['source', 'medium', 'campaign', 'term', 'content']) {
      const value = params.get(`utm_${key}`);
      if (value) utm[key] = value.slice(0, 100);
    }
    context.current = { landing: window.location.pathname, referrer: document.referrer || '', utm };
    if (!preset?.eventType && !preset?.scopes) {
      const fromPath = presetFromPath(window.location.pathname);
      if (fromPath.eventType) setEventType((current) => current || fromPath.eventType!);
      if (fromPath.scopes) setScopes((current) => (current.length ? current : fromPath.scopes!));
      if (fromPath.city) setCity((current) => current || fromPath.city!);
    }
  }, [preset?.eventType, preset?.scopes]);

  useEffect(() => {
    const key = step === 'sent' ? 'sent' : `step_${step}`;
    if (!tracked.current.has(key)) {
      tracked.current.add(key);
      trackStep(key);
    }
  }, [step]);

  const answers = () => ({ eventType, date: dateUnknown ? null : date || null, city, guests: guests.trim() ? Number(guests) : null, scopes });

  const chooseType = (value: WizardEventType) => {
    setEventType(value);
    if (!scopesTouched) setScopes(Array.from(new Set([...(preset?.scopes || []), ...DEFAULT_SCOPES[value]])));
  };
  const toggleScope = (value: WizardScope) => {
    setScopesTouched(true);
    setScopes((current) => (current.includes(value) ? current.filter((item) => item !== value) : [...current, value]));
  };

  const next = (event: FormEvent) => {
    event.preventDefault();
    setError('');
    if (step === 1) {
      if (!eventType) return setError('Wybierz rodzaj wydarzenia.');
      if (!dateUnknown && !date) return setError('Podaj datę albo zaznacz, że termin nie jest jeszcze znany.');
      const checked = normalizeEstimateInput({ ...answers(), scopes: ['sound'] });
      if (!checked.ok) return setError(checked.error);
      setStep(2);
      return;
    }
    if (step === 2) {
      const checked = normalizeEstimateInput(answers());
      if (!checked.ok) return setError(checked.error);
      setStep(3);
      void requestEstimate(checked.input);
    }
  };

  async function requestEstimate(input: object) {
    const key = JSON.stringify(input);
    if (estimateKey.current === key) return;
    estimateKey.current = key;
    setEstimate(null);
    setFeedback('');
    setEstimating(true);
    try {
      const response = await fetch('/bridge/public/inquiry/estimate', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: key });
      const result = await response.json().catch(() => null) as PublicEstimate | null;
      if (estimateKey.current !== key) return;
      setEstimate(response.ok && result && 'status' in result ? result : null);
    } catch {
      if (estimateKey.current === key) setEstimate(null);
    } finally {
      if (estimateKey.current === key) setEstimating(false);
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setError('');
    const checkedAnswers = normalizeEstimateInput(answers());
    if (!checkedAnswers.ok) return setError(checkedAnswers.error);
    const checkedContact = normalizeContact(contact);
    if (!checkedContact.ok) return setError(checkedContact.error);
    requestId.current ||= crypto.randomUUID();
    setBusy(true);
    try {
      const response = await fetch('/bridge/public/inquiry', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          requestId: requestId.current, answers: checkedAnswers.input, contact: checkedContact.contact, website: trap,
          estimateId: estimate?.id || null, estimateFeedback: feedback || null, section,
          landingPage: context.current.landing, referrer: context.current.referrer, utm: context.current.utm,
        }),
      });
      const result = await response.json().catch(() => null) as { ok?: boolean; error?: string } | null;
      if (!response.ok || !result?.ok) throw new Error(result?.error || 'Nie udało się wysłać zapytania. Spróbuj ponownie albo zadzwoń do nas.');
      trackMarketingLead('inquiry_wizard', requestId.current);
      setStep('sent');
      onSent?.();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Nie udało się wysłać zapytania.');
    } finally {
      setBusy(false);
    }
  }

  const progress = step === 'sent' ? 3 : step;
  const setContactField = (key: keyof typeof contact, value: string) => setContact((current) => ({ ...current, [key]: value }));

  if (step === 'sent') {
    return (
      <div role="status" className="rounded-2xl bg-white/5 p-6">
        <div className="flex items-center gap-3 text-[#d3bb73]"><Check className="h-6 w-6" aria-hidden="true" /><h3 className="text-xl">Dziękujemy{contact.name ? `, ${contact.name.split(' ')[0]}` : ''}</h3></div>
        <p className="mt-3 leading-7 text-white/75">
          Zapytanie dotarło do nas. Odezwiemy się, aby omówić szczegóły. Podsumowanie wysłaliśmy na adres {contact.email}.
        </p>
        <p className="mt-3 text-sm text-white/60">
          Wolisz porozmawiać od razu? <a href={SITE.phoneHref} className="text-[#d3bb73] underline underline-offset-4">{SITE.telephone}</a>
        </p>
      </div>
    );
  }

  return (
    <form onSubmit={step === 3 ? submit : next} noValidate className={compact ? 'space-y-5' : 'space-y-6'}>
      <div>
        <div className="flex items-center justify-between text-xs text-white/55">
          <span>Krok {progress} z 3 · {step === 1 ? 'Co i kiedy' : step === 2 ? 'Czego potrzebujesz' : 'Kontakt'}</span>
          <a href={SITE.phoneHref} className="inline-flex items-center gap-1 text-[#d3bb73] hover:underline"><Phone className="h-3.5 w-3.5" aria-hidden="true" />{SITE.telephone}</a>
        </div>
        <div className="mt-2 grid grid-cols-3 gap-1.5" aria-hidden="true">
          {[1, 2, 3].map((item) => <span key={item} className={`h-1 rounded-full ${item <= progress ? 'bg-[#d3bb73]' : 'bg-white/10'}`} />)}
        </div>
      </div>

      {step === 1 && (
        <div className="space-y-5">
          <fieldset>
            <legend className="text-sm text-white/85">Rodzaj wydarzenia</legend>
            <div className="mt-3 grid gap-2 sm:grid-cols-2" role="radiogroup">
              {WIZARD_EVENT_TYPES.map((item) => (
                <button key={item.value} type="button" role="radio" aria-checked={eventType === item.value} onClick={() => chooseType(item.value)} className={chip(eventType === item.value)}>
                  {item.label}
                </button>
              ))}
            </div>
          </fieldset>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="inquiry-date" className="block text-sm text-white/85">Termin</label>
              <input id="inquiry-date" type="date" min={today} value={date} disabled={dateUnknown} onChange={(event) => setDate(event.target.value)} className={`${field} [color-scheme:dark] disabled:opacity-40`} />
              <label className="mt-2 flex items-center gap-2 text-xs text-white/65">
                <input type="checkbox" checked={dateUnknown} onChange={(event) => setDateUnknown(event.target.checked)} className="h-4 w-4 accent-[#d3bb73]" />
                Termin nie jest jeszcze znany
              </label>
            </div>
            <div>
              <label htmlFor="inquiry-city" className="block text-sm text-white/85">Miejscowość</label>
              <input id="inquiry-city" value={city} maxLength={80} autoComplete="address-level2" placeholder="np. Olsztyn" onChange={(event) => setCity(event.target.value)} className={field} />
            </div>
            <div>
              <label htmlFor="inquiry-guests" className="block text-sm text-white/85">Liczba gości <span className="text-white/45">(orientacyjnie)</span></label>
              <input id="inquiry-guests" type="number" inputMode="numeric" min={1} max={MAX_GUESTS} step={1} value={guests} placeholder="np. 120" onChange={(event) => setGuests(event.target.value)} className={field} />
            </div>
          </div>
        </div>
      )}

      {step === 2 && (
        <fieldset>
          <legend className="text-sm text-white/85">Czego potrzebujesz? <span className="text-white/45">Zaznacz wszystko, co pasuje.</span></legend>
          <div className="mt-3 grid gap-2 sm:grid-cols-2">
            {WIZARD_SCOPES.map((item) => (
              <button key={item.value} type="button" role="checkbox" aria-checked={scopes.includes(item.value)} onClick={() => toggleScope(item.value)} className={chip(scopes.includes(item.value))}>
                <span className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border ${scopes.includes(item.value) ? 'border-[#d3bb73] bg-[#d3bb73] text-[#190f1b]' : 'border-white/30'}`} aria-hidden="true">
                  {scopes.includes(item.value) && <Check className="h-3 w-3" />}
                </span>
                {item.label}
              </button>
            ))}
          </div>
          <p className="mt-3 text-xs leading-5 text-white/55">W następnym kroku pokażemy orientacyjny koszt na podstawie naszego cennika.</p>
        </fieldset>
      )}

      {step === 3 && (
        <div className="space-y-5">
          {(estimating || estimate?.status !== 'disabled') && (
            <section aria-live="polite" className="rounded-xl border border-[#d3bb73]/20 bg-[#d3bb73]/[0.06] p-4">
              <div className="flex items-center gap-2 text-sm text-[#d3bb73]"><Sparkles className="h-4 w-4" aria-hidden="true" />Orientacyjny koszt</div>
              {estimating ? (
                <p className="mt-2 flex items-center gap-2 text-sm text-white/70"><Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />Liczymy na podstawie cennika — możesz w tym czasie uzupełnić dane.</p>
              ) : estimate?.shown ? (
                <>
                  <p className="mt-2 text-2xl text-white">{estimateRange(estimate.minNet, estimate.maxNet)}</p>
                  <p className="mt-1 text-xs text-white/50">+ 23% VAT</p>
                  {estimate.summary && <p className="mt-3 text-sm leading-6 text-white/75">{estimate.summary}</p>}
                  {estimate.items.length > 0 && (
                    <ul className="mt-3 space-y-1 text-xs text-white/60">
                      {estimate.items.map((item) => <li key={item.name}>· {item.name} — {item.quantity}{item.optional ? ' (opcjonalnie)' : ''}</li>)}
                    </ul>
                  )}
                  {estimate.notes.map((note) => <p key={note} className="mt-2 text-xs text-white/55">{note}</p>)}
                  <p className="mt-3 text-xs leading-5 text-white/55">{estimate.message}</p>
                  <div className="mt-4">
                    <p className="text-sm text-white/80">Czy taki budżet jest dla Ciebie w porządku? <span className="text-white/45">(opcjonalnie)</span></p>
                    <div className="mt-2 flex flex-wrap gap-2">
                      {ESTIMATE_FEEDBACK.map((item) => (
                        <button key={item.value} type="button" aria-pressed={feedback === item.value} onClick={() => setFeedback(feedback === item.value ? '' : item.value)} className={`rounded-full border px-3 py-1.5 text-xs ${feedback === item.value ? 'border-[#d3bb73] bg-[#d3bb73]/15 text-[#f1e2b3]' : 'border-white/15 text-white/70 hover:border-[#d3bb73]/40'}`}>
                          {item.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </>
              ) : (
                <p className="mt-2 text-sm leading-6 text-white/70">{estimate?.message || 'Wycenę przygotujemy po rozmowie.'}</p>
              )}
            </section>
          )}

          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block text-sm text-white/85">Imię i nazwisko<input value={contact.name} maxLength={150} autoComplete="name" onChange={(event) => setContactField('name', event.target.value)} className={field} /></label>
            <label className="block text-sm text-white/85">Firma <span className="text-white/45">(opcjonalnie)</span><input value={contact.company} maxLength={200} autoComplete="organization" onChange={(event) => setContactField('company', event.target.value)} className={field} /></label>
            <label className="block text-sm text-white/85">E-mail<input type="email" value={contact.email} maxLength={254} autoComplete="email" onChange={(event) => setContactField('email', event.target.value)} className={field} /></label>
            <label className="block text-sm text-white/85">Telefon<input type="tel" value={contact.phone} maxLength={40} autoComplete="tel" placeholder="+48" onChange={(event) => setContactField('phone', event.target.value)} className={field} /></label>
          </div>
          <fieldset>
            <legend className="text-sm text-white/85">Jak się z Tobą skontaktować?</legend>
            <div className="mt-2 flex flex-wrap gap-2">
              {CONTACT_PREFERENCES.map((item) => (
                <button key={item.value} type="button" role="radio" aria-checked={contact.preference === item.value} onClick={() => setContactField('preference', item.value)} className={`rounded-full border px-3 py-1.5 text-sm ${contact.preference === item.value ? 'border-[#d3bb73] bg-[#d3bb73]/15 text-[#f1e2b3]' : 'border-white/15 text-white/70 hover:border-[#d3bb73]/40'}`}>
                  {item.label}
                </button>
              ))}
            </div>
            <input value={contact.preferredTime} maxLength={120} placeholder="Kiedy najlepiej? np. po 12:00 (opcjonalnie)" aria-label="Kiedy najlepiej się skontaktować" onChange={(event) => setContactField('preferredTime', event.target.value)} className={field} />
          </fieldset>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block text-sm text-white/85">Hotel lub obiekt <span className="text-white/45">(jeśli wybrany)</span><input value={contact.venue} maxLength={200} onChange={(event) => setContactField('venue', event.target.value)} className={field} /></label>
            <label className="block text-sm text-white/85 sm:col-span-2">Coś jeszcze? <span className="text-white/45">(opcjonalnie)</span><textarea value={contact.note} maxLength={3000} rows={3} placeholder="Godziny programu, cel wydarzenia, pomysły…" onChange={(event) => setContactField('note', event.target.value)} className={field} /></label>
          </div>
          <div className="hidden" aria-hidden="true">
            <label>Strona WWW<input tabIndex={-1} autoComplete="off" value={trap} onChange={(event) => setTrap(event.target.value)} name="website" /></label>
          </div>
          <p className="text-xs leading-5 text-white/55">Dane posłużą do odpowiedzi na zapytanie. <Link href="/polityka-prywatnosci" className="text-[#d3bb73] underline underline-offset-4">Polityka prywatności</Link>.</p>
        </div>
      )}

      {error && <p role="alert" className="text-sm leading-6 text-rose-200">{error}</p>}

      <div className="flex flex-wrap items-center justify-between gap-3">
        {step !== 1 ? (
          <button type="button" onClick={() => { setError(''); setStep(step === 3 ? 2 : 1); }} className={secondary}><ArrowLeft className="h-4 w-4" aria-hidden="true" />Wstecz</button>
        ) : <span />}
        {step === 3 ? (
          <button type="submit" disabled={busy} className={primary}>{busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Send className="h-4 w-4" aria-hidden="true" />}{busy ? 'Wysyłanie…' : 'Wyślij zapytanie'}</button>
        ) : (
          <button type="submit" className={primary}>Dalej<ArrowRight className="h-4 w-4" aria-hidden="true" /></button>
        )}
      </div>
    </form>
  );
}
