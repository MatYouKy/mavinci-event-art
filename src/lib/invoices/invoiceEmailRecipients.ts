import type { SupabaseClient } from '@supabase/supabase-js';

/**
 * Adresaci e-maila z fakturą / przypomnienia — wspólne dla CRM (`SendInvoiceEmailModal`) i serwera aplikacji na Maca
 * (`src/lib/native/finance.ts`). Kolejność podpowiedzi (pierwsza jest wybrana):
 *   1. płatnicy wydarzenia (`event_billing_contacts`) — znacznik „opiekun”,
 *   2. kontakt przypisany do wydarzenia (`events.contact_person_id`) — znacznik „kontakt eventu”,
 *   3. główna osoba organizacji, potem alfabetycznie,
 *   4. ogólny adres organizacji, adres zapisany na fakturze.
 */
export type InvoiceEmailRecipient = {
  contactId: string | null;
  email: string;
  name: string;
  position: string | null;
  preferred: boolean;
  eventContact: boolean;
};

export type InvoiceRecipientSource = {
  event_id?: string | null;
  organization_id?: string | null;
  buyer_contact_id?: string | null;
  buyer_email?: string | null;
  buyer_name?: string | null;
};

type ContactRow = { id?: string | null; full_name?: string | null; first_name?: string | null; last_name?: string | null; email?: string | null };

const text = (value: unknown) => (typeof value === 'string' ? value : value == null ? '' : String(value));
const contactName = (contact: ContactRow) =>
  text(contact.full_name) || `${text(contact.first_name)} ${text(contact.last_name)}`.trim() || text(contact.email);
const one = <T,>(value: T | T[] | null | undefined): T | null => (Array.isArray(value) ? value[0] ?? null : value ?? null);

async function eventContactOf(client: SupabaseClient, eventId: string | null | undefined): Promise<ContactRow | null> {
  if (!eventId) return null;
  const { data: event } = await client.from('events').select('contact_person_id').eq('id', eventId).maybeSingle();
  const contactId = text((event as { contact_person_id?: string | null } | null)?.contact_person_id);
  if (!contactId) return null;
  const { data: contact } = await client.from('contacts').select('id,full_name,first_name,last_name,email').eq('id', contactId).maybeSingle();
  return (contact as ContactRow | null) || null;
}

export async function loadInvoiceEmailRecipients(
  client: SupabaseClient,
  invoice: InvoiceRecipientSource,
  fallback: { email?: string | null; name?: string | null } = {},
): Promise<{ organizationName: string; options: InvoiceEmailRecipient[] }> {
  const buyerEmail = text(invoice.buyer_email || fallback.email).trim();
  const buyerName = text(invoice.buyer_name || fallback.name);
  const organizationId = invoice.organization_id || null;
  const eventContactPromise = eventContactOf(client, invoice.event_id);

  const dedupe = (options: InvoiceEmailRecipient[]) => options.filter((option, index, all) =>
    all.findIndex((candidate) => candidate.email.toLowerCase() === option.email.toLowerCase()) === index);

  if (!organizationId) {
    const eventContact = await eventContactPromise;
    const options: InvoiceEmailRecipient[] = [];
    if (eventContact?.email) {
      options.push({ contactId: text(eventContact.id) || null, email: text(eventContact.email).trim(), name: contactName(eventContact),
        position: 'Kontakt eventu', preferred: false, eventContact: true });
    }
    if (buyerEmail) {
      options.push({ contactId: invoice.buyer_contact_id || null, email: buyerEmail, name: buyerName || buyerEmail,
        position: null, preferred: options.length === 0, eventContact: false });
    }
    return { organizationName: buyerName, options: dedupe(options) };
  }

  const [organizationResult, contactsResult, billingResult, eventContact] = await Promise.all([
    client.from('organizations').select('id,name,alias,email').eq('id', organizationId).maybeSingle(),
    client.from('contact_organizations')
      .select('contact_id, position, is_primary, contact:contacts(id,full_name,first_name,last_name,email)')
      .eq('organization_id', organizationId).eq('is_current', true).order('is_primary', { ascending: false }),
    invoice.event_id
      ? client.from('event_billing_contacts').select('contact_id,is_primary')
        .eq('event_id', invoice.event_id).eq('organization_id', organizationId).order('is_primary', { ascending: false })
      : Promise.resolve({ data: [] as { contact_id: string }[], error: null }),
    eventContactPromise,
  ]);

  const organization = organizationResult.data as { name?: string | null; alias?: string | null; email?: string | null } | null;
  const preferredIds = new Set(((billingResult.data || []) as { contact_id?: string | null }[]).map((row) => text(row.contact_id)));
  const eventContactId = text(eventContact?.id);

  const people = ((contactsResult.data || []) as { position?: string | null; is_primary?: boolean | null; contact?: ContactRow | ContactRow[] | null }[])
    .map((relation) => {
      const contact = one(relation.contact);
      if (!contact?.email) return null;
      const id = text(contact.id);
      return {
        contactId: id || null,
        email: text(contact.email).trim(),
        name: contactName(contact),
        position: relation.position || null,
        preferred: preferredIds.has(id),
        eventContact: Boolean(eventContactId) && id === eventContactId,
        primary: relation.is_primary === true,
      };
    })
    .filter((item): item is InvoiceEmailRecipient & { primary: boolean } => item !== null);

  // Kontakt eventu spoza bieżących osób organizacji (np. zmienił firmę w kartotece) — nadal podpowiadamy jego adres.
  if (eventContact?.email && !people.some((person) => person.contactId === eventContactId)) {
    people.push({ contactId: eventContactId || null, email: text(eventContact.email).trim(), name: contactName(eventContact),
      position: 'Kontakt eventu', preferred: preferredIds.has(eventContactId), eventContact: true, primary: false });
  }

  people.sort((left, right) => {
    if (left.preferred !== right.preferred) return left.preferred ? -1 : 1;
    if (left.eventContact !== right.eventContact) return left.eventContact ? -1 : 1;
    if (left.primary !== right.primary) return left.primary ? -1 : 1;
    return left.name.localeCompare(right.name, 'pl');
  });

  const options: InvoiceEmailRecipient[] = people.map(({ primary: _primary, ...option }) => option);
  if (organization?.email) {
    options.push({ contactId: null, email: text(organization.email).trim(), name: text(organization.alias) || text(organization.name),
      position: 'Ogólny adres organizacji', preferred: options.length === 0, eventContact: false });
  }
  if (buyerEmail && invoice.buyer_email && !options.some((option) => option.email === buyerEmail)) {
    options.push({ contactId: invoice.buyer_contact_id || null, email: buyerEmail, name: buyerName || buyerEmail,
      position: 'Adres zapisany na fakturze', preferred: options.length === 0, eventContact: false });
  }
  return {
    organizationName: text(organization?.alias) || text(organization?.name) || buyerName,
    options: dedupe(options),
  };
}
