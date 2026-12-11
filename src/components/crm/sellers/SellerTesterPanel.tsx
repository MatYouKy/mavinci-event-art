'use client';

import { useCallback, useEffect, useState } from 'react';
import { FlaskConical, Loader2, LogIn, RefreshCw } from 'lucide-react';
import { Modal } from '@/components/UI/Modal';
import { supabase } from '@/lib/supabase/browser';
import { useSnackbar } from '@/contexts/SnackbarContext';
import { useGlobalLoader } from '@/contexts/GlobalLoaderContext';
import { useDialog } from '@/contexts/DialogContext';
import { setTestModeNavigation } from '@/lib/testMode/shared';

/*
 * Sprzedawcy → „Tryb testera” (`docs/test-mode.md`, rozdział „Tryb testera”). Pracownik z prawem testowania wchodzi jednym
 * kliknięciem do portalu jako konto testowe sprzedawcy — bez logowania na osobne konto. Zapis jest prawdziwy (oferty, PDF)
 * na koncie testowym; e-maile i zmiany konta są wyłączone. Konta testowe oznacza administrator (`set_seller_test_account`).
 */

export type SellerTesterTarget = {
  id: string;
  name: string;
  organization: string | null;
  is_test: boolean;
  ready: boolean;
  problem: string | null;
  brands: string[];
  marked_at: string | null;
};
export type SellerTesterState = { can_test: boolean; can_mark: boolean; sellers: SellerTesterTarget[] };

/** Stan trybu testera (null — przed migracją 20261212350000 albo błąd: przycisk się nie pokazuje). */
export function useSellerTesterState() {
  const [state, setState] = useState<SellerTesterState | null>(null);
  const [loading, setLoading] = useState(true);
  const load = useCallback(async () => {
    setLoading(true);
    const { data, error } = await supabase.rpc('get_seller_tester_state');
    setState(error || !data ? null : (data as SellerTesterState));
    setLoading(false);
  }, []);
  useEffect(() => { void load(); }, [load]);
  return { state, loading, reload: load };
}

