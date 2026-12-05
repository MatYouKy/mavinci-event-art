'use client';

import { Calendar } from 'lucide-react';
import { inquiryNextDay, inquiryScheduleProblem, type InquirySchedule } from '@/lib/CRM/inquiries/inquirySchedule';

/*
 * Termin z zapytania w „Informacjach podstawowych” oferty (u357): dzień z kalendarza, jednodniowy / wielodniowy, dzień
 * zakończenia, godziny od / do z zegara. Zapis w zapytaniu (wspólny dla zapytania i jego ofert) — `OfferBasicInfo.handleSave`.
 * To samo na Macu (`EventScheduleFields.swift`). Reguły — `src/lib/CRM/inquiries/inquirySchedule.ts`.
 */

const warsawToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Warsaw', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const field = 'mt-1 w-full rounded-lg border border-white/10 bg-[#0f1118] px-3 py-2.5 text-sm text-[#e5e4e2] outline-none focus:ring-2 focus:ring-[#d3bb73]/20 disabled:cursor-not-allowed disabled:opacity-60';

export default function OfferInquirySchedule({ value, onChange, disabled = false }: {
  value: InquirySchedule;
  onChange: (next: InquirySchedule) => void;
  disabled?: boolean;
}) {
  const set = (patch: Partial<InquirySchedule>) => onChange({ ...value, ...patch });
  // Wielodniowy — dzień zakończenia domyślnie następnego dnia (także „Kończy się następnego dnia”).
  const setSingleDay = (single: boolean) => set({
    eventSingleDay: single,
    eventEndDate: !single && (!value.eventEndDate || value.eventEndDate <= value.termin) ? inquiryNextDay(value.termin) : value.eventEndDate,
  });
  const setStartDay = (termin: string) => {
    if (!termin) return;
    set({ termin, eventEndDate: !value.eventSingleDay && value.eventEndDate <= termin ? inquiryNextDay(termin) : value.eventEndDate });
  };
  const endsBeforeStart = value.eventSingleDay && Boolean(value.eventStartTime && value.eventEndTime) && value.eventEndTime <= value.eventStartTime;
  const problem = value.termin ? inquiryScheduleProblem(value) : null;

  return (
    <fieldset disabled={disabled} className="space-y-3">
      <div className="flex items-center gap-2 text-xs text-[#e5e4e2]/60">
        <Calendar className="h-4 w-4 text-[#d3bb73]" />
        Termin eventu
        <label className="ml-3 flex items-center gap-2">
          <input type="checkbox" checked={Boolean(value.termin)} onChange={(event) => set({ termin: event.target.checked ? value.termin || warsawToday() : '' })} />
          Termin ustalony
        </label>
      </div>
      {value.termin && (
        <>
          <div className="flex flex-wrap items-end gap-3">
            <div className="inline-flex rounded-lg border border-white/10 bg-[#0f1118] p-0.5 text-xs" role="group" aria-label="Rodzaj terminu">
              {[true, false].map((single) => (
                <button key={String(single)} type="button" onClick={() => setSingleDay(single)} aria-pressed={value.eventSingleDay === single}
                  className={`rounded-md px-3 py-2 ${value.eventSingleDay === single ? 'bg-[#d3bb73] text-[#1c1f33]' : 'text-[#e5e4e2]/70 hover:text-[#e5e4e2]'}`}>
                  {single ? 'Jednodniowy' : 'Wielodniowy'}
                </button>
              ))}
            </div>
            <label className="min-w-[150px] flex-1 text-xs text-[#e5e4e2]/60">{value.eventSingleDay ? 'Dzień' : 'Od dnia'}
              <input type="date" value={value.termin} onChange={(event) => setStartDay(event.target.value)}
                onClick={(event) => event.currentTarget.showPicker?.()} className={field} />
            </label>
            {!value.eventSingleDay && (
              <label className="min-w-[150px] flex-1 text-xs text-[#e5e4e2]/60">Do dnia
                <input type="date" min={inquiryNextDay(value.termin)} value={value.eventEndDate} onChange={(event) => set({ eventEndDate: event.target.value })}
                  onClick={(event) => event.currentTarget.showPicker?.()} className={field} />
              </label>
            )}
          </div>
          <div className="flex flex-wrap items-end gap-3">
            <label className="w-36 text-xs text-[#e5e4e2]/60">Od godziny
              <input type="time" step={300} value={value.eventStartTime} onChange={(event) => set({ eventStartTime: event.target.value })}
                onClick={(event) => event.currentTarget.showPicker?.()} className={field} />
            </label>
            <label className="w-44 text-xs text-[#e5e4e2]/60">{value.eventSingleDay ? 'Do godziny' : 'Do godziny (ostatni dzień)'}
              <input type="time" step={300} value={value.eventEndTime} onChange={(event) => set({ eventEndTime: event.target.value })}
                onClick={(event) => event.currentTarget.showPicker?.()} className={field} />
            </label>
          </div>
          {endsBeforeStart ? (
            <p className="flex flex-wrap items-center gap-2 text-[11px] text-amber-200">
              Koniec jest wcześniej niż początek.
              <button type="button" onClick={() => setSingleDay(false)} className="rounded-md bg-[#d3bb73]/15 px-2 py-1 text-[#d3bb73] hover:bg-[#d3bb73]/25">
                Kończy się następnego dnia
              </button>
            </p>
          ) : problem && <p className="text-[11px] text-amber-200">{problem}</p>}
        </>
      )}
      <p className="text-[11px] leading-5 text-[#e5e4e2]/45">Termin jest wspólny dla zapytania i jego ofert — po zapisie zmieni się także w zapytaniu.</p>
    </fieldset>
  );
}
