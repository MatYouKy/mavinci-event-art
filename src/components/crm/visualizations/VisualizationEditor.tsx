'use client';

import Image from 'next/image';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import Link from 'next/link';
import {
  AlertTriangle, AlignHorizontalJustifyCenter, AlignHorizontalJustifyEnd, AlignHorizontalJustifyStart, AlignVerticalJustifyCenter,
  AlignVerticalJustifyEnd, AlignVerticalJustifyStart, ArrowDown, ArrowLeft, ArrowLeftRight, ArrowRight, ArrowUp, BookmarkPlus, CheckCircle2, Circle,
  CircleDashed, Copy, Crosshair, Download, FlipHorizontal2, Group, Layers, LayoutGrid, Link2, MapPin, Maximize2, Minus, MousePointerClick, Plug, PlugZap,
  Plus, Redo2, RefreshCw, Repeat, ChevronDown, ChevronUp, ChevronsDown, ChevronsUp, Film, ImageMinus, ImagePlus, Lock, Ruler, RotateCcw, RotateCw, Save,
  Search, Send, Sparkles, Square, Trash2, Undo2, Ungroup, Unlock,
  Monitor, Radio, Unlink, UserRound, X,
} from 'lucide-react';
import { Modal } from '@/components/UI/Modal';
import { useSnackbar } from '@/contexts/SnackbarContext';
import { useGlobalLoader } from '@/contexts/GlobalLoaderContext';
import { useDialog } from '@/contexts/DialogContext';
import {
  AUDIENCE_KINDS, CHAIR_ZONE_M, CLEARANCE_DEFAULT_M, CLEARANCE_LIMITS, DECOR_SHAPES, DEFAULT_ROOM, DISH_SHAPES, fixtureMounts, withFixtureMount, sceneCeiling,
  LOCKED_HEIGHT_KINDS, PASSAGE_KINDS, ROOM_LIMITS, SCENE_NUMBER_PARAMS, STACKABLE_KINDS, VISUALIZATION_SCENE_FORMAT,
  ROOM_KINDS, VISUALIZATION_SCENE_VERSION, WALL_KINDS, checkSceneRoom, checkSceneShapes, itemPassage, newCompositionItem, newSceneItem, normalizeDegrees,
  roomBaseBounds, roomPolygon, roomWallSegments, sceneEquipmentCounts, sceneItemTop, sceneKindInfo, sceneSeats,
  speakerCabinets, speakerDelayText, speakerRearPatch, speakerStack, withSpeakerCabinets, type SpeakerCabinet,
  SPEAKER_POLE_LIMITS, movePoleRiders, speakerPole, speakerStackTop, placeOnPole, poleRiderChoices, poleRiderValue, poleRiders,
  STAGE_STAIRS_SIDES, addStageStairs, stageHeightOf, stageStairsEntry, type StageStairsSide, MIRROR_BALL_LIMITS, mirrorBallDiameter, mirrorBallMotorOf,
  type PoleRiderChoice,
  fixSpeakerStacks, speakerStackOf, speakerStacks, SPEAKER_LAYS, speakerCanLie, speakerLaid,
  GRAPHIC_MAX_PX, canHaveGraphic, itemGraphic, itemReferenceDistance, referenceFromWalls, referenceNormal,
  referenceAngle, referenceFlipped, referenceLength, referenceRotated, referenceScaled, referenceShifted, referenceThrough,
  VIDEO_KINDS, VIDEO_MAX_BYTES, VIDEO_POSTER_S, isScreenProp, itemSpan, itemVideo, screenLevel, withScreenLevel, withoutGraphic,
  itemMirror, mainScreen, syncScreenMirrors,
  FLOOR_SAMPLE_MAX_PX, STAGE_COVERS, STAGE_COVER_SIDES, STAGE_DECK_LAYOUTS, STAGE_TOP_COVERS, itemFloor, stageCover, stageCoverColor, stageCoverSides,
  stageDeckLayout, stageDeckTurn, stageDecks, withItemFloor, type StageDeckLayout,
  stageTopColor, stageTopCover, withItemDmx,
  TOWER_CORNER_BASE, TOWER_LIMITS, TRUSS_LINE_LIMITS, isTrussTower, linkAnchor, trussLine, trussSegmentFromCard, trussTower, trussTowerBounds,
  trussTowerHeight, trussTowerParts, trussTowerSide,
  TRUSS_HORIZON, TRUSS_HORIZON_SIDES,
  TRUSS_CORNER_KINDS, TRUSS_CORNER_PLANES, moveTrussUnit, trussCornerBounds, trussCornerFromCard, trussCornerFromPreset, trussCornerOf, trussCornerPlane,
  trussCornerPreset, trussLink,
  horizonColor, horizonFolds,
  type TrussTowerParts, tvLibrary, tvName, tvOf, tvStandCard, trussCornerLabel,
  type DmxPatch, type SceneAxis, type SceneCatalogEntry, type SceneCatalogItem, type SceneFloor, type SceneItem, type SceneKind, type SceneParamValue,
  type ScenePoint, type SceneReference, type SceneRoom,
} from '@/lib/CRM/visualizations/visualizationScene';
import {
  CLEARANCE_WALL, axisCoords, axisPoint, clearanceCheck, sceneAxis, speakerCoverage, stageFacesWall, stagePlacement, stageRoom, standingAreas,
  type Polygon,
} from '@/lib/CRM/visualizations/visualizationLayout';
import {
  POWER_RATINGS_400, powerCapacityW, powerLoad, powerPointLabel, type VisualizationPower,
} from '@/lib/CRM/visualizations/visualizationPower';
import {
  ALIGN_MODES, BLOCK_NAME_MAX, SCENE_DIRECTIONS, alignSelection, blockFromSelection, centerOnAxis, clickSelection, distributeSelection,
  duplicateInPlace, duplicateNearby, duplicateSelection, elementsLabel, flipStage, groupPath, groupSelection, groupTree, groupMembers, dissolve, liftableCount,
  mirrorSelection, moveSelection, nextGroupName, placeBlock, rotateSelection, selectionPlacement, selectionUnits, stageFlipText, ungroupSelection, usedGroupNames,
  type AlignMode, type CopyResult, type SceneBlock,
  type SceneDirection, type SceneGroupRow,
} from '@/lib/CRM/visualizations/visualizationGroups';
import { screenSpans, snapToWall, standSupport, surfaceTop, venueBounds } from '@/lib/CRM/visualizations/visualizationSolids';
import {
  standCardsOf, standCover, standHostOf, standGuests, standLink, standPoleLength, standPoleNote, standPoleOf, standShares, standSocketPoint,
  type StandCards, isMatrix,
} from '@/lib/CRM/visualizations/visualizationScene';
import { QSC_KS_SIDE } from '@/lib/CRM/visualizations/visualizationQsc';
import { decorBom, decorDimensionsText, decorTemplateInfo, type DecorConfig } from '@/lib/CRM/visualizations/visualizationDecor';
import {
  CHAIR_STYLES, CHARGER_LOOKS, CUTLERY_SETS, NAPKIN_FOLDS, PLATE_SETS, TABLEWARE_SEARCH, TABLE_CLOTHS, TABLE_DRESSING_KEYS, TABLE_WARE,
  WREATH_CANDLES, WREATH_STYLES,
  chargerFromCard, isChargerCard, isFluteCard, tableDressing, tableSeatCount, tableWarehouse,
} from '@/lib/CRM/visualizations/visualizationTableware';
import {
  LFC_STACK, LINA_GRID_ORIENTATIONS, LINA_GRID_TOP, LINA_SPLAYS, MEYER_GRID, MEYER_HARDWARE, formatSplays, linaBaseText, meyerAngleText, meyerHasGrid,
  meyerHardwareRef, meyerHardwareTilts, meyerModel, meyerRig, meyerSplayText, type MeyerRig,
} from '@/lib/CRM/visualizations/visualizationMeyer';
import { scopeLabel } from '@/lib/CRM/visualizations/visualizationEquipment';
import {
  FLOOR_ZONE_DEFAULT, ROOM_MAX_SHAPES, ROOM_SHAPE_ALIGNS, ROOM_SHAPE_COLORS, ROOM_SHAPE_LABELS, ROOM_SHAPE_LIMITS, ROOM_SHAPE_OPS, alignRoomShape,
  composeVenueRegion, newRoomShape, ringsBounds, venueBases,
  type RoomShapeAlign, type RoomShapeKind, type RoomShapeOp, type SceneRoomShape,
} from '@/lib/CRM/visualizations/visualizationRoomShapes';
import { cardClass, dangerButton, inputClass, primaryButton, secondaryButton } from '../social/socialUi';
import VisualizationAssignDialog from './VisualizationAssignDialog';
import VisualizationCanvas, { type CanvasView } from './VisualizationCanvas';
import VisualizationCreateDialog, { type VenueChoice } from './VisualizationCreateDialog';
import DecorComposer, { type DecorComposerResult } from './DecorComposer';
import MeyerArrayView, { type MeyerArrayFrame, type MeyerArrayRow } from './MeyerArrayView';
import SpeakerStackView from './SpeakerStackView';
import { FloorSurfaceEditor } from './FloorSurface';
import { DmxCard, FixtureDmxFields } from './VisualizationDmx';
import FixtureLightFields from './VisualizationLightFields';
import { GOBO_MAX_PX, checkSceneLighting, sceneLighting, type SceneLighting } from '@/lib/CRM/visualizations/visualizationLights';
import { dmxRows, freePatch, type DmxRow } from '@/lib/CRM/visualizations/visualizationDmx';
import {
  FURNITURE, FURNITURE_TYPES, SCREEN_STYLES, furnitureCardType, furnitureColor, furnitureOf, furnitureQuery, screenCardStyle,
  type FurnitureType, type ScreenStyle,
} from '@/lib/CRM/visualizations/visualizationFurniture';
import {
  PEOPLE, PERSON_BODIES, PERSON_ROLES, personHasAccent, personOf, personRoleLabel, type PersonBody, type PersonRole,
} from '@/lib/CRM/visualizations/visualizationPeople';
import { DANCERS, danceFloorFit, dancersLayout, dancersOf } from '@/lib/CRM/visualizations/visualizationDancers';
import {
  ATTRACTION, ATTRACTION_TYPES, LAMP_SIDES, attractionCardType, attractionColor, attractionLabel, attractionOf, attractionQuery,
  isAttractionDishCard, isAttractionLampCard, isGameTable, type AttractionType, type LampSide,
} from '@/lib/CRM/visualizations/visualizationAttractions';
import {
  SCENERY, SCENERY_PIECES, SCENERY_SIDES, sceneryClosest, sceneryFootprint, sceneryInfo, sceneryLabel, sceneryOf, sceneryPreset, scenerySet,
  scenerySideLabel, sceneryThicknessDefault, type SceneryPiece, type ScenerySide,
} from '@/lib/CRM/visualizations/visualizationScenery';
import {
  FALLING_STAR_CARD_KEYS, FALLING_STAR_PIECE, FALLING_STAR_SEARCH, fallingStarCardPatch, fallingStarCardsOf, type FallingStarCards,
} from '@/lib/CRM/visualizations/visualizationFallingStar';
import {
  DJ_GEARS, DJ_GEAR_SEARCH, GRAVITY_DESK, djDeskFromCard, djDeskOf, djGearCardPatch, djGearCardsOf, djGearChange, djGearMissing,
  djGearWarehouse, djTurntablesWidth, type DjGear, type DjGearCards,
} from '@/lib/CRM/visualizations/visualizationDjDesk';
import {
  BANNER_MOUNTS, bannerLink, bannerOf, bannerPoleLength, bannerRow, bannerRowPreset, bannerStandRange, bannerStands, type BannerMount,
} from '@/lib/CRM/visualizations/visualizationBanner';
import {
  ROLL_CASINGS, ROLL_FORMATS, ROLL_SCREEN, rollScreenLayout, rollScreenOf, type RollCasing, type RollFormat,
} from '@/lib/CRM/visualizations/visualizationRollScreen';
import {
  GRAVITY, GRAVITY_PLATE_TOP, GRAVITY_RANGE, MIRROR_BALL, STANCHION_POSTS, STANCHION_ROPES, TRUSS_BASES, TRUSS_PLATES, TRUSS_SEGMENTS, gravityPole,
  STAND_POLES, STAND_POLE_KINDS, STAND_SOCKETS, type StandPole, barUprightHeight, fixtureKind, fixtureMount, MATRIX_WALL, matrixWallOf,
  isMirrorBallCard, isStanchionCard, mirrorBallChainOf, mirrorBallHeight, stanchionOf, towerSegmentKey,
  type TrussBase, TRUSS, TV, TV_MOUNTS, TV_STANDS, TV_STAND_KEYS, isTvCard, isTvStandCard, tvCardInches, tvMountOf, tvStandModel, tvStandRange,
  type TvMount, type TvStandKey, djBoothLook,
} from '@/lib/CRM/visualizations/visualizationStructures';
import type { DecorData } from './DecorLibrary';
import VisualizationHint from './VisualizationHint';
import { useLightLive } from './useLightLive';
import { withLiveLooks } from '@/lib/CRM/visualizations/visualizationLive';
import VisualizationPalette, { type PaletteChoice } from './VisualizationPalette';
import VisualizationSceneList from './VisualizationSceneList';
import VisualizationSceneMenu, { type SceneMenuEntry } from './VisualizationSceneMenu';
import {
  VisualizationCallError, buildInBackground, errorText, eventLabel, offerLabel, visualizationGet, visualizationPost,
  type EventLink, type OfferLink, type PlanLines, type ScreenApproval, type VisualizationPayload, uploadVisualizationGraphic, uploadVisualizationVideo,
} from './visualizationsApi';
import { isVideoFile } from './videoCompress';
import ScreenLayoutDialog, { type ScreenLayoutResult } from './ScreenLayoutDialog';
import { screenGroupOf, uploadLongEdge, withScreenLayout, withSpanGaps } from '@/lib/CRM/visualizations/screenLayout';

/*
 * Edytor wizualizacji (CRM): scena w 3D (`VisualizationCanvas` — widoki 3D, Z góry, Przód, Bok) na rzucie obiektu z częściami
 * sal albo w sali z wymiarów, paleta elementów i sprzęt z katalogu wizualizatora, właściwości zaznaczonego elementu, zapis
 * przyciskiem „Zapisz” (Cmd/Ctrl+S; z wersją sceny — zapis z drugiego miejsca to pytanie, nie blokada edycji), pytanie
 * o niezapisane zmiany przy wyjściu, cofanie, rozstawianie stołów, przeliczenie w wizualizatorze (widoki, Capture, MAPP 3D),
 * „Wyślij do magazynu” i link dla klienta. Zaznaczenie wielu elementów (Cmd/Ctrl/Shift + klik), grupy (`visualizationGroups.ts`,
 * sekcja „Grupy”), menu pod prawym przyciskiem (wyrównanie, rozmieszczanie, powielanie). Skróty: Delete / Backspace — usuń
 * (z pytaniem), R / Shift+R — obróć o 15°, strzałki — przesuń o 10 cm (z Shift o 1 m), PageUp / PageDown — wyżej / niżej
 * o 10 cm, Cmd/Ctrl+D — powiel, Cmd/Ctrl+G — grupuj, Cmd/Ctrl+Shift+G — rozgrupuj, Cmd/Ctrl+A — zaznacz wszystko,
 * Cmd/Ctrl+Z — cofnij (elementy, kształt sali i obszary, nazwy grup), Cmd/Ctrl+Shift+Z — ponów, Cmd/Ctrl+S — zapisz.
 * Dwa tryby: „Sala” — kształt sali, obszary rysowane przeciąganiem (dodaj / odejmij / część wspólna,
 * `visualizationRoomShapes.ts`), elementy sali (słupy, okna, drzwi) i źródła prądu; „Aranżacja” — reszta sceny, sala
 * zablokowana. Nowa, pusta wizualizacja zaczyna w trybie „Sala”.
 */

type SceneSettings = {
  axis: SceneAxis | null; clearance: number | null; reference: SceneReference | null; floor: SceneFloor | null;
  /** Światła (u413): włączone, światło sali, dym — zapisane w scenie (domyślne — `null`). */
  lighting: SceneLighting | null;
};
/** Scena w edytorze jako tekst — porównanie z zapisaną (niezapisane zmiany; cofnięcie do zapisanego stanu — bez zmian). */
const sceneKey = (items: SceneItem[], room: SceneRoom | null, settings: SceneSettings, names: Record<string, string>, shapes: SceneRoomShape[]) =>
  JSON.stringify({ items, room, settings, names: usedGroupNames(items, names), shapes });
const LEAVE_MESSAGE = 'Wizualizacja ma niezapisane zmiany. Wyjść bez zapisywania?';
/** Wskazanie na widoku: punkt osi symetrii, miejsce źródła prądu z lokalizacji albo nowego źródła. */
type ScenePick = { kind: 'axis' } | { kind: 'reference' } | { kind: 'place'; key: string } | { kind: 'add'; voltage: 230 | 400; rating: number };
const kilowatts = (watts: number) => `${(Math.round(watts / 100) / 10).toLocaleString('pl-PL')} kW`;
const newId = () => (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now()}${Math.random()}`).replace(/-/g, '').slice(0, 16);
const metres = (v: number) => `${(Math.round(v * 100) / 100).toLocaleString('pl-PL')} m`;
/** Liczba metrów bez jednostki („1”, „1,5”). */
const metresShort = (v: number) => (Math.round(v * 100) / 100).toLocaleString('pl-PL');
const label = 'text-xs text-[#e5e4e2]/60';
/** Stan do cofania: elementy, sala bez rzutu (narożniki, łuki), obszary sali i nazwy grup. */
type EditorSnapshot = { items: SceneItem[]; room: SceneRoom | null; shapes: SceneRoomShape[]; names: Record<string, string> };
/** Tryb edytora: sala (kształt, obszary, elementy sali, źródła prądu) albo aranżacja (reszta sceny). */
type EditorMode = 'room' | 'arrange';
/** Karty stojaków pod telewizor z magazynu według stojaka (u460). */
type TvStandCards = Partial<Record<TvStandKey, SceneCatalogItem>>;
/** Karty atrakcji z magazynu (u477): stoły, koło, fotolustro i ścianka według rodzaju, lampa i czasza przy fotolustrze. */
type AttractionCards = { types: Partial<Record<AttractionType, SceneCatalogItem>>; lamp: SceneCatalogItem | null; dish: SceneCatalogItem | null };
/** Szukanie kart atrakcji w magazynie (u477). */
const ATTRACTION_SEARCH = ['ruletk', 'blackjack', 'poker', 'fotolustr', 'dmuchan', 'quadralite', 'czasza'];
/** Wybór pliku dla wspólnego obrazu zaznaczonych ekranów (u461) — zamiast id elementu. */
const SPAN_TARGET = '#span';
const isRoomKind = (kind: SceneKind) => ROOM_KINDS.includes(kind);
const MODES: { mode: EditorMode; label: string; hint: string }[] = [
  { mode: 'room', label: 'Sala', hint: 'Kształt sali, obszary (dodaj, odejmij, część wspólna), słupy, okna, drzwi i źródła prądu. Reszta sceny jest wtedy zablokowana.' },
  { mode: 'arrange', label: 'Aranżacja', hint: 'Scena, sprzęt, stoły, dekoracje i grupy. Sala (kształt, obszary, słupy, okna, drzwi, źródła prądu) jest wtedy zablokowana.' },
];

export default function VisualizationEditor({ id, onBack }: { id: string; onBack: () => void }) {
  const { showSnackbar } = useSnackbar();
  const { showLoader, hideLoader } = useGlobalLoader();
  const { showDialog, hideDialog, showConfirm } = useDialog();
  const [payload, setPayload] = useState<VisualizationPayload | null>(null);
  /** „Makieta ekranu” (u496): element, dla którego jest otwarta, i akceptacja materiału i skali przez klienta. */
  const [screenDialog, setScreenDialog] = useState<string | null>(null);
  const [screenApproval, setScreenApproval] = useState<ScreenApproval | null>(null);
  const [lines, setLines] = useState<PlanLines | null>(null);
  const [items, setItems] = useState<SceneItem[]>([]);
  const [catalog, setCatalog] = useState<Record<string, SceneCatalogItem>>({});
  const [fullCatalog, setFullCatalog] = useState<SceneCatalogItem[]>([]);
  /** Zaznaczone elementy (kliknięcie — cała najwyższa grupa; Cmd/Ctrl/Shift — dodaj). */
  const [selection, setSelection] = useState<string[]>([]);
  const selectedId = selection.length === 1 ? selection[0] : null;
  /** Nazwy grup (`scene.groupNames`) — zapisywane razem ze sceną. */
  const [groupNames, setGroupNames] = useState<Record<string, string>>({});
  const namesRef = useRef(groupNames);
  namesRef.current = groupNames;
  /** Menu pod prawym przyciskiem (punkt okna) i „Powiel…” (kopie zaznaczenia). */
  const [menuAt, setMenuAt] = useState<{ x: number; y: number } | null>(null);
  /** Skrzynia stosu wskazana w widoku (u437): kliknięcie — wiersz w panelu, prawy przycisk — też pozycje menu. */
  const [cabinetFocus, setCabinetFocus] = useState<{ id: string; index: number; seq: number } | null>(null);
  const [menuCabinet, setMenuCabinet] = useState<{ id: string; index: number } | null>(null);
  const [repeatOpen, setRepeatOpen] = useState(false);
  /** Biblioteka grup (`null` — bez migracji albo bez dostępu), zapis zaznaczenia / zmiana nazwy grupy z biblioteki. */
  const [blocks, setBlocks] = useState<SceneBlock[] | null>(null);
  const [canSaveBlocks, setCanSaveBlocks] = useState(false);
  const [blockDialog, setBlockDialog] = useState<{ mode: 'save'; name: string } | { mode: 'rename'; block: SceneBlock } | null>(null);
  /** Kompozycje dekoracji: biblioteka i sprzęt do kompozycji (`null` — bez migracji albo bez dostępu); konfigurator — nowa albo element. */
  const [decor, setDecor] = useState<DecorData | null>(null);
  const [composer, setComposer] = useState<{ itemId: string | null; at?: ScenePoint } | null>(null);
  /** Scena zapisana na serwerze (`sceneKey`) — punkt odniesienia niezapisanych zmian; `null` — jeszcze nie wczytana. */
  const [savedKey, setSavedKey] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [picker, setPicker] = useState<{ kind: SceneKind; replace?: string; query?: string } | null>(null);
  /** Podkładki pod talerz i kieliszki do szampana z magazynu (panel stołu, u402) — wczytywane przy pierwszym stole. */
  const [tableWare, setTableWare] = useState<TableWare | null>(null);
  /** Karty magazynu do wieży z kratownicy (u430): odcinki Quadro 290 i podstawy; `null` — jeszcze nie wczytane. */
  const [towerParts, setTowerParts] = useState<TrussTowerParts | null>(null);
  const towerPartsRef = useRef<TrussTowerParts | null>(null);
  const towerPartsLoad = useRef<Promise<TrussTowerParts> | null>(null);
  /** Karty stojaków pod telewizor z magazynu (u460): North Bayou AVA1500 i Neomounts M1950E; `null` — jeszcze nie wczytane. */
  const [tvStands, setTvStands] = useState<TvStandCards | null>(null);
  const tvStandsRef = useRef<TvStandCards | null>(null);
  const tvStandsLoad = useRef<Promise<TvStandCards> | null>(null);
  /** Karty statywu pod urządzeniem z magazynu (u529): płyta Gravity WB i sztyce; `null` — jeszcze nie wczytane. */
  const [standCards, setStandCards] = useState<StandCards | null>(null);
  const standCardsRef = useRef<StandCards | null>(null);
  const standCardsLoad = useRef<Promise<StandCards> | null>(null);
  const [attractionCards, setAttractionCards] = useState<AttractionCards | null>(null);
  const attractionCardsRef = useRef<AttractionCards | null>(null);
  const attractionCardsLoad = useRef<Promise<AttractionCards> | null>(null);
  /** Karty spadającej gwiazdy z magazynu (u558): gwiazda, ogon, podstawa albo cały dekor; `null` — jeszcze nie wczytane. */
  const [starCards, setStarCards] = useState<FallingStarCards | null>(null);
  const starCardsRef = useRef<FallingStarCards | null>(null);
  const starCardsLoad = useRef<Promise<FallingStarCards> | null>(null);
  /** Karty urządzeń na stole Gravity z magazynu (u560): kontroler, mikser, gramofon; `null` — jeszcze nie wczytane. */
  const [gearCards, setGearCards] = useState<DjGearCards | null>(null);
  const gearCardsRef = useRef<DjGearCards | null>(null);
  const gearCardsLoad = useRef<Promise<DjGearCards> | null>(null);
  const [tablesOpen, setTablesOpen] = useState(false);
  const [venueOpen, setVenueOpen] = useState(false);
  /** Tryb edytora („Sala” / „Aranżacja”); pierwsze wczytanie: pusta scena — „Sala”. */
  const [mode, setMode] = useState<EditorMode>('arrange');
  const modeChosen = useRef(false);
  /** Rysowanie obszaru w trybie „Sala”: rodzaj (`null` — bez rysowania; przeciąganie po podłodze obraca widok) i działanie. */
  const [drawKind, setDrawKind] = useState<RoomShapeKind | null>(null);
  const [drawOp, setDrawOp] = useState<RoomShapeOp>('add');
  /** Obszary sali (dodane, odjęte, części wspólne) — zapisywane razem ze sceną. */
  const [shapes, setShapes] = useState<SceneRoomShape[]>([]);
  const shapesRef = useRef(shapes);
  shapesRef.current = shapes;
  const [linkOpen, setLinkOpen] = useState<'offer' | 'event' | 'send' | null>(null);
  const [assignOpen, setAssignOpen] = useState(false);
  const [name, setName] = useState('');
  /** Sala z wymiarów (bez rzutu obiektu) — zapisywana razem ze sceną. */
  const [room, setRoom] = useState<SceneRoom | null>(null);
  const roomRef = useRef<SceneRoom | null>(null);
  roomRef.current = room;
  /** Oś symetrii (ręczna — inaczej oś sceny) i przejście między stołami — zapisywane razem ze sceną. */
  const [settings, setSettings] = useState<SceneSettings>({ axis: null, clearance: null, reference: null, floor: null, lighting: null });
  /**
   * Światła na żywo z Mavinci LIVE (Light Desk, `visualizationLive.ts`): wygląd urządzeń tylko w widoku — bez zapisu w scenie;
   * w tym czasie scena jest tylko do podglądu (przesunięcie zapisałoby światła z konsoli).
   */
  const [liveOn, setLiveOn] = useState(false);
  const live = useLightLive(id, liveOn);
  const shownItems = useMemo(() => (liveOn ? withLiveLooks(items, live.looks) : items), [liveOn, items, live.looks]);
  /** Grafiki na ekranach: ścieżka (`params.image`) → podpisany adres podglądu (u398). */
  const [graphicUrls, setGraphicUrls] = useState<Record<string, string>>({});
  /** Wybór pliku grafiki dla elementu (ukryte pole pliku). */
  const graphicInput = useRef<HTMLInputElement>(null);
  const graphicTarget = useRef<string | null>(null);
  /** Wybór pliku wideo MP4 dla ekranu (u422). */
  const videoInput = useRef<HTMLInputElement>(null);
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  /** Wskazanie na widoku — następne kliknięcie w scenie ustawia punkt osi albo miejsce źródła prądu. */
  const [scenePick, setScenePick] = useState<ScenePick | null>(null);
  /** Zaznaczona linia odniesienia na widoku (u541) — panel linii nad widokiem; zaznaczenie elementu ją odznacza. */
  const [referenceSelected, setReferenceSelected] = useState(false);
  /** Źródła prądu z lokalizacji (zapis w lokalizacji, poza sceną). */
  const [power, setPower] = useState<VisualizationPower | null>(null);
  const [addRating, setAddRating] = useState(32);
  const revision = useRef(0);
  const undo = useRef<EditorSnapshot[]>([]);
  const redo = useRef<EditorSnapshot[]>([]);
  const latest = useRef<SceneItem[]>([]);
  const savingRef = useRef(false);
  const savedKeyRef = useRef<string | null>(null);
  const dirtyRef = useRef(false);
  /** Wyjście potwierdzone — bez pytania przy opuszczaniu strony. */
  const leavingRef = useRef(false);
  const viewRef = useRef<CanvasView | null>(null);
  latest.current = items;
  savedKeyRef.current = savedKey;
  const currentKey = useMemo(() => sceneKey(items, room, settings, groupNames, shapes), [items, room, settings, groupNames, shapes]);
  const dirty = savedKey !== null && currentKey !== savedKey;
  dirtyRef.current = dirty;

  /**
   * Szczegóły z serwera; `keepItems` — scena w edytorze zostaje (zmiana nazwy, powiązania, przeliczenie). Bez niezapisanych
   * zmian bierze scenę zapisaną w międzyczasie gdzie indziej; z nimi zostaje wersja, od której zaczęła się edycja (zapis na
   * niej pokaże konflikt zamiast po cichu zastąpić cudze zmiany).
   */
  const load = useCallback(async (keepItems = false) => {
    try {
      const data = (await visualizationGet('get', { id })) as VisualizationPayload;
      const replace = !keepItems || (!dirtyRef.current && data.visualization.revision !== revision.current);
      setPayload(data);
      setScreenApproval(data.visualization.screenApproval ?? null);
      setName(data.visualization.name);
      // Grafiki i wideo (u422) — w jednym słowniku ścieżka → adres (ścieżki się nie powtarzają: `grafika/…png`, `wideo/…mp4`).
      setGraphicUrls((current) => ({ ...current, ...(data.visualization.graphics ?? {}), ...(data.visualization.videos ?? {}) }));
      setCatalog((current) => ({ ...current, ...data.catalog }));
      setPower(data.power ?? null);
      if (replace) {
        const scene = data.visualization.scene;
        // Bez rzutu i bez zapisanej sali (starsze wizualizacje) — sala domyślna do poprawienia.
        const nextRoom = scene.room ?? (data.plan ? null : { ...DEFAULT_ROOM });
        const nextSettings: SceneSettings = {
          axis: scene.axis ?? null, clearance: scene.clearance ?? null, reference: scene.reference ?? null, floor: scene.floor ?? null,
          lighting: scene.lighting ?? null,
        };
        const nextNames = scene.groupNames ?? {};
        const nextShapes = scene.shapes ?? [];
        revision.current = data.visualization.revision;
        // Subwoofer na statywie (albo podwieszony bez olinowania) ze starszej sceny (u440): na podłogę — zmiana do zapisania.
        const fixed = data.visualization.canEdit
          ? fixSpeakerStacks(scene.items, (i) => (i.equipmentId ? data.catalog?.[i.equipmentId]?.catalog ?? null : null))
          : { items: scene.items, names: [] };
        if (fixed.names.length) {
          showSnackbar(`Subwoofer nie stoi na statywie: ${fixed.names.join(', ')} — przestawione na podłogę. Zapisz wizualizację.`, 'info');
        }
        // Telewizory powielające ekran główny (u467) — obraz jak na nim teraz (np. po zmianie w starszej wersji aplikacji).
        setItems(syncScreenMirrors(fixed.items));
        setRoom(nextRoom);
        setSettings(nextSettings);
        setGroupNames(nextNames);
        setShapes(nextShapes);
        setSavedKey(sceneKey(scene.items, nextRoom, nextSettings, nextNames, nextShapes));
        setSelection((current) => current.filter((id) => scene.items.some((i) => i.id === id)));
        undo.current = [];
        redo.current = [];
        if (!modeChosen.current) {
          modeChosen.current = true;
          setMode(scene.items.length ? 'arrange' : 'room');
        }
      }
      if (data.plan?.lines) {
        fetch(data.plan.lines).then((r) => (r.ok ? r.json() : null)).then((json) => setLines(json)).catch(() => setLines(null));
      } else {
        setLines(null);
      }
    } catch (error) {
      showSnackbar(errorText(error, 'Nie udało się wczytać wizualizacji.'), 'error');
    }
  }, [id, showSnackbar]);

  /** Biblioteka grup i wpisy katalogu dla sprzętu w niej (bez migracji — bez sekcji „Zapisane grupy”). */
  const loadBlocks = useCallback(async () => {
    try {
      const data = await visualizationGet('blocks');
      if (data.unavailable) { setBlocks(null); setCanSaveBlocks(false); return; }
      setCatalog((current) => ({ ...(data.catalog || {}), ...current }));
      setBlocks(data.blocks || []);
      setCanSaveBlocks(!!data.canCreate);
    } catch {
      setBlocks(null);
      setCanSaveBlocks(false);
    }
  }, []);

  /** Kompozycje dekoracji i wpisy katalogu dla ich sprzętu (zapotrzebowanie: wazony, pióra). */
  const loadDecor = useCallback(async () => {
    try {
      const data = await visualizationGet('decor') as DecorData;
      if (data.unavailable) { setDecor(null); return; }
      setCatalog((current) => ({ ...(data.catalog || {}), ...current }));
      setDecor(data);
    } catch {
      setDecor(null);
    }
  }, []);

  useEffect(() => {
    load();
    visualizationGet('catalog').then((data) => setFullCatalog(data.items || [])).catch(() => setFullCatalog([]));
    loadBlocks();
    loadDecor();
  }, [load, loadBlocks, loadDecor]);

  const canEdit = !!payload?.visualization.canEdit;
  const viz = payload?.visualization;
  const plan = payload?.plan ?? null;
  const stage = items.find((i) => i.kind === 'stage');
  const stageHeight = stage ? Number(stage.params.height) || 0 : 0;

  // MARK: Widoki zawsze aktualne (u395)

  /**
   * Przeliczenie w tle (widoki, rzut, pliki Capture i MAPP 3D, link dla klienta) 1,5 s po zapisie i przy otwarciu
   * nieaktualnej wizualizacji: jedno naraz, zapis w trakcie — jeszcze raz po zakończeniu. Tylko z prawem zmiany.
   */
  const background = useRef<{ running: boolean; again: boolean; timer: number | null }>({ running: false, again: false, timer: null });
  const [refreshing, setRefreshing] = useState(false);
  /** Ostatnie przeliczenie się nie udało (powód z wizualizatora) — widoki, pliki i link są ze starszego przeliczenia (u405). */
  const [buildError, setBuildError] = useState<string | null>(null);
  const refreshViews = useCallback(async () => {
    const state = background.current;
    if (state.running) { state.again = true; return; }
    state.running = true;
    setRefreshing(true);
    try {
      do {
        state.again = false;
        await buildInBackground(id);
      } while (state.again);
      setBuildError(null);
      await load(true);
    } catch (error) {
      const text = errorText(error, 'Nie udało się odświeżyć widoków — użyj „Przelicz”.');
      setBuildError(text);
      showSnackbar(text, 'warning');
    } finally {
      state.running = false;
      setRefreshing(false);
    }
  }, [id, load, showSnackbar]);
  const scheduleRefresh = useCallback(() => {
    const state = background.current;
    if (state.timer !== null) window.clearTimeout(state.timer);
    state.timer = window.setTimeout(() => { state.timer = null; void refreshViews(); }, 1500);
  }, [refreshViews]);
  useEffect(() => {
    const state = background.current;
    return () => { if (state.timer !== null) window.clearTimeout(state.timer); };
  }, []);
  // Otwarta wizualizacja z nieaktualnymi widokami (zapisana gdzie indziej, starsze przeliczenie) — przeliczenie w tle.
  const openedChecked = useRef(false);
  useEffect(() => {
    if (openedChecked.current || !payload) return;
    openedChecked.current = true;
    const opened = payload.visualization;
    if (opened.canEdit && !opened.upToDate && opened.scene.items.length) scheduleRefresh();
  }, [payload, scheduleRefresh]);

  // MARK: Zapis

  /** Scena do zapisu: elementy, sala bez rzutu, oś, przejście, nazwy grup i obszary sali. */
  const sceneDoc = (
    sceneItems: SceneItem[], sceneRoom: SceneRoom | null, sceneSettings: SceneSettings, names: Record<string, string>, sceneShapes: SceneRoomShape[],
  ) => {
    const used = usedGroupNames(sceneItems, names);
    return {
      format: VISUALIZATION_SCENE_FORMAT, version: VISUALIZATION_SCENE_VERSION, items: sceneItems, ...(sceneRoom ? { room: sceneRoom } : {}),
      ...(sceneSettings.axis ? { axis: sceneSettings.axis } : {}),
      ...(sceneSettings.reference ? { reference: sceneSettings.reference } : {}),
      ...(sceneSettings.floor ? { floor: sceneSettings.floor } : {}),
      ...(sceneSettings.clearance != null ? { clearance: sceneSettings.clearance } : {}),
      ...(sceneSettings.lighting ? { lighting: sceneSettings.lighting } : {}),
      ...(Object.keys(used).length ? { groupNames: used } : {}),
      ...(sceneShapes.length ? { shapes: sceneShapes } : {}),
    };
  };

  /**
   * Zapis sceny („Zapisz”, Cmd/Ctrl+S) z wersją, od której zaczęła się edycja. `true` — zapisane albo nie było czego zapisywać.
   * Wersja zapisana w międzyczasie gdzie indziej — pytanie: moja wersja albo zapisana.
   */
  const save = async (): Promise<boolean> => {
    if (savingRef.current) return false;
    const snapshot = {
      items: latest.current, room: roomRef.current, settings: settingsRef.current, names: namesRef.current, shapes: shapesRef.current,
    };
    const key = sceneKey(snapshot.items, snapshot.room, snapshot.settings, snapshot.names, snapshot.shapes);
    if (key === savedKeyRef.current) return true;
    savingRef.current = true;
    setSaving(true);
    showLoader('Zapisuję wizualizację', 'Proszę chwilę poczekać...');
    try {
      const reply = await visualizationPost('update', {
        id, revision: revision.current, scene: sceneDoc(snapshot.items, snapshot.room, snapshot.settings, snapshot.names, snapshot.shapes),
      });
      revision.current = reply.revision;
      // Akceptacja ekranu przez klienta wobec zapisanej sceny (u496): zmiana ekranu po akceptacji — klient akceptuje od nowa.
      if (reply.screenApproval !== undefined) setScreenApproval(reply.screenApproval ?? null);
      setSavedKey(key);
      showSnackbar('Wizualizacja zapisana', 'success');
      if (snapshot.items.length) scheduleRefresh();
      return true;
    } catch (error) {
      if (error instanceof VisualizationCallError && error.status === 409) askConflict();
      else showSnackbar(errorText(error, 'Nie udało się zapisać wizualizacji.'), 'error');
      return false;
    } finally {
      savingRef.current = false;
      setSaving(false);
      hideLoader();
    }
  };

  /** „Zapisz” / Cmd+S: najpierw kończy edycję pola (wpisana wartość trafia do sceny), potem zapis. */
  const requestSave = () => {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    window.setTimeout(() => { void save(); }, 0);
  };

  /** Konflikt: moja scena na aktualnej wersji z serwera (zmiany z drugiego miejsca zostaną zastąpione). */
  const overwrite = async () => {
    try {
      const data = (await visualizationGet('get', { id })) as VisualizationPayload;
      revision.current = data.visualization.revision;
    } catch (error) {
      showSnackbar(errorText(error, 'Nie udało się pobrać aktualnej wersji.'), 'error');
      return;
    }
    await save();
  };

  const askConflict = () => showDialog({
    title: 'Ktoś zapisał tę wizualizację w międzyczasie',
    message: 'Zapis z drugiego okna albo z aplikacji na Macu. „Zapisz moją wersję” zastąpi tamte zmiany, „Wczytaj zapisaną wersję” porzuci Twoje. Anuluj — edytujesz dalej, zapiszesz później.',
    type: 'warning',
    buttons: [
      { label: 'Anuluj', variant: 'secondary', onClick: hideDialog },
      { label: 'Wczytaj zapisaną wersję', variant: 'danger', onClick: () => { hideDialog(); void load(); } },
      { label: 'Zapisz moją wersję', variant: 'primary', onClick: () => { hideDialog(); void overwrite(); } },
    ],
  });

  /** Powrót do listy: niezapisane zmiany — pytanie „Zapisać zmiany?” (Zapisz / Nie zapisuj / Anuluj). */
  const leave = () => {
    if (!dirtyRef.current) { onBack(); return; }
    showDialog({
      title: `Zapisać zmiany w wizualizacji „${payload?.visualization.name ?? ''}”?`,
      message: 'Wizualizacja ma niezapisane zmiany. Jeśli nie zapiszesz, zmiany zostaną utracone.',
      type: 'confirm',
      buttons: [
        { label: 'Anuluj', variant: 'secondary', onClick: hideDialog },
        { label: 'Nie zapisuj', variant: 'danger', onClick: () => { hideDialog(); leavingRef.current = true; onBack(); } },
        { label: 'Zapisz', variant: 'primary', onClick: () => { hideDialog(); void save().then((ok) => { if (ok) { leavingRef.current = true; onBack(); } }); } },
      ],
    });
  };

  // Zamknięcie karty / odświeżenie strony i odnośniki w aplikacji (menu, karta lokalizacji) z niezapisanymi zmianami — pytanie.
  useEffect(() => {
    const beforeUnload = (event: BeforeUnloadEvent) => {
      if (!dirtyRef.current || leavingRef.current) return;
      event.preventDefault();
      event.returnValue = '';
    };
    const beforeNavigation = (event: MouseEvent) => {
      if (!dirtyRef.current || leavingRef.current || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      if (!(event.target instanceof Element)) return;
      const anchor = event.target.closest('a[href]');
      if (!anchor || anchor.getAttribute('target') === '_blank' || anchor.hasAttribute('download')) return;
      const url = new URL(anchor.getAttribute('href') || '', window.location.href);
      if (url.origin !== window.location.origin) return;
      if (url.pathname === window.location.pathname && url.search === window.location.search) return;
      if (!window.confirm(LEAVE_MESSAGE)) { event.preventDefault(); event.stopPropagation(); return; }
      leavingRef.current = true;
    };
    window.addEventListener('beforeunload', beforeUnload);
    document.addEventListener('click', beforeNavigation, true);
    return () => { window.removeEventListener('beforeunload', beforeUnload); document.removeEventListener('click', beforeNavigation, true); };
  }, []);

  const changeSettings = (patch: Partial<SceneSettings>) => {
    setSettings((current) => ({ ...current, ...patch }));
  };

  /** Stan przed zmianą (do cofania). */
  const snapshot = (): EditorSnapshot => ({ items: latest.current, room: roomRef.current, shapes: shapesRef.current, names: namesRef.current });
  const record = (before: EditorSnapshot) => {
    undo.current.push(before);
    if (undo.current.length > 100) undo.current.shift();
    redo.current = [];
  };
  const restore = (state: EditorSnapshot) => {
    setItems(state.items);
    setRoom(state.room);
    setShapes(state.shapes);
    setGroupNames(state.names);
  };

  const apply = useCallback((next: SceneItem[], commit = true) => {
    if (commit) {
      undo.current.push({ items: latest.current, room: roomRef.current, shapes: shapesRef.current, names: namesRef.current });
      if (undo.current.length > 100) undo.current.shift();
      redo.current = [];
    }
    // Telewizory powielające ekran główny (u467) idą za każdą zmianą jego grafiki albo wideo.
    setItems(syncScreenMirrors(next));
  }, []);

  const dragBase = useRef<EditorSnapshot | null>(null);
  const onCanvasChange = (next: SceneItem[], commit: boolean) => {
    if (!commit) {
      if (!dragBase.current) dragBase.current = snapshot();
      setItems(syncScreenMirrors(next));
      return;
    }
    const base = dragBase.current ?? snapshot();
    dragBase.current = null;
    record(base);
    setItems(syncScreenMirrors(next));
  };

  const doUndo = () => {
    const prev = undo.current.pop();
    if (!prev) return;
    redo.current.push(snapshot());
    restore(prev);
  };
  const doRedo = () => {
    const next = redo.current.pop();
    if (!next) return;
    undo.current.push(snapshot());
    restore(next);
  };

  const update = (itemId: string, patch: Partial<SceneItem> | ((item: SceneItem) => SceneItem)) => {
    const before = latest.current;
    const after = before.map((item) => (item.id === itemId ? (typeof patch === 'function' ? patch(item) : { ...item, ...patch }) : item));
    // Sztyca w subwooferze (u438): głośnik na jej końcu idzie w górę i w dół razem z wierzchem sztycy.
    apply(movePoleRiders(before, after, itemId, catalogEntry));
  };

  // MARK: Światła (u413)

  /** Światło urządzeń (panel): nowe parametry — na żywo (suwak) albo z krokiem cofania (`commit`). */
  const changeLights = (params: Map<string, Record<string, SceneParamValue>>, commit: boolean) =>
    onCanvasChange(latest.current.map((item) => {
      const next = params.get(item.id);
      return next ? { ...item, params: next } : item;
    }), commit);
  /** Ustawienia świateł sceny (domyślne — bez zapisu w scenie). */
  const changeLighting = (next: SceneLighting) => changeSettings({ lighting: checkSceneLighting(next).lighting });
  const lightFields = (fixtures: SceneItem[]) => (fixtures.length ? (
    <FixtureLightFields fixtures={fixtures} entryOf={catalogEntry} canEdit={canEdit} onChange={changeLights}
      gobo={{ url: (path) => graphicUrls[path] ?? null, upload: uploadGobo }}
      lightsOn={sceneLighting(settings.lighting).on}
      onLightsOn={canEdit ? () => changeLighting({ ...sceneLighting(settings.lighting), on: true }) : null} />
  ) : null);

  // MARK: Grafika na ekranach (u398)

  /** Grafika z pliku na front elementu (ekran LED, telewizor, ścianka): przygotowanie, zapis na serwerze, `params.image`. */
  const placeGraphic = async (itemId: string, file: File) => {
    const target = latest.current.find((i) => i.id === itemId);
    if (!canEdit || !target) return;
    // Plik wideo (przeciągnięty na element albo wybrany) — wideo na ekranie (u422).
    if (isVideoFile(file)) { await placeVideo(itemId, file); return; }
    if (!canHaveGraphic(target)) { showSnackbar('Grafikę można dać na ekran LED, inny sprzęt (np. telewizor), ściankę albo plakat.', 'warning'); return; }
    showLoader('Wgrywam grafikę', 'Proszę chwilę poczekać...');
    try {
      const result = await uploadVisualizationGraphic(id, file, graphicLongEdge([itemId]));
      if (result.url) setGraphicUrls((current) => ({ ...current, [result.path]: result.url! }));
      // Nowa grafika zastępuje wideo na ekranie (i wspólny obraz ekranów — u461).
      update(itemId, (item) => ({ ...item, params: { ...withoutGraphic(item.params), image: result.path } }));
      showSnackbar(`Grafika na „${target.name}” — zapisz wizualizację.`, 'success');
    } catch (error) {
      showSnackbar(errorText(error, 'Nie udało się wgrać grafiki.'), 'error');
    } finally {
      hideLoader();
    }
  };
  const chooseGraphic = (itemId: string) => {
    graphicTarget.current = itemId;
    graphicInput.current?.click();
  };
  const removeGraphic = (itemId: string) => update(itemId, (item) => ({ ...item, params: withoutGraphic(item.params) }));
  /**
   * Dłuższy bok materiału przy wgrywaniu (u496): ekran LED z rozdzielczością kabinetu — rozdzielczość ekranu (albo wspólnego
   * obrazu zaznaczonych ekranów), 1920–3840 px; inne ekrany — 1920 px.
   */
  const graphicLongEdge = (ids: string[]) => Math.max(GRAPHIC_MAX_PX, uploadLongEdge(latest.current, ids, catalogEntry));
  /** „Makieta ekranu” → „Zapisz ułożenie” (u496): złożona grafika (i wideo) na wszystkich ekranach zestawu, jeden krok cofania. */
  const applyScreenLayout = (result: ScreenLayoutResult) => {
    const group = screenDialog ? screenGroupOf(latest.current, catalogEntry, screenDialog) : null;
    setScreenDialog(null);
    if (!group) return;
    if (Object.keys(result.urls).length) setGraphicUrls((current) => ({ ...current, ...result.urls }));
    const ids = new Set(group.panels.map((panel) => panel.id));
    apply(latest.current.map((item) => (ids.has(item.id) ? { ...item, params: withScreenLayout(item, result) } : item)));
    showSnackbar(result.layout ? 'Materiał ułożony na ekranie — zapisz wizualizację.' : 'Materiał wypełnia ekran jak bez ułożenia — zapisz wizualizację.', 'success');
  };

  // MARK: Wideo i jasność ekranów (u422)

  /**
   * Wideo na ekran LED albo telewizor: klatka jako grafika, plik prosto do magazynu, `params.video` i `params.image`. Duży plik
   * (MOV, 4K, powyżej 60 MB) — najpierw kompresja do MP4 1920 px z postępem w oknie (u494).
   */
  const placeVideo = async (itemId: string, file: File) => {
    const target = latest.current.find((i) => i.id === itemId);
    if (!canEdit || !target) return;
    if (!VIDEO_KINDS.includes(target.kind)) { showSnackbar('Wideo można dać na ekran LED albo inny sprzęt z ekranem (telewizor, monitor).', 'warning'); return; }
    showLoader('Wgrywam wideo', 'Przygotowuję film…');
    try {
      const result = await uploadVisualizationVideo(id, file, graphicLongEdge([itemId]), VIDEO_MAX_BYTES, VIDEO_POSTER_S, showLoader);
      setGraphicUrls((current) => ({
        ...current,
        ...(result.video.url ? { [result.video.path]: result.video.url } : {}),
        ...(result.poster.url ? { [result.poster.path]: result.poster.url } : {}),
      }));
      update(itemId, (item) => ({ ...item, params: { ...withoutGraphic(item.params), image: result.poster.path, video: result.video.path } }));
      showSnackbar(`Wideo na „${target.name}” — zapisz wizualizację.`, 'success');
    } catch (error) {
      showSnackbar(errorText(error, 'Nie udało się wgrać wideo.'), 'error');
    } finally {
      hideLoader();
    }
  };
  const chooseVideo = (itemId: string) => {
    graphicTarget.current = itemId;
    videoInput.current?.click();
  };
  /** Jasność ekranu — na żywo (suwak) albo z krokiem cofania (`commit`). */
  const changeScreenLevel = (itemId: string, level: number, commit: boolean) => {
    const item = latest.current.find((i) => i.id === itemId);
    if (item) changeLights(new Map([[itemId, withScreenLevel(item.params, level)]]), commit);
  };
  /** Telewizory i monitory w scenie (bez źródła) — „Powiel na telewizory”. */
  const screenProps = (exceptId: string) => latest.current.filter((i) => i.id !== exceptId && isScreenProp(i, catalogEntry(i)));
  /**
   * „Powiel na telewizory” (od u467 — powielenie): wszystkie telewizory i monitory pokazują to, co ten ekran LED, także po
   * zmianie jego grafiki albo wideo; jasność telewizorów jak ekranu (jeden krok cofania).
   */
  const copyToScreens = (sourceId: string) => {
    const source = latest.current.find((i) => i.id === sourceId);
    if (!source || !itemGraphic(source)) return;
    const targets = new Set(screenProps(sourceId).map((i) => i.id));
    if (!targets.size) { showSnackbar('W scenie nie ma telewizora, monitora ani ekranu zwijanego.', 'info'); return; }
    apply(latest.current.map((item) => (targets.has(item.id)
      ? { ...item, params: withScreenLevel({ ...withoutGraphic(item.params), mirror: source.id }, screenLevel(source)) } : item)));
    const n = targets.size;
    const shown = n === 1 ? 'ekran pokazuje' : screensWord(n) === 'ekrany' ? 'ekrany pokazują' : 'ekranów pokazuje';
    showSnackbar(`${n} ${shown} to, co „${source.name}” — zapisz wizualizację.`, 'success');
  };
  /** Ekran główny (u467): największy ekran LED w scenie. */
  const mainScreenOf = (list: SceneItem[]) => mainScreen(list, catalogEntry);
  /** „Powiel ekran główny” (u467): telewizor albo monitor pokazuje to, co ekran główny — także po zmianie jego grafiki albo wideo. */
  const mirrorMain = (itemId: string) => {
    const source = mainScreenOf(latest.current);
    if (!canEdit || !source || source.id === itemId) return;
    update(itemId, (item) => ({ ...item, params: { ...withoutGraphic(item.params), mirror: source.id } }));
  };
  /** Koniec powielania: obraz albo wideo zostaje na telewizorze jako jego własny. */
  const stopMirror = (itemId: string) => update(itemId, (item) => {
    const params = { ...item.params };
    delete params.mirror;
    return { ...item, params };
  });
  // MARK: Wspólny obraz na kilka ekranów (u461)

  /** Zaznaczone elementy z frontem na grafikę (ekrany LED, telewizory, ścianki) — wspólny obraz. */
  const spanTargets = () => latest.current.filter((i) => selection.includes(i.id) && canHaveGraphic(i));
  /**
   * Jeden obraz albo wideo na wszystkie zaznaczone ekrany (jak jedno źródło na procesorze LED): plik wgrany raz, na każdym
   * ekranie jego część (`screenSpans`). Klucz zestawu — zaznaczona grupa (albo nowy); wideo tylko na ekranach z wideo (LED,
   * telewizor), na pozostałych — klatka.
   */
  const placeSpan = async (file: File) => {
    const targets = spanTargets();
    if (!canEdit || targets.length < 2) return;
    const isVideo = isVideoFile(file);
    showLoader(isVideo ? 'Wgrywam wideo' : 'Wgrywam grafikę', isVideo ? 'Przygotowuję film…' : 'Proszę chwilę poczekać...');
    try {
      let image: string;
      let video: string | null = null;
      if (isVideo) {
        const result = await uploadVisualizationVideo(id, file, graphicLongEdge(targets.map((i) => i.id)), VIDEO_MAX_BYTES, VIDEO_POSTER_S, showLoader);
        setGraphicUrls((current) => ({
          ...current,
          ...(result.video.url ? { [result.video.path]: result.video.url } : {}),
          ...(result.poster.url ? { [result.poster.path]: result.poster.url } : {}),
        }));
        image = result.poster.path;
        video = result.video.path;
      } else {
        const result = await uploadVisualizationGraphic(id, file, graphicLongEdge(targets.map((i) => i.id)));
        if (result.url) setGraphicUrls((current) => ({ ...current, [result.path]: result.url! }));
        image = result.path;
      }
      const single = units.length === 1 && units[0].group ? units[0].key : null;
      const key = single ?? newId();
      const chosen = new Set(targets.map((i) => i.id));
      apply(latest.current.map((item) => {
        if (!chosen.has(item.id)) return item;
        const params: Record<string, SceneParamValue> = { ...withoutGraphic(item.params), image, image_span: key };
        if (video && VIDEO_KINDS.includes(item.kind)) params.video = video;
        return { ...item, params };
      }));
      showSnackbar(`${video ? 'Wideo' : 'Grafika'} na ${targets.length} ekranach jako jeden obraz — zapisz wizualizację.`, 'success');
    } catch (error) {
      showSnackbar(errorText(error, isVideo ? 'Nie udało się wgrać wideo.' : 'Nie udało się wgrać grafiki.'), 'error');
    } finally {
      hideLoader();
    }
  };
  const chooseSpan = (video: boolean) => {
    graphicTarget.current = SPAN_TARGET;
    (video ? videoInput : graphicInput).current?.click();
  };
  /** Wspólny obraz zaznaczonych ekranów usunięty (jeden krok cofania). */
  const removeSpan = () => {
    const chosen = new Set(spanTargets().map((i) => i.id));
    apply(latest.current.map((item) => (chosen.has(item.id) && itemGraphic(item) ? { ...item, params: withoutGraphic(item.params) } : item)));
  };

  /** Własne gobo (u423): obraz do magazynu wizualizacji (do 512 px) — ścieżka do `params.gobo`. */
  const uploadGobo = async (file: File): Promise<string | null> => {
    showLoader('Wgrywam gobo', 'Proszę chwilę poczekać...');
    try {
      const result = await uploadVisualizationGraphic(id, file, GOBO_MAX_PX);
      if (result.url) setGraphicUrls((current) => ({ ...current, [result.path]: result.url! }));
      showSnackbar('Gobo gotowe — włącz światła, by je zobaczyć, i zapisz wizualizację.', 'success');
      return result.path;
    } catch (error) {
      showSnackbar(errorText(error, 'Nie udało się wgrać gobo.'), 'error');
      return null;
    } finally {
      hideLoader();
    }
  };
  /** Próbka podłogi ze zdjęcia (u407) do magazynu wizualizacji — ścieżka do `floor.image` / `params.floor_image`. */
  const uploadFloorSample = async (blob: Blob): Promise<string | null> => {
    showLoader('Wgrywam próbkę podłogi', 'Proszę chwilę poczekać...');
    try {
      const result = await uploadVisualizationGraphic(id, blob, FLOOR_SAMPLE_MAX_PX);
      if (result.url) setGraphicUrls((current) => ({ ...current, [result.path]: result.url! }));
      showSnackbar('Próbka podłogi gotowa — zapisz wizualizację.', 'success');
      return result.path;
    } catch (error) {
      showSnackbar(errorText(error, 'Nie udało się wgrać próbki podłogi.'), 'error');
      return null;
    } finally {
      hideLoader();
    }
  };
  /** Elementy z linią odniesienia: przesunięcie w poprzek linii tak, by najbliższa krawędź była `value` m od niej. */
  const setReferenceDistance = (itemId: string, value: number) => {
    const ref = settingsRef.current.reference;
    const item = latest.current.find((i) => i.id === itemId);
    if (!ref || !item || refuseLocked([itemId], 'przesunąć')) return;
    const entry = item.equipmentId ? allCatalogRef.current[item.equipmentId]?.catalog ?? null : null;
    const now = itemReferenceDistance(item, entry, ref).nearest;
    const [nx, ny] = referenceNormal(ref);
    const shift = value - now;
    update(itemId, { x: Math.round((item.x + nx * shift) * 1000) / 1000, y: Math.round((item.y + ny * shift) * 1000) / 1000 });
  };

  /** Zmiana wszystkich zaznaczonych elementów (strzałki, PageUp / PageDown). */
  const updateSelected = (change: (item: SceneItem) => SceneItem) => {
    if (refuseLocked(selection, 'przesunąć')) return;
    const chosen = new Set(selection);
    apply(latest.current.map((item) => (chosen.has(item.id) ? change(item) : item)));
  };

  // MARK: Zaznaczenie i grupy

  /** Zaznaczenie słowami: „Grupa 1 (5 el.)”, „Stół 3”, „4 elementy”; `accusative` — do pytania „Usunąć …?”. */
  const selectionLabel = (ids: string[], accusative = false) => {
    const found = selectionUnits(latest.current, ids);
    if (found.length === 1 && found[0].group) {
      return `${accusative ? 'grupę ' : ''}„${namesRef.current[found[0].key] || 'Grupa'}” (${found[0].items.length} el.)`;
    }
    if (ids.length === 1) return `„${latest.current.find((i) => i.id === ids[0])?.name ?? 'element'}”`;
    return elementsLabel(ids.length);
  };

  /** Usunięcie zaznaczonych (Delete / Backspace, menu, panel) — z pytaniem (jedno naraz). */
  const askingRef = useRef(false);
  const askRemove = async (all: string[] = selection) => {
    if (!all.length || !canEdit || askingRef.current) return;
    // Zablokowane (u461) zostają; same zablokowane — komunikat zamiast pytania.
    const locked = new Set(lockedAmong(all).map((i) => i.id));
    const ids = all.filter((id) => !locked.has(id));
    if (!ids.length) { refuseLocked(all, 'usunąć'); return; }
    askingRef.current = true;
    let confirmed: boolean | void = false;
    try {
      confirmed = await showConfirm({
        title: 'Usuń z wizualizacji', message: `Usunąć ${selectionLabel(ids, true)}?${locked.size ? ` Zablokowane (${locked.size}) zostaną.` : ''}`,
        confirmText: 'Usuń', cancelText: 'Anuluj',
      });
    } finally {
      askingRef.current = false;
    }
    if (!confirmed) return;
    const drop = new Set(ids);
    apply(latest.current.filter((item) => !drop.has(item.id)));
    setSelection([]);
  };

  /** Kopie (⌘D, „Powiel…”, „Powiel symetrycznie”): nowe elementy i grupy, zaznaczone kopie. */
  const applyCopies = (result: CopyResult | null) => {
    if (!result) return;
    setGroupNames(result.names);
    apply(result.items);
    setSelection(result.created);
  };
  const duplicate = () => applyCopies(selection.length ? duplicateNearby(latest.current, selection, namesRef.current, newId) : null);
  /**
   * Option / Alt + przeciągnięcie (u428, jak w Illustratorze): kopie w miejscu oryginałów, zaznaczone — widok przesuwa kopie
   * i zapisuje całość jednym krokiem cofania po puszczeniu.
   */
  const dragCopy = (ids: string[]) => {
    if (!canEdit) return null;
    const result = duplicateInPlace(latest.current, ids, namesRef.current, newId);
    if (!result.created.length) return null;
    setGroupNames(result.names);
    setSelection(result.created);
    return { items: result.items, map: result.map ?? {} };
  };
  const mirror = () => applyCopies(selection.length ? mirrorSelection(latest.current, selection, namesRef.current, axis, newId) : null);
  const repeat = (copies: number, direction: SceneDirection, gap: number) => {
    setRepeatOpen(false);
    applyCopies(duplicateSelection(latest.current, selection, namesRef.current, copies, direction, gap, axis, catalogEntry, newId));
  };

  const group = () => {
    const groupId = newId();
    const result = groupSelection(latest.current, selection, groupId);
    if (!result.items) { showSnackbar(result.error, 'warning'); return; }
    setGroupNames((names) => ({ ...names, [groupId]: nextGroupName(usedGroupNames(latest.current, names)) }));
    apply(result.items);
  };
  /**
   * Szybkie łączenie (u425): dwa stykające się elementy (ikona powiązania przy kursorze) — w jedną grupę razem z grupami, do których
   * już należą; zaznaczona nowa grupa.
   */
  const quickLink = (a: string, b: string) => {
    if (!canEdit) return;
    const ids = Array.from(new Set([...clickSelection(latest.current, a), ...clickSelection(latest.current, b)]));
    const groupId = newId();
    const result = groupSelection(latest.current, ids, groupId);
    if (!result.items) { showSnackbar(result.error, 'warning'); return; }
    const name = nextGroupName(usedGroupNames(latest.current, groupNames));
    setGroupNames((names) => ({ ...names, [groupId]: name }));
    // Kotwiczenie (u430): lampa na wierzchu wieży, urządzenie pod kratownicą — przesuwa się element razem ze swoją grupą.
    // Scenografia (u523): para z najbliższych sobie elementów obu jednostek (bok do boku, góra na boku pod nią).
    const unitA = clickSelection(latest.current, a);
    const unitB = clickSelection(latest.current, b);
    // Dwie lampy na statywach (u529): wyższa staje w wolnym gnieździe płyty za niższą — jedna płyta, dwie sztyce.
    const standIn = (unit: string[]) => result.items.find((i) => unit.includes(i.id) && i.kind === 'fixture' && i.params.mount === 'stand');
    const pickedA = standIn(unitA);
    const pickedB = standIn(unitB);
    const plate = pickedA && pickedB ? standLink(pickedA, pickedB, result.items) : null;
    if (plate) {
      const guestUnit = unitA.includes(plate.guestId) ? unitA : unitB;
      const hostUnit = guestUnit === unitA ? unitB : unitA;
      const movedIds = hostUnit.includes(plate.guestId) ? [plate.guestId] : guestUnit.filter((id) => !hostUnit.includes(id));
      const free = !lockedAmong(movedIds).length;
      const moved = new Set(movedIds);
      const r3 = (v: number) => Math.round(v * 1000) / 1000;
      apply(free ? result.items.map((i) => {
        const placed = moved.has(i.id) ? { ...i, x: r3(i.x + plate.dx), y: r3(i.y + plate.dy) } : i;
        return i.id === plate.guestId ? { ...placed, params: { ...placed.params, stand_host: plate.hostId, stand_socket: plate.socket } } : placed;
      }) : result.items);
      setSelection(ids);
      const nameOfItem = (id: string) => result.items.find((i) => i.id === id)?.name ?? '';
      const socket = STAND_SOCKETS.find((s) => s.value === plate.socket)?.label ?? '';
      showSnackbar(free ? `Połączone w „${name}”: „${nameOfItem(plate.guestId)}” na płycie „${nameOfItem(plate.hostId)}”, w gnieździe ${socket} — przesuwają się razem.`
        : `Połączone w „${name}” — przesuwają się razem. „Rozgrupuj” w panelu zaznaczenia.`, 'success');
      return;
    }
    // Kratownice (u526): złącze do złącza — przesuwana jednostka obraca się i dosuwa ścianą do złącza drugiej.
    const itemsA = result.items.filter((i) => unitA.includes(i.id));
    const itemsB = result.items.filter((i) => unitB.includes(i.id));
    // Plakaty (u557): krawędź do krawędzi, fronty w linii, górne krawędzie równo; na statywach — wspólny statyw na styku.
    const bannerJoin = bannerLink(itemsA, itemsB);
    if (bannerJoin) {
      const stays = unitA.includes(bannerJoin.fixedId) ? unitA : unitB;
      const movedIds = (stays === unitA ? unitB : unitA).filter((id) => !stays.includes(id));
      const free = !lockedAmong(movedIds).length;
      const moved = new Set(movedIds);
      const r3 = (v: number) => Math.round(v * 1000) / 1000;
      apply(free ? result.items.map((i) => {
        const placed = moved.has(i.id) ? { ...i, x: r3(i.x + bannerJoin.dx), y: r3(i.y + bannerJoin.dy), z: r3(i.z + bannerJoin.dz) } : i;
        const patch = bannerJoin.params[i.id];
        if (!patch) return placed;
        const params = { ...placed.params };
        for (const [key, value] of Object.entries(patch)) {
          if (value === null) delete params[key];
          else params[key] = value;
        }
        return { ...placed, params };
      }) : result.items);
      setSelection(ids);
      const movedName = result.items.find((i) => i.id === bannerJoin.id)?.name ?? '';
      showSnackbar(free ? `Połączone w „${name}”: „${movedName}” ${bannerJoin.text} — przesuwają się razem.`
        : `Połączone w „${name}” — przesuwają się razem. „Rozgrupuj” w panelu zaznaczenia.`, 'success');
      return;
    }
    const joint = trussLink(itemsA, itemsB, result.items, catalogEntry);
    if (joint) {
      const stays = joint.moveB ? unitA : unitB;
      const movedIds = (joint.moveB ? unitB : unitA).filter((id) => !stays.includes(id));
      const free = !lockedAmong(movedIds).length;
      apply(free ? moveTrussUnit(result.items, new Set(movedIds), joint) : result.items);
      setSelection(ids);
      const jointName = result.items.find((i) => i.id === joint.id)?.name ?? '';
      showSnackbar(free ? `Połączone w „${name}”: ${jointName} ${joint.text} — przesuwają się razem.`
        : `Połączone w „${name}” — przesuwają się razem. „Rozgrupuj” w panelu zaznaczenia.`, 'success');
      return;
    }
    const trusses = itemsA.some((i) => i.kind === 'truss') && itemsB.some((i) => i.kind === 'truss');
    const pair = sceneryClosest(itemsA, itemsB);
    const first = pair?.[0] ?? result.items.find((i) => i.id === a);
    const second = pair?.[1] ?? result.items.find((i) => i.id === b);
    const anchor = first && second ? linkAnchor(first, second, catalogEntry) : null;
    let linked = result.items;
    let movedName = '';
    const movedUnit = anchor ? (unitA.includes(anchor.id) ? unitA : unitB) : [];
    const fixedIds = anchor ? new Set(movedUnit === unitA ? unitB : unitA) : new Set<string>();
    const movedIds = movedUnit.filter((id) => !fixedIds.has(id));
    // Zablokowane (u461) zostają na miejscu — bez dosunięcia, samo połączenie.
    if (anchor && !lockedAmong(movedIds).length) {
      const moved = new Set(movedIds);
      const r3 = (v: number) => Math.round(v * 1000) / 1000;
      // Telewizor na kratownicy (u578) obraca się ekranem od kratownicy (szerokość wzdłuż rury).
      const turn = (i: SceneItem) => (i.id === anchor.id && anchor.rotation !== undefined ? { rotation: anchor.rotation } : {});
      linked = linked.map((i) => (moved.has(i.id) ? { ...i, x: r3(i.x + anchor.dx), y: r3(i.y + anchor.dy), z: r3(i.z + anchor.dz), ...turn(i) } : i));
      movedName = linked.find((i) => i.id === anchor.id)?.name ?? '';
    }
    apply(linked);
    setSelection(ids);
    showSnackbar(anchor && movedName
      ? `Połączone w „${name}”: ${movedName} ${anchor.text} — przesuwają się razem.`
      : trusses && !anchor ? `Połączone w „${name}” bez dosunięcia — kratownice nie mają wolnych, pasujących do siebie złączy.`
        : `Połączone w „${name}” — przesuwają się razem. „Rozgrupuj” w panelu zaznaczenia.`, 'success');
  };
  /**
   * Na sztycy subwoofera (u446): wybrany głośnik z katalogu (LINA — na uchwycie U albo jarzmie) zastępuje to, co stało na sztycy —
   * w osi sztycy, w grupie z subwooferem (jak szybkie łączenie); „Nic” — zdejmuje. Subwoofer zostaje zaznaczony.
   */
  const placeRider = (subId: string, value: string) => {
    if (!canEdit || value === 'other') return;
    const choice = poleRiderChoices(Object.values(allCatalogRef.current)).find((c) => c.value === value) ?? null;
    const entry = choice ? allCatalogRef.current[choice.equipmentId] ?? null : null;
    const groupId = newId();
    const result = placeOnPole(latest.current, subId, catalogEntry, choice, entry, newId(), groupId);
    if (result.created) setGroupNames((names) => ({ ...names, [groupId]: nextGroupName(usedGroupNames(latest.current, names)) }));
    apply(result.items);
    // Ze stosu paneli grupy (u461) — zaznaczenie grupy zostaje (z nowym elementem na sztycy), inaczej — subwoofer.
    setSelection((current) => (current.length > 1 && current.includes(subId) ? clickSelection(result.items, subId) : [subId]));
  };
  /** Schody przy scenie (u449): schody z magazynu pasujące do wysokości sceny, na środku wybranego boku, w grupie ze sceną. */
  const addStairs = (stageId: string, side: StageStairsSide) => {
    const stage = latest.current.find((i) => i.id === stageId);
    if (!canEdit || !stage) return;
    const pick = stageStairsEntry(Object.values(allCatalogRef.current), stageHeightOf(stage));
    if (!pick) return;
    const groupId = newId();
    const result = addStageStairs(latest.current, stageId, side, pick.entry, newId(), groupId);
    if (result.created) setGroupNames((names) => ({ ...names, [groupId]: nextGroupName(usedGroupNames(latest.current, names)) }));
    apply(result.items);
    setSelection((current) => (current.length > 1 && current.includes(stageId) ? clickSelection(result.items, stageId) : [stageId]));
  };
  const stairsFor = (item: SceneItem) => item.kind === 'stage'
    ? { pick: stageStairsEntry(Object.values(allCatalog), stageHeightOf(item)), onAdd: (side: StageStairsSide) => addStairs(item.id, side) }
    : null;
  /**
   * Odwrócenie przodu sceny (u465): scena w miejscu (przód na drugiej krawędzi), jej grupa razem z nią, głośniki, ekrany,
   * stanowiska DJ i krzesła — przodem do nowej widowni. Jeden krok cofania.
   */
  const flipStageFront = (stageId: string) => {
    if (!canEdit || refuseLocked([stageId], 'odwrócić')) return;
    const result = flipStage(latest.current, stageId);
    if (!result) return;
    apply(result.items);
    showSnackbar(stageFlipText(result, !!settings.axis), 'success');
  };
  /** Przód sceny w panelu (u465): miejsce przed sceną do ściany i ostrzeżenie, gdy przód jest chyba w złą stronę. */
  const stageFrontFor = (item: SceneItem) => {
    if (item.kind !== 'stage') return null;
    const room = stageRoom(item, walls);
    return { front: room.front, wall: stageFacesWall(room), onFlip: () => flipStageFront(item.id) };
  };
  /**
   * Statyw pod urządzeniem w panelu (u529): długość sztycy, płyta innego urządzenia (gniazdo, przejście do gniazda, odłączenie)
   * i zasłanianie lamp na jednej płycie; `null` — urządzenie nie stoi na statywie.
   */
  const standFor = (item: SceneItem): FixtureStand | null => {
    if (item.kind !== 'fixture' || item.params.mount !== 'stand') return null;
    const entryOf = (i: SceneItem) => (i.equipmentId ? allCatalog[i.equipmentId]?.catalog ?? null : null);
    const shared = standHostOf(item, items);
    const hostId = typeof item.params.stand_host === 'string' ? item.params.stand_host : null;
    const hostItem = shared?.host
      ?? (hostId ? items.find((i) => i.id === hostId && i.id !== item.id && standShares(i)) ?? null : null);
    let host: FixtureStand['host'] = null;
    // Belka LED (u533) — zawsze z własną płytą.
    if (hostItem && standShares(item) && !standHostOf(hostItem, items)) {
      const taken = new Set(standGuests(hostItem, items).filter((g) => g.id !== item.id).map((g) => (Number(g.params.stand_socket) === 2 ? 2 : 1)));
      host = {
        name: hostItem.name, socket: shared?.socket ?? null, free: ([1, 2] as const).filter((s) => !taken.has(s)),
        onSocket: (socket) => {
          const at = standSocketPoint(hostItem, socket);
          update(item.id, { x: Math.round(at.x * 1000) / 1000, y: Math.round(at.y * 1000) / 1000, params: { ...item.params, stand_socket: socket } });
        },
        onDetach: () => update(item.id, {
          params: Object.fromEntries(Object.entries(item.params).filter(([key]) => key !== 'stand_host' && key !== 'stand_socket')),
        }),
      };
    }
    const covers = shared
      ? [{ name: shared.host.name, front: false, cover: standCover(shared.host, entryOf(shared.host), item) }]
      : standGuests(item, items).map((g) => ({ name: g.name, front: true, cover: standCover(item, entryOf(item), g) }));
    return { length: standPoleLength(item, items), host, covers, shares: standShares(item) };
  };
  const riderFor = (item: SceneItem) => {
    if (item.kind !== 'speaker') return null;
    const pole = speakerPole(item, catalogEntry(item));
    if (!pole) return null;
    const ids = poleRiders(items, item, pole.top);
    const on = items.find((i) => ids.includes(i.id)) ?? null;
    return {
      choices: poleRiderChoices(Object.values(allCatalog)), value: poleRiderValue(on) ?? (on ? 'other' : ''), onChange: (v: string) => placeRider(item.id, v),
      // LINA na uchwycie (u459): liczba i kąty jak na statywie — zmiany elementu na sztycy.
      item: on, catalog: on ? catalogEntry(on) : null, onItem: (patch: Partial<SceneItem>) => { if (on && canEdit) update(on.id, patch); },
    };
  };
  /**
   * „Statyw Gravity” z palety (u425): zaznaczone urządzenia oświetleniowe i głośniki stają na statywie (jak „Mocowanie” w panelu);
   * subwoofery (u440) — nie.
   */
  const standSelected = () => {
    if (!canEdit) return;
    const chosen = latest.current.filter((i) => selection.includes(i.id) && (i.kind === 'fixture' || i.kind === 'speaker'));
    const entryOfItem = (i: SceneItem) => (i.equipmentId ? catalog[i.equipmentId]?.catalog ?? null : null);
    const subs = chosen.filter((i) => i.kind === 'speaker' && !speakerStacks(entryOfItem(i)).some((s) => s.value === 'stand'));
    const targets = new Set(chosen.filter((i) => !subs.includes(i)).map((i) => i.id));
    if (!targets.size) {
      showSnackbar(subs.length
        ? 'Subwoofera nie stawia się na statywie Gravity — stoi na podłodze (podwiesić można tylko subwoofer z olinowaniem).'
        : 'Zaznacz urządzenie oświetleniowe albo głośnik — statyw Gravity stanie pod nim (Mocowanie: „Na statywie Gravity”).', 'info');
      return;
    }
    apply(latest.current.map((item) => {
      if (!targets.has(item.id)) return item;
      // Urządzenie — jak wybór „Na statywie Gravity” w panelu (belka LED, u533: pionowo przed sztycą).
      if (item.kind === 'fixture') return { ...item, ...mountPatch(item, 'stand', entryOfItem(item)?.size_m, standCardsRef.current) };
      return { ...item, ...standPatch(item, { ...item.params, stack: 'stand' }, true, standCardsRef.current) };
    }));
    showSnackbar(`Na statywie Gravity: ${targets.size} ${targets.size === 1 ? 'element' : 'elementy'} — wysokość statywu w polu „Wysokość”.${
      subs.length ? ' Subwoofery zostają na podłodze.' : ''}`, 'success');
  };
  /** Szukanie w całym magazynie z palety (u425): sprzęt bez wpisu „Wizualizacja” — jako prostopadłościan z wymiarów karty. */
  const searchWarehouse = useCallback(async (query: string): Promise<SceneCatalogItem[]> => {
    try {
      const data = await visualizationGet('equipment', { q: query });
      return (data.items || []) as SceneCatalogItem[];
    } catch {
      return [];
    }
  }, []);
  /**
   * Karty wieży z magazynu (u430): szukanie „Quadro”, także karty bez wymiarów (podstawa aluminiowa); od u526 też „corner” —
   * narożniki Corner Box i L. Wpisy trafiają do katalogu sceny — nazwy i sztuki na liście sprzętu.
   */
  const loadTowerParts = useCallback((): Promise<TrussTowerParts> => {
    if (!towerPartsLoad.current) {
      towerPartsLoad.current = Promise.all([
        visualizationGet('equipment', { q: 'Quadro', all: '1' }),
        visualizationGet('equipment', { q: 'corner', all: '1' }).catch(() => ({ items: [] })),
      ]).then(([quadro, corners]) => {
        const parts = trussTowerParts([...(quadro.items || []), ...(corners.items || [])] as SceneCatalogItem[]);
        const cards = [...Object.values(parts.segments), ...Object.values(parts.bases), ...Object.values(parts.corners)]
          .filter((e): e is SceneCatalogItem => !!e);
        setCatalog((current) => {
          const next = { ...current };
          for (const entry of cards) if (!next[entry.equipmentId]) next[entry.equipmentId] = entry;
          return next;
        });
        towerPartsRef.current = parts;
        setTowerParts(parts);
        return parts;
      }).catch((): TrussTowerParts => {
        towerPartsLoad.current = null;
        return { segments: {}, bases: {}, corners: {} };
      });
    }
    return towerPartsLoad.current;
  }, []);
  /**
   * Karty stojaków pod telewizor (u460): szukanie po modelach (AVA1500, M1950E), także karty bez wymiarów; wpisy trafiają do
   * katalogu sceny — nazwa i sztuki stojaka na liście sprzętu.
   */
  const loadTvStands = useCallback((): Promise<TvStandCards> => {
    if (!tvStandsLoad.current) {
      tvStandsLoad.current = Promise.all(['AVA1500', 'M1950E'].map((q) => visualizationGet('equipment', { q, all: '1' }))).then((replies) => {
        const found: TvStandCards = {};
        for (const entry of replies.flatMap((data) => (data.items || []) as SceneCatalogItem[])) {
          const key = isTvStandCard(entry.catalog) ? tvStandModel(entry.catalog) : null;
          if (key && !found[key]) found[key] = entry;
        }
        const cards = Object.values(found).filter((e): e is SceneCatalogItem => !!e);
        setCatalog((current) => {
          const next = { ...current };
          for (const entry of cards) if (!next[entry.equipmentId]) next[entry.equipmentId] = entry;
          return next;
        });
        tvStandsRef.current = found;
        setTvStands(found);
        return found;
      }).catch((): TvStandCards => {
        tvStandsLoad.current = null;
        return {};
      });
    }
    return tvStandsLoad.current;
  }, []);
  /**
   * Karty statywu pod urządzeniem (u529): szukanie „Gravity” (płyta WB, sztyce TLS P 431 i SP 2332 B) i „SAT-3” (Athletic), także karty
   * bez wymiarów; statywy plakatów (u557) — też „Przedłużka” (przedłużka sztycy 50 cm); wpisy trafiają do katalogu sceny — nazwy
   * i sztuki na liście sprzętu.
   */
  const loadStandCards = useCallback((): Promise<StandCards> => {
    if (!standCardsLoad.current) {
      standCardsLoad.current = Promise.all(['Gravity', 'SAT-3', 'Przedłużka'].map((q) => visualizationGet('equipment', { q, all: '1' }))).then((replies) => {
        const found = standCardsOf(replies.flatMap((data) => (data.items || []) as SceneCatalogItem[]));
        const cards = Object.values(found).filter((e): e is SceneCatalogItem => !!e);
        setCatalog((current) => {
          const next = { ...current };
          for (const entry of cards) if (!next[entry.equipmentId]) next[entry.equipmentId] = entry;
          return next;
        });
        standCardsRef.current = found;
        setStandCards(found);
        return found;
      }).catch((): StandCards => {
        standCardsLoad.current = null;
        return {};
      });
    }
    return standCardsLoad.current;
  }, []);
  /** Karty spadającej gwiazdy (u558): gwiazda, ogon i podstawa — albo jedna pozycja na cały dekor (do listy sprzętu). */
  const loadStarCards = useCallback((): Promise<FallingStarCards> => {
    if (!starCardsLoad.current) {
      starCardsLoad.current = visualizationGet('equipment', { q: FALLING_STAR_SEARCH, all: '1' }).then((data) => {
        const found = fallingStarCardsOf((data.items || []) as SceneCatalogItem[]);
        const cards = Object.values(found).filter((e): e is SceneCatalogItem => !!e);
        setCatalog((current) => {
          const next = { ...current };
          for (const entry of cards) if (!next[entry.equipmentId]) next[entry.equipmentId] = entry;
          return next;
        });
        starCardsRef.current = found;
        setStarCards(found);
        return found;
      }).catch((): FallingStarCards => {
        starCardsLoad.current = null;
        return {};
      });
    }
    return starCardsLoad.current;
  }, []);
  /** Karty urządzeń na stole Gravity FDJT 01 (u560): DDJ-FLX10, DJM-900, RP-8000 MK2 (do listy sprzętu). */
  const loadGearCards = useCallback((): Promise<DjGearCards> => {
    if (!gearCardsLoad.current) {
      gearCardsLoad.current = Promise.all(DJ_GEAR_SEARCH.map((q) => visualizationGet('equipment', { q, all: '1' }))).then((replies) => {
        const found = djGearCardsOf(replies.flatMap((data) => (data.items || []) as SceneCatalogItem[]));
        const cards = Object.values(found).filter((e): e is SceneCatalogItem => !!e);
        setCatalog((current) => {
          const next = { ...current };
          for (const entry of cards) if (!next[entry.equipmentId]) next[entry.equipmentId] = entry;
          return next;
        });
        gearCardsRef.current = found;
        setGearCards(found);
        return found;
      }).catch((): DjGearCards => {
        gearCardsLoad.current = null;
        return {};
      });
    }
    return gearCardsLoad.current;
  }, []);
  /** Karty atrakcji (u477): stół według rodzaju, koło ruletki, fotolustro, ścianka, lampa i czasza (także bez wymiarów). */
  const loadAttractionCards = useCallback((): Promise<AttractionCards> => {
    if (!attractionCardsLoad.current) {
      attractionCardsLoad.current = Promise.all(ATTRACTION_SEARCH.map((q) => visualizationGet('equipment', { q, all: '1' }))).then((replies) => {
        const found: AttractionCards = { types: {}, lamp: null, dish: null };
        const entries = replies.flatMap((data) => (data.items || []) as SceneCatalogItem[]);
        for (const entry of entries) {
          const type = attractionCardType(entry.catalog);
          if (type && !found.types[type]) found.types[type] = entry;
          if (!found.lamp && isAttractionLampCard(entry.catalog)) found.lamp = entry;
          if (!found.dish && isAttractionDishCard(entry.catalog)) found.dish = entry;
        }
        const cards = [...Object.values(found.types), found.lamp, found.dish].filter((e): e is SceneCatalogItem => !!e);
        setCatalog((current) => {
          const next = { ...current };
          for (const entry of cards) if (!next[entry.equipmentId]) next[entry.equipmentId] = entry;
          return next;
        });
        attractionCardsRef.current = found;
        setAttractionCards(found);
        return found;
      }).catch((): AttractionCards => {
        attractionCardsLoad.current = null;
        return { types: {}, lamp: null, dish: null };
      });
    }
    return attractionCardsLoad.current;
  }, []);
  const ungroup = () => {
    const result = ungroupSelection(latest.current, selection);
    if (!result.items) { showSnackbar(result.error, 'warning'); return; }
    apply(result.items);
  };
  /** Rozwiązanie jednej grupy z listy „Grupy”. */
  const dissolveGroup = (groupId: string) => apply(dissolve(latest.current, new Set([groupId])));
  const renameGroup = (groupId: string, name: string) => {
    const clean = name.trim().slice(0, 80);
    setGroupNames((names) => ({ ...names, [groupId]: clean || 'Grupa' }));
  };
  const alignTo = (mode: AlignMode) => {
    if (refuseLocked(selection, 'wyrównać')) return;
    const next = alignSelection(latest.current, selection, mode, axis, catalogEntry);
    if (next) apply(next);
  };
  const distribute = (across: boolean) => {
    if (refuseLocked(selection, 'rozmieścić')) return;
    const next = distributeSelection(latest.current, selection, across, axis, catalogEntry);
    if (next) apply(next);
  };
  const centerSelection = () => {
    if (refuseLocked(selection, 'przesunąć')) return;
    const next = centerOnAxis(latest.current, selection, axis, catalogEntry);
    if (next) apply(next);
  };
  const rotateBy = (delta: number) => {
    if (refuseLocked(selection, 'obrócić')) return;
    apply(rotateSelection(latest.current, selection, delta, catalogEntry));
  };
  /** Przesunięcie całego zaznaczenia o wartość (u554): na rzucie i w górę — układ elementów zostaje. */
  const moveBy = (move: { dx: number; dy: number; dz: number }) => {
    if (refuseLocked(selection, 'przesunąć')) return;
    apply(moveSelection(latest.current, selection, move));
  };

  // MARK: Blokada (u461)

  /** Zablokowane elementy wśród `ids`. */
  const lockedAmong = (ids: Iterable<string>) => {
    const chosen = new Set(ids);
    return latest.current.filter((i) => i.locked && chosen.has(i.id));
  };
  /** Zablokowane wśród `ids` — komunikat i `true` (przesunięcie, obrót, usunięcie się nie odbywa). */
  const refuseLocked = (ids: Iterable<string>, verb: string) => {
    const locked = lockedAmong(ids);
    if (!locked.length) return false;
    showSnackbar(locked.length === 1
      ? `„${locked[0].name}” jest zablokowany — odblokuj kłódkę, aby ${verb}.`
      : `W zaznaczeniu są zablokowane elementy (${locked.length}) — odblokuj kłódkę, aby ${verb}.`, 'info');
    return true;
  };
  /** Kłódka na elementach `ids` (włączona albo wyłączona) — jeden krok cofania. */
  const setLocked = (ids: Iterable<string>, locked: boolean) => {
    const chosen = new Set(ids);
    apply(latest.current.map((item) => {
      if (!chosen.has(item.id) || !!item.locked === locked) return item;
      const next = { ...item };
      if (locked) next.locked = true;
      else delete next.locked;
      return next;
    }));
  };

  // MARK: Kompozycje dekoracji

  /** Kompozycja w punkcie (domyślnie środek widoku) — na stole, bufecie albo scenie pod spodem. */
  const placeComposition = (config: DecorConfig, name: string, library: string | null, at?: ScenePoint) => {
    const point = at ?? viewRef.current?.center() ?? { x: 0, y: 0 };
    const item = newCompositionItem(config, name, { ...point, rotation: stage?.rotation ?? 0 }, newId(), surfaceTop(point.x, point.y, latest.current), library);
    apply([...latest.current, item]);
    setSelection([item.id]);
  };
  const insertComposition = (compositionId: string, at?: ScenePoint) => {
    const found = decor?.compositions.find((c) => c.id === compositionId);
    if (found) placeComposition(found.config, found.name, found.id, at);
  };

  /**
   * Kompozycja na stołach: zaznaczonych (jeśli są wśród zaznaczenia), inaczej na wszystkich — w środku blatu; kompozycja,
   * która już stoi na środku stołu, jest zastępowana. Jedno cofnięcie (⌘Z) zdejmuje wszystkie.
   */
  const placeOnTables = (config: DecorConfig, name: string, library: string | null) => {
    const all = latest.current.filter((i) => i.kind === 'table_round' || i.kind === 'table_rect');
    const chosen = all.filter((t) => selection.includes(t.id));
    const tables = chosen.length ? chosen : all;
    if (!tables.length) { showSnackbar('W scenie nie ma stołów.', 'warning'); return; }
    const onTable = (item: SceneItem) => item.kind === 'composition' && tables.some((t) => Math.hypot(t.x - item.x, t.y - item.y) < 0.05);
    const kept = latest.current.filter((i) => !onTable(i));
    const created = tables.map((t) => newCompositionItem(config, name, { x: t.x, y: t.y, rotation: t.rotation }, newId(), surfaceTop(t.x, t.y, kept), library));
    apply([...kept, ...created]);
    setSelection(created.map((i) => i.id));
    showSnackbar(`Kompozycja na ${created.length} ${created.length === 1 ? 'stole' : 'stołach'}`, 'success');
  };

  /** Bawiący się goście (u559): „Na cały parkiet” — środek, kierunek i wymiary parkietu pod środkiem elementu (już tak — `null`). */
  const fitDancers = (item: SceneItem) => {
    const fit = danceFloorFit(items, item.x, item.y);
    const spec = dancersOf(item);
    if (!fit || (fit.x === item.x && fit.y === item.y && fit.z === item.z && fit.rotation === item.rotation && fit.length === spec.length && fit.width === spec.width)) return null;
    return () => update(item.id, { x: fit.x, y: fit.y, z: fit.z, rotation: fit.rotation, params: { ...item.params, length: fit.length, width: fit.width } });
  };

  /** Nakrycie stołu (u402) na wszystkich stołach w scenie: obrus, krzesła, zastawa i kieliszki jak na `source`. */
  const dressAllTables = (source: SceneItem) => {
    const tables = latest.current.filter((i) => (i.kind === 'table_round' || i.kind === 'table_rect') && i.id !== source.id);
    if (!tables.length) { showSnackbar('W scenie nie ma innych stołów.', 'warning'); return; }
    const dressing = Object.fromEntries(TABLE_DRESSING_KEYS.filter((k) => source.params[k] !== undefined).map((k) => [k, source.params[k]]));
    const ids = new Set(tables.map((t) => t.id));
    apply(latest.current.map((i) => {
      if (!ids.has(i.id)) return i;
      const params = Object.fromEntries(Object.entries(i.params).filter(([k]) => !(TABLE_DRESSING_KEYS as readonly string[]).includes(k)));
      return { ...i, params: { ...params, ...dressing } };
    }));
    showSnackbar(`Nakrycie na ${tables.length + 1} stołach`, 'success');
  };

  /** Konfigurator: nowa kompozycja w scenie albo zmiana zaznaczonej; „Zapisz też w bibliotece” — nowa pozycja biblioteki. */
  const applyComposer = async (result: DecorComposerResult) => {
    const target = composer;
    setComposer(null);
    if (!target) return;
    let library: string | null = null;
    if (result.toLibrary) {
      showLoader('Zapisuję kompozycję', 'Proszę chwilę poczekać...');
      try {
        const reply = await visualizationPost('composition_save', { name: result.name, config: result.config });
        library = reply.composition?.id ?? null;
        await loadDecor();
        showSnackbar('Kompozycja zapisana w bibliotece', 'success');
      } catch (error) {
        showSnackbar(errorText(error, 'Nie udało się zapisać kompozycji w bibliotece.'), 'error');
      } finally {
        hideLoader();
      }
    }
    if (target.itemId) {
      const item = latest.current.find((i) => i.id === target.itemId);
      if (!item) return;
      const params = library ? { ...item.params, library } : item.params;
      update(item.id, { decor: result.config, name: result.name, params });
    } else {
      placeComposition(result.config, result.name, library, target.at);
    }
  };

  /**
   * Komplet scenografii (u523, „Backdrop Gatsby”): elementy w grupach (bok lewy, bok prawy, góra nad ekranem) względem osi tej
   * wizualizacji, środek w punkcie (domyślnie środek widoku); spód na podłodze albo na scenie pod tym punktem.
   */
  const insertScenerySet = (at?: ScenePoint) => {
    const point = at ?? viewRef.current?.center() ?? { x: 0, y: 0 };
    const placed = placeBlock(scenerySet(), point, axis, namesRef.current, newId);
    const base = surfaceTop(point.x, point.y, latest.current);
    setGroupNames(placed.names);
    apply([...latest.current, ...placed.items.map((i) => ({ ...i, z: Math.round((i.z + base) * 1000) / 1000 }))]);
    setSelection(placed.created);
  };

  /**
   * Rząd plakatów (u557): N plakatów 2 × 3 m obok siebie ze wspólnymi statywami na stykach, w grupie, względem osi tej wizualizacji
   * (fronty do sali), środek w punkcie (domyślnie środek widoku); karty statywu z magazynu (wczytane przed wstawieniem).
   */
  const insertBannerRow = (count: number, at?: ScenePoint, cardsReady = false) => {
    if (!cardsReady && !standCardsRef.current) {
      void loadStandCards().then(() => insertBannerRow(count, at, true));
      return;
    }
    const point = at ?? viewRef.current?.center() ?? { x: 0, y: 0 };
    const placed = placeBlock(bannerRow(count), point, axis, namesRef.current, newId);
    setGroupNames(placed.names);
    apply([...latest.current, ...placed.items.map((i) => ({ ...i, params: { ...i.params, ...bannerCardPatch(i.params, standCardsRef.current) } }))]);
    setSelection(placed.created);
  };

  // MARK: Biblioteka grup

  /** Grupa z biblioteki w punkcie (domyślnie środek widoku), ustawiona względem osi tej wizualizacji. */
  const insertBlock = (blockId: string, at?: ScenePoint) => {
    const block = blocks?.find((b) => b.id === blockId);
    if (!block) return;
    const point = at ?? viewRef.current?.center() ?? { x: 0, y: 0 };
    const placed = placeBlock(block, point, axis, namesRef.current, newId);
    setGroupNames(placed.names);
    apply([...latest.current, ...placed.items]);
    setSelection(placed.created);
  };

  /** „Zapisz w bibliotece…” — nazwa z zaznaczonej grupy (albo pierwszego elementu). */
  const askSaveBlock = () => {
    if (!selection.length) return;
    const found = selectionUnits(latest.current, selection);
    const first = latest.current.find((i) => i.id === selection[0]);
    const name = found.length === 1 && found[0].group ? namesRef.current[found[0].key] || 'Grupa' : first?.name || 'Grupa';
    setBlockDialog({ mode: 'save', name });
  };

  const saveBlock = async (name: string) => {
    const draft = blockFromSelection(latest.current, selection, namesRef.current, name, axis, catalogEntry, newId);
    if (!draft) return;
    setBlockDialog(null);
    showLoader('Zapisuję grupę w bibliotece', 'Proszę chwilę poczekać...');
    try {
      await visualizationPost('block_save', { name, items: draft.items, groupNames: draft.groupNames });
      await loadBlocks();
      showSnackbar(`Grupa „${name}” zapisana w bibliotece — paleta → „Zapisane grupy”`, 'success');
    } catch (error) {
      showSnackbar(errorText(error, 'Nie udało się zapisać grupy.'), 'error');
    } finally {
      hideLoader();
    }
  };

  const renameBlock = async (block: SceneBlock, name: string) => {
    setBlockDialog(null);
    if (name === block.name) return;
    showLoader('Zmieniam nazwę grupy', 'Proszę chwilę poczekać...');
    try {
      await visualizationPost('block_rename', { id: block.id, name });
      await loadBlocks();
      showSnackbar('Nazwa grupy zmieniona', 'success');
    } catch (error) {
      showSnackbar(errorText(error, 'Nie udało się zmienić nazwy grupy.'), 'error');
    } finally {
      hideLoader();
    }
  };

  const deleteBlock = async (block: SceneBlock) => {
    const confirmed = await showConfirm({
      title: 'Usuń z biblioteki', message: `Usunąć grupę „${block.name}” z biblioteki? Wizualizacje, w których ją wstawiono, się nie zmienią.`,
      confirmText: 'Usuń', cancelText: 'Anuluj',
    });
    if (!confirmed) return;
    showLoader('Usuwam grupę z biblioteki', 'Proszę chwilę poczekać...');
    try {
      await visualizationPost('block_delete', { id: block.id });
      await loadBlocks();
      showSnackbar('Grupa usunięta z biblioteki', 'success');
    } catch (error) {
      showSnackbar(errorText(error, 'Nie udało się usunąć grupy.'), 'error');
    } finally {
      hideLoader();
    }
  };

  /** Menu pod prawym przyciskiem: element spoza zaznaczenia zaznacza się (cała grupa) przed otwarciem menu; skrzynia stosu pod
   * kursorem (u437) — pozycje „Obróć tyłem / przodem” i polaryzacja. */
  const openMenu = (at: { x: number; y: number }, hit: string | null, cabinet: number | null = null) => {
    if (hit && !selection.includes(hit)) selectInMode(mode === 'room' ? [hit] : clickSelection(latest.current, hit));
    setMenuCabinet(hit && cabinet !== null ? { id: hit, index: cabinet } : null);
    if (hit && cabinet !== null) setCabinetFocus({ id: hit, index: cabinet, seq: Date.now() });
    setMenuAt(at);
  };

  /** Ustawienia skrzyni stosu (od góry) elementu `itemId` (u437). */
  const changeCabinet = (itemId: string, index: number, next: (cabinet: SpeakerCabinet, entry: SceneCatalogEntry | null) => SpeakerCabinet) => {
    update(itemId, (item) => {
      const entry = catalogEntry(item);
      const stack = speakerStack(item, entry);
      if (!stack || index >= stack.poses.length) return item;
      const cabinets = speakerCabinets(item.params, stack.poses.length);
      cabinets[index] = next(cabinets[index], entry);
      return { ...item, params: withSpeakerCabinets(item.params, cabinets) };
    });
  };

  const menuEntries = (): SceneMenuEntry[] => {
    const mod = typeof navigator !== 'undefined' && navigator.userAgent.includes('Mac') ? '⌘' : 'Ctrl+';
    if (!selection.length) {
      return [{ kind: 'item', label: 'Zaznacz wszystko', shortcut: `${mod}A`, disabled: !items.length, onSelect: () => selectInMode(items.map((i) => i.id)) }];
    }
    const many = units.length >= 2;
    const single = selection.length === 1 ? items.find((i) => i.id === selection[0]) : undefined;
    // Odwrócenie przodu sceny (u465): w zaznaczeniu jedna scena (zwykle z grupą — schodami).
    const stages = items.filter((i) => i.kind === 'stage' && selection.includes(i.id));
    const menuStage = stages.length === 1 ? stages[0] : null;
    const entries: SceneMenuEntry[] = [
      { kind: 'item', label: 'Grupuj', shortcut: `${mod}G`, disabled: !canEdit || !many, onSelect: group },
      { kind: 'item', label: 'Rozgrupuj', shortcut: `⇧${mod}G`, disabled: !canEdit || !units.some((u) => u.group), onSelect: ungroup },
    ];
    if (single && groupPath(single).length) {
      entries.push({ kind: 'item', label: 'Zaznacz całą grupę', onSelect: () => setSelection(clickSelection(items, single.id)) });
    }
    if (single && canHaveGraphic(single)) {
      // Grafika na froncie (ekran LED, telewizor, ścianka) — też przeciągnięciem pliku na element.
      entries.push(
        { kind: 'separator' },
        { kind: 'item', label: itemGraphic(single) && !itemVideo(single) ? 'Zmień grafikę na ekranie…' : 'Wgraj grafikę na ekran…', disabled: !canEdit, onSelect: () => chooseGraphic(single.id) },
        // Wideo MP4 (u422) — ekran LED i telewizor.
        ...(VIDEO_KINDS.includes(single.kind)
          ? [{ kind: 'item' as const, label: itemVideo(single) ? 'Zmień wideo na ekranie…' : 'Wgraj wideo na ekran…', disabled: !canEdit, onSelect: () => chooseVideo(single.id) }]
          : []),
        ...(itemGraphic(single) ? [{ kind: 'item' as const, label: itemVideo(single) ? 'Usuń wideo' : 'Usuń grafikę', disabled: !canEdit, onSelect: () => removeGraphic(single.id) }] : []),
        // Makieta ekranu LED (u496).
        ...(screenGroupOf(items, catalogEntry, single.id) ? [{ kind: 'item' as const, label: 'Makieta ekranu…', onSelect: () => setScreenDialog(single.id) }] : []),
      );
    }
    if (single && menuCabinet?.id === single.id) {
      // Skrzynia stosu pod kursorem (u437): obrót tyłem / przodem (900-LFC — z ustawieniami Meyer Sound) i polaryzacja.
      const stack = speakerStack(single, catalogEntry(single));
      const k = menuCabinet.index;
      if (stack && k < stack.poses.length) {
        const cabinet = speakerCabinets(single.params, stack.poses.length)[k];
        entries.push(
          { kind: 'separator' },
          { kind: 'header', label: stack.poses.length > 1 ? `Skrzynia ${k + 1} z ${stack.poses.length} (od góry)` : 'Skrzynia' },
          { kind: 'item', label: cabinet.rear ? 'Obróć przodem' : 'Obróć tyłem', disabled: !canEdit,
            onSelect: () => changeCabinet(single.id, k, (c, entry) => speakerRearPatch(c, !c.rear, entry)) },
          { kind: 'item', label: cabinet.invert ? 'Polaryzacja normalna (+)' : 'Odwróć polaryzację (−)', disabled: !canEdit,
            onSelect: () => changeCabinet(single.id, k, (c) => ({ ...c, invert: !c.invert })) },
        );
      }
    }
    entries.push({ kind: 'separator' }, { kind: 'header', label: 'Wyrównaj (patrząc ze sceny)' });
    for (const m of ALIGN_MODES) entries.push({ kind: 'item', label: m.label, disabled: !canEdit || !many, onSelect: () => alignTo(m.mode) });
    entries.push(
      { kind: 'header', label: 'Rozmieść w równych odstępach' },
      { kind: 'item', label: 'W poprzek', disabled: !canEdit || units.length < 3, onSelect: () => distribute(true) },
      { kind: 'item', label: 'W głąb (od sceny)', disabled: !canEdit || units.length < 3, onSelect: () => distribute(false) },
      { kind: 'separator' },
      { kind: 'item', label: 'Wyśrodkuj na osi', disabled: !canEdit, onSelect: centerSelection },
      { kind: 'item', label: 'Powiel symetrycznie', disabled: !canEdit, onSelect: mirror },
      { kind: 'item', label: 'Powiel…', disabled: !canEdit, onSelect: () => setRepeatOpen(true) },
      { kind: 'item', label: 'Powiel obok', shortcut: `${mod}D`, disabled: !canEdit, onSelect: duplicate },
      { kind: 'item', label: 'Obróć o 90°', disabled: !canEdit, onSelect: () => rotateBy(90) },
      ...(menuStage ? [{ kind: 'item' as const, label: 'Odwróć przód sceny', disabled: !canEdit, onSelect: () => flipStageFront(menuStage.id) }] : []),
      ...(blocks ? [{ kind: 'item' as const, label: 'Zapisz w bibliotece…', disabled: !canSaveBlocks, onSelect: askSaveBlock }] : []),
      // Wspólny obraz na zaznaczone ekrany (u461).
      ...(spanScreens.length >= 2 ? [
        { kind: 'item' as const, label: `Jeden obraz na ${spanScreens.length} ${screensWord(spanScreens.length)}…`, disabled: !canEdit, onSelect: () => chooseSpan(false) },
      ] : []),
      { kind: 'separator' },
      // Kłódka (u461): bez przesuwania, obracania i usuwania.
      { kind: 'item', label: lockedAmong(selection).length === selection.length ? 'Odblokuj' : 'Zablokuj', disabled: !canEdit,
        onSelect: () => setLocked(selection, lockedAmong(selection).length !== selection.length) },
      { kind: 'item', label: 'Usuń…', shortcut: '⌫', danger: true, disabled: !canEdit, onSelect: () => { void askRemove(); } },
    );
    return entries;
  };

  // Skróty klawiszowe (poza polami formularzy).
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const mod = event.metaKey || event.ctrlKey;
      // Zapis także z pola formularza (wpisana wartość trafia najpierw do sceny).
      if (mod && !event.shiftKey && !event.altKey && event.key.toLowerCase() === 's') {
        event.preventDefault();
        if (canEdit && dirtyRef.current && !savingRef.current) requestSave();
        return;
      }
      const target = event.target as HTMLElement;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable)) return;
      if (event.key === 'Escape' && scenePick) { setScenePick(null); return; }
      if (event.key === 'Escape' && drawKind) { setDrawKind(null); return; }
      if (mod && event.key.toLowerCase() === 'z') {
        event.preventDefault();
        if (event.shiftKey) doRedo(); else doUndo();
        return;
      }
      if (mod && event.key.toLowerCase() === 'a') {
        event.preventDefault();
        selectInMode(latest.current.map((i) => i.id));
        return;
      }
      if (mod && event.key.toLowerCase() === 'g') {
        event.preventDefault();
        if (canEdit && mode === 'arrange' && selection.length) { if (event.shiftKey) ungroup(); else group(); }
        return;
      }
      if (!selection.length || !canEdit) {
        if (event.key === 'Escape') setSelection([]);
        return;
      }
      if (event.key === 'Delete' || event.key === 'Backspace') { event.preventDefault(); void askRemove(); }
      else if (mod && event.key.toLowerCase() === 'd') { event.preventDefault(); duplicate(); }
      else if (!mod && event.key.toLowerCase() === 'r') { rotateBy(event.shiftKey ? -15 : 15); }
      else if (event.key === 'Escape') setSelection([]);
      else if (event.key === 'PageUp' || event.key === 'PageDown') {
        event.preventDefault();
        const dz = event.key === 'PageUp' ? 0.1 : -0.1;
        updateSelected((i) => (LOCKED_HEIGHT_KINDS.includes(i.kind)
          ? i : { ...i, z: Math.min(50, Math.max(-5, Math.round((i.z + dz) * 1000) / 1000)) }));
      }
      else if (event.key.startsWith('Arrow')) {
        event.preventDefault();
        const step = event.shiftKey ? 1 : 0.1;
        const dx = event.key === 'ArrowLeft' ? -step : event.key === 'ArrowRight' ? step : 0;
        const dy = event.key === 'ArrowUp' ? step : event.key === 'ArrowDown' ? -step : 0;
        updateSelected((i) => ({ ...i, x: Math.round((i.x + dx) * 1000) / 1000, y: Math.round((i.y + dy) * 1000) / 1000 }));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // MARK: Dodawanie elementów

  /** Sale bazowe pod obszary: sala bez rzutu — jej obrys; z rzutem — wybrane części sal albo zakres rzutu. */
  const baseRings = useMemo(() => (plan
    ? venueBases(plan.parts.map((p) => ({ name: p.name, outline: p.outline })), viz?.parts ?? [], lines?.zakres ?? null)
    : room ? [roomPolygon(room)] : []), [plan, viz?.parts, lines, room]);
  /** Zakres sali bazowej (nowy obszar z przycisku, wyrównanie do sali). */
  const baseBounds = useMemo<[number, number, number, number]>(() => {
    if (!plan && room) return roomBaseBounds(room);
    return ringsBounds(baseRings) ?? [-10, -6, 10, 6];
  }, [plan, room, baseRings]);

  /** Ściany sali (odcinki) — przyciąganie okien i drzwi, przejścia; z obszarami sali. */
  const walls = useMemo(() => {
    if (!plan) return room ? roomWallSegments(room, shapes) : [];
    const own = lines?.linie.sciany ?? [];
    return shapes.length ? [...own, ...composeVenueRegion(baseRings, shapes).shapeWalls] : own;
  }, [plan, lines, room, shapes, baseRings]);

  /**
   * Nowy element w punkcie (domyślnie środek widoku): kierunek jak scena (krzesła w rzędach — przodem do sceny), scena przy
   * ścianie — tyłem do niej (u465), dekoracje na powierzchni pod spodem (stół, bufet, scena), okna i drzwi przy najbliższej ścianie.
   */
  const add = (chosen: SceneKind, entry: SceneCatalogItem | null, preset: string | null = null, at?: ScenePoint, standsReady = false) => {
    // Narożnik kratownicy (u526): karta Corner Box albo L wybrana jako „inny sprzęt”.
    const cornerCard = chosen === 'prop' && entry ? trussCornerFromCard(entry.catalog) : null;
    if (cornerCard) { add('truss', entry, trussCornerPreset(cornerCard), at); return; }
    // Kula lustrzana (u452), słupki z kordonem (u454) i telewizor (u460) wybrane jako „inny sprzęt” — od razu jako kula / słupki /
    // telewizor.
    const kind: SceneKind = chosen === 'prop' && entry && isMirrorBallCard(entry.catalog) ? 'mirror_ball'
      : chosen === 'prop' && entry && isStanchionCard(entry.catalog) ? 'stanchion'
        : chosen === 'prop' && entry && isTvCard(entry.catalog) ? 'tv'
          // Meble i parawany (u471): karta mebla albo parawanu wybrana jako „inny sprzęt”.
          : chosen === 'prop' && entry && furnitureCardType(entry.catalog) ? 'furniture'
            // Atrakcje (u477): karta stołu do gry, koła, fotolustra albo ścianki wybrana jako „inny sprzęt”.
            : chosen === 'prop' && entry && attractionCardType(entry.catalog) ? 'attraction' : chosen;
    // Telewizor (u460): najpierw karty stojaków z magazynu (stojak liczy się do listy sprzętu).
    if (kind === 'tv' && !standsReady && !tvStandsRef.current) {
      void loadTvStands().then(() => add(chosen, entry, preset, at, true));
      return;
    }
    // Plakat (u557): najpierw karty statywu z magazynu — płyta, sztyca, przedłużka (do listy sprzętu).
    if (kind === 'banner' && !standsReady && !standCardsRef.current) {
      void loadStandCards().then(() => add(chosen, entry, preset, at, true));
      return;
    }
    // Spadająca gwiazda (u558): najpierw karty z magazynu — gwiazda, ogon i podstawy (do listy sprzętu).
    if (kind === 'scenery' && sceneryPreset(preset)?.piece === FALLING_STAR_PIECE && !standsReady && !starCardsRef.current) {
      void loadStarCards().then(() => add(chosen, entry, preset, at, true));
      return;
    }
    // Stół Gravity FDJT 01 (u560): najpierw karty urządzeń z magazynu — kontroler, mikser, gramofony (do listy sprzętu).
    const gravityDesk = kind === 'dj_booth' && !!entry && djBoothLook(entry.catalog) === 'gravity';
    if (gravityDesk && !standsReady && !gearCardsRef.current) {
      void loadGearCards().then(() => add(chosen, entry, preset, at, true));
      return;
    }
    // Atrakcje (u477): najpierw karty z magazynu — stół według rodzaju z palety, koło, lampa i czasza (do listy sprzętu).
    if (kind === 'attraction' && !standsReady && !attractionCardsRef.current) {
      void loadAttractionCards().then(() => add(chosen, entry, preset, at, true));
      return;
    }
    const picked = kind === 'attraction' && !entry && preset ? attractionCardsRef.current?.types[preset as AttractionType] ?? null : entry;
    const point = at ?? viewRef.current?.center() ?? { x: 0, y: 0 };
    const rotation = kind === 'stage' ? 0 : kind === 'seating' ? normalizeDegrees((stage?.rotation ?? 0) + 180) : stage?.rotation ?? 0;
    const item = newSceneItem(kind, { ...point, rotation }, picked, newId(), stageHeight, preset);
    // Bawiący się goście (u559): na parkiecie pod punktem — cały parkiet, stopy na wierzchu płyty.
    const floorFit = kind === 'dancers' ? danceFloorFit(latest.current, item.x, item.y) : null;
    if (floorFit) Object.assign(item, { x: floorFit.x, y: floorFit.y, rotation: floorFit.rotation, params: { ...item.params, length: floorFit.length, width: floorFit.width } });
    // Scena przy ścianie (u465): tyłem do niej, przodem do sali.
    if (kind === 'stage') Object.assign(item, stagePlacement(item.x, item.y, Number(item.params.depth) || 4, walls));
    if (kind === 'table_round' || kind === 'table_rect') {
      item.name = `Stół ${latest.current.filter((i) => i.kind === 'table_round' || i.kind === 'table_rect').length + 1}`;
    }
    if (kind === 'buffet') item.name = `Bufet ${latest.current.filter((i) => i.kind === 'buffet').length + 1}`;
    if (STACKABLE_KINDS.includes(kind)) item.z = surfaceTop(item.x, item.y, latest.current);
    if (floorFit) item.z = Math.max(item.z, floorFit.z);
    // Scenografia (u523): góra nad ekranem — na wysokości boków nad podłogą albo sceną.
    if (kind === 'scenery' && sceneryOf(item).top) item.z = Math.round((item.z + SCENERY.set.topZ) * 1000) / 1000;
    // Wieża (u430): na podłodze albo na scenie pod punktem; podstawa aluminiowa z magazynu.
    if (isTrussTower(item)) {
      item.z = surfaceTop(item.x, item.y, latest.current);
      const base = towerPartsRef.current?.bases.alu60;
      if (base) item.params.base_id = base.equipmentId;
    }
    if (kind === 'tv') {
      const card = tvStandsRef.current?.[item.params.stand === 'm1950e' ? 'm1950e' : 'ava1500'];
      if (card) item.params.stand_id = card.equipmentId;
    }
    if (kind === 'banner' && bannerStands(bannerOf(item)).length) Object.assign(item.params, bannerCardPatch(item.params, standCardsRef.current));
    if (kind === 'scenery' && item.params.piece === FALLING_STAR_PIECE) Object.assign(item.params, fallingStarCardPatch(item.params, starCardsRef.current));
    if (gravityDesk) Object.assign(item.params, djGearCardPatch(item.params, gearCardsRef.current, djDeskOf(item).gear));
    // Atrakcje (u477): koło na stole do ruletki, lampa i czasza przy fotolustrze — karty z magazynu do listy sprzętu.
    if (kind === 'attraction') {
      const extra = attractionCardsRef.current;
      if (item.params.type === 'roulette' && extra?.types.wheel) item.params.wheel_id = extra.types.wheel.equipmentId;
      if (item.params.type === 'mirror' && extra?.lamp) item.params.lamp_id = extra.lamp.equipmentId;
      if (item.params.type === 'mirror' && extra?.dish) item.params.dish_id = extra.dish.equipmentId;
    }
    // Ekran zwijany z sufitu (u475): kaseta na suficie sali (najniższy sufit wybranych części, bez rzutu — wysokość sali; jak
    // słupy w widoku 3D).
    if (kind === 'projection_screen') item.z = sceneCeiling(plan?.parts ?? null, viz?.parts ?? [], plan ? null : room);
    if (WALL_KINDS.includes(kind)) {
      const stuck = snapToWall(item.x, item.y, walls, at ? 1.5 : 1000);
      if (stuck) Object.assign(item, { x: stuck.x, y: stuck.y, rotation: stuck.rotation });
    }
    if (picked) setCatalog((current) => ({ ...current, [picked.equipmentId]: picked }));
    apply([...latest.current, item]);
    setSelection([item.id]);
  };

  /** Pozycja palety: kliknięcie (środek widoku) albo upuszczenie na scenę (`at`). */
  const choosePalette = (choice: PaletteChoice, at?: ScenePoint) => {
    if (!canEdit) return;
    if (choice.block) { insertBlock(choice.block, at); return; }
    if (choice.composition) { insertComposition(choice.composition, at); return; }
    if (choice.kind === 'scenery' && choice.preset?.startsWith('set:')) { insertScenerySet(at); return; }
    const bannerCount = choice.kind === 'banner' ? bannerRowPreset(choice.preset ?? null) : null;
    if (bannerCount) { insertBannerRow(bannerCount, at); return; }
    const info = sceneKindInfo(choice.kind);
    if (info.equipmentKind === null) { add(choice.kind, null, choice.preset ?? null, at); return; }
    // Narożnik kratownicy (u526): karta Corner Box / L z magazynu (bez karty — sam narożnik, poza listą sprzętu).
    const corner = choice.kind === 'truss' ? trussCornerFromPreset(choice.preset ?? null) : null;
    if (corner) {
      const preset = trussCornerPreset(corner);
      void loadTowerParts().then((parts) => add('truss', parts.corners[corner] ?? null, preset, at));
      return;
    }
    // Sprzęt z wyszukiwania w całym magazynie (u425) — wpis katalogu przychodzi z palety.
    const entry = choice.entry ?? (choice.equipmentId ? allCatalog[choice.equipmentId] : null);
    // Wieża (u430): najpierw karty odcinków i podstaw z magazynu.
    if (entry && choice.kind === 'truss' && choice.preset === 'tower') void loadTowerParts().then(() => add('truss', entry, 'tower', at));
    else if (entry) add(choice.kind, entry, null, at);
    else setPicker({ kind: choice.kind });
  };

  const pick = (entry: SceneCatalogItem) => {
    if (!picker) return;
    if (picker.replace) {
      setCatalog((current) => ({ ...current, [entry.equipmentId]: entry }));
      // Kula lustrzana (u452): średnica z nowej karty — parametr tylko bez karty; telewizor (u460) — przekątna tak samo.
      const replaced = latest.current.find((i) => i.id === picker.replace);
      const params = replaced?.kind === 'mirror_ball' && entry.catalog.size_m ? withoutParam(replaced.params, 'diameter')
        : replaced?.kind === 'tv' && tvCardInches(entry.catalog, tvLibrary(entry.catalog)) !== null ? withoutParam(replaced.params, 'diagonal')
          // Meble i parawany (u471): rodzaj i wygląd z nowej karty, wymiary z karty (bez własnych).
          : replaced?.kind === 'furniture' ? furnitureFromCard(replaced.params, entry.catalog)
            // Atrakcje (u477): rodzaj z nowej karty (inny rodzaj — bez jego ustawień), wymiary z karty.
            : replaced?.kind === 'attraction' ? attractionFromCard(replaced.params, entry.catalog)
              // Stół Gravity FDJT 01 (u560): karty urządzeń z magazynu; inne stanowisko — bez ustawień stołu.
              : replaced?.kind === 'dj_booth' ? djDeskFromCard(replaced.params, entry.catalog, gearCardsRef.current) : null;
      update(picker.replace, { equipmentId: entry.equipmentId, name: entry.catalog.name, ...(params ? { params } : {}) });
      if (replaced?.kind === 'dj_booth' && djBoothLook(entry.catalog) === 'gravity' && !gearCardsRef.current) {
        const id = picker.replace;
        void loadGearCards().then((cards) => {
          const now = latest.current.find((i) => i.id === id);
          if (now && now.equipmentId === entry.equipmentId) update(id, { params: djDeskFromCard(now.params, entry.catalog, cards) });
        });
      }
    } else {
      add(picker.kind, entry);
    }
    setPicker(null);
  };

  /** Rozstawienie stołów w siatce w środku widoku (okrągłe albo prostokątne); przejście inne niż w sali — własne stołów. */
  const addTables = (spec: TableSpec) => {
    const center = viewRef.current?.center() ?? { x: 0, y: 0 };
    const chairs = spec.seats > 0 ? 2 * CHAIR_ZONE_M : 0;
    const pitchX = (spec.shape === 'round' ? spec.diameter : spec.width) + (spec.shape === 'round' ? chairs : spec.sides > 0 && spec.seatsPerSide > 0 ? (spec.sides >= 2 ? 2 : 1) * CHAIR_ZONE_M : 0) + spec.gap;
    const pitchY = (spec.shape === 'round' ? spec.diameter + chairs : spec.length) + spec.gap;
    const rows = Math.ceil(spec.count / spec.perRow);
    const start = latest.current.filter((i) => i.kind === 'table_round' || i.kind === 'table_rect').length;
    const created: SceneItem[] = [];
    for (let k = 0; k < spec.count; k++) {
      const row = Math.floor(k / spec.perRow);
      const col = k % spec.perRow;
      const kind = spec.shape === 'round' ? 'table_round' : 'table_rect';
      const item = newSceneItem(kind, {
        x: center.x + (col - (spec.perRow - 1) / 2) * pitchX, y: center.y - (row - (rows - 1) / 2) * pitchY, rotation: stage?.rotation ?? 0,
      }, null, newId());
      item.params = spec.shape === 'round'
        ? { diameter: spec.diameter, seats: spec.seats }
        : { length: spec.length, width: spec.width, seats_per_side: spec.seatsPerSide, sides: spec.sides };
      if (Math.abs(spec.gap - passage) > 0.005) {
        item.params.passage = Math.round(Math.min(CLEARANCE_LIMITS.max, Math.max(CLEARANCE_LIMITS.min, spec.gap)) * 100) / 100;
      }
      item.name = `Stół ${start + k + 1}`;
      created.push(item);
    }
    apply([...latest.current, ...created]);
    setTablesOpen(false);
  };

  // MARK: Rzut, części sal, powiązania

  /** Części sal rzutu — od razu na serwerze (scena w edytorze zostaje, także z niezapisanymi zmianami). */
  const setParts = async (parts: string[]) => {
    if (!plan) return;
    try {
      const reply = await visualizationPost('update', { id, revision: revision.current, planId: plan.id, parts });
      revision.current = reply.revision;
      await load(true);
    } catch (error) {
      showSnackbar(errorText(error, 'Nie udało się zapisać sal.'), 'error');
    }
  };

  /** Wymiary sali bez rzutu (zapis razem ze sceną). */
  const changeRoom = (key: 'length' | 'width' | 'height', value: number) => {
    if (!room || !Number.isFinite(value)) return;
    const spec = ROOM_LIMITS[key];
    const next = { ...room, [key]: Math.min(spec.max, Math.max(spec.min, Math.round(value * 100) / 100)) };
    const checked = checkSceneRoom(next);
    if (!checked.room) { showSnackbar(checked.error || 'Nieprawidłowe wymiary sali.', 'error'); return; }
    record(snapshot());
    setRoom(checked.room);
  };

  /** Stan przed przeciąganiem narożnika albo kształtu sali (jeden krok cofania na całe przeciągnięcie). */
  const roomBase = useRef<EditorSnapshot | null>(null);
  /**
   * Kształt sali (narożniki, łuki, kształty dodawane i odejmowane) z widoku albo panelu: na żywo, `commit` — koniec zmiany
   * ze sprawdzeniem (nieprawidłowy kształt wraca do stanu sprzed zmiany).
   */
  const changeShape = (next: SceneRoom, commit: boolean) => {
    if (!commit) {
      if (!roomBase.current) roomBase.current = snapshot();
      setRoom(next);
      return;
    }
    const before = roomBase.current ?? snapshot();
    roomBase.current = null;
    const checked = checkSceneRoom(next);
    const withShapes = checked.room ? checkSceneShapes(shapesRef.current, checked.room) : null;
    if (!checked.room || withShapes?.error) {
      setRoom(before.room);
      showSnackbar(checked.error || withShapes?.error || 'Nieprawidłowy kształt sali.', 'error');
      return;
    }
    record(before);
    setRoom(checked.room);
  };

  /**
   * Obszary sali z widoku (rysowanie, przesuwanie, rozmiar) albo panelu: na żywo, `commit` — koniec zmiany ze sprawdzeniem
   * (nieprawidłowe — powrót do stanu sprzed zmiany) i jeden krok cofania.
   */
  const changeShapes = (next: SceneRoomShape[], commit: boolean) => {
    if (!commit) {
      if (!roomBase.current) roomBase.current = snapshot();
      setShapes(next);
      return;
    }
    const before = roomBase.current ?? snapshot();
    roomBase.current = null;
    const checked = checkSceneShapes(next, plan ? null : roomRef.current);
    if (checked.error) {
      setShapes(before.shapes);
      showSnackbar(checked.error, 'error');
      return;
    }
    if (JSON.stringify(checked.shapes) === JSON.stringify(before.shapes)) { setShapes(checked.shapes); return; }
    record(before);
    setShapes(checked.shapes);
  };

  /** Sala bazowa znów prostokątem (bez narożników i łuków, wymiary obrysu); obszary zostają. */
  const resetOutline = () => {
    if (!room?.outline) return;
    const [x0, y0, x1, y1] = roomBaseBounds(room);
    changeShape({ ...room, outline: null, arcs: null, length: Math.round((x1 - x0) * 100) / 100, width: Math.round((y1 - y0) * 100) / 100 }, true);
  };

  /** „Dodaj” / „Odejmij” / „Część wspólna” z przycisku — obszar od razu widoczny, do przesunięcia na widoku. */
  const addRoomShape = (op: RoomShapeOp, kind: RoomShapeKind) => {
    if (!canEdit) return;
    const list = shapesRef.current;
    if (list.length >= ROOM_MAX_SHAPES) { showSnackbar(`Najwyżej ${ROOM_MAX_SHAPES} obszarów sali.`, 'error'); return; }
    changeShapes([...list, newRoomShape(baseBounds, op, kind, `k${newId().slice(0, 10)}`)], true);
  };
  const updateRoomShape = (shapeId: string, patch: Partial<SceneRoomShape>) => {
    changeShapes(shapesRef.current.map((s) => (s.id === shapeId ? { ...s, ...patch } : s)), true);
  };
  const removeRoomShape = (shapeId: string) => {
    changeShapes(shapesRef.current.filter((s) => s.id !== shapeId), true);
  };
  const alignShape = (shapeId: string, how: RoomShapeAlign) => {
    changeShapes(shapesRef.current.map((s) => (s.id === shapeId ? alignRoomShape(s, baseBounds, how) : s)), true);
  };
  /** Kolejność obszarów (działają po kolei, jak warstwy): `delta` −1 — wcześniej, +1 — później. */
  const moveRoomShape = (shapeId: string, delta: number) => {
    const list = [...shapesRef.current];
    const from = list.findIndex((s) => s.id === shapeId);
    const to = from + delta;
    if (from < 0 || to < 0 || to >= list.length) return;
    [list[from], list[to]] = [list[to], list[from]];
    changeShapes(list, true);
  };

  /** Zmiana trybu: zaznaczenie, rysowanie i wskazywanie na widoku — od nowa (elementy drugiego trybu są zablokowane). */
  const switchMode = (next: EditorMode) => {
    if (next === mode) return;
    setMode(next);
    setSelection([]);
    setDrawKind(null);
    setScenePick(null);
  };
  /** Zaznaczenie z widoku tylko w elementach bieżącego trybu (grupa z elementami sali i aranżacji — bez tych drugich). */
  const selectInMode = (ids: string[]) => {
    if (ids.length) setReferenceSelected(false);
    const allowed = new Set(latest.current.filter((i) => isRoomKind(i.kind) === (mode === 'room')).map((i) => i.id));
    setSelection(ids.filter((itemId) => allowed.has(itemId)));
  };

  /** Środek sali przed zmianą — po wczytaniu nowej sali elementy przesuwają się o różnicę środków. */
  const recentre = useRef<ScenePoint | null>(null);

  /** Zmiana sali: zapis razem z bieżącą sceną (niezapisane zmiany nie giną); przesunięcie elementów — do zapisania. */
  const changeVenue = async (venue: VenueChoice) => {
    setVenueOpen(false);
    const before = venueBounds(lines, (plan?.parts ?? []).map((p) => ({ outline: p.outline })), plan ? null : room);
    showLoader('Zmieniam salę', 'Proszę chwilę poczekać...');
    try {
      const scene = sceneDoc(latest.current, roomRef.current, settingsRef.current, namesRef.current, shapesRef.current);
      const reply = await visualizationPost('update', { id, revision: revision.current, venue, scene });
      revision.current = reply.revision;
      recentre.current = before ? { x: (before[0] + before[2]) / 2, y: (before[1] + before[3]) / 2 } : null;
      setLines(null);
      setDrawKind(null);
      await load();
      showSnackbar('Sala zmieniona', 'success');
    } catch (error) {
      showSnackbar(errorText(error, 'Nie udało się zmienić sali.'), 'error');
    } finally {
      hideLoader();
    }
  };

  useEffect(() => {
    const from = recentre.current;
    const current = payload?.plan ?? null;
    if (!from || !payload) return;
    if (current?.lines && !lines) return;
    recentre.current = null;
    const after = venueBounds(lines, (current?.parts ?? []).map((p) => ({ outline: p.outline })), current ? null : room);
    if (!after || (!latest.current.length && !shapesRef.current.length)) return;
    const dx = (after[0] + after[2]) / 2 - from.x;
    const dy = (after[1] + after[3]) / 2 - from.y;
    if (Math.abs(dx) < 0.01 && Math.abs(dy) < 0.01) return;
    apply(latest.current.map((i) => ({ ...i, x: Math.round((i.x + dx) * 1000) / 1000, y: Math.round((i.y + dy) * 1000) / 1000 })));
    // Obszary sali przesuwają się razem z elementami.
    if (shapesRef.current.length) {
      setShapes(shapesRef.current.map((s) => ({ ...s, x: Math.round((s.x + dx) * 1000) / 1000, y: Math.round((s.y + dy) * 1000) / 1000 })));
    }
    const manual = settingsRef.current.axis;
    if (manual) setSettings((current) => ({ ...current, axis: { ...manual, x: Math.round((manual.x + dx) * 1000) / 1000, y: Math.round((manual.y + dy) * 1000) / 1000 } }));
  }, [payload, lines, room, apply]);

  const rename = async () => {
    const clean = name.trim();
    if (!viz || !clean || clean === viz.name) return;
    try {
      await visualizationPost('update', { id, name: clean });
      await load(true);
    } catch (error) {
      showSnackbar(errorText(error, 'Nie udało się zmienić nazwy.'), 'error');
    }
  };

  const link = async (patch: { offerId?: string | null; eventId?: string | null }) => {
    try {
      await visualizationPost('update', { id, ...patch });
      await load(true);
      showSnackbar('Powiązanie zapisane', 'success');
    } catch (error) {
      showSnackbar(errorText(error, 'Nie udało się zapisać powiązania.'), 'error');
    }
  };

  /** „Publiczna” (u393): widoczna dla wszystkich z dostępem do wizualizacji. */
  const setPublic = async (isPublic: boolean) => {
    showLoader(isPublic ? 'Udostępniam publicznie' : 'Zmieniam na prywatną', 'Proszę chwilę poczekać...');
    try {
      await visualizationPost('update', { id, isPublic });
      await load(true);
      showSnackbar(isPublic ? 'Wizualizacja publiczna — widzą ją wszyscy z dostępem do wizualizacji' : 'Wizualizacja prywatna', 'success');
    } catch (error) {
      showSnackbar(errorText(error, 'Nie udało się zmienić widoczności.'), 'error');
    } finally {
      hideLoader();
    }
  };

  /** Po przypisaniu innemu pracownikowi prywatna wizualizacja może zniknąć z mojego dostępu — wtedy powrót do listy. */
  const assigned = async (person: string) => {
    setAssignOpen(false);
    showSnackbar(`Przypisano: ${person}`, 'success');
    try {
      await visualizationGet('get', { id });
    } catch {
      leavingRef.current = true;
      onBack();
      return;
    }
    await load(true);
  };

  // MARK: Przeliczenie, magazyn, link

  const build = async () => {
    // Przeliczenie liczy scenę zapisaną na serwerze — niezapisane zmiany najpierw do zapisu.
    if (dirtyRef.current && !(await save())) return;
    const state = background.current;
    if (state.timer !== null) { window.clearTimeout(state.timer); state.timer = null; }
    if (state.running) {
      state.again = true;
      showSnackbar('Widoki przeliczają się już w tle — odświeżą się same.', 'warning');
      return;
    }
    state.running = true;
    showLoader('Przeliczam wizualizację', 'Wizualizator liczy pliki dla Capture i MAPP 3D, widoki i model 3D — to może potrwać kilka minut...');
    try {
      const reply = await buildInBackground(id);
      setBuildError(null);
      await load(true);
      if (reply.problems.length) showSnackbar(`Przeliczono z uwagami: ${reply.problems[0]}`, 'warning', 8000);
      else showSnackbar('Wizualizacja przeliczona', 'success');
    } catch (error) {
      const text = errorText(error, 'Nie udało się przeliczyć wizualizacji.');
      setBuildError(text);
      showSnackbar(text, 'error');
    } finally {
      hideLoader();
      state.running = false;
      if (state.again) { state.again = false; scheduleRefresh(); }
    }
  };

  const send = async (eventId?: string) => {
    showLoader('Wysyłam do magazynu', 'Kopiuję pliki do folderu „Wizualizacja” w plikach eventu...');
    try {
      const reply = await visualizationPost('send', { id, ...(eventId ? { eventId } : {}) });
      await load(true);
      showSnackbar(`Pliki w evencie: folder „${reply.folder}” (${reply.copied})`, 'success');
    } catch (error) {
      showSnackbar(errorText(error, 'Nie udało się wysłać plików do eventu.'), 'error');
    } finally {
      hideLoader();
    }
  };

  const share = async (enabled: boolean) => {
    try {
      const reply = await visualizationPost('share', { id, enabled });
      await load(true);
      if (reply.shareUrl) {
        await navigator.clipboard?.writeText(reply.shareUrl).catch(() => undefined);
        showSnackbar('Link dla klienta skopiowany', 'success');
      } else {
        showSnackbar('Link wyłączony', 'success');
      }
    } catch (error) {
      showSnackbar(errorText(error, 'Nie udało się zmienić linku.'), 'error');
    }
  };

  const allCatalog = useMemo(() => {
    const map = { ...catalog };
    for (const item of fullCatalog) map[item.equipmentId] = item;
    return map;
  }, [catalog, fullCatalog]);
  const allCatalogRef = useRef(allCatalog);
  allCatalogRef.current = allCatalog;
  const catalogEntry = useCallback((i: SceneItem) => (i.equipmentId ? allCatalog[i.equipmentId]?.catalog ?? null : null), [allCatalog]);
  /** Ekran otwarty w „Makiecie ekranu” (u496) — ten sam obiekt, dopóki ekran się nie zmienia (rysunek bez zbędnych powtórzeń). */
  const screenGroupJson = screenDialog ? JSON.stringify(screenGroupOf(items, catalogEntry, screenDialog)) : 'null';
  const screenGroup = useMemo(() => JSON.parse(screenGroupJson) as ReturnType<typeof screenGroupOf>, [screenGroupJson]);
  /** Ten sam ekran z przerwami między ekranami włączonymi albo wyłączonymi (u497) — podgląd w makiecie przed zapisem. */
  const regroupScreen = useCallback((gaps: boolean) => {
    if (!screenDialog) return null;
    const current = screenGroupOf(items, catalogEntry, screenDialog);
    return current ? screenGroupOf(withSpanGaps(items, current.panels.map((panel) => panel.id), gaps), catalogEntry, screenDialog) : null;
  }, [items, catalogEntry, screenDialog]);
  const entries = useMemo(() => Object.fromEntries(Object.values(allCatalog).map((i) => [i.equipmentId, i.catalog])), [allCatalog]);
  const counts = useMemo(() => sceneEquipmentCounts({ format: VISUALIZATION_SCENE_FORMAT, version: 1, items }, entries), [items, entries]);
  const seats = sceneSeats({ format: VISUALIZATION_SCENE_FORMAT, version: 1, items });
  const selected = items.find((i) => i.id === selectedId) || null;
  // Panele elementów: zaznaczony element albo (u461) każdy element zaznaczonej grupy jeden pod drugim.
  const selectedItems = useMemo(() => {
    const chosen = new Set(selection);
    return items.filter((i) => chosen.has(i.id));
  }, [items, selection]);
  const tableSelected = selectedItems.some((i) => i.kind === 'table_round' || i.kind === 'table_rect');
  // Wspólny obraz na zaznaczone ekrany (u461): co najmniej dwa ekrany (LED, telewizory, ścianki) w zaznaczeniu.
  const spanScreens = selectedItems.filter((i) => canHaveGraphic(i));
  const sharedSpan = (() => {
    if (spanScreens.length < 2) return null;
    const key = itemSpan(spanScreens[0]);
    const image = itemGraphic(spanScreens[0]);
    if (!key || spanScreens.some((i) => itemSpan(i) !== key || itemGraphic(i) !== image)) return null;
    return screenSpans(items, catalogEntry).get(spanScreens[0].id) ?? null;
  })();
  const screensInfo = spanScreens.length >= 2 ? {
    count: spanScreens.length, video: spanScreens.every((i) => VIDEO_KINDS.includes(i.kind)), canvas: sharedSpan?.canvas ?? null,
    url: sharedSpan && itemGraphic(spanScreens[0]) ? graphicUrls[itemGraphic(spanScreens[0])!] ?? null : null,
    playing: !!sharedSpan && !!itemVideo(spanScreens[0]), has: spanScreens.some((i) => !!itemGraphic(i)),
    onImage: () => chooseSpan(false), onVideo: () => chooseSpan(true), onRemove: removeSpan,
  } : null;
  /**
   * Panel właściwości elementu: zaznaczony element albo (u461) element zaznaczonej grupy w stosie paneli — wtedy „Powiel”,
   * „Powiel symetrycznie” i „Usuń” dotyczą tylko tego elementu.
   */
  const itemPanel = (item: SceneItem, inGroup: boolean) => {
    const ids = [item.id];
    const table = item.kind === 'table_round' || item.kind === 'table_rect';
    return (
      <ItemPanel key={item.id} item={item} entry={item.equipmentId ? allCatalog[item.equipmentId] ?? null : null} canEdit={canEdit}
        ceiling={ceiling} onChange={(patch) => update(item.id, patch)} onRemove={() => { void askRemove(ids); }}
        onLive={(params, commit) => changeLights(new Map([[item.id, params]]), commit)}
        onLock={canEdit ? (locked) => setLocked(ids, locked) : null}
        cabinetFocus={cabinetFocus?.id === item.id ? cabinetFocus : null} support={standSupport(item, items)}
        rider={riderFor(item)} stairs={stairsFor(item)} stageFront={stageFrontFor(item)}
        tvFloor={item.kind === 'tv' ? surfaceTop(item.x, item.y, items, item.id) : 0}
        owned={(equipmentId) => allCatalog[equipmentId]?.catalog.quantity_owned ?? null}
        onEditDecor={decor ? () => setComposer({ itemId: item.id }) : null}
        onDecorTables={item.decor ? () => placeOnTables(item.decor!, item.name, typeof item.params.library === 'string' ? item.params.library : null) : null}
        tableWare={tableWare} towerParts={towerParts} tvStands={tvStands} attractionCards={attractionCards} nameOf={(equipmentId) => allCatalog[equipmentId]?.catalog.name.trim() ?? null}
        standCards={standCards} stand={standFor(item)} starCards={starCards} onStarCards={loadStarCards} gearCards={gearCards} onGearCards={loadGearCards}
        onWare={(entry) => setCatalog((current) => ({ ...current, [entry.equipmentId]: entry }))}
        onDressTables={table ? () => dressAllTables(item) : null}
        onFitFloor={item.kind === 'dancers' ? fitDancers(item) : null}
        onDuplicate={inGroup ? () => applyCopies(duplicateNearby(latest.current, ids, namesRef.current, newId)) : duplicate}
        onEquipment={() => setPicker({
          kind: item.kind, replace: item.id,
          ...(item.kind === 'furniture' ? { query: furnitureQuery(furnitureOf(item, null).type) }
            : item.kind === 'attraction' ? { query: attractionQuery(attractionOf(item, null).type) }
              : PICKER_QUERY[item.kind] ? { query: PICKER_QUERY[item.kind] } : {}),
        })}
        axis={axis} onMirror={inGroup ? () => applyCopies(mirrorSelection(latest.current, ids, namesRef.current, axis, newId)) : mirror}
        standing={standing}
        reference={settings.reference} onReferenceDistance={(v) => setReferenceDistance(item.id, v)}
        surface={{ url: (path) => graphicUrls[path] ?? null, upload: uploadFloorSample }}
        dmx={item.kind === 'fixture' ? { rows: dmxRows(items, catalogEntry), free: () => freePatch(latest.current, catalogEntry, item.id) } : null}
        lightFields={item.kind === 'fixture' ? lightFields([item]) : null}
        graphic={canHaveGraphic(item) ? {
          url: itemGraphic(item) ? graphicUrls[itemGraphic(item)!] ?? null : null, has: !!itemGraphic(item),
          onChoose: () => chooseGraphic(item.id), onRemove: () => removeGraphic(item.id),
          mockup: screenGroupOf(items, catalogEntry, item.id) ? () => setScreenDialog(item.id) : null,
          screen: VIDEO_KINDS.includes(item.kind) ? {
            video: !!itemVideo(item), level: screenLevel(item), onChooseVideo: () => chooseVideo(item.id),
            onLevel: (v, commit) => changeScreenLevel(item.id, v, commit),
            copies: item.kind === 'led_wall' && itemGraphic(item) ? screenProps(item.id).length : 0,
            onCopy: () => copyToScreens(item.id),
          } : null,
          shared: itemSpan(item) !== null,
          mirror: isScreenProp(item, catalogEntry(item)) ? (() => {
            const source = itemMirror(item) ? items.find((i) => i.id === itemMirror(item)) ?? null : null;
            const main = mainScreenOf(items);
            return { source: source?.name ?? null, main: main && main.id !== item.id ? main.name : null, onMirror: () => mirrorMain(item.id), onStop: () => stopMirror(item.id) };
          })() : null,
        } : null}
        passage={passage} passageStatus={PASSAGE_KINDS.includes(item.kind) ? passageStatus(item) : null}
        group={!inGroup && groupPath(item).length ? {
          name: groupNames[groupPath(item)[0]] || 'Grupa', onSelect: () => setSelection(clickSelection(items, item.id)),
        } : null} />
    );
  };
  const wareAsked = useRef(false);
  useEffect(() => {
    if (!tableSelected || wareAsked.current) return;
    wareAsked.current = true;
    const find = (q: string) => visualizationGet('equipment', { q }).then((data) => (data.items || []) as SceneCatalogItem[]).catch(() => []);
    void Promise.all([find(TABLEWARE_SEARCH.charger), find(TABLEWARE_SEARCH.flute)]).then(([chargers, flutes]) => setTableWare({
      chargers: chargers.filter((i) => isChargerCard(i.catalog.name)), flutes: flutes.filter((i) => isFluteCard(i.catalog.name)),
    }));
  }, [tableSelected]);
  const trussSelected = selectedItems.some((i) => i.kind === 'truss');
  useEffect(() => {
    if (trussSelected && canEdit) void loadTowerParts();
  }, [trussSelected, canEdit, loadTowerParts]);
  const tvSelected = selectedItems.some((i) => i.kind === 'tv');
  useEffect(() => {
    if (tvSelected && canEdit) void loadTvStands();
  }, [tvSelected, canEdit, loadTvStands]);
  const fixtureSelected = selectedItems.some((i) => i.kind === 'fixture' || i.kind === 'banner');
  useEffect(() => {
    if (fixtureSelected && canEdit) void loadStandCards();
  }, [fixtureSelected, canEdit, loadStandCards]);
  const attractionSelected = selectedItems.some((i) => i.kind === 'attraction');
  useEffect(() => {
    if (attractionSelected && canEdit) void loadAttractionCards();
  }, [attractionSelected, canEdit, loadAttractionCards]);
  /** Środek sali (oś bez sceny, „Środek sali”). */
  const venueCenter = useMemo(() => {
    const b = venueBounds(lines, (plan?.parts ?? []).map((p) => ({ outline: p.outline })), plan ? null : room, shapes);
    if (b) return { x: (b[0] + b[2]) / 2, y: (b[1] + b[3]) / 2 };
    return { x: 0, y: 0 };
  }, [lines, plan, room, shapes]);
  const axis = useMemo(() => sceneAxis({ items, axis: settings.axis }, venueCenter), [items, settings.axis, venueCenter]);
  const passage = settings.clearance ?? CLEARANCE_DEFAULT_M;
  const standing = useMemo(() => standingAreas(items), [items]);
  /** Pierścienie przejść (panel stołu: przejście zachowane albo co je zabiera). */
  const clearance = useMemo(() => clearanceCheck(items, catalogEntry, passage, walls), [items, catalogEntry, passage, walls]);
  const units = useMemo(() => selectionUnits(items, selection), [items, selection]);
  const groups = useMemo(() => groupTree(items, groupNames), [items, groupNames]);
  const passageStatus = (item: SceneItem): { conflict: boolean; text: string } => {
    const ring = clearance.rings.find((r) => r.id === item.id);
    if (!ring) return { conflict: false, text: 'Bez krzeseł — bez pierścienia przejścia.' };
    if (!ring.conflict) return { conflict: false, text: 'Przejście zachowane — pierścień zielony (warstwa „Przejścia”).' };
    const names = ring.blockers.map((b) => (b === CLEARANCE_WALL ? 'ściana sali' : items.find((i) => i.id === b)?.name ?? '')).filter(Boolean);
    return { conflict: true, text: `Za mało przejścia: ${names.join(', ')}.` };
  };
  const powerUse = useMemo(() => powerLoad(items, (i) => (i.equipmentId ? allCatalog[i.equipmentId]?.catalog ?? null : null), power?.points ?? []),
    [items, allCatalog, power]);
  /** Zmiana źródła prądu w lokalizacji (położenie, zdjęcie z planu, nowe źródło) — od razu, poza cofaniem sceny. */
  const powerOp = async (body: Record<string, unknown>) => {
    showLoader('Zapisuję źródło prądu', 'Zapis w lokalizacji...');
    try {
      const reply = await visualizationPost('power', { id, ...body });
      setPower(reply.power ?? null);
      showSnackbar('Źródło prądu zapisane w lokalizacji', 'success');
    } catch (error) {
      showSnackbar(errorText(error, 'Nie udało się zapisać źródła prądu.'), 'error');
    } finally {
      hideLoader();
    }
  };
  const onPick = (at: ScenePoint) => {
    const current = scenePick;
    setScenePick(null);
    if (!current) return;
    if (current.kind === 'axis') { changeSettings({ axis: { x: at.x, y: at.y, rotation: axis.rotation } }); return; }
    if (current.kind === 'reference') {
      // Linia odniesienia: najbliższa ściana (sala po stronie dodatniej — środek sali).
      // Bez ściany w pobliżu (u541) — linia 4 m przez kliknięty punkt, równoległa do frontu sceny; potem można ją przesunąć i obrócić.
      const found = referenceFromWalls(walls, at.x, at.y, venueCenter, 1.5) ?? referenceThrough(at.x, at.y, axis.rotation);
      changeSettings({ reference: found });
      setReferenceSelected(true);
      return;
    }
    const spot = { x: at.x, y: at.y, rotation: axis.rotation };
    if (current.kind === 'place') powerOp({ action: 'place', key: current.key, at: spot });
    else powerOp({ action: 'add', voltage: current.voltage, rating: current.rating, quantity: 1, at: spot });
  };
  const pickHint = !scenePick ? null : scenePick.kind === 'axis'
    ? 'Kliknij na podłodze punkt osi symetrii (kierunek osi — w panelu „Sala”). Esc — anuluj.'
    : scenePick.kind === 'reference'
      ? 'Kliknij przy ścianie, od której mają się liczyć odległości (np. ściana przy ekranie), albo w dowolnym miejscu podłogi — linia równoległa do frontu sceny. Esc — anuluj.'
    : scenePick.kind === 'place'
      ? 'Kliknij na podłodze miejsce tego źródła prądu (zapis w lokalizacji). Esc — anuluj.'
      : `Kliknij na podłodze miejsce nowego ${scenePick.voltage === 230 ? 'gniazda 230 V' : `przyłącza 400 V ${scenePick.rating} A`} (zapis w karcie sali lokalizacji). Esc — anuluj.`;

  if (!payload || !viz) {
    return <div className="flex h-64 items-center justify-center"><div className="h-6 w-6 animate-spin rounded-full border-b-2 border-[#d3bb73]" /></div>;
  }

  const saveText = saving ? 'Zapisywanie…' : dirty ? 'Niezapisane zmiany' : 'Zapisano';
  const files = viz.build?.files || {};
  const heightLimit = plan?.parts.filter((p) => viz.parts.length === 0 || viz.parts.includes(p.name)).map((p) => p.heightM).filter((h): h is number => !!h);
  const ceiling = heightLimit && heightLimit.length ? Math.min(...heightLimit) : !plan && room ? room.height : null;

  return (
    <div className="flex h-[calc(100vh-7rem)] min-h-[560px] flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={secondaryButton} onClick={leave}><ArrowLeft className="h-4 w-4" />Wizualizacje</button>
        <input className={`${inputClass} max-w-xs font-medium`} value={name} disabled={!canEdit} onChange={(e) => setName(e.target.value)}
          onBlur={rename} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} aria-label="Nazwa wizualizacji" />
        <span className={`text-xs ${dirty ? 'text-amber-300' : 'text-[#e5e4e2]/50'}`}>{saveText}</span>
        <div className="flex overflow-hidden rounded-lg border border-[#d3bb73]/30 text-sm" role="tablist" aria-label="Tryb edytora">
          {MODES.map((m) => (
            <VisualizationHint key={m.mode} placement="bottom" title={m.label} text={m.hint}>
              <button type="button" role="tab" aria-selected={mode === m.mode} onClick={() => switchMode(m.mode)}
                className={`px-3 py-1.5 ${mode === m.mode ? 'bg-[#d3bb73] text-[#1c1f33]' : 'text-[#d3bb73] hover:bg-[#d3bb73]/10'}`}>{m.label}</button>
            </VisualizationHint>
          ))}
        </div>
        <VisualizationHint placement="bottom" title="Na żywo z Mavinci LIVE"
          text="Światła z Light Desk w Mavinci LIVE (kolor, jasność, kierunek głów) w widoku tej wizualizacji. W Mavinci LIVE: Light DMX → Wizualizacja i sieć → import z tej wizualizacji i „Wysyłaj światła do CRM”. Podgląd nie zmienia sceny; w tym czasie edycja jest wyłączona.">
          <button type="button" onClick={() => setLiveOn((on) => !on)} aria-pressed={liveOn}
            className={liveOn ? `${primaryButton}` : secondaryButton}>
            <Radio className="h-4 w-4" />Na żywo z Mavinci LIVE
          </button>
        </VisualizationHint>
        {liveOn && (
          <span className={`text-xs ${live.state === 'live' ? 'text-emerald-300' : live.state === 'error' ? 'text-red-300' : 'text-amber-300'}`}>
            {live.state === 'live' ? `Odbiór · ${Object.keys(live.looks ?? {}).length} urządzeń`
              : live.state === 'error' ? 'Brak dostępu do kanału (migracja 20261214201707?)'
              : live.state === 'stale' ? 'Mavinci LIVE przestał nadawać'
              : live.state === 'waiting' ? 'Czekam na Mavinci LIVE…'
              : 'Łączenie…'}
          </span>
        )}
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <VisualizationHint placement="bottom" title="Cofnij (Cmd/Ctrl+Z)" text="Ostatnia zmiana sceny: elementy, kształt sali i jej kształty, grupy.">
            <button type="button" aria-label="Cofnij" className={secondaryButton} onClick={doUndo} disabled={!canEdit || !undo.current.length}><Undo2 className="h-4 w-4" /></button>
          </VisualizationHint>
          <VisualizationHint placement="bottom" title="Ponów (Cmd/Ctrl+Shift+Z)" text="Przywraca cofniętą zmianę.">
            <button type="button" aria-label="Ponów" className={secondaryButton} onClick={doRedo} disabled={!canEdit || !redo.current.length}><Redo2 className="h-4 w-4" /></button>
          </VisualizationHint>
          <VisualizationHint placement="bottom" title="Cała sala" text="Widok tak, żeby było widać całą salę.">
            <button type="button" aria-label="Cała sala" className={secondaryButton} onClick={() => viewRef.current?.fit()}><Maximize2 className="h-4 w-4" /></button>
          </VisualizationHint>
          <button type="button" className={secondaryButton} onClick={requestSave} disabled={!canEdit || !dirty || saving} title="Zapisz wizualizację (Cmd/Ctrl+S)">
            <Save className="h-4 w-4" />Zapisz
          </button>
          <button type="button" className={primaryButton} onClick={build} disabled={!canEdit || !items.length}
            title={dirty ? 'Zapisuje zmiany i przelicza wizualizację' : 'Widoki, pliki Capture i MAPP 3D'}><RefreshCw className="h-4 w-4" />Przelicz</button>
          <button type="button" className={secondaryButton} disabled={!viz.upToDate || dirty}
            onClick={() => (viz.event || viz.offer ? send() : setLinkOpen('send'))}
            title={dirty ? 'Najpierw zapisz i przelicz wizualizację' : viz.upToDate ? '' : 'Najpierw przelicz wizualizację'}>
            <Send className="h-4 w-4" />Wyślij do magazynu
          </button>
        </div>
      </div>

      <div className="flex min-h-0 flex-1 gap-3">
        {/* Lista „W scenie” (u431) i paleta „Dodaj” (drzewo) */}
        <div className={`${cardClass} flex w-56 shrink-0 flex-col gap-3 p-3`}>
          <VisualizationSceneList items={items} mode={mode} selection={selection} groupNames={groupNames} onSelect={selectInMode}
            onFocus={(ids) => viewRef.current?.focus(ids)} />
          <div className="min-h-0 flex-1 border-t border-[#d3bb73]/10 pt-3">
            <VisualizationPalette mode={mode} catalog={fullCatalog} blocks={blocks} disabled={!canEdit} onPick={(choice) => choosePalette(choice)}
              header={mode === 'room' ? <RoomDrawTools canEdit={canEdit} kind={drawKind} op={drawOp} onKind={setDrawKind} onOp={setDrawOp} /> : null}
              onTables={() => setTablesOpen(true)} onOther={(kind, query) => setPicker({ kind: kind ?? 'prop', query })}
              onStand={standSelected} onSearch={searchWarehouse}
              onRenameBlock={(block) => setBlockDialog({ mode: 'rename', block })} onDeleteBlock={(block) => { void deleteBlock(block); }}
              compositions={decor ? decor.compositions : null} onNewComposition={() => setComposer({ itemId: null })}
              onCompositionTables={(c) => placeOnTables(c.config, c.name, c.id)} />
          </div>
        </div>

        {/* Scena w 3D */}
        <div className="relative min-w-0 flex-1">
          {referenceSelected && settings.reference && (
            <ReferencePanel value={settings.reference} canEdit={canEdit && !liveOn} picking={scenePick?.kind === 'reference'}
              onChange={(reference) => changeSettings({ reference })}
              onPickWall={() => setScenePick((v) => (v?.kind === 'reference' ? null : { kind: 'reference' }))}
              onRemove={() => { changeSettings({ reference: null }); setReferenceSelected(false); }}
              onClose={() => setReferenceSelected(false)} />
          )}
          <VisualizationCanvas items={shownItems} catalog={allCatalog} plan={plan} lines={lines} parts={viz.parts} room={plan ? null : room}
            selection={selection} readOnly={!canEdit || liveOn} viewRef={viewRef} onSelect={selectInMode} onMenu={openMenu} onChange={onCanvasChange}
            onCabinet={(id, index) => setCabinetFocus({ id, index, seq: Date.now() })}
            walls={walls} editorMode={mode} onRoomChange={changeShape} onDrop={(choice, at) => choosePalette(choice, at)}
            shapes={shapes} onShapesChange={changeShapes} baseRings={baseRings} drawTool={drawKind ? { kind: drawKind, op: drawOp } : null}
            newShapeId={() => `k${newId().slice(0, 10)}`}
            axis={axis} passage={passage} picking={!!scenePick && (scenePick.kind === 'axis' || scenePick.kind === 'reference' ? canEdit : !!power?.editable)}
            pickHint={pickHint} onPick={onPick}
            power={power?.points ?? []} powerLinks={powerUse.links} lockedReason={null}
            graphics={graphicUrls} onGraphicDrop={canEdit ? (itemId, file) => { void placeGraphic(itemId, file); } : null}
            onQuickLink={canEdit && mode === 'arrange' ? quickLink : null}
            onDragCopy={canEdit && mode === 'arrange' ? dragCopy : null}
            onLocked={canEdit ? (ids) => { refuseLocked(ids, 'przesunąć'); } : null}
            reference={settings.reference} floor={settings.floor}
            referenceSelected={referenceSelected}
            onReferenceSelect={(on) => setReferenceSelected(on && !!settingsRef.current.reference)}
            onReferenceChange={canEdit && !liveOn ? (reference) => changeSettings({ reference }) : null}
            onReferencePick={canEdit && !liveOn ? () => setScenePick({ kind: 'reference' }) : null}
            lighting={settings.lighting} onLightingChange={canEdit ? changeLighting : null}
            liveCells={liveOn ? (live.looks ?? {}) : null} />
          <input ref={graphicInput} type="file" accept="image/*,application/pdf,.pdf" className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              const target = graphicTarget.current;
              e.target.value = '';
              if (file && target === SPAN_TARGET) void placeSpan(file);
              else if (file && target) void placeGraphic(target, file);
            }} />
          <input ref={videoInput} type="file" accept="video/*,.mp4,.m4v,.mov,.webm,.mkv" className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              const target = graphicTarget.current;
              e.target.value = '';
              if (file && target === SPAN_TARGET) void placeSpan(file);
              else if (file && target) void placeVideo(target, file);
            }} />
        </div>

        {/* Właściwości i wyniki */}
        <div className="w-80 shrink-0 space-y-3 overflow-y-auto">
          {selection.length > 1 ? (
            <>
              <SelectionPanel count={selection.length} units={units.length} canEdit={canEdit}
                title={units.length === 1 && units[0].group ? groupNames[units[0].key] || 'Grupa' : 'Zaznaczenie'}
                hasGroup={units.some((u) => u.group)} onGroup={group} onUngroup={ungroup} onAlign={alignTo} onDistribute={distribute}
                onCenter={centerSelection} onMirror={mirror} onRepeat={() => setRepeatOpen(true)} onDuplicate={duplicate}
                onRemove={() => { void askRemove(); }} onSaveBlock={blocks && canSaveBlocks ? askSaveBlock : null}
                moveTools={canEdit ? (
                  <SelectionMove placement={selectionPlacement(items, selection, catalogEntry)} liftable={liftableCount(items, selection)}
                    onMove={moveBy} onRotate={rotateBy} />
                ) : null}
                locked={selectedItems.filter((i) => i.locked).length} onLock={canEdit ? (locked) => setLocked(selection, locked) : null}
                screens={screensInfo}
                lightFields={lightFields(items.filter((i) => i.kind === 'fixture' && selection.includes(i.id)))} />
              <GroupItemPanels key={selection.join('|')} items={selectedItems} render={(item) => itemPanel(item, true)} />
            </>
          ) : selected ? (
            itemPanel(selected, false)
          ) : (
            <div className={`${cardClass} space-y-3 p-4`}>
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-atom text-sm uppercase text-[#d3bb73]">{mode === 'room' ? 'Sala' : 'Scena'}</h3>
                {canEdit && mode === 'room' && <button type="button" className={secondaryButton} onClick={() => setVenueOpen(true)}><ArrowLeftRight className="h-4 w-4" />Zmień salę…</button>}
              </div>
              <p className="text-sm text-[#e5e4e2]">{viz.locationName || 'Bez lokalizacji'}{plan ? ` · ${plan.name}` : ''}</p>
              {mode === 'arrange' && (
                <p className="text-xs text-[#e5e4e2]/60">
                  Kształt sali, obszary, słupy, okna, drzwi i źródła prądu — w trybie „Sala” (przełącznik u góry); tutaj są zablokowane.
                </p>
              )}
              {mode === 'room' && (
                <p className="text-xs text-[#e5e4e2]/60">
                  Wybierz w palecie „Prostokąt” albo „Owal” i przeciągnij po podłodze: Dodaj, Odejmij albo Część wspólna. Obszary przyciągają się
                  do ścian, narożników i innych obszarów (Alt — bez przyciągania). Słupy, okna i drzwi — z palety. Reszta sceny jest zablokowana.
                </p>
              )}
              {mode === 'room' && plan && plan.parts.length > 0 && (
                <div className="space-y-1">
                  <p className={label}>Części sal w wizualizacji (sale łączone — ściany przesuwne między nimi otwarte):</p>
                  {plan.parts.map((part) => (
                    <label key={part.name} className="flex items-center gap-2 text-sm text-[#e5e4e2]">
                      <input type="checkbox" disabled={!canEdit} checked={viz.parts.includes(part.name)}
                        onChange={(e) => setParts(e.target.checked ? [...viz.parts, part.name] : viz.parts.filter((p) => p !== part.name))} />
                      {part.name}{part.heightM ? <span className="text-[#e5e4e2]/50">· wys. {metres(part.heightM)}</span> : null}
                    </label>
                  ))}
                </div>
              )}
              {mode === 'room' && !plan && room && (
                <div className="space-y-2">
                  <p className={label}>
                    Sala bez rzutu obiektu{room.rooms.length ? ` (${room.rooms.join(', ')})` : room.outline ? ' — własny kształt' : ' — wymiary szacunkowe'}:
                    {room.outline ? ` obrys ${metres(room.length)} × ${metres(room.width)}, wysokość (Z).` : ' długość (X) × szerokość (Y) × wysokość (Z).'}
                  </p>
                  <div className="grid grid-cols-3 gap-2">
                    {(room.outline ? (['height'] as const) : (['length', 'width', 'height'] as const)).map((key) => (
                      <RoomDimension key={key} text={ROOM_LIMITS[key].label} value={room[key]} min={ROOM_LIMITS[key].min} max={ROOM_LIMITS[key].max}
                        disabled={!canEdit} onCommit={(v) => changeRoom(key, v)} />
                    ))}
                  </div>
                  <p className="text-[11px] text-[#e5e4e2]/50">
                    Na widoku: złote narożniki sali — przeciągnij (Alt + klik — usuń), białe środki ścian — nowy narożnik.
                  </p>
                  {canEdit && room.outline && (
                    <VisualizationHint title="Przywróć prostokąt" text="Sala bazowa znów prostokątem z wymiarów obrysu (bez narożników i łuków). Obszary zostają.">
                      <button type="button" className={secondaryButton} onClick={resetOutline}><Square className="h-4 w-4" />Przywróć prostokąt</button>
                    </VisualizationHint>
                  )}
                  {room.outline && (
                    <details className="rounded-lg bg-[#0f1119]/50 p-2">
                      <summary className="cursor-pointer text-xs text-[#e5e4e2]/70">Ściany i łuki ({room.outline.length})</summary>
                      <p className="mt-1 text-[11px] text-[#e5e4e2]/50">Łuk — strzałka w metrach: dodatnia wygina ścianę na zewnątrz, ujemna do środka sali.</p>
                      <div className="mt-2 space-y-1">
                        {room.outline.map((a, i) => {
                          const b = room.outline![(i + 1) % room.outline!.length];
                          const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
                          return (
                            <div key={i} className="grid grid-cols-[1fr_6rem] items-end gap-2">
                              <span className="pb-2 text-xs text-[#e5e4e2]/80">Ściana {i + 1} · {metres(length)}</span>
                              <RoomDimension text="Łuk" value={room.arcs?.[i] ?? 0} min={-Math.floor((length / 2) * 100) / 100} max={Math.floor((length / 2) * 100) / 100}
                                disabled={!canEdit} onCommit={(v) => {
                                  const arcs = room.outline!.map((_, k) => (k === i ? v : room.arcs?.[k] ?? 0));
                                  changeShape({ ...room, arcs }, true);
                                }} />
                            </div>
                          );
                        })}
                      </div>
                    </details>
                  )}
                  {viz.locationId && (
                    <Link href={`/crm/locations/${viz.locationId}`} className="inline-flex items-center gap-1 text-xs text-[#d3bb73] hover:underline">
                      <MapPin className="h-3.5 w-3.5" />Dodaj rzut obiektu w lokalizacji
                    </Link>
                  )}
                </div>
              )}
              {!plan && !room && <p className="text-xs text-[#e5e4e2]/60">Bez rzutu obiektu — dodaj rzut w lokalizacji („Rzuty obiektu”), żeby ustawić scenę w sali.</p>}
              {mode === 'room' && (plan || room) && (
                <RoomShapesCard shapes={shapes} canEdit={canEdit} onAdd={addRoomShape} onChange={updateRoomShape} onRemove={removeRoomShape}
                  onAlign={alignShape} onMove={moveRoomShape} onPlan={!!plan}
                  surface={{ url: (path) => graphicUrls[path] ?? null, upload: uploadFloorSample }} />
              )}
              {mode === 'arrange' && (<>
              <div className="space-y-2 border-t border-[#d3bb73]/10 pt-3">
                <p className={label}>
                  Oś symetrii — {axis.manual ? `własna (punkt ${metres(axis.x)}, ${metres(axis.y)})` : items.some((i) => i.kind === 'stage') ? 'oś sceny (środek przedniej krawędzi)' : 'środek sali'}.
                  {' '}Elementy przyciągają się do osi; „Powiel symetrycznie” w panelu elementu.
                </p>
                {canEdit && (
                  <div className="flex flex-wrap gap-1">
                    <button type="button" className={secondaryButton} disabled={!settings.axis} onClick={() => changeSettings({ axis: null })}>Oś sceny</button>
                    <button type="button" className={secondaryButton} onClick={() => changeSettings({ axis: { x: Math.round(venueCenter.x * 1000) / 1000, y: Math.round(venueCenter.y * 1000) / 1000, rotation: axis.rotation } })}>Środek sali</button>
                    <button type="button" className={scenePick?.kind === 'axis' ? primaryButton : secondaryButton} onClick={() => setScenePick((v) => (v?.kind === 'axis' ? null : { kind: 'axis' }))}><Crosshair className="h-4 w-4" />Wskaż na widoku</button>
                  </div>
                )}
                {settings.axis && (
                  <RoomDimension text="Kierunek osi [°]" value={settings.axis.rotation} min={0} max={359.99} disabled={!canEdit}
                    onCommit={(v) => changeSettings({ axis: { ...settings.axis!, rotation: normalizeDegrees(v) } })} />
                )}
              </div>
              <div className="border-t border-[#d3bb73]/10 pt-3">
                <FloorSurfaceEditor title="Podłoga sali" none="Nieopisana (jasna)" value={settings.floor} canEdit={canEdit}
                  onChange={(floor) => changeSettings({ floor })} upload={uploadFloorSample}
                  sampleUrl={settings.floor?.image ? graphicUrls[settings.floor.image] ?? null : null}
                  hint="Wzór na podłodze w widoku, w linku i w plikach dla klienta: deski 15 × 120 cm, płytki 60 × 60 cm z fugą, wykładzina, beton albo próbka ze zdjęcia powtarzana na całej podłodze sali." />
              </div>
              <div className="space-y-2 border-t border-[#d3bb73]/10 pt-3">
                <p className={label}>
                  Linia odniesienia — {settings.reference
                    ? `${metres(Math.hypot(settings.reference.x2 - settings.reference.x1, settings.reference.y2 - settings.reference.y1))} (na widoku turkusowa, warstwa „Linia”)`
                    : 'brak'}. Od niej liczą się odległości elementów (panel elementu, pozycja kursora pod widokiem). Kliknij linię na widoku — przeciągnij,
                  żeby ją przesunąć, za końce — obrót i długość.
                </p>
                {canEdit && (
                  <div className="flex flex-wrap gap-1">
                    <button type="button" className={scenePick?.kind === 'reference' ? primaryButton : secondaryButton}
                      onClick={() => setScenePick((v) => (v?.kind === 'reference' ? null : { kind: 'reference' }))}><Ruler className="h-4 w-4" />Wskaż ścianę</button>
                    <button type="button" className={secondaryButton} disabled={!settings.reference} onClick={() => setReferenceSelected(true)}>Edytuj na widoku</button>
                    <button type="button" className={secondaryButton} disabled={!settings.reference}
                      onClick={() => { changeSettings({ reference: null }); setReferenceSelected(false); }}>Usuń linię</button>
                  </div>
                )}
              </div>
              <div className="space-y-2 border-t border-[#d3bb73]/10 pt-3">
                <RoomDimension text="Przejście między stołami [m]" value={passage} min={CLEARANCE_LIMITS.min} max={CLEARANCE_LIMITS.max} disabled={!canEdit}
                  onCommit={(v) => changeSettings({ clearance: v })} />
                <p className="text-[11px] text-[#e5e4e2]/50">Pierścienie przejść (przycisk „Przejścia” na widoku): krzesła i połowa przejścia — nachodzące pierścienie, za mało miejsca do sceny, słupa albo ściany są czerwone.</p>
              </div>
              {viz.owners && (
                <div className="space-y-1 border-t border-[#d3bb73]/10 pt-3">
                  <p className={label}>Przypisana</p>
                  <div className="flex items-center gap-2">
                    <span className="flex-1 truncate text-sm text-[#e5e4e2]">{viz.owner || '—'}{viz.mine ? ' (ja)' : ''}</span>
                    {viz.canAssign && (
                      <VisualizationHint title="Przypisz…" text={dirty ? 'Najpierw zapisz zmiany w scenie.' : 'Pracownik, do którego wizualizacja jest przypisana — on ją zmienia i usuwa.'}>
                        <button type="button" aria-label="Przypisz" className={secondaryButton} disabled={dirty} onClick={() => setAssignOpen(true)}><UserRound className="h-4 w-4" /></button>
                      </VisualizationHint>
                    )}
                  </div>
                  <label className="flex items-center gap-2 text-sm text-[#e5e4e2]">
                    <input type="checkbox" checked={!!viz.isPublic} disabled={!canEdit} onChange={(e) => setPublic(e.target.checked)} />
                    Publiczna
                  </label>
                  <p className="text-[11px] text-[#e5e4e2]/50">
                    Publiczną widzą wszyscy z dostępem do wizualizacji i mogą zacząć od niej własną. Prywatną — przypisany pracownik, zarządzanie i osoby z dostępem do przypiętej oferty lub eventu.
                  </p>
                </div>
              )}
              <div className="space-y-1 border-t border-[#d3bb73]/10 pt-3">
                <p className={label}>Oferta</p>
                <div className="flex items-center gap-2">
                  <span className="flex-1 truncate text-sm text-[#e5e4e2]">{viz.offer ? offerLabel(viz.offer) : '—'}</span>
                  {canEdit && <button type="button" className={secondaryButton} onClick={() => setLinkOpen('offer')}><Link2 className="h-4 w-4" /></button>}
                  {canEdit && viz.offer && <button type="button" className={secondaryButton} onClick={() => link({ offerId: null })}><X className="h-4 w-4" /></button>}
                </div>
                <p className={label}>Event</p>
                <div className="flex items-center gap-2">
                  <span className="flex-1 truncate text-sm text-[#e5e4e2]">{viz.event ? eventLabel(viz.event) : '—'}</span>
                  {canEdit && <button type="button" className={secondaryButton} onClick={() => setLinkOpen('event')}><Link2 className="h-4 w-4" /></button>}
                  {canEdit && viz.event && <button type="button" className={secondaryButton} onClick={() => link({ eventId: null })}><X className="h-4 w-4" /></button>}
                </div>
              </div>
              <div className="space-y-1 border-t border-[#d3bb73]/10 pt-3 text-sm text-[#e5e4e2]">
                <p className={label}>W scenie</p>
                {seats.tables > 0 && <p>{seats.tables} stołów · {seats.seats} miejsc</p>}
                {counts.map((c) => (
                  <p key={c.equipmentId} className={c.owned != null && c.count > c.owned ? 'text-red-300' : ''}>
                    {c.count} × {c.name}{c.owned != null ? <span className="text-[#e5e4e2]/50"> (w magazynie {c.owned})</span> : null}
                  </p>
                ))}
                {!items.length && <p className="text-[#e5e4e2]/60">Dodaj scenę z palety po lewej — wyznacza punkt 0 i kierunek widowni.</p>}
              </div>
              {/* Lista sprzętu zapisana przy „Przelicz” (u538): z niej event (Sprzęt → „Pobierz z wizualizacji”) i kalkulacja („Z wizualizacji”). */}
              <div className="space-y-1 border-t border-[#d3bb73]/10 pt-3 text-sm text-[#e5e4e2]">
                <p className={label}>Lista sprzętu (z „Przelicz”)</p>
                {viz.build?.equipment?.length ? (
                  <>
                    <p className="text-xs text-[#e5e4e2]/55">
                      {viz.build.builtAt ? `Zapisana ${new Date(viz.build.builtAt).toLocaleString('pl-PL', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}` : 'Zapisana'}
                      {' · '}{viz.build.equipment.length} poz., {viz.build.equipment.reduce((sum, line) => sum + line.count, 0)} szt.
                      {viz.build.equipmentScope && scopeLabel(viz.build.equipmentScope) ? ` · ${scopeLabel(viz.build.equipmentScope)}` : ''}
                    </p>
                    {(!viz.upToDate || dirty) && <p className="text-xs text-amber-300">Scena zmieniła się od zapisu — użyj „Przelicz”, żeby lista była aktualna.</p>}
                    <p className="text-xs text-[#e5e4e2]/50">
                      {viz.event || viz.offer
                        ? 'W evencie: Sprzęt → „Pobierz z wizualizacji” (checklista), w kalkulacji — „Z wizualizacji”.'
                        : 'Przypnij wizualizację do eventu albo oferty — wtedy event pobierze tę listę do checklisty i kalkulacji.'}
                    </p>
                  </>
                ) : <p className="text-xs text-[#e5e4e2]/60">Użyj „Przelicz” — zapisze listę użytego sprzętu dla eventu i kalkulacji.</p>}
              </div>
              </>)}
            </div>
          )}

          {mode === 'arrange' && <GroupsCard rows={groups} canEdit={canEdit} active={units.length === 1 && units[0].group ? units[0].key : null}
            onSelect={(groupId) => setSelection(groupMembers(items, groupId))} onRename={renameGroup} onDissolve={dissolveGroup}
            onRepeat={(groupId) => { setSelection(groupMembers(items, groupId)); setRepeatOpen(true); }}
            onSaveBlock={blocks && canSaveBlocks ? (groupId) => {
              setSelection(groupMembers(items, groupId));
              setBlockDialog({ mode: 'save', name: groupNames[groupId] || 'Grupa' });
            } : null} />}

          <div className={`${cardClass} space-y-3 p-4`}>
            <div className="flex items-center gap-2">
              <PlugZap className="h-4 w-4 text-[#d3bb73]" />
              <h3 className="font-atom text-sm uppercase text-[#d3bb73]">Źródła prądu</h3>
            </div>
            <p className="text-xs text-[#e5e4e2]/60">
              Pobór sprzętu w scenie: {kilowatts(powerUse.total)}{powerUse.unknown ? ` · bez danych o poborze: ${powerUse.unknown} el. (karta sprzętu → parametry techniczne)` : ''}.
              {' '}Każdy element liczy się do najbliższego ustawionego źródła (linie — przycisk „Prąd” na widoku).
            </p>
            {power?.note && <p className="text-xs text-amber-300">{power.note}</p>}
            {mode === 'arrange' && power?.editable && <p className="text-xs text-[#e5e4e2]/50">Ustawianie i dodawanie źródeł — w trybie „Sala”.</p>}
            {(power?.points ?? []).map((point) => {
              const slot = powerUse.perPoint[point.key];
              const capacity = powerCapacityW(point);
              const over = slot && capacity != null && slot.watts > capacity;
              return (
                <div key={point.key} className="space-y-1 rounded-lg bg-[#0f1119]/50 p-2 text-sm text-[#e5e4e2]">
                  <div className="flex items-start gap-2">
                    <Plug className={`mt-0.5 h-4 w-4 shrink-0 ${point.voltage === 230 ? 'text-sky-300' : 'text-red-300'}`} />
                    <div className="min-w-0 flex-1">
                      <p>{point.roomName} · {powerPointLabel(point)}</p>
                      <p className="truncate text-xs text-[#e5e4e2]/50" title={point.position}>{point.position}</p>
                      {point.at ? (
                        <p className={`text-xs ${over ? 'text-red-300' : 'text-[#e5e4e2]/70'}`}>
                          {slot ? `Obciążenie ${kilowatts(slot.watts)}${capacity != null ? ` z ${kilowatts(capacity)}${point.voltage === 230 ? ' (obwód 16 A)' : ''}` : ''} · ${slot.items} el., najdalej ${metres(slot.farthest)}` : 'Bez sprzętu w pobliżu'}
                        </p>
                      ) : <p className="text-xs text-amber-300">Nie ustawione na planie</p>}
                    </div>
                  </div>
                  {power?.editable && mode === 'room' && (
                    <div className="flex flex-wrap gap-1">
                      <button type="button" className={scenePick?.kind === 'place' && scenePick.key === point.key ? primaryButton : secondaryButton}
                        onClick={() => setScenePick((v) => (v?.kind === 'place' && v.key === point.key ? null : { kind: 'place', key: point.key }))}>
                        <Crosshair className="h-4 w-4" />{point.at ? 'Przenieś' : 'Ustaw na widoku'}
                      </button>
                      {point.at && <button type="button" className={secondaryButton} onClick={() => powerOp({ action: 'unplace', key: point.key })}>Zdejmij z planu</button>}
                    </div>
                  )}
                </div>
              );
            })}
            {power && power.frame && !power.points.length && <p className="text-xs text-[#e5e4e2]/60">W karcie sal lokalizacji nie ma jeszcze opisanych gniazd ani przyłączy.</p>}
            {power?.editable && power.frame && mode === 'room' && (
              <div className="flex flex-wrap items-center gap-1 border-t border-[#d3bb73]/10 pt-2">
                <button type="button" className={scenePick?.kind === 'add' && scenePick.voltage === 230 ? primaryButton : secondaryButton}
                  onClick={() => setScenePick((v) => (v?.kind === 'add' && v.voltage === 230 ? null : { kind: 'add', voltage: 230, rating: 16 }))}>
                  <Plus className="h-4 w-4" />Gniazdo 230 V
                </button>
                <button type="button" className={scenePick?.kind === 'add' && scenePick.voltage === 400 ? primaryButton : secondaryButton}
                  onClick={() => setScenePick((v) => (v?.kind === 'add' && v.voltage === 400 ? null : { kind: 'add', voltage: 400, rating: addRating }))}>
                  <Plus className="h-4 w-4" />Przyłącze 400 V
                </button>
                <select className={`${inputClass} w-24 py-1 text-xs`} value={addRating} onChange={(e) => setAddRating(Number(e.target.value))} aria-label="Prąd znamionowy przyłącza">
                  {POWER_RATINGS_400.map((a) => <option key={a} value={a}>{a} A</option>)}
                </select>
              </div>
            )}
            {viz.locationId && (
              <Link href={`/crm/locations/${viz.locationId}`} className="inline-flex items-center gap-1 text-xs text-[#d3bb73] hover:underline">
                <MapPin className="h-3.5 w-3.5" />Opis źródeł w karcie lokalizacji
              </Link>
            )}
          </div>

          {mode === 'arrange' && (
            <DmxCard items={items} entryOf={catalogEntry} canEdit={canEdit} onApply={(next) => apply(next)}
              onSelect={(itemId) => setSelection([itemId])} notify={showSnackbar} />
          )}

          <div className={`${cardClass} space-y-3 p-4`}>
            <div className="flex items-center justify-between">
              <h3 className="font-atom text-sm uppercase text-[#d3bb73]">Pliki i widoki</h3>
              {refreshing || (!buildError && canEdit && !viz.upToDate && !dirty && items.length > 0)
                ? <span className="flex items-center gap-1 text-xs text-[#d3bb73]"><RefreshCw className="h-3.5 w-3.5 animate-spin" />odświeżam w tle</span>
                : buildError && !viz.upToDate && !dirty
                  ? <span className="flex items-center gap-1 text-xs text-red-300"><AlertTriangle className="h-3.5 w-3.5" />nie udało się przeliczyć</span>
                : viz.build && (viz.upToDate
                  ? <span className="flex items-center gap-1 text-xs text-emerald-300"><CheckCircle2 className="h-3.5 w-3.5" />aktualne</span>
                  : dirty
                    ? <span className="flex items-center gap-1 text-xs text-[#e5e4e2]/60">odświeżę po zapisie</span>
                    : <span className="flex items-center gap-1 text-xs text-amber-300"><AlertTriangle className="h-3.5 w-3.5" />nieaktualne</span>)}
            </div>
            {!viz.build && <p className="text-sm text-[#e5e4e2]/60">{canEdit ? 'Widoki 3D, rzut i pliki dla Capture i MAPP 3D przygotują się same po zapisie sceny.' : 'Widoki przygotuje przypisany pracownik.'}</p>}
            {buildError && !viz.upToDate && !refreshing && (
              <p className="flex items-start gap-1 text-xs text-red-300">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>{buildError} {viz.build?.builtAt ? `Widoki i pliki są z ${new Date(viz.build.builtAt).toLocaleString('pl-PL')} — nie pokazują obecnego ustawienia.` : ''} Spróbuj ponownie przyciskiem „Przelicz”.</span>
              </p>
            )}
            {!buildError && viz.build && !viz.upToDate && !refreshing && viz.build.builtAt && (
              <p className="text-xs text-[#e5e4e2]/50">Widoki i pliki z {new Date(viz.build.builtAt).toLocaleString('pl-PL')} — po przeliczeniu pokażą obecne ustawienie.</p>
            )}
            {(['widok_scena', 'widok_calosc', 'rzut_png'] as const).map((key) => files[key]?.url && (
              <a key={key} href={files[key].url!} target="_blank" rel="noreferrer"
                className={`block overflow-hidden rounded-lg bg-[#eceef2] transition-opacity ${refreshing || !viz.upToDate ? 'opacity-60' : ''}`}>
                <Image src={files[key].url!} alt={files[key].label} width={1500} height={900} unoptimized className="h-auto w-full" />
              </a>
            ))}
            {viz.build?.summary?.mapp3d && (
              <p className="text-xs text-[#e5e4e2]/70">
                MAPP 3D: {viz.build.summary.mapp3d.glosniki ?? 0} zestawów, {viz.build.summary.mapp3d.skrzynie ?? 0} skrzyń,
                {' '}{viz.build.summary.mapp3d.powierzchnie?.length ?? 0} powierzchnie, {viz.build.summary.mapp3d.mikrofony?.length ?? 0} mikrofony
                {viz.build.summary.mapp3d.pobor_pradu_230V_A ? ` · ok. ${Math.round(viz.build.summary.mapp3d.pobor_pradu_230V_A)} A (230 V)` : ''}
              </p>
            )}
            {viz.build?.summary?.magazyn?.filter((m) => m.wystarczy === false).map((m) => (
              <p key={m.sprzet} className="flex items-start gap-1 text-xs text-red-300"><AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />{m.sprzet}: potrzeba {m.uzyte}, w magazynie {m.w_magazynie}</p>
            ))}
            {viz.build?.problems?.map((p) => (
              <p key={p} className="flex items-start gap-1 text-xs text-amber-300"><AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />{p}</p>
            ))}
            {Object.entries(files).filter(([key]) => !key.startsWith('obrot_')).map(([key, file]) => file.url && (
              <a key={key} href={file.url} download={file.name} className="flex items-center gap-2 text-sm text-[#d3bb73] hover:underline">
                <Download className="h-4 w-4 shrink-0" />{file.label}
              </a>
            ))}
            {viz.sentToEventAt && <p className="text-xs text-[#e5e4e2]/60">Wysłane do magazynu {new Date(viz.sentToEventAt).toLocaleString('pl-PL')}</p>}
          </div>

          <div className={`${cardClass} space-y-2 p-4`}>
            <h3 className="font-atom text-sm uppercase text-[#d3bb73]">Link dla klienta</h3>
            <p className="text-xs text-[#e5e4e2]/60">Zapisana scena w 3D — obracanie, przybliżanie, widoki z góry, z przodu i z boku, warstwy; gdy przeliczenie jest aktualne, także widoki z wizualizatora i model do rozszerzonej rzeczywistości na iPhonie. Bez logowania.</p>
            {viz.shareUrl ? (
              <>
                {/* Co widzi klient (u577): otwarty link sam wczytuje nową wersję po zapisie i po przeliczeniu. */}
                <p className={`text-xs ${viz.upToDate && !dirty ? 'text-[#e5e4e2]/50' : 'text-amber-300'}`}>
                  {dirty ? 'Niezapisane zmiany — klient zobaczy je po zapisie.'
                    : viz.upToDate ? 'Klient widzi aktualną wersję — otwarty link odświeży się sam.'
                      : 'Klient widzi zapisaną scenę 3D; widoki z wizualizatora pojawią się po udanym przeliczeniu.'}
                </p>
                <div className="flex items-center gap-2">
                  <input readOnly className={inputClass} value={viz.shareUrl} onFocus={(e) => e.target.select()} />
                  <button type="button" className={secondaryButton} onClick={() => navigator.clipboard?.writeText(viz.shareUrl!).then(() => showSnackbar('Skopiowano', 'success'))}><Copy className="h-4 w-4" /></button>
                </div>
                {canEdit && <button type="button" className={dangerButton} onClick={() => share(false)}>Wyłącz link</button>}
              </>
            ) : (
              canEdit && <button type="button" className={secondaryButton} disabled={!items.length} onClick={() => share(true)}><Link2 className="h-4 w-4" />Utwórz link</button>
            )}
          </div>
        </div>
      </div>

      {picker && (
        <CatalogPicker kind={picker.kind} items={fullCatalog} initialQuery={picker.query ?? ''} onPick={pick} onClose={() => setPicker(null)}
          onPlain={PICKER_QUERY[picker.kind] && !picker.replace ? () => { add(picker.kind, null); setPicker(null); } : undefined} />
      )}
      {tablesOpen && <TablesDialog passage={passage} onClose={() => setTablesOpen(false)} onAdd={addTables} />}
      {screenGroup && (
        <ScreenLayoutDialog visualizationId={id} group={screenGroup} regroup={regroupScreen} graphicUrls={graphicUrls} canEdit={canEdit} approval={screenApproval}
          shared={!!payload?.visualization.shareUrl} onClose={() => setScreenDialog(null)} onApply={applyScreenLayout} />
      )}
      {composer && decor && (() => {
        const item = composer.itemId ? items.find((i) => i.id === composer.itemId) : null;
        return (
          <DecorComposer title={item ? `Kompozycja „${item.name}”` : 'Nowa kompozycja'} shapes={decor.shapes} initial={item?.decor ?? null}
            initialName={item?.name ?? ''} mode="item" canSaveLibrary={decor.canCreate} onClose={() => setComposer(null)}
            onSave={(result) => { void applyComposer(result); }} />
        );
      })()}
      {repeatOpen && selection.length > 0 && (
        <RepeatDialog passage={passage} label={`Zaznaczenie: ${selectionLabel(selection)}`} onClose={() => setRepeatOpen(false)} onRepeat={repeat} />
      )}
      {blockDialog && (
        <BlockNameDialog title={blockDialog.mode === 'save' ? 'Zapisz w bibliotece' : 'Zmień nazwę grupy w bibliotece'}
          initial={blockDialog.mode === 'save' ? blockDialog.name : blockDialog.block.name}
          note={blockDialog.mode === 'save'
            ? `Zaznaczenie: ${selectionLabel(selection)}. Grupa zapisuje się względem osi sceny — w innej wizualizacji stanie tak samo względem jej sceny (paleta → „Zapisane grupy”).`
            : 'Nazwa w palecie „Zapisane grupy”.'}
          confirm={blockDialog.mode === 'save' ? 'Zapisz' : 'Zmień nazwę'}
          onClose={() => setBlockDialog(null)}
          onConfirm={(name) => {
            if (blockDialog.mode === 'save') void saveBlock(name); else void renameBlock(blockDialog.block, name);
          }} />
      )}
      {menuAt && (
        <VisualizationSceneMenu at={menuAt} title={selection.length ? selectionLabel(selection) : 'Scena'} entries={menuEntries()} onClose={() => setMenuAt(null)} />
      )}
      {venueOpen && (
        <VisualizationCreateDialog mode="venue" initial={{ locationId: viz.locationId, planId: viz.planId, parts: viz.parts, room: plan ? null : room }}
          onClose={() => setVenueOpen(false)} onCreated={() => setVenueOpen(false)} onVenue={changeVenue} />
      )}
      {assignOpen && viz && (
        <VisualizationAssignDialog
          id={id}
          name={viz.name}
          ownerId={viz.ownerId ?? null}
          me={viz.mine ? viz.ownerId ?? null : null}
          isPublic={!!viz.isPublic}
          onClose={() => setAssignOpen(false)}
          onAssigned={(person) => { void assigned(person); }}
        />
      )}
      {linkOpen && (
        <LinkDialog
          mode={linkOpen}
          onClose={() => setLinkOpen(null)}
          onOffer={(offer) => { setLinkOpen(null); link({ offerId: offer.id }); }}
          onEvent={(event) => {
            const mode = linkOpen;
            setLinkOpen(null);
            if (mode === 'send') send(event.id); else link({ eventId: event.id });
          }}
        />
      )}
    </div>
  );
}

// MARK: Wymiar sali

/** Wymiar sali: wpisywanie bez przeskakiwania wartości, zapis po wyjściu z pola albo Enter (w zakresie). */
/** Panel zaznaczonej linii odniesienia nad widokiem (u541; jak na Macu): kierunek, długość, przesunięcie, strona sali. */
function ReferencePanel({ value, canEdit, picking, onChange, onPickWall, onRemove, onClose }: {
  value: SceneReference; canEdit: boolean; picking: boolean; onChange: (ref: SceneReference) => void; onPickWall: () => void;
  onRemove: () => void; onClose: () => void;
}) {
  const button = 'rounded border border-[#d3bb73]/30 px-2 py-1 text-xs text-[#e5e4e2] hover:bg-[#d3bb73]/10 disabled:opacity-40';
  const angle = Math.round(normalizeDegrees(referenceAngle(value)) * 10) / 10;
  const length = Math.round(referenceLength(value) * 100) / 100;
  return (
    <div className="absolute left-3 top-14 z-20 w-72 space-y-2 rounded-lg border border-[#d3bb73]/40 bg-[#1c1f33]/95 p-3 shadow-xl">
      <div className="flex items-center justify-between">
        <p className="text-sm font-medium text-[#d3bb73]">Linia odniesienia</p>
        <button type="button" className={button} onClick={onClose}>Gotowe</button>
      </div>
      <p className="text-[11px] text-[#e5e4e2]/60">
        Na widoku: przeciągnij linię — przesunięcie równoległe (co 5 cm, Alt — 1 mm), końce — obrót i długość (Shift — co 15°). Strzałka wskazuje stronę sali.
      </p>
      <RoomDimension text="Kierunek" unit="°" value={angle} min={-360} max={360} disabled={!canEdit} onCommit={(v) => onChange(referenceRotated(value, v))} />
      <RoomDimension text="Długość" value={length} min={0.2} max={200} disabled={!canEdit} onCommit={(v) => onChange(referenceScaled(value, v))} />
      {canEdit && (
        <>
          <div className="flex flex-wrap items-center gap-1">
            <span className="text-[11px] text-[#e5e4e2]/60">Przesuń w stronę sali:</span>
            <button type="button" className={button} onClick={() => onChange(referenceShifted(value, -0.05))}>−5 cm</button>
            <button type="button" className={button} onClick={() => onChange(referenceShifted(value, 0.05))}>+5 cm</button>
            <button type="button" className={button} onClick={() => onChange(referenceShifted(value, 0.5))}>+50 cm</button>
          </div>
          <div className="flex flex-wrap gap-1">
            <button type="button" className={button} onClick={() => onChange(referenceFlipped(value))}>Odwróć stronę sali</button>
            <button type="button" className={picking ? `${button} bg-[#d3bb73]/20` : button} onClick={onPickWall}>Do ściany</button>
            <button type="button" className={button} onClick={onRemove}>Usuń linię</button>
          </div>
        </>
      )}
    </div>
  );
}

function RoomDimension({ text, value, min, max, disabled, onCommit, unit = 'm' }: {
  text: string; value: number; min: number; max: number; disabled: boolean; onCommit: (value: number) => void; unit?: string;
}) {
  const [draft, setDraft] = useState(String(value).replace('.', ','));
  useEffect(() => { setDraft(String(value).replace('.', ',')); }, [value]);
  const commit = () => {
    const v = Number(draft.replace(',', '.'));
    if (!Number.isFinite(v)) { setDraft(String(value).replace('.', ',')); return; }
    const clamped = Math.min(max, Math.max(min, Math.round(v * 100) / 100));
    setDraft(String(clamped).replace('.', ','));
    if (clamped !== value) onCommit(clamped);
  };
  return (
    <label className="block">
      <span className={label}>{text} [{unit}]</span>
      <input inputMode="decimal" disabled={disabled} className={inputClass} value={draft} onChange={(e) => setDraft(e.target.value)}
        onBlur={commit} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} />
    </label>
  );
}

// MARK: Właściwości elementu

/** Parametry bez jednego klucza (np. własne przejście — powrót do przejścia sali). */
const withoutParam = (params: Record<string, SceneParamValue>, key: string): Record<string, SceneParamValue> =>
  Object.fromEntries(Object.entries(params).filter(([k]) => k !== key));

/**
 * Zmiana ustawienia na statyw Gravity (u416): wysokość spoza zakresu statywu — 1,8 m (TLS P 431). Urządzenie oświetleniowe (u529):
 * sztyca dobrana do wysokości zapisana w scenie (dalej do zmiany w panelu) i karty płyty i sztycy z magazynu (`cards`). `height` —
 * wysokość już policzona (belka LED na statywie, u533).
 */
function standPatch(
  item: SceneItem, params: SceneItem['params'], stand: boolean, cards: StandCards | null = null, height: number | null = null,
): Partial<SceneItem> {
  const z = height ?? (!stand || (item.z >= GRAVITY_RANGE.min && item.z <= GRAVITY_RANGE.max) ? item.z : 1.8);
  let next = params;
  if (stand && item.kind === 'fixture' && !standPoleOf({ params })) {
    const pole = gravityPole(z);
    next = { ...params, stand_pole: pole };
    const plateCard = cards?.plate?.equipmentId;
    const poleCard = cards?.[pole]?.equipmentId;
    if (plateCard && typeof params.stand_base_id !== 'string') next.stand_base_id = plateCard;
    if (poleCard) next.stand_pole_id = poleCard;
  }
  return z === item.z ? { params: next } : { params: next, z };
}

/**
 * Zmiana mocowania urządzenia (lista `fixtureMounts`). Belka LED (u533) na statywie wisi od wierzchu sztycy — przy przejściu na statyw
 * stoi spodem tuż nad płytą (albo zostaje w miejscu, jeśli stała), przy zejściu ze statywu na podłogę — spód zostaje, gdzie był.
 */
function mountPatch(item: SceneItem, value: string, size: SceneCatalogEntry['size_m'] | null | undefined, cards: StandCards | null): Partial<SceneItem> {
  const params = withFixtureMount(item.params, value);
  const stand = value === 'stand';
  if (fixtureKind(item.params.type) !== 'bar' || stand === (item.params.mount === 'stand')) return standPatch(item, params, stand, cards);
  const length = barUprightHeight(size?.w ?? DEFAULT_SIZE_M);
  const r3 = (v: number) => Math.round(v * 1000) / 1000;
  if (!stand) {
    const bottom = Math.max(0, r3(item.z - length - GRAVITY_PLATE_TOP - BAR_STAND_CLEARANCE));
    return standPatch(item, params, false, cards, value === 'hanging' ? item.z : bottom);
  }
  const top = (item.params.mount === 'hanging' ? 0 : item.z) + GRAVITY_PLATE_TOP + length + BAR_STAND_CLEARANCE;
  return standPatch(item, params, true, cards, r3(Math.min(GRAVITY_RANGE.max, Math.max(GRAVITY_RANGE.min, top))));
}

/** Prześwit nad płytą statywu pod belką LED na statywie (u533) [m]. */
const BAR_STAND_CLEARANCE = 0.01;
/** Bok prostopadłościanu bez wymiarów karty [m] (jak `DEFAULT_SIZE` sceny). */
const DEFAULT_SIZE_M = 0.5;

/** Statyw pod urządzeniem w panelu (u529, `standFor`). */
interface FixtureStand {
  /** Długość sztycy nad gniazdem [m]. */
  length: number;
  /**
   * Płyta innego urządzenia: nazwa, gniazdo (`null` — urządzenie poza gniazdem, z własną płytą), wolne gniazda, przejście do gniazda
   * i osobny statyw; `null` — urządzenie z własną płytą.
   */
  host: { name: string; socket: 1 | 2 | null; free: (1 | 2)[]; onSocket: (socket: 1 | 2) => void; onDetach: () => void } | null;
  /** Lampy na tej samej płycie: nazwa drugiej, `front` — ta stoi z przodu (w środku płyty), o ile przednia zasłania tylną [m]. */
  covers: { name: string; front: boolean; cover: number }[];
  /** Płyta do podzielenia z drugą lampą (`standShares`; belka LED — nie). */
  shares: boolean;
}

/**
 * Statyw pod urządzeniem (u529): sztyca do wyboru (Athletic SAT-3, Gravity SP 2332 B, TLS P 431) ze sztukami w magazynie, płyta
 * i sztyca na liście sprzętu („Policz z magazynu”), gniazdo na płycie innej lampy i zasłanianie lamp na jednej płycie.
 */
function FixtureStandPanel({ item, stand, cards, support, canEdit, onChange }: {
  item: SceneItem; stand: FixtureStand; cards: StandCards | null; support: number; canEdit: boolean; onChange: (patch: Partial<SceneItem>) => void;
}) {
  const pole = standPoleOf(item);
  const note = standPoleNote(pole ?? gravityPole(item.z - support), stand.length);
  const set = (patch: Record<string, SceneParamValue | null>) => {
    const params = { ...item.params };
    for (const [key, value] of Object.entries(patch)) {
      if (value === null) delete params[key];
      else params[key] = value;
    }
    onChange({ params });
  };
  const shared = stand.host?.socket != null;
  const cm = (v: number) => Math.round(Math.abs(v) * 100);
  const counted = (what: string, card: SceneCatalogItem | null | undefined, key: string) => (
    <p className="text-xs text-amber-300">
      {what} nie liczy się do listy sprzętu — {card ? 'karta jest w magazynie.' : cards ? 'nie ma jej karty w magazynie.' : 'wczytuję magazyn…'}
      {card && canEdit && (
        <button type="button" className="ml-1 text-[#d3bb73] hover:underline" onClick={() => set({ [key]: card.equipmentId })}>Policz z magazynu</button>
      )}
    </p>
  );
  return (
    <div className="space-y-2 rounded-lg bg-[#0f1119]/50 p-2">
      <label className="block">
        <span className={label}>Sztyca</span>
        <select className={inputClass} disabled={!canEdit} value={pole ?? ''}
          onChange={(e) => { const value = e.target.value as StandPole; set({ stand_pole: value, stand_pole_id: cards?.[value]?.equipmentId ?? null }); }}>
          {!pole && <option value="">Gravity — dobór po wysokości</option>}
          {STAND_POLE_KINDS.map((kind) => {
            const card = cards?.[kind];
            const p = STAND_POLES[kind];
            return (
              <option key={kind} value={kind}>
                {p.label} {metresShort(p.min)}–{metresShort(p.max)} m{card ? ` — magazyn (${card.catalog.quantity_owned ?? '?'} szt.)` : ''}
              </option>
            );
          })}
        </select>
      </label>
      <p className="text-xs text-[#e5e4e2]/60">
        {shared ? `Sztyca ${metres(stand.length)} nad gniazdem płyty lampy „${stand.host!.name}”` : `Płyta Gravity WB 431 B, sztyca ${metres(stand.length)} nad gniazdem`}
        {support > 0 ? ` · na podwyższeniu ${metres(support)}` : ''}
      </p>
      {note && <p className="text-xs text-amber-300">{note}</p>}
      {!shared && typeof item.params.stand_base_id !== 'string' && counted('Płyta', cards?.plate, 'stand_base_id')}
      {pole && typeof item.params.stand_pole_id !== 'string' && counted('Sztyca', cards?.[pole], 'stand_pole_id')}
      {stand.host && (
        <label className="block">
          <span className={label}>Na płycie lampy „{stand.host.name}”</span>
          <select className={inputClass} disabled={!canEdit} value={stand.host.socket ?? ''}
            onChange={(e) => stand.host!.onSocket(Number(e.target.value) === 2 ? 2 : 1)}>
            {stand.host.socket === null && <option value="">Poza gniazdem — własna płyta</option>}
            {STAND_SOCKETS.filter((s) => stand.host!.free.includes(s.value)).map((s) => <option key={s.value} value={s.value}>Gniazdo {s.label}</option>)}
          </select>
        </label>
      )}
      {stand.host && canEdit && (
        <button type="button" className="text-xs text-[#d3bb73] hover:underline" onClick={stand.host.onDetach}>Osobny statyw z własną płytą</button>
      )}
      {stand.covers.map((c) => (
        <p key={c.name} className={`text-xs ${c.cover > 0.005 ? 'text-amber-300' : 'text-[#e5e4e2]/60'}`}>
          {c.front
            ? c.cover > 0.005 ? `Ta lampa zasłania tylną „${c.name}” na ${cm(c.cover)} cm — podnieś tylną albo obniż tę.` : `Tylna lampa „${c.name}” — ${cm(c.cover)} cm nad tą.`
            : c.cover > 0.005 ? `Przednia lampa „${c.name}” zasłania tę na ${cm(c.cover)} cm — podnieś tę albo obniż przednią.` : `Nad przednią lampą „${c.name}” — prześwit ${cm(c.cover)} cm.`}
        </p>
      ))}
      {stand.shares && !stand.host && !stand.covers.length && (
        <p className="text-xs text-[#e5e4e2]/50">Druga lampa na tej płycie: przysuń ją, zaznacz obie i kliknij ikonę powiązania.</p>
      )}
    </div>
  );
}

/** Opis statywu pod elementem: sztyca według wysokości i zakres. */
/** Statyw Gravity pod elementem: sztyca i wysokość statywu (od podłogi albo od wierzchu podwyższenia — u445). */
function standText(z: number, support = 0) {
  const h = z - support;
  const pole = gravityPole(h) === 'tls' ? 'TLS P 431' : 'SP 2332 B';
  // Luka między SP 2332 B (do 1,415 m) a TLS P 431 (od 1,445 m) — tej wysokości nie ustawi żadna sztyca.
  const spTop = GRAVITY_PLATE_TOP + GRAVITY.sp.max;
  const tlsLow = GRAVITY_PLATE_TOP + GRAVITY.tls.min;
  const out = h < GRAVITY_RANGE.min - 1e-6 || h > GRAVITY_RANGE.max + 1e-6 || (h > spTop + 1e-6 && h < tlsLow - 1e-6);
  return `Statyw Gravity WB 431 B + ${pole} · ${metres(h)}${support > 0 ? ` na podwyższeniu ${metres(support)}` : ''}${
    out ? ' — tej wysokości nie ustawi statyw Gravity (0,84–1,42 m albo 1,45–2,42 m).' : ''}`;
}

/** Suwak jasności ekranu: zmiana na żywo, krok cofania po puszczeniu (jak suwaki światła). */
function ScreenLevelSlider({ level, disabled, onLevel }: { level: number; disabled: boolean; onLevel: (level: number, commit: boolean) => void }) {
  const pending = useRef<number | null>(null);
  const commit = () => {
    const value = pending.current;
    pending.current = null;
    if (value !== null) onLevel(value, true);
  };
  return (
    <input type="range" min={0} max={100} step={1} value={level} disabled={disabled} aria-label="Jasność ekranu"
      className="w-full accent-[#d3bb73] disabled:opacity-40"
      onChange={(e) => { pending.current = Number(e.target.value); onLevel(pending.current, false); }}
      onPointerUp={commit} onKeyUp={commit} onBlur={commit} />
  );
}

function ItemPanel({
  item, entry, canEdit, ceiling, onChange, onRemove, onDuplicate, onEquipment, axis, onMirror, standing, passage, passageStatus, group,
  owned, onEditDecor, onDecorTables, reference, onReferenceDistance, graphic, tableWare, towerParts, nameOf, onWare, onDressTables, onFitFloor, surface, dmx,
  lightFields, cabinetFocus, support, rider, stairs, stageFront, tvStands, attractionCards, onLock, onLive, standCards, stand, starCards, onStarCards,
  gearCards, onGearCards, tvFloor,
}: {
  /** Podłoże pod telewizorem (u578, `surfaceTop`): tu staje telewizor zdjęty z kratownicy. */
  tvFloor: number;
  /** Karty spadającej gwiazdy z magazynu (u558); `null` — jeszcze nie wczytane (`onStarCards` — wczytaj). */
  starCards: FallingStarCards | null;
  onStarCards: () => Promise<FallingStarCards>;
  /** Karty urządzeń na stole Gravity z magazynu (u560); `null` — jeszcze nie wczytane (`onGearCards` — wczytaj). */
  gearCards: DjGearCards | null;
  onGearCards: () => Promise<DjGearCards>;
  /** Karty statywu z magazynu (u529): płyta Gravity WB i sztyce; `null` — jeszcze się wczytują. */
  standCards: StandCards | null;
  /** Statyw pod urządzeniem (u529, `FixtureStandPanel`); `null` — urządzenie nie stoi na statywie. */
  stand: FixtureStand | null;
  /** Parametry elementu na żywo z suwaka (u468): zmiana w widoku, krok cofania po puszczeniu (`commit`). */
  onLive: (params: Record<string, SceneParamValue>, commit: boolean) => void;
  /** Karty stojaków pod telewizor z magazynu (u460); `null` — jeszcze się wczytują. */
  tvStands: TvStandCards | null;
  /** Karty atrakcji z magazynu (u477): koło, lampa i czasza; `null` — jeszcze się wczytują. */
  attractionCards: AttractionCards | null;
  /** Kłódka (u461): blokada elementu; `null` — bez prawa edycji. */
  onLock: ((locked: boolean) => void) | null;
  /** Schody przy scenie (u449): pasujące z magazynu (`pick: null` — brak w katalogu) i dodanie przy boku; `null` — nie scena. */
  stairs: { pick: { entry: SceneCatalogItem; fits: boolean } | null; onAdd: (side: StageStairsSide) => void } | null;
  /**
   * Przód sceny (u465): miejsce przed sceną do ściany (`null` — bez ściany), `wall` — przód chyba w złą stronę, odwrócenie;
   * `null` — nie scena.
   */
  stageFront: { front: number | null; wall: boolean; onFlip: () => void } | null;
  /** Co stoi na sztycy subwoofera (u446, `SpeakerPolePanel`); `null` — element bez sztycy. */
  rider: PoleRider | null;
  /** Skrzynia stosu wskazana w widoku (u437) — wiersz w „Skrzynie w stosie”. */
  cabinetFocus: { index: number; seq: number } | null;
  /** Spód statywu na podwyższeniu pod elementem (u445, `standSupport`); 0 — podłoga. */
  support: number;
  /** Karty odcinków i podstaw wieży z magazynu (u430); `null` — jeszcze się wczytują. */
  towerParts: TrussTowerParts | null;
  /** Adres DMX urządzenia (u408): patch sceny i pierwszy wolny adres; `null` — element bez adresu DMX. */
  dmx: { rows: DmxRow[]; free: () => DmxPatch | null } | null;
  /** Światło urządzenia (u413): kolor, jasność, kąt, kierunek głowicy; `null` — element bez światła. */
  lightFields: ReactNode;
  /** Nawierzchnia parkietu (u407): adres próbki ze zdjęcia i zapis nowej próbki w magazynie wizualizacji. */
  surface: { url: (path: string) => string | null; upload: (blob: Blob) => Promise<string | null> };
  /** Nakrycie stołu (u402): sprzęt z magazynu do wyboru, nazwy sprzętu, wybrany sprzęt do katalogu, „Na wszystkie stoły”. */
  tableWare: TableWare | null; nameOf: (equipmentId: string) => string | null; onWare: (entry: SceneCatalogItem) => void;
  onDressTables: (() => void) | null;
  /** Bawiący się goście (u559): „Na cały parkiet” — parkiet pod środkiem elementu; `null` — brak parkietu pod nim. */
  onFitFloor: (() => void) | null;
  /** Linia odniesienia (u398) i przesunięcie elementu na odległość od niej (najbliższa krawędź). */
  reference: SceneReference | null; onReferenceDistance: (value: number) => void;
  /**
   * Grafika na froncie (ekran LED, telewizor, ścianka); `null` — element bez grafiki. `screen` (u422, ekran LED i telewizor): wideo,
   * jasność ekranu (na żywo / krok cofania), liczba telewizorów do „Powiel na telewizory” (tylko ekran LED z grafiką).
   */
  graphic: {
    url: string | null; has: boolean; onChoose: () => void; onRemove: () => void;
    /** „Makieta ekranu” (u496) — ekran LED z grafiką albo część wspólnego obrazu z ekranem LED; `null` — bez makiety. */
    mockup: (() => void) | null;
    /** Wspólny obraz na kilka ekranów (u461) — ten ekran ma część obrazu. */
    shared: boolean;
    /**
     * Powielenie ekranu głównego (u467, telewizor i monitor): nazwa powielanego ekranu (`null` — nie powiela), nazwa ekranu
     * głównego (`null` — brak ekranu LED), włączenie i koniec powielania; `null` — element bez powielania.
     */
    mirror: { source: string | null; main: string | null; onMirror: () => void; onStop: () => void } | null;
    screen: {
      video: boolean; level: number; onChooseVideo: () => void; onLevel: (level: number, commit: boolean) => void; copies: number; onCopy: () => void;
    } | null;
  } | null;
  item: SceneItem; entry: SceneCatalogItem | null; canEdit: boolean; ceiling: number | null;
  onChange: (patch: Partial<SceneItem>) => void; onRemove: () => void; onDuplicate: () => void; onEquipment: () => void;
  /** Sztuki sprzętu w magazynie (kompozycje: wazon, pióra). */
  owned: (equipmentId: string) => number | null;
  /** Kompozycja: konfigurator (`null` — bez biblioteki kompozycji) i „Na stoły”. */
  onEditDecor: (() => void) | null;
  onDecorTables: (() => void) | null;
  axis: SceneAxis; onMirror: () => void; standing: Polygon[];
  /** Przejście sali; stan pierścienia stołu, bufetu albo bloku krzeseł (`null` — element bez przejścia). */
  passage: number; passageStatus: { conflict: boolean; text: string } | null;
  /** Element w grupie (zaznaczony dwuklikiem): najwyższa grupa i jej zaznaczenie. */
  group: { name: string; onSelect: () => void } | null;
}) {
  const info = sceneKindInfo(item.kind);
  const top = sceneItemTop(item, entry?.catalog ?? null);
  const onAxis = axisCoords(axis, item.x, item.y);
  const coverage = item.kind === 'speaker' ? speakerCoverage(item, entry?.catalog ?? null, standing) : null;
  const angles = entry?.catalog.coverage;
  // Zablokowany element (u461): położenie, kierunek i wysokość podstawy — tylko do odczytu.
  const fixed = item.locked === true;
  const numberField = (labelText: string, value: number, onValue: (v: number) => void, step = 0.05, unit = 'm', place = false) => (
    <label className="block">
      <span className={label}>{labelText}{unit ? ` [${unit}]` : ''}</span>
      <input type="number" step={step} disabled={!canEdit || (place && fixed)} className={inputClass} value={Number.isFinite(value) ? value : 0}
        onChange={(e) => { const v = Number(e.target.value); if (Number.isFinite(v)) onValue(v); }} />
    </label>
  );
  const setParam = (key: string, value: number | string | boolean) => onChange({ params: { ...item.params, [key]: value } });
  return (
    <div className={`${cardClass} space-y-3 p-4`}>
      <div className="flex items-center gap-2">
        <span className="h-3 w-3 rounded-sm" style={{ background: info.color }} />
        <h3 className="flex-1 font-atom text-sm uppercase text-[#d3bb73]">{info.label}</h3>
        {onLock ? (
          <button type="button" className={`rounded-md p-1 hover:bg-[#d3bb73]/10 ${fixed ? 'text-[#d3bb73]' : 'text-[#e5e4e2]/50'}`}
            title={fixed ? 'Zablokowany — kliknij, aby odblokować' : 'Zablokuj (bez przesuwania, obracania i usuwania)'}
            aria-label={fixed ? 'Odblokuj' : 'Zablokuj'} aria-pressed={fixed} onClick={() => onLock(!fixed)}>
            {fixed ? <Lock className="h-4 w-4" /> : <Unlock className="h-4 w-4" />}
          </button>
        ) : fixed && <Lock className="h-4 w-4 text-[#d3bb73]" aria-label="Zablokowany" />}
      </div>
      {group && (
        <div className="flex items-center justify-between gap-2 rounded-lg bg-[#0f1119]/50 px-2 py-1.5 text-xs text-[#e5e4e2]/80">
          <span className="truncate">W grupie „{group.name}”</span>
          <button type="button" className="shrink-0 text-[#d3bb73] hover:underline" onClick={group.onSelect}>Zaznacz grupę</button>
        </div>
      )}
      <label className="block">
        <span className={label}>Nazwa</span>
        <input className={inputClass} disabled={!canEdit} value={item.name} maxLength={120} onChange={(e) => onChange({ name: e.target.value })} />
      </label>
      {/* Narożnik kratownicy (u526): karta z magazynu w panelu narożnika. */}
      {info.equipmentKind !== null && !trussCornerOf(item) && (
        <div>
          <span className={label}>Sprzęt</span>
          <div className="flex items-center gap-2">
            <span className="flex-1 text-sm text-[#e5e4e2]">{entry?.catalog.name || 'Sprzęt usunięty z magazynu'}</span>
            {canEdit && <button type="button" className={secondaryButton} onClick={onEquipment}>Zmień</button>}
          </div>
          {entry?.fallback && <p className="mt-1 text-xs text-amber-300">Bez wpisu „Wizualizacja” na karcie — prostopadłościan z wymiarów karty.</p>}
          {entry?.catalog.size_m && (
            <p className="mt-1 text-xs text-[#e5e4e2]/50">{entry.catalog.size_m.w} × {entry.catalog.size_m.d} × {entry.catalog.size_m.h} m{entry.hasModel ? ' · model 3D' : ''}</p>
          )}
        </div>
      )}
      <div className="grid grid-cols-2 gap-2">
        {numberField('X', item.x, (v) => onChange({ x: v }), 0.05, 'm', true)}
        {numberField('Y', item.y, (v) => onChange({ y: v }), 0.05, 'm', true)}
        {numberField('Kierunek', item.rotation, (v) => onChange({ rotation: normalizeDegrees(v) }), 1, '°', true)}
        {!LOCKED_HEIGHT_KINDS.includes(item.kind) &&
          numberField(trussCornerOf(item) ? 'Wysokość (środek węzła)' : item.kind === 'truss' && !isTrussTower(item) ? 'Wysokość (środek)'
            : item.kind === 'mirror_ball' ? 'Wysokość zawieszenia'
            : item.kind === 'banner' ? 'Górna krawędź'
            : item.kind === 'projection_screen' ? 'Montaż (sufit)'
            : item.kind === 'tv' && tvMountOf(item.params) === 'truss' ? 'Spód rury kratownicy'
            : item.kind === 'fixture' && item.params.mount === 'stand' && fixtureKind(item.params.type) === 'bar' ? 'Wysokość wierzchu belki'
            : 'Wysokość podstawy',
            item.z, (v) => onChange({ z: v }), 0.05, 'm', true)}
        {item.kind === 'speaker' && numberField('Pochylenie', item.tilt, (v) => onChange({ tilt: v }), 1, '°')}
      </div>
      <div className="space-y-2 rounded-lg bg-[#0f1119]/50 p-2">
        <p className={label}>Względem osi symetrii (w lewo patrząc ze sceny — plus)</p>
        <div className="grid grid-cols-2 gap-2">
          {numberField('Od osi', Math.round(onAxis.across * 1000) / 1000, (v) => onChange(axisPoint(axis, onAxis.along, v)), 0.05, 'm', true)}
          {numberField('Od sceny', Math.round(onAxis.along * 1000) / 1000, (v) => onChange(axisPoint(axis, v, onAxis.across)), 0.05, 'm', true)}
        </div>
        {canEdit && (
          <div className="flex flex-wrap gap-1">
            <button type="button" className={secondaryButton} disabled={fixed} onClick={() => onChange(axisPoint(axis, onAxis.along, 0))}><Crosshair className="h-4 w-4" />Na oś</button>
            <button type="button" className={secondaryButton} onClick={onMirror} title="Kopia po drugiej stronie osi (położenie i kierunek odbite)">
              <FlipHorizontal2 className="h-4 w-4" />Powiel symetrycznie
            </button>
          </div>
        )}
      </div>
      <div className="grid grid-cols-2 gap-2">
        {/* Kratownica (u535): odcinki w panelu kratownicy (`TrussPanel`), nie jako liczba. */}
        {(item.kind === 'truss' ? [] : SCENE_NUMBER_PARAMS[item.kind] || []).map((spec) => (
          <label key={spec.key} className="block">
            <span className={label}>{spec.label}{spec.unit ? ` [${spec.unit}]` : ''}</span>
            <input type="number" min={spec.min} max={spec.max} step={item.kind === 'stage' && entry?.catalog.size_m && (spec.key === 'width' || spec.key === 'depth')
              ? (spec.key === 'width' ? entry.catalog.size_m.w : entry.catalog.size_m.d) : spec.step}
              disabled={!canEdit} className={inputClass} value={Number(item.params[spec.key] ?? spec.min)}
              onChange={(e) => { const v = Number(e.target.value); if (Number.isFinite(v)) setParam(spec.key, Math.min(spec.max, Math.max(spec.min, v))); }} />
          </label>
        ))}
      </div>
      {passageStatus && (
        <div className={`space-y-2 rounded-lg p-2 ${passageStatus.conflict ? 'bg-red-500/10' : 'bg-[#0f1119]/50'}`}>
          <RoomDimension text="Przejście wokół" value={itemPassage(item, passage)} min={CLEARANCE_LIMITS.min} max={CLEARANCE_LIMITS.max} disabled={!canEdit}
            onCommit={(v) => setParam('passage', v)} />
          <label className="flex items-center gap-2 text-xs text-[#e5e4e2]/80">
            <input type="checkbox" disabled={!canEdit} checked={typeof item.params.passage !== 'number'}
              onChange={(e) => onChange({ params: e.target.checked ? withoutParam(item.params, 'passage') : { ...item.params, passage } })} />
            Jak w sali ({metres(passage)})
          </label>
          <p className={`text-xs ${passageStatus.conflict ? 'text-red-300' : 'text-[#e5e4e2]/60'}`}>{passageStatus.text}</p>
        </div>
      )}
      {item.kind === 'truss' && <TrussPanel item={item} entry={entry} canEdit={canEdit} onChange={onChange} onLive={onLive} parts={towerParts} />}
      {item.kind === 'mirror_ball' && <MirrorBallPanel item={item} entry={entry} canEdit={canEdit} onChange={onChange} onEquipment={onEquipment} />}
      {item.kind === 'stanchion' && <StanchionPanel item={item} entry={entry} canEdit={canEdit} onChange={onChange} onEquipment={onEquipment} />}
      {item.kind === 'tv' && (
        <TvPanel item={item} entry={entry} canEdit={canEdit} onChange={onChange} onEquipment={onEquipment} stands={tvStands} floor={tvFloor} />
      )}
      {item.kind === 'furniture' && <FurniturePanel item={item} entry={entry} canEdit={canEdit} onChange={onChange} onEquipment={onEquipment} />}
      {item.kind === 'attraction' && (
        <AttractionPanel item={item} entry={entry} canEdit={canEdit} onChange={onChange} onEquipment={onEquipment} cards={attractionCards} />
      )}
      {item.kind === 'scenery' && <SceneryPanel item={item} canEdit={canEdit} onChange={onChange} cards={starCards} onCards={onStarCards} nameOf={nameOf} />}
      {item.kind === 'banner' && <BannerPanel item={item} cards={standCards} support={support} canEdit={canEdit} onChange={onChange} />}
      {item.kind === 'person' && <PersonPanel item={item} canEdit={canEdit} onChange={onChange} />}
      {item.kind === 'dancers' && <DancersPanel item={item} canEdit={canEdit} onChange={onChange} onFitFloor={onFitFloor} />}
      {item.kind === 'dj_booth' && djBoothLook(entry?.catalog) === 'gravity' && (
        <DjDeskPanel item={item} canEdit={canEdit} onChange={onChange} cards={gearCards} onCards={onGearCards} nameOf={nameOf} />
      )}
      {item.kind === 'projection_screen' && <RollScreenPanel item={item} canEdit={canEdit} onChange={onChange} />}
      {(item.kind === 'table_round' || item.kind === 'table_rect' || item.kind === 'seating') && (
        <TableDressingPanel item={item} canEdit={canEdit} onChange={onChange} ware={tableWare} owned={owned} nameOf={nameOf} onWare={onWare}
          onAllTables={onDressTables} />
      )}
      {item.kind === 'stage' && (() => {
        // Podesty jak w magazynie (np. 1 × 2 m), obicie boków (u399) i pokrycie wierzchu (u401).
        const layout = stageDecks(item, entry?.catalog ?? null);
        // Ułożenie podestów (u525): prostopadle albo równolegle do tyłu sceny — kwadratowe bez wyboru.
        const deckLayout = stageDeckLayout(item, entry?.catalog ?? null);
        const cover = stageCover(item.params);
        const top = stageTopCover(item.params);
        const setCover = (patch: Record<string, SceneParamValue>) => {
          const params = { ...item.params, ...patch };
          delete params.skirt;
          onChange({ params });
        };
        return (
          <div className="space-y-2 rounded-lg bg-[#0f1119]/50 p-2">
            {stageFront && (
              <div className="flex flex-wrap items-center gap-2">
                <button type="button" className={secondaryButton} disabled={!canEdit || fixed} onClick={stageFront.onFlip}
                  title="Przód na przeciwnej krawędzi — scena zostaje w miejscu">
                  <ArrowLeftRight className="h-4 w-4" />Odwróć przód sceny
                </button>
                {stageFront.wall && stageFront.front !== null && (
                  <span className="text-xs text-amber-300">Przed sceną tylko {metresShort(stageFront.front)} m do ściany.</span>
                )}
              </div>
            )}
            <p className={label}>
              Podesty {metresShort(layout.across)} × {metresShort(layout.along)} m: {layout.cols} × {layout.rows} = {layout.cols * layout.rows} szt.
            </p>
            {!layout.fits && (
              <p className="text-xs text-amber-300">
                Szerokość albo głębokość nie składa się z całych podestów — ostatni rząd jest węższy, a „Przelicz” pominie scenę. Dopasuj wymiary albo obróć podesty.
              </p>
            )}
            {deckLayout && (
              <label className="block">
                <span className={label}>Ułożenie podestów</span>
                <select className={inputClass} disabled={!canEdit} value={deckLayout}
                  onChange={(e) => setParam('deck_turn', stageDeckTurn(entry?.catalog ?? null, e.target.value as StageDeckLayout))}>
                  {STAGE_DECK_LAYOUTS.map((l) => <option key={l.value} value={l.value}>{l.label}</option>)}
                </select>
              </label>
            )}
            <label className="block">
              <span className={label}>Obicie boków</span>
              <select className={inputClass} disabled={!canEdit} value={cover} onChange={(e) => setCover({ cover: e.target.value })}>
                {STAGE_COVERS.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
              </select>
            </label>
            {cover !== 'none' && (
              <div className="grid grid-cols-2 gap-2">
                <label className="block">
                  <span className={label}>Strony</span>
                  <select className={inputClass} disabled={!canEdit} value={stageCoverSides(item.params)} onChange={(e) => setCover({ cover_sides: e.target.value })}>
                    {STAGE_COVER_SIDES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
                  </select>
                </label>
                <label className="block">
                  <span className={label}>Kolor</span>
                  <input type="color" disabled={!canEdit} className="h-9 w-full cursor-pointer rounded border border-[#d3bb73]/20 bg-transparent"
                    value={stageCoverColor(item.params)} onChange={(e) => setCover({ cover_color: e.target.value })} />
                </label>
              </div>
            )}
            <div className="grid grid-cols-2 gap-2">
              <label className="block">
                <span className={label}>Wierzch sceny</span>
                <select className={inputClass} disabled={!canEdit} value={top} onChange={(e) => setParam('top_cover', e.target.value)}>
                  {STAGE_TOP_COVERS.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
                </select>
              </label>
              {top !== 'none' && (
                <label className="block">
                  <span className={label}>Kolor wierzchu</span>
                  <input type="color" disabled={!canEdit} className="h-9 w-full cursor-pointer rounded border border-[#d3bb73]/20 bg-transparent"
                    value={stageTopColor(item.params)} onChange={(e) => setParam('top_color', e.target.value)} />
                </label>
              )}
            </div>
            {stairs && (
              <label className="block">
                <span className={label}>Schody</span>
                <select className={inputClass} disabled={!canEdit || !stairs.pick} value=""
                  title={stairs.pick ? `${stairs.pick.entry.catalog.name} — strony patrząc od widowni` : undefined}
                  onChange={(e) => { if (e.target.value) stairs.onAdd(e.target.value as StageStairsSide); }}>
                  <option value="">{stairs.pick ? 'Dodaj schody…' : 'Brak schodów w katalogu'}</option>
                  {stairs.pick && STAGE_STAIRS_SIDES.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
                {stairs.pick && !stairs.pick.fits && (
                  <span className="mt-1 block text-xs text-amber-300">
                    {stairs.pick.entry.catalog.name} ({Math.round(stairs.pick.entry.catalog.size_m!.h * 100)} cm) nie pasują do sceny {Math.round(stageHeightOf(item) * 100)} cm.
                  </span>
                )}
              </label>
            )}
            <p className="text-[11px] text-[#e5e4e2]/50">
              Boki: wysłona — tkanina w fałdach na rzepach, koc i HIPS — jednolity panel na całą długość boku, bez łączeń podestów; bez obicia widać nogi podestów. Wierzch: koc albo HIPS przykrywa wszystkie blaty jednolicie, w swoim kolorze.
            </p>
          </div>
        );
      })()}
      {item.kind === 'fixture' && (
        <label className="block">
          <span className={label}>Mocowanie</span>
          <select className={inputClass} disabled={!canEdit} value={fixtureMount(item.params) === 'upright' ? 'upright' : String(item.params.mount || 'standing')}
            onChange={(e) => onChange(mountPatch(item, e.target.value, entry?.catalog.size_m, standCards))}>
            {fixtureMounts(item.params.type).map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
          </select>
        </label>
      )}
      {isMatrix(item, entry?.catalog) && (() => {
        // Cameo Matrix (u534): na pałąku albo panele bez pałąka łączone w ścianę bez szczelin (jak moduły LED).
        const wall = matrixWallOf(item, entry?.catalog);
        const count = (v: number, max: number) => Math.min(max, Math.max(1, Math.round(Number.isFinite(v) ? v : 1)));
        return (
          <div className="space-y-2">
            <label className="block">
              <span className={label}>Panel</span>
              <select className={inputClass} disabled={!canEdit} value={wall ? 'wall' : 'bracket'}
                onChange={(e) => onChange({ params: e.target.value === 'wall' ? { ...item.params, matrix_wall: true } : withoutParam(item.params, 'matrix_wall') })}>
                <option value="bracket">Na pałąku</option>
                <option value="wall">Bez pałąka — panele łączone</option>
              </select>
            </label>
            {wall && (
              <div className="grid grid-cols-2 gap-2">
                {numberField('Panele w poziomie', wall.cols, (v) => setParam('matrix_cols', count(v, MATRIX_WALL.cols)), 1, '')}
                {numberField('Panele w pionie', wall.rows, (v) => setParam('matrix_rows', count(v, MATRIX_WALL.rows)), 1, '')}
              </div>
            )}
          </div>
        );
      })()}
      {stand && <FixtureStandPanel item={item} stand={stand} cards={standCards} support={support} canEdit={canEdit} onChange={onChange} />}
      {item.kind === 'fixture' && lightFields}
      {item.kind === 'fixture' && dmx && (
        <FixtureDmxFields item={item} rows={dmx.rows} canEdit={canEdit} free={dmx.free}
          onPatch={(patch) => onChange({ params: withItemDmx(item.params, patch) })} />
      )}
      {(item.kind === 'decor' || item.kind === 'column') && (
        <label className="block">
          <span className={label}>Kształt</span>
          <select className={inputClass} disabled={!canEdit} value={String(item.params.shape || 'box')} onChange={(e) => setParam('shape', e.target.value)}>
            {DECOR_SHAPES.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
          </select>
        </label>
      )}
      {item.kind === 'decor' && (
        <label className="flex items-center gap-2">
          <span className={label}>Kolor</span>
          <input type="color" disabled={!canEdit} className="h-8 w-14 cursor-pointer rounded border border-[#d3bb73]/20 bg-transparent"
            value={/^#[0-9a-f]{6}$/i.test(String(item.params.color || '')) ? String(item.params.color) : '#adb5bd'} onChange={(e) => setParam('color', e.target.value)} />
        </label>
      )}
      {item.kind === 'composition' && item.decor && (
        <div className="space-y-2 rounded-lg bg-[#0f1119]/50 p-2">
          <p className="text-sm text-[#e5e4e2]">{decorTemplateInfo(item.decor.base.template).label}</p>
          <p className="text-xs text-[#e5e4e2]/70">{decorDimensionsText(item.decor)}</p>
          <ul className="space-y-0.5 text-xs text-[#e5e4e2]/80">
            {decorBom(item.decor).map((line) => {
              const have = owned(line.equipmentId);
              return <li key={line.equipmentId}>{line.count} × {line.name}<span className="text-[#e5e4e2]/50">{have != null ? ` (w magazynie ${have})` : ''}</span></li>;
            })}
          </ul>
          {canEdit && (
            <div className="flex flex-wrap gap-1">
              {onEditDecor && <button type="button" className={secondaryButton} onClick={onEditDecor}><Sparkles className="h-4 w-4" />Zmień kompozycję…</button>}
              {onDecorTables && (
                <VisualizationHint title="Na stoły" text="Ta sama kompozycja na środku zaznaczonych stołów, a bez zaznaczonych — na wszystkich. Kompozycja stojąca już na stole jest zastępowana.">
                  <button type="button" className={secondaryButton} onClick={onDecorTables}><LayoutGrid className="h-4 w-4" />Na stoły</button>
                </VisualizationHint>
              )}
            </div>
          )}
        </div>
      )}
      {item.kind === 'buffet' && (
        <label className="block">
          <span className={label}>Bemary</span>
          <select className={inputClass} disabled={!canEdit} value={String(item.params.dish_shape || 'rect')} onChange={(e) => setParam('dish_shape', e.target.value)}>
            {DISH_SHAPES.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
          </select>
        </label>
      )}
      {item.kind === 'buffet' && (
        // Ekspres do kawy na początku bufetu (u540); szklanki i patery z ciastem — liczby wyżej.
        <label className="flex items-center gap-2 text-xs text-[#e5e4e2]/80">
          <input type="checkbox" disabled={!canEdit} checked={item.params.coffee === true} onChange={(e) => setParam('coffee', e.target.checked)} />
          Ekspres do kawy
        </label>
      )}
      {item.kind === 'seating' && (
        <p className="text-xs text-[#e5e4e2]/60">
          {Math.round(Number(item.params.rows) || 0) * Math.round(Number(item.params.seats) || 0)} miejsc. Blok stoi przodem do sceny; łuk — rzędy na okręgu wokół punktu przed blokiem.
        </p>
      )}
      {(item.kind === 'window' || item.kind === 'door') && <p className="text-xs text-[#e5e4e2]/60">Przy przesuwaniu przyciąga się do najbliższej ściany (z Alt — bez przyciągania).</p>}
      {item.kind === 'audience' && (
        <label className="block">
          <span className={label}>Widownia</span>
          <select className={inputClass} disabled={!canEdit} value={String(item.params.ear || 'seated')} onChange={(e) => setParam('ear', e.target.value)}>
            {AUDIENCE_KINDS.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
          </select>
          <span className="mt-1 block text-[11px] text-[#e5e4e2]/50">Powierzchnia predykcji w MAPP 3D. Gdy są w scenie, zastępują obrys sali.</span>
        </label>
      )}
      {item.kind === 'speaker_line' && <p className="text-xs text-[#e5e4e2]/60">Głośnik przesuwany w pobliżu linii przyciąga się do niej frontem (Alt wciśnięty w trakcie przeciągania — bez przyciągania). Linia nie trafia do plików.</p>}
      {item.kind === 'speaker' && (
        <p className="text-xs text-[#e5e4e2]/60">
          {angles && (angles.h || angles.v)
            ? `Pokrycie z karty: ${angles.h ? `${angles.h}° poziomo` : ''}${angles.h && angles.v ? ' × ' : ''}${angles.v ? `${angles.v}° pionowo` : ''}.`
            : 'Brak kąta pokrycia na karcie (Magazyn → sprzęt → Wizualizacja) — widać tylko oś skrzyni.'}
          {coverage?.distances.length ? ` Oś trafia w widownię (uszy) w odległości ${Array.from(new Set(coverage.distances)).map((d) => metres(d)).join(', ')}.` : ' Oś nie trafia w wysokość uszu — pochyl głośnik.'}
        </p>
      )}
      {item.kind === 'speaker' && (() => {
        // Subwoofer (u440): bez statywu; podwieszony — tylko z olinowaniem (900-LFC: MRK-900 pod ramą MG-LEOPARD/900).
        const stacks = speakerStacks(entry?.catalog);
        return (
          <label className="block">
            <span className={label}>Ustawienie</span>
            {stacks.length > 1 ? (
              <select className={inputClass} disabled={!canEdit} value={speakerStackOf(item, entry?.catalog)}
                onChange={(e) => onChange(standPatch(item, { ...item.params, stack: e.target.value }, e.target.value === 'stand'))}>
                {stacks.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
              </select>
            ) : (
              <span className="mt-1 block text-sm text-[#e5e4e2]">{stacks[0].label}</span>
            )}

          </label>
        );
      })()}
      {item.kind === 'speaker' && speakerCanLie(entry?.catalog) && (() => {
        // KS212C (u443): pionowo albo na boku; stos tylko na boku (QSC, najwyżej 2).
        const count = Math.max(1, Math.round(Number(item.params.count) || 1));
        const setLay = (value: string) => {
          const next = { ...item.params };
          if (value === 'side') next.lay = 'side';
          else delete next.lay;
          onChange({ params: next });
        };
        return (
          <label className="block">
            <span className={label}>Ułożenie</span>
            <select className={inputClass} disabled={!canEdit || count > 1} value={speakerLaid(item, entry?.catalog) ? 'side' : 'upright'}
              title={count > 1 ? 'Stos KS212C tylko na boku (QSC)' : 'Pionowo — gniazdo M20 na wierzchu; na boku — na nóżkach lewego boku, M20 u góry'} onChange={(e) => setLay(e.target.value)}>
              {SPEAKER_LAYS.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
            </select>
            {count > QSC_KS_SIDE.max && <span className="mt-1 block text-[11px] text-amber-300">QSC: najwyżej {QSC_KS_SIDE.max} KS212C w stosie.</span>}
          </label>
        );
      })()}
      {item.kind === 'speaker' && speakerStackOf(item, entry?.catalog) === 'stand' && (
        <p className="text-xs text-[#e5e4e2]/60">{standText(item.z, support)}</p>
      )}
      {item.kind === 'speaker' && (
        <MeyerRigPanel item={item} catalog={entry?.catalog ?? null} canEdit={canEdit}
          onParams={(patch) => onChange({ params: { ...item.params, ...patch } })} onTilt={(tilt) => onChange({ tilt })} />
      )}
      {item.kind === 'speaker' && (
        <SpeakerStackPanel item={item} catalog={entry?.catalog ?? null} canEdit={canEdit} focus={cabinetFocus}
          onParams={(params) => onChange({ params })} />
      )}
      {item.kind === 'speaker' && (
        <SpeakerPolePanel item={item} catalog={entry?.catalog ?? null} canEdit={canEdit} onParams={(params) => onChange({ params })} rider={rider} />
      )}
      {reference && (() => {
        const d = itemReferenceDistance(item, entry?.catalog ?? null, reference);
        return (
          <div className="space-y-1 rounded-lg bg-[#0f1119]/50 p-2">
            <p className={label}>Od linii odniesienia</p>
            <div className="grid grid-cols-2 gap-2">
              <RoomDimension text="Najbliższa krawędź" value={Math.round(d.nearest * 100) / 100} min={-1000} max={1000} disabled={!canEdit || fixed}
                onCommit={onReferenceDistance} />
              <div className="text-xs text-[#e5e4e2]/70">
                <p>Środek: {metres(d.center)}</p>
                <p>Wzdłuż linii: {metres(d.along)}</p>
              </div>
            </div>
            <p className="text-[11px] text-[#e5e4e2]/50">Wpisz odległość — element przesunie się w poprzek linii (np. 3 m od ściany przy ekranie).</p>
          </div>
        );
      })()}
      {item.kind === 'dance_floor' && (() => {
        const floor = itemFloor(item);
        return (
          <div className="rounded-lg bg-[#0f1119]/50 p-2">
            <FloorSurfaceEditor title="Nawierzchnia parkietu" none="Bez nawierzchni (strefa na rzucie)" value={floor} canEdit={canEdit}
              onChange={(next) => onChange({ params: withItemFloor(item.params, next) })} upload={surface.upload}
              sampleUrl={floor?.image ? surface.url(floor.image) : null}
              hint="Nawierzchnia na całym parkiecie w widoku, w linku i w plikach: wzór albo próbka ze zdjęcia powtarzana wzdłuż parkietu." />
          </div>
        );
      })()}
      {graphic && (
        <div className="space-y-2 rounded-lg bg-[#0f1119]/50 p-2">
          <p className={label}>{graphic.screen?.video ? 'Wideo' : 'Grafika'} na froncie {item.kind === 'led_wall' || item.kind === 'tv' || item.kind === 'projection_screen' ? 'ekranu' : 'elementu'}</p>
          {graphic.has && (graphic.url
            ? <Image src={graphic.url} alt={graphic.screen?.video ? 'Klatka wideo na ekranie' : 'Grafika na ekranie'} width={320} height={180} unoptimized className="h-auto max-h-32 w-full rounded object-contain bg-black" />
            : <p className="text-xs text-[#e5e4e2]/60">Grafika wgrana (podgląd po odświeżeniu).</p>)}
          {graphic.screen?.video && <p className="text-[11px] text-[#e5e4e2]/60">Wideo gra w widoku w pętli, bez dźwięku. Na podglądzie — klatka z wideo (z niej pliki wizualizatora).</p>}
          {graphic.shared && <p className="text-[11px] text-[#d3bb73]">Część wspólnego obrazu ekranów — zmiana tutaj dotyczy tylko tego ekranu.</p>}
          {graphic.mirror?.source && <p className="text-[11px] text-[#d3bb73]">Powiela „{graphic.mirror.source}” — pokazuje to samo co on.</p>}
          {canEdit && (
            <div className="flex flex-wrap gap-1">
              <button type="button" className={secondaryButton} onClick={graphic.onChoose}><ImagePlus className="h-4 w-4" />{graphic.has && !graphic.screen?.video && !graphic.mirror?.source ? 'Zmień grafikę…' : 'Wgraj grafikę…'}</button>
              {graphic.screen && <button type="button" className={secondaryButton} onClick={graphic.screen.onChooseVideo}><Film className="h-4 w-4" />{graphic.screen.video && !graphic.mirror?.source ? 'Zmień wideo…' : 'Wgraj wideo…'}</button>}
              {graphic.mirror && !graphic.mirror.source && graphic.mirror.main && (
                <button type="button" className={secondaryButton} onClick={graphic.mirror.onMirror}
                  title={`Pokazuje to, co „${graphic.mirror.main}” (największy ekran LED) — także po zmianie jego grafiki albo wideo.`}>
                  <Copy className="h-4 w-4" />Powiel ekran główny
                </button>
              )}
              {graphic.mirror?.source && <button type="button" className={secondaryButton} onClick={graphic.mirror.onStop}><Unlink className="h-4 w-4" />Przestań powielać</button>}
              {graphic.has && <button type="button" className={secondaryButton} onClick={graphic.onRemove}><ImageMinus className="h-4 w-4" />Usuń</button>}
            </div>
          )}
          {graphic.mockup && (
            <button type="button" className={secondaryButton} onClick={graphic.mockup}
              title="Ekran z kabinetami, materiał w skali ekranu, zbliżenie piksel po pikselu i ułożenie materiału; klient akceptuje skalę w linku.">
              <Monitor className="h-4 w-4" />Makieta ekranu…
            </button>
          )}
          {graphic.screen && (
            <label className="block" title="Jasność ekranu jak w ustawieniach ekranu LED albo telewizora — widać ją w widoku, w linku dla klienta i w plikach.">
              <span className="flex items-baseline justify-between">
                <span className={label}>Jasność ekranu</span>
                <span className="text-xs tabular-nums text-[#e5e4e2]/80">{graphic.screen.level}%</span>
              </span>
              <ScreenLevelSlider level={graphic.screen.level} disabled={!canEdit} onLevel={graphic.screen.onLevel} />
            </label>
          )}
          {canEdit && graphic.screen && graphic.screen.copies > 0 && (
            <button type="button" className={secondaryButton} onClick={graphic.screen.onCopy}
              title="Wszystkie telewizory i monitory pokazują to, co ten ekran — także po zmianie grafiki albo wideo.">
              <Copy className="h-4 w-4" />Powiel na telewizory ({graphic.screen.copies})
            </button>
          )}
          <p className="text-[11px] text-[#e5e4e2]/50">
            Obraz {graphic.screen ? 'albo wideo ' : ''}wypełnia front (przycięty do proporcji). Plik można też przeciągnąć z dysku na element w widoku albo wybrać z menu pod prawym przyciskiem.
            {graphic.screen ? ' Wideo: MP4, MOV… — duży plik jest przy wgrywaniu kompresowany do 1920 px, na ekran LED — do rozdzielczości ekranu (najwyżej 3840 px).' : ''}
          </p>
        </div>
      )}
      <p className={`text-xs ${ceiling && top > ceiling - 0.1 ? 'text-red-300' : 'text-[#e5e4e2]/50'}`}>
        Góra elementu: {metres(top)}{ceiling ? ` · sufit ${metres(ceiling)}` : ''}
      </p>
      {canEdit && (
        <div className="flex gap-2">
          <button type="button" className={secondaryButton} onClick={onDuplicate}><Copy className="h-4 w-4" />Powiel</button>
          <button type="button" className={dangerButton} disabled={fixed} title={fixed ? 'Zablokowany — odblokuj kłódkę, aby usunąć' : undefined}
            onClick={onRemove}><Trash2 className="h-4 w-4" />Usuń</button>
        </div>
      )}
    </div>
  );
}

// MARK: Olinowanie Meyer Sound

/**
 * Bryły i olinowanie Meyer Sound (`visualizationMeyer.ts`): grono LINA na ramie MG-MINA/LINA — rysunek grona z boku i kąty
 * skrzynia po skrzyni od góry (`MeyerArrayView`): w gronie podwieszonym rama (orientacja) nad listą, górna LINA — kąt pod ramą,
 * kolejne — kąt tylnego GuideALinka do skrzyni wyżej; w stosie kolejne — kąt do skrzyni niżej, dolna — etykieta łącznika na ramie,
 * rama (albo podłoże) pod listą; kąt każdej skrzyni, wysokość, masa i limity producenta. 900-LFC: stos na wózku MCF-900, olinowanie MRK-900 (w stosie do wyboru, domyślnie bez —
 * jak w magazynie), grono pod ramą MG-LEOPARD/900 (z katalogu).
 */
/** Uchwyt LINA bez ramy (u438): jarzmo MYA-MINA/LINA albo uchwyt U MUB-MINA/LINA — wybór i adapter na sztycę (pochylenie i kąty
 * skrzyń od u444 — przy rysunku z boku, `MeyerRigPanel`). */
function MeyerHardwareFields({ item, rig, canEdit, onParams }: {
  item: SceneItem; rig: MeyerRig | null; canEdit: boolean; onParams: (patch: Record<string, SceneParamValue>) => void;
}) {
  const stack = String(item.params.stack || 'ground');
  const hw = rig?.hardware ?? null;
  return (
    <div className="space-y-1">
      <label className="block">
        <span className={label}>Uchwyt LINA</span>
        <select className={inputClass} disabled={!canEdit} value={hw?.kind ?? ''} onChange={(e) => onParams({ hardware: e.target.value })}>
          <option value="">Bez uchwytu (rama MG-MINA albo skrzynie osobno)</option>
          <option value="mya">Jarzmo MYA-MINA/LINA — podwieszone do 3, na sztycy do 2</option>
          <option value="mub">Uchwyt U MUB-MINA/LINA — {stack === 'flown' ? 'podwieszony do 5 (z kratownicy do 2)' : 'na podłożu albo sztycy do 2'}</option>
        </select>
      </label>
      {hw?.kind === 'mub' && stack === 'ground' && (
        <label className="flex items-center gap-2 text-xs text-[#e5e4e2]/80">
          <input type="checkbox" disabled={!canEdit} checked={hw.adapter} onChange={(e) => onParams({ pole_mount: e.target.checked })} />
          Na sztycy (adapter 35 mm pod uchwytem)
        </label>
      )}
    </div>
  );
}

function MeyerRigPanel({ item, catalog, canEdit, onParams, onTilt, pole = false }: {
  item: SceneItem; catalog: SceneCatalogEntry | null; canEdit: boolean; onParams: (patch: Record<string, SceneParamValue>) => void;
  onTilt: (tilt: number) => void;
  /** Na sztycy subwoofera (u459): uchwyt wybrany w „Na sztycy” — bez pól uchwytu. */
  pole?: boolean;
}) {
  const rig = meyerRig(item, catalog);
  if (!rig) return null;
  const count = rig.cabinets.length;
  const p = rig.params;
  const kg = (v: number) => (Math.round(v * 100) / 100).toLocaleString('pl-PL');
  const splayOptions = LINA_SPLAYS.map((v) => ({ value: String(v), label: meyerSplayText(v) }));
  const setSplay = (k: number, value: number) => {
    const next = [...p.splays];
    next[k] = value;
    onParams({ splays: formatSplays(next) });
  };
  const splayRow = (k: number, title: string): MeyerArrayRow => ({
    value: String(p.splays[k]), options: splayOptions, onChange: (v) => setSplay(k, Number(v)), title,
  });
  const warnings = rig.warnings.map((w) => <p key={w} className="text-xs text-amber-300">{w}</p>);
  const hw = rig.hardware;
  if (hw) {
    // Uchwyt bez ramy (u444): rysunek z boku jak przy gronie — przy skrzyni na uchwycie pochylenie uchwytu, przy pozostałych kąt
    // tylnego GuideALinka do skrzyni bliżej uchwytu; wiersz uchwytu — jego nazwa.
    const ref = meyerHardwareRef(hw.kind, count, rig.flown);
    const tilts = meyerHardwareTilts(rig);
    const current = tilts.find((a) => Math.abs(a - item.tilt) < 1e-6);
    const off = hw.kind === 'mub' && count > 1 ? ' — poza otworami uchwytu' : '';
    const rows: MeyerArrayRow[] = rig.cabinets.map((_, k): MeyerArrayRow => {
      if (k === ref) {
        return {
          value: String(current ?? item.tilt),
          options: [
            ...(current === undefined ? [{ value: String(item.tilt), label: `${meyerAngleText(item.tilt)}${off}` }] : []),
            ...tilts.map((a) => ({ value: String(a), label: meyerAngleText(a) })),
          ],
          onChange: (v) => onTilt(Number(v)),
          title: hw.kind === 'mub'
            ? `Pochylenie uchwytu U${hw.hung ? ' podwieszonego' : ''}${hw.reversed ? ` (obrócony o 180° — ${hw.hung ? 'w górę' : 'w dół'})` : ''}`
            : 'Pochylenie jarzma (wokół sworznia)',
        };
      }
      return k < ref
        ? splayRow(k, `Kąt między skrzynią ${k + 1} a ${k + 2} — tylny GuideALink`)
        : splayRow(k - 1, `Kąt między skrzynią ${k} a ${k + 1} — tylny GuideALink`);
    });
    const frame: MeyerArrayFrame = {
      kind: 'label', title: hw.adapter ? `${hw.label} na adapterze 35 mm` : hw.label,
      text: `${hw.kind === 'mub' ? (hw.hung ? 'Uchwyt U (podwieszony)' : 'Uchwyt U') : 'Jarzmo'}${hw.reversed ? ' (obrócony)' : ''}${hw.adapter ? ' + adapter' : ''}`,
    };
    return (
      <div className="space-y-2 rounded-lg bg-[#0f1119]/50 p-2">
        <p className={label}>Olinowanie Meyer Sound — {hw.label}</p>
        {!pole && <MeyerHardwareFields item={item} rig={rig} canEdit={canEdit} onParams={onParams} />}
        <MeyerArrayView rig={rig} rows={rows} frame={frame} canEdit={canEdit} />
        <p className="text-xs text-[#e5e4e2]/60">
          {metres(rig.bounds.z1 - rig.bounds.z0)} · {kg(count * rig.cabinet.weight + MEYER_HARDWARE[hw.kind].weight)} kg z uchwytem
        </p>
        {warnings}
      </div>
    );
  }
  if (rig.model === '900-LFC') {
    const stack = String(item.params.stack || 'ground');
    return (
      <div className="space-y-1">
        {stack === 'ground' && (
          <label className="flex items-center gap-2 text-xs text-[#e5e4e2]/80">
            <input type="checkbox" disabled={!canEdit} checked={rig.params.caster} onChange={(e) => onParams({ caster: e.target.checked })} />
            Na wózku MCF-900
          </label>
        )}
        <label className="flex items-center gap-2 text-xs text-[#e5e4e2]/80" title={stack === 'flown' ? 'Podwieszone 900-LFC zawsze z olinowaniem MRK-900' : undefined}>
          <input type="checkbox" disabled={!canEdit || stack === 'flown'} checked={rig.rigging} onChange={(e) => onParams({ rigging: e.target.checked })} />
          Olinowanie MRK-900 (łączniki i sworznie na skrzyniach)
        </label>
        {stack === 'flown' && !rig.grid && (
          <p className="text-xs text-[#e5e4e2]/60">Brak ramy MG-LEOPARD/900 — wpisz ją na karcie sprzętu (Wizualizacja → rama do gron).</p>
        )}
        {warnings}
      </div>
    );
  }
  if (!rig.array) {
    const hint = rig.model !== 'LINA' ? null : !meyerHasGrid(catalog) ? 'Grono z kątami — wpisz ramę MG-MINA na karcie sprzętu (Wizualizacja → rama do gron).' : null;
    return (
      <div className="space-y-1">
        {rig.model === 'LINA' && <MeyerHardwareFields item={item} rig={rig} canEdit={canEdit} onParams={onParams} />}
        {hint && <p className="text-xs text-[#e5e4e2]/60">{hint}</p>}
      </div>
    );
  }
  const weight = count * rig.cabinet.weight + (rig.grid ? MEYER_GRID.weight : 0);
  // Wiersz skrzyni k (od góry): kąt łącznika od strony ramy — w gronie do skrzyni wyżej, w stosie do skrzyni niżej.
  const rows: MeyerArrayRow[] = rig.cabinets.map((_, k): MeyerArrayRow => {
    if (rig.flown) {
      return k === 0
        ? {
          value: String(p.top), options: LINA_GRID_TOP[p.grid].map((a) => ({ value: String(a), label: meyerAngleText(a) })),
          onChange: (v) => onParams({ top: Number(v) }), title: 'Kąt górnej LINA pod ramą',
        }
        : splayRow(k - 1, `Kąt między skrzynią ${k} a ${k + 1} — tylny GuideALink`);
    }
    if (k < count - 1) return splayRow(k, `Kąt między skrzynią ${k + 1} a ${k + 2} — tylny GuideALink`);
    return p.groundFrame
      ? {
        value: String(p.base), options: LINA_SPLAYS.map((v) => ({ value: String(v), label: linaBaseText(v) })),
        onChange: (v) => onParams({ base: Number(v) }), title: 'Tylny łącznik dolnej LINA na ramie (etykieta — kąt)',
      }
      : { value: null, options: [], onChange: () => undefined, title: 'Dolna LINA na podłożu', note: 'na podłożu' };
  });
  const frame: MeyerArrayFrame = rig.flown
    ? {
      kind: 'select', title: 'Orientacja ramy MG-MINA/LINA', value: p.grid,
      options: LINA_GRID_ORIENTATIONS.map((o) => ({ value: o.value, label: `Rama: ${o.short}`, title: `${o.label}: ${o.hint}` })),
      onChange: (v) => {
        const grid = v === 'up' ? 'up' : 'down';
        onParams({ grid, top: LINA_GRID_TOP[grid][0] });
      },
    }
    : {
      kind: 'toggle', title: 'Stos na ramie MG-MINA/LINA (groundstack)', label: 'Rama pod stosem', checked: p.groundFrame,
      onChange: (checked) => onParams({ ground_frame: checked }),
    };
  return (
    <div className="space-y-2 rounded-lg bg-[#0f1119]/50 p-2">
      <p className={label}>
        Olinowanie Meyer Sound — {rig.flown ? 'grono pod ramą MG-MINA/LINA' : rig.grid ? 'stos na ramie MG-MINA/LINA' : 'stos bez ramy'}
      </p>
      <MeyerHardwareFields item={item} rig={rig} canEdit={canEdit} onParams={onParams} />
      <MeyerArrayView rig={rig} rows={rows} frame={frame} canEdit={canEdit} />
      <p className="text-xs text-[#e5e4e2]/60">
        {metres(rig.bounds.z1 - rig.bounds.z0)} · {kg(weight)} kg{rig.grid ? ' z ramą' : ''}
      </p>
      {warnings}
    </div>
  );
}

// MARK: Sztyca w subwooferze (u438)

/**
 * Sztyca w gnieździe na wierzchu stosu (`params.pole`): włącznik i długość nad wierzchem skrzyni; Gravity SP 2332 B albo TLS P 431
 * po długości. Głośnik (albo LINA na jarzmie / uchwycie U) staje na jej końcu szybkim łączeniem — i jeździ razem z nią.
 */
/**
 * Co stoi na sztycy (u446): głośniki z katalogu, wybór (`other` — inny element z szybkiego łączenia) i zmiana; element na sztycy,
 * jego karta i zmiana (u459: LINA na uchwycie — liczba i kąty).
 */
interface PoleRider {
  choices: PoleRiderChoice[]; value: string; onChange: (value: string) => void;
  item: SceneItem | null; catalog: SceneCatalogEntry | null; onItem: (patch: Partial<SceneItem>) => void;
}

function SpeakerPolePanel({ item, catalog, canEdit, onParams, rider }: {
  item: SceneItem; catalog: SceneCatalogEntry | null; canEdit: boolean; onParams: (params: Record<string, SceneParamValue>) => void;
  rider: PoleRider | null;
}) {
  const base = speakerStackTop(item, catalog);
  if (base === null) return null;
  const pole = speakerPole(item, catalog);
  const set = (length: number | null) => {
    const next = { ...item.params };
    if (length === null) delete next.pole;
    else next.pole = Math.round(length * 1000) / 1000;
    onParams(next);
  };
  return (
    <div className="space-y-1 rounded-lg bg-[#0f1119]/50 p-2">
      <label className="flex items-center gap-2 text-xs text-[#e5e4e2]/80">
        <input type="checkbox" disabled={!canEdit} checked={!!pole} onChange={(e) => set(e.target.checked ? SPEAKER_POLE_LIMITS.default : null)} />
        Sztyca w gnieździe na wierzchu (M20 / 35 mm)
      </label>
      {pole && (
        <>
          <RoomDimension text="Długość sztycy nad skrzynią" value={Math.round(pole.length * 100) / 100} min={SPEAKER_POLE_LIMITS.min}
            max={SPEAKER_POLE_LIMITS.max} disabled={!canEdit} onCommit={(v) => set(v)} />
          <p className="text-xs text-[#e5e4e2]/60">
            Gravity {pole.kind === 'sp' ? 'SP 2332 B' : 'TLS P 431'} · wierzch {metres(item.z + pole.top)}
          </p>
          {pole.note && <p className="text-xs text-amber-300">{pole.note}</p>}
          {rider && (
            <label className="block">
              <span className={label}>Na sztycy</span>
              <select className={inputClass} disabled={!canEdit} value={rider.value} onChange={(e) => rider.onChange(e.target.value)}>
                <option value="">Nic</option>
                {rider.value === 'other' && <option value="other" disabled>Inny element (szybkie łączenie)</option>}
                {rider.choices.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
              </select>
            </label>
          )}
          {rider?.item && (() => {
            // LINA na uchwycie U albo jarzmie na sztycy (u459): ile LINA (do dwóch — Meyer Sound) i kąty jak na statywie.
            const on = rider.item;
            const rig = meyerRig(on, rider.catalog);
            if (!rig?.hardware) return null;
            const max = rig.hardware.kind === 'mub' ? MEYER_HARDWARE.mub.max : MEYER_HARDWARE.mya.poleMax;
            return (
              <>
                <label className="block">
                  <span className={label}>LINA na {rig.hardware.kind === 'mub' ? 'uchwycie' : 'jarzmie'}</span>
                  <select className={inputClass} disabled={!canEdit} value={rig.cabinets.length}
                    onChange={(e) => rider.onItem({ params: { ...on.params, count: Number(e.target.value) } })}>
                    {Array.from({ length: Math.max(max, rig.cabinets.length) }, (_, k) => k + 1).map((n) => <option key={n} value={n}>{n}</option>)}
                  </select>
                </label>
                <MeyerRigPanel item={on} catalog={rider.catalog} canEdit={canEdit} pole
                  onParams={(patch) => rider.onItem({ params: { ...on.params, ...patch } })} onTilt={(tilt) => rider.onItem({ tilt })} />
              </>
            );
          })()}
        </>
      )}
    </div>
  );
}

// MARK: Skrzynie w stosie (u437)

/**
 * Skrzynie w stosie (`SpeakerStackView`): przodem / tyłem, opóźnienie i polaryzacja każdej skrzyni od góry — kardioida i ustawienia
 * wyjść procesora do MAPP 3D. 900-LFC: skrzynia obrócona tyłem dostaje ustawienia Meyer Sound (`speakerRearPatch`) i limit stosu.
 * Grono LINA na ramie — bez tych ustawień (`speakerStack` → `null`).
 */
function SpeakerStackPanel({ item, catalog, canEdit, focus, onParams }: {
  item: SceneItem; catalog: SceneCatalogEntry | null; canEdit: boolean; focus: { index: number; seq: number } | null;
  onParams: (params: Record<string, SceneParamValue>) => void;
}) {
  const stack = speakerStack(item, catalog);
  if (!stack) return null;
  const count = stack.poses.length;
  const cabinets = speakerCabinets(item.params, count);
  const lfc = meyerModel(catalog) === '900-LFC';
  const write = (next: SpeakerCabinet[]) => onParams(withSpeakerCabinets(item.params, next));
  const change = (k: number, patch: Partial<SpeakerCabinet>) => write(cabinets.map((c, i) => (i === k ? { ...c, ...patch } : c)));
  const rear = cabinets.filter((c) => c.rear).length;
  const processed = cabinets.filter((c) => c.delay > 0 || c.invert).length;
  return (
    <div className="space-y-2 rounded-lg bg-[#0f1119]/50 p-2">
      <p className={label}>{count > 1 ? `Skrzynie w stosie — od góry (${rear ? `${rear} z ${count} tyłem` : 'wszystkie przodem'})` : 'Skrzynia'}</p>
      <SpeakerStackView stack={stack} cabinets={cabinets} canEdit={canEdit} focus={focus}
        onRear={(k, back) => write(cabinets.map((c, i) => (i === k ? speakerRearPatch(c, back, catalog) : c)))} onCabinet={change} />
      {lfc && (
        <p className="text-xs text-[#e5e4e2]/60">
          Kardioida 900-LFC: 3 skrzynie, 1 tyłem (polaryzacja odwrócona, +{speakerDelayText(LFC_STACK.rearDelayMs)})
        </p>
      )}
      {processed > 0 && <p className="text-xs text-[#e5e4e2]/60">Skrzyń z opóźnieniem albo odwróconą polaryzacją: {processed}.</p>}
    </div>
  );
}

// MARK: Zaznaczenie i grupy

/** „2 ekrany”, „5 ekranów”, „22 ekrany”. */
const screensWord = (n: number) => (n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? 'ekrany' : 'ekranów');

/** Zaznaczenie: ekrany do wspólnego obrazu (u461) — liczba, wideo na wszystkich, wspólny obraz (wymiary całości, podgląd). */
interface SpanScreens {
  count: number; video: boolean; canvas: [number, number] | null; url: string | null; playing: boolean; has: boolean;
  onImage: () => void; onVideo: () => void; onRemove: () => void;
}

/**
 * Przesuń i obróć całość (u554): zaznaczenie (np. grupa kratownic) o podaną wartość — w lewo, w prawo, w górę i w dół rzutu
 * (jak strzałki), wyżej / niżej (bez stołów, sceny, krzeseł — mają stałą wysokość) i obrót o podany kąt wokół środka
 * zaznaczenia; układ elementów zostaje.
 */
function SelectionMove({ placement, liftable, onMove, onRotate }: {
  placement: { x: number; y: number; z: number | null } | null;
  /** Ile zaznaczonych elementów ma wysokość do zmiany (0 — „Wyżej” i „Niżej” wyłączone). */
  liftable: number;
  onMove: (move: { dx: number; dy: number; dz: number }) => void;
  onRotate: (delta: number) => void;
}) {
  const [step, setStep] = useState('0,5');
  const [angle, setAngle] = useState('15');
  const amount = (text: string, max: number) => {
    const value = Math.abs(Number(text.trim().replace(',', '.')));
    return Number.isFinite(value) ? Math.min(max, value) : 0;
  };
  const distance = amount(step, 100);
  const turn = amount(angle, 360);
  const move = (dx: number, dy: number, dz: number) => onMove({ dx: dx * distance, dy: dy * distance, dz: dz * distance });
  const arrow = (title: string, icon: ReactNode, onClick: () => void, disabled = !distance) => (
    <button type="button" title={title} aria-label={title} disabled={disabled} className={secondaryButton} onClick={onClick}>
      {icon}
    </button>
  );
  return (
    <div className="space-y-2 rounded-lg bg-[#0f1119]/50 p-2">
      <label className="flex items-center gap-2">
        <span className={label}>Przesuń całość o</span>
        <input inputMode="decimal" className={`${inputClass} max-w-[5rem]`} value={step} aria-label="Przesuń całość o — metry"
          onChange={(e) => setStep(e.target.value)} />
        <span className={label}>m</span>
      </label>
      <div className="flex items-start gap-3">
        <div className="grid w-fit grid-cols-3 gap-1">
          <span />
          {arrow('Do góry rzutu (↑)', <ArrowUp className="h-4 w-4" />, () => move(0, 1, 0))}
          <span />
          {arrow('W lewo (←)', <ArrowLeft className="h-4 w-4" />, () => move(-1, 0, 0))}
          {arrow('Do dołu rzutu (↓)', <ArrowDown className="h-4 w-4" />, () => move(0, -1, 0))}
          {arrow('W prawo (→)', <ArrowRight className="h-4 w-4" />, () => move(1, 0, 0))}
        </div>
        <div className="grid gap-1">
          <button type="button" title="PageUp" disabled={!distance || !liftable} className={secondaryButton} onClick={() => move(0, 0, 1)}>
            <ChevronsUp className="h-4 w-4" />Wyżej
          </button>
          <button type="button" title="PageDown" disabled={!distance || !liftable} className={secondaryButton} onClick={() => move(0, 0, -1)}>
            <ChevronsDown className="h-4 w-4" />Niżej
          </button>
        </div>
      </div>
      <label className="flex items-center gap-2">
        <span className={label}>Obróć wokół środka o</span>
        <input inputMode="decimal" className={`${inputClass} max-w-[4.5rem]`} value={angle} aria-label="Obróć wokół środka o — stopnie"
          onChange={(e) => setAngle(e.target.value)} />
        <span className={label}>°</span>
      </label>
      <div className="flex gap-1">
        {arrow('Przeciwnie do wskazówek zegara (R)', <RotateCcw className="h-4 w-4" />, () => onRotate(turn), !turn)}
        {arrow('Zgodnie ze wskazówkami zegara (Shift+R)', <RotateCw className="h-4 w-4" />, () => onRotate(-turn), !turn)}
      </div>
      {placement && (
        <p className="text-[11px] text-[#e5e4e2]/50">
          Środek X {metresShort(placement.x)} · Y {metresShort(placement.y)} m{placement.z !== null ? ` · najniżej ${metres(placement.z)}` : ''}
        </p>
      )}
    </div>
  );
}

function SelectionPanel({
  title, count, units, hasGroup, canEdit, onGroup, onUngroup, onAlign, onDistribute, onCenter, onMirror, onRepeat, onDuplicate, onRemove,
  onSaveBlock, lightFields, locked, onLock, screens, moveTools,
}: {
  /** Przesuń i obróć całość o wartość (u554); `null` — bez prawa edycji. */
  moveTools: ReactNode;
  /** Światło zaznaczonych urządzeń (u413) — wszystkim naraz; `null` — bez urządzeń w zaznaczeniu. */
  lightFields: ReactNode;
  /** Kłódka (u461): ile zaznaczonych jest zablokowanych; blokada / odblokowanie wszystkich (`null` — bez prawa edycji). */
  locked: number; onLock: ((locked: boolean) => void) | null;
  /** Wspólny obraz na zaznaczone ekrany (u461); `null` — mniej niż dwa ekrany. */
  screens: SpanScreens | null;
  title: string; count: number; units: number; hasGroup: boolean; canEdit: boolean;
  onGroup: () => void; onUngroup: () => void; onAlign: (mode: AlignMode) => void; onDistribute: (across: boolean) => void;
  onCenter: () => void; onMirror: () => void; onRepeat: () => void; onDuplicate: () => void; onRemove: () => void;
  /** „Zapisz w bibliotece…” (`null` — bez biblioteki albo bez uprawnień). */
  onSaveBlock: (() => void) | null;
}) {
  const small = 'rounded-md border border-[#d3bb73]/20 px-2 py-1 text-xs text-[#d3bb73] hover:bg-[#d3bb73]/10 disabled:opacity-40';
  return (
    <div className={`${cardClass} space-y-3 p-4`}>
      <div className="flex items-center gap-2">
        <Layers className="h-4 w-4 text-[#d3bb73]" />
        <h3 className="min-w-0 flex-1 truncate font-atom text-sm uppercase text-[#d3bb73]">{title}</h3>
        {onLock ? (
          <button type="button" className={`rounded-md p-1 hover:bg-[#d3bb73]/10 ${locked === count ? 'text-[#d3bb73]' : 'text-[#e5e4e2]/50'}`}
            title={locked === count ? 'Zablokowane — kliknij, aby odblokować wszystkie' : 'Zablokuj wszystkie (bez przesuwania, obracania i usuwania)'}
            aria-label={locked === count ? 'Odblokuj wszystkie' : 'Zablokuj wszystkie'} aria-pressed={locked === count}
            onClick={() => onLock(locked !== count)}>
            {locked === count ? <Lock className="h-4 w-4" /> : <Unlock className="h-4 w-4" />}
          </button>
        ) : locked > 0 && <Lock className="h-4 w-4 text-[#d3bb73]" aria-label="Zablokowane" />}
      </div>
      <p className="text-xs text-[#e5e4e2]/60">
        {elementsLabel(count)}{units > 1 ? ` · ${units} części (grupy przesuwają się w całości)` : ''}{locked > 0 && locked < count ? ` · zablokowane: ${locked}` : ''}.
        {' '}Cmd/Ctrl/Shift + klik — dodaj albo odejmij, dwuklik — element w grupie, prawy przycisk — menu.
      </p>
      {canEdit && (
        <>
          <div className="flex flex-wrap gap-1">
            <button type="button" className={secondaryButton} disabled={units < 2} onClick={onGroup} title="Cmd/Ctrl+G"><Group className="h-4 w-4" />Grupuj</button>
            <button type="button" className={secondaryButton} disabled={!hasGroup} onClick={onUngroup} title="Cmd/Ctrl+Shift+G"><Ungroup className="h-4 w-4" />Rozgrupuj</button>
          </div>
          <div className="space-y-1">
            <p className={label}>Wyrównaj (patrząc ze sceny)</p>
            <div className="grid grid-cols-3 gap-1">
              {ALIGN_MODES.map((m) => (
                <button key={m.mode} type="button" className={small} disabled={units < 2} onClick={() => onAlign(m.mode)}>{m.label}</button>
              ))}
            </div>
          </div>
          <div className="space-y-1">
            <p className={label}>Rozmieść w równych odstępach (co najmniej 3 części)</p>
            <div className="flex gap-1">
              <button type="button" className={small} disabled={units < 3} onClick={() => onDistribute(true)}>W poprzek</button>
              <button type="button" className={small} disabled={units < 3} onClick={() => onDistribute(false)}>W głąb (od sceny)</button>
            </div>
          </div>
          {moveTools}
          <div className="flex flex-wrap gap-1">
            <button type="button" className={secondaryButton} onClick={onCenter}><Crosshair className="h-4 w-4" />Wyśrodkuj na osi</button>
            <button type="button" className={secondaryButton} onClick={onMirror}><FlipHorizontal2 className="h-4 w-4" />Powiel symetrycznie</button>
            <button type="button" className={secondaryButton} onClick={onRepeat}><Repeat className="h-4 w-4" />Powiel…</button>
            <button type="button" className={secondaryButton} onClick={onDuplicate} title="Cmd/Ctrl+D"><Copy className="h-4 w-4" />Powiel obok</button>
            {onSaveBlock && <button type="button" className={secondaryButton} onClick={onSaveBlock}><BookmarkPlus className="h-4 w-4" />Zapisz w bibliotece…</button>}
            <button type="button" className={dangerButton} onClick={onRemove}><Trash2 className="h-4 w-4" />Usuń</button>
          </div>
        </>
      )}
      {screens && (
        <div className="space-y-2 rounded-lg bg-[#0f1119]/50 p-2">
          <p className={label}>Jeden obraz na {screens.count} {screensWord(screens.count)}</p>
          {screens.canvas && screens.url && (
            <Image src={screens.url} alt={screens.playing ? 'Klatka wspólnego wideo' : 'Wspólny obraz ekranów'} width={320} height={120} unoptimized
              className="h-auto max-h-28 w-full rounded bg-black object-contain" />
          )}
          {screens.canvas && (
            <p className="text-[11px] text-[#e5e4e2]/60">
              Cały obraz {screens.canvas[0].toLocaleString('pl-PL', { maximumFractionDigits: 2 })} × {screens.canvas[1].toLocaleString('pl-PL', { maximumFractionDigits: 2 })} m
              {' '}— na każdym ekranie jego część, od lewej do prawej patrząc na ekrany.
            </p>
          )}
          {canEdit && (
            <div className="flex flex-wrap gap-1">
              <button type="button" className={secondaryButton} onClick={screens.onImage}><ImagePlus className="h-4 w-4" />Grafika…</button>
              {screens.video && <button type="button" className={secondaryButton} onClick={screens.onVideo}><Film className="h-4 w-4" />Wideo…</button>}
              {screens.has && <button type="button" className={secondaryButton} onClick={screens.onRemove}><ImageMinus className="h-4 w-4" />Usuń</button>}
            </div>
          )}
        </div>
      )}
      {lightFields}
    </div>
  );
}

/**
 * Elementy zaznaczonej grupy jeden pod drugim (u461): nagłówek (rozwiń / zwiń), pod nim panel elementu — ustawienia bez
 * rozgrupowania (np. subwoofer, sztyca i LINA na uchwycie). Do czterech elementów — rozwinięte, większe grupy — zwinięte.
 */
function GroupItemPanels({ items, render }: { items: SceneItem[]; render: (item: SceneItem) => ReactNode }) {
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const auto = items.length <= 4;
  return (
    <div className="space-y-2">
      {items.map((item) => {
        const info = sceneKindInfo(item.kind);
        const shown = open[item.id] ?? auto;
        return (
          <div key={item.id} className="space-y-2">
            <button type="button" className={`${cardClass} flex w-full items-center gap-2 px-3 py-2 text-left`} aria-expanded={shown}
              onClick={() => setOpen((current) => ({ ...current, [item.id]: !shown }))}>
              <span className="h-3 w-3 shrink-0 rounded-sm" style={{ background: info.color }} />
              <span className="min-w-0 flex-1 truncate text-sm text-[#e5e4e2]">{item.name}</span>
              <span className="shrink-0 text-[11px] text-[#e5e4e2]/50">{info.label}</span>
              {item.locked && <Lock className="h-3.5 w-3.5 shrink-0 text-[#d3bb73]" aria-label="Zablokowany" />}
              {shown ? <ChevronUp className="h-4 w-4 shrink-0 text-[#d3bb73]" /> : <ChevronDown className="h-4 w-4 shrink-0 text-[#d3bb73]" />}
            </button>
            {shown && render(item)}
          </div>
        );
      })}
    </div>
  );
}

/** Nazwa grupy: wpisywanie bez przeskakiwania, zapis po wyjściu z pola albo Enter. */
function GroupName({ value, disabled, onCommit }: { value: string; disabled: boolean; onCommit: (name: string) => void }) {
  const [draft, setDraft] = useState(value);
  useEffect(() => { setDraft(value); }, [value]);
  return (
    <input className="min-w-0 flex-1 rounded border border-transparent bg-transparent px-1 py-0.5 text-sm text-[#e5e4e2] hover:border-[#d3bb73]/20 focus:border-[#d3bb73]/40 focus:outline-none"
      value={draft} disabled={disabled} maxLength={80} aria-label="Nazwa grupy"
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => { if (draft.trim() !== value) onCommit(draft); else setDraft(value); }}
      onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} />
  );
}

/** Sekcja „Grupy”: drzewo grup sceny (grupy w grupach z wcięciem), nazwa, zaznaczenie, powielanie, rozgrupowanie. */
/** Opisy przycisków w wierszu grupy (dymek „co to”; te same teksty na Macu). */
const GROUP_HINTS = {
  select: 'Zaznacza wszystkie elementy tej grupy na widoku — potem przesuniesz, wyrównasz albo obrócisz je razem.',
  repeat: 'Kilka kopii grupy obok siebie (np. kolejne stoły bufetowe) — liczba, kierunek patrząc ze sceny i odstęp.',
  library: 'Zapisuje grupę w bazie — w innych wizualizacjach wstawisz ją z palety („Zapisane grupy”).',
  dissolve: 'Usuwa grupę, elementy zostają na miejscu (grupy w niej idą piętro wyżej).',
};

/** Ikony wyrównania obszaru do sali (jak na widoku „Z góry”). */
const ALIGN_ICONS: Record<RoomShapeAlign, typeof Square> = {
  left: AlignHorizontalJustifyStart, centerX: AlignHorizontalJustifyCenter, right: AlignHorizontalJustifyEnd,
  top: AlignVerticalJustifyStart, centerY: AlignVerticalJustifyCenter, bottom: AlignVerticalJustifyEnd,
};

/** Rysowanie obszarów sali (tryb „Sala”): działanie (Dodaj / Odejmij / Część wspólna) i rodzaj; przeciąganie po podłodze rysuje. */
function RoomDrawTools({ canEdit, kind, op, onKind, onOp }: {
  canEdit: boolean; kind: RoomShapeKind | null; op: RoomShapeOp;
  onKind: (kind: RoomShapeKind | null) => void; onOp: (op: RoomShapeOp) => void;
}) {
  return (
    <div className="space-y-2 border-b border-[#d3bb73]/10 pb-3">
      <h3 className="font-atom text-sm uppercase text-[#d3bb73]">Rysuj obszar</h3>
      <div className="grid grid-cols-4 overflow-hidden rounded-md border border-[#d3bb73]/20 text-[11px]">
        {ROOM_SHAPE_OPS.map((o) => (
          <VisualizationHint key={o.op} className="w-full" title={o.label} text={o.hint}>
            <button type="button" disabled={!canEdit} onClick={() => onOp(o.op)}
              className={`w-full px-1 py-1 leading-tight ${op === o.op ? 'bg-[#d3bb73]/25 text-[#e5e4e2]' : 'text-[#d3bb73] hover:bg-[#d3bb73]/10'}`}>
              {o.label}
            </button>
          </VisualizationHint>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-1">
        {(['rect', 'ellipse'] as const).map((k) => (
          <VisualizationHint key={k} className="w-full" title={k === 'rect' ? 'Prostokąt' : 'Owal'}
            text="Przeciągnij po podłodze. Shift — kwadrat / koło, Alt — od środka i bez przyciągania. Esc albo ponowne kliknięcie — koniec rysowania.">
            <button type="button" disabled={!canEdit} onClick={() => onKind(kind === k ? null : k)}
              className={`flex w-full items-center justify-center gap-1 rounded-md border px-2 py-1.5 text-xs ${kind === k
                ? 'border-[#d3bb73] bg-[#d3bb73] text-[#1c1f33]' : 'border-[#d3bb73]/20 text-[#d3bb73] hover:bg-[#d3bb73]/10'}`}>
              {k === 'rect' ? <Square className="h-3.5 w-3.5" /> : <Circle className="h-3.5 w-3.5" />}{k === 'rect' ? 'Prostokąt' : 'Owal'}
            </button>
          </VisualizationHint>
        ))}
      </div>
      <p className="text-[11px] text-[#e5e4e2]/50">
        {kind
          ? `Przeciągnij po podłodze — ${ROOM_SHAPE_OPS.find((o) => o.op === op)?.label.toLowerCase()} ${ROOM_SHAPE_LABELS[kind]}.`
          : 'Wybierz prostokąt albo owal i przeciągnij po podłodze. Bez narzędzia przeciąganie obraca widok.'}
      </p>
    </div>
  );
}

/**
 * Obszary sali (tryb „Sala”): lista z działaniem (Dodaj / Odejmij / Część wspólna / Podłoga), rodzajem, wymiarami, obrotem,
 * położeniem, wyrównaniem do sali i usunięciem; przyciski dodają obszar bez rysowania. Strefa podłogi (u411) — z nawierzchnią.
 */
function RoomShapesCard({ shapes, canEdit, onAdd, onChange, onRemove, onAlign, onMove, onPlan, surface }: {
  shapes: SceneRoomShape[]; canEdit: boolean;
  /** Nawierzchnia stref podłogi: adres próbki ze zdjęcia i zapis nowej próbki w magazynie wizualizacji. */
  surface: { url: (path: string) => string | null; upload: (blob: Blob) => Promise<string | null> };
  onAdd: (op: RoomShapeOp, kind: RoomShapeKind) => void;
  onChange: (id: string, patch: Partial<SceneRoomShape>) => void;
  onRemove: (id: string) => void;
  onAlign: (id: string, how: RoomShapeAlign) => void;
  /** Kolejność: −1 — wcześniej, +1 — później. */
  onMove: (id: string, delta: number) => void;
  /** Obszary na rzucie obiektu (ściany z rzutu zostają). */
  onPlan: boolean;
}) {
  const fields: { key: 'length' | 'width' | 'rotation' | 'x' | 'y'; text: string; min: number; max: number; unit?: string }[] = [
    { key: 'length', text: 'Długość', min: ROOM_SHAPE_LIMITS.min, max: ROOM_SHAPE_LIMITS.max },
    { key: 'width', text: 'Szerokość', min: ROOM_SHAPE_LIMITS.min, max: ROOM_SHAPE_LIMITS.max },
    { key: 'rotation', text: 'Obrót', min: -180, max: 180, unit: '°' },
    { key: 'x', text: 'X', min: -1000, max: 1000 },
    { key: 'y', text: 'Y', min: -1000, max: 1000 },
  ];
  const opLabel = (op: RoomShapeOp) => (op === 'add' ? 'Dodany' : op === 'cut' ? 'Odjęty' : op === 'floor' ? 'Podłoga:' : 'Część wspólna:');
  return (
    <div className="space-y-2 rounded-lg bg-[#0f1119]/50 p-2">
      <p className="text-xs font-medium text-[#e5e4e2]/80">Obszary sali ({shapes.length})</p>
      <p className="text-[11px] text-[#e5e4e2]/50">
        Obszary działają po kolei, jak warstwy: sala{onPlan ? ' z rzutu' : ''}, potem 1., 2., … — dodany dochodzi, odjęty wycina, część wspólna
        przycina wszystko przed nią (owal dodany po części wspólnej wychodzi poza nią, ze ścianami po łuku). Strzałki zmieniają kolejność.
        Podłoga — strefa z własną nawierzchnią (np. dywan w części sali, parkiet przy scenie); sala i ściany bez zmian.
        Na widoku: środek obszaru — przesuń (Alt + klik — usuń), biały narożnik — rozmiar (Shift — kwadrat albo koło). Złote narożniki sali:
        ściany przyciągają się do kątów co 15° (0°, 30°, 45°, 90°…), Shift — tylko co 45°, Alt — bez przyciągania.
        {onPlan ? ' Na rzucie obiektu ściany z rzutu zostają, dochodzą ściany z krawędzi obszarów.' : ''}
      </p>
      {canEdit && (
        <div className="grid grid-cols-4 gap-1">
          {ROOM_SHAPE_OPS.map((o) => (['rect', 'ellipse'] as const).map((kind) => (
            <VisualizationHint key={`${o.op}-${kind}`} className="w-full" title={`${o.label}: ${ROOM_SHAPE_LABELS[kind]}`} text={`${o.hint} Bez rysowania — obszar od razu na widoku.`}>
              <button type="button" onClick={() => onAdd(o.op, kind)}
                className="flex w-full items-center gap-1 rounded-md border border-[#d3bb73]/20 px-1.5 py-1 text-[11px] text-[#d3bb73] hover:bg-[#d3bb73]/10">
                {o.op === 'add' ? <Plus className="h-3 w-3 shrink-0" /> : o.op === 'cut' ? <Minus className="h-3 w-3 shrink-0" />
                  : o.op === 'floor' ? <Layers className="h-3 w-3 shrink-0" /> : <CircleDashed className="h-3 w-3 shrink-0" />}
                <span className="truncate">{kind === 'rect' ? 'Prostokąt' : 'Owal'}</span>
              </button>
            </VisualizationHint>
          )))}
        </div>
      )}
      {shapes.map((shape, index) => (
        <div key={shape.id} className="space-y-1 rounded-md border border-[#d3bb73]/10 p-2">
          <div className="flex items-center gap-2">
            <span className="text-xs font-medium" style={{ color: ROOM_SHAPE_COLORS[shape.op] }}>
              {index + 1}. {opLabel(shape.op)} {ROOM_SHAPE_LABELS[shape.kind]}
            </span>
            {canEdit && shapes.length > 1 && (
              <span className="ml-auto flex items-center">
                <VisualizationHint title="Wcześniej" text="Obszar działa wcześniej (kolejne obszary działają na jego wynik).">
                  <button type="button" aria-label="Wcześniej" className="p-1 text-[#d3bb73] hover:text-[#e5e4e2] disabled:opacity-30" disabled={index === 0} onClick={() => onMove(shape.id, -1)}>
                    <ChevronUp className="h-3.5 w-3.5" />
                  </button>
                </VisualizationHint>
                <VisualizationHint title="Później" text="Obszar działa później (na salę z wcześniejszych obszarów).">
                  <button type="button" aria-label="Później" className="p-1 text-[#d3bb73] hover:text-[#e5e4e2] disabled:opacity-30" disabled={index === shapes.length - 1} onClick={() => onMove(shape.id, 1)}>
                    <ChevronDown className="h-3.5 w-3.5" />
                  </button>
                </VisualizationHint>
              </span>
            )}
            {canEdit && (
              <VisualizationHint title="Usuń obszar" text="Sala bez tego obszaru (Cmd/Ctrl+Z cofa).">
                <button type="button" aria-label="Usuń obszar" className="ml-auto p-1 text-[#ff8787] hover:text-[#e5e4e2]" onClick={() => onRemove(shape.id)}>
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </VisualizationHint>
            )}
          </div>
          {canEdit && (
            <div className="flex flex-wrap items-center gap-1">
              <div className="flex overflow-hidden rounded-md border border-[#d3bb73]/20 text-[11px]">
                {ROOM_SHAPE_OPS.map((o) => (
                  <button key={o.op} type="button" onClick={() => onChange(shape.id, o.op === 'floor' && !shape.floor ? { op: o.op, floor: { ...FLOOR_ZONE_DEFAULT } } : { op: o.op })}
                    className={`px-1.5 py-0.5 ${shape.op === o.op ? 'bg-[#d3bb73]/20 text-[#e5e4e2]' : 'text-[#d3bb73] hover:bg-[#d3bb73]/10'}`}>
                    {o.label}
                  </button>
                ))}
              </div>
              <div className="flex overflow-hidden rounded-md border border-[#d3bb73]/20 text-[11px]">
                {(['rect', 'ellipse'] as const).map((kind) => (
                  <button key={kind} type="button" onClick={() => onChange(shape.id, { kind })}
                    className={`px-1.5 py-0.5 ${shape.kind === kind ? 'bg-[#d3bb73]/20 text-[#e5e4e2]' : 'text-[#d3bb73] hover:bg-[#d3bb73]/10'}`}>
                    {ROOM_SHAPE_LABELS[kind]}
                  </button>
                ))}
              </div>
              <div className="flex items-center">
                {ROOM_SHAPE_ALIGNS.map((a) => {
                  const Icon = ALIGN_ICONS[a.mode];
                  return (
                    <VisualizationHint key={a.mode} title={a.label} text="Krawędź albo środek obszaru do krawędzi albo środka sali (jak na widoku „Z góry”).">
                      <button type="button" aria-label={a.label} className="p-1 text-[#d3bb73] hover:text-[#e5e4e2]" onClick={() => onAlign(shape.id, a.mode)}>
                        <Icon className="h-3.5 w-3.5" />
                      </button>
                    </VisualizationHint>
                  );
                })}
              </div>
            </div>
          )}
          <div className="grid grid-cols-5 gap-1">
            {fields.map((field) => (
              <RoomDimension key={field.key} text={field.text} unit={field.unit} value={shape[field.key]} min={field.min} max={field.max}
                disabled={!canEdit} onCommit={(v) => onChange(shape.id, { [field.key]: v })} />
            ))}
          </div>
          {shape.op === 'floor' && (() => {
            const zone = shape.floor ?? FLOOR_ZONE_DEFAULT;
            return (
              <FloorSurfaceEditor title="Nawierzchnia strefy" none="Wykładzina / dywan (domyślnie)" value={shape.floor ?? null} canEdit={canEdit}
                onChange={(next) => onChange(shape.id, { floor: next ?? { ...FLOOR_ZONE_DEFAULT } })} upload={surface.upload}
                sampleUrl={zone.image ? surface.url(zone.image) : null}
                hint="Nawierzchnia strefy w widoku, w linku i w plikach: wzór albo próbka ze zdjęcia, w kierunku osi rzutu jak podłoga sali." />
            );
          })()}
        </div>
      ))}
    </div>
  );
}

function GroupsCard({ rows, canEdit, active, onSelect, onRename, onDissolve, onRepeat, onSaveBlock }: {
  rows: SceneGroupRow[]; canEdit: boolean; active: string | null;
  onSelect: (id: string) => void; onRename: (id: string, name: string) => void; onDissolve: (id: string) => void; onRepeat: (id: string) => void;
  /** „Zapisz w bibliotece…” (`null` — bez biblioteki albo bez uprawnień). */
  onSaveBlock: ((id: string) => void) | null;
}) {
  return (
    <div className={`${cardClass} space-y-2 p-4`}>
      <div className="flex items-center gap-2">
        <Group className="h-4 w-4 text-[#d3bb73]" />
        <h3 className="font-atom text-sm uppercase text-[#d3bb73]">Grupy</h3>
      </div>
      {!rows.length && (
        <p className="text-xs text-[#e5e4e2]/60">
          Zaznacz kilka elementów (Cmd/Ctrl/Shift + klik) i Cmd/Ctrl+G — np. stół bufetowy z dekoracjami. Grupa przesuwa się, wyrównuje
          i powiela w całości; grupy można łączyć w większe grupy.
        </p>
      )}
      {rows.map((row) => (
        <div key={row.id} className={`flex items-center gap-1 rounded-md py-0.5 pr-1 ${row.id === active ? 'bg-[#d3bb73]/10' : ''}`}
          style={{ paddingLeft: 4 + row.depth * 14 }}>
          <GroupName value={row.name} disabled={!canEdit} onCommit={(name) => onRename(row.id, name)} />
          <span className="shrink-0 text-xs text-[#e5e4e2]/50">{row.count} el.</span>
          <VisualizationHint title="Zaznacz grupę" text={GROUP_HINTS.select}>
            <button type="button" aria-label="Zaznacz grupę" className="shrink-0 p-1 text-[#d3bb73] hover:text-[#e5e4e2]" onClick={() => onSelect(row.id)}>
              <MousePointerClick className="h-4 w-4" />
            </button>
          </VisualizationHint>
          {canEdit && (
            <>
              <VisualizationHint title="Powiel…" text={GROUP_HINTS.repeat}>
                <button type="button" aria-label="Powiel grupę" className="shrink-0 p-1 text-[#d3bb73] hover:text-[#e5e4e2]" onClick={() => onRepeat(row.id)}>
                  <Repeat className="h-4 w-4" />
                </button>
              </VisualizationHint>
              {onSaveBlock && (
                <VisualizationHint title="Zapisz w bibliotece…" text={GROUP_HINTS.library}>
                  <button type="button" aria-label="Zapisz grupę w bibliotece" className="shrink-0 p-1 text-[#d3bb73] hover:text-[#e5e4e2]" onClick={() => onSaveBlock(row.id)}>
                    <BookmarkPlus className="h-4 w-4" />
                  </button>
                </VisualizationHint>
              )}
              <VisualizationHint title="Rozgrupuj" text={GROUP_HINTS.dissolve}>
                <button type="button" aria-label="Rozgrupuj" className="shrink-0 p-1 text-[#d3bb73] hover:text-[#e5e4e2]" onClick={() => onDissolve(row.id)}>
                  <Ungroup className="h-4 w-4" />
                </button>
              </VisualizationHint>
            </>
          )}
        </div>
      ))}
    </div>
  );
}

/** Nazwa grupy w bibliotece (zapis zaznaczenia albo zmiana nazwy). */
function BlockNameDialog({ title, initial, note, confirm, onClose, onConfirm }: {
  title: string; initial: string; note: string; confirm: string; onClose: () => void; onConfirm: (name: string) => void;
}) {
  const [name, setName] = useState(initial);
  const clean = name.trim().slice(0, BLOCK_NAME_MAX);
  return (
    <Modal open onClose={onClose} title={title}>
      <div className="space-y-3">
        <label className="block">
          <span className={label}>Nazwa</span>
          <input autoFocus className={inputClass} value={name} maxLength={BLOCK_NAME_MAX} onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && clean) onConfirm(clean); }} />
        </label>
        <p className="text-xs text-[#e5e4e2]/60">{note}</p>
        <div className="flex justify-end gap-2">
          <button type="button" className={secondaryButton} onClick={onClose}>Anuluj</button>
          <button type="button" className={primaryButton} disabled={!clean} onClick={() => onConfirm(clean)}><BookmarkPlus className="h-4 w-4" />{confirm}</button>
        </div>
      </div>
    </Modal>
  );
}

/** „Powiel…”: kilka kopii zaznaczenia obok siebie — kierunek względem sceny i odstęp między obrysami (z krzesłami). */
function RepeatDialog({ passage, label: what, onClose, onRepeat }: {
  passage: number; label: string; onClose: () => void; onRepeat: (copies: number, direction: SceneDirection, gap: number) => void;
}) {
  const [copies, setCopies] = useState(1);
  const [direction, setDirection] = useState<SceneDirection>('right');
  const [gap, setGap] = useState(passage);
  return (
    <Modal open onClose={onClose} title="Powiel">
      <div className="space-y-3">
        <p className="text-sm text-[#e5e4e2]">{what}</p>
        <div className="grid grid-cols-2 gap-3">
          <label className="block">
            <span className={label}>Liczba kopii</span>
            <input type="number" className={inputClass} min={1} max={50} step={1} value={copies}
              onChange={(e) => { const v = Math.round(Number(e.target.value)); setCopies(Math.min(50, Math.max(1, Number.isFinite(v) ? v : 1))); }} />
          </label>
          <label className="block">
            <span className={label}>Odstęp między obrysami [m]</span>
            <input type="number" className={inputClass} min={0} max={20} step={0.05} value={gap}
              onChange={(e) => { const v = Number(e.target.value); setGap(Math.min(20, Math.max(0, Number.isFinite(v) ? v : 0))); }} />
          </label>
          <label className="col-span-2 block">
            <span className={label}>Kierunek</span>
            <select className={inputClass} value={direction} onChange={(e) => setDirection(e.target.value as SceneDirection)}>
              {SCENE_DIRECTIONS.map((d) => <option key={d.value} value={d.value}>{d.label}</option>)}
            </select>
          </label>
        </div>
        <p className="text-xs text-[#e5e4e2]/60">
          Kopie stają jedna za drugą: obrys zaznaczenia (z krzesłami) i odstęp — np. przejście {metres(passage)}. Grupa kopiuje się jako nowa
          grupa („Bufet 2”, „Bufet 3”…), element z grupy zostaje w tej samej grupie.
        </p>
        <div className="flex justify-end gap-2">
          <button type="button" className={secondaryButton} onClick={onClose}>Anuluj</button>
          <button type="button" className={primaryButton} onClick={() => onRepeat(copies, direction, Math.round(gap * 100) / 100)}><Repeat className="h-4 w-4" />Powiel</button>
        </div>
      </div>
    </Modal>
  );
}

// MARK: Nakrycie stołu (u402)

/** Sprzęt z magazynu do nakrycia: podkładki pod talerz i kieliszki do szampana. */
interface TableWare { chargers: SceneCatalogItem[]; flutes: SceneCatalogItem[] }

/**
 * Nakrycie stołu: obrus (rodzaj, kolor), krzesła (rodzaj, kolor, szarfa na pokrowcu), talerze, podkładka pod talerz (z magazynu
 * albo tylko w widoku), serwetki, sztućce i kieliszki; rzędy krzeseł — tylko krzesła. Podkładki i kieliszki do szampana
 * z magazynu idą do zapotrzebowania (sztuka na miejsce).
 */
/**
 * Kratownica (u430): pozioma (odcinki z karty w jednej linii) albo wieża — odcinki z magazynu od dołu, podstawa przy podłodze,
 * płyta 31 × 31 cm na górze pod lampę.
 */
/** Gęstość fałd horyzontu (u468): suwak co 0,5 fałdy na metr (0 — gładki); zmiana na żywo, krok cofania po puszczeniu (jak jasność ekranu). */
function HorizonFoldsSlider({ value, disabled, onFolds }: { value: number; disabled: boolean; onFolds: (folds: number, commit: boolean) => void }) {
  const F = TRUSS_HORIZON.folds;
  const pending = useRef<number | null>(null);
  const commit = () => {
    const folds = pending.current;
    pending.current = null;
    if (folds !== null) onFolds(folds, true);
  };
  return (
    <label className="block">
      <span className={label}>Gęstość fałd · {value ? `${plNumber(value)} na metr` : 'bez fałd'}</span>
      <input type="range" min={F.min} max={F.max} step={F.step} value={value} disabled={disabled} aria-label="Gęstość fałd horyzontu"
        className="h-9 w-full accent-[#d3bb73] disabled:opacity-40"
        onChange={(e) => { pending.current = Number(e.target.value); onFolds(pending.current, false); }}
        onPointerUp={commit} onKeyUp={commit} onBlur={commit} />
    </label>
  );
}

function TrussPanel({ item, entry, canEdit, onChange, onLive, parts }: {
  item: SceneItem; entry: SceneCatalogItem | null; canEdit: boolean; onChange: (patch: Partial<SceneItem>) => void;
  onLive: (params: Record<string, SceneParamValue>, commit: boolean) => void;
  /** Karty odcinków i podstaw z magazynu; `null` — jeszcze się wczytują. */
  parts: TrussTowerParts | null;
}) {
  const corner = trussCornerOf(item);
  if (corner) return <TrussCornerPanel item={item} entry={entry} canEdit={canEdit} onChange={onChange} parts={parts} />;
  const upright = isTrussTower(item);
  const size = entry?.catalog.size_m ?? null;
  const cardLength = size?.d ?? 2;
  const set = (patch: Record<string, SceneParamValue | null>, extra: Partial<SceneItem> = {}) => {
    const params: Record<string, SceneParamValue> = { ...item.params };
    for (const [key, value] of Object.entries(patch)) {
      if (value === null) delete params[key];
      else params[key] = value;
    }
    onChange({ ...extra, params });
  };
  const setUpright = (on: boolean) => {
    if (on === upright) return;
    if (on) {
      const segment = entry ? trussSegmentFromCard(entry.catalog) : null;
      // Odcinki kratownicy poziomej (u535) nie przechodzą do wieży — wieża zaczyna od jednego odcinka z karty.
      const clearedLine: Record<string, SceneParamValue | null> = {};
      for (const length of TRUSS_SEGMENTS) {
        clearedLine[towerSegmentKey(length)] = null;
        clearedLine[`${towerSegmentKey(length)}_id`] = null;
      }
      set({
        ...clearedLine, upright: true, count: null, ...(segment ? { [towerSegmentKey(segment)]: 1 } : {}), base: 'alu60',
        base_id: parts?.bases.alu60?.equipmentId ?? null,
      }, { z: 0, ...(item.name === 'Kratownica' ? { name: 'Wieża z kratownicy' } : {}) });
      return;
    }
    const cleared: Record<string, SceneParamValue | null> = {
      upright: null, base: null, base_id: null, top_plate: null, foot_length: null, foot_id: null, count: 4,
    };
    for (const length of TRUSS_SEGMENTS) {
      cleared[towerSegmentKey(length)] = null;
      cleared[`${towerSegmentKey(length)}_id`] = null;
    }
    set(cleared, { z: 3.5, ...(item.name === 'Wieża z kratownicy' ? { name: 'Kratownica' } : {}) });
  };
  const orientation = (
    <label className="block">
      <span className={label}>Ustawienie</span>
      <select className={inputClass} disabled={!canEdit} value={upright ? 'tower' : 'flat'} onChange={(e) => setUpright(e.target.value === 'tower')}>
        <option value="flat">Pozioma — odcinki w linii (rampa)</option>
        <option value="tower">Stojąca — wieża na podstawie</option>
      </select>
    </label>
  );
  if (!upright) {
    // Odcinki różnej długości (u535): bez nich — `count` odcinków z karty; pierwsza zmiana zapisuje wszystkie długości.
    const line = trussLine(item.params, cardLength);
    const lineCount = (length: number) => line.filter((l) => Math.abs(l - length) < 0.005).length;
    const setLineCount = (length: number, value: number) => {
      if (!Number.isFinite(value)) return;
      const n = Math.max(0, Math.min(TRUSS_LINE_LIMITS.each, Math.round(value)));
      const patch: Record<string, SceneParamValue | null> = { count: null };
      let total = 0;
      for (const l of TRUSS_SEGMENTS) {
        const count = l === length ? n : lineCount(l);
        const key = towerSegmentKey(l);
        const own = item.params[`${key}_id`];
        patch[key] = count > 0 ? count : null;
        patch[`${key}_id`] = count > 0 ? parts?.segments[key]?.equipmentId ?? (typeof own === 'string' ? own : null) : null;
        total += count * l;
      }
      if (total <= 0 || total > TRUSS_LINE_LIMITS.length + 1e-9) return;
      set(patch);
    };
    return (
      <div className="space-y-2 rounded-lg bg-[#0f1119]/50 p-2">
        {orientation}
        <p className={label}>Odcinki Quadro 290 (dłuższe od jednego końca) · {metres(line.reduce((a, b) => a + b, 0))}</p>
        {TRUSS_SEGMENTS.map((length) => {
          const card = parts?.segments[towerSegmentKey(length)] ?? null;
          const owned = card?.catalog.quantity_owned ?? null;
          const n = lineCount(length);
          return (
            <label key={length} className="flex items-center gap-2 text-xs">
              <span className="w-12 text-[#e5e4e2]/80">{metresShort(length)} m</span>
              <input type="number" min={0} max={TRUSS_LINE_LIMITS.each} step={1} disabled={!canEdit} className={`${inputClass} w-16`} value={n}
                onChange={(e) => setLineCount(length, Number(e.target.value))} />
              <span className={owned !== null && n > owned ? 'text-amber-300' : 'text-[#e5e4e2]/50'}>
                {card ? `w magazynie ${owned ?? '?'} szt.` : parts ? 'brak karty w magazynie' : ''}
              </span>
            </label>
          );
        })}
        {/* Horyzont (u448): tkanina od wierzchu kratownicy do podłogi — za kratownicą (od przodu elementu) albo przed nią. */}
        <label className="block" title="Tkanina od wierzchu kratownicy do podłogi, na całej długości">
          <span className={label}>Horyzont</span>
          <select className={inputClass} disabled={!canEdit} value={String(item.params.horizon ?? '')}
            onChange={(e) => set({ horizon: e.target.value || null })}>
            {TRUSS_HORIZON_SIDES.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </label>
        {/* Kolor i fałdy horyzontu (u468). */}
        {(item.params.horizon === 'back' || item.params.horizon === 'front') && (
          <div className="grid grid-cols-2 gap-2">
            <label className="block">
              <span className={label}>Kolor horyzontu</span>
              <input type="color" disabled={!canEdit} className="h-9 w-full cursor-pointer rounded border border-[#d3bb73]/20 bg-transparent"
                value={horizonColor(item.params)} onChange={(e) => set({ horizon_color: e.target.value.toLowerCase() })} />
            </label>
            <HorizonFoldsSlider value={horizonFolds(item.params)} disabled={!canEdit}
              onFolds={(folds, commit) => onLive({ ...item.params, horizon_folds: folds }, commit)} />
          </div>
        )}
      </div>
    );
  }
  const tower = trussTower(item.params, cardLength);
  const height = trussTowerHeight(tower);
  const side = trussTowerSide(tower, size?.w ?? 0.29);
  const countOf = (length: number) => tower.segments.filter((l) => l === length).length;
  const setCount = (length: number, value: number) => {
    if (!Number.isFinite(value)) return;
    const n = Math.max(0, Math.min(TOWER_LIMITS.each, Math.round(value)));
    const patch: Record<string, SceneParamValue | null> = {};
    let total = 0;
    for (const l of TRUSS_SEGMENTS) {
      const count = l === length ? n : countOf(l);
      patch[towerSegmentKey(l)] = count;
      total += count * l;
    }
    if (total <= 0 || total > TOWER_LIMITS.height + 1e-9) return;
    const key = towerSegmentKey(length);
    const own = item.params[`${key}_id`];
    patch[`${key}_id`] = n > 0 ? parts?.segments[key]?.equipmentId ?? (typeof own === 'string' ? own : null) : null;
    set(patch);
  };
  const footCard = (length: number) => parts?.segments[towerSegmentKey(length)] ?? null;
  const setBase = (value: string) => {
    if (value === 'none') { set({ base: 'none', base_id: null, foot_length: null, foot_id: null }); return; }
    // Corner Box na podłodze i trawersy w przód i w tył (u528) — karty z magazynu.
    if (value === 'corner') {
      set({ base: 'corner', base_id: parts?.corners.box?.equipmentId ?? null, foot_id: footCard(tower.foot)?.equipmentId ?? null });
      return;
    }
    const base = value as TrussBase;
    set({ base, base_id: parts?.bases[base]?.equipmentId ?? null, foot_length: null, foot_id: null });
  };
  const setFoot = (length: number) => set({ foot_length: length === TOWER_CORNER_BASE.foot ? null : length, foot_id: footCard(length)?.equipmentId ?? null });
  const cornerBase = tower.base === 'corner';
  const baseCard = tower.base === 'corner' ? parts?.corners.box ?? null : tower.base ? parts?.bases[tower.base] ?? null : null;
  const baseCounted = typeof item.params.base_id === 'string';
  const feetCard = cornerBase ? footCard(tower.foot) : null;
  const feetCounted = typeof item.params.foot_id === 'string' || (cornerBase && typeof item.params[`${towerSegmentKey(tower.foot)}_id`] === 'string');
  const bounds = trussTowerBounds(tower, size?.w ?? 0.29);
  return (
    <div className="space-y-2 rounded-lg bg-[#0f1119]/50 p-2">
      {orientation}
      <p className={label}>Odcinki Quadro 290 od dołu (dłuższe niżej)</p>
      {TRUSS_SEGMENTS.map((length) => {
        const card = parts?.segments[towerSegmentKey(length)] ?? null;
        const owned = card?.catalog.quantity_owned ?? null;
        const n = countOf(length);
        // Trawersy przy Corner Boksie (u528) to te same odcinki z magazynu.
        const used = n + (cornerBase && tower.foot === length ? 2 : 0);
        return (
          <label key={length} className="flex items-center gap-2 text-xs">
            <span className="w-12 text-[#e5e4e2]/80">{metresShort(length)} m</span>
            <input type="number" min={0} max={TOWER_LIMITS.each} step={1} disabled={!canEdit} className={`${inputClass} w-16`} value={n}
              onChange={(e) => setCount(length, Number(e.target.value))} />
            <span className={owned !== null && used > owned ? 'text-amber-300' : 'text-[#e5e4e2]/50'}>
              {card ? `w magazynie ${owned ?? '?'} szt.` : parts ? 'brak karty w magazynie' : ''}
            </span>
          </label>
        );
      })}
      <p className="text-xs text-[#e5e4e2]/50">Razem najwyżej {TOWER_LIMITS.height} m odcinków, każdej długości do {TOWER_LIMITS.each} szt.</p>
      <label className="block">
        <span className={label}>Podstawa przy podłodze</span>
        <select className={inputClass} disabled={!canEdit} value={tower.base ?? 'none'} onChange={(e) => setBase(e.target.value)}>
          {TRUSS_BASES.map((base) => {
            const card = parts?.bases[base];
            return <option key={base} value={base}>{TRUSS_PLATES[base].label}{card ? ` — magazyn (${card.catalog.quantity_owned ?? '?'} szt.)` : ''}</option>;
          })}
          <option value="corner">
            {TOWER_CORNER_BASE.label}{parts?.corners.box ? ` — magazyn (${parts.corners.box.catalog.quantity_owned ?? '?'} szt.)` : ''}
          </option>
          <option value="none">Bez podstawy</option>
        </select>
      </label>
      {tower.base && !baseCounted && (
        <p className="text-xs text-amber-300">
          Podstawa nie liczy się do listy sprzętu — {baseCard ? 'karta jest w magazynie.' : parts ? 'nie ma jej karty w magazynie.' : 'wczytuję magazyn…'}
          {baseCard && canEdit && (
            <button type="button" className="ml-1 text-[#d3bb73] hover:underline" onClick={() => set({ base_id: baseCard.equipmentId })}>Policz z magazynu</button>
          )}
        </p>
      )}
      {cornerBase && (
        <label className="block">
          <span className={label}>Trawersy w przód i w tył (po 1 szt.)</span>
          <select className={inputClass} disabled={!canEdit} value={tower.foot} onChange={(e) => setFoot(Number(e.target.value))}>
            {TRUSS_SEGMENTS.map((length) => {
              const card = footCard(length);
              return <option key={length} value={length}>{metresShort(length)} m{card ? ` — magazyn (${card.catalog.quantity_owned ?? '?'} szt.)` : ''}</option>;
            })}
          </select>
        </label>
      )}
      {cornerBase && !feetCounted && (
        <p className="text-xs text-amber-300">
          Trawersy nie liczą się do listy sprzętu — {feetCard ? 'karta jest w magazynie.' : parts ? 'nie ma ich karty w magazynie.' : 'wczytuję magazyn…'}
          {feetCard && canEdit && (
            <button type="button" className="ml-1 text-[#d3bb73] hover:underline" onClick={() => set({ foot_id: feetCard.equipmentId })}>Policz z magazynu</button>
          )}
        </p>
      )}
      <label className="flex items-center gap-2 text-xs text-[#e5e4e2]/80">
        <input type="checkbox" disabled={!canEdit} checked={tower.top} onChange={(e) => set({ top_plate: e.target.checked ? true : null })} />
        {TRUSS_PLATES.top.label} na górze — pod lampę
      </label>
      {tower.top && <p className="text-xs text-[#e5e4e2]/50">Takiej płyty nie ma w magazynie — nie liczy się do listy sprzętu.</p>}
      <p className="text-xs text-[#e5e4e2]/80">
        Wysokość wieży {metres(height)} — wierzch {metres(item.z + height)} nad podłogą; obrys {Math.round((bounds.x1 - bounds.x0) * 100)} × {Math.round(side * 100)} cm.
      </p>
      <p className="text-xs text-[#e5e4e2]/50">
        Lampę na wieży: przysuń ją, zaznacz oba elementy i kliknij ikonę powiązania — stanie na środku wierzchu i będzie się przesuwać razem z wieżą.
      </p>
    </div>
  );
}

/** Narożnik kratownicy (u526): rodzaj z wymiarami, ułożenie L, wysokość spodu i wierzchu, karta z magazynu. */
function TrussCornerPanel({ item, entry, canEdit, onChange, parts }: {
  item: SceneItem; entry: SceneCatalogItem | null; canEdit: boolean; onChange: (patch: Partial<SceneItem>) => void;
  /** Karty z magazynu; `null` — jeszcze się wczytują. */
  parts: TrussTowerParts | null;
}) {
  const corner = trussCornerOf(item) ?? 'box';
  const info = TRUSS_CORNER_KINDS.find((k) => k.value === corner) ?? TRUSS_CORNER_KINDS[0];
  const plane = trussCornerPlane(item);
  const bounds = trussCornerBounds(corner, plane);
  const card = parts?.corners[corner] ?? null;
  const setPlane = (value: string) => {
    const params: Record<string, SceneParamValue> = { ...item.params };
    if (value === 'flat') delete params.corner_plane;
    else params.corner_plane = value;
    onChange({ params });
  };
  const owned = entry?.catalog.quantity_owned ?? null;
  return (
    <div className="space-y-2 rounded-lg bg-[#0f1119]/50 p-2">
      <p className="text-xs text-[#e5e4e2]/80">
        {info.label}: {info.detail}{item.equipmentId ? ` · w magazynie ${owned ?? '?'} szt.` : ''}
      </p>
      {corner === 'l' && (
        <label className="block">
          <span className={label}>Ułożenie narożnika</span>
          <select className={inputClass} disabled={!canEdit} value={plane} onChange={(e) => setPlane(e.target.value)}>
            {TRUSS_CORNER_PLANES.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </label>
      )}
      <p className="text-xs text-[#e5e4e2]/80">Spód {metres(item.z + bounds.z0)}, wierzch {metres(item.z + bounds.z1)} nad podłogą.</p>
      {!item.equipmentId && (
        <p className="text-xs text-amber-300">
          Nie liczy się do listy sprzętu — {card ? 'karta jest w magazynie.' : parts ? 'nie ma jego karty w magazynie.' : 'wczytuję magazyn…'}
          {card && canEdit && (
            <button type="button" className="ml-1 text-[#d3bb73] hover:underline"
              onClick={() => onChange({ equipmentId: card.equipmentId, ...(item.name === trussCornerLabel(corner) ? { name: card.catalog.name } : {}) })}>
              Policz z magazynu
            </button>
          )}
        </p>
      )}
      <p className="text-xs text-[#e5e4e2]/50">Złącza przyciągają się przy przesuwaniu (Alt — bez); dwa zaznaczone łączy ikona powiązania.</p>
    </div>
  );
}

function TableDressingPanel({ item, canEdit, onChange, ware, owned, nameOf, onWare, onAllTables }: {
  item: SceneItem; canEdit: boolean; onChange: (patch: Partial<SceneItem>) => void;
  /** `null` — sprzęt z magazynu jeszcze się wczytuje. */
  ware: TableWare | null;
  owned: (equipmentId: string) => number | null;
  nameOf: (equipmentId: string) => string | null;
  onWare: (entry: SceneCatalogItem) => void;
  onAllTables: (() => void) | null;
}) {
  const d = tableDressing(item.params);
  const table = item.kind === 'table_round' || item.kind === 'table_rect';
  const seats = tableSeatCount(item.kind, item.params);
  const chargers = ware?.chargers ?? [];
  const flutes = ware?.flutes ?? [];
  const lines = tableWarehouse(item.kind, item.params);
  /** Zmiana parametrów nakrycia; `null` — parametr usunięty (wartość domyślna). */
  const set = (patch: Record<string, SceneParamValue | null>) => {
    const params: Record<string, SceneParamValue> = { ...item.params };
    for (const [key, value] of Object.entries(patch)) {
      if (value === null) delete params[key];
      else params[key] = value;
    }
    onChange({ params });
  };
  const colorField = (text: string, value: string, onValue: (v: string) => void) => (
    <label className="block">
      <span className={label}>{text}</span>
      <input type="color" disabled={!canEdit} className="h-9 w-full cursor-pointer rounded border border-[#d3bb73]/20 bg-transparent"
        value={value} onChange={(e) => onValue(e.target.value)} />
    </label>
  );
  const chooser = (text: string, value: string, list: { value: string; label: string }[], onValue: (v: string) => void) => (
    <label className="block">
      <span className={label}>{text}</span>
      <select className={inputClass} disabled={!canEdit} value={value} onChange={(e) => onValue(e.target.value)}>
        {list.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </label>
  );
  const wareName = (entry: SceneCatalogItem) => `${entry.catalog.name.trim()} — magazyn (${entry.catalog.quantity_owned ?? '?'} szt.)`;
  const chooseCharger = (value: string) => {
    if (value === 'none') { set({ charger: 'none', charger_id: null }); return; }
    if (value === 'view') { set({ charger: d.charger === 'none' ? 'rim' : d.charger, charger_id: null }); return; }
    const entry = chargers.find((c) => c.equipmentId === value);
    if (!entry) return;
    onWare(entry);
    set({ ...chargerFromCard(entry.catalog), charger_id: entry.equipmentId });
  };
  const toggleFlute = (on: boolean) => {
    if (!on) { set({ glass_flute: null, flute_id: null }); return; }
    const first = flutes[0];
    if (first) onWare(first);
    set({ glass_flute: true, flute_id: first ? first.equipmentId : null });
  };
  const chooseFlute = (value: string) => {
    const entry = flutes.find((f) => f.equipmentId === value);
    if (entry) onWare(entry);
    set({ flute_id: entry ? entry.equipmentId : null });
  };
  const check = (text: string, checked: boolean, onValue: (v: boolean) => void) => (
    <label className="flex items-center gap-2 text-xs text-[#e5e4e2]/80">
      <input type="checkbox" disabled={!canEdit} checked={checked} onChange={(e) => onValue(e.target.checked)} />
      {text}
    </label>
  );
  return (
    <div className="space-y-2 rounded-lg bg-[#0f1119]/50 p-2">
      <p className={label}>{table ? 'Nakrycie stołu' : 'Krzesła'}</p>
      {table && (
        <div className="grid grid-cols-2 gap-2">
          {chooser('Obrus', d.cloth, TABLE_CLOTHS, (v) => set({ cloth: v }))}
          {d.cloth !== 'none' && colorField('Kolor obrusa', d.clothColor, (v) => set({ cloth_color: v }))}
        </div>
      )}
      <div className="grid grid-cols-2 gap-2">
        {chooser('Krzesła', d.chair, CHAIR_STYLES, (v) => set({ chair: v }))}
        {colorField(d.chair === 'cover' ? 'Kolor pokrowców' : 'Kolor krzeseł', d.chairColor, (v) => set({ chair_color: v }))}
      </div>
      {d.chair === 'cover' && (
        <div className="grid grid-cols-2 items-end gap-2">
          {check('Szarfa na pokrowcu', !!d.sash, (on) => set({ sash_color: on ? d.sash ?? '#d3bb73' : null }))}
          {d.sash && colorField('Kolor szarfy', d.sash, (v) => set({ sash_color: v }))}
        </div>
      )}
      {table && (
        <>
          <div className="grid grid-cols-2 gap-2">
            {chooser('Talerze', d.plates, PLATE_SETS, (v) => set({ plates: v }))}
            {chooser('Sztućce', d.cutlery, CUTLERY_SETS, (v) => set({ cutlery: v }))}
          </div>
          <label className="block">
            <span className={label}>Podkładka pod talerz</span>
            <select className={inputClass} disabled={!canEdit} value={d.charger === 'none' ? 'none' : d.chargerId ?? 'view'}
              onChange={(e) => chooseCharger(e.target.value)}>
              <option value="none">Bez podkładki</option>
              {chargers.map((c) => <option key={c.equipmentId} value={c.equipmentId}>{wareName(c)}</option>)}
              {d.chargerId && !chargers.some((c) => c.equipmentId === d.chargerId) && (
                <option value={d.chargerId}>{nameOf(d.chargerId) ?? 'Sprzęt z magazynu'}</option>
              )}
              <option value="view">Inna — tylko w widoku</option>
            </select>
          </label>
          {d.charger !== 'none' && (
            <div className="grid grid-cols-3 gap-2">
              {chooser('Wygląd', d.charger, CHARGER_LOOKS.filter((o) => o.value !== 'none'), (v) => set({ charger: v }))}
              {d.chargerClear ? <div /> : colorField('Kolor', d.chargerColor, (v) => set({ charger_color: v }))}
              <label className="block">
                <span className={label}>Średnica [m]</span>
                <input type="number" min={TABLE_WARE.chargerMin} max={TABLE_WARE.chargerMax} step={0.01} disabled={!canEdit} className={inputClass}
                  value={d.chargerSize} onChange={(e) => {
                    const v = Number(e.target.value);
                    if (Number.isFinite(v)) set({ charger_size: Math.min(TABLE_WARE.chargerMax, Math.max(TABLE_WARE.chargerMin, v)) });
                  }} />
              </label>
              {/* Podkładka transparentna i kolor kulek (u539) — np. czarne kulki na złotej, złote na transparentnej. */}
              {check('Transparentna', d.chargerClear, (on) => set({ charger_clear: on ? true : null }))}
              {d.charger === 'beads' && colorField('Kolor kulek', d.beadColor, (v) => set({ charger_bead_color: v }))}
            </div>
          )}
          <div className="grid grid-cols-2 gap-2">
            {chooser('Serwetki', d.napkin, NAPKIN_FOLDS, (v) => set({ napkin: v }))}
            {d.napkin !== 'none' && colorField('Kolor serwetek', d.napkinColor, (v) => set({ napkin_color: v }))}
          </div>
          <div className="grid grid-cols-2 items-end gap-2">
            {check('Serweta przez krawędź', !!d.drape, (on) => set({ drape_color: on ? d.drape ?? TABLE_WARE.drapeColor : null }))}
            {d.drape && colorField('Kolor serwety', d.drape, (v) => set({ drape_color: v }))}
          </div>
          <div className="space-y-1">
            <span className={label}>Kieliszki</span>
            <div className="flex flex-wrap gap-x-3 gap-y-1">
              {check('Do wody', d.water, (on) => set({ glass_water: on ? true : null }))}
              {check('Do wina', d.wine, (on) => set({ glass_wine: on ? true : null }))}
              {check('Do szampana', d.flute, toggleFlute)}
            </div>
            {d.flute && (flutes.length > 0 || d.fluteId) && (
              <select className={inputClass} disabled={!canEdit} value={d.fluteId ?? 'view'} onChange={(e) => chooseFlute(e.target.value)}>
                {flutes.map((f) => <option key={f.equipmentId} value={f.equipmentId}>{wareName(f)}</option>)}
                {d.fluteId && !flutes.some((f) => f.equipmentId === d.fluteId) && (
                  <option value={d.fluteId}>{nameOf(d.fluteId) ?? 'Sprzęt z magazynu'}</option>
                )}
                <option value="view">Tylko w widoku</option>
              </select>
            )}
          </div>
          <div className="grid grid-cols-2 gap-2">
            {chooser('Wianek na środku', d.wreath, WREATH_STYLES, (v) => set({ wreath: v === 'none' ? null : v }))}
            {d.wreath !== 'none' && colorField(d.wreath === 'pine' ? 'Kolor bombek' : 'Kolor kwiatów', d.wreathColor, (v) => set({ wreath_color: v }))}
          </div>
          {d.wreath !== 'none' && (
            <div className="grid grid-cols-2 gap-2">
              {chooser('Świece', d.wreathCandles, WREATH_CANDLES, (v) => set({ wreath_candles: v === 'none' ? null : v }))}
              <label className="block">
                <span className={label}>Średnica wianka [m]</span>
                <input type="number" min={TABLE_WARE.wreathMin} max={TABLE_WARE.wreathMax} step={0.05} disabled={!canEdit} className={inputClass}
                  value={d.wreathSize} onChange={(e) => {
                    const v = Number(e.target.value);
                    if (Number.isFinite(v)) set({ wreath_size: Math.min(TABLE_WARE.wreathMax, Math.max(TABLE_WARE.wreathMin, v)) });
                  }} />
              </label>
            </div>
          )}
          {lines.length > 0 && (
            <ul className="space-y-0.5 text-xs text-[#e5e4e2]/80">
              {lines.map((line) => {
                const have = owned(line.equipmentId);
                return (
                  <li key={line.equipmentId}>
                    {line.count} × {nameOf(line.equipmentId) ?? 'Sprzęt z magazynu'}
                    <span className="text-[#e5e4e2]/50">{have != null ? ` (w magazynie ${have})` : ''}</span>
                  </li>
                );
              })}
            </ul>
          )}
          {canEdit && (
            <div className="flex flex-wrap gap-1">
              <button type="button" className={secondaryButton} onClick={() => set({
                plates: d.plates === 'none' ? 'flat' : d.plates, napkin: d.napkin === 'none' ? 'fan' : d.napkin,
                cutlery: d.cutlery === 'none' ? 'silver' : d.cutlery, glass_water: true, glass_wine: true,
              })}>
                <Sparkles className="h-4 w-4" />Pełne nakrycie
              </button>
              <button type="button" className={secondaryButton} onClick={() => set({
                plates: null, charger: null, charger_id: null, napkin: null, cutlery: null, glass_water: null, glass_wine: null, glass_flute: null, flute_id: null,
                drape_color: null,
              })}>
                <X className="h-4 w-4" />Bez nakrycia
              </button>
              {onAllTables && (
                <VisualizationHint title="Na wszystkie stoły" text="Ten sam obrus, krzesła i nakrycie na wszystkich stołach w scenie (okrągłych i prostokątnych).">
                  <button type="button" className={secondaryButton} onClick={onAllTables}><LayoutGrid className="h-4 w-4" />Na wszystkie stoły</button>
                </VisualizationHint>
              )}
            </div>
          )}
          <p className="text-[11px] text-[#e5e4e2]/50">
            {seats} {seats === 1 ? 'miejsce' : seats % 10 >= 2 && seats % 10 <= 4 && (seats % 100 < 10 || seats % 100 >= 20) ? 'miejsca' : 'miejsc'} — przy każdym to samo nakrycie.
            Podkładki i kieliszki do szampana z magazynu liczą się w zapotrzebowaniu; talerze, sztućce, serwetki, serwety, wianki i pozostałe kieliszki — tylko w widoku.
          </p>
        </>
      )}
    </div>
  );
}

// MARK: Wybór sprzętu

/**
 * Kula lustrzana (u452): karta z magazynu (średnica z karty) albo bez karty (średnica do wpisania) i silnik obrotowy — Varytec
 * do kul mniejszych niż 40 cm, Stairville MBM40D od 40 cm; łańcuch pod silnikiem (u555) — kula niżej, silnik zostaje na wysokości
 * zawieszenia; pod spodem wysokość spodu kuli.
 */
function MirrorBallPanel({ item, entry, canEdit, onChange, onEquipment }: {
  item: SceneItem; entry: SceneCatalogItem | null; canEdit: boolean; onChange: (patch: Partial<SceneItem>) => void; onEquipment: () => void;
}) {
  const d = mirrorBallDiameter(item, entry?.catalog ?? null);
  const motor = mirrorBallMotorOf(item, d);
  const chain = mirrorBallChainOf(item);
  const bottom = Math.round((item.z - mirrorBallHeight(d, motor, chain)) * 1000) / 1000;
  return (
    <div className="space-y-2 rounded-lg bg-[#0f1119]/50 p-2">
      <div>
        <span className={label}>Kula z magazynu</span>
        <div className="flex items-center gap-2">
          <span className="flex-1 text-sm text-[#e5e4e2]">{entry ? entry.catalog.name : 'Bez karty'}</span>
          {canEdit && <button type="button" className={secondaryButton} onClick={onEquipment}>{entry ? 'Zmień' : 'Wybierz'}</button>}
        </div>
      </div>
      {!entry?.catalog.size_m && (
        <label className="block">
          <span className={label}>Średnica [cm]</span>
          <input type="number" className={inputClass} disabled={!canEdit} min={MIRROR_BALL_LIMITS.min * 100} max={MIRROR_BALL_LIMITS.max * 100} step={5}
            value={Math.round(d * 100)} onChange={(e) => {
              const v = Number(e.target.value) / 100;
              if (Number.isFinite(v) && v >= MIRROR_BALL_LIMITS.min && v <= MIRROR_BALL_LIMITS.max) onChange({ params: { ...item.params, diameter: v } });
            }} />
        </label>
      )}
      <label className="flex items-center gap-2 text-sm text-[#e5e4e2]" title={motor ? MIRROR_BALL.motors[motor].label : undefined}>
        <input type="checkbox" disabled={!canEdit} checked={item.params.motor !== false}
          onChange={(e) => onChange({ params: { ...item.params, motor: e.target.checked } })} />
        Silnik obrotowy
      </label>
      <label className="block">
        <span className={label}>{motor ? 'Łańcuch pod silnikiem [m]' : 'Łańcuch [m]'}</span>
        <input type="number" className={inputClass} disabled={!canEdit} min={0} max={MIRROR_BALL.chain.max} step={0.05} value={chain}
          onChange={(e) => {
            const v = Number(e.target.value);
            if (Number.isFinite(v) && v >= 0 && v <= MIRROR_BALL.chain.max) onChange({ params: { ...item.params, chain: Math.round(v * 1000) / 1000 } });
          }} />
      </label>
      <p className={`text-xs ${bottom < 0 ? 'text-amber-300' : 'text-[#e5e4e2]/60'}`}>
        Spód kuli na {metres(bottom)}{bottom < 0 ? ' — pod podłogą' : ''}
      </p>
    </div>
  );
}

/**
 * Słupki z kordonem (u454): karta z magazynu albo bez karty, kolor kordonu i słupków (liczba słupków i rozstaw — pola wyżej).
 */
function StanchionPanel({ item, entry, canEdit, onChange, onEquipment }: {
  item: SceneItem; entry: SceneCatalogItem | null; canEdit: boolean; onChange: (patch: Partial<SceneItem>) => void; onEquipment: () => void;
}) {
  const spec = stanchionOf(item);
  return (
    <div className="space-y-2 rounded-lg bg-[#0f1119]/50 p-2">
      <div>
        <span className={label}>Słupki z magazynu</span>
        <div className="flex items-center gap-2">
          <span className="flex-1 text-sm text-[#e5e4e2]">{entry ? entry.catalog.name : 'Bez karty'}</span>
          {canEdit && <button type="button" className={secondaryButton} onClick={onEquipment}>{entry ? 'Zmień' : 'Wybierz'}</button>}
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <label className="block">
          <span className={label}>Kordon</span>
          <select className={inputClass} disabled={!canEdit} value={spec.rope} onChange={(e) => onChange({ params: { ...item.params, rope: e.target.value } })}>
            {STANCHION_ROPES.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
          </select>
        </label>
        <label className="block">
          <span className={label}>Słupki</span>
          <select className={inputClass} disabled={!canEdit} value={spec.post} onChange={(e) => onChange({ params: { ...item.params, post: e.target.value } })}>
            {STANCHION_POSTS.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
          </select>
        </label>
      </div>
    </div>
  );
}

/** Parametry mebla po wyborze nowej karty (u471): rodzaj i wygląd parawanu z karty, bez własnej szerokości i wysokości. */
function furnitureFromCard(params: Record<string, SceneParamValue>, card: SceneCatalogItem['catalog']): Record<string, SceneParamValue> {
  const next = Object.fromEntries(Object.entries(params).filter(([k]) => !['width', 'height', 'panels', 'style', 'color'].includes(k)));
  const type = furnitureCardType(card);
  if (type) next.type = type;
  const style = screenCardStyle(card);
  if (style) next.style = style;
  return next;
}

/** Atrakcja z nowej karty (u477): rodzaj z karty; inny rodzaj — bez ustawień poprzedniego (kolor, koło, żetony, lampa, łuk). */
function attractionFromCard(params: Record<string, SceneParamValue>, card: SceneCatalogItem['catalog']): Record<string, SceneParamValue> {
  const type = attractionCardType(card);
  if (!type || type === params.type) return params;
  const own = ['color', 'wheel', 'wheel_id', 'wheel_d', 'chips', 'lamp', 'lamp_id', 'dish_id', 'side', 'lamp_height', 'curve'];
  return { ...Object.fromEntries(Object.entries(params).filter(([k]) => !own.includes(k))), type };
}

/**
 * Atrakcje (u477): karta z magazynu albo bez karty (wymiary typowe) i rodzaj; stoły — sukno, żetony, ruletka — koło na stole
 * i jego średnica; fotolustro — lampa z czaszą (strona, wysokość); ścianka — kolor i głębokość łuku.
 */
function AttractionPanel({ item, entry, canEdit, onChange, onEquipment, cards }: {
  item: SceneItem; entry: SceneCatalogItem | null; canEdit: boolean; onChange: (patch: Partial<SceneItem>) => void; onEquipment: () => void;
  cards: AttractionCards | null;
}) {
  const spec = attractionOf(item, entry?.catalog ?? null);
  const A = ATTRACTION;
  const set = (patch: Record<string, SceneParamValue | null>, name?: string) => {
    const params = { ...item.params };
    for (const [key, value] of Object.entries(patch)) {
      if (value === null) delete params[key];
      else params[key] = value;
    }
    onChange(name ? { params, name } : { params });
  };
  const wheelId = cards?.types.wheel?.equipmentId ?? null;
  const lampIds = { lamp_id: cards?.lamp?.equipmentId ?? null, dish_id: cards?.dish?.equipmentId ?? null };
  const setType = (type: AttractionType) => {
    const own = item.name === attractionLabel(spec.type);
    set({
      type, color: null, wheel: null, wheel_d: null, chips: null, lamp: null, side: null, lamp_height: null, curve: null,
      wheel_id: type === 'roulette' ? wheelId : null, ...(type === 'mirror' ? lampIds : { lamp_id: null, dish_id: null }),
    }, own ? attractionLabel(type) : undefined);
  };
  const cm = (v: number) => plNumber(v * 100, 0);
  return (
    <div className="space-y-2 rounded-lg bg-[#0f1119]/50 p-2">
      <div>
        <span className={label}>Z magazynu</span>
        <div className="flex items-center gap-2">
          <span className="flex-1 text-sm text-[#e5e4e2]">{entry ? entry.catalog.name : 'Spoza magazynu'}</span>
          {canEdit && <button type="button" className={secondaryButton} onClick={onEquipment}>{entry ? 'Zmień' : 'Wybierz'}</button>}
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2">
        {!entry && (
          <label className="block">
            <span className={label}>Rodzaj</span>
            <select className={inputClass} disabled={!canEdit} value={spec.type} onChange={(e) => setType(e.target.value as AttractionType)}>
              {ATTRACTION_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
            </select>
          </label>
        )}
        {(isGameTable(spec.type) || spec.type === 'wall') && (
          <label className="block">
            <span className={label}>{spec.type === 'wall' ? 'Kolor' : 'Sukno'}</span>
            <input type="color" disabled={!canEdit} className="h-9 w-full cursor-pointer rounded border border-[#d3bb73]/20 bg-transparent"
              value={spec.color} onChange={(e) => set({ color: e.target.value.toLowerCase() === attractionColor(spec.type) ? null : e.target.value.toLowerCase() })} />
          </label>
        )}
        {spec.type === 'roulette' && spec.wheel && (
          <RoomDimension text="Średnica koła" value={spec.wheelD} min={A.wheel.min} max={A.wheel.max} disabled={!canEdit}
            onCommit={(v) => set({ wheel_d: v === A.wheel.diameter ? null : v })} />
        )}
        {spec.type === 'mirror' && spec.lamp && (
          <label className="block">
            <span className={label}>Lampa na skrzyni</span>
            <select className={inputClass} disabled={!canEdit} value={spec.side}
              onChange={(e) => set({ side: e.target.value === 'left' ? null : (e.target.value as LampSide), lamp_height: null })}>
              {LAMP_SIDES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
            </select>
          </label>
        )}
        {spec.type === 'wall' && (
          <RoomDimension text="Głębokość łuku" value={spec.curve} min={A.wall.curve.min} max={A.wall.curve.max} disabled={!canEdit}
            onCommit={(v) => set({ curve: v === A.wall.curve.default ? null : v })} />
        )}
      </div>
      {spec.type === 'roulette' && (
        <label className="flex items-center gap-2 text-sm text-[#e5e4e2]">
          <input type="checkbox" disabled={!canEdit} checked={spec.wheel}
            onChange={(e) => set({ wheel: e.target.checked ? null : false, wheel_d: null, wheel_id: e.target.checked ? wheelId : null })} />
          Koło ruletki na stole
        </label>
      )}
      {isGameTable(spec.type) && (
        <label className="flex items-center gap-2 text-sm text-[#e5e4e2]">
          <input type="checkbox" disabled={!canEdit} checked={spec.chips} onChange={(e) => set({ chips: e.target.checked ? null : false })} />
          Żetony
        </label>
      )}
      {spec.type === 'mirror' && (
        <label className="flex items-center gap-2 text-sm text-[#e5e4e2]">
          <input type="checkbox" disabled={!canEdit} checked={spec.lamp}
            onChange={(e) => set(e.target.checked ? { lamp: null, ...lampIds } : { lamp: false, lamp_id: null, dish_id: null, side: null, lamp_height: null })} />
          Lampa z czaszą
        </label>
      )}
      <p className="text-xs text-[#e5e4e2]/50">
        {spec.type === 'texas' || spec.type === 'wheel' ? `Ø ${cm(spec.w)} cm` : `${cm(spec.w)} × ${cm(spec.d)} cm`}
        {spec.type === 'wheel' ? '' : ` · wys. ${cm(spec.h)} cm`} · {spec.fromCard ? 'z karty' : 'typowe (karta bez wymiarów)'}
      </p>
    </div>
  );
}

/**
 * Meble i parawany (u471): karta z magazynu (krzesło reżyserskie, hoker, parawan) albo gotowy mebel spoza magazynu, rodzaj, miejsca
 * sofy, kolor; parawan — wygląd, panele, odchylenie paneli w zygzak, szerokość i wysokość.
 */
function FurniturePanel({ item, entry, canEdit, onChange, onEquipment }: {
  item: SceneItem; entry: SceneCatalogItem | null; canEdit: boolean; onChange: (patch: Partial<SceneItem>) => void; onEquipment: () => void;
}) {
  const spec = furnitureOf(item, entry?.catalog ?? null);
  const S = FURNITURE.screen;
  const set = (patch: Record<string, SceneParamValue | null>, name?: string) => {
    const params = { ...item.params };
    for (const [key, value] of Object.entries(patch)) {
      if (value === null) delete params[key];
      else params[key] = value;
    }
    onChange(name ? { params, name } : { params });
  };
  const typeLabel = (type: FurnitureType) => FURNITURE_TYPES.find((t) => t.value === type)?.label ?? 'Mebel';
  const setType = (type: FurnitureType) => {
    const own = item.name === typeLabel(spec.type) || /^Sofa \d-osobowa$/.test(item.name);
    set({ type, seats: type === 'sofa' ? 3 : null, style: null, panels: null, fold: null, width: null, height: null, color: null },
      own ? (type === 'sofa' ? 'Sofa 3-osobowa' : typeLabel(type)) : undefined);
  };
  const colorLabel = spec.type === 'screen' ? 'Tkanina' : spec.type === 'sofa' || spec.type === 'armchair' ? 'Obicie' : 'Siedzisko';
  const fromCard = entry?.catalog.size_m ?? null;
  return (
    <div className="space-y-2 rounded-lg bg-[#0f1119]/50 p-2">
      <div>
        <span className={label}>Z magazynu</span>
        <div className="flex items-center gap-2">
          <span className="flex-1 text-sm text-[#e5e4e2]">{entry ? entry.catalog.name : 'Spoza magazynu'}</span>
          {canEdit && <button type="button" className={secondaryButton} onClick={onEquipment}>{entry ? 'Zmień' : 'Wybierz'}</button>}
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2">
        {!entry && (
          <label className="block">
            <span className={label}>Rodzaj</span>
            <select className={inputClass} disabled={!canEdit} value={spec.type} onChange={(e) => setType(e.target.value as FurnitureType)}>
              {FURNITURE_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
            </select>
          </label>
        )}
        {spec.type === 'sofa' && (
          <label className="block">
            <span className={label}>Miejsca</span>
            <select className={inputClass} disabled={!canEdit} value={spec.seats}
              onChange={(e) => set({ seats: Number(e.target.value) }, /^Sofa \d-osobowa$/.test(item.name) ? `Sofa ${e.target.value}-osobowa` : undefined)}>
              <option value={2}>2</option>
              <option value={3}>3</option>
            </select>
          </label>
        )}
        {spec.type === 'screen' && (
          <label className="block">
            <span className={label}>Wygląd</span>
            <select className={inputClass} disabled={!canEdit} value={spec.style}
              onChange={(e) => set({ style: e.target.value as ScreenStyle, panels: null, fold: null, color: null })}>
              {SCREEN_STYLES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
            </select>
          </label>
        )}
        <label className="block">
          <span className={label}>{colorLabel}</span>
          <input type="color" disabled={!canEdit} className="h-9 w-full cursor-pointer rounded border border-[#d3bb73]/20 bg-transparent"
            value={spec.color} onChange={(e) => set({ color: e.target.value.toLowerCase() === furnitureColor(spec.type, spec.style) ? null : e.target.value.toLowerCase() })} />
        </label>
      </div>
      {spec.type === 'screen' && (
        <div className="grid grid-cols-2 gap-2">
          {spec.style !== 'reed' && (
            <RoomDimension text="Panele" unit="szt." value={spec.panels} min={S.panels.min} max={S.panels.max} disabled={!canEdit}
              onCommit={(v) => set({ panels: Math.round(v) })} />
          )}
          <RoomDimension text="Odchylenie paneli" unit="°" value={spec.fold} min={S.fold.min} max={S.fold.max} disabled={!canEdit}
            onCommit={(v) => set({ fold: Math.round(v) })} />
          <RoomDimension text="Szerokość (rozłożony)" value={spec.w} min={S.width.min} max={S.width.max} disabled={!canEdit}
            onCommit={(v) => set({ width: v })} />
          <RoomDimension text="Wysokość" value={spec.h} min={S.height.min} max={S.height.max} disabled={!canEdit}
            onCommit={(v) => set({ height: v })} />
        </div>
      )}
      <p className="text-xs text-[#e5e4e2]/50">
        {plNumber(spec.w * 100, 0)} × {plNumber(spec.d * 100, 0)} × {plNumber(spec.h * 100, 0)} cm{fromCard ? ' · z karty' : ''}
      </p>
    </div>
  );
}

/** Ekran zwijany z sufitu (u475): szerokość obrazu, format, jak nisko schodzi, kaseta, zwinięty. */
function RollScreenPanel({ item, canEdit, onChange }: { item: SceneItem; canEdit: boolean; onChange: (patch: Partial<SceneItem>) => void }) {
  const spec = rollScreenOf(item);
  const layout = rollScreenLayout(spec, item.z);
  const R = ROLL_SCREEN;
  const set = (patch: Record<string, SceneParamValue | null>) => {
    const params = { ...item.params };
    for (const [key, value] of Object.entries(patch)) {
      if (value === null) delete params[key];
      else params[key] = value;
    }
    onChange({ params });
  };
  return (
    <div className="space-y-2 rounded-lg bg-[#0f1119]/50 p-2">
      <div className="grid grid-cols-2 gap-2">
        <RoomDimension text="Szerokość obrazu" value={spec.width} min={R.width.min} max={R.width.max} disabled={!canEdit} onCommit={(v) => set({ width: v })} />
        <label className="block">
          <span className={label}>Format</span>
          <select className={inputClass} disabled={!canEdit} value={spec.format} onChange={(e) => set({ format: e.target.value as RollFormat })}>
            {ROLL_FORMATS.map((f) => <option key={f.value} value={f.value}>{f.label}</option>)}
          </select>
        </label>
        <RoomDimension text="Dolna krawędź (wysunięty)" value={spec.bottom} min={R.bottom.min} max={R.bottom.max} disabled={!canEdit}
          onCommit={(v) => set({ bottom: v })} />
        <label className="block">
          <span className={label}>Kaseta</span>
          <select className={inputClass} disabled={!canEdit} value={spec.casing} onChange={(e) => set({ casing: e.target.value as RollCasing })}>
            {ROLL_CASINGS.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
          </select>
        </label>
      </div>
      <label className="flex items-center gap-2 text-sm text-[#e5e4e2]">
        <input type="checkbox" disabled={!canEdit} checked={spec.rolled} onChange={(e) => set({ rolled: e.target.checked ? true : null })} />
        Zwinięty
      </label>
      <p className={`text-xs ${layout.fits && layout.lowest >= 0 ? 'text-[#e5e4e2]/50' : 'text-amber-300'}`}>
        Obraz {metres(layout.imageW)} × {metres(layout.imageH)}
        {layout.fits ? ` · czarny pas u góry ${metres(layout.drop)}` : ` · nie mieści się nad ${metres(spec.bottom)} — dolna krawędź ${metres(layout.lowest)}`}
        {layout.lowest < 0 ? ' · poniżej podłogi' : ''}
      </p>
    </div>
  );
}

/** Postać (u472): rola (z instrumentem), wzrost, kolor ubrania i instrumentu (gitara, bas, kotły perkusji). */
/**
 * Bawiący się goście (u559): udziały kobiet, osób w parach i w grupach (reszta solo), „Ułóż inaczej” (inne losowanie), „Na cały
 * parkiet”; pod spodem — gęstość, skład, wzrost i osoby, dla których zabrakło miejsca. Liczba osób i wymiary parkietu — pola wyżej.
 */
function DancersPanel({ item, canEdit, onChange, onFitFloor }: {
  item: SceneItem; canEdit: boolean; onChange: (patch: Partial<SceneItem>) => void; onFitFloor: (() => void) | null;
}) {
  const spec = dancersOf(item);
  const layout = dancersLayout(spec);
  const D = DANCERS;
  const set = (key: string, value: number | null) => {
    const params = { ...item.params };
    if (value === null) delete params[key];
    else params[key] = value;
    onChange({ params });
  };
  const pct = (v: number) => Math.round(v * 100);
  const share = (key: 'women' | 'pairs' | 'groups', text: string, max: number) => (
    <RoomDimension text={text} unit="%" value={pct(spec[key])} min={0} max={pct(max)} disabled={!canEdit}
      onCommit={(v) => set(key, Math.abs(v / 100 - D.share[key]) < 1e-9 ? null : Math.round(v * 10) / 1000)} />
  );
  const heights = (body: 'female' | 'male') => {
    const list = layout.people.filter((p) => p.body === body).map((p) => p.height);
    if (!list.length) return null;
    const avg = list.reduce((a, b) => a + b, 0) / list.length;
    return `${body === 'female' ? 'kobiety' : 'mężczyźni'} ${plNumber(Math.min(...list), 2)}–${plNumber(Math.max(...list), 2)} m (śr. ${plNumber(avg, 2)})`;
  };
  const area = spec.length * spec.width;
  const placed = layout.people.length;
  return (
    <div className="space-y-2 rounded-lg bg-[#0f1119]/50 p-2">
      <div className="grid grid-cols-3 gap-2">
        {share('women', 'Kobiety', 1)}
        {share('pairs', 'W parach', 1)}
        {share('groups', 'W grupach', 1 - spec.pairs)}
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={secondaryButton} disabled={!canEdit} onClick={() => set('seed', spec.seed >= D.seed.max ? D.seed.min : spec.seed + 1)}>
          Ułóż inaczej
        </button>
        {onFitFloor && <button type="button" className={secondaryButton} disabled={!canEdit} onClick={onFitFloor}>Na cały parkiet</button>}
      </div>
      <p className="text-xs text-[#e5e4e2]/60">
        Parkiet {plNumber(area, 1)} m² · {plNumber(area / spec.count, 2)} m² na osobę · {layout.pairs} par, {layout.groups} grup ({layout.groupPeople} os.),
        {' '}{layout.solo} solo · {layout.women} kobiet, {layout.men} mężczyzn
      </p>
      {placed > 0 && <p className="text-xs text-[#e5e4e2]/60">Wzrost: {[heights('female'), heights('male')].filter(Boolean).join(', ')}</p>}
      {layout.overflow > 0 ? (
        <p className="text-xs text-amber-300">Nie mieści się {layout.overflow} z {spec.count} osób — parkiet za mały.</p>
      ) : layout.comfort === 0 && (
        <p className="text-xs text-amber-300">Bardzo ciasno — bez przestrzeni osobistej.</p>
      )}
    </div>
  );
}

/** Stół Gravity FDJT 01 (u560): urządzenia na blacie, wysokość blatu i półek, laptop; karty urządzeń z magazynu. */
function DjDeskPanel({ item, canEdit, onChange, cards, onCards, nameOf }: {
  item: SceneItem; canEdit: boolean; onChange: (patch: Partial<SceneItem>) => void; cards: DjGearCards | null;
  onCards: () => Promise<DjGearCards>; nameOf: (equipmentId: string) => string | null;
}) {
  const spec = djDeskOf(item);
  const G = GRAVITY_DESK;
  // Karty urządzeń z magazynu (do „Policz z magazynu” przy stole bez kart, np. z kopii).
  useEffect(() => {
    if (!cards) void onCards();
  }, [cards, onCards]);
  const set = (patch: Record<string, SceneParamValue | null>) => {
    const params = { ...item.params };
    for (const [key, value] of Object.entries(patch)) {
      if (value === null) delete params[key];
      else params[key] = value;
    }
    onChange({ params });
  };
  const cm = (v: number) => Math.round(v * 1000) / 10;
  const counts = new Map<string, number>();
  for (const id of djGearWarehouse(item)) counts.set(id, (counts.get(id) ?? 0) + 1);
  const counted = Array.from(counts, ([id, n]) => `${nameOf(id) ?? 'sprzęt z magazynu'} × ${n}`).join(', ');
  const missing = djGearMissing(item);
  const patch = djGearCardPatch(item.params, cards, spec.gear);
  const overhang = (djTurntablesWidth() - G.w) / 2;
  return (
    <div className="space-y-2 rounded-lg bg-[#0f1119]/50 p-2">
      <label className="block">
        <span className={label}>Na blacie</span>
        <select className={inputClass} disabled={!canEdit} value={spec.gear} onChange={(e) => set(djGearChange(item.params, cards, e.target.value as DjGear))}>
          {DJ_GEARS.map((g) => <option key={g.value} value={g.value}>{g.label}</option>)}
        </select>
      </label>
      <div className="grid grid-cols-2 gap-2">
        <RoomDimension text="Wysokość blatu" unit="cm" value={cm(spec.height)} min={cm(G.height.min)} max={cm(G.height.max)} disabled={!canEdit}
          onCommit={(v) => set({ height: Math.abs(v / 100 - G.height.def) < 1e-9 ? null : Math.round(v * 10) / 1000 })} />
        <RoomDimension text="Półki nad blatem" unit="cm" value={cm(spec.trays)} min={cm(G.trays.min)} max={cm(G.trays.max)} disabled={!canEdit}
          onCommit={(v) => set({ trays: Math.abs(v / 100 - G.trays.def) < 1e-9 ? null : Math.round(v * 10) / 1000 })} />
      </div>
      <label className="flex items-center gap-2 text-xs text-[#e5e4e2]/80">
        <input type="checkbox" disabled={!canEdit} checked={spec.laptop} onChange={(e) => set({ laptop: e.target.checked ? null : false })} />
        Laptop na półce
      </label>
      {spec.gear === 'turntables' && overhang > 0 && (
        <p className="text-xs text-[#e5e4e2]/60">Gramofony wystają po {plNumber(overhang * 100, 1)} cm za boki blatu.</p>
      )}
      {counted && <p className="text-xs text-[#e5e4e2]/60">Na liście sprzętu: {counted}</p>}
      {missing.length > 0 && (
        <p className="text-xs text-amber-300">
          {missing.join(', ').replace(/^./, (c) => c.toUpperCase())} — poza listą sprzętu
          {cards ? (Object.keys(patch).length ? '.' : ' (brak karty w magazynie).') : ' (wczytuję magazyn…)'}
          {Object.keys(patch).length > 0 && canEdit && (
            <button type="button" className="ml-1 text-[#d3bb73] hover:underline" onClick={() => set(patch)}>Policz z magazynu</button>
          )}
        </p>
      )}
    </div>
  );
}

function PersonPanel({ item, canEdit, onChange }: { item: SceneItem; canEdit: boolean; onChange: (patch: Partial<SceneItem>) => void }) {
  const spec = personOf(item);
  const H = PEOPLE.height;
  const set = (patch: Record<string, SceneParamValue | null>, name?: string) => {
    const params = { ...item.params };
    for (const [key, value] of Object.entries(patch)) {
      if (value === null) delete params[key];
      else params[key] = value;
    }
    onChange(name ? { params, name } : { params });
  };
  // Nazwa nadana z roli idzie za rolą i postacią (u476), własna zostaje.
  const named = item.name === personRoleLabel(spec.role, spec.body);
  return (
    <div className="space-y-2 rounded-lg bg-[#0f1119]/50 p-2">
      <div className="grid grid-cols-2 gap-2">
        <label className="block">
          <span className={label}>Rola</span>
          <select className={inputClass} disabled={!canEdit} value={spec.role}
            onChange={(e) => {
              const role = e.target.value as PersonRole;
              set({ role, color: null, accent: null }, named ? personRoleLabel(role, spec.body) : undefined);
            }}>
            {PERSON_ROLES.map((r) => <option key={r.value} value={r.value}>{personRoleLabel(r.value, spec.body)}</option>)}
          </select>
        </label>
        <label className="block">
          <span className={label}>Postać</span>
          <select className={inputClass} disabled={!canEdit} value={spec.body}
            onChange={(e) => {
              const body = e.target.value as PersonBody;
              set({ body: body === 'female' ? 'female' : null, height: null }, named ? personRoleLabel(spec.role, body) : undefined);
            }}>
            {PERSON_BODIES.map((b) => <option key={b.value} value={b.value}>{b.label}</option>)}
          </select>
        </label>
        <RoomDimension text="Wzrost" value={spec.height} min={H.min} max={H.max} disabled={!canEdit}
          onCommit={(v) => set({ height: v === (spec.body === 'female' ? H.female : H.default) ? null : v })} />
        <label className="block">
          <span className={label}>Ubranie</span>
          <input type="color" disabled={!canEdit} className="h-9 w-full cursor-pointer rounded border border-[#d3bb73]/20 bg-transparent"
            value={spec.color} onChange={(e) => set({ color: e.target.value.toLowerCase() })} />
        </label>
        {personHasAccent(spec.role) && (
          <label className="block">
            <span className={label}>{spec.role === 'drummer' ? 'Kotły' : 'Korpus'}</span>
            <input type="color" disabled={!canEdit} className="h-9 w-full cursor-pointer rounded border border-[#d3bb73]/20 bg-transparent"
              value={spec.accent} onChange={(e) => set({ accent: e.target.value.toLowerCase() })} />
          </label>
        )}
      </div>
    </div>
  );
}

/**
 * Scenografia (u523): element (B1, B2, B3, góra nad ekranem, dekor stojący, spadająca gwiazda — u558) i strona — łuk i nadruk
 * z projektu dla tej strony (gwiazda — ogon w lewo albo w prawo); kolor płyty (dekor stojący, u524 — kolor płyt i pasów), nadruk Art
 * Deco, grubość płyty; spadająca gwiazda — karty z magazynu na liście sprzętu. Nazwa nadana z elementu idzie za zmianą, własna zostaje.
 */
function SceneryPanel({ item, canEdit, onChange, cards, onCards, nameOf }: {
  item: SceneItem; canEdit: boolean; onChange: (patch: Partial<SceneItem>) => void; cards: FallingStarCards | null;
  onCards: () => Promise<FallingStarCards>; nameOf: (equipmentId: string) => string | null;
}) {
  const spec = sceneryOf(item);
  const T = SCENERY.thickness;
  const star = spec.piece === FALLING_STAR_PIECE;
  // Spadająca gwiazda: karty z magazynu (do „Policz z magazynu” przy elemencie bez kart, np. z kopii).
  useEffect(() => {
    if (star && !cards) void onCards();
  }, [star, cards, onCards]);
  const named = item.name === sceneryLabel(spec.piece, spec.side);
  const set = (patch: Record<string, SceneParamValue | null>, name?: string) => {
    const params = { ...item.params };
    for (const [key, value] of Object.entries(patch)) {
      if (value === null) delete params[key];
      else params[key] = value;
    }
    onChange(name ? { params, name } : { params });
  };
  // Inny element — kolory z projektu (własny kolor zostaje przy zmianie strony); element bez stron — bez strony; spadająca gwiazda —
  // karty z magazynu (inny element — bez kart gwiazdy).
  const choose = (piece: SceneryPiece, side: ScenerySide) => {
    const sided = sceneryInfo(piece).sided;
    const cardsPatch: Record<string, SceneParamValue | null> = piece === spec.piece ? {}
      : piece === FALLING_STAR_PIECE ? fallingStarCardPatch({}, cards) : Object.fromEntries(FALLING_STAR_CARD_KEYS.map((key) => [key, null]));
    set({ piece, side: sided ? side : null, ...(piece !== spec.piece ? { color: null, accent: null } : {}), ...cardsPatch },
      named ? sceneryLabel(piece, sided ? side : 'left') : undefined);
  };
  const info = sceneryInfo(spec.piece);
  const stand = spec.piece === 'gatsby-stand';
  const f = sceneryFootprint(spec);
  const cm = (v: number) => plNumber(v * 100, 2);
  const thickness = sceneryThicknessDefault(spec.piece);
  // Karty spadającej gwiazdy: cały dekor albo gwiazda, ogon i dwie podstawy; brakujące — z magazynu jednym kliknięciem.
  const setCard = typeof item.params.set_id === 'string' ? item.params.set_id : null;
  const parts = [['star_id', 'gwiazda'], ['tail_id', 'ogon'], ['base_id', 'podstawa × 2']] as const;
  const missing = star && !setCard ? parts.filter(([key]) => typeof item.params[key] !== 'string') : [];
  const patch = star ? fallingStarCardPatch(item.params, cards) : {};
  const counted = setCard ? `${nameOf(setCard) ?? 'cały dekor'} × 1`
    : parts.filter(([key]) => typeof item.params[key] === 'string').map(([, text]) => text).join(', ');
  return (
    <div className="space-y-2 rounded-lg bg-[#0f1119]/50 p-2">
      <div className="grid grid-cols-2 gap-2">
        <label className="block">
          <span className={label}>Element</span>
          <select className={inputClass} disabled={!canEdit} value={spec.piece} onChange={(e) => choose(e.target.value as SceneryPiece, spec.side)}>
            {SCENERY_PIECES.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
          </select>
        </label>
        {info.sided && (
          <label className="block">
            <span className={label}>Strona</span>
            <select className={inputClass} disabled={!canEdit} value={spec.side} onChange={(e) => choose(spec.piece, e.target.value as ScenerySide)}>
              {SCENERY_SIDES.map((s) => <option key={s.value} value={s.value}>{scenerySideLabel(spec.piece, s.value)}</option>)}
            </select>
          </label>
        )}
        <label className="block">
          <span className={label}>{stand || star ? 'Kolor płyt' : 'Kolor płyty'}</span>
          <input type="color" disabled={!canEdit} className="h-9 w-full cursor-pointer rounded border border-[#d3bb73]/20 bg-transparent"
            value={spec.color} onChange={(e) => set({ color: e.target.value.toLowerCase() === info.color ? null : e.target.value.toLowerCase() })} />
        </label>
        {stand && (
          <label className="block">
            <span className={label}>Kolor pasów</span>
            <input type="color" disabled={!canEdit} className="h-9 w-full cursor-pointer rounded border border-[#d3bb73]/20 bg-transparent"
              value={spec.accent}
              onChange={(e) => set({ accent: e.target.value.toLowerCase() === SCENERY.stand.accent ? null : e.target.value.toLowerCase() })} />
          </label>
        )}
        <RoomDimension text={star ? 'Grubość płyt' : 'Grubość płyty'} unit="cm" value={Math.round(spec.thickness * 10000) / 100} min={Math.round(T.min * 10000) / 100} max={Math.round(T.max * 10000) / 100} disabled={!canEdit}
          onCommit={(v) => set({ thickness: Math.abs(v / 100 - thickness) < 1e-9 ? null : Math.round(v * 100) / 10000 })} />
      </div>
      {info.printed && (
        <label className="flex items-center gap-2 text-xs text-[#e5e4e2]/80">
          <input type="checkbox" disabled={!canEdit} checked={spec.print} onChange={(e) => set({ print: e.target.checked ? null : false })} />
          Nadruk Art Deco z projektu
        </label>
      )}
      <p className="text-xs text-[#e5e4e2]/60">
        {spec.top ? `${cm(spec.w)} × ${cm(spec.h)} cm (przy końcu ${cm(SCENERY.top.low)} cm)`
          : stand || star ? `${cm(f.y1 - f.y0)} × ${cm(spec.h)} cm, głębokość ${cm(f.x1 - f.x0)} cm` : `${cm(spec.w)} × ${cm(spec.h)} cm`}
      </p>
      {star && counted && <p className="text-xs text-[#e5e4e2]/60">Na liście sprzętu: {counted}</p>}
      {missing.length > 0 && (
        <p className="text-xs text-amber-300">
          {missing.map(([, text]) => text).join(', ').replace(/^./, (c) => c.toUpperCase())} — poza listą sprzętu
          {cards ? (Object.keys(patch).length ? '.' : ' (brak karty w magazynie).') : ' (wczytuję magazyn…)'}
          {Object.keys(patch).length > 0 && canEdit && (
            <button type="button" className="ml-1 text-[#d3bb73] hover:underline" onClick={() => set(patch)}>Policz z magazynu</button>
          )}
        </p>
      )}
    </div>
  );
}

/** Karty statywu plakatu (u557), których jeszcze nie ma w parametrach: płyta, sztyca TLS P 431, przedłużka — z magazynu. */
function bannerCardPatch(params: SceneItem['params'], cards: StandCards | null): Record<string, string> {
  const out: Record<string, string> = {};
  const found: [string, SceneCatalogItem | undefined][] = [['stand_base_id', cards?.plate], ['stand_pole_id', cards?.tls], ['stand_ext_id', cards?.ext]];
  for (const [key, card] of found) if (card && typeof params[key] !== 'string') out[key] = card.equipmentId;
  return out;
}

/**
 * Plakat (u557): mocowanie (na statywach Gravity albo podwieszony), statyw z lewej i z prawej (patrząc na front; bez statywu — wspólny
 * z sąsiednim plakatem), sztyca TLS P 431 i zakres górnej krawędzi na statywach, dół plakatu (leży na podłodze), karty statywu
 * na liście sprzętu. Format — pola wyżej, grafika — jak na ekranie (przeciągnięcie pliku na plakat).
 */
function BannerPanel({ item, cards, support, canEdit, onChange }: {
  item: SceneItem; cards: StandCards | null; support: number; canEdit: boolean; onChange: (patch: Partial<SceneItem>) => void;
}) {
  const spec = bannerOf(item);
  const set = (patch: Record<string, SceneParamValue | null>, extra: Partial<SceneItem> = {}) => {
    const params = { ...item.params };
    for (const [key, value] of Object.entries(patch)) {
      if (value === null) delete params[key];
      else params[key] = value;
    }
    onChange({ ...extra, params });
  };
  const stands = bannerStands(spec).length;
  const range = bannerStandRange(support);
  const pole = bannerPoleLength(item.z, support);
  const P = STAND_POLES.tls;
  const bottom = Math.round((item.z - spec.height) * 1000) / 1000;
  const missing = stands ? (['stand_base_id', 'stand_pole_id', 'stand_ext_id'] as const).filter((key) => typeof item.params[key] !== 'string') : [];
  const names = { stand_base_id: 'płyta', stand_pole_id: 'sztyca', stand_ext_id: 'przedłużka' };
  const patch = bannerCardPatch(item.params, cards);
  const ready = missing.filter((key) => patch[key]);
  const what = missing.map((key) => names[key]).join(', ');
  return (
    <div className="space-y-2 rounded-lg bg-[#0f1119]/50 p-2">
      <label className="block">
        <span className={label}>Mocowanie</span>
        <select className={inputClass} disabled={!canEdit} value={spec.mount}
          onChange={(e) => {
            const mount = e.target.value as BannerMount;
            // Na statywy — górna krawędź w zasięgu sztycy, karty statywu z magazynu.
            const z = mount === 'stands' ? Math.round(Math.min(range.max, Math.max(range.min, item.z)) * 1000) / 1000 : item.z;
            set({ mount, ...(mount === 'stands' ? patch : {}) }, z !== item.z ? { z } : {});
          }}>
          {BANNER_MOUNTS.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
        </select>
      </label>
      {spec.mount === 'stands' && (
        <>
          <div className="flex gap-4">
            {(['left', 'right'] as const).map((side) => (
              <label key={side} className="flex items-center gap-2 text-xs text-[#e5e4e2]/80">
                <input type="checkbox" disabled={!canEdit} checked={spec[side]}
                  onChange={(e) => set({ [side === 'left' ? 'stand_left' : 'stand_right']: e.target.checked ? null : false })} />
                Statyw z {side === 'left' ? 'lewej' : 'prawej'}
              </label>
            ))}
          </div>
          {stands > 0 && (
            <p className="text-xs text-[#e5e4e2]/60">
              Gravity WB, TLS P 431 {metres(pole)}, przedłużka 50 cm, obejma 35 mm · górna krawędź {metresShort(range.min)}–{metres(range.max)}
              {support > 0 ? ` · na podwyższeniu ${metres(support)}` : ''}
            </p>
          )}
          {stands > 0 && (pole < P.min - 1e-6 || pole > P.max + 1e-6) && (
            <p className="text-xs text-amber-300">Sztyca TLS P 431 nie ustawi tej wysokości ({metresShort(P.min)}–{metres(P.max)} nad płytą).</p>
          )}
          {missing.length > 0 && (
            <p className="text-xs text-amber-300">
              {what.charAt(0).toUpperCase() + what.slice(1)} — poza listą sprzętu{cards ? (ready.length ? '.' : ' (brak karty w magazynie).') : ' (wczytuję magazyn…)'}
              {ready.length > 0 && canEdit && (
                <button type="button" className="ml-1 text-[#d3bb73] hover:underline" onClick={() => set(patch)}>Policz z magazynu</button>
              )}
            </p>
          )}
        </>
      )}
      <p className={`text-xs ${bottom < 0 ? 'text-amber-300' : 'text-[#e5e4e2]/60'}`}>
        {bottom < 0 ? `Dół plakatu leży na podłodze (${Math.round(-bottom * 100)} cm)` : `Dół plakatu na ${metres(bottom)}`}
      </p>
    </div>
  );
}

/** Liczba z przecinkiem (cale, centymetry) do opisów w panelu. */
const plNumber = (value: number, digits = 1) => (Math.round(value * 10 ** digits) / 10 ** digits).toLocaleString('pl-PL');

/**
 * Telewizor (u460): karta z magazynu albo spoza magazynu (przekątna), ustawienie (stojak, nóżki, ściana, od u578 kratownica), stojak
 * z magazynu (North Bayou AVA1500-60-1P albo Neomounts PLASMA-M1950E — liczony do listy sprzętu), wysokość środka ekranu (na
 * kratownicy — pod rurą) i pochył (u578).
 */
function TvPanel({ item, entry, canEdit, onChange, onEquipment, stands, floor }: {
  item: SceneItem; entry: SceneCatalogItem | null; canEdit: boolean; onChange: (patch: Partial<SceneItem>) => void; onEquipment: () => void;
  stands: TvStandCards | null;
  /** Podłoże pod telewizorem (`surfaceTop`) — tu staje zdjęty z kratownicy. */
  floor: number;
}) {
  const spec = tvOf(item, entry?.catalog ?? null);
  const own = entry ? tvCardInches(entry.catalog, tvLibrary(entry.catalog)) : null;
  const S = TV_STANDS[spec.stand];
  const card = stands?.[spec.stand] ?? null;
  // Na stojaku (u467) — dowolna wysokość: od najniżej opuszczonej belki uchwytu do 5 m.
  const range: [number, number] = spec.mount === 'stand' ? tvStandRange(S) : [TV.height.min, TV.height.max];
  const set = (patch: Record<string, SceneParamValue | null>, name?: string) => {
    const params = { ...item.params };
    for (const [key, value] of Object.entries(patch)) {
      if (value === null) delete params[key];
      else params[key] = value;
    }
    onChange(name ? { params, name } : { params });
  };
  const setDiagonal = (value: number) => {
    if (!Number.isFinite(value)) return;
    const inches = Math.min(TV.inches.max, Math.max(TV.inches.min, Math.round(value * 10) / 10));
    // Nazwa nadana z przekątnej („Telewizor 65"”) idzie za przekątną; własna nazwa zostaje.
    set({ diagonal: inches }, item.name === tvName(spec.inches) ? tvName(inches) : undefined);
  };
  // Środek ekranu nad podłogą sali — przy przejściu na kratownicę i z niej zostaje na tej samej wysokości (u578): uchwyt wyżej
  // o środek ekranu pod rurą, telewizor zdjęty z kratownicy staje na podłożu pod nim.
  const screenAt = item.z + spec.center;
  const setMount = (mount: TvMount) => {
    const params: Record<string, SceneParamValue> = { ...item.params, mount };
    if (mount === 'stand' && !tvStandCard({ kind: 'tv', params }) && card) params.stand_id = card.equipmentId;
    let z: number | null = null;
    if (mount === 'truss' && spec.mount !== 'truss') {
      z = screenAt + tvOf({ params }, entry?.catalog ?? null).drop - TRUSS.chord;
    } else if (mount !== 'truss' && spec.mount === 'truss') {
      z = floor;
      if (mount !== 'feet') params.height = Math.round(Math.min(TV.height.max, Math.max(TV.height.min, screenAt - floor)) * 1000) / 1000;
    }
    onChange(z === null ? { params } : { params, z: Math.round(Math.min(50, Math.max(-5, z)) * 1000) / 1000 });
  };
  const setStand = (stand: TvStandKey) => set({ stand, stand_id: stands?.[stand]?.equipmentId ?? null });
  return (
    <div className="space-y-2 rounded-lg bg-[#0f1119]/50 p-2">
      <div>
        <span className={label}>Telewizor z magazynu</span>
        <div className="flex items-center gap-2">
          <span className="flex-1 text-sm text-[#e5e4e2]">{entry ? entry.catalog.name : 'Spoza magazynu'}</span>
          {canEdit && <button type="button" className={secondaryButton} onClick={onEquipment}>{entry ? 'Zmień' : 'Wybierz'}</button>}
        </div>
      </div>
      {own === null && (
        <RoomDimension text="Przekątna" unit="cale" value={spec.inches} min={TV.inches.min} max={TV.inches.max} disabled={!canEdit} onCommit={setDiagonal} />
      )}
      <p className="text-xs text-[#e5e4e2]/50">
        {plNumber(spec.inches)}″ · ekran {plNumber(spec.sw * 100)} × {plNumber(spec.sh * 100)} cm
      </p>
      <label className="block">
        <span className={label}>Ustawienie</span>
        <select className={inputClass} disabled={!canEdit} value={spec.mount} onChange={(e) => setMount(e.target.value as TvMount)}>
          {TV_MOUNTS.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
        </select>
      </label>
      {spec.mount === 'stand' && (
        <div>
          <span className={label}>Stojak</span>
          <select className={inputClass} disabled={!canEdit} value={spec.stand} onChange={(e) => setStand(e.target.value as TvStandKey)}>
            {TV_STAND_KEYS.map((key) => (
              <option key={key} value={key}>{TV_STANDS[key].label} ({TV_STANDS[key].inches[0]}–{TV_STANDS[key].inches[1]}″)</option>
            ))}
          </select>
          {(spec.inches < S.inches[0] || spec.inches > S.inches[1]) && (
            <p className="mt-1 text-xs text-amber-300">Ten stojak jest na ekrany {S.inches[0]}–{S.inches[1]}″.</p>
          )}
          {canEdit && card && !tvStandCard(item) && (
            <button type="button" className="mt-1 text-xs text-[#d3bb73] hover:underline" onClick={() => set({ stand_id: card.equipmentId })}>
              Policz stojak z magazynu
            </button>
          )}
        </div>
      )}
      {(spec.mount === 'stand' || spec.mount === 'wall') && (
        <RoomDimension text="Środek ekranu nad podłożem" value={Math.round(spec.center * 1000) / 1000} min={range[0]} max={range[1]} disabled={!canEdit}
          onCommit={(v) => set({ height: v })} />
      )}
      {spec.mount === 'truss' && (
        <div>
          <RoomDimension text="Środek ekranu pod rurą" value={Math.round(spec.drop * 1000) / 1000} min={TV.truss.drop.min} max={TV.truss.drop.max}
            disabled={!canEdit} onCommit={(v) => set({ drop: v })} />
          <p className="mt-1 text-xs text-[#e5e4e2]/50">Środek ekranu na {plNumber(screenAt, 2)} m</p>
        </div>
      )}
      {spec.mount !== 'feet' && (
        <RoomDimension text="Pochył w dół (minus — w górę)" unit="°" value={spec.tilt} min={TV.tilt.min} max={TV.tilt.max} disabled={!canEdit}
          onCommit={(v) => set({ tilt: v === 0 ? null : v })} />
      )}
    </div>
  );
}

/** Rodzaje z kartą z wyszukiwania w magazynie (u452, u454, u460): początkowe szukanie; można też bez karty. */
const PICKER_QUERY: Partial<Record<SceneKind, string>> = { mirror_ball: 'kula disco', stanchion: 'kordon', tv: 'telewizor' };

function CatalogPicker({ kind, items, initialQuery = '', onPick, onClose, onPlain }: {
  kind: SceneKind; items: SceneCatalogItem[]; initialQuery?: string; onPick: (entry: SceneCatalogItem) => void; onClose: () => void;
  /** Rodzaj z kartą z wyszukiwania (u452: kula lustrzana, u454: słupki z kordonem, u460: telewizor) — także bez karty z magazynu. */
  onPlain?: () => void;
}) {
  const info = sceneKindInfo(kind);
  // Kula lustrzana (u452), słupki z kordonem (u454), telewizor (u460): karty z wyszukiwania w całym magazynie, tylko tego rodzaju.
  const only = kind === 'mirror_ball' ? (item: SceneCatalogItem) => isMirrorBallCard(item.catalog)
    : kind === 'stanchion' ? (item: SceneCatalogItem) => isStanchionCard(item.catalog)
      : kind === 'tv' ? (item: SceneCatalogItem) => isTvCard(item.catalog)
        // Meble i parawany (u471): karty mebli i parawanów z całego magazynu.
        : kind === 'furniture' ? (item: SceneCatalogItem) => furnitureCardType(item.catalog) !== null
          // Atrakcje (u477): stoły do gry, koło ruletki, fotolustro, ścianka dmuchana.
          : kind === 'attraction' ? (item: SceneCatalogItem) => attractionCardType(item.catalog) !== null : null;
  const searching = info.equipmentKind === 'any' || only !== null;
  const [query, setQuery] = useState(initialQuery);
  const [found, setFound] = useState<SceneCatalogItem[]>([]);
  const list = items.filter((item) => (only ? only(item) : info.equipmentKind === 'any' || item.kind === info.equipmentKind)
    && `${item.catalog.name} ${item.catalog.brand ?? ''} ${item.catalog.model ?? ''}`.toLowerCase().includes(query.toLowerCase()));
  useEffect(() => {
    if (!searching || query.trim().length < 2) { setFound([]); return; }
    const timer = setTimeout(() => {
      // Telewizor (u460) i meble (u471): także karty bez wymiarów — przekątna z nazwy karty, wymiary typowe albo z karty producenta.
      visualizationGet('equipment', { q: query, ...(kind === 'tv' || kind === 'furniture' || kind === 'attraction' ? { all: '1' } : {}) }).then((data) => setFound(data.items || [])).catch(() => setFound([]));
    }, 300);
    return () => clearTimeout(timer);
  }, [query, searching, kind]);
  const rows = [...list, ...found.filter((f) => (!only || only(f)) && !list.some((l) => l.equipmentId === f.equipmentId))];
  return (
    <Modal open onClose={onClose} title={`${info.label} — sprzęt`}>
      <div className="space-y-3">
        <div className="relative">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-[#e5e4e2]/40" />
          <input autoFocus className={`${inputClass} pl-9`} placeholder="Szukaj w magazynie…" value={query} onChange={(e) => setQuery(e.target.value)} />
        </div>
        <div className="max-h-[50vh] space-y-1 overflow-y-auto">
          {rows.map((item) => (
            <button key={item.equipmentId} type="button" onClick={() => onPick(item)}
              className="flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left text-sm text-[#e5e4e2] hover:bg-[#d3bb73]/10">
              <span>{item.catalog.name}{item.fallback ? <span className="ml-2 text-xs text-amber-300">bez wpisu „Wizualizacja”</span> : null}</span>
              <span className="shrink-0 text-xs text-[#e5e4e2]/50">{item.catalog.quantity_owned ?? '?'} szt.</span>
            </button>
          ))}
          {!rows.length && (
            <p className="px-3 py-6 text-center text-sm text-[#e5e4e2]/60">
              {searching ? 'Wpisz co najmniej 2 litery nazwy sprzętu.' : `Brak sprzętu tego rodzaju w katalogu wizualizatora — dodaj wpis „Wizualizacja” na karcie sprzętu.`}
            </p>
          )}
        </div>
        {onPlain && (
          <button type="button" className={secondaryButton} onClick={onPlain}>Bez karty z magazynu</button>
        )}
      </div>
    </Modal>
  );
}

// MARK: Rozstawianie stołów

export interface TableSpec {
  shape: 'round' | 'rect';
  count: number;
  perRow: number;
  diameter: number;
  seats: number;
  length: number;
  width: number;
  seatsPerSide: number;
  sides: number;
  gap: number;
}

function TablesDialog({ passage, onClose, onAdd }: { passage: number; onClose: () => void; onAdd: (spec: TableSpec) => void }) {
  const [spec, setSpec] = useState<TableSpec>({
    shape: 'round', count: 10, perRow: 4, diameter: 1.8, seats: 10, length: 1.8, width: 0.8, seatsPerSide: 3, sides: 2, gap: passage,
  });
  const field = (text: string, key: keyof Omit<TableSpec, 'shape'>, step: number, min: number, max: number) => (
    <label className="block">
      <span className={label}>{text}</span>
      <input type="number" className={inputClass} value={spec[key]} step={step} min={min} max={max}
        onChange={(e) => { const v = Number(e.target.value); setSpec((c) => ({ ...c, [key]: Math.min(max, Math.max(min, Number.isFinite(v) ? v : min)) })); }} />
    </label>
  );
  const round = spec.shape === 'round';
  return (
    <Modal open onClose={onClose} title="Rozstaw stoły">
      <div className="space-y-3">
        <div className="flex gap-2">
          {(['round', 'rect'] as const).map((shape) => (
            <button key={shape} type="button" onClick={() => setSpec((c) => ({ ...c, shape }))}
              className={spec.shape === shape ? primaryButton : secondaryButton}>{shape === 'round' ? 'Okrągłe' : 'Prostokątne'}</button>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-3">
          {field('Liczba stołów', 'count', 1, 1, 100)}
          {field('W rzędzie', 'perRow', 1, 1, 20)}
          {round ? field('Średnica [m]', 'diameter', 0.1, 0.6, 3) : field('Długość [m]', 'length', 0.1, 0.6, 6)}
          {round ? field('Miejsca przy stole', 'seats', 1, 0, 16) : field('Szerokość [m]', 'width', 0.1, 0.5, 2)}
          {!round && field('Miejsca z boku', 'seatsPerSide', 1, 0, 12)}
          {!round && field('Strony z krzesłami', 'sides', 1, 0, 2)}
          {field('Przejście między stołami [m]', 'gap', 0.05, CLEARANCE_LIMITS.min, 5)}
        </div>
        <p className="text-xs text-[#e5e4e2]/60">
          Przejście za oparciami krzeseł — jak pierścienie „Przejścia” (w sali {metres(passage)}). Inne niż w sali zostaje własnym przejściem tych stołów.
        </p>
        <p className="text-xs text-[#e5e4e2]/60">Stoły pojawią się w środku widoku — potem przesuniesz je pojedynczo. Krzesła w rzędach (konferencja, teatr) — „Krzesła w rzędach” w palecie.</p>
        <div className="flex justify-end gap-2">
          <button type="button" className={secondaryButton} onClick={onClose}>Anuluj</button>
          <button type="button" className={primaryButton} onClick={() => onAdd(spec)}><Plus className="h-4 w-4" />Dodaj stoły</button>
        </div>
      </div>
    </Modal>
  );
}

// MARK: Oferta / event

function LinkDialog({ mode, onClose, onOffer, onEvent }: {
  mode: 'offer' | 'event' | 'send'; onClose: () => void; onOffer: (offer: OfferLink) => void; onEvent: (event: EventLink) => void;
}) {
  const [query, setQuery] = useState('');
  const [offers, setOffers] = useState<OfferLink[]>([]);
  const [events, setEvents] = useState<EventLink[]>([]);
  useEffect(() => {
    const timer = setTimeout(() => {
      visualizationGet('links', { q: query }).then((data) => { setOffers(data.offers || []); setEvents(data.events || []); }).catch(() => undefined);
    }, 250);
    return () => clearTimeout(timer);
  }, [query]);
  const title = mode === 'offer' ? 'Przypnij do oferty' : mode === 'event' ? 'Przypnij do eventu' : 'Wyślij do magazynu — wybierz event';
  return (
    <Modal open onClose={onClose} title={title}>
      <div className="space-y-3">
        <input autoFocus className={inputClass} placeholder={mode === 'offer' ? 'Numer albo tytuł oferty…' : 'Nazwa eventu…'} value={query} onChange={(e) => setQuery(e.target.value)} />
        <div className="max-h-[50vh] space-y-1 overflow-y-auto">
          {mode === 'offer'
            ? offers.map((offer) => (
              <button key={offer.id} type="button" onClick={() => onOffer(offer)} className="block w-full rounded-lg px-3 py-2 text-left text-sm text-[#e5e4e2] hover:bg-[#d3bb73]/10">{offerLabel(offer)}</button>
            ))
            : events.map((event) => (
              <button key={event.id} type="button" onClick={() => onEvent(event)} className="block w-full rounded-lg px-3 py-2 text-left text-sm text-[#e5e4e2] hover:bg-[#d3bb73]/10">{eventLabel(event)}</button>
            ))}
        </div>
      </div>
    </Modal>
  );
}
