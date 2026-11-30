import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Feather } from '@expo/vector-icons';

import { Chip, Label, SmallButton, kit, useNotice } from '../Inquiries/InquiryKit';
import {
  approveOffer, generateOfferPdf, offerDocumentState, offerEmailSetup, offerPdfLink, requestOfferApproval, sendOfferEmail,
  type OfferApproval, type OfferEmailSetup,
} from '../../lib/offerWizardApi';
import { redactOfferEmail, rejectOfferApproval } from '../../lib/offersApi';
import { colors, glow, spacing, tone, typography, withAlpha } from '../../theme';

/*
 * Dokument oferty w aplikacji — po utworzeniu oferty kreatorem i w zakładce „Oferty” eventu (jak strona oferty na Macu):
 * PDF jak „Generuj PDF” w CRM (po utworzeniu od razu, z postępem; nieaktualny PDF — ponowne wygenerowanie), podgląd PDF,
 * akceptacja rabatu ponad limit („Wyślij do akceptacji” z uzasadnieniem, akceptujący — „Zaakceptuj” / „Odrzuć” z powodem,
 * „Sprawdź decyzję”; wysyłka dopiero po akceptacji), wysyłka e-mailem ze skrzynki pracownika (adresat, temat i treść jak w CRM,
 * „Redaguj AI” według polecenia jak na Macu, PDF w załączniku). Operacje `/bridge/native/v1/offers` (`op=offer|pdf|emailSetup`,
 * `approvalRequest|approvalDecide|emailSend|emailAI`).
 */

type Notice = ReturnType<typeof useNotice>;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const recipients = (value: string) => value.split(/[,;]/).map((item) => item.trim()).filter(Boolean);

