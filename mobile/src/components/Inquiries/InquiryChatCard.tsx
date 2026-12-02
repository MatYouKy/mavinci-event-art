import React, { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { supabase } from '../../lib/supabase';
import { navigateToChat } from '../../navigation/navigationRef';
import {
  INQUIRY_STATUS_QUESTION,
  inquiryStatusForMe,
  inquiryStatusLabel,
  inquiryStatusWaiting,
  parseInquiryChat,
  type InquiryChatInfo,
} from '../../lib/inquiryChat';
import { Label, SelectField, Sheet, SheetActions, SmallButton, afterModal, kit } from './InquiryKit';
import { borderRadius, colors, glow, ink, spacing } from '../../theme';

/*
 * „Prowadzenie sprzedaży” → Czat zapytania (jak w CRM i na Macu, `docs/inquiry-chat.md`): rozmowa w Komunikatorze przypięta
 * do zapytania (opiekun, współpracownicy i osoby, które ją otworzyły). „Zapytaj o postęp…” — administrator, przełożony
 * i kierownik zespołu sprzedaży pytają opiekuna (albo współpracownika); pytanie trafia do czatu i czeka na odpowiedź.
 * Odpowiedź w czacie zamyka pytanie; „Zamknij pytanie” — pytający albo pytany.
 */

const missingMigration = (code?: string) => code === 'PGRST202' || code === '42883';
const timeLabel = (value: string | null) => {
  if (!value) return '';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : new Intl.DateTimeFormat('pl-PL', {
    timeZone: 'Europe/Warsaw', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit',
  }).format(date);
};

export default function InquiryChatCard({ inquiryId, title, notify, onChanged }: {
  inquiryId: string; title: string; notify: (text: string, error?: boolean) => void; onChanged?: () => void;
}) {
  const [info, setInfo] = useState<InquiryChatInfo | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  const [opening, setOpening] = useState(false);
  const [asking, setAsking] = useState(false);
  const [question, setQuestion] = useState(INQUIRY_STATUS_QUESTION);
  const [target, setTarget] = useState('');
  const [saving, setSaving] = useState(false);
  const [closing, setClosing] = useState<string | null>(null);

  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc('inquiry_chat', { p_inquiry_id: inquiryId, p_create: false });
    if (error) { if (missingMigration(error.code)) setUnavailable(true); return; }
    setInfo(parseInquiryChat(data));
  }, [inquiryId]);

  useEffect(() => {
    setInfo(null);
    setUnavailable(false);
    void load();
    // Odpowiedź przychodzi w czacie — co minutę świeże pytania i liczniki.
    const timer = setInterval(() => { void load(); }, 60_000);
    return () => clearInterval(timer);
  }, [load]);

  if (unavailable || !info) return null;

  const askable = info.targets.filter((person) => person.canAsk);
  const chosen = askable.find((person) => person.id === target) || askable.find((person) => person.owner) || askable[0];
  const messages = info.member ? info.messages : 0;
  const unread = info.member ? info.unread : 0;

  const open = async () => {
    setOpening(true);
    const { data, error } = await supabase.rpc('inquiry_chat', { p_inquiry_id: inquiryId, p_create: true });
    setOpening(false);
    if (error) { notify(error.message || 'Nie udało się otworzyć czatu zapytania.', true); return; }
    const next = parseInquiryChat(data);
    setInfo(next);
    if (next.conversationId) navigateToChat(next.conversationId);
  };

  const startAsking = () => {
    setQuestion(INQUIRY_STATUS_QUESTION);
    setTarget('');
    setAsking(true);
  };

  const ask = async () => {
    const text = question.trim();
    if (text.length < 3 || !chosen || saving) return;
    setSaving(true);
    const { data, error } = await supabase.rpc('ask_inquiry_status', { p_inquiry_id: inquiryId, p_question: text, p_to: chosen.id });
    setSaving(false);
    if (error) { notify(error.message || 'Nie udało się zadać pytania.', true); return; }
    setAsking(false);
    notify(`Pytanie wysłane: ${chosen.name} — odpowiedź przyjdzie w czacie zapytania.`);
    await load();
    onChanged?.();
    const conversationId = typeof data?.conversation_id === 'string' ? data.conversation_id : null;
    // Po zamknięciu okna pytania (iOS nie pokaże dwóch okien naraz).
    if (conversationId) afterModal(() => navigateToChat(conversationId));
  };

  const close = async (requestId: string) => {
    setClosing(requestId);
    const { error } = await supabase.rpc('close_inquiry_status_request', { p_request_id: requestId });
    setClosing(null);
    if (error) { notify(error.message || 'Nie udało się zamknąć pytania.', true); return; }
    notify('Pytanie o postęp zamknięte');
    await load();
    onChanged?.();
  };

  return (
    <View style={styles.box}>
      <View style={styles.head}>
        <Feather name="message-circle" size={16} color={colors.text.tertiary} />
        <Text style={[kit.muted, kit.flex]}>Czat zapytania</Text>
        <SmallButton label={unread > 0 ? `Otwórz czat (${unread > 99 ? '99+' : unread})` : 'Otwórz czat'} icon="message-circle"
          onPress={() => { void open(); }} disabled={opening} />
      </View>
      <Text style={kit.muted}>
        {messages > 0
          ? `${messages === 1 ? '1 wiadomość' : `${messages} wiadomości`}${unread > 0 ? ` · nowe: ${unread}` : ''}`
          : 'Rozmowa zespołu o tym zapytaniu — opiekun, współpracownicy i przełożeni.'}
      </Text>
      {info.requests.map((request) => {
        const forMe = inquiryStatusForMe(request, info.me);
        const canClose = request.askedBy === info.me || request.askedTo === info.me;
        return (
          <View key={request.id} style={[styles.request, forMe && styles.requestMine]}>
            <View style={styles.head}>
              <Feather name="help-circle" size={14} color={forMe ? '#fde68a' : colors.primary.gold} />
              <Text style={[styles.requestTitle, forMe && styles.requestTitleMine]}>
                {`${inquiryStatusLabel(request, info.me)} · ${inquiryStatusWaiting(request.createdAt)}`}
              </Text>
            </View>
            <Text style={kit.text} selectable>{request.question}</Text>
            <View style={kit.row}>
              {forMe ? <SmallButton label="Odpowiedz w czacie" icon="corner-down-right" onPress={() => { void open(); }} /> : null}
              {canClose ? (
                <SmallButton label={closing === request.id ? 'Zamykam…' : 'Zamknij pytanie'} icon="check" disabled={closing !== null}
                  onPress={() => { void close(request.id); }} />
              ) : null}
            </View>
          </View>
        );
      })}
      {info.answered.map((request) => (
        <Text key={request.id} style={kit.muted} selectable>
          {`${request.askedToName} odpowiedział(a)${request.answeredAt ? ` ${timeLabel(request.answeredAt)}` : ''}: ${request.answerPreview || '—'}`}
        </Text>
      ))}
      {info.canAsk ? <View style={kit.row}><SmallButton label="Zapytaj o postęp…" icon="help-circle" onPress={startAsking} /></View> : null}

      <Sheet visible={asking} title="Zapytaj o postęp" subtitle={title} onClose={() => setAsking(false)} width={540}
        footer={<SheetActions onCancel={() => setAsking(false)} label="Wyślij pytanie" saving={saving}
          disabled={question.trim().length < 3 || !chosen} onConfirm={() => { void ask(); }} />}>
        <Text style={kit.muted}>
          Pytanie trafi do czatu zapytania i poczeka na odpowiedź. Bez odpowiedzi przez 3 godziny (dni robocze 8–18) pytana osoba
          dostanie przypomnienie.
        </Text>
        {askable.length > 1 ? (
          <>
            <Label>Do</Label>
            <SelectField value={chosen?.id ?? ''} onChange={setTarget}
              options={askable.map((person) => ({ id: person.id, label: person.owner ? `${person.name} (opiekun)` : person.name }))} />
          </>
        ) : chosen ? <Text style={kit.text}>{`Do: ${chosen.name}${chosen.owner ? ' (opiekun)' : ''}`}</Text> : null}
        <Label>Pytanie</Label>
        <TextInput value={question} onChangeText={setQuestion} multiline maxLength={1000} style={[kit.input, kit.multiline]}
          placeholderTextColor={ink(0.35)} accessibilityLabel="Pytanie o postęp" />
      </Sheet>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { gap: spacing.xs, padding: spacing.sm, borderRadius: borderRadius.md, backgroundColor: glow(0.04) },
  head: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  request: { gap: spacing.xs, padding: spacing.sm, borderRadius: borderRadius.md, backgroundColor: glow(0.06) },
  requestMine: { backgroundColor: 'rgba(251,191,36,0.12)' },
  requestTitle: { flex: 1, color: colors.text.primary, fontSize: 13, fontWeight: '600' },
  requestTitleMine: { color: '#fde68a' },
});
