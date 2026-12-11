'use client';

/* eslint-disable @next/next/no-img-element */

import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Briefcase, CalendarDays, Check, ChevronDown, Clock, Heart, Minus, PartyPopper, Plus, Presentation, Sparkles, Users } from 'lucide-react';
import {
  computeQuickQuote,
  quickQuoteAvailableAddons,
  quickQuoteEventTypesFor,
  quickQuoteLevelsFor,
  type QuickQuoteCatalogProduct,
  type QuickQuoteConfig,
  type QuickQuoteInput,
  type QuickQuoteResult,
} from '@/lib/seller/quickQuote';

/*
 * Szybka wycena — jeden ekran z ceną na żywo (`docs/seller-quick-quote.md`). Ten sam komponent w portalu sprzedawcy
 * (`/seller/szybka-wycena`, ceny z cennika sprzedawcy) i w podglądzie reguł w CRM (ceny katalogowe MAVINCI).
 */

const money = (value: number) => new Intl.NumberFormat('pl-PL', { style: 'currency', currency: 'PLN', maximumFractionDigits: 0 }).format(value);
const ICONS: Record<string, typeof Heart> = { wedding: Heart, corporate: Briefcase, party: PartyPopper, gala: Sparkles, conference: Presentation, other: CalendarDays };

export type QuickQuoteState = { input: QuickQuoteInput; result: QuickQuoteResult };

