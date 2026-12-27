'use client';

import { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { supabase } from '@/lib/supabase/browser';
import { WhiteboardEditor } from './WhiteboardEditor';

/**
 * Tablica w aplikacji (u562): aplikacja (tablet — WebView, Mac — WKWebView) otwiera `/tablica/<id>?client=…#s=<sesja>`,
 * gdzie `s` to osobna sesja tego samego konta (`op=session` API tablic — tokeny aplikacji zostają nietknięte). Sesja trafia do
 * przeglądarki WebView, a część `#` adresu jest od razu usuwana. Bez sesji w adresie — sesja już zapisana w WebView albo CRM.
 */
function sessionFromHash(): { access_token: string; refresh_token: string } | null {
  if (typeof window === 'undefined') return null;
  const match = /(?:^|[#&])s=([^&]+)/.exec(window.location.hash);
  if (!match) return null;
  try {
    const base64 = decodeURIComponent(match[1]).replace(/-/g, '+').replace(/_/g, '/');
    const json = JSON.parse(decodeURIComponent(escape(window.atob(base64))));
    return json?.access_token && json?.refresh_token ? { access_token: json.access_token, refresh_token: json.refresh_token } : null;
  } catch {
    return null;
  }
}

export default function WhiteboardEmbed({ boardId, client }: { boardId: string; client: 'web' | 'tablet' | 'mac' }) {
  const [ready, setReady] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const session = sessionFromHash();
    if (session) window.history.replaceState(null, '', window.location.pathname + window.location.search);
    (async () => {
      if (session) {
        const { error: sessionError } = await supabase.auth.setSession(session);
        if (sessionError) { setError('Nie udało się zalogować tablicy. Zamknij ją i otwórz ponownie.'); return; }
      }
      const { data } = await supabase.auth.getSession();
      if (!data.session) { setError('Sesja wygasła. Zamknij tablicę i otwórz ją ponownie z aplikacji.'); return; }
      setReady(true);
    })();
  }, []);

  if (error) return <div className="flex h-full items-center justify-center p-6 text-center text-sm text-[#e5e4e2]/80">{error}</div>;
  if (!ready) return <div className="flex h-full items-center justify-center text-sm text-[#e5e4e2]/60"><Loader2 className="mr-2 h-4 w-4 animate-spin" />Łączenie z tablicą…</div>;
  return <WhiteboardEditor boardId={boardId} embedded client={client} />;
}