export function OfferResultPanel({ offerId, number, headline, autoGenerate = false, openEmail: emailOnLoad = false, notice, onShowPdf, onChanged, actions }: {
  offerId: string;
  number: string;
  /** Nagłówek karty (po utworzeniu: „Oferta … jest gotowa”). */
  headline?: React.ReactNode;
  /** Po utworzeniu oferty — PDF od razu (jak „Oferta ze spotkania”). */
  autoGenerate?: boolean;
  /** „Wyślij ofertę” z karty eventu — okno wysyłki od razu, gdy PDF jest aktualny. */
  openEmail?: boolean;
  notice: Notice;
  /** Otwarcie PDF (iOS — przeglądarka PDF w aplikacji, Android — systemowa). */
  onShowPdf: (url: string, title: string) => void;
  /** Zmiana oferty (PDF, wysyłka, akceptacja) — odświeżenie listy ofert. */
  onChanged?: () => void;
  /** Dodatkowe przyciski pod dokumentem (np. „Wróć do eventu”). */
  actions?: React.ReactNode;
}) {
  const [loaded, setLoaded] = useState(false);
  const [pdfReady, setPdfReady] = useState(false);
  const [pdfExists, setPdfExists] = useState(false);
  const [canManage, setCanManage] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [approval, setApproval] = useState<OfferApproval | null>(null);
  const [approvalNote, setApprovalNote] = useState('');
  const [email, setEmail] = useState<OfferEmailSetup | null>(null);
  const [form, setForm] = useState({ to: '', subject: '', text: '', accountId: '' });
  const [sent, setSent] = useState(false);
  const [aiOpen, setAiOpen] = useState(false);
  const [aiInstruction, setAiInstruction] = useState('');
  const [aiResult, setAiResult] = useState<string | null>(null);
  const started = useRef<string | null>(null);
  const emailOpened = useRef(false);
  const current = useRef(offerId);
  current.current = offerId;

  const apply = useCallback((state: Awaited<ReturnType<typeof offerDocumentState>>) => {
    setApproval(state.approval);
    setPdfReady(state.pdfReady);
    setPdfExists(state.pdfExists);
    setCanManage(state.canManage);
    setLoaded(true);
  }, []);

  const refresh = useCallback(async (announce = false) => {
    const id = offerId;
    try {
      const state = await offerDocumentState(id);
      if (current.current !== id) return;
      apply(state);
      if (announce) notice.notify(state.approval?.blocksSending ? 'Oferta nadal czeka na akceptację.' : 'Stan oferty odświeżony.');
    } catch (cause) {
      if (current.current !== id) return;
      setLoaded(true);
      if (announce) notice.notify(cause instanceof Error ? cause.message : 'Nie udało się odświeżyć oferty.', true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [offerId, apply]);

  const generate = useCallback(async () => {
    const id = offerId;
    setGenerating(true);
    try {
      await generateOfferPdf(id);
      if (current.current === id) setPdfReady(true);
      onChanged?.();
    } catch (cause) {
      if (current.current === id) notice.notify(`PDF oferty ${number} się nie wygenerował: ${cause instanceof Error ? cause.message : 'spróbuj ponownie.'}`, true);
    } finally {
      if (current.current === id) setGenerating(false);
      void refresh();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [offerId, number, refresh, onChanged]);

  useEffect(() => {
    if (started.current === offerId) return;
    started.current = offerId;
    setLoaded(false);
    setPdfReady(false);
    setPdfExists(false);
    setApproval(null);
    setApprovalNote('');
    setSent(false);
    setEmail(null);
    setAiOpen(false);
    setAiResult(null);
    emailOpened.current = false;
    if (autoGenerate) void generate();
    else void refresh();
  }, [offerId, autoGenerate, generate, refresh]);

  const showPdf = async () => {
    const pdf = await notice.run('Otwieram PDF…', () => offerPdfLink(offerId));
    if (pdf) onShowPdf(pdf.url, number || pdf.name);
  };

  const openEmail = async () => {
    const value = await notice.run('Przygotowuję wiadomość…', () => offerEmailSetup(offerId));
    if (!value) return;
    if (!value.pdfReady) {
      setPdfReady(false);
      notice.notify('Wygeneruj aktualny PDF oferty przed wysyłką.', true);
      return;
    }
    setEmail(value);
    setForm({ to: value.to, subject: value.subject, text: value.text, accountId: value.accounts[0]?.id || '' });
    setAiOpen(false);
    setAiResult(null);
  };

  // „Wyślij ofertę” z karty eventu: okno wysyłki od razu po sprawdzeniu PDF (raz).
  useEffect(() => {
    if (!emailOnLoad || emailOpened.current || !loaded || generating || !pdfReady || approval?.blocksSending) return;
    emailOpened.current = true;
    void openEmail();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [emailOnLoad, loaded, generating, pdfReady, approval]);

  /** „Redaguj AI”: propozycja treści według polecenia — podmienia treść dopiero po „Użyj tej wersji”. */
  const redact = async () => {
    if (!form.text.trim() || !aiInstruction.trim()) {
      notice.notify('Wpisz wiadomość oraz polecenie dla AI.', true);
      return;
    }
    const result = await notice.run('AI redaguje wiadomość…', () => redactOfferEmail(offerId, form.subject, form.text, aiInstruction.trim()));
    if (result) setAiResult(result);
  };

  const list = recipients(form.to);
  const recipientsValid = list.length > 0 && list.every((item) => EMAIL.test(item));

  const send = async () => {
    if (!email) return;
    const reply = await notice.run('Wysyłam ofertę…', () => sendOfferEmail({ id: offerId, ...form, recipientName: email.recipientName }));
    if (!reply) return;
    setSent(true);
    setEmail(null);
    apply(reply.offer);
    onChanged?.();
    notice.notify(reply.warning || `Oferta ${number} wysłana do ${list.join(', ')}.`, Boolean(reply.warning));
  };

  const askApproval = async () => {
    const reply = await notice.run('Wysyłam do akceptacji…', () => requestOfferApproval(offerId, approvalNote.trim()));
    if (!reply) return;
    apply(reply);
    setApprovalNote('');
    notice.notify('Oferta wysłana do akceptacji — dostaniesz powiadomienie po decyzji.');
  };

  const reject = async () => {
    if (!approvalNote.trim()) {
      notice.notify('Podaj powód odrzucenia — sprzedawca zobaczy go przy ofercie.', true);
      return;
    }
    const reply = await notice.run('Zapisuję decyzję…', () => rejectOfferApproval(offerId, approvalNote.trim()));
    if (!reply) return;
    setApprovalNote('');
    await refresh();
    onChanged?.();
    notice.notify('Rabat odrzucony — sprzedawca dostanie powiadomienie z powodem.');
  };

  const approve = async () => {
    const reply = await notice.run('Zapisuję akceptację…', () => approveOffer(offerId, approvalNote.trim()));
    if (!reply) return;
    apply(reply);
    setApprovalNote('');
    onChanged?.();
    notice.notify('Zaakceptowano — ofertę można wysłać.');
  };

  const blocked = approval?.blocksSending === true;
  const approvalCard = approval && (approval.tone === 'pending' || approval.tone === 'warning') ? approval : null;
  const emailDisabled = !pdfReady || sent || blocked || generating || !canManage;

  return (
    <View style={styles.container}>
      {headline ? <View style={styles.card}>{headline}</View> : null}

      {approvalCard ? (
        <View style={[styles.card, styles.warnCard]}>
          <View style={styles.rowCenter}>
            <Feather name={approvalCard.tone === 'pending' ? 'clock' : 'alert-triangle'} size={18} color={tone('#fbbf24')} />
            <Text style={[styles.text, styles.flex]}>{approvalCard.title}</Text>
          </View>
          {approvalCard.reasons.map((reason) => <Text key={reason} style={styles.text}>• {reason}</Text>)}
          {approvalCard.meta ? <Text style={styles.muted}>{approvalCard.meta}</Text> : null}
          {approvalCard.hint ? <Text style={styles.muted}>{approvalCard.hint}</Text> : null}
          {approvalCard.canRequest || approvalCard.canApprove || approvalCard.canReject ? (
            <TextInput value={approvalNote} onChangeText={setApprovalNote} style={[kit.input, kit.multiline]} maxLength={2000} multiline
              placeholder={approvalCard.notePlaceholder} placeholderTextColor={colors.text.tertiary} textAlignVertical="top" />
          ) : null}
          <View style={styles.row}>
            {approvalCard.canRequest ? <SmallButton label="Wyślij do akceptacji" icon="send" primary onPress={() => void askApproval()} /> : null}
            {approvalCard.canApprove ? <SmallButton label={approvalCard.approveLabel} icon="check" primary={!approvalCard.canRequest} onPress={() => void approve()} /> : null}
            {approvalCard.canReject ? <SmallButton label="Odrzuć" icon="x-circle" danger onPress={() => void reject()} /> : null}
            <SmallButton label="Sprawdź decyzję" icon="refresh-cw" onPress={() => void refresh(true)} />
          </View>
        </View>
      ) : approval?.tone === 'success' ? (
        <View style={styles.rowCenter}>
          <Feather name="check-circle" size={16} color={colors.status.success} />
          <Text style={[styles.muted, styles.flex]}>{approval.title}</Text>
        </View>
      ) : null}

      {!loaded && !generating ? (
        <View style={[styles.card, styles.rowCenter]}>
          <ActivityIndicator color={colors.primary.gold} />
          <Text style={styles.text}>Sprawdzam PDF oferty…</Text>
        </View>
      ) : generating ? (
        <View style={[styles.card, styles.rowCenter]}>
          <ActivityIndicator color={colors.primary.gold} />
          <Text style={[styles.text, styles.flex]}>Generuję PDF oferty… (do kilku minut)</Text>
        </View>
      ) : pdfReady ? (
        <TouchableOpacity onPress={() => void showPdf()} style={styles.primary} accessibilityRole="button">
          <Feather name="file-text" size={18} color={colors.background.primary} />
          <Text style={styles.primaryText}>Pokaż PDF</Text>
        </TouchableOpacity>
      ) : (
        <View style={styles.gap}>
          {pdfExists ? <Text style={styles.muted}>PDF jest nieaktualny — oferta zmieniła się po jego wygenerowaniu.</Text> : null}
          <TouchableOpacity onPress={() => void generate()} disabled={!canManage} style={[styles.primary, !canManage && styles.disabled]} accessibilityRole="button">
            <Feather name="refresh-cw" size={18} color={colors.background.primary} />
            <Text style={styles.primaryText}>{pdfExists ? 'Wygeneruj aktualny PDF' : 'Wygeneruj PDF'}</Text>
          </TouchableOpacity>
          {pdfExists ? (
            <TouchableOpacity onPress={() => void showPdf()} style={styles.secondary} accessibilityRole="button">
              <Feather name="file" size={18} color={colors.primary.gold} />
              <Text style={styles.secondaryText}>Pokaż poprzedni PDF</Text>
            </TouchableOpacity>
          ) : null}
        </View>
      )}
      <TouchableOpacity onPress={() => void openEmail()} disabled={emailDisabled} style={[styles.secondary, emailDisabled && styles.disabled]} accessibilityRole="button">
        <Feather name="mail" size={18} color={colors.primary.gold} />
        <Text style={styles.secondaryText}>{sent ? 'Wysłano e-mailem' : 'Wyślij e-mailem'}</Text>
      </TouchableOpacity>
      {blocked && !approvalCard ? <Text style={styles.muted}>Wysyłka po akceptacji rabatu.</Text> : null}
      {actions}

      {email ? (
        <View style={styles.card}>
          <Text style={styles.heading}>Wyślij ofertę {email.number}</Text>
          {email.accounts.length ? (
            <>
              <Label>Z adresu</Label>
              <View style={kit.wrap}>
                {email.accounts.map((account) => (
                  <Chip key={account.id} label={account.label} active={form.accountId === account.id} onPress={() => setForm((value) => ({ ...value, accountId: account.id }))} />
                ))}
              </View>
              <Label>Do (kilka adresów oddziel przecinkiem)</Label>
              <TextInput value={form.to} onChangeText={(to) => setForm((value) => ({ ...value, to }))} style={kit.input} keyboardType="email-address"
                autoCapitalize="none" autoCorrect={false} placeholder="adres@klienta.pl" placeholderTextColor={colors.text.tertiary} />
              <Label>Temat</Label>
              <TextInput value={form.subject} onChangeText={(subject) => setForm((value) => ({ ...value, subject }))} style={kit.input}
                placeholder="Temat" placeholderTextColor={colors.text.tertiary} />
              <View style={styles.labelRow}>
                <Label>Treść</Label>
                <TouchableOpacity onPress={() => { setAiOpen((value) => !value); setAiResult(null); }} style={styles.aiToggle} accessibilityRole="button">
                  <Feather name="zap" size={14} color={colors.primary.gold} />
                  <Text style={styles.aiToggleText}>Redaguj AI</Text>
                </TouchableOpacity>
              </View>
              <TextInput value={form.text} onChangeText={(body) => setForm((value) => ({ ...value, text: body }))} style={[kit.input, kit.multiline]} multiline
                placeholder="Treść" placeholderTextColor={colors.text.tertiary} textAlignVertical="top" />
              {aiOpen ? (
                <View style={styles.aiBox}>
                  <Label>Polecenie dla AI</Label>
                  <TextInput value={aiInstruction} onChangeText={setAiInstruction} style={[kit.input, kit.multiline]} multiline maxLength={2000}
                    placeholder="Np. skróć, dodaj podziękowanie za spotkanie i zaproponuj rozmowę telefoniczną" placeholderTextColor={colors.text.tertiary}
                    textAlignVertical="top" />
                  <Text style={styles.muted}>AI zachowa fakty, ceny, daty i linki; niczego nie obieca w Twoim imieniu.</Text>
                  {aiResult ? (
                    <>
                      <Label>Propozycja AI</Label>
                      <Text style={styles.aiResult} selectable>{aiResult}</Text>
                      <View style={styles.row}>
                        <SmallButton label="Użyj tej wersji" icon="check" primary onPress={() => { setForm((value) => ({ ...value, text: aiResult })); setAiResult(null); setAiOpen(false); }} />
                        <SmallButton label="Odrzuć" icon="x" onPress={() => setAiResult(null)} />
                      </View>
                    </>
                  ) : (
                    <View style={styles.row}>
                      <SmallButton label="Zredaguj" icon="zap" primary disabled={!aiInstruction.trim() || !form.text.trim()} onPress={() => void redact()} />
                    </View>
                  )}
                </View>
              ) : null}
              <Text style={styles.muted}>Stopka skrzynki dołączy się jak w CRM. PDF oferty w załączniku.</Text>
              <View style={styles.row}>
                <SmallButton label="Anuluj" icon="x" onPress={() => setEmail(null)} />
                <SmallButton label="Wyślij" icon="send" primary
                  disabled={!form.accountId || !form.subject.trim() || !form.text.trim() || !recipientsValid} onPress={() => void send()} />
              </View>
            </>
          ) : <Text style={styles.muted}>Nie masz skrzynki do wysyłki. Dodaj ją w CRM (Wiadomości → Skrzynki) albo wyślij ofertę z CRM.</Text>}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { gap: 12 },
  gap: { gap: 8 },
  flex: { flex: 1 },
  card: { gap: 8, padding: 16, borderRadius: 14, backgroundColor: colors.background.tertiary, borderWidth: 1, borderColor: colors.border.default },
  warnCard: { backgroundColor: 'rgba(251,191,36,0.08)', borderColor: 'rgba(251,191,36,0.35)' },
  heading: { color: colors.text.primary, fontFamily: typography.fontFamilies.heading, textTransform: 'uppercase', fontSize: 16, fontWeight: '400' },
  text: { color: colors.text.primary, fontSize: 14 },
  muted: { color: colors.text.tertiary, fontSize: 13 },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  rowCenter: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  primary: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, minHeight: 50, borderRadius: 12, backgroundColor: colors.primary.gold,
  },
  primaryText: { color: colors.background.primary, fontSize: 15, fontWeight: '600' },
  secondary: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, minHeight: 50, borderRadius: 12,
    borderWidth: 1, borderColor: withAlpha(colors.primary.gold, 0.4), backgroundColor: glow(0.03),
  },
  secondaryText: { color: colors.primary.gold, fontSize: 15, fontWeight: '600' },
  disabled: { opacity: 0.4 },
  labelRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  aiToggle: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 36, paddingHorizontal: 12, borderRadius: 999, borderWidth: 1, borderColor: withAlpha(colors.primary.gold, 0.5) },
  aiToggleText: { color: colors.primary.gold, fontSize: 13, fontWeight: '600' },
  aiBox: { gap: 8, padding: 12, borderRadius: 12, backgroundColor: glow(0.04), borderWidth: 1, borderColor: withAlpha(colors.primary.gold, 0.25) },
  aiResult: { color: colors.text.primary, fontSize: 14, lineHeight: 20, padding: 10, borderRadius: 10, backgroundColor: glow(0.05) },
});
