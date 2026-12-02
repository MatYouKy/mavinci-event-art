'use client';

import { useEffect, useRef, useState } from 'react';
import ComposeEmailModal from '@/components/crm/ComposeEmailModal';
import { loadUnifiedEmailAccounts, type UnifiedEmailAccount } from '@/components/crm/UnifiedEmailComposer';
import { useSnackbar } from '@/contexts/SnackbarContext';
import { dispatchCrmEmail, formatScheduledEmailDate } from '@/lib/emailScheduling';
import { supabase } from '@/lib/supabase/browser';

/*
 * „Napisz” do klienta zapytania — zawsze w CRM, bez programu pocztowego (`docs/inquiry-mail.md`). Okno wiadomości
 * (`ComposeEmailModal`) ze skrzynkami, z których pracownik może wysyłać (`loadUnifiedEmailAccounts`). Z uprawnieniem do zapytania
 * (`linked`) wiadomość idzie przez `send-email` z `inquiryId` — trafia do korespondencji zapytania (po utworzeniu eventu także
 * eventu) i jest zapisana jako kontakt z klientem; bez uprawnienia — zwykła wiadomość z własnej skrzynki (widoczna w Wiadomościach).
 * Używane w lejku (karta zapytania), w karcie zapytania i obok edytora kalkulacji — tak samo na Macu i w telefonie.
 */

export type InquiryMailRequest = {
  inquiryId: string;
  /** Tytuł zapytania do tematu („Zapytanie: …”). */
  title: string;
  to: string;
  clientName?: string | null;
  /** Wiadomość do korespondencji zapytania (uprawnienie do pracy z zapytaniem; sprawdza też serwer). */
  linked: boolean;
  /** Event zapytania — „Z plików eventu” w załącznikach. */
  eventId?: string | null;
};

type SentMessage = {
  to: string;
  subject: string;
  bodyHtml: string;
  attachments?: File[];
  fromAccountId?: string;
  cc?: string;
  bcc?: string;
  scheduledAt?: string | null;
};

const fileToAttachment = async (file: File) => {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
  return {
    filename: file.name,
    content: dataUrl.split(',')[1] || '',
    contentType: file.type || 'application/octet-stream',
    contentDisposition: 'attachment',
  };
};

export default function InquiryMailComposer({ request, onClose, onSent, onImproveWithAI }: {
  request: InquiryMailRequest | null;
  onClose: () => void;
  onSent?: () => void;
  onImproveWithAI?: (draft: { subject: string; body: string }) => Promise<{ subject?: string; body: string }>;
}) {
  const { showSnackbar } = useSnackbar();
  const [accounts, setAccounts] = useState<UnifiedEmailAccount[] | null>(null);
  // Zamknięcie bez skrzynek — przez ref, żeby nowa funkcja `onClose` z rodzica nie wczytywała skrzynek od nowa.
  const closeRef = useRef(onClose);
  useEffect(() => { closeRef.current = onClose; }, [onClose]);

  useEffect(() => {
    setAccounts(null);
    if (!request) return;
    let active = true;
    loadUnifiedEmailAccounts()
      .then((rows) => {
        if (!active) return;
        if (!rows.length) {
          showSnackbar('Nie masz skrzynki, z której możesz wysyłać wiadomości — dostęp nadaje administrator.', 'error');
          closeRef.current();
          return;
        }
        setAccounts(rows);
      })
      .catch(() => {
        if (!active) return;
        showSnackbar('Nie udało się wczytać skrzynek pocztowych.', 'error');
        closeRef.current();
      });
    return () => { active = false; };
  }, [request, showSnackbar]);

  if (!request || !accounts) return null;

  const send = async (message: SentMessage) => {
    const { data: sessionData } = await supabase.auth.getSession();
    const token = sessionData.session?.access_token;
    if (!token) throw new Error('Brak aktywnej sesji');
    const attachments = await Promise.all((message.attachments || []).map(fileToAttachment));
    const result = await dispatchCrmEmail({
      accessToken: token,
      functionName: 'send-email',
      scheduledAt: message.scheduledAt,
      metadata: request.linked
        ? { entityType: 'inquiry', entityId: request.inquiryId, inquiryId: request.inquiryId, actionUrl: `/crm/inquiries/${request.inquiryId}` }
        : { entityType: 'message', actionUrl: '/crm/messages' },
      payload: {
        ...(request.linked ? { inquiryId: request.inquiryId } : {}),
        emailAccountId: message.fromAccountId,
        to: message.to,
        cc: message.cc,
        bcc: message.bcc,
        subject: message.subject,
        body: message.bodyHtml,
        attachments,
      },
    });
    showSnackbar(
      result.scheduled && result.scheduledAt
        ? `Wiadomość zostanie wysłana ${formatScheduledEmailDate(result.scheduledAt)}`
        : request.linked ? 'Wiadomość została wysłana i zapisana jako kontakt' : 'Wiadomość została wysłana',
      'success',
    );
    onSent?.();
  };

  return (
    <ComposeEmailModal
      isOpen
      onClose={onClose}
      onSend={send}
      initialTo={request.to}
      initialSubject={`Zapytanie: ${request.title}`}
      initialBody={`Dzień dobry${request.clientName ? ` ${request.clientName}` : ''},\n\n`}
      emailAccounts={accounts}
      selectedAccountId={accounts.find((account) => account.is_default)?.id}
      onImproveWithAI={onImproveWithAI}
      attachmentsEventId={request.eventId || null}
    />
  );
}
