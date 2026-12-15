'use client';

import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase/browser';
import { LIGHT_LIVE_STALE_MS, LIGHT_LIVE_TOPIC, parseLiveLooks, type LiveLook } from '@/lib/CRM/visualizations/visualizationLive';

export type LightLiveState = 'off' | 'connecting' | 'waiting' | 'live' | 'stale' | 'error';

/**
 * Światła na żywo z Mavinci LIVE dla wizualizacji `id` (kanał `light-live:<id>`, `visualizationLive.ts`): ostatni wygląd
 * urządzeń i stan połączenia. Wyłączone — bez subskrypcji.
 */
export function useLightLive(id: string, enabled: boolean) {
  const [looks, setLooks] = useState<Record<string, LiveLook> | null>(null);
  const [state, setState] = useState<LightLiveState>('off');
  const [lastAt, setLastAt] = useState<number | null>(null);

  useEffect(() => {
    if (!enabled || !id) {
      setLooks(null);
      setState('off');
      setLastAt(null);
      return undefined;
    }
    setState('connecting');
    let last = 0;
    let lastBody = '';
    const channel = supabase
      .channel(LIGHT_LIVE_TOPIC(id), { config: { private: true, broadcast: { self: false } } })
      .on('broadcast', { event: 'look' }, ({ payload }) => {
        const parsed = parseLiveLooks(payload);
        if (!parsed) return;
        last = Date.now();
        // ten sam obraz co ostatnio (Mavinci LIVE przypomina go co sekundę) — bez przeliczania sceny 3D
        const body = JSON.stringify(parsed.items);
        if (body !== lastBody) {
          lastBody = body;
          setLooks(parsed.items);
        }
        setLastAt(last);
        setState('live');
      })
      .on('broadcast', { event: 'bye' }, () => setState('stale'))
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') setState((current) => (current === 'live' ? current : 'waiting'));
        else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') setState('error');
      });
    const timer = window.setInterval(() => {
      if (last && Date.now() - last > LIGHT_LIVE_STALE_MS) setState((current) => (current === 'live' ? 'stale' : current));
    }, 1000);
    return () => {
      window.clearInterval(timer);
      void supabase.removeChannel(channel);
    };
  }, [id, enabled]);

  return { looks, state, lastAt };
}
