'use client';
import MessageOwnerAvatars from '@/components/crm/MessageOwnerAvatars';
import { hasMessageInquiry, salesAiLabel, salesStageLabel, type MessageSalesContext } from '@/lib/CRM/messages/salesContext';

interface Props {
  sales?: MessageSalesContext;
  onOpen?: (id: string) => void;
  /** Lista wiadomości: plakietki w rozmiarze „Wysłane / Odebrane”, bez opiekuna (awatar stoi przy nadawcy / adresacie). */
  compact?: boolean;
  currentEmployeeId?: string | null;
}

/**
 * „W lejku · etap” (kliknięcie otwiera zapytanie) i stan analizy AI. Opiekun nie jest w plakietce: na liście jego awatar
 * stoi przy nadawcy / adresacie (`MessageOwnerAvatars`), w podglądzie wiadomości — obok plakietek.
 */
export default function MessageSalesBadge({ sales, onOpen, compact = false, currentEmployeeId }: Props) {
  if (!sales || !hasMessageInquiry(sales)) return null;
  const chip = compact
    ? 'shrink-0 whitespace-nowrap rounded px-1.5 py-0.5 text-[9px] leading-3'
    : 'shrink-0 whitespace-nowrap rounded px-2 py-1 text-xs';
  const ai = salesAiLabel(sales.aiStatus);
  return (
    <span className={`inline-flex min-w-0 items-center ${compact ? 'gap-1' : 'flex-wrap gap-1.5'}`}>
      {sales.inquiries.map((inquiry) => {
        const label = `W lejku · ${salesStageLabel(inquiry)}`;
        return onOpen ? (
          <button
            key={inquiry.id}
            type="button"
            title="Otwórz zapytanie"
            onClick={(event) => {
              event.stopPropagation();
              onOpen(inquiry.id);
            }}
            onDoubleClick={(event) => event.stopPropagation()}
            className={`${chip} bg-[#d3bb73]/15 text-[#d3bb73] transition-colors hover:bg-[#d3bb73]/25`}
          >
            {label}
          </button>
        ) : (
          <span key={inquiry.id} className={`${chip} bg-[#d3bb73]/15 text-[#d3bb73]`}>{label}</span>
        );
      })}
      {ai && (
        <span
          title={ai}
          className={`${compact ? 'min-w-0 truncate rounded px-1.5 py-0.5 text-[9px] leading-3' : chip} ${sales.aiStatus === 'failed' || sales.aiStatus === 'manual_review' ? 'bg-amber-500/10 text-amber-200' : 'bg-white/5 text-white/55'}`}
        >
          {ai}
        </span>
      )}
      {!compact && <MessageOwnerAvatars sales={sales} size={24} currentEmployeeId={currentEmployeeId} />}
    </span>
  );
}