export default function QuickQuoteCalculator({
  config, catalog, imageUrls = {}, onChange, guestsLimit, compact = false, priceNote, footer,
}: {
  config: QuickQuoteConfig;
  catalog: Map<string, QuickQuoteCatalogProduct>;
  imageUrls?: Record<string, string>;
  onChange?: (state: QuickQuoteState) => void;
  /** Pojemność wybranej sali — ostrzeżenie przy większej liczbie gości. */
  guestsLimit?: number | null;
  /** Podgląd w CRM: węższy układ (jedna kolumna). */
  compact?: boolean;
  priceNote?: string;
  /** Pod ceną (portal: dane klienta i „Pobierz PDF”). */
  footer?: ReactNode;
}) {
  const eventTypes = useMemo(() => quickQuoteEventTypesFor(config, catalog), [config, catalog]);
  const [eventType, setEventType] = useState(eventTypes[0]?.value || '');
  const [guests, setGuests] = useState(config.guests.default);
  const [hours, setHours] = useState(config.hours.default);
  const levels = useMemo(() => quickQuoteLevelsFor(config, eventType, catalog), [config, eventType, catalog]);
  const [level, setLevel] = useState('');
  const addons = useMemo(() => quickQuoteAvailableAddons(config, eventType, catalog), [config, eventType, catalog]);
  const [chosenAddons, setChosenAddons] = useState<string[]>([]);
  const [details, setDetails] = useState(false);

  // Rodzaj i poziom zawsze z dostępnych (po zmianie reguł w podglądzie CRM albo rodzaju wydarzenia).
  useEffect(() => {
    if (!eventTypes.some((type) => type.value === eventType)) setEventType(eventTypes[0]?.value || '');
  }, [eventTypes, eventType]);
  useEffect(() => {
    if (!levels.some((item) => item.key === level)) setLevel(levels[Math.min(1, levels.length - 1)]?.key || '');
  }, [levels, level]);
  // Dodatki „włączone od razu” po zmianie rodzaju wydarzenia; niedostępne znikają.
  useEffect(() => {
    setChosenAddons(addons.filter((addon) => addon.default_on).map((addon) => addon.key));
  }, [eventType, addons]);
  useEffect(() => {
    setGuests((value) => Math.min(Math.max(value, config.guests.min), config.guests.max));
    setHours((value) => Math.min(Math.max(value, config.hours.min), config.hours.max));
  }, [config.guests.min, config.guests.max, config.hours.min, config.hours.max]);

  const input: QuickQuoteInput = useMemo(() => ({ event_type: eventType, level, guests, hours, addons: chosenAddons }), [eventType, level, guests, hours, chosenAddons]);
  const result = useMemo(() => computeQuickQuote(config, catalog, input), [config, catalog, input]);
  const levelTotals = useMemo(() => Object.fromEntries(levels.map((item) => [item.key, computeQuickQuote(config, catalog, { ...input, level: item.key }).total_net])), [levels, config, catalog, input]);
  const addonDeltas = useMemo(() => Object.fromEntries(addons.map((addon) => {
    const without = computeQuickQuote(config, catalog, { ...input, addons: input.addons.filter((key) => key !== addon.key) }).total_net;
    const withAddon = computeQuickQuote(config, catalog, { ...input, addons: [...new Set([...input.addons, addon.key])] }).total_net;
    return [addon.key, withAddon - without];
  })), [addons, config, catalog, input]);

  useEffect(() => { onChange?.({ input, result }); }, [input, result, onChange]);

  if (!eventTypes.length) {
    return <p className="rounded-xl bg-black/20 p-5 text-sm text-white/55">Brak rodzajów wydarzeń do wyceny — reguły nie mają jeszcze pozycji z cennika.</p>;
  }

  const step = (delta: number) => setGuests((value) => Math.min(Math.max(value + delta, config.guests.min), config.guests.max));
  const overCapacity = Boolean(guestsLimit && guests > guestsLimit);
  const extraHours = config.hours.enabled ? Math.max(0, hours - config.hours.included) : 0;
  const sectionTitle = 'mb-3 text-xs font-medium uppercase tracking-wider text-white/45';

  return (
    <div className={`grid gap-5 ${compact ? '' : 'xl:grid-cols-[minmax(0,1fr)_380px]'}`}>
      <div className="space-y-6">
        <section>
          <h3 className={sectionTitle}>Rodzaj wydarzenia</h3>
          <div className={`grid gap-2 ${compact ? 'grid-cols-2' : 'grid-cols-2 sm:grid-cols-3'}`}>
            {eventTypes.map((type) => {
              const Icon = ICONS[type.value] || CalendarDays;
              const active = type.value === eventType;
              return (
                <button key={type.value} type="button" onClick={() => setEventType(type.value)} aria-pressed={active}
                  className={`flex min-h-16 items-center gap-3 rounded-xl px-4 py-3 text-left text-sm transition-colors ${active ? 'bg-[#d3bb73]/15 text-[#d3bb73] shadow-[0_0_0_1px_rgba(211,187,115,0.35)]' : 'bg-white/[0.04] text-white/75 hover:bg-white/[0.07]'}`}>
                  <Icon className="h-5 w-5 shrink-0" aria-hidden />{type.label}
                </button>
              );
            })}
          </div>
        </section>

        <section>
          <div className="flex items-end justify-between gap-3">
            <h3 className={sectionTitle}><Users className="mr-1.5 inline h-3.5 w-3.5" aria-hidden />Liczba gości</h3>
            <div className="mb-2 flex items-center gap-2">
              <button type="button" onClick={() => step(-config.guests.step)} aria-label="Mniej gości" className="flex h-11 w-11 items-center justify-center rounded-full bg-white/5 text-white/70 hover:bg-white/10"><Minus className="h-4 w-4" /></button>
              <input type="number" inputMode="numeric" min={config.guests.min} max={config.guests.max} value={guests} aria-label="Liczba gości"
                onChange={(event) => { const next = Number(event.target.value); if (Number.isFinite(next)) setGuests(Math.min(Math.max(Math.round(next), 0), config.guests.max)); }}
                onBlur={() => setGuests((value) => Math.max(value, config.guests.min))}
                className="w-24 rounded-lg bg-transparent text-center text-3xl font-light text-[#e5e4e2] outline-none" />
              <button type="button" onClick={() => step(config.guests.step)} aria-label="Więcej gości" className="flex h-11 w-11 items-center justify-center rounded-full bg-white/5 text-white/70 hover:bg-white/10"><Plus className="h-4 w-4" /></button>
            </div>
          </div>
          <input type="range" min={config.guests.min} max={config.guests.max} step={config.guests.step} value={guests}
            onChange={(event) => setGuests(Number(event.target.value))} aria-label="Liczba gości — suwak" className="h-8 w-full cursor-pointer accent-[#d3bb73]" />
          <div className="flex justify-between text-[11px] text-white/30"><span>{config.guests.min}</span><span>{config.guests.max}</span></div>
          {overCapacity && <p className="mt-2 rounded-lg bg-amber-400/10 px-3 py-2 text-xs text-amber-100/85">Wybrana sala ma do {guestsLimit} osób.</p>}
        </section>

        {config.hours.enabled && (
          <section>
            <div className="flex items-end justify-between gap-3">
              <h3 className={sectionTitle}><Clock className="mr-1.5 inline h-3.5 w-3.5" aria-hidden />Czas obsługi</h3>
              <p className="mb-2 text-3xl font-light">{hours} h</p>
            </div>
            <input type="range" min={config.hours.min} max={config.hours.max} step={1} value={hours}
              onChange={(event) => setHours(Number(event.target.value))} aria-label="Czas obsługi w godzinach" className="h-8 w-full cursor-pointer accent-[#d3bb73]" />
            <p className="text-[11px] text-white/35">{config.hours.included > 0 ? `W cenie ${config.hours.included} h${extraHours ? ` · dodatkowe godziny: ${extraHours}` : ''}` : 'Każda godzina jest liczona osobno'}</p>
          </section>
        )}

        <section>
          <h3 className={sectionTitle}>Poziom</h3>
          <div className={`grid gap-2 ${compact ? '' : 'sm:grid-cols-3'}`}>
            {levels.map((item) => {
              const active = item.key === level;
              return (
                <button key={item.key} type="button" onClick={() => setLevel(item.key)} aria-pressed={active}
                  className={`flex flex-col gap-2 rounded-xl p-4 text-left transition-colors ${active ? 'bg-[#d3bb73]/15 shadow-[0_0_0_1px_rgba(211,187,115,0.35)]' : 'bg-white/[0.04] hover:bg-white/[0.07]'}`}>
                  <span className="flex items-center justify-between gap-2">
                    <span className={`font-medium ${active ? 'text-[#d3bb73]' : 'text-[#e5e4e2]'}`}>{item.label}</span>
                    {active && <Check className="h-4 w-4 text-[#d3bb73]" aria-hidden />}
                  </span>
                  {item.description && <span className="text-xs leading-5 text-white/50">{item.description}</span>}
                  <span className="mt-auto text-lg font-light text-[#e5e4e2]">{money(levelTotals[item.key] || 0)} <span className="text-xs text-white/35">netto</span></span>
                </button>
              );
            })}
          </div>
        </section>

        {addons.length > 0 && (
          <section>
            <h3 className={sectionTitle}>Dodatki</h3>
            <div className="flex flex-wrap gap-2">
              {addons.map((addon) => {
                const on = chosenAddons.includes(addon.key);
                return (
                  <button key={addon.key} type="button" aria-pressed={on} title={addon.description || undefined}
                    onClick={() => setChosenAddons((current) => on ? current.filter((key) => key !== addon.key) : [...current, addon.key])}
                    className={`flex min-h-11 items-center gap-2 rounded-full px-4 py-2 text-sm transition-colors ${on ? 'bg-[#d3bb73] text-[#111522]' : 'bg-white/[0.05] text-white/75 hover:bg-white/[0.09]'}`}>
                    {on ? <Check className="h-4 w-4" aria-hidden /> : <Plus className="h-4 w-4" aria-hidden />}
                    {addon.label}
                    <span className={on ? 'text-[#111522]/60' : 'text-white/35'}>+{money(addonDeltas[addon.key] || 0)}</span>
                  </button>
                );
              })}
            </div>
          </section>
        )}
      </div>

      <aside className={compact ? '' : 'xl:sticky xl:top-20 xl:self-start'}>
        <div className="rounded-2xl bg-[#1c1f33] p-5 shadow-xl shadow-black/20">
          <p className="text-xs uppercase tracking-wider text-white/40">Cena dla klienta</p>
          <p className="mt-1 text-4xl font-light text-[#d3bb73]">{money(result.total_net)}</p>
          <p className="text-sm text-white/45">netto · {money(result.total_gross)} brutto</p>
          {priceNote && <p className="mt-2 text-[11px] leading-4 text-white/35">{priceNote}</p>}
          <button type="button" onClick={() => setDetails((value) => !value)} aria-expanded={details}
            className="mt-4 flex w-full items-center justify-between rounded-lg bg-black/20 px-3 py-2 text-xs text-white/60 hover:bg-black/30">
            Co zawiera ({result.lines.length}) <ChevronDown className={`h-4 w-4 transition-transform ${details ? 'rotate-180' : ''}`} />
          </button>
          {details && (
            <ul className="mt-2 space-y-1.5">
              {result.lines.map((line) => (
                <li key={line.key} className="flex items-center gap-2 text-xs">
                  {line.image_path && imageUrls[line.image_path]
                    ? <img src={imageUrls[line.image_path]} alt="" className="h-8 w-8 shrink-0 rounded object-cover" />
                    : <span className="h-8 w-8 shrink-0 rounded bg-white/5" />}
                  <span className="min-w-0 flex-1 truncate text-white/75">{line.quantity > 1 ? `${line.quantity} × ` : ''}{line.name}</span>
                  <span className="shrink-0 text-white/45">{money(line.total)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
        {footer}
      </aside>
    </div>
  );
}
