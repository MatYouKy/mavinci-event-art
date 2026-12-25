'use client';

import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { ChevronRight, LayoutGrid, Library, Pencil, Plus, Search, Sparkles, Trash2 } from 'lucide-react';
import {
  DECOR_PRESETS, SCENE_GROUPS, SCENE_KINDS, SPEAKER_FAMILIES, TRUSS_CORNER_KINDS, speakerFamily, trussCornerPreset, trussSegmentFromCard,
  type SceneCatalogItem, type SceneGroup, type SceneKind,
} from '@/lib/CRM/visualizations/visualizationScene';
import type { SceneBlock } from '@/lib/CRM/visualizations/visualizationGroups';
import { FURNITURE_PRESETS } from '@/lib/CRM/visualizations/visualizationFurniture';
import { ATTRACTION_TYPES } from '@/lib/CRM/visualizations/visualizationAttractions';
import { SCENERY_PIECES, SCENERY_SETS, sceneryLabel } from '@/lib/CRM/visualizations/visualizationScenery';
import { BANNER } from '@/lib/CRM/visualizations/visualizationBanner';
import { PERSON_ROLES, PERSON_ROLES_FEMALE } from '@/lib/CRM/visualizations/visualizationPeople';
import type { DecorComposition } from '@/lib/CRM/visualizations/visualizationDecor';
import { inputClass } from '../social/socialUi';
import VisualizationHint from './VisualizationHint';

/*
 * Paleta edytora wizualizacji jako drzewo (CRM; Mac — `VisualizationPaletteView`): grupy (Scena i parkiet, Multimedia,
 * Konstrukcje, Oświetlenie, Nagłośnienie, Stoły i meble, Dekoracje i dodatki, Scenografia, Atrakcje, Sala), w nich rodzaje elementów i sprzęt
 * z katalogu wizualizatora, na początku „Zapisane grupy” (biblioteka grup — np. bufet z dekoracjami) i „Kompozycje” (wazony
 * i świeczniki z piórami — „Na stoły” stawia kompozycję na zaznaczonych albo wszystkich stołach). Kliknięcie dodaje element
 * w środku widoku, przeciągnięcie na scenę — w miejscu upuszczenia. Szukanie filtruje liście drzewa. W trybie „Sala” paleta
 * ma tylko elementy sali (grupa „Sala”), w aranżacji — wszystko poza nimi. Nagłośnienie (u442) — podkategorie z rodzaju głośnika
 * (`speakerFamily`: point source, line array, subwoofery, monitory, bateryjne), w nich model (marka obok, pełna nazwa w dymku).
 */

/**
 * Pozycja palety: rodzaj (sprzęt z katalogu, gotowa dekoracja), grupa z biblioteki (`block`) albo kompozycja z biblioteki
 * (`composition`) — przy dwóch ostatnich `kind` bez znaczenia.
 */
export interface PaletteChoice {
  kind: SceneKind; equipmentId?: string | null; preset?: string | null; block?: string | null; composition?: string | null;
  /** Sprzęt z szukania w całym magazynie (u425) — wpis katalogu (bez wpisu „Wizualizacja” — prostopadłościan z wymiarów karty). */
  entry?: SceneCatalogItem | null;
}
export const PALETTE_MIME = 'application/x-mavinci-scene';

interface Leaf {
  id: string; label: string; choice?: PaletteChoice; action?: 'tables' | 'other' | 'composition' | 'stand'; disabled?: boolean; color: string;
  /** „Z magazynu…” dla rodzaju z kartą z wyszukiwania (u452: kula lustrzana): rodzaj i początkowe szukanie. */
  other?: { kind: SceneKind; query: string };
  /** Grupa z biblioteki: opis i czy wolno zmienić nazwę / usunąć. */
  block?: SceneBlock;
  /** Kompozycja z biblioteki (opis, „Na stoły”). */
  composition?: DecorComposition;
  /** Tekst obok nazwy (marka głośnika) i pełna nazwa z karty — w dymku i w szukaniu (u442). */
  detail?: string;
  full?: string;
}
interface Branch { id: string; label: string; leaves: Leaf[] }
interface Group { id: SceneGroup | 'library' | 'compositions' | 'warehouse'; label: string; branches: Branch[] }

