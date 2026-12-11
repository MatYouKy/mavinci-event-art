'use client';

import { useCallback, useEffect, useState } from 'react';
import { Box, Pencil, Plus, Save, Trash2, X } from 'lucide-react';
import { supabase } from '@/lib/supabase/browser';
import { useSnackbar } from '@/contexts/SnackbarContext';
import { useDialog } from '@/contexts/DialogContext';
import { useGlobalLoader } from '@/contexts/GlobalLoaderContext';
import { useCurrentEmployee } from '@/hooks/useCurrentEmployee';
import ResponsiveActionBar from '../../ResponsiveActionBar';
import {
  VISUAL_AXIS_ROLES, VISUAL_CARD_DIMENSIONS, VISUAL_CELL_TYPES, VISUAL_MODEL_BUCKET, VISUAL_FIXTURE_LAYOUTS, VISUAL_FIXTURE_MOUNTS, VISUAL_FIXTURE_TYPES,
  VISUAL_KINDS, VISUAL_LIMITS, VISUAL_MAPP_DEFAULT_PROXY,
  VISUAL_MAPP_SUGGESTIONS, VISUAL_SPEAKER_STACKS, checkVisualProfile, visualCaptureText, visualDimensionLabel, visualFixtureMountLabel,
  visualFixtureTypeLabel, visualKindLabel, visualLightText, visualMappText, visualProfileColumns, visualProfileForKind, visualProfileFromRow,
  visualCoverageText, visualLedText, visualModelFromRow, visualProfileSummary, visualSpeakerStackLabel,
  type EquipmentVisualAxes, type EquipmentVisualProfile, type EquipmentVisualRecord, type VisualAxis, type VisualFixtureLayout, type VisualFixtureMount,
  type VisualFixtureType, type VisualKind, type VisualModel, type VisualSpeakerStack,
} from '@/lib/CRM/equipment/visualProfile';
import { VisualModelSection } from './VisualModelSection';

/*
 * Karta sprzętu → „Wizualizacja”: wpis katalogu wizualizatora (`equipment_visual_profiles`, docs/wizualizator.md) — czym sprzęt
 * jest w wizualizatorze sceny, które wymiary z karty to szerokość, głębokość i wysokość, typ z biblioteki Capture (oświetlenie)
 * i model w MAPP 3D (głośniki). Edycja i usuwanie wpisu z uprawnieniem do magazynu; każda zmiana trafia do historii karty.
 * Te same zasady co na Macu (`EquipmentVisualTab`) i na serwerze — moduł `visualProfile.ts`. Pod wpisem — model 3D sprzętu
 * (`VisualModelSection`).
 */

interface VisualTabProps {
  equipment: { id: string; dimensions_cm?: { length?: number | null; width?: number | null; height?: number | null } | null };
  canManage: boolean;
}

type SpeakerSource = 'model' | 'proxy';

const FIELD = 'w-full rounded-lg border border-[#d3bb73]/10 bg-[#0f1119] px-4 py-2 text-[#e5e4e2]';
const LABEL = 'mb-2 block text-sm text-[#e5e4e2]/60';
const HINT = 'mt-1 text-xs text-[#e5e4e2]/40';
const MISSING_TABLE = ['PGRST205', '42P01'];

const errorText = (error: unknown, fallback: string) =>
  (error as { message?: string })?.message || (typeof error === 'string' ? error : fallback);

const formatDateTime = (value: string | null) =>
  value ? new Date(value).toLocaleString('pl-PL', { dateStyle: 'medium', timeStyle: 'short' }) : '';