export default function SellerTesterPanel({ open, onClose, state, loading, reload }: {
  open: boolean;
  onClose: () => void;
  state: SellerTesterState | null;
  loading: boolean;
  reload: () => Promise<void>;
}) {
  const { showSnackbar } = useSnackbar();
  const { showLoader, hideLoader } = useGlobalLoader();
  const { showConfirm } = useDialog();
  const [starting, setStarting] = useState<string | null>(null);
  const [marking, setMarking] = useState<string | null>(null);

  const testAccounts = (state?.sellers || []).filter((seller) => seller.is_test);
  const others = (state?.sellers || []).filter((seller) => !seller.is_test);

  const start = async (seller: SellerTesterTarget) => {
    if (starting) return;
    setStarting(seller.id);
    showLoader('Otwieram portal sprzedawcy', seller.name);
    // Ta karta przechodzi do portalu sama — bez automatycznego przeładowania po zmianie ciasteczka.
    setTestModeNavigation(true);
    try {
      const response = await fetch('/bridge/test-mode/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ kind: 'tester', id: seller.id }),
      });
      const body = (await response.json().catch(() => null)) as { landing?: string; error?: string } | null;
      if (!response.ok || !body?.landing) throw new Error(body?.error || 'Nie udało się włączyć trybu testera.');
      window.location.assign('/seller');
    } catch (failure) {
      setTestModeNavigation(false);
      hideLoader();
      setStarting(null);
      showSnackbar(failure instanceof Error ? failure.message : 'Nie udało się włączyć trybu testera.', 'error');
    }
  };

  const mark = async (seller: SellerTesterTarget, isTest: boolean) => {
    if (marking) return;
    if (isTest && !(await showConfirm({
      title: 'Oznacz konto testowe',
      message: `„${seller.name}” stanie się kontem testowym: każdy pracownik z prawem testowania wejdzie na nie jednym kliknięciem i jego oferty zapiszą się naprawdę. Oznaczaj tylko konta założone do testów — nigdy prawdziwego hotelu.`,
      confirmText: 'Oznacz jako testowe',
    }))) return;
    setMarking(seller.id);
    showLoader(isTest ? 'Oznaczam konto testowe' : 'Zdejmuję oznaczenie', seller.name);
    const { error } = await supabase.rpc('set_seller_test_account', { p_partner: seller.id, p_is_test: isTest });
    hideLoader();
    setMarking(null);
    if (error) {
      showSnackbar(error.message || 'Nie udało się zapisać.', 'error');
      return;
    }
    showSnackbar(isTest ? `„${seller.name}” jest kontem testowym` : `„${seller.name}” nie jest już kontem testowym`, 'success');
    await reload();
  };

  return (
    <Modal open={open} onClose={onClose} title="Tryb testera" scrollBody>
      <div className="space-y-5 text-sm text-[#e5e4e2]">
        <div className="flex gap-3 rounded-xl bg-amber-300/[0.07] p-4 text-amber-100/85">
          <FlaskConical className="mt-0.5 h-5 w-5 shrink-0 text-amber-300" aria-hidden />
          <div className="space-y-1.5 leading-6">
            <p>Wejdź do portalu sprzedawcy jako <strong>konto testowe</strong> jednym kliknięciem — bez logowania na osobne konto.</p>
            <p className="text-amber-100/65">Oferty i PDF zapisują się naprawdę na koncie testowym. E-maile i zmiana hasła są wyłączone. Pasek u góry ekranu: „Wyjdź z trybu” — wracasz tutaj, na swoje konto.</p>
          </div>
        </div>

        <section className="space-y-2">
          <div className="flex items-center justify-between">
            <h3 className="font-medium">Konta testowe</h3>
            <button type="button" onClick={() => void reload()} disabled={loading} className="flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs text-white/50 hover:bg-white/5">
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} /> Odśwież
            </button>
          </div>
          {loading && !state ? (
            <div className="flex justify-center py-8"><Loader2 className="h-6 w-6 animate-spin text-[#d3bb73]" /></div>
          ) : testAccounts.length === 0 ? (
            <p className="rounded-xl bg-black/20 p-4 text-white/55">
              {state?.can_mark
                ? 'Nie ma jeszcze konta testowego. Oznacz niżej sprzedawcę założonego do testów (z kontem portalu).'
                : 'Administrator nie oznaczył jeszcze żadnego konta testowego. Poproś go o to w Sprzedawcy → „Tryb testera”.'}
            </p>
          ) : (
            <ul className="space-y-2">
              {testAccounts.map((seller) => (
                <li key={seller.id} className="flex flex-wrap items-center gap-3 rounded-xl bg-[#0f1119] p-3">
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium">{seller.name}</p>
                    <p className="truncate text-xs text-white/45">{[seller.organization, seller.brands.join(', ')].filter(Boolean).join(' · ') || 'Bez organizacji'}</p>
                    {seller.problem && <p className="mt-1 text-xs text-amber-200/80">{seller.problem}</p>}
                  </div>
                  {state?.can_mark && (
                    <button type="button" onClick={() => void mark(seller, false)} disabled={Boolean(marking)} className="rounded-lg px-3 py-2 text-xs text-white/45 hover:bg-white/5">
                      Zdejmij oznaczenie
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => void start(seller)}
                    disabled={!seller.ready || Boolean(starting)}
                    title={seller.ready ? undefined : seller.problem || 'Konto nie jest gotowe'}
                    className="flex items-center gap-2 rounded-lg bg-[#d3bb73] px-4 py-2 text-sm font-medium text-[#111522] disabled:opacity-40"
                  >
                    {starting === seller.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <LogIn className="h-4 w-4" />}
                    Wejdź do portalu
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        {state?.can_mark && others.length > 0 && (
          <section className="space-y-2">
            <h3 className="font-medium">Oznacz konto testowe <span className="text-xs font-normal text-white/40">(tylko administrator)</span></h3>
            <p className="text-xs leading-5 text-white/45">Sprzedawcy z włączonym portalem. Oznaczaj tylko konta założone do testów — na koncie testowym każdy uprawniony pracownik zapisuje oferty naprawdę.</p>
            <ul className="max-h-72 space-y-1 overflow-y-auto">
              {others.map((seller) => (
                <li key={seller.id} className="flex items-center gap-3 rounded-lg bg-black/15 px-3 py-2">
                  <div className="min-w-0 flex-1">
                    <p className="truncate">{seller.name}</p>
                    <p className="truncate text-xs text-white/40">{[seller.organization, seller.brands.join(', ')].filter(Boolean).join(' · ') || 'Bez organizacji'}</p>
                  </div>
                  <button type="button" onClick={() => void mark(seller, true)} disabled={Boolean(marking)} className="rounded-lg bg-white/5 px-3 py-1.5 text-xs text-[#d3bb73] hover:bg-white/10">
                    Oznacz jako testowe
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </Modal>
  );
}
