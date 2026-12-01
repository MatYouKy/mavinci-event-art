'use client';

import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase/browser';
import { useSnackbar } from '@/contexts/SnackbarContext';
import FullScreenLoader from '@/components/UI/Loader/CustomModalLoader';
import ComposeEmailModal, { type EmailReplyContext } from '@/components/crm/ComposeEmailModal';
import { loadUnifiedEmailAccounts, type UnifiedEmailAccount } from '@/components/crm/UnifiedEmailComposer';
import { filesToMailAttachments } from '@/components/crm/email/mailAttachmentFiles';
import { dispatchCrmEmail, formatScheduledEmailDate } from '@/lib/emailScheduling';
import {
  linkEventEmail,
  loadEventMailRecipient,
  replyHeaders,
  replySubject,
  type EventMailMessage,
} from '@/lib/CRM/events/eventCorrespondence';

/** Nowa wiadomość o evencie (z plikami, np. z zakładki Pliki) albo odpowiedź na wiadomość z korespondencji eventu. */
export type EventMailCompose = { mode: 'new'; attachments?: File[] } | { mode: 'reply'; message: EventMailMessage };

/**
 * Okno wysyłki wiadomości o evencie — „Napisz do klienta” i „Odpowiedz” w Korespondencji, „Napisz wiadomość” w Szczegółach
 * i „Wyślij e-mailem” w Plikach (zaznaczone pliki od razu w załącznikach, można dołożyć kolejne: z komputera, z plików eventu,
 * z Dysku). Wysyłka od osoby wysyłającej (`send-email`, także zaplanowana), odpowiedź z In-Reply-To i References; wysłana
 * wiadomość trafia do wątku eventu (`link_event_email`). Na Macu: `EventCorrespondenceComposeSheet`.
 */
export default function EventMailComposeModal({
  eventId,
  compose,
  onClose,
  onSent,
}: {
  eventId: string;
  compose: EventMailCompose;
  onClose: () => void;
  onSent?: () => void;
}) {
  const { showSnackbar } = useSnackbar();
  const [accounts, setAccounts] = useState<UnifiedEmailAccount[] | null>(null);
  const [recipient, setRecipient] = useState<{ eventName: string; to: string; name: string } | null>(null);

  useEffect(() => {
    let active = true;
    Promise.all([
      loadUnifiedEmailAccounts(),
      loadEventMailRecipient(supabase, eventId).catch(() => ({ eventName: '', to: '', name: '' })),
    ])
      .then(([nextAccounts, nextRecipient]) => {
        if (!active) return;
        setAccounts(nextAccounts);
        setRecipient(nextRecipient);
      })
      .catch(() => {
        if (!active) return;
        showSnackbar('Błąd podczas ładowania kont email', 'error');
        onClose();
      });
    return () => {
      active = false;
    };
    // Okno wczytuje skrzynki i adresata raz, przy otwarciu.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [eventId]);

  if (!accounts || !recipient) {
    return <FullScreenLoader show title="Przygotowywanie wiadomości" description="Wczytuję skrzynki pocztowe i adresata eventu." />;
  }

  const reply = compose.mode === 'reply' ? compose.message : null;
  const replyContext: EmailReplyContext | undefined = reply
    ? { from: reply.from, to: reply.to, date: reply.at, subject: reply.subject, body: reply.body }
    : undefined;

  const send = async (draft: {
    to: string;
    subject: string;
    bodyHtml: string;
    attachments?: File[];
    fromAccountId?: string;
    cc?: string;
    bcc?: string;
    scheduledAt?: string | null;
  }) => {
    const {
      data: { session },
    } = await supabase.auth.getSession();
    if (!session) throw new Error('Brak sesji użytkownika');
    if (!draft.fromAccountId) throw new Error('Wybierz konto pocztowe nadawcy');
    const attachments = await filesToMailAttachments(draft.attachments || []);
    const headers = reply && reply.type === 'received' ? await replyHeaders(supabase, reply.id) : null;
    const result = await dispatchCrmEmail({
      accessToken: session.access_token,
      functionName: 'send-email',
      scheduledAt: draft.scheduledAt,
      metadata: { eventId, actionUrl: `/crm/events/${eventId}?tab=correspondence` },
      payload: {
        emailAccountId: draft.fromAccountId,
        to: draft.to,
        cc: draft.cc,
        bcc: draft.bcc,
        subject: draft.subject,
        body: draft.bodyHtml,
        attachments,
        inReplyTo: headers?.inReplyTo,
        references: headers?.references,
      },
    });
    await linkEventEmail(supabase, eventId, result);
    showSnackbar(
      result.scheduled && result.scheduledAt
        ? `Wiadomość zostanie wysłana ${formatScheduledEmailDate(result.scheduledAt)} — trafi do Korespondencji eventu`
        : 'Wiadomość wysłana — jest w Korespondencji eventu',
      'success',
    );
    if (result.warning) showSnackbar(String(result.warning), 'warning');
    // Okno zamyka `ComposeEmailModal` po udanej wysyłce (`onClose`).
    onSent?.();
  };

  return (
    <ComposeEmailModal
      isOpen
      onClose={onClose}
      onSend={send}
      emailAccounts={accounts}
      initialTo={reply ? reply.from : recipient.to}
      initialSubject={reply ? replySubject(reply.subject) : recipient.eventName}
      replyContext={replyContext}
      attachmentsEventId={eventId}
      initialAttachments={compose.mode === 'new' ? compose.attachments : undefined}
    />
  );
}
