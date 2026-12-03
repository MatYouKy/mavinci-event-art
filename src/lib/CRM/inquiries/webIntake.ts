import { estimateRange, feedbackLabel } from '@/lib/website/inquiryWizard';

/*
 * Zapytanie z kreatora na stronie WWW (u352) w CRM, na Macu i w telefonie: widełki asystenta (pokazane klientowi albo tylko
 * dla sprzedaży), odpowiedź klienta na widełki, preferowany kontakt, obiekt oraz skąd przyszedł (podstrona wejścia, źródło
 * wizyty, kampania). Dane z `inquiry_details` (zapisuje je baza przy tworzeniu zapytania).
 */

type Row = Record<string, any>;

export type WebEstimateView = {
  range: string;
  shownToClient: boolean;
  feedback: string;
  summary: string;
  items: string[];
  notes: string[];
};

export type WebIntakeView = {
  estimate: WebEstimateView | null;
  contactPreference: string;
  venue: string;
  origin: string;
};

const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '');
const quantity = (item: Row) => {
  const min = Number(item.quantity_min);
  const max = Number(item.quantity_max);
  const amount = Number.isFinite(min) && Number.isFinite(max) && min !== max ? `${min}–${max}` : String(Number.isFinite(min) ? min : '');
  return `${amount} ${text(item.unit) || 'szt'}`.trim();
};

export function webIntakeView(details: Row | null | undefined): WebIntakeView {
  const source = details && typeof details === 'object' ? details : {};
  const raw = source.web_estimate && typeof source.web_estimate === 'object' ? (source.web_estimate as Row) : null;
  const range = raw && raw.status === 'ok' ? estimateRange(raw.min_net == null ? null : Number(raw.min_net), raw.max_net == null ? null : Number(raw.max_net)) : '';
  const estimate: WebEstimateView | null = raw ? {
    range: range || 'Brak podstaw do szacunku (wycena indywidualna)',
    shownToClient: raw.shown_to_client === true,
    feedback: feedbackLabel(text(raw.client_feedback)),
    summary: text(raw.summary),
    items: (Array.isArray(raw.items) ? raw.items as Row[] : []).map((item) => `${text(item.name)} — ${quantity(item)}${item.optional ? ' (opcjonalnie)' : ''}`).filter((item) => !item.startsWith(' —')),
    notes: (Array.isArray(raw.notes) ? raw.notes : []).map(text).filter(Boolean),
  } : null;
  const utm = source.utm && typeof source.utm === 'object' ? (source.utm as Row) : {};
  const campaign = [text(utm.source), text(utm.medium), text(utm.campaign)].filter(Boolean).join(' / ');
  const origin = [
    text(source.landing_page) ? `wejście: ${text(source.landing_page)}` : '',
    text(source.referrer_host) ? `z: ${text(source.referrer_host)}` : '',
    campaign ? `kampania: ${campaign}` : '',
  ].filter(Boolean).join(' · ');
  return { estimate, contactPreference: text(source.preferred_contact), venue: text(source.venue_text), origin };
}

/** Jedna linia dla podsumowania na Macu i w telefonie: „8 000 – 12 500 zł netto · pokazane klientowi · klient: …”. */
export function webEstimateLine(view: WebIntakeView): string {
  if (!view.estimate) return '';
  return [
    view.estimate.range,
    view.estimate.shownToClient ? 'pokazane klientowi' : 'tylko dla sprzedaży',
    view.estimate.feedback ? `klient: ${view.estimate.feedback}` : '',
  ].filter(Boolean).join(' · ');
}

/** Rozpisanie szacunku (pozycje i założenia) — szczegóły pod linią widełek. */
export function webEstimateDetails(view: WebIntakeView): string {
  if (!view.estimate) return '';
  return [view.estimate.summary, ...view.estimate.items.map((item) => `• ${item}`), ...view.estimate.notes].filter(Boolean).join('\n');
}
