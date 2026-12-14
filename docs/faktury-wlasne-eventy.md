# Faktury za własne eventy

Zakres pracownika `finances_event_invoices` („Faktury za własne eventy”, Uprawnienia → Finanse i dane) dla osób
z poziomem **„Własna sprzedaż”** w „Finansach według działalności” (np. dyrektor sprzedaży). Pozwala po podsumowaniu
eventu samemu wystawić fakturę i wysłać ją do KSeF — bez dostępu do faktur całej firmy, kosztów działalności, banku
i deklaracji.

## Co może

- Wystawić fakturę (VAT, zaliczkową, proformę, końcową) **tylko za event ze swojej sprzedaży** (`invoice_sales_event_owned`:
  zaakceptowana kalkulacja / oferta, którą przygotował, albo oferta jego sprzedawcy z portalu).
- Fakturę wystawia działalność przypisana do eventu (`events.my_company_id`), w której ma poziom „Własna sprzedaż”.
- Zmieniać szkic, status i wysłać do KSeF **swojej** faktury takiego eventu; korekta — tylko do własnej faktury.
- Bez wypożyczeń i faktur bez eventu.

Przy poziomie „Wystawianie faktur” lub wyższym zakres nic nie zmienia.

## Gdzie to jest pilnowane

Migracja `20261212380000_own_event_invoices.sql`:

- `private.own_event_invoice_company(company)` — zakres + zakres „sales” + poziom `sales` w działalności;
- `can_manage_invoice_company` (wystawianie) i `can_manage_invoice` (konkretny dokument: własny, event z własnej sprzedaży);
- trigger `guard_sales_invoice_write` — dodatkowo: faktura musi mieć event i działalność eventu;
- `get_invoice_finance_access` — `canIssueInvoices`, `canIssueOwnEventInvoices`, `ownEventInvoiceCompanyIds`;
- `get_event_finance_access.canIssueInvoices`, `get_invoice_settings_for_creation`;
- `admin_set_employee_section_permissions` — nowy znany zakres.

`can_manage_invoices()` celowo bez zmian (kolejki kroków eventów, wypożyczenia).

CRM: `src/lib/invoices/financeAccess.ts` (`canIssueInvoiceInCompany`, `canManageInvoiceRow`, `issuesOnlyOwnEventInvoices`),
`/crm/invoices/new` (wymagany event, bez „Wypożyczenie”), `/crm/invoices`, `/crm/invoices/[id]` (KSeF, status).
Mac: serwer natywny (`src/lib/native/financeInvoiceForm.ts`, `financeInvoices.ts`) — te same zasady.
