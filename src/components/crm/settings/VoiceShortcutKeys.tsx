'use client';

import { useCallback, useEffect, useState } from 'react';
import { ChevronDown, Copy, KeyRound, Loader2, Plus, Watch } from 'lucide-react';
import { supabase } from '@/lib/supabase/browser';
import { useSnackbar } from '@/contexts/SnackbarContext';
import { useDialog } from '@/contexts/DialogContext';

/*
 * Ustawienia → Ogólne → „Siri i Apple Watch” (u354, `docs/voice-capture.md`): osobisty klucz do skrótu „Zapisz w Mavinci” —
 * szybki wpis głosem (spotkanie, zadanie, zapytanie) przyciskiem czynności na zegarku albo frazą „Cześć Mavinci” na iPhonie. Klucz widać tylko
 * raz, przy tworzeniu (w bazie jest jego skrót). To samo API co Mac i telefon (`/bridge/native/v1/voice`, token sesji).
 */

type ShortcutKey = { id: string; label: string; hint: string; createdAt: string; lastUsedAt: string | null };
type Setup = { url: string; steps: string[]; examples: string[] };

const ENDPOINT = '/bridge/native/v1/voice';

async function authHeaders() {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error('Sesja wygasła. Zaloguj się ponownie.');
  return { Authorization: `Bearer ${token}`, 'x-mavinci-client': 'web' };
}

