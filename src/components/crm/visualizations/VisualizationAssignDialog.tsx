'use client';

import { useEffect, useState } from 'react';
import { UserRound } from 'lucide-react';
import { Modal } from '@/components/UI/Modal';
import { useSnackbar } from '@/contexts/SnackbarContext';
import { useGlobalLoader } from '@/contexts/GlobalLoaderContext';
import { inputClass, primaryButton, secondaryButton } from '../social/socialUi';
import { errorText, visualizationGet, visualizationPost } from './visualizationsApi';

/*
 * „Przypisz…” (lista wizualizacji i panel edytora; Mac — `VisualizationAssignSheet`): pracownik, do którego wizualizacja
 * jest przypisana (u393). Przypisany pracownik może ją przekazać innemu, osoba z zarządzaniem — przypisać każdą. Do wyboru
 * aktywni pracownicy, którzy mogą tworzyć wizualizacje (`op=owners`).
 */

export default function VisualizationAssignDialog({ id, name, ownerId, me, isPublic, onClose, onAssigned }: {
  id: string;
  name: string;
  ownerId: string | null;
  me: string | null;
  isPublic: boolean;
  onClose: () => void;
  onAssigned: (ownerName: string) => void;
}) {
  const { showSnackbar } = useSnackbar();
  const { showLoader, hideLoader } = useGlobalLoader();
  const [owners, setOwners] = useState<{ id: string; name: string }[] | null>(null);
  const [chosen, setChosen] = useState(ownerId ?? '');

  useEffect(() => {
    let alive = true;
    visualizationGet('owners').then((data) => {
      if (alive) setOwners(data.owners || []);
    }).catch((error) => {
      if (!alive) return;
      showSnackbar(errorText(error, 'Nie udało się pobrać listy pracowników.'), 'error');
      setOwners([]);
    });
    return () => { alive = false; };
  }, [showSnackbar]);

  const giveAway = !!me && ownerId === me && !!chosen && chosen !== me;

  const save = async () => {
    if (!chosen || chosen === ownerId) { onClose(); return; }
    const person = owners?.find((o) => o.id === chosen)?.name || 'pracownik';
    showLoader('Przypisuję wizualizację', 'Proszę chwilę poczekać...');
    try {
      await visualizationPost('assign', { id, ownerId: chosen });
      onAssigned(person);
    } catch (error) {
      showSnackbar(errorText(error, 'Nie udało się przypisać wizualizacji.'), 'error');
    } finally {
      hideLoader();
    }
  };

  return (
    <Modal open onClose={onClose} title="Przypisz wizualizację">
      <div className="space-y-4">
        <p className="text-sm text-[#e5e4e2]/70">„{name}” — przypisany pracownik zmienia ją i usuwa (obok osób z zarządzaniem wizualizacjami).</p>
        <label className="block">
          <span className="text-xs text-[#e5e4e2]/60">Pracownik</span>
          <select className={inputClass} value={chosen} disabled={owners === null} onChange={(e) => setChosen(e.target.value)}>
            {owners === null && <option value={chosen}>Wczytuję pracowników…</option>}
            {owners !== null && !owners.some((o) => o.id === chosen) && <option value={chosen}>{chosen ? 'Obecny pracownik' : 'Wybierz pracownika'}</option>}
            {(owners ?? []).map((o) => <option key={o.id} value={o.id}>{o.name}{o.id === me ? ' (ja)' : ''}</option>)}
          </select>
        </label>
        {giveAway && (
          <p className="text-xs text-amber-300">
            {isPublic
              ? 'Wizualizacja zniknie z Twojej listy „Moje”, ale zostanie na liście „Publiczne” — zmieniać ją będzie wybrany pracownik.'
              : 'Wizualizacja zniknie z Twojej listy „Moje” — zmieniać ją będzie wybrany pracownik.'}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <button type="button" className={secondaryButton} onClick={onClose}>Anuluj</button>
          <button type="button" className={primaryButton} disabled={owners === null || !chosen || chosen === ownerId} onClick={save}>
            <UserRound className="h-4 w-4" />Przypisz
          </button>
        </div>
      </div>
    </Modal>
  );
}
