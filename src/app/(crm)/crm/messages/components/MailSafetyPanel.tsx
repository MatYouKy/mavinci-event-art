'use client';

import { useCallback } from 'react';
import { ChevronDown, ChevronUp, ShieldAlert, ShieldCheck, ShieldX } from 'lucide-react';
import { useDialog } from '@/contexts/DialogContext';
import type { MailSafetyReport } from '@/lib/CRM/messages/mailSafety';
import { spamPurgeDate } from '@/lib/CRM/messages/mailSafety';
import type { MessageSpamReason } from '@/store/api/messagesApi';

const TONE = {
  dangerous: { box: 'border-red-500/40 bg-red-500/10', title: 'text-red-200', text: 'text-red-100/85', Icon: ShieldX },
  suspicious: { box: 'border-amber-400/40 bg-amber-400/10', title: 'text-amber-200', text: 'text-amber-50/85', Icon: ShieldAlert },
  safe: { box: 'border-emerald-400/30 bg-emerald-400/10', title: 'text-emerald-200', text: 'text-emerald-50/80', Icon: ShieldCheck },
} as const;

/**
 * Ocena bezpieczeństwa odebranej wiadomości (`mailSafety.ts`): przy podejrzanej i niebezpiecznej zawsze widoczna, przy
 * bezpiecznej — po „Sprawdź wiadomość”. Szczegóły: wszystkie powody i prawdziwe adresy linków.
 */
export function MailSafetyPanel({ report, open, onToggle, onSpam }: {
  report: MailSafetyReport;
  open: boolean;
  onToggle: () => void;
  /** „Przenieś do Spamu” przy wiadomości podejrzanej (gdy pracownik może porządkować skrzynkę). */
  onSpam?: () => void;
}) {
  if (report.level === 'safe' && !open) return null;
  const tone = TONE[report.level];
  const Icon = tone.Icon;
  return (
    <div role={report.level === 'safe' ? 'status' : 'alert'} className={`rounded-lg border px-3 py-2.5 text-xs leading-relaxed ${tone.box}`}>
      <div className="flex flex-wrap items-start gap-2">
        <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${tone.title}`} />
        <div className="min-w-0 flex-1">
          <p className={`font-semibold ${tone.title}`}>{report.title}</p>
          <p className={tone.text}>{report.signals[0]?.text || report.advice}</p>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          {onSpam && report.level !== 'safe' && (
            <button type="button" onClick={onSpam}
              className="rounded-md bg-red-500/80 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-red-500">
              Przenieś do Spamu
            </button>
          )}
          <button type="button" onClick={onToggle} aria-expanded={open}
            className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] ${tone.title} hover:bg-white/10`}>
            {open ? 'Zwiń' : 'Szczegóły'}
            {open ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
          </button>
        </div>
      </div>
      {open && (
        <div className={`mt-2 space-y-2 border-t border-white/10 pt-2 ${tone.text}`}>
          <p>{report.advice}</p>
          {report.signals.length > 0 && (
            <ul className="list-disc space-y-0.5 pl-4">
              {report.signals.map((signal) => <li key={signal.code}>{signal.text}</li>)}
            </ul>
          )}
          {report.senderAddress && (
            <p><span className="opacity-60">Faktyczny adres nadawcy: </span><span className="font-mono">{report.senderAddress}</span></p>
          )}
          {report.links.length > 0 ? (
            <div>
              <p className="mb-1 opacity-60">Dokąd naprawdę prowadzą linki ({report.links.length}):</p>
              <ul className="space-y-1">
                {report.links.map((link, index) => (
                  <li key={`${link.url}-${index}`} className={`rounded-md px-2 py-1 ${link.risky ? 'bg-red-500/15' : 'bg-white/5'}`}>
                    <span className={`font-semibold ${link.risky ? 'text-red-200' : ''}`}>{link.domain}</span>
                    {link.shownDomain && <span className="opacity-70"> — tekst linku udaje {link.shownDomain}</span>}
                    {link.text && !link.shownDomain && <span className="opacity-60"> — „{link.text.slice(0, 60)}”</span>}
                    <span className="block truncate font-mono text-[10px] opacity-55" title={link.url}>{link.url}</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : !report.partial && <p className="opacity-60">Wiadomość nie zawiera linków.</p>}
        </div>
      )}
    </div>
  );
}

const SPAM_REASON: Record<MessageSpamReason, string> = {
  manual: 'oznaczona jako spam',
  sender: 'nadawca jest zablokowany',
  domain: 'domena nadawcy jest zablokowana',
};

/** Pasek wiadomości w Spamie: powód, dzień automatycznego usunięcia i „To nie spam”. */
export function SpamNotice({ spamAt, reason, onNotSpam, busy }: {
  spamAt: string;
  reason?: MessageSpamReason | null;
  onNotSpam?: () => void;
  busy?: boolean;
}) {
  const purge = spamPurgeDate(spamAt);
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-lg border border-red-500/25 bg-red-500/10 px-3 py-2 text-xs text-red-100/90">
      <ShieldAlert className="h-4 w-4 shrink-0 text-red-300" />
      <span className="min-w-0 flex-1">
        Wiadomość w Spamie{reason ? ` — ${SPAM_REASON[reason]}` : ''}.
        {purge && ` Zostanie usunięta automatycznie ${purge.toLocaleDateString('pl-PL', { timeZone: 'Europe/Warsaw' })}.`}
      </span>
      {onNotSpam && (
        <button type="button" disabled={busy} onClick={onNotSpam}
          className="rounded-md bg-white/10 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-white/20 disabled:cursor-wait disabled:opacity-60">
          {busy ? 'Przywracanie…' : 'To nie spam'}
        </button>
      )}
    </div>
  );
}

/** Potwierdzenie przed otwarciem linku z wiadomości podejrzanej lub ze Spamu — z prawdziwym adresem docelowym. */
export function useLinkConfirm() {
  const { showConfirm } = useDialog();
  return useCallback(async (url: string) => {
    let host = url;
    try { host = new URL(url).hostname; } catch { /* adres bez poprawnej domeny — pokazujemy cały */ }
    return Boolean(await showConfirm({
      title: 'Otworzyć link z podejrzanej wiadomości?',
      message: (
        <span className="block space-y-2">
          <span className="block">Link prowadzi do <strong>{host}</strong>.</span>
          <span className="block break-all font-mono text-xs opacity-70">{url.slice(0, 300)}</span>
          <span className="block">Otwórz go tylko, jeśli znasz nadawcę i ufasz tej stronie. Nie podawaj na niej haseł, danych karty ani kodów BLIK.</span>
        </span>
      ),
      confirmText: 'Otwórz mimo to',
      cancelText: 'Anuluj',
    }));
  }, [showConfirm]);
}
