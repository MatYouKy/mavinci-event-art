import 'server-only';
import { createSupabaseAdminClient } from '@/lib/supabase/admin.server';
import { clientHash, overLimit } from './inquiryEstimate.server';
import { sendInquiryConfirmation } from './inquiryConfirmationEmail.server';
import {
  ESTIMATE_FEEDBACK, contactPreferenceText, estimateRange, feedbackLabel, inquiryMessage, inquirySubject,
  normalizeContact, normalizeEstimateInput, plDate, scopeLabel, typeLabel,
} from './inquiryWizard';

/*
 * Wysłanie kreatora zapytania (POST `/bridge/public/inquiry`, u352). Zapis w `contact_messages` kluczem serwisowym — trigger
 * bazy tworzy zapytanie w lejku („Nowe”, z briefem w polach i widełkami z `website_inquiry_estimates`) i powiadamia sprzedaż.
 * Ponowienie tym samym `requestId` nie tworzy drugiego zapytania ani drugiego potwierdzenia. Pole-pułapka `website` (boty):
 * odpowiedź jak po zapisie, bez zapisu. Limit: 5 wysłań na godzinę z jednego adresu (skrót dnia).
 */

type Row = Record<string, any>;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SUBMITS_PER_HOUR = 5;
const text = (value: unknown, max: number) => (typeof value === 'string' ? value.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max) : '');

function landingPath(value: unknown) {
  const path = text(value, 300).split(/[?#]/)[0];
  return /^\/[\p{L}\d/_.,-]*$/u.test(path) ? path : '/';
}

function referrerHost(value: unknown) {
  try {
    const host = new URL(text(value, 500)).hostname.toLowerCase();
    return host && !/(^|\.)mavinci\.pl$/.test(host) ? host : '';
  } catch {
    return '';
  }
}

function utmOf(value: unknown) {
  const body = value && typeof value === 'object' ? (value as Row) : {};
  const result: Record<string, string> = {};
  for (const key of ['source', 'medium', 'campaign', 'term', 'content']) {
    const item = text(body[key], 100);
    if (item) result[key] = item;
  }
  return result;
}

export async function submitInquiry(raw: unknown, ip: string, userAgent: string): Promise<{ status: number; body: { ok: true } | { error: string } }> {
  const body = raw && typeof raw === 'object' ? (raw as Row) : {};
  if (typeof body.requestId !== 'string' || !UUID.test(body.requestId)) return { status: 400, body: { error: 'Odśwież stronę i spróbuj ponownie.' } };
  if (text(body.website, 200)) return { status: 200, body: { ok: true } };
  const answers = normalizeEstimateInput(body.answers);
  if (!answers.ok) return { status: 400, body: { error: answers.error } };
  const contact = normalizeContact(body.contact);
  if (!contact.ok) return { status: 400, body: { error: contact.error } };
  const input = answers.input;
  const person = contact.contact;
  const requestId = body.requestId.toLowerCase();
  const admin = createSupabaseAdminClient();

  const existing = await admin.from('contact_messages').select('id').eq('id', requestId).maybeSingle();
  if (existing.error) throw existing.error;
  if (existing.data) return { status: 200, body: { ok: true } };
  if (await overLimit(admin, clientHash(ip), 'submit', SUBMITS_PER_HOUR)) {
    return { status: 429, body: { error: 'Wysłano już kilka zapytań. Spróbuj ponownie za godzinę albo zadzwoń do nas.' } };
  }

  let estimate: Row | null = null;
  if (typeof body.estimateId === 'string' && UUID.test(body.estimateId)) {
    const found = await admin.from('website_inquiry_estimates').select('id,status,min_net,max_net,shown_to_client,contact_message_id')
      .eq('id', body.estimateId).maybeSingle();
    if (found.error) throw found.error;
    if (found.data && (!found.data.contact_message_id || found.data.contact_message_id === requestId)) estimate = found.data;
  }
  const shown = Boolean(estimate?.shown_to_client && estimate.status === 'ok');
  const feedback = shown && ESTIMATE_FEEDBACK.some((item) => item.value === body.estimateFeedback) ? String(body.estimateFeedback) : '';
  const range = shown ? estimateRange(Number(estimate!.min_net), Number(estimate!.max_net)) : '';
  const landing = landingPath(body.landingPage);
  const scopes = input.scopes.map(scopeLabel);
  const preference = contactPreferenceText(person);

  const metadata: Row = {
    wizard: 2, event_type: input.eventType, event_date: input.date, participants: input.guests,
    location_text: input.city, venue: person.venue || null, scope_text: scopes.join(', '), technical_scope: scopes,
    preferred_contact: preference, landing_page: landing, referrer_host: referrerHost(body.referrer) || null,
    utm: utmOf(body.utm), source_section: text(body.section, 60) || null,
    estimate_id: estimate ? estimate.id : null, estimate_feedback: feedback || null,
  };
  const inserted = await admin.from('contact_messages').upsert({
    id: requestId, name: person.name, email: person.email, phone: person.phone || null, company: person.company || null,
    category: 'event_inquiry', source_page: landing, subject: inquirySubject(input),
    message: inquiryMessage(input, person, range ? { range, feedback: feedbackLabel(feedback) } : null),
    status: 'new', priority: 'high', user_agent: text(userAgent, 500) || null,
    intake_metadata: Object.fromEntries(Object.entries(metadata).filter(([, value]) => value !== null && value !== '')),
  }, { onConflict: 'id', ignoreDuplicates: true }).select('id');
  if (inserted.error) throw inserted.error;
  if (!inserted.data?.length) return { status: 200, body: { ok: true } };

  if (estimate) {
    const linked = await admin.from('website_inquiry_estimates').update({ contact_message_id: requestId }).eq('id', estimate.id).is('contact_message_id', null);
    if (linked.error) console.warn('[inquiry-submit] estimate link', linked.error.code);
  }
  try {
    await sendInquiryConfirmation({
      to: person.email, name: person.name, range,
      rows: [
        ['Rodzaj', typeLabel(input.eventType)],
        ['Termin', plDate(input.date) || 'do ustalenia'],
        ['Miejscowość', input.city],
        ...(person.venue ? [['Obiekt', person.venue] as [string, string]] : []),
        ['Liczba gości', input.guests ? String(input.guests) : 'do ustalenia'],
        ['Zakres', scopes.join(', ')],
        ['Kontakt', preference],
      ],
    });
  } catch (error) {
    console.error('[inquiry-submit] confirmation', error instanceof Error ? error.message : error);
  }
  return { status: 200, body: { ok: true } };
}
