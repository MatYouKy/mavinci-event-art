'use client';

import Image from 'next/image';
import { useCallback, useEffect, useRef, useState, type DragEvent } from 'react';
import { AlertTriangle, Box, Download, RotateCw, Trash2, Upload } from 'lucide-react';
import { supabase } from '@/lib/supabase/browser';
import { useSnackbar } from '@/contexts/SnackbarContext';
import { useDialog } from '@/contexts/DialogContext';
import { useGlobalLoader } from '@/contexts/GlobalLoaderContext';
import {
  VISUAL_MODEL_BUCKET, VISUAL_MODEL_EXTENSIONS, VISUAL_MODEL_HINT, VISUAL_MODEL_MAX_MB, VISUAL_MODEL_UNITS, visualModelExtensionOk,
  visualModelFacts, type VisualModel,
} from '@/lib/CRM/equipment/visualProfile';

/*
 * „Wizualizacja” → „Model 3D”: model od producenta (GLB, OBJ, STL, ZIP z teksturami…) zamienia wizualizator na serwerze
 * (cad-service) — dopasowany do wymiarów z karty, zapisany jako GLB, USDZ i podgląd. Wgrywanie, obrót i usuwanie przez serwer
 * CRM (`/bridge/native/v1/warehouse`, sesja pracownika), pliki z magazynu `equipment-models`. Te same czynności na Macu
 * (`EquipmentVisualTab`), na telefonie podgląd i AR.
 */

interface Props {
  equipmentId: string;
  model: VisualModel | null;
  canManage: boolean;
  onChanged: () => Promise<void> | void;
}

type Links = { preview: string | null; glb: string | null; usdz: string | null };

const BRIDGE = '/bridge/native/v1/warehouse';
const SELECT = 'rounded-lg border border-[#d3bb73]/10 bg-[#0f1119] px-3 py-1.5 text-sm text-[#e5e4e2]';
const BUTTON = 'flex items-center gap-2 rounded-lg border border-[#d3bb73]/20 px-3 py-1.5 text-sm text-[#e5e4e2] hover:bg-[#d3bb73]/10';

async function bridge(input: string, init: RequestInit) {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) throw new Error('Sesja wygasła — zaloguj się ponownie.');
  const response = await fetch(input, {
    ...init,
    headers: { ...(init.headers || {}), Authorization: `Bearer ${session.access_token}`, 'X-Mavinci-Client': 'web' },
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload?.error || 'Nie udało się wykonać operacji.');
  return payload;
}

const stem = (name: string) => name.replace(/\.[^.]+$/, '') || 'model';

