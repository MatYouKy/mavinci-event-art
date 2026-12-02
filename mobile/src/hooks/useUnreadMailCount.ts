import { useState } from 'react';
import { supabase } from '../lib/supabase';
import { loadMailUnread } from '../lib/mailApi';
import { createRefreshQueue } from '../lib/refreshQueue';
import { useForegroundEffect } from './useForegroundEffect';

/*
 * Liczba nieprzeczytanych wiadomości poczty (bez skrzynek wyciszonych, z nowymi formularzami — jak licznik Wiadomości w CRM)
 * dla zakładki „Wiadomości” na dolnym pasku i w menu. Odświeżana przy nowej poczcie (Realtime: odebrane, formularze)
 * i po powrocie aplikacji z tła.
 */
export function useUnreadMailCount(employeeId: string | undefined, enabled: boolean): number {
  const [count, setCount] = useState(0);

  useForegroundEffect((signal) => {
    if (!employeeId || !enabled) {
      setCount(0);
      return;
    }
    const queue = createRefreshQueue(signal, async (requestSignal) => {
      const unread = await loadMailUnread();
      if (signal.aborted || requestSignal.aborted) return;
      setCount(Math.max(0, Number(unread?.total) || 0));
    });
    void queue.refresh();
    const channel = supabase.channel(`mobile-mail-unread-${employeeId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'received_emails' }, queue.schedule)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'contact_messages' }, queue.schedule)
      .subscribe();
    return () => supabase.removeChannel(channel);
  }, [employeeId, enabled]);

  return count;
}
