/*
 * Status faktury do pokazania (u527) — jeden dla list faktur, rozliczenia eventu i „Klienta 360°” w CRM i na Macu.
 *
 * Pro forma jest opłacona, gdy na jej podstawie wystawiono fakturę zaliczkową, VAT albo końcową — bez wpłaty za proformę takich
 * faktur się nie wystawia. Baza ustawia wtedy jej stan płatności (`payment_status = 'paid'`, wyzwalacz
 * `project_proforma_advance_payment_state`, migracja 20261221190000); dokument zostaje „proforma” — nie jest należnością ani
 * wpływem, więc do sum i księgowości nie wchodzi. Tu taka proforma pokazuje się jako „Opłacona”.
 */

export interface InvoiceStatusSource {
  status?: string | null;
  payment_status?: string | null;
  is_proforma?: boolean | null;
  invoice_type?: string | null;
}

export type InvoiceDisplayStatus = 'draft' | 'proforma' | 'issued' | 'sent' | 'paid' | 'overdue' | 'cancelled';

export const INVOICE_STATUS_LABELS: Record<InvoiceDisplayStatus, string> = {
  draft: 'Szkic', proforma: 'Proforma', issued: 'Wystawiona', sent: 'Wysłana', paid: 'Opłacona', overdue: 'Przeterminowana',
  cancelled: 'Anulowana',
};

/** Pro forma (dokument informacyjny, nie faktura VAT). */
export const isProformaInvoice = (invoice: InvoiceStatusSource) => invoice.is_proforma === true || invoice.invoice_type === 'proforma';

/** Pro forma opłacona — wystawiono na jej podstawie fakturę (stan płatności z bazy); szkic i anulowana nigdy. */
export const isPaidProforma = (invoice: InvoiceStatusSource) =>
  isProformaInvoice(invoice) && invoice.status !== 'draft' && invoice.status !== 'cancelled' && invoice.payment_status === 'paid';

/** Status do pokazania: opłacona pro forma — `paid`, inne — status dokumentu (nieznany — `draft`). */
export function invoiceDisplayStatus(invoice: InvoiceStatusSource): InvoiceDisplayStatus {
  if (isPaidProforma(invoice)) return 'paid';
  const status = invoice.status ?? '';
  return status in INVOICE_STATUS_LABELS ? (status as InvoiceDisplayStatus) : 'draft';
}

export const invoiceStatusLabel = (invoice: InvoiceStatusSource) => INVOICE_STATUS_LABELS[invoiceDisplayStatus(invoice)];
