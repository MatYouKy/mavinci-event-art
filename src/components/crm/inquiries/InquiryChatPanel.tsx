'use client';

import { useCallback, useEffect, useState } from 'react';
import { CircleHelp, Loader2, MessageCircle, Send, X } from 'lucide-react';
import { supabase } from '@/lib/supabase/browser';
import { useSnackbar } from '@/contexts/SnackbarContext';
import {
  INQUIRY_STATUS_QUESTION,
  inquiryStatusForMe,
  inquiryStatusLabel,
  inquiryStatusWaiting,
  parseInquiryChat,
  type InquiryChatInfo,
} from '@/lib/CRM/inquiries/inquiryChat';

/*
 * „Prowadzenie sprzedaży” → Czat zapytania (`docs/inquiry-chat.md`): rozmowa w Komunikatorze przypięta do zapytania (opiekun,
 * współpracownicy i osoby, które ją otworzyły). „Zapytaj o postęp…” — administrator, przełożony i kierownik zespołu sprzedaży
 * pytają opiekuna (albo współpracownika); pytanie trafia do czatu i czeka na odpowiedź („Czeka na Twoją odpowiedź”,
 * „Czekasz na odpowiedź: …”). Odpowiedź w czacie zamyka pytanie; „Zamknij pytanie” — pytający albo pytany. Jak na Macu
 * i w telefonie. Czat otwiera się w panelu Komunikatora (`crm-chat-open-conversation`).
 */