async function call<T>(method: 'GET' | 'POST', body?: Record<string, unknown>): Promise<T> {
  const response = await fetch(method === 'GET' ? `${ENDPOINT}?op=keys` : ENDPOINT, {
    method,
    headers: { ...(await authHeaders()), ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    cache: 'no-store',
  });
  const reply = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(reply?.error || 'Operacja nie powiodła się.');
  return reply as T;
}

const when = (value: string | null) => (value
  ? new Intl.DateTimeFormat('pl-PL', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/Warsaw' }).format(new Date(value))
  : '');

export default function VoiceShortcutKeys() {
  const { showSnackbar } = useSnackbar();
  const { showConfirm } = useDialog();
  const [keys, setKeys] = useState<ShortcutKey[] | null>(null);
  const [setup, setSetup] = useState<Setup | null>(null);
  const [newKey, setNewKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [steps, setSteps] = useState(false);

  const load = useCallback(async () => {
    try {
      const reply = await call<{ keys: ShortcutKey[]; setup: Setup }>('GET');
      setKeys(reply.keys);
      setSetup(reply.setup);
      setError('');
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Nie udało się wczytać kluczy.');
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const copy = async (value: string, message: string) => {
    try {
      await navigator.clipboard.writeText(value);
      showSnackbar(message, 'success');
    } catch {
      showSnackbar('Nie udało się skopiować — zaznacz tekst i skopiuj ręcznie.', 'error');
    }
  };

  const create = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const reply = await call<{ key: string; keys: ShortcutKey[]; setup: Setup }>('POST', { op: 'keyCreate', label: 'iPhone i Apple Watch' });
      setKeys(reply.keys);
      setSetup(reply.setup);
      setNewKey(reply.key);
      setSteps(true);
      showSnackbar('Klucz utworzony — skopiuj go do skrótu.', 'success');
    } catch (failure) {
      showSnackbar(failure instanceof Error ? failure.message : 'Nie udało się utworzyć klucza.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const revoke = async (key: ShortcutKey) => {
    const confirmed = await showConfirm({
      title: 'Wyłączyć klucz?', message: `Skrót z kluczem …${key.hint} przestanie działać.`, confirmText: 'Wyłącz', cancelText: 'Anuluj',
    });
    if (!confirmed) return;
    setBusy(true);
    try {
      const reply = await call<{ keys: ShortcutKey[] }>('POST', { op: 'keyRevoke', id: key.id });
      setKeys(reply.keys);
      showSnackbar('Klucz wyłączony.', 'success');
    } catch (failure) {
      showSnackbar(failure instanceof Error ? failure.message : 'Nie udało się wyłączyć klucza.', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rounded-xl border border-[#d3bb73]/10 bg-[#1c1f33] p-6">
      <h3 className="mb-2 flex items-center gap-2 text-lg font-light text-[#e5e4e2]"><Watch className="h-5 w-5 text-[#d3bb73]" />Siri i Apple Watch</h3>
      <p className="mb-5 text-sm text-[#e5e4e2]/60">
        Skrót „Zapisz w Mavinci”: naciskasz przycisk czynności na zegarku albo mówisz na iPhonie „Cześć Mavinci”, dyktujesz
        spotkanie, zadanie albo zapytanie — CRM zapisze je i odczyta potwierdzenie.
      </p>
      {error && <p role="alert" className="mb-3 text-sm text-red-300">{error}</p>}
      {!keys && !error && <Loader2 className="h-5 w-5 animate-spin text-[#d3bb73]" />}
      {keys && (
        <div className="space-y-2">
          {keys.map((key) => (
            <div key={key.id} className="flex items-center gap-3 rounded-lg border border-[#d3bb73]/10 bg-[#0f1119] p-3">
              <KeyRound className="h-4 w-4 shrink-0 text-[#d3bb73]" />
              <div className="min-w-0 flex-1">
                <p className="text-sm text-[#e5e4e2]">{key.label} · …{key.hint}</p>
                <p className="text-xs text-[#e5e4e2]/45">{key.lastUsedAt ? `Ostatnio użyty: ${when(key.lastUsedAt)}` : `Utworzony: ${when(key.createdAt)} · jeszcze nieużyty`}</p>
              </div>
              <button type="button" disabled={busy} onClick={() => void revoke(key)} className="text-sm text-red-300 hover:underline disabled:opacity-50">Wyłącz</button>
            </div>
          ))}
          {!keys.length && <p className="text-sm text-[#e5e4e2]/45">Nie masz jeszcze klucza.</p>}
        </div>
      )}
      {newKey ? (
        <div className="mt-4 space-y-2 rounded-lg border border-[#d3bb73]/25 bg-[#0f1119] p-4">
          <p className="text-xs text-[#e5e4e2]/55">Twój klucz — widoczny tylko teraz. Wklej go w skrócie po słowie „Bearer ” (ze spacją).</p>
          <p className="break-all font-mono text-sm text-[#d3bb73]">{newKey}</p>
          <button type="button" onClick={() => void copy(newKey, 'Klucz skopiowany.')} className="inline-flex items-center gap-2 rounded-lg bg-[#d3bb73] px-3 py-2 text-sm font-medium text-[#1c1f33]"><Copy className="h-4 w-4" />Kopiuj klucz</button>
        </div>
      ) : (
        <button type="button" disabled={busy || !keys} onClick={() => void create()} className="mt-4 inline-flex items-center gap-2 rounded-lg border border-[#d3bb73]/30 px-3 py-2 text-sm text-[#d3bb73] hover:bg-[#d3bb73]/10 disabled:opacity-50">
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}Utwórz klucz do skrótu
        </button>
      )}
      {setup && (
        <div className="mt-5">
          <button type="button" onClick={() => setSteps((value) => !value)} className="inline-flex items-center gap-1 text-sm text-[#d3bb73]">
            Jak ustawić skrót <ChevronDown className={`h-4 w-4 transition-transform ${steps ? 'rotate-180' : ''}`} />
          </button>
          {steps && (
            <div className="mt-3 space-y-2 text-xs leading-5 text-[#e5e4e2]/65">
              <ol className="list-decimal space-y-1 pl-5">{setup.steps.map((step) => <li key={step}>{step}</li>)}</ol>
              <button type="button" onClick={() => void copy(setup.url, 'Adres skopiowany.')} className="text-[#d3bb73] hover:underline">Kopiuj adres: {setup.url}</button>
              <p className="text-[#e5e4e2]/45">Przykłady: {setup.examples.map((example) => `„${example}”`).join(' · ')}</p>
              <p className="text-[#e5e4e2]/45">„Z ostatnim numerem” łączy wpis z ostatnią rozmową wykonaną z aplikacji Mavinci na telefonie (przycisk „Zadzwoń”). iPhone nie udostępnia listy połączeń aplikacjom ani skrótom.</p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