export function VisualTab({ equipment, canManage }: VisualTabProps) {
  const { showSnackbar } = useSnackbar();
  const { showConfirm } = useDialog();
  const { showLoader, hideLoader } = useGlobalLoader();
  const { currentEmployee } = useCurrentEmployee();
  const equipmentId = equipment.id;

  const [record, setRecord] = useState<EquipmentVisualRecord | null>(null);
  const [model, setModel] = useState<VisualModel | null>(null);
  const [loading, setLoading] = useState(true);
  const [unavailable, setUnavailable] = useState(false);
  const [draft, setDraft] = useState<EquipmentVisualProfile | null>(null);
  const [channels, setChannels] = useState('');
  const [source, setSource] = useState<SpeakerSource>('proxy');

  const load = useCallback(async () => {
    setLoading(true);
    const { data, error } = await supabase
      .from('equipment_visual_profiles')
      .select('*, employees:updated_by(name,surname)')
      .eq('equipment_id', equipmentId)
      .maybeSingle();
    if (error && MISSING_TABLE.includes(error.code)) {
      setUnavailable(true);
    } else if (error) {
      console.error('VisualTab load', error);
      showSnackbar('Błąd ładowania katalogu wizualizatora', 'error');
    } else {
      setUnavailable(false);
      setRecord(visualProfileFromRow(data));
      setModel(visualModelFromRow(data));
    }
    setLoading(false);
  }, [equipmentId, showSnackbar]);

  useEffect(() => {
    load();
  }, [load]);

  const startEdit = (base: EquipmentVisualProfile | null) => {
    const profile = visualProfileForKind(base?.kind ?? 'prop', base);
    setDraft(profile);
    setChannels(profile.captureChannels != null ? String(profile.captureChannels) : '');
    setSource(profile.mappModel ? 'model' : 'proxy');
  };

  const update = (patch: Partial<EquipmentVisualProfile>) => setDraft((prev) => (prev ? { ...prev, ...patch } : prev));
  const updateAxis = (key: keyof EquipmentVisualAxes, value: VisualAxis) =>
    setDraft((prev) => (prev ? { ...prev, axes: { ...prev.axes, [key]: value } } : prev));

  const changeKind = (kind: VisualKind) => {
    if (!draft) return;
    const next = visualProfileForKind(kind, { ...draft, kind });
    setDraft(next);
    setSource(next.mappModel ? 'model' : 'proxy');
  };

  const changeSource = (next: SpeakerSource) => {
    setSource(next);
    update(next === 'model'
      ? { mappModel: '', mappProxy: '', mappGroundstack: '', mappArrayFrame: '' }
      : { mappModel: '', mappGroundstack: '', mappArrayFrame: '', mappProxy: VISUAL_MAPP_DEFAULT_PROXY });
  };

  const logHistory = async (before: string | null, after: string | null, type: 'create' | 'update' | 'delete') => {
    if (!currentEmployee || before === after) return;
    const { error } = await supabase.from('equipment_edit_history').insert({
      equipment_id: equipmentId, employee_id: currentEmployee.id, field_name: 'visual_profile',
      old_value: before, new_value: after, change_type: type,
    });
    if (error) console.error('VisualTab history', error);
  };

  const save = async () => {
    if (!draft) return;
    const check = checkVisualProfile({ ...draft, captureChannels: channels.trim() === '' ? null : channels });
    if (!check.profile) {
      showSnackbar(check.error, 'error');
      return;
    }
    showLoader('Zapisuję katalog wizualizatora', 'Proszę chwilę poczekać...');
    try {
      const { data: saved, error } = await supabase
        .from('equipment_visual_profiles')
        .upsert({ equipment_id: equipmentId, ...visualProfileColumns(check.profile) }, { onConflict: 'equipment_id' })
        .select('equipment_id');
      if (error) throw error;
      if (!saved?.length) throw new Error('Nie masz uprawnień do zmiany katalogu wizualizatora.');
      await logHistory(visualProfileSummary(record), visualProfileSummary(check.profile), record ? 'update' : 'create');
      setDraft(null);
      await load();
      showSnackbar('Zapisano w katalogu wizualizatora', 'success');
    } catch (error) {
      showSnackbar(errorText(error, 'Błąd podczas zapisywania'), 'error');
    } finally {
      hideLoader();
    }
  };

  const remove = async () => {
    if (!record) return;
    const confirmed = await showConfirm(
      model
        ? 'Usunąć sprzęt z katalogu wizualizatora razem z modelem 3D? Nie będzie go można postawić w wizualizatorze, dopóki nie dodasz go ponownie.'
        : 'Usunąć sprzęt z katalogu wizualizatora? Nie będzie go można postawić w wizualizatorze, dopóki nie dodasz go ponownie.',
      'Usuń z katalogu',
    );
    if (!confirmed) return;
    showLoader('Usuwam z katalogu wizualizatora', 'Proszę chwilę poczekać...');
    try {
      const { data: removed, error } = await supabase
        .from('equipment_visual_profiles')
        .delete()
        .eq('equipment_id', equipmentId)
        .select('equipment_id');
      if (error) throw error;
      if (!removed?.length) throw new Error('Nie masz uprawnień do zmiany katalogu wizualizatora.');
      if (model) {
        const { error: filesError } = await supabase.storage.from(VISUAL_MODEL_BUCKET).remove([model.glbPath, model.usdzPath, model.previewPath]);
        if (filesError) console.error('VisualTab model files', filesError);
      }
      await logHistory(visualProfileSummary(record), null, 'delete');
      await load();
      showSnackbar('Usunięto z katalogu wizualizatora', 'success');
    } catch (error) {
      showSnackbar(errorText(error, 'Błąd podczas usuwania'), 'error');
    } finally {
      hideLoader();
    }
  };

  const dims: NonNullable<VisualTabProps['equipment']['dimensions_cm']> = equipment.dimensions_cm || {};
  const dimensionValue = (axis: VisualAxis) => {
    const value = dims[axis];
    return value != null && Number(value) > 0 ? `${Number(value).toLocaleString('pl-PL')} cm` : 'brak na karcie';
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center rounded-xl border border-[#d3bb73]/10 bg-[#1c1f33] p-8">
        <div className="h-8 w-8 animate-spin rounded-full border-b-2 border-[#d3bb73]" />
      </div>
    );
  }

  if (unavailable) {
    return (
      <div className="rounded-xl border border-[#d3bb73]/10 bg-[#1c1f33] p-6 text-[#e5e4e2]/60">
        Katalog wizualizatora nie jest jeszcze włączony w bazie (migracja 20261212140000).
      </div>
    );
  }

  // ---------------------------------------------------------------- edycja
  if (draft) {
    return (
      <div className="rounded-xl border border-[#d3bb73]/10 bg-[#1c1f33] p-6">
        <div className="mb-6 flex items-center justify-between gap-4">
          <h3 className="text-lg font-medium text-[#e5e4e2]">Wizualizacja</h3>
          <ResponsiveActionBar
            actions={[
              { label: 'Anuluj', onClick: () => setDraft(null), icon: <X className="h-4 w-4" />, variant: 'default' },
              { label: 'Zapisz', onClick: save, icon: <Save className="h-4 w-4" />, variant: 'primary' },
            ]}
          />
        </div>

        <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
          <div className="md:col-span-2">
            <label className={LABEL}>Czym sprzęt jest w wizualizatorze</label>
            <select className={FIELD} value={draft.kind} onChange={(e) => changeKind(e.target.value as VisualKind)}>
              {VISUAL_KINDS.map((kind) => (
                <option key={kind.value} value={kind.value}>{kind.label}</option>
              ))}
            </select>
            <p className={HINT}>{VISUAL_KINDS.find((kind) => kind.value === draft.kind)?.hint}</p>
          </div>

          <div className="md:col-span-2">
            <label className={LABEL}>Wymiary w wizualizatorze — który wymiar z karty sprzętu</label>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
              {VISUAL_AXIS_ROLES.map((role) => (
                <div key={role.key}>
                  <label className="mb-2 block text-xs text-[#e5e4e2]/40">{role.label} ({role.hint})</label>
                  <select
                    className={FIELD}
                    value={draft.axes[role.key]}
                    onChange={(e) => updateAxis(role.key, e.target.value as VisualAxis)}
                  >
                    {VISUAL_CARD_DIMENSIONS.map((dimension) => (
                      <option key={dimension.value} value={dimension.value}>
                        {dimension.label} — {dimensionValue(dimension.value)}
                      </option>
                    ))}
                  </select>
                </div>
              ))}
            </div>
            <p className={HINT}>Każdy wymiar z karty może być użyty tylko raz (np. kabinet LED: głębokość = „Wysokość” z karty).</p>
          </div>

          {draft.kind === 'fixture' && (
            <>
              <div>
                <label className={LABEL}>Bryła</label>
                <select className={FIELD} value={draft.fixtureType ?? ''} onChange={(e) => update({ fixtureType: e.target.value as VisualFixtureType })}>
                  {VISUAL_FIXTURE_TYPES.map((type) => (
                    <option key={type.value} value={type.value}>{type.hint ? `${type.label} — ${type.hint}` : type.label}</option>
                  ))}
                </select>
              </div>
              {draft.fixtureType && VISUAL_CELL_TYPES.includes(draft.fixtureType) && (
                <div>
                  <label className={LABEL}>{draft.fixtureType === 'retro' ? 'Liczba komórek' : draft.fixtureType === 'bar' ? 'Liczba sekcji' : 'Liczba diod'}</label>
                  <input type="number" min={1} max={VISUAL_LIMITS.cells} step={1} className={FIELD} placeholder="puste — z bryły"
                    value={draft.fixtureCells ?? ''} onChange={(e) => update({ fixtureCells: e.target.value === '' ? null : Number(e.target.value) })} />
                  <p className={HINT}>Ile komórek / sekcji / diod widać z przodu (z karty producenta) — tyle rysuje wizualizacja.</p>
                </div>
              )}
              {draft.fixtureType === 'retro' && (
                <div>
                  <label className={LABEL}>Układ komórek</label>
                  <select className={FIELD} value={draft.fixtureLayout ?? ''}
                    onChange={(e) => update({ fixtureLayout: e.target.value === '' ? null : e.target.value as VisualFixtureLayout })}>
                    <option value="">Z wymiarów (prawie kwadrat — w plastrze, wydłużona — w rzędzie)</option>
                    {VISUAL_FIXTURE_LAYOUTS.map((layout) => (
                      <option key={layout.value} value={layout.value}>{layout.label} — {layout.hint}</option>
                    ))}
                  </select>
                </div>
              )}
              <div>
                <label className={LABEL}>Kąt świecenia z karty producenta [°]</label>
                <input type="number" min={VISUAL_LIMITS.beamMin} max={VISUAL_LIMITS.beamMax} step={1} className={FIELD} placeholder="puste — nieznany"
                  value={draft.beamDeg ?? ''} onChange={(e) => update({ beamDeg: e.target.value === '' ? null : Number(e.target.value) })} />
                <p className={HINT}>Domyślny kąt urządzenia w „Światłach” wizualizacji (w scenie można go zmienić).</p>
              </div>
              <div>
                <label className={LABEL}>Domyślne mocowanie</label>
                <select className={FIELD} value={draft.fixtureMount ?? ''} onChange={(e) => update({ fixtureMount: e.target.value as VisualFixtureMount })}>
                  {VISUAL_FIXTURE_MOUNTS.map((mount) => (
                    <option key={mount.value} value={mount.value}>{mount.label} — {mount.hint}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className={LABEL}>Producent w bibliotece Capture</label>
                <input
                  className={FIELD}
                  value={draft.captureManufacturer}
                  maxLength={VISUAL_LIMITS.captureManufacturer}
                  onChange={(e) => update({ captureManufacturer: e.target.value })}
                  placeholder="np. Light4Me"
                />
              </div>
              <div>
                <label className={LABEL}>Nazwa w bibliotece Capture</label>
                <input
                  className={FIELD}
                  value={draft.captureName}
                  maxLength={VISUAL_LIMITS.captureName}
                  onChange={(e) => update({ captureName: e.target.value })}
                  placeholder="np. Focus 60 LED Spot"
                />
              </div>
              <div>
                <label className={LABEL}>Tryb DMX</label>
                <input
                  className={FIELD}
                  value={draft.captureMode}
                  maxLength={VISUAL_LIMITS.captureMode}
                  onChange={(e) => update({ captureMode: e.target.value })}
                  placeholder="np. Standard"
                />
              </div>
              <div>
                <label className={LABEL}>Liczba kanałów DMX</label>
                <input
                  className={FIELD}
                  type="number"
                  min={1}
                  max={VISUAL_LIMITS.channels}
                  step={1}
                  value={channels}
                  onChange={(e) => setChannels(e.target.value)}
                />
              </div>
              <p className={`${HINT} md:col-span-2`}>
                Nazwy dokładnie jak w bibliotece Capture — po nich Capture rozpoznaje urządzenie w pliku MVR. Bez typu urządzenie
                trafia do pliku jako bryła, a typ wskazuje się w Capture ręcznie.
              </p>
            </>
          )}

          {draft.kind === 'led_wall' && (
            <div className="md:col-span-2">
              <label className={LABEL}>Rozdzielczość kabinetu [px]</label>
              <div className="grid grid-cols-2 gap-4">
                <input type="number" min={VISUAL_LIMITS.ledPixelsMin} max={VISUAL_LIMITS.ledPixelsMax} step={1} className={FIELD}
                  placeholder="w poziomie, np. 192" aria-label="Rozdzielczość kabinetu w poziomie [px]"
                  value={draft.ledPixelsW ?? ''} onChange={(e) => update({ ledPixelsW: e.target.value === '' ? null : Number(e.target.value) })} />
                <input type="number" min={VISUAL_LIMITS.ledPixelsMin} max={VISUAL_LIMITS.ledPixelsMax} step={1} className={FIELD}
                  placeholder="w pionie, np. 192" aria-label="Rozdzielczość kabinetu w pionie [px]"
                  value={draft.ledPixelsH ?? ''} onChange={(e) => update({ ledPixelsH: e.target.value === '' ? null : Number(e.target.value) })} />
              </div>
              <p className={HINT}>Z karty producenta — skala materiału w „Makiecie ekranu” wizualizacji.</p>
            </div>
          )}

          {draft.kind === 'speaker' && (
            <>
              <div className="md:col-span-2">
                <label className={LABEL}>Model w MAPP 3D</label>
                <div className="flex flex-wrap gap-6 text-sm text-[#e5e4e2]">
                  <label className="flex items-center gap-2">
                    <input type="radio" checked={source === 'model'} onChange={() => changeSource('model')} />
                    Model Meyer Sound
                  </label>
                  <label className="flex items-center gap-2">
                    <input type="radio" checked={source === 'proxy'} onChange={() => changeSource('proxy')} />
                    Inna marka — model zastępczy
                  </label>
                </div>
              </div>
              {source === 'model' ? (
                <>
                  <div>
                    <label className={LABEL}>Model Meyer Sound</label>
                    <input
                      className={FIELD}
                      list="visual-mapp-models"
                      value={draft.mappModel}
                      maxLength={VISUAL_LIMITS.mapp}
                      onChange={(e) => update({ mappModel: e.target.value })}
                      placeholder="np. LINA"
                    />
                    <datalist id="visual-mapp-models">
                      {VISUAL_MAPP_SUGGESTIONS.models.map((value) => <option key={value} value={value} />)}
                    </datalist>
                  </div>
                  <div>
                    <label className={LABEL}>Element nad podstawą (Groundstacked)</label>
                    <input
                      className={FIELD}
                      list="visual-mapp-groundstacks"
                      value={draft.mappGroundstack}
                      maxLength={VISUAL_LIMITS.mapp}
                      onChange={(e) => update({ mappGroundstack: e.target.value })}
                      placeholder="np. 900-LFC front facing"
                    />
                    <datalist id="visual-mapp-groundstacks">
                      {VISUAL_MAPP_SUGGESTIONS.groundstacks.map((value) => <option key={value} value={value} />)}
                    </datalist>
                    <p className={HINT}>Puste — stos w MAPP 3D idzie skrzynia po skrzyni.</p>
                  </div>
                  <div>
                    <label className={LABEL}>Rama do gron</label>
                    <input
                      className={FIELD}
                      list="visual-mapp-frames"
                      value={draft.mappArrayFrame}
                      maxLength={VISUAL_LIMITS.mapp}
                      onChange={(e) => update({ mappArrayFrame: e.target.value })}
                      placeholder="np. MG-MINA forward"
                    />
                    <datalist id="visual-mapp-frames">
                      {VISUAL_MAPP_SUGGESTIONS.arrayFrames.map((value) => <option key={value} value={value} />)}
                    </datalist>
                    <p className={HINT}>
                      Wpisana rama — skrzynie ustawione razem są w MAPP 3D jednym gronem z ramą i kątami (w scenie można wybrać
                      skrzynie osobno). Puste — bez gron.
                    </p>
                  </div>
                </>
              ) : (
                <div>
                  <label className={LABEL}>Model zastępczy</label>
                  <input
                    className={FIELD}
                    list="visual-mapp-proxies"
                    value={draft.mappProxy}
                    maxLength={VISUAL_LIMITS.mapp}
                    onChange={(e) => update({ mappProxy: e.target.value })}
                  />
                  <datalist id="visual-mapp-proxies">
                    {VISUAL_MAPP_SUGGESTIONS.proxies.map((value) => <option key={value} value={value} />)}
                  </datalist>
                  <p className={HINT}>MAPP 3D ma tylko głośniki Meyer Sound — inne marki stoją w projekcie jako model zastępczy.</p>
                </div>
              )}
              <div>
                <label className={LABEL}>Domyślne ustawienie</label>
                <select className={FIELD} value={draft.speakerStack ?? ''} onChange={(e) => update({ speakerStack: e.target.value as VisualSpeakerStack })}>
                  {VISUAL_SPEAKER_STACKS.map((stack) => (
                    <option key={stack.value} value={stack.value}>{stack.hint ? `${stack.label} — ${stack.hint}` : stack.label}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className={LABEL}>Kąt pokrycia z karty producenta [°]</label>
                <div className="grid grid-cols-2 gap-2">
                  <input type="number" min={1} max={VISUAL_LIMITS.coverageH} step={1} className={FIELD} placeholder="poziomo"
                    value={draft.coverageH ?? ''} onChange={(e) => update({ coverageH: e.target.value === '' ? null : Number(e.target.value) })} />
                  <input type="number" min={1} max={VISUAL_LIMITS.coverageV} step={1} className={FIELD} placeholder="pionowo"
                    value={draft.coverageV ?? ''} onChange={(e) => update({ coverageV: e.target.value === '' ? null : Number(e.target.value) })} />
                </div>
                <p className={HINT}>Z danych producenta — w edytorze wizualizacji pokazuje krawędzie pokrycia. Pionowy pusty dla grona (zależy od kątów między skrzyniami) i subwooferów.</p>
              </div>
            </>
          )}

          <div className="md:col-span-2">
            <label className={LABEL}>Notatka</label>
            <textarea
              className={FIELD}
              rows={3}
              value={draft.notes}
              maxLength={VISUAL_LIMITS.notes}
              onChange={(e) => update({ notes: e.target.value })}
            />
          </div>
        </div>
      </div>
    );
  }

  // ---------------------------------------------------------------- podgląd
  if (!record) {
    return (
      <div className="rounded-xl border border-[#d3bb73]/10 bg-[#1c1f33] p-6">
        <h3 className="mb-6 text-lg font-medium text-[#e5e4e2]">Wizualizacja</h3>
        <div className="flex flex-col items-center gap-3 py-8 text-center">
          <Box className="h-12 w-12 text-[#e5e4e2]/20" />
          <p className="text-[#e5e4e2]/60">Ten sprzęt nie jest jeszcze w katalogu wizualizatora.</p>
          {canManage && (
            <button
              onClick={() => startEdit(null)}
              className="mt-2 flex items-center gap-2 rounded-lg bg-[#d3bb73] px-4 py-2 text-sm font-medium text-[#1c1f33] hover:bg-[#d3bb73]/90"
            >
              <Plus className="h-4 w-4" />
              Dodaj do katalogu
            </button>
          )}
        </div>
      </div>
    );
  }

  const rows: [string, string][] = [
    ['Czym jest w wizualizatorze', visualKindLabel(record.kind)],
    ...VISUAL_AXIS_ROLES.map((role): [string, string] => [
      `${role.label} (${role.hint})`,
      `${dimensionValue(record.axes[role.key])} — „${visualDimensionLabel(record.axes[role.key])}” z karty`,
    ]),
  ];
  if (record.kind === 'fixture') {
    rows.push(['Bryła', visualFixtureTypeLabel(record.fixtureType)]);
    rows.push(['Domyślne mocowanie', visualFixtureMountLabel(record.fixtureMount)]);
    rows.push(['Komórki i kąt świecenia', visualLightText(record) || 'z bryły, kąt nieznany']);
    rows.push(['Typ w bibliotece Capture', visualCaptureText(record) || 'niewskazany — typ wskazuje się w Capture ręcznie']);
  }
  if (record.kind === 'speaker') {
    rows.push(['Model w MAPP 3D', visualMappText(record)]);
    if (record.mappModel) {
      rows.push(['Grona w MAPP 3D', record.mappArrayFrame
        ? `rama ${record.mappArrayFrame} — skrzynie ustawione razem są jednym gronem`
        : 'bez gron (skrzynie osobno albo Groundstacked)']);
    }
    rows.push(['Domyślne ustawienie', visualSpeakerStackLabel(record.speakerStack)]);
    rows.push(['Kąt pokrycia', visualCoverageText(record) || 'nieznany']);
  }
  if (record.kind === 'led_wall') rows.push(['Rozdzielczość kabinetu', visualLedText(record) || 'nieznana — potrzebna do skali materiału w „Makiecie ekranu”']);
  if (record.notes) rows.push(['Notatka', record.notes]);
  const changed = [formatDateTime(record.updatedAt), record.updatedBy].filter(Boolean).join(' · ');

  return (
    <div className="rounded-xl border border-[#d3bb73]/10 bg-[#1c1f33] p-6">
      <div className="mb-6 flex items-center justify-between gap-4">
        <h3 className="text-lg font-medium text-[#e5e4e2]">Wizualizacja</h3>
        {canManage && (
          <ResponsiveActionBar
            actions={[
              { label: 'Usuń z katalogu', onClick: remove, icon: <Trash2 className="h-4 w-4" />, variant: 'danger' },
              { label: 'Edytuj', onClick: () => startEdit(record), icon: <Pencil className="h-4 w-4" />, variant: 'primary' },
            ]}
          />
        )}
      </div>
      <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
        {rows.map(([label, value]) => (
          <div key={label}>
            <div className={LABEL}>{label}</div>
            <div className="whitespace-pre-wrap text-[#e5e4e2]">{value || '-'}</div>
          </div>
        ))}
      </div>
      {changed && <p className="mt-6 text-xs text-[#e5e4e2]/40">Ostatnia zmiana: {changed}</p>}
      <VisualModelSection equipmentId={equipmentId} model={model} canManage={canManage} onChanged={load} />
    </div>
  );
}