const LIBRARY_COLOR = '#d3bb73';

function buildTree(catalog: SceneCatalogItem[], blocks: SceneBlock[], compositions: DecorComposition[] | null): Group[] {
  const decor: Group[] = compositions ? [{
    id: 'compositions', label: 'Kompozycje', branches: [{
      id: 'compositions-all', label: '', leaves: [
        ...compositions.map((c): Leaf => ({ id: `composition:${c.id}`, label: c.name, color: LIBRARY_COLOR, choice: { kind: 'composition', composition: c.id }, composition: c })),
        { id: 'composition:new', label: 'Nowa kompozycja…', color: LIBRARY_COLOR, action: 'composition' },
      ],
    }],
  }] : [];
  const library: Group = {
    id: 'library', label: 'Zapisane grupy', branches: [{
      id: 'library-all', label: '', leaves: blocks.length
        ? blocks.map((block) => ({ id: `block:${block.id}`, label: block.name, color: LIBRARY_COLOR, choice: { kind: 'prop', block: block.id }, block }))
        : [{ id: 'block:none', label: 'Brak — zaznacz grupę na scenie i „Zapisz w bibliotece…”', color: LIBRARY_COLOR, disabled: true }],
    }],
  };
  return [library, ...decor, ...SCENE_GROUPS.map((group): Group => {
    // Kompozycje mają własną gałąź z biblioteki („Kompozycje”).
    const kinds = SCENE_KINDS.filter((k) => k.group === group.id && k.kind !== 'composition');
    const branches: Branch[] = [];
    const loose: Leaf[] = [];
    for (const info of kinds) {
      if (info.kind === 'speaker') {
        // Nagłośnienie (u442): podkategorie z rodzaju głośnika; w liście model (nazwy kart zaczynają się od „Kolumna Aktywna…”).
        const entries = catalog.filter((c) => c.kind === 'speaker');
        for (const family of SPEAKER_FAMILIES) {
          const own = entries.filter((e) => speakerFamily(e.catalog) === family.value);
          branches.push({
            id: `speaker:${family.value}`, label: family.label, leaves: own.length
              ? own.map((entry): Leaf => {
                const model = entry.catalog.model?.trim() || '';
                return {
                  id: `speaker:${entry.equipmentId}`, label: model || entry.catalog.name, detail: model ? entry.catalog.brand?.trim() || undefined : undefined,
                  full: entry.catalog.name, color: info.color, choice: { kind: 'speaker', equipmentId: entry.equipmentId },
                };
              })
              : [{ id: `speaker:${family.value}:none`, label: 'Brak w katalogu — wpis „Wizualizacja” na karcie sprzętu', color: info.color, disabled: true }],
          });
        }
      } else if (info.equipmentKind && info.equipmentKind !== 'any') {
        const entries = catalog.filter((c) => c.kind === info.kind);
        const leaves: Leaf[] = entries.length
          ? entries.map((entry) => ({ id: `${info.kind}:${entry.equipmentId}`, label: entry.catalog.name, color: info.color, choice: { kind: info.kind, equipmentId: entry.equipmentId } }))
          : [{ id: `${info.kind}:none`, label: 'Brak w katalogu — wpis „Wizualizacja” na karcie sprzętu', color: info.color, disabled: true }];
        // Wieża (u430): kratownica stojąca z odcinków z magazynu na podstawie — odcinek z karty Quadro 290.
        const segment = info.kind === 'truss' ? entries.find((e) => trussSegmentFromCard(e.catalog) !== null) ?? null : null;
        if (segment) {
          leaves.push({ id: 'truss:tower', label: 'Wieża z kratownicy (stojąca)', color: info.color, choice: { kind: 'truss', equipmentId: segment.equipmentId, preset: 'tower' } });
        }
        // Narożniki (u526): Corner Box i L 90° — karta z magazynu dobierana przy dodaniu (także bez karty).
        if (info.kind === 'truss') {
          for (const corner of TRUSS_CORNER_KINDS) {
            const preset = trussCornerPreset(corner.value);
            leaves.push({ id: `truss:${preset}`, label: `${corner.label} (${corner.detail})`, color: info.color, choice: { kind: 'truss', preset } });
          }
        }
        // Oświetlenie (u452): obok urządzeń kula lustrzana — gałąź urządzeń jako „Urządzenia”.
        branches.push({ id: info.kind, label: info.kind === 'fixture' ? 'Urządzenia' : info.label, leaves });
      } else if (info.kind === 'prop') {
        loose.push({ id: 'prop', label: 'Inny sprzęt z magazynu…', color: info.color, action: 'other' });
      } else if (info.kind === 'mirror_ball') {
        // Kula lustrzana (u452): karta z magazynu z wyszukiwania („Kula disco …”).
        loose.push({ id: 'mirror_ball', label: 'Kula lustrzana z magazynu…', color: info.color, action: 'other', other: { kind: 'mirror_ball', query: 'kula disco' } });
      } else if (info.kind === 'tv') {
        // Telewizor (u460): karta z magazynu z wyszukiwania („Telewizor …”) albo spoza magazynu — przekątna w panelu.
        loose.push({ id: 'tv', label: 'Telewizor z magazynu…', color: info.color, action: 'other', other: { kind: 'tv', query: 'telewizor' } });
        loose.push({ id: 'tv:plain', label: 'Telewizor spoza magazynu', color: info.color, choice: { kind: 'tv' } });
      } else if (info.kind === 'stanchion') {
        // Słupki z kordonem (u454): karta z magazynu z wyszukiwania („Kordon Słupek Hotelowy”).
        loose.push({ id: 'stanchion', label: 'Słupki z kordonem z magazynu…', color: info.color, action: 'other', other: { kind: 'stanchion', query: 'kordon' } });
      } else if (info.kind === 'person') {
        // Postacie na scenie (u472): role z instrumentem.
        branches.push({
          id: 'person', label: 'Postacie',
          leaves: PERSON_ROLES.flatMap((r): Leaf[] => [
            { id: `person:${r.value}`, label: r.label, color: info.color, choice: { kind: 'person', preset: r.value } },
            // Wokalistka (u476) — zaraz po wokaliście; inne role kobiet — „Postać” w ustawieniach.
            ...(r.value === 'vocalist'
              ? [{ id: 'person:vocalist:female', label: PERSON_ROLES_FEMALE.vocalist, color: info.color, choice: { kind: 'person' as const, preset: 'vocalist:female' } }]
              : []),
          ]),
        });
      } else if (info.kind === 'furniture') {
        // Meble i parawany (u471): gotowe meble spoza magazynu i karty z magazynu z wyszukiwania (także bez wymiarów).
        branches.push({
          id: 'furniture', label: info.label, leaves: [
            ...FURNITURE_PRESETS.map((f): Leaf => ({ id: `furniture:${f.id}`, label: f.label, color: info.color, choice: { kind: 'furniture', preset: f.id } })),
            { id: 'furniture:screen-card', label: 'Parawan z magazynu…', color: info.color, action: 'other', other: { kind: 'furniture', query: 'parawan' } },
            { id: 'furniture:chair-card', label: 'Krzesło z magazynu…', color: info.color, action: 'other', other: { kind: 'furniture', query: 'krzesło' } },
            { id: 'furniture:stool-card', label: 'Hoker z magazynu…', color: info.color, action: 'other', other: { kind: 'furniture', query: 'hoker' } },
          ],
        });
      } else if (info.kind === 'attraction') {
        // Atrakcje (u477): kasyno i fotolustro — karta z magazynu dobierana przy dodaniu (bez karty — wymiary typowe).
        for (const casino of [true, false]) {
          branches.push({
            id: casino ? 'attraction:casino' : 'attraction:photo', label: casino ? 'Kasyno' : 'Fotolustro',
            leaves: ATTRACTION_TYPES.filter((t) => t.casino === casino)
              .map((t): Leaf => ({ id: `attraction:${t.value}`, label: t.label, color: info.color, choice: { kind: 'attraction', preset: t.value } })),
          });
        }
      } else if (info.kind === 'scenery') {
        // Scenografia (u523): komplet wokół ekranu (grupy: bok lewy, bok prawy, góra nad ekranem), pojedyncze elementy (lewe i prawe)
        // i dekor stojący „wnęka” (u524); spadająca gwiazda (u558) — ogon w lewo albo w prawo.
        const leaves = (gatsby: boolean) => SCENERY_PIECES.filter((p) => p.value.startsWith('gatsby-') === gatsby)
          .flatMap((p) => (p.sided ? ['left', 'right'] as const : ['left'] as const).map((side): Leaf => ({
            id: `scenery:${p.value}:${side}`, label: sceneryLabel(p.value, side), color: p.color, choice: { kind: 'scenery', preset: `${p.value}:${side}` },
          })));
        branches.push({
          id: 'scenery:gatsby', label: 'Gatsby (Art Deco)', leaves: [
            ...SCENERY_SETS.map((s): Leaf => ({ id: `scenery:set:${s.value}`, label: s.label, color: info.color, choice: { kind: 'scenery', preset: `set:${s.value}` } })),
            ...leaves(true),
          ],
        });
        branches.push({ id: 'scenery:star', label: 'Spadająca gwiazda', leaves: leaves(false) });
      } else if (info.kind === 'banner') {
        // Plakaty (u557): 2 × 3 m z tunelami na rurki 35 mm — na statywach Gravity, podwieszony, rząd ze wspólnymi statywami.
        branches.push({
          id: 'banner', label: 'Plakaty 2 × 3 m', leaves: [
            { id: 'banner:stands', label: 'Plakat na statywach Gravity', color: info.color, choice: { kind: 'banner', preset: 'stands' } },
            { id: 'banner:hanging', label: 'Plakat podwieszony', color: info.color, choice: { kind: 'banner', preset: 'hanging' } },
            ...BANNER.rows.map((n): Leaf => ({
              id: `banner:row:${n}`, label: `Rząd ${n} plakatów (wspólne statywy)`, color: info.color, choice: { kind: 'banner', preset: `row:${n}` },
            })),
          ],
        });
      } else if (info.kind === 'decor') {
        for (const preset of DECOR_PRESETS) {
          loose.push({ id: `decor:${preset.id}`, label: preset.label, color: preset.color, choice: { kind: 'decor', preset: preset.id } });
        }
      } else {
        loose.push({ id: info.kind, label: info.label, color: info.color, choice: { kind: info.kind } });
      }
    }
    if (group.id === 'meble') loose.push({ id: 'tables', label: 'Rozstaw stoły…', color: '#d3bb73', action: 'tables' });
    // Statyw Gravity (u416) jest częścią urządzenia albo głośnika — z palety stawia na nim zaznaczone (u425).
    if (group.id === 'konstrukcje') loose.push({ id: 'stand', label: 'Statyw Gravity (pod zaznaczone urządzenie albo głośnik)', color: '#8d939a', action: 'stand' });
    // Grupa z jednym rodzajem sprzętu (np. Oświetlenie) — sprzęt od razu pod grupą.
    if (branches.length === 1 && !loose.length) return { id: group.id, label: group.label, branches: [{ ...branches[0], id: `${group.id}-all`, label: '' }] };
    if (loose.length) branches.push({ id: `${group.id}-loose`, label: '', leaves: loose });
    return { id: group.id, label: group.label, branches };
  })];
}

