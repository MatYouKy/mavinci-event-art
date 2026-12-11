'use client';

import { useState, useEffect, useRef } from 'react';
import { X, Send, Mail, Loader, Sparkles } from 'lucide-react';
import { supabase } from '@/lib/supabase/browser';
import { venueOutdatedOffers } from '@/lib/CRM/Offers/offerVenueBackground';
import { useSnackbar } from '@/contexts/SnackbarContext';
import { useCurrentEmployee } from '@/hooks/useCurrentEmployee';
import { compareSendingAccounts } from '@/lib/CRM/messages/sendingAccount';
import { linkDocumentEmailToEvent } from '@/lib/CRM/events/eventCorrespondence';
import {
  dispatchCrmEmail,
  formatScheduledEmailDate,
  resolveScheduledEmailDate,
} from '@/lib/emailScheduling';
import UnifiedEmailComposer, {
  EmailPreviewToggle,
  buildUnifiedEmailContent,
  buildUnifiedEmailHtml,
  hasUnifiedEmailBody,
  plainTextToEmailHtml,
  unifiedEmailHtmlToPlainText,
  type UnifiedEmailDraft,
} from './UnifiedEmailComposer';
import { filesToMailAttachments, mailFilesProblem } from './email/mailAttachmentFiles';

type EmailAccount = {
  id: string;
  email_address: string;
  from_name?: string | null;
  account_type?: 'personal' | 'shared' | 'system' | null;
  is_default?: boolean | null;
  employee_id?: string | null;
};

interface SendOfferEmailModalProps {
  offerId: string;
  offerNumber: string;
  clientEmail?: string;
  clientName?: string;
  eventId?: string;
  onClose: () => void;
  onSent?: () => void;
}

