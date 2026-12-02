'use client';

import { useEffect, useRef, useState } from 'react';
import { supabase } from '@/lib/supabase/client';
import {
  EMPTY_SCHEDULE_CONTEXT,
  parseScheduleContext,
  type ScheduleContext,
} from '@/lib/CRM/events/scheduleContext';

/**
 * Kontekst dnia harmonogramu (RPC `get_event_schedule_context`): odczyt przy wejściu, po zmianie harmonogramu tego eventu
 * (`refreshKey` — fazy, obsada, auta) i po powrocie do karty przeglądarki. Bez funkcji w bazie albo bez dostępu — pusty
 * kontekst (harmonogram działa jak dotąd).
 */
export function useScheduleContext(eventId: string, refreshKey: string, enabled: boolean): ScheduleContext {
  const [context, setContext] = useState<ScheduleContext>(EMPTY_SCHEDULE_CONTEXT);
  const version = useRef(0);

  useEffect(() => {
    if (!eventId || !enabled) return;
    let disposed = false;
    const load = async () => {
      const current = ++version.current;
      const { data, error } = await supabase.rpc('get_event_schedule_context', { p_event_id: eventId });
      if (disposed || current !== version.current) return;
      setContext(error ? EMPTY_SCHEDULE_CONTEXT : parseScheduleContext(data));
    };
    const timer = setTimeout(() => void load(), 400);
    const onVisible = () => {
      if (document.visibilityState === 'visible') void load();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      disposed = true;
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [eventId, refreshKey, enabled]);

  useEffect(() => {
    setContext(EMPTY_SCHEDULE_CONTEXT);
  }, [eventId]);

  return enabled ? context : EMPTY_SCHEDULE_CONTEXT;
}