export default function VisualizationPalette({
  mode, header, catalog, blocks, disabled, onPick, onTables, onOther, onRenameBlock, onDeleteBlock, compositions, onNewComposition, onCompositionTables,
  onStand, onSearch,
}: {
  /** Tryb edytora: „Sala” — tylko elementy sali (słup, okno, drzwi), „Aranżacja” — wszystko poza nimi. */
  mode: 'room' | 'arrange';
  /** Nad paletą (tryb „Sala”: rysowanie obszarów). */
  header?: ReactNode;
  catalog: SceneCatalogItem[];
  /** Biblioteka grup (`null` — bez migracji albo bez dostępu: sekcji nie ma). */
  blocks: SceneBlock[] | null;
  disabled: boolean;
  onPick: (choice: PaletteChoice) => void;
  onTables: () => void;
  /** „Inny sprzęt z magazynu…” albo sprzęt rodzaju z wyszukiwania (u452: `kind`, `query`). */
  onOther: (kind?: SceneKind, query?: string) => void;
  onRenameBlock: (block: SceneBlock) => void;
  onDeleteBlock: (block: SceneBlock) => void;
  /** Biblioteka kompozycji (`null` — bez migracji albo bez dostępu: sekcji nie ma). */
  compositions: DecorComposition[] | null;
  onNewComposition: () => void;
  onCompositionTables: (composition: DecorComposition) => void;
  /** „Statyw Gravity” — zaznaczone urządzenia i głośniki na statywie (u425). */
  onStand: () => void;
  /** Szukanie w całym magazynie (u425): sprzęt bez wpisu „Wizualizacja” (od 2 znaków). */
  onSearch: (query: string) => Promise<SceneCatalogItem[]>;
}) {
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<{ query: string; items: SceneCatalogItem[] } | null>(null);
  const [open, setOpen] = useState<Record<string, boolean>>({ library: true, compositions: true, scena: true, meble: true });
  const tree = useMemo(() => {
    const all = buildTree(catalog, blocks ?? [], compositions).filter((g) => (mode === 'room' ? g.id === 'sala' : g.id !== 'sala'));
    return blocks ? all : all.filter((g) => g.id !== 'library');
  }, [catalog, blocks, compositions, mode]);
  const q = query.trim().toLowerCase();
  // Szukanie w magazynie (u425): po chwili od ostatniego znaku; sprzęt z wpisem „Wizualizacja” jest już w drzewie.
  useEffect(() => {
    if (mode === 'room' || q.length < 2) return;
    let alive = true;
    const timer = window.setTimeout(() => {
      void onSearch(q).then((items) => { if (alive) setFound({ query: q, items }); });
    }, 300);
    return () => { alive = false; window.clearTimeout(timer); };
  }, [q, mode, onSearch]);
  const warehouse = useMemo((): Group | null => {
    if (!found || found.query !== q || q.length < 2) return null;
    const known = new Set(catalog.map((c) => c.equipmentId));
    const leaves = found.items.filter((item) => !known.has(item.equipmentId)).map((item): Leaf => ({
      id: `warehouse:${item.equipmentId}`, label: item.catalog.name, color: '#7c8796',
      choice: { kind: item.kind, equipmentId: item.equipmentId, entry: item },
    }));
    return leaves.length ? { id: 'warehouse', label: 'Z magazynu — bez wpisu „Wizualizacja” (prostopadłościan z wymiarów)', branches: [{ id: 'warehouse', label: '', leaves }] } : null;
  }, [found, q, catalog]);
  const filtered = useMemo(() => (q
    ? tree.map((g) => ({
      ...g,
      branches: g.branches.map((b) => ({
        ...b, leaves: b.leaves.filter((l) => !l.disabled && `${b.label} ${l.label} ${l.detail ?? ''} ${l.full ?? ''}`.toLowerCase().includes(q)),
      }))
        .filter((b) => b.leaves.length),
    })).filter((g) => g.branches.length)
    : tree), [tree, q]);

  const run = (leaf: Leaf) => {
    if (disabled || leaf.disabled) return;
    if (leaf.action === 'tables') onTables();
    else if (leaf.action === 'other') onOther(leaf.other?.kind, leaf.other?.query);
    else if (leaf.action === 'composition') onNewComposition();
    else if (leaf.action === 'stand') onStand();
    else if (leaf.choice) onPick(leaf.choice);
  };

  const leafButton = (leaf: Leaf, indent: string) => (leaf.composition ? (
    <div key={leaf.id} className="group/block flex items-center">
      {plainLeaf(leaf, indent)}
      <span className="hidden shrink-0 items-center group-hover/block:flex">
        <VisualizationHint title="Na stoły" text="Kompozycja na środku zaznaczonych stołów, a bez zaznaczonych — na wszystkich. Kompozycja stojąca już na stole jest zastępowana.">
          <button type="button" aria-label="Na stoły" disabled={disabled} className="p-1 text-[#e5e4e2]/50 hover:text-[#d3bb73]" onClick={() => onCompositionTables(leaf.composition!)}>
            <LayoutGrid className="h-3.5 w-3.5" />
          </button>
        </VisualizationHint>
      </span>
    </div>
  ) : leaf.block ? (
    <div key={leaf.id} className="group/block flex items-center">
      {plainLeaf(leaf, indent)}
      {leaf.block.canEdit && (
        <span className="hidden shrink-0 items-center group-hover/block:flex">
          <VisualizationHint title="Zmień nazwę" text="Nazwa grupy w palecie „Zapisane grupy”.">
            <button type="button" aria-label="Zmień nazwę" className="p-1 text-[#e5e4e2]/50 hover:text-[#d3bb73]" onClick={() => onRenameBlock(leaf.block!)}>
              <Pencil className="h-3.5 w-3.5" />
            </button>
          </VisualizationHint>
          <VisualizationHint title="Usuń z biblioteki" text="Grupa zniknie z palety; wizualizacje, w których ją wstawiono, się nie zmienią.">
            <button type="button" aria-label="Usuń z biblioteki" className="p-1 text-[#e5e4e2]/50 hover:text-red-300" onClick={() => onDeleteBlock(leaf.block!)}>
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </VisualizationHint>
        </span>
      )}
    </div>
  ) : plainLeaf(leaf, indent));

  const plainLeaf = (leaf: Leaf, indent: string) => (
    <button key={leaf.id} type="button" disabled={disabled || leaf.disabled}
      draggable={!disabled && !leaf.disabled && !!leaf.choice}
      onDragStart={(e) => {
        if (!leaf.choice) return;
        e.dataTransfer.setData(PALETTE_MIME, JSON.stringify(leaf.choice));
        e.dataTransfer.effectAllowed = 'copy';
      }}
      onClick={() => run(leaf)}
      title={leaf.block
        ? `${leaf.block.summary ?? `${leaf.block.count} el.`}${leaf.block.author ? ` · ${leaf.block.author}` : ''} — kliknij: w środku widoku, przeciągnij na scenę: w wybranym miejscu`
        : leaf.composition ? `${leaf.composition.summary} — kliknij: w środku widoku, przeciągnij na stół: na nim`
        : leaf.choice ? `${leaf.full ? `${leaf.full}. ` : ''}Kliknij — w środku widoku; przeciągnij na scenę — w wybranym miejscu` : undefined}
      className={`flex w-full min-w-0 items-center gap-2 rounded-md py-1 pr-2 text-left text-sm ${indent} ${leaf.disabled ? 'text-[#e5e4e2]/35' : 'text-[#e5e4e2] hover:bg-[#d3bb73]/10'} ${leaf.action ? 'text-[#d3bb73]' : ''} disabled:cursor-default`}>
      {leaf.action === 'tables' ? <LayoutGrid className="h-3.5 w-3.5 shrink-0" />
        : leaf.action === 'composition' ? <Plus className="h-3.5 w-3.5 shrink-0" />
        : leaf.composition ? <Sparkles className="h-3.5 w-3.5 shrink-0 text-[#d3bb73]" />
        : leaf.block ? <Library className="h-3.5 w-3.5 shrink-0 text-[#d3bb73]" />
        : <span className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ background: leaf.color }} />}
      <span className="truncate">{leaf.label}</span>
      {leaf.detail && <span className="shrink-0 text-xs text-[#e5e4e2]/45">{leaf.detail}</span>}
    </button>
  );

  return (
    <div className="flex h-full flex-col gap-2">
      {header}
      <h3 className="font-atom text-sm uppercase text-[#d3bb73]">{mode === 'room' ? 'Elementy sali' : 'Dodaj'}</h3>
      <div className="relative">
        <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-[#e5e4e2]/40" />
        <input className={`${inputClass} py-1.5 pl-8 text-xs`} placeholder={mode === 'room' ? 'Szukaj elementu…' : 'Szukaj w palecie i w całym magazynie…'}
          value={query} onChange={(e) => setQuery(e.target.value)} />
      </div>
      <div className="min-h-0 flex-1 space-y-0.5 overflow-y-auto">
        {[...filtered, ...(warehouse ? [warehouse] : [])].map((group) => {
          const expanded = !!q || mode === 'room' || !!open[group.id];
          return (
            <div key={group.id}>
              <button type="button" onClick={() => setOpen((o) => ({ ...o, [group.id]: !o[group.id] }))}
                className="flex w-full items-center gap-1 rounded-md px-1 py-1 text-left text-xs font-medium uppercase tracking-wide text-[#e5e4e2]/70 hover:text-[#e5e4e2]">
                <ChevronRight className={`h-3.5 w-3.5 shrink-0 transition-transform ${expanded ? 'rotate-90' : ''}`} />{group.label}
              </button>
              {expanded && group.branches.map((branch) => (branch.label ? (
                <details key={branch.id} open={!!q || (branch.leaves.length <= 6 && branch.leaves.some((l) => !l.disabled))} className="group">
                  <summary className="flex cursor-pointer list-none items-center gap-1 rounded-md py-1 pl-5 text-sm text-[#e5e4e2]/90 hover:bg-[#d3bb73]/5">
                    <ChevronRight className="h-3 w-3 shrink-0 transition-transform group-open:rotate-90" />{branch.label}
                    <span className="ml-auto pr-2 text-xs text-[#e5e4e2]/40">{branch.leaves.filter((l) => !l.disabled).length}</span>
                  </summary>
                  {branch.leaves.map((leaf) => leafButton(leaf, 'pl-9'))}
                </details>
              ) : (
                <div key={branch.id}>{branch.leaves.map((leaf) => leafButton(leaf, 'pl-5'))}</div>
              )))}
            </div>
          );
        })}
        {!filtered.length && !warehouse && (
          <p className="px-2 py-4 text-center text-xs text-[#e5e4e2]/50">
            Nic nie pasuje do „{query}”{q.length >= 2 && mode !== 'room' ? ' — także w magazynie (sprzęt z wymiarami na karcie)' : ''}.
          </p>
        )}
        {!q && mode !== 'room' && (
          <p className="px-2 pt-2 text-[11px] text-[#e5e4e2]/40">Brakuje sprzętu? Wpisz nazwę — szukanie obejmuje cały magazyn (sprzęt bez wpisu „Wizualizacja” stanie jako prostopadłościan z wymiarów karty).</p>
        )}
      </div>
    </div>
  );
}