export default function SendOfferEmailModal({
  offerId,
  offerNumber,
  clientEmail = '',
  clientName = '',
  eventId,
  onClose,
  onSent,
}: SendOfferEmailModalProps) {
  const { showSnackbar } = useSnackbar();
  const { currentEmployee, loading: loadingEmployee } = useCurrentEmployee();
  const [loading, setLoading] = useState(false);
  const [aiOpen, setAiOpen] = useState(false);
  const [aiInstruction, setAiInstruction] = useState('Popraw błędy językowe i zredaguj wiadomość, zachowując jej sens.');
  const [aiBusy, setAiBusy] = useState(false);
  const [aiResult, setAiResult] = useState('');
  const aiLock = useRef(false);
  const [loadingAccounts, setLoadingAccounts] = useState(true);
  const [emailAccounts, setEmailAccounts] = useState<EmailAccount[]>([]);
  const [formData, setFormData] = useState<UnifiedEmailDraft>({
    fromAccountId: '',
    to: clientEmail,
    cc: '',
    bcc: '',
    subject: `Oferta ${offerNumber}`,
    messageHtml: plainTextToEmailHtml(`Dzień dobry,

W załączeniu przesyłam ofertę ${offerNumber}.

W razie pytań proszę o kontakt.`),
  });
  const [showPreview, setShowPreview] = useState(false);
  /** Dodatkowe pliki (z komputera i z Dysku) — PDF oferty dołącza funkcja poczty zawsze. */
  const [attachments, setAttachments] = useState<File[]>([]);
  const [previewHtml, setPreviewHtml] = useState('');
  const [previewLoading, setPreviewLoading] = useState(false);

  useEffect(() => {
    if (clientEmail) {
      setFormData((prev) => ({ ...prev, to: clientEmail }));
    }
  }, [clientEmail]);

  useEffect(() => {
    if (loadingEmployee) return;
    if (!currentEmployee?.id) {
      setEmailAccounts([]);
      setLoadingAccounts(false);
      return;
    }

    let cancelled = false;
    const loadEmailAccounts = async () => {
      setLoadingAccounts(true);
      try {
        const [personalResult, assignmentsResult] = await Promise.all([
          supabase
            .from('employee_email_accounts')
            .select('id, email_address, from_name, account_type, is_default, employee_id')
            .eq('employee_id', currentEmployee.id)
            .eq('is_active', true)
            .or('account_type.is.null,account_type.neq.system'),
          supabase
            .from('employee_email_account_assignments')
            .select('email_account_id')
            .eq('employee_id', currentEmployee.id)
            .eq('can_send', true),
        ]);

        if (personalResult.error) throw personalResult.error;
        if (assignmentsResult.error) throw assignmentsResult.error;

        const assignedIds = (assignmentsResult.data || []).map((row) => row.email_account_id);
        let assignedAccounts: EmailAccount[] = [];
        if (assignedIds.length > 0) {
          const { data, error } = await supabase
            .from('employee_email_accounts')
            .select('id, email_address, from_name, account_type, is_default, employee_id')
            .in('id', assignedIds)
            .eq('is_active', true)
            .or('account_type.is.null,account_type.neq.system');
          if (error) throw error;
          assignedAccounts = data || [];
        }

        const accounts = Array.from(
          new Map(
            [...(personalResult.data || []), ...assignedAccounts]
              .map((account) => [account.id, account]),
          ).values(),
        // Domyślnie własna skrzynka osoby wysyłającej (nie wspólna, np. biuro@).
        ).sort(compareSendingAccounts(currentEmployee.id));

        if (cancelled) return;
        setEmailAccounts(accounts);
        setFormData((current) => ({
          ...current,
          fromAccountId: accounts.some((account) => account.id === current.fromAccountId)
            ? current.fromAccountId
            : accounts[0]?.id || '',
        }));
      } catch (error) {
        console.error('Error loading offer sender accounts:', error);
        if (!cancelled) {
          setEmailAccounts([]);
          showSnackbar('Nie udało się pobrać skrzynek pracownika', 'error');
        }
      } finally {
        if (!cancelled) setLoadingAccounts(false);
      }
    };

    void loadEmailAccounts();
    return () => {
      cancelled = true;
    };
  }, [currentEmployee?.id, loadingEmployee, showSnackbar]);

  useEffect(() => {
    let cancelled = false;
    const refreshPreview = async () => {
      setPreviewLoading(true);
      try {
        const html = await buildUnifiedEmailHtml({
          draft: formData,
          purpose: 'offer',
          recipientName: clientName,
        });
        if (!cancelled) setPreviewHtml(html);
      } catch (error) {
        console.error('Error building offer email preview:', error);
      } finally {
        if (!cancelled) setPreviewLoading(false);
      }
    };
    void refreshPreview();
    return () => {
      cancelled = true;
    };
  }, [formData, clientName]);

  const redactEmail = async () => {
    if (aiLock.current || loading) return;
    const draft = unifiedEmailHtmlToPlainText(formData.messageHtml);
    if (!draft.trim() || !aiInstruction.trim()) {
      showSnackbar('Wpisz wiadomość oraz polecenie dla AI.', 'warning'); return;
    }
    aiLock.current = true; setAiBusy(true); setAiResult('');
    try {
      const { data, error } = await supabase.functions.invoke('assist-inquiry', {
        body: { action: 'edit_offer_email', subject: formData.subject, draft, additionalInstructions: aiInstruction },
      });
      if (error) {
        const payload = error.context instanceof Response ? await error.context.clone().json().catch(() => null) : null;
        throw new Error(payload?.error || error.message);
      }
      if (typeof data?.result?.body !== 'string' || !data.result.body.trim()) throw new Error('AI nie zwróciło treści wiadomości.');
      setAiResult(data.result.body.trim());
    } catch (error: any) { showSnackbar(error.message || 'Nie udało się zredagować wiadomości.', 'error'); }
    finally { aiLock.current = false; setAiBusy(false); }
  };

  const handleSend = async () => {
    if (aiLock.current) return;
    if (!formData.to.trim()) {
      showSnackbar('Wprowadź adres email odbiorcy', 'error');
      return;
    }

    if (!formData.subject.trim()) {
      showSnackbar('Wprowadź temat wiadomości', 'error');
      return;
    }

    if (!hasUnifiedEmailBody(formData.messageHtml)) {
      showSnackbar('Wprowadź treść wiadomości', 'error');
      return;
    }

    if (!formData.fromAccountId) {
      showSnackbar('Wybierz skrzynkę pracownika, z której ma zostać wysłana oferta', 'error');
      return;
    }

    const attachmentProblem = mailFilesProblem(attachments);
    if (attachmentProblem) {
      showSnackbar(attachmentProblem, 'error');
      return;
    }

    let scheduledAt: string | null;
    try {
      scheduledAt = resolveScheduledEmailDate(formData);
    } catch (error) {
      showSnackbar(error instanceof Error ? error.message : 'Nieprawidłowy termin wysyłki', 'error');
      return;
    }

    setLoading(true);

    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (!session) {
        showSnackbar('Brak sesji użytkownika', 'error');
        setLoading(false);
        return;
      }

      const currentEmail = await buildUnifiedEmailContent({
        draft: formData,
        purpose: 'offer',
        recipientName: clientName,
      });
      const { data: document, error: documentError } = await supabase.from('offers').select('generated_pdf_url,modified_after_generation').eq('id', offerId).single();
      if (documentError) throw documentError;
      if (!document.generated_pdf_url || document.modified_after_generation) throw new Error('Wygeneruj aktualny PDF oferty przed wysyłką.');
      // PDF sprzed zmiany „Tła ofert” miejsca oferty — okładka nieaktualna.
      if ((await venueOutdatedOffers(supabase, [offerId])).size) throw new Error('Wygeneruj aktualny PDF oferty przed wysyłką.');
      const extraAttachments = await filesToMailAttachments(attachments);
      const result = await dispatchCrmEmail({
        accessToken: session.access_token,
        functionName: 'send-offer-email',
        scheduledAt,
        metadata: {
          entityType: 'offer',
          entityId: offerId,
          markEntitySent: true,
          actionUrl: `/crm/offers/${offerId}`,
        },
        payload: {
          offerId,
          documentPath: document.generated_pdf_url,
          emailAccountId: formData.fromAccountId,
          to: formData.to,
          cc: formData.cc,
          bcc: formData.bcc,
          subject: formData.subject,
          message: unifiedEmailHtmlToPlainText(formData.messageHtml),
          messageHtml: currentEmail.html,
          signatureHtml: currentEmail.signatureHtml,
          recipientName: clientName,
          attachments: extraAttachments,
        },
      });
      // Oferta eventu — wiadomość trafia do korespondencji eventu.
      await linkDocumentEmailToEvent(supabase, 'offer', offerId, result);

      showSnackbar(
        result.scheduled && result.scheduledAt
          ? `Oferta zostanie wysłana ${formatScheduledEmailDate(result.scheduledAt)}`
          : 'Oferta wysłana przez email',
        'success',
      );
      if (result.warning) showSnackbar(String(result.warning), 'warning');
      // Starsza funkcja `send-offer-email` (przed wdrożeniem) pomija dodatkowe pliki — wtedy wyraźna informacja.
      if (extraAttachments.length && !result.scheduled && result.extraAttachments !== extraAttachments.length) {
        showSnackbar('Oferta wysłana bez dodatkowych załączników — funkcja poczty send-offer-email wymaga aktualizacji. Wyślij pliki osobno.', 'warning');
      }
      onSent?.();
      onClose();
    } catch (error: any) {
      console.error('Error sending email:', error);
      showSnackbar(error.message || 'Błąd podczas wysyłania email', 'error');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
      <div className="max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-xl border border-[#d3bb73]/20 bg-[#1c1f33]">
        <div className="flex items-center justify-between border-b border-[#d3bb73]/20 p-6">
          <div className="flex items-center gap-3">
            <Mail className="h-6 w-6 text-[#d3bb73]" />
            <h2 className="text-xl font-light text-[#e5e4e2]">Wyślij ofertę przez email</h2>
          </div>
          <button
            onClick={onClose}
            disabled={loading || aiBusy}
            className="rounded-lg p-2 text-[#e5e4e2]/60 transition-colors hover:bg-[#d3bb73]/10 hover:text-[#e5e4e2]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-4 p-6">
          <UnifiedEmailComposer
            editorAction={<button type="button" disabled={loading || aiBusy} onClick={() => setAiOpen(value => !value)} className="flex items-center gap-2 rounded-lg bg-[#d3bb73]/10 px-3 py-2 text-sm text-[#d3bb73] disabled:opacity-50"><Sparkles className="h-4 w-4" />Redaguj AI</button>}
            afterEditor={aiOpen && <div className="space-y-3 rounded-lg bg-black/10 p-3">
              <label className="block text-sm text-[#e5e4e2]">Polecenie dla AI
                <textarea maxLength={2000} rows={2} value={aiInstruction} disabled={loading || aiBusy} onChange={event => setAiInstruction(event.target.value)} placeholder="Np. popraw błędy lub napisz bardziej formalnie" className="mt-2 w-full rounded-lg border border-white/10 bg-[#250914] p-3" />
              </label>
              <button type="button" disabled={loading || aiBusy || !aiInstruction.trim()} onClick={() => void redactEmail()} className="rounded-lg bg-[#d3bb73] px-3 py-2 text-sm text-[#250914] disabled:opacity-50">{aiBusy ? 'Redagowanie…' : 'Przygotuj propozycję'}</button>
              {aiResult && <>
                <label className="block text-sm text-[#e5e4e2]">Propozycja treści
                  <textarea rows={8} value={aiResult} disabled={loading || aiBusy} onChange={event => setAiResult(event.target.value)} className="mt-2 w-full rounded-lg border border-white/10 bg-[#250914] p-3" />
                </label>
                <div className="flex gap-2">
                  <button type="button" disabled={loading || aiBusy || !aiResult.trim()} onClick={() => { setFormData(current => ({ ...current, messageHtml: plainTextToEmailHtml(aiResult.trim()) })); setAiResult(''); setAiOpen(false); }} className="rounded-lg bg-[#d3bb73] px-3 py-2 text-sm text-[#250914]">Zastosuj treść</button>
                  <button type="button" disabled={loading || aiBusy} onClick={() => setAiResult('')} className="rounded-lg bg-white/5 px-3 py-2 text-sm text-[#e5e4e2]">Odrzuć</button>
                </div>
              </>}
            </div>}
            draft={formData}
            onChange={setFormData}
            accounts={emailAccounts}
            accountsLoading={loadingAccounts || loadingEmployee}
            disabled={loading || aiBusy}
            showPreview={showPreview}
            previewHtml={previewHtml}
            recipientHint={clientName ? <span>Klient: {clientName}</span> : null}
            attachments={attachments}
            onAttachmentsChange={setAttachments}
            attachmentsEventId={eventId}
          >
          <div className="rounded-lg border border-blue-500/20 bg-blue-500/10 p-4">
            <p className="text-sm text-blue-400">
              Aktualny, wygenerowany PDF oferty {offerNumber} zostanie dołączony do wiadomości — dodatkowe pliki dodasz w „Załącznikach”.
            </p>
          </div>
          </UnifiedEmailComposer>
        </div>

        <div className="flex items-center justify-end gap-3 border-t border-[#d3bb73]/20 p-6">
          {/* „Podgląd” na pasku okna, po lewej — jak w pozostałych oknach wysyłki (u492). */}
          <EmailPreviewToggle showPreview={showPreview} onShowPreviewChange={setShowPreview} loading={previewLoading} className="mr-auto px-6 py-2.5" />
          <button
            onClick={onClose}
            disabled={loading || aiBusy}
            className="rounded-lg px-6 py-2.5 text-[#e5e4e2]/80 transition-colors hover:bg-[#d3bb73]/10 disabled:opacity-50"
          >
            Anuluj
          </button>
          <button
            onClick={handleSend}
            disabled={loading || aiBusy || loadingAccounts || !formData.fromAccountId}
            className="flex items-center gap-2 rounded-lg bg-[#d3bb73] px-6 py-2.5 font-medium text-[#1c1f33] transition-colors hover:bg-[#d3bb73]/90 disabled:opacity-50"
          >
            {loading ? (
              <>
                <Loader className="h-4 w-4 animate-spin" />
                {formData.deliveryMode === 'scheduled' ? 'Planowanie...' : 'Wysyłanie...'}
              </>
            ) : (
              <>
                <Send className="h-4 w-4" />
                {formData.deliveryMode === 'scheduled' ? 'Zaplanuj ofertę' : 'Wyślij ofertę'}
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
