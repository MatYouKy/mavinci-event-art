'use client';

import { useState } from 'react';
import { Check, Copy, Link2, Loader2 } from 'lucide-react';
import { Modal } from '@/components/UI/Modal';
import { useSnackbar } from '@/contexts/SnackbarContext';
import { requestPortalAccess } from './CrmSellerProfileSettings';

/*
 * „Link do logowania” (Sprzedawcy: kartoteka i „Gotowość do pracy”): zamiast e-maila z systemu CRM przygotowuje link do
 * pierwszego logowania (albo ustawienia nowego hasła, gdy konto już jest) — `/bridge/seller/invite` z `delivery: 'link'`.
 * Pracownik kopiuje link albo gotową wiadomość i wysyła sprzedawcy sam (SMS, WhatsApp, własna skrzynka). Link jest
 * ważny 14 dni, do ustawienia hasła (`password_access_links`).
 */

const fieldClass = 'w-full rounded-lg bg-[#0f1119] px-3 py-2.5 text-sm text-[#e5e4e2] outline-none ring-1 ring-white/[0.06] focus:ring-[#d3bb73]/30';

const draftMessage = (name: string, url: string, newAccount: boolean) => [
  `Dzień dobry${name ? ` ${name.split(' ')[0]}` : ''},`,
  '',
  newAccount
    ? 'zapraszam do portalu sprzedawcy MAVINCI. Pod linkiem ustawisz hasło i od razu się zalogujesz:'
    : 'przesyłam link do ustawienia hasła w portalu sprzedawcy MAVINCI:',
  url,
  '',
  'Link jest ważny 14 dni. Po ustawieniu hasła logujesz się na mavinci.pl/login.',
  '',
  'Pozdrawiam',
].join('\n');

export default function SellerPortalLinkButton({ partnerId, sellerName, className, label = 'Link do logowania' }: {
  partnerId: string;
  sellerName?: string | null;
  className?: string;
  label?: string;
}) {
  const { showSnackbar } = useSnackbar();
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ url: string; email: string; newAccount: boolean } | null>(null);
  const [message, setMessage] = useState('');
  const [copied, setCopied] = useState<'link' | 'message' | null>(null);

  const prepare = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const access = await requestPortalAccess(partnerId, true, 'link');
      if (!access.actionUrl) throw new Error('Serwer nie zwrócił linku. Odśwież stronę po wdrożeniu nowej wersji CRM.');
      const next = { url: access.actionUrl, email: access.email, newAccount: access.newAccount !== false };
      setResult(next);
      setMessage(draftMessage(sellerName || '', next.url, next.newAccount));
      setCopied(null);
      // Nowy link zastąpił poprzedni — „Dostęp do portalu”, gotowość i lista sprzedawców odświeżają się (u522).
      window.dispatchEvent(new Event('seller-workspace-changed'));
    } catch (cause) {
      showSnackbar(cause instanceof Error ? cause.message : 'Nie udało się przygotować linku.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const copy = async (kind: 'link' | 'message') => {
    if (!result) return;
    try {
      await navigator.clipboard.writeText(kind === 'link' ? result.url : message);
      setCopied(kind);
      showSnackbar(kind === 'link' ? 'Skopiowano link do logowania' : 'Skopiowano wiadomość z linkiem', 'success');
    } catch {
      showSnackbar('Nie udało się skopiować — zaznacz tekst i skopiuj ręcznie.', 'error');
    }
  };

  return (
    <>
      <button type="button" onClick={() => void prepare()} disabled={busy} title="Skopiuj link i wyślij go sprzedawcy sam — bez e-maila z systemu"
        className={className || 'flex items-center gap-1 rounded-md bg-white/5 px-2 py-1.5 text-[11px] text-[#d3bb73] hover:bg-white/10 disabled:opacity-50'}>
        {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Link2 className="h-3.5 w-3.5" />} {label}
      </button>
      <Modal open={Boolean(result)} onClose={() => setResult(null)} title="Link do logowania" scrollBody>
        {result && (
          <div className="space-y-4 text-sm text-[#e5e4e2]">
            <p className="text-white/65">
              {result.newAccount ? 'Link do pierwszego logowania' : 'Link do ustawienia nowego hasła'} dla konta <strong>{result.email}</strong>.
              Wyślij go sprzedawcy sam — e-mail z systemu nie został wysłany.
            </p>
            <div className="flex gap-2">
              <input readOnly value={result.url} onFocus={(event) => event.target.select()} aria-label="Link do logowania" className={`${fieldClass} font-mono text-xs`} />
              <button type="button" onClick={() => void copy('link')} className="flex shrink-0 items-center gap-2 rounded-lg bg-[#d3bb73] px-3 text-sm font-medium text-[#111522]">
                {copied === 'link' ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />} Kopiuj link
              </button>
            </div>
            <label className="block text-xs text-white/50">Wiadomość do sprzedawcy (możesz ją zmienić)
              <textarea value={message} onChange={(event) => setMessage(event.target.value)} rows={9} className={`${fieldClass} mt-1.5 leading-6`} />
            </label>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="max-w-md text-xs leading-5 text-white/40">Link jest ważny 14 dni, do chwili ustawienia hasła; poprzedni przestał działać. Przekaż go tylko tej osobie — kto go otworzy, ustawi hasło do jej konta.</p>
              <button type="button" onClick={() => void copy('message')} className="flex items-center gap-2 rounded-lg bg-white/5 px-3 py-2 text-sm text-[#d3bb73] hover:bg-white/10">
                {copied === 'message' ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />} Kopiuj wiadomość z linkiem
              </button>
            </div>
          </div>
        )}
      </Modal>
    </>
  );
}
