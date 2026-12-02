'use client';

import { useState, type ReactNode } from 'react';
import { Loader2, ShieldAlert } from 'lucide-react';
import { Modal } from '@/components/UI/Modal';
import { useSnackbar } from '@/contexts/SnackbarContext';
import { blockableSenderDomain, parseMailSender, SPAM_RETENTION_DAYS } from '@/lib/CRM/messages/mailSafety';
import { spamMarkFeedback, spamUnmarkFeedback, type SpamMarkResult, type SpamUnmarkResult } from '@/lib/CRM/messages/messagesQueries';
import { useMarkMessageSpamMutation, useUnmarkMessageSpamMutation, type SpamBlock } from '@/store/api/messagesApi';

/** Wiadomość do Spamu: odebrana (id), nadawca i skrzynka (do sprawdzenia domeny firmy). */
export type SpamTarget = { id: string; from: string; email_account_id?: string | null };

const domainOf = (address?: string | null) => String(address || '').split('@')[1]?.toLowerCase() || null;

/**
 * „Oznacz jako spam” — jak „Niechciane” w Thunderbirdzie: wybór, czy zablokować adres nadawcy, całą jego domenę, czy tylko
 * tę wiadomość. Domeny poczty ogólnodostępnej (gmail.com, wp.pl…) i domeny firmy nie da się zablokować w całości.
 */
export function SpamDialog({ target, mailboxAddress, busy, onCancel, onConfirm }: {
  target: SpamTarget | null;
  mailboxAddress?: string | null;
  busy: boolean;
  onCancel: () => void;
  onConfirm: (block: SpamBlock) => void;
}) {
  const sender = parseMailSender(target?.from);
  const own = domainOf(mailboxAddress);
  const fromOwn = Boolean(own && sender.domain === own);
  const domain = fromOwn ? null : blockableSenderDomain(target?.from);
  const canAddress = Boolean(sender.address) && !fromOwn;
  const [choice, setChoice] = useState<SpamBlock | null>(null);
  const block: SpamBlock = choice === 'domain' && !domain ? 'address' : choice === 'address' && !canAddress ? 'none' : choice || (canAddress ? 'address' : 'none');
  const option = (value: SpamBlock, title: string, description: ReactNode, disabled = false) => (
    <label key={value} className={`flex cursor-pointer gap-3 rounded-lg border px-3 py-2.5 ${block === value ? 'border-[#d3bb73]/60 bg-[#d3bb73]/10' : 'border-white/10 hover:bg-white/5'} ${disabled ? 'cursor-not-allowed opacity-45' : ''}`}>
      <input type="radio" name="spam-block" className="mt-1 accent-[#d3bb73]" checked={block === value} disabled={disabled || busy}
        onChange={() => setChoice(value)} />
      <span className="min-w-0">
        <span className="block text-sm text-white">{title}</span>
        <span className="block text-xs leading-relaxed text-[#e5e4e2]/60">{description}</span>
      </span>
    </label>
  );
  return (
    <Modal open={Boolean(target)} onClose={() => { if (!busy) { setChoice(null); onCancel(); } }} title="Oznacz jako spam">
      <div className="space-y-3">
        <p className="flex items-start gap-2 text-sm text-[#e5e4e2]/80">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-red-300" />
          <span>Wiadomość od <span className="break-all font-medium text-white">{sender.address || target?.from}</span> trafi do folderu Spam.</span>
        </p>
        {option('address', `Zablokuj nadawcę${sender.address ? ` ${sender.address}` : ''}`,
          fromOwn ? 'To adres z domeny firmy — nie można go zablokować.' : 'Kolejne wiadomości z tego adresu trafią od razu do Spamu, a wcześniejsze zostaną tam przeniesione.',
          !canAddress)}
        {option('domain', domain ? `Zablokuj całą domenę ${domain}` : 'Zablokuj całą domenę',
          domain ? 'Wszystkie adresy z tej domeny — przydatne, gdy oszuści piszą z wielu adresów jednej domeny.' : 'Niedostępne dla poczty ogólnodostępnej (np. gmail.com, wp.pl) i domeny firmy.',
          !domain)}
        {option('none', 'Tylko ta wiadomość', 'Nadawca nie zostanie zablokowany.')}
        <p className="text-xs leading-relaxed text-[#e5e4e2]/50">
          Wiadomości w Spamie nie liczą się do nieprzeczytanych i są usuwane automatycznie po {SPAM_RETENTION_DAYS} dniach.
          Na serwerze pocztowym (np. w Thunderbirdzie) wiadomość pozostaje bez zmian.
        </p>
        <div className="flex justify-end gap-2 pt-1">
          <button type="button" disabled={busy} onClick={() => { setChoice(null); onCancel(); }}
            className="rounded-lg px-4 py-2 text-sm text-[#e5e4e2]/80 hover:bg-white/5 disabled:opacity-50">Anuluj</button>
          <button type="button" disabled={busy} onClick={() => { setChoice(null); onConfirm(block); }}
            className="inline-flex items-center gap-2 rounded-lg bg-red-500/85 px-4 py-2 text-sm font-medium text-white hover:bg-red-500 disabled:cursor-wait disabled:opacity-60">
            {busy && <Loader2 className="h-4 w-4 animate-spin" />}
            Przenieś do Spamu
          </button>
        </div>
      </div>
    </Modal>
  );
}

/**
 * „Oznacz jako spam” i „To nie spam” w CRM (lista, podgląd, pełny widok wiadomości): okno wyboru blokady, zapis, komunikat.
 * `dialog` trzeba wyrenderować w komponencie, który używa hooka.
 */
export function useMessageSpam({ accounts, onMarked, onRestored }: {
  accounts: Array<{ id: string; email_address: string }>;
  onMarked?: (target: SpamTarget, result: SpamMarkResult) => void;
  onRestored?: (target: SpamTarget, result: SpamUnmarkResult) => void;
}) {
  const { showSnackbar } = useSnackbar();
  const [target, setTarget] = useState<SpamTarget | null>(null);
  const [restoringId, setRestoringId] = useState<string | null>(null);
  const [markSpam, { isLoading: marking }] = useMarkMessageSpamMutation();
  const [unmarkSpam] = useUnmarkMessageSpamMutation();
  const mailboxAddress = accounts.find((account) => account.id === target?.email_account_id)?.email_address || null;

  const confirm = async (block: SpamBlock) => {
    if (!target) return;
    const current = target;
    try {
      const result = await markSpam({ id: current.id, block }).unwrap();
      setTarget(null);
      showSnackbar(spamMarkFeedback(result), 'success', 7000);
      onMarked?.(current, result);
    } catch (error) {
      showSnackbar((error as { error?: string })?.error || 'Nie udało się przenieść wiadomości do Spamu.', 'error');
    }
  };

  const notSpam = async (message: SpamTarget) => {
    if (restoringId) return;
    setRestoringId(message.id);
    try {
      const result = await unmarkSpam({ id: message.id, unblock: true }).unwrap();
      showSnackbar(spamUnmarkFeedback(result), 'success', 7000);
      onRestored?.(message, result);
    } catch (error) {
      showSnackbar((error as { error?: string })?.error || 'Nie udało się przywrócić wiadomości ze Spamu.', 'error');
    } finally {
      setRestoringId(null);
    }
  };

  const dialog = (
    <SpamDialog key={target?.id || 'none'} target={target} mailboxAddress={mailboxAddress} busy={marking}
      onCancel={() => setTarget(null)} onConfirm={(block) => { void confirm(block); }} />
  );
  return { requestSpam: (message: SpamTarget) => setTarget(message), notSpam, restoringId, dialog };
}
