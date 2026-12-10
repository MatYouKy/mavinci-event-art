import { supabase } from '@/lib/supabase/browser';
import { formatPhone, phoneDuplicateConditions } from '@/lib/CRM/client/phoneFormat';
import { collectValidationErrors, personContactSchema } from '@/components/crm/contacts/contactValidation';

/*
 * Kontakt firmowy (osoba z organizacji, `contacts.contact_type = 'contact'`) — jeden zestaw pól, walidacja, wykrywanie
 * duplikatów i powiązanie z organizacją dla wszystkich miejsc w CRM (u480): „Nowy kontakt”, „Dodaj osobę” w organizacji,
 * organizacje w karcie kontaktu. Serwer aplikacji natywnych robi to samo w `src/lib/native/contactCard.ts`.
 */

export type PersonContactValues = {
  firstName: string;
  lastName: string;
  position: string;
  nip: string;
  email: string;
  phone: string;
  mobile: string;
  businessPhone: string;
  address: string;
  postalCode: string;
  city: string;
  notes: string;
};

export const EMPTY_PERSON_CONTACT: PersonContactValues = {
  firstName: '', lastName: '', position: '', nip: '', email: '', phone: '', mobile: '', businessPhone: '', address: '', postalCode: '',
  city: '', notes: '',
};

/** Błędy pól — klucze jak w formularzu „Nowy kontakt” (`person.firstName`, `person.postalCode`…). */
export function personContactErrors(values: PersonContactValues): Record<string, string> {
  return collectValidationErrors(personContactSchema, {
    firstName: values.firstName, lastName: values.lastName, email: values.email, phone: values.phone, mobile: values.mobile,
    businessPhone: values.businessPhone, nip: values.nip, postalCode: values.postalCode,
  }, 'person.');
}

const clean = (value: string) => value.trim() || null;
const digits = (value: string) => value.replace(/\D/g, '');

/** Wiersz `contacts` nowego kontaktu firmowego: e-mail małymi literami, telefony z kierunkowym, NIP same cyfry. */
export function personContactRow(values: PersonContactValues, createdBy: string | null) {
  return {
    contact_type: 'contact' as const,
    first_name: values.firstName.trim(),
    last_name: values.lastName.trim(),
    position: clean(values.position),
    nip: digits(values.nip) || null,
    email: values.email.trim().toLowerCase() || null,
    phone: formatPhone(values.phone) || null,
    mobile: formatPhone(values.mobile) || null,
    business_phone: formatPhone(values.businessPhone) || null,
    address: clean(values.address),
    postal_code: clean(values.postalCode),
    city: clean(values.city),
    notes: clean(values.notes),
    status: 'active' as const,
    created_by: createdBy,
  };
}

export type ExistingPerson = { id: string; full_name: string | null; first_name: string | null; last_name: string | null; position: string | null };

export const existingPersonName = (person: ExistingPerson) =>
  person.full_name || `${person.first_name || ''} ${person.last_name || ''}`.trim() || 'Kontakt bez nazwy';

/** Istniejący kontakt z tym samym e-mailem, telefonem (w każdym zapisie) albo NIP-em — jak w „Nowy kontakt”. */
export async function findExistingPerson(values: PersonContactValues): Promise<ExistingPerson | null> {
  const email = values.email.trim().toLowerCase();
  const nip = digits(values.nip);
  const conditions: string[] = [];
  // E-mail w cudzysłowie (przecinek albo nawias w adresie nie psuje filtra) — jak `existingContact` na serwerze.
  if (email) conditions.push(`email.ilike."${email.replaceAll('\\', '\\\\').replaceAll('"', '\\"')}"`);
  conditions.push(...phoneDuplicateConditions([formatPhone(values.phone), formatPhone(values.mobile), formatPhone(values.businessPhone)]));
  if (nip) conditions.push(`nip.eq.${nip}`);
  if (!conditions.length) return null;
  const { data, error } = await supabase
    .from('contacts')
    .select('id, full_name, first_name, last_name, position')
    .in('contact_type', ['contact', 'individual'])
    .or(conditions.join(','))
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  return (data as ExistingPerson | null) || null;
}

/**
 * Powiązanie osoby z organizacją (`contact_organizations`): stanowisko i „Główny kontakt”. Para osoba–organizacja jest w bazie
 * unikalna, więc dawne (zakończone) powiązanie wraca jako bieżące zamiast drugiego wiersza. Bieżące powiązanie — błąd, a z
 * `skipIfLinked` — bez zmian (wynik `false`).
 */
