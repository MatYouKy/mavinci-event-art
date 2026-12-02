'use client';

import { Loader2, ShieldOff } from 'lucide-react';
import { Modal } from '@/components/UI/Modal';
import { useSnackbar } from '@/contexts/SnackbarContext';
import { spamUnblockFeedback } from '@/lib/CRM/messages/messagesQueries';
import { useGetSpamSendersQuery, useRemoveSpamSenderMutation } from '@/store/api/messagesApi';
import { useState } from 'react';

/** Zablokowani nadawcy skrzynki: adresy i domeny, których wiadomości trafiają od razu do Spamu; „Odblokuj” przywraca ich wiadomości. */
export function SpamSendersModal({ accountId, accountName, onClose, onChanged }: {
  accountId: string | null;
  accountName?: string;
  onClose: () => void;
  onChanged?: () => void;
}) {
  const { showSnackbar } = useSnackbar();
  const { data: senders = [], isFetching, error } = useGetSpamSendersQuery(accountId || '', { skip: !accountId, refetchOnMountOrArgChange: true });
  const [removeSender] = useRemoveSpamSenderMutation();
  const [removingId, setRemovingId] = useState<string | null>(null);

  const unblock = async (id: string) => {
    setRemovingId(id);
    try {
      const result = await removeSender(id).unwrap();
      showSnackbar(spamUnblockFeedback(result), 'success', 6000);
      onChanged?.();
    } catch (failure) {
      showSnackbar((failure as { error?: string })?.error || 'Nie udało się odblokować nadawcy.', 'error');
    } finally {
      setRemovingId(null);
    }
  };

  return (
    <Modal open={Boolean(accountId)} onClose={onClose} title="Zablokowani nadawcy" scrollBody>
      <p className="mb-3 text-sm text-[#e5e4e2]/70">
        {accountName ? <><span className="text-white">{accountName}</span> — w</> : 'W'}iadomości od tych nadawców trafiają od razu do Spamu.
        Odblokowanie przywraca ich wiadomości do Odebranych.
      </p>
      {isFetching && !senders.length ? (
        <div className="flex justify-center py-8"><Loader2 className="h-6 w-6 animate-spin text-[#d3bb73]" /></div>
      ) : error ? (
        <p className="py-6 text-center text-sm text-red-300">Nie udało się odczytać listy zablokowanych nadawców.</p>
      ) : !senders.length ? (
        <p className="py-6 text-center text-sm text-[#e5e4e2]/60">
          Brak zablokowanych nadawców. Użyj „Oznacz jako spam” przy wiadomości, aby zablokować nadawcę.
        </p>
      ) : (
        <ul className="divide-y divide-white/5 rounded-lg border border-white/10">
          {senders.map((sender) => (
            <li key={sender.id} className="flex items-center gap-3 px-3 py-2.5">
              <span className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] ${sender.kind === 'domain' ? 'bg-red-500/20 text-red-200' : 'bg-white/10 text-[#e5e4e2]/80'}`}>
                {sender.kind === 'domain' ? 'Domena' : 'Adres'}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm text-white" title={sender.value}>{sender.value}</span>
                <span className="block text-[11px] text-[#e5e4e2]/45">
                  od {new Date(sender.created_at).toLocaleDateString('pl-PL', { timeZone: 'Europe/Warsaw' })}
                </span>
              </span>
              <button type="button" disabled={removingId !== null} onClick={() => { void unblock(sender.id); }}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-md bg-[#d3bb73]/15 px-2.5 py-1.5 text-xs text-[#d3bb73] hover:bg-[#d3bb73]/25 disabled:opacity-50">
                {removingId === sender.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ShieldOff className="h-3.5 w-3.5" />}
                Odblokuj
              </button>
            </li>
          ))}
        </ul>
      )}
    </Modal>
  );
}