const timeFormatter = new Intl.DateTimeFormat('pl-PL', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Warsaw' });
const openConversation = (conversationId: string) =>
  window.dispatchEvent(new CustomEvent('crm-chat-open-conversation', { detail: { conversationId } }));
const missingMigration = (code?: string) => code === 'PGRST202' || code === '42883';

export default function InquiryChatPanel({ inquiryId, onChanged }: { inquiryId: string; onChanged?: () => void }) {
  const { showSnackbar } = useSnackbar();
  const [info, setInfo] = useState<InquiryChatInfo | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  const [opening, setOpening] = useState(false);
  const [asking, setAsking] = useState(false);
  const [question, setQuestion] = useState(INQUIRY_STATUS_QUESTION);
  const [target, setTarget] = useState('');
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc('inquiry_chat', { p_inquiry_id: inquiryId, p_create: false });
    if (error) { if (missingMigration(error.code)) setUnavailable(true); return; }
    setInfo(parseInquiryChat(data));
  }, [inquiryId]);

  useEffect(() => {
    setInfo(null);
    setAsking(false);
    void load();
  }, [load]);

  // Odpowiedź przychodzi w czacie — po powrocie do karty i co minutę świeże pytania i liczniki.
  useEffect(() => {
    const refresh = () => { if (document.visibilityState === 'visible') void load(); };
    const timer = window.setInterval(refresh, 60_000);
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [load]);

  if (unavailable || !info) return null;

  const askable = info.targets.filter((person) => person.canAsk);
  const chosen = askable.find((person) => person.id === target) || askable.find((person) => person.owner) || askable[0];

  const open = async () => {
    setOpening(true);
    const { data, error } = await supabase.rpc('inquiry_chat', { p_inquiry_id: inquiryId, p_create: true });
    setOpening(false);
    if (error) { showSnackbar(error.message || 'Nie udało się otworzyć czatu zapytania', 'error'); return; }
    const next = parseInquiryChat(data);
    setInfo(next);
    if (next.conversationId) openConversation(next.conversationId);
  };

  const ask = async () => {
    const text = question.trim();
    if (text.length < 3) { showSnackbar('Napisz pytanie (co najmniej 3 znaki).', 'error'); return; }
    if (!chosen) return;
    setBusy('ask');
    const { data, error } = await supabase.rpc('ask_inquiry_status', { p_inquiry_id: inquiryId, p_question: text, p_to: chosen.id });
    setBusy(null);
    if (error) { showSnackbar(error.message || 'Nie udało się zadać pytania', 'error'); return; }
    setAsking(false);
    setQuestion(INQUIRY_STATUS_QUESTION);
    showSnackbar(`Pytanie wysłane: ${chosen.name} — odpowiedź przyjdzie w czacie zapytania.`, 'success');
    const conversationId = typeof data?.conversation_id === 'string' ? data.conversation_id : null;
    await load();
    onChanged?.();
    if (conversationId) openConversation(conversationId);
  };

  const close = async (requestId: string) => {
    setBusy(requestId);
    const { error } = await supabase.rpc('close_inquiry_status_request', { p_request_id: requestId });
    setBusy(null);
    if (error) { showSnackbar(error.message || 'Nie udało się zamknąć pytania', 'error'); return; }
    showSnackbar('Pytanie o postęp zamknięte', 'success');
    await load();
    onChanged?.();
  };

  const messages = info.member ? info.messages : 0;
  const unread = info.member ? info.unread : 0;

  return (
    <div className="rounded-lg bg-white/5 p-3">
      <div className="flex items-center justify-between gap-2">
        <p className="flex items-center gap-2 text-sm text-white/60"><MessageCircle className="h-4 w-4" />Czat zapytania</p>
        <button type="button" onClick={() => void open()} disabled={opening}
          className="relative inline-flex items-center gap-1.5 rounded-lg bg-[#d3bb73]/15 px-3 py-1.5 text-xs font-medium text-[#d3bb73] hover:bg-[#d3bb73]/25 disabled:opacity-50">
          {opening ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <MessageCircle className="h-3.5 w-3.5" />}
          Otwórz czat
          {unread > 0 && (
            <span className="ml-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-red-500 px-1 text-[10px] font-bold text-white">
              {unread > 99 ? '99+' : unread}
            </span>
          )}
        </button>
      </div>
      <p className="mt-1 text-xs text-white/45">
        {messages > 0
          ? `${messages === 1 ? '1 wiadomość' : `${messages} wiadomości`}${unread > 0 ? ` · nowe: ${unread}` : ''}`
          : 'Rozmowa zespołu o tym zapytaniu — opiekun, współpracownicy i przełożeni.'}
      </p>

      {info.requests.map((request) => {
        const forMe = inquiryStatusForMe(request, info.me);
        const canClose = request.askedBy === info.me || request.askedTo === info.me;
        return (
          <div key={request.id} className={`mt-2 rounded-lg border p-2.5 text-xs ${forMe ? 'border-amber-400/40 bg-amber-400/10' : 'border-[#d3bb73]/15 bg-black/20'}`}>
            <p className="flex items-center gap-1.5 font-medium text-[#e5e4e2]">
              <CircleHelp className={`h-3.5 w-3.5 shrink-0 ${forMe ? 'text-amber-300' : 'text-[#d3bb73]'}`} />
              {inquiryStatusLabel(request, info.me)}
              <span className="font-normal text-white/45">· {inquiryStatusWaiting(request.createdAt)}</span>
            </p>
            <p className="mt-1 whitespace-pre-wrap text-white/70">{request.question}</p>
            <div className="mt-2 flex flex-wrap gap-3">
              {forMe && <button type="button" onClick={() => void open()} className="text-[#d3bb73] hover:underline">Odpowiedz w czacie</button>}
              {canClose && (
                <button type="button" disabled={busy === request.id} onClick={() => void close(request.id)} className="text-white/55 hover:text-[#d3bb73] disabled:opacity-50"
                  title="Np. odpowiedź padła telefonicznie">
                  {busy === request.id ? 'Zamykam…' : 'Zamknij pytanie'}
                </button>
              )}
            </div>
          </div>
        );
      })}

      {info.answered.length > 0 && (
        <ul className="mt-2 space-y-1.5">
          {info.answered.map((request) => (
            <li key={request.id} className="text-xs text-white/55">
              <span className="text-white/75">{request.askedToName}</span> odpowiedział(a){request.answeredAt ? ` ${timeFormatter.format(new Date(request.answeredAt))}` : ''}: {request.answerPreview || '—'}
            </li>
          ))}
        </ul>
      )}

      {info.canAsk && !asking && (
        <button type="button" onClick={() => setAsking(true)} className="mt-2 inline-flex items-center gap-1 text-sm text-[#d3bb73] hover:underline">
          <CircleHelp className="h-4 w-4" />Zapytaj o postęp…
        </button>
      )}
      {asking && chosen && (
        <div className="mt-2 space-y-2 rounded-lg border border-[#d3bb73]/20 bg-black/20 p-2.5">
          {askable.length > 1 ? (
            <label className="block text-xs text-white/55">
              Do
              <select value={chosen.id} onChange={(event) => setTarget(event.target.value)}
                className="mt-1 w-full rounded-md border border-[#d3bb73]/20 bg-[#0f1119] px-2 py-1.5 text-sm text-[#e5e4e2]">
                {askable.map((person) => <option key={person.id} value={person.id}>{person.name}{person.owner ? ' (opiekun)' : ''}</option>)}
              </select>
            </label>
          ) : (
            <p className="text-xs text-white/55">Do: <span className="text-[#e5e4e2]">{chosen.name}</span>{chosen.owner ? ' (opiekun)' : ''}</p>
          )}
          <textarea value={question} onChange={(event) => setQuestion(event.target.value)} rows={3} maxLength={1000}
            className="w-full rounded-md border border-[#d3bb73]/20 bg-[#0f1119] px-2 py-1.5 text-sm text-[#e5e4e2]" aria-label="Pytanie o postęp" />
          <p className="text-[11px] text-white/40">Pytanie trafi do czatu zapytania. Bez odpowiedzi przez 3 godziny (dni robocze 8–18) pytany dostanie przypomnienie.</p>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setAsking(false)} disabled={busy === 'ask'} className="inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs text-white/60 hover:text-white disabled:opacity-50">
              <X className="h-3.5 w-3.5" />Anuluj
            </button>
            <button type="button" onClick={() => void ask()} disabled={busy === 'ask'} className="inline-flex items-center gap-1.5 rounded-lg bg-[#d3bb73] px-3 py-1.5 text-xs font-medium text-[#0f1119] hover:bg-[#d3bb73]/90 disabled:opacity-50">
              {busy === 'ask' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}Wyślij pytanie
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