export async function linkPersonToOrganization(
  link: { contactId: string; organizationId: string; position: string; primary: boolean },
  options: { skipIfLinked?: boolean } = {},
): Promise<boolean> {
  const { data: existing, error: readError } = await supabase
    .from('contact_organizations')
    .select('id, is_current')
    .eq('contact_id', link.contactId)
    .eq('organization_id', link.organizationId)
    .maybeSingle();
  if (readError) throw readError;
  const values = { position: clean(link.position), is_primary: link.primary, is_current: true };
  if (existing && existing.is_current !== false) {
    if (options.skipIfLinked) return false;
    throw new Error('Ta osoba jest już powiązana z tą organizacją.');
  }
  const { error } = existing
    ? await supabase.from('contact_organizations').update({ ...values, ended_at: null }).eq('id', existing.id)
    : await supabase.from('contact_organizations').insert({ ...values, contact_id: link.contactId, organization_id: link.organizationId });
  if (error) throw error;
  return true;
}

/**
 * Szybkie dodanie osoby organizacji w formularzach eventu (imię, nazwisko, e-mail, telefon, stanowisko): te same zasady co
 * „Nowy kontakt” — walidacja, zapis telefonu z kierunkowym, a przy duplikacie (e-mail, telefon) istniejący kontakt zamiast
 * nowego. Wynik: identyfikator osoby (przypisanej do organizacji) i istniejący kontakt, jeśli go użyto.
 */
export async function quickOrganizationPerson(
  organizationId: string,
  person: { firstName: string; lastName: string; email: string; phone: string; position: string },
): Promise<{ contactId: string; existing: ExistingPerson | null }> {
  const values: PersonContactValues = { ...EMPTY_PERSON_CONTACT, ...person };
  const firstError = Object.values(personContactErrors(values))[0];
  if (firstError) throw new Error(firstError);
  const existing = await findExistingPerson(values);
  let contactId = existing?.id || '';
  if (!existing) {
    const { data, error } = await supabase.from('contacts').insert([personContactRow(values, null)]).select('id').single();
    if (error) throw error;
    contactId = String(data.id);
  }
  await linkPersonToOrganization({ contactId, organizationId, position: person.position, primary: false }, { skipIfLinked: true });
  return { contactId, existing };
}

/** Wszystkie wiersze zapytania — po 1000 (limit odpowiedzi bazy). */
async function allRows<T>(page: (from: number, to: number) => PromiseLike<{ data: unknown; error: unknown }>): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await page(from, from + 999);
    if (error) throw error;
    const chunk = (Array.isArray(data) ? data : []) as T[];
    rows.push(...chunk);
    if (chunk.length < 1000) return rows;
  }
}

export type OrganizationOption = { id: string; label: string; description: string; keywords: string };

/** Organizacje do wyboru (klienci i podwykonawcy): nazwa skrócona albo pełna, NIP, miasto. */
export async function loadOrganizationOptions(): Promise<OrganizationOption[]> {
  const rows = await allRows<{ id: string; name: string | null; alias: string | null; nip: string | null; city: string | null; organization_type: string | null }>(
    (from, to) => supabase.from('organizations').select('id, name, alias, nip, city, organization_type').order('name').order('id').range(from, to),
  );
  return rows
    .map((row) => ({
      id: row.id,
      label: row.alias || row.name || 'Organizacja bez nazwy',
      description: [row.organization_type === 'subcontractor' ? 'Podwykonawca' : '', row.alias && row.name ? row.name : '',
        row.nip ? `NIP ${row.nip}` : '', row.city || ''].filter(Boolean).join(' · '),
      keywords: [row.name, row.alias, row.nip, row.city].filter(Boolean).join(' '),
    }));
}

export type PersonOption = { id: string; full_name: string | null; first_name: string | null; last_name: string | null; email: string | null; position: string | null };

/** Kontakty firmowe i osoby prywatne do wyboru („Dodaj osobę” w organizacji). */
export function loadPersonOptions(): Promise<PersonOption[]> {
  return allRows<PersonOption>((from, to) => supabase
    .from('contacts')
    .select('id, full_name, first_name, last_name, email, position')
    .in('contact_type', ['contact', 'individual'])
    .order('full_name')
    .order('id')
    .range(from, to));
}