export function VisualModelSection({ equipmentId, model, canManage, onChanged }: Props) {
  const { showSnackbar } = useSnackbar();
  const { showConfirm } = useDialog();
  const { showLoader, hideLoader } = useGlobalLoader();
  const input = useRef<HTMLInputElement>(null);
  const [links, setLinks] = useState<Links | null>(null);
  const [dragging, setDragging] = useState(false);
  const [unit, setUnit] = useState('');
  const [up, setUp] = useState('');

  const loadLinks = useCallback(async () => {
    if (!model) {
      setLinks(null);
      return;
    }
    const bucket = supabase.storage.from(VISUAL_MODEL_BUCKET);
    const name = stem(model.sourceName);
    const [preview, glb, usdz] = await Promise.all([
      bucket.createSignedUrl(model.previewPath, 3600),
      bucket.createSignedUrl(model.glbPath, 3600, { download: `${name}.glb` }),
      bucket.createSignedUrl(model.usdzPath, 3600, { download: `${name}.usdz` }),
    ]);
    setLinks({ preview: preview.data?.signedUrl ?? null, glb: glb.data?.signedUrl ?? null, usdz: usdz.data?.signedUrl ?? null });
  }, [model]);

  useEffect(() => {
    loadLinks().catch((error) => console.error('VisualModelSection links', error));
  }, [loadLinks]);

  const upload = async (file: File) => {
    if (!visualModelExtensionOk(file.name)) {
      showSnackbar(`Nieobsługiwany plik ${file.name}. ${VISUAL_MODEL_HINT}`, 'error');
      return;
    }
    if (file.size > VISUAL_MODEL_MAX_MB * 1024 * 1024) {
      showSnackbar(`${file.name} przekracza ${VISUAL_MODEL_MAX_MB} MB.`, 'error');
      return;
    }
    const query = new URLSearchParams({ op: 'visualModel', id: equipmentId });
    if (unit) query.set('unit', unit);
    if (up) query.set('up', up);
    showLoader('Zamieniam model 3D', 'Przesyłanie i dopasowanie do wymiarów z karty — przy dużym pliku to może potrwać kilka minut...');
    try {
      // Plik w treści żądania (bez formularza) — serwer CRM przekazuje go wizualizatorowi strumieniem.
      const reply = await bridge(`${BRIDGE}?${query}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/octet-stream', 'X-Filename': encodeURIComponent(file.name) },
        body: file,
      });
      await onChanged();
      const warnings: string[] = reply?.model?.report?.warnings ?? [];
      showSnackbar(warnings.length ? `Model zapisany. ${warnings[0]}` : 'Model 3D zapisany', warnings.length ? 'warning' : 'success');
    } catch (error) {
      showSnackbar((error as Error).message || 'Nie udało się przesłać modelu.', 'error');
    } finally {
      hideLoader();
    }
  };

  const post = async (op: string, data: Record<string, unknown>, pending: string, success: string) => {
    showLoader(pending, 'Proszę chwilę poczekać...');
    try {
      await bridge(BRIDGE, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ op, id: equipmentId, data }) });
      await onChanged();
      showSnackbar(success, 'success');
    } catch (error) {
      showSnackbar((error as Error).message || 'Nie udało się wykonać operacji.', 'error');
    } finally {
      hideLoader();
    }
  };

  const remove = async () => {
    const confirmed = await showConfirm('Usunąć model 3D z karty? Pliki modelu zostaną usunięte.', 'Usuń model');
    if (confirmed) await post('visualModelDelete', {}, 'Usuwam model 3D', 'Model 3D usunięty');
  };

  const onDrop = (event: DragEvent) => {
    event.preventDefault();
    setDragging(false);
    const file = event.dataTransfer.files?.[0];
    if (file && canManage) upload(file);
  };

  const options = canManage && (
    <div className="flex flex-wrap items-center gap-3 text-sm text-[#e5e4e2]/60">
      <label className="flex items-center gap-2">
        Jednostka pliku
        <select className={SELECT} value={unit} onChange={(e) => setUnit(e.target.value)}>
          <option value="">automatycznie (z wymiarów karty)</option>
          {VISUAL_MODEL_UNITS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
        </select>
      </label>
      <label className="flex items-center gap-2">
        Oś w górę
        <select className={SELECT} value={up} onChange={(e) => setUp(e.target.value)}>
          <option value="">automatycznie</option>
          {['X', 'Y', 'Z'].map((axis) => <option key={axis} value={axis}>{axis}</option>)}
        </select>
      </label>
    </div>
  );

  const picker = (
    <input
      ref={input}
      type="file"
      className="hidden"
      accept={VISUAL_MODEL_EXTENSIONS.join(',')}
      onChange={(e) => {
        const file = e.target.files?.[0];
        e.target.value = '';
        if (file) upload(file);
      }}
    />
  );

  if (!model) {
    return (
      <div className="mt-8 border-t border-[#d3bb73]/10 pt-6">
        <h4 className="mb-4 text-[#e5e4e2]">Model 3D</h4>
        {canManage ? (
          <>
            <button
              type="button"
              onClick={() => input.current?.click()}
              onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
              onDragLeave={() => setDragging(false)}
              onDrop={onDrop}
              className={`flex w-full flex-col items-center gap-2 rounded-xl border border-dashed px-6 py-8 text-center transition-colors ${
                dragging ? 'border-[#d3bb73] bg-[#d3bb73]/10' : 'border-[#d3bb73]/30 hover:bg-[#d3bb73]/5'}`}
            >
              <Upload className="h-8 w-8 text-[#d3bb73]" />
              <span className="text-[#e5e4e2]">Przeciągnij model 3D od producenta albo kliknij, aby wybrać plik</span>
              <span className="text-xs text-[#e5e4e2]/40">{VISUAL_MODEL_HINT} Do {VISUAL_MODEL_MAX_MB} MB.</span>
            </button>
            <div className="mt-3">{options}</div>
            {picker}
          </>
        ) : (
          <div className="flex items-center gap-3 text-[#e5e4e2]/60">
            <Box className="h-6 w-6 text-[#e5e4e2]/20" />
            Brak modelu 3D.
          </div>
        )}
      </div>
    );
  }

  const facts = visualModelFacts(model);
  return (
    <div
      className="mt-8 border-t border-[#d3bb73]/10 pt-6"
      onDragOver={(e) => { if (canManage) { e.preventDefault(); setDragging(true); } }}
      onDragLeave={() => setDragging(false)}
      onDrop={onDrop}
    >
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h4 className="text-[#e5e4e2]">Model 3D</h4>
        <div className="flex flex-wrap gap-2">
          {links?.glb && <a className={BUTTON} href={links.glb}><Download className="h-4 w-4" />GLB</a>}
          {links?.usdz && <a className={BUTTON} href={links.usdz}><Download className="h-4 w-4" />USDZ</a>}
          {canManage && (
            <>
              <button type="button" className={BUTTON} onClick={() => post('visualModelRotate', { degrees: 180 }, 'Obracam model 3D', 'Model obrócony o 180°')}>
                <RotateCw className="h-4 w-4" />Obróć o 180°
              </button>
              <button type="button" className={BUTTON} onClick={() => input.current?.click()}>
                <Upload className="h-4 w-4" />Wgraj nowy
              </button>
              <button type="button" className={`${BUTTON} text-red-400`} onClick={remove}>
                <Trash2 className="h-4 w-4" />Usuń
              </button>
            </>
          )}
        </div>
      </div>
      <div className={`grid grid-cols-1 gap-6 rounded-xl md:grid-cols-[minmax(0,320px)_1fr] ${dragging ? 'ring-2 ring-[#d3bb73]' : ''}`}>
        <div className="overflow-hidden rounded-xl bg-[#eceef2]">
          {links?.preview
            ? <Image src={links.preview} alt={`Model 3D: ${model.sourceName}`} width={800} height={800} unoptimized className="aspect-square h-auto w-full object-contain" />
            : <div className="aspect-square w-full" />}
        </div>
        <div className="space-y-4">
          {facts.map((fact) => (
            <div key={fact.label}>
              <div className="mb-1 text-sm text-[#e5e4e2]/60">{fact.label}</div>
              <div className="text-[#e5e4e2]">{fact.value}</div>
            </div>
          ))}
          {model.report.warnings.map((warning) => (
            <div key={warning} className="flex items-start gap-2 rounded-lg border border-amber-400/30 bg-amber-400/10 p-3 text-sm text-amber-200">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              {warning}
            </div>
          ))}
          <p className="text-xs text-[#e5e4e2]/40">
            Przód modelu to strona skierowana do widowni — jeśli na podglądzie jest z tyłu, użyj „Obróć o 180°”.
            USDZ otwiera się w podglądzie 3D na Macu i w AR na iPhonie.
          </p>
          {canManage && options}
        </div>
      </div>
      {picker}
    </div>
  );
}
