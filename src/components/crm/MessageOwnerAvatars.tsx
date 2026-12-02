'use client';

import { ExternalLink, MessageCircle } from 'lucide-react';
import Popover from '@/components/UI/Tooltip';
import { EmployeeAvatar } from '@/components/EmployeeAvatar';
import { hasMessageInquiry, messageInquiryOwners, type MessageSalesContext } from '@/lib/CRM/messages/salesContext';

interface Props {
  sales?: MessageSalesContext;
  /** Rozmiar awatara (lista — 18, podgląd wiadomości — 24). */
  size?: number;
  /** Zalogowany pracownik — przy sobie samym bez „Napisz wiadomość”. */
  currentEmployeeId?: string | null;
}

const stop = (event: React.SyntheticEvent) => event.stopPropagation();

/**
 * Opiekun zapytania z lejka przy nadawcy / adresacie wiadomości: mały awatar, po najechaniu — imię i nazwisko,
 * „Napisz wiadomość” (komunikator CRM, rozmowa z tą osobą) i „Profil” (karta pracownika w nowej karcie).
 * Zapytanie bez opiekuna — puste kółko. Kliknięcia w awatar i dymek nie zaznaczają wiadomości na liście.
 */
export default function MessageOwnerAvatars({ sales, size = 18, currentEmployeeId }: Props) {
  if (!sales || !hasMessageInquiry(sales)) return null;
  const owners = messageInquiryOwners(sales);

  if (!owners.length) {
    return (
      <span
        className="inline-block shrink-0 rounded-full border border-dashed border-[#d3bb73]/45"
        style={{ width: size, height: size }}
        title="Zapytanie bez opiekuna"
        aria-label="Zapytanie bez opiekuna"
      />
    );
  }

  return (
    <span className="inline-flex shrink-0 items-center" onClick={stop} onDoubleClick={stop} onKeyDown={stop}>
      {owners.map((owner, index) => (
        <span key={owner.id} style={{ marginLeft: index > 0 ? -6 : 0, zIndex: owners.length - index }} className="relative inline-flex">
          <Popover
            openOn="auto"
            placement="bottom"
            offset={6}
            ariaLabel={`Opiekun: ${owner.name}`}
            trigger={
              <span className="inline-flex cursor-pointer rounded-full ring-1 ring-[#0f1119]" aria-label={`Opiekun: ${owner.name}`}>
                <EmployeeAvatar
                  employeeId={owner.id}
                  avatarUrl={owner.avatarUrl}
                  avatarMetadata={owner.avatarMetadata}
                  employeeName={owner.name}
                  size={size}
                  showHoverEffect={false}
                  className="!border"
                />
              </span>
            }
          >
            <div className="w-60 p-3" onClick={stop} onDoubleClick={stop} onKeyDown={stop}>
              <div className="flex items-center gap-3">
                <EmployeeAvatar
                  employeeId={owner.id}
                  avatarUrl={owner.avatarUrl}
                  avatarMetadata={owner.avatarMetadata}
                  employeeName={owner.name}
                  size={44}
                  showActivityStatus
                  showHoverEffect={false}
                  className="!border-2"
                />
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-[#e5e4e2]">{owner.name}</p>
                  <p className="text-[11px] text-[#e5e4e2]/50">Opiekun zapytania</p>
                </div>
              </div>
              <div className="mt-3 flex gap-2">
                {owner.id !== currentEmployeeId && (
                  <button
                    type="button"
                    onClick={() => window.dispatchEvent(new CustomEvent('crm-chat-open-employee', { detail: { employeeId: owner.id } }))}
                    className="flex flex-1 items-center justify-center gap-1.5 rounded-md bg-[#d3bb73]/15 px-2 py-1.5 text-xs text-[#d3bb73] transition-colors hover:bg-[#d3bb73]/25"
                  >
                    <MessageCircle className="h-3.5 w-3.5" />
                    Napisz wiadomość
                  </button>
                )}
                <a
                  href={`/crm/employees/${owner.id}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex flex-1 items-center justify-center gap-1.5 rounded-md bg-white/5 px-2 py-1.5 text-xs text-[#e5e4e2]/80 transition-colors hover:bg-white/10"
                  title="Otwiera kartę pracownika w nowej karcie"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  Profil
                </a>
              </div>
            </div>
          </Popover>
        </span>
      ))}
    </span>
  );
}
