/** Stan publikowany przez Mavinci LIVE (quizgame/src/link/visionLink.ts i cameraLink.ts). */

export interface VisionLinkSource {
  id: string;
  name: string;
  kind: string;
  kindLabel: string;
  slide: number | null;
  slideCount: number | null;
  audio: boolean;
}

export type VisionTransitionType = 'cut' | 'fade' | 'dissolve' | 'fade-black';

export interface VisionLinkState {
  sources: VisionLinkSource[];
  previewSourceId: string | null;
  programSourceId: string | null;
  programSlide: number | null;
  programSlideCount: number | null;
  transition: { type: VisionTransitionType; durationMs: number };
  audio: { muted: boolean; masterGain: number };
  outputActive: boolean;
  updatedAt: number;
}

export interface CameraLinkState {
  bridge: {
    connected: boolean;
    ready: boolean;
    cameraControl: boolean;
    firmwareVersion: string | null;
    lastError: string | null;
  };
  bridgeEnabled: boolean;
  mappings: Array<{ id: string; enabled: boolean; label: string; vmixInput: number; cameraId: number }>;
}

export const VISION_TRANSITIONS: Array<{ id: VisionTransitionType; label: string }> = [
  { id: 'cut', label: 'Cięcie' },
  { id: 'fade', label: 'Przenikanie' },
  { id: 'dissolve', label: 'Rozmycie' },
  { id: 'fade-black', label: 'Przez czerń' },
];

/** Blackmagic SDI Camera Control – te same numery co w quizgame/src/lightMagic/blackmagicCameraControl.ts. */
export interface CameraCommand {
  cameraId: number;
  category: number;
  parameter: number;
  dataType: 0 | 1 | 2 | 3 | 128;
  operation?: number;
  values?: number[];
}

export const cameraCommands = {
  iris: (cameraId: number, value: number): CameraCommand => ({ cameraId, category: 0, parameter: 3, dataType: 128, values: [value] }),
  focus: (cameraId: number, value: number): CameraCommand => ({ cameraId, category: 0, parameter: 0, dataType: 128, values: [value] }),
  zoom: (cameraId: number, value: number): CameraCommand => ({ cameraId, category: 0, parameter: 8, dataType: 128, values: [value] }),
  autoFocus: (cameraId: number): CameraCommand => ({ cameraId, category: 0, parameter: 1, dataType: 0 }),
  autoIris: (cameraId: number): CameraCommand => ({ cameraId, category: 0, parameter: 5, dataType: 0 }),
  gain: (cameraId: number, db: number): CameraCommand => ({ cameraId, category: 1, parameter: 13, dataType: 1, values: [db] }),
  shutter: (cameraId: number, oneOver: number): CameraCommand => ({ cameraId, category: 1, parameter: 12, dataType: 3, values: [oneOver] }),
  whiteBalance: (cameraId: number, kelvin: number, tint: number): CameraCommand => ({ cameraId, category: 1, parameter: 2, dataType: 2, values: [kelvin, tint] }),
  autoWhiteBalance: (cameraId: number): CameraCommand => ({ cameraId, category: 1, parameter: 3, dataType: 0 }),
  colorBars: (cameraId: number, seconds: number): CameraCommand => ({ cameraId, category: 4, parameter: 4, dataType: 1, values: [seconds] }),
  tallyBrightness: (cameraId: number, value: number): CameraCommand => ({ cameraId, category: 5, parameter: 0, dataType: 128, values: [value] }),
  contrast: (cameraId: number, value: number): CameraCommand => ({ cameraId, category: 8, parameter: 4, dataType: 128, values: [0.5, value] }),
  saturation: (cameraId: number, value: number): CameraCommand => ({ cameraId, category: 8, parameter: 6, dataType: 128, values: [0, value] }),
  resetColor: (cameraId: number): CameraCommand => ({ cameraId, category: 8, parameter: 7, dataType: 0 }),
};

export const GAIN_OPTIONS = [-12, -6, 0, 6, 12, 18, 24, 30, 36];
export const SHUTTER_OPTIONS = [25, 30, 50, 60, 100, 120, 250, 500];
export const WB_PRESETS = [3200, 4300, 5600, 6500];

/** Stan vMix publikowany przez Mavinci LIVE (quizgame/src/link/vmixLink.ts). */
export interface VmixLinkState {
  connected: boolean;
  error: string | null;
  version: string | null;
  inputs: Array<{ key: string; number: number; title: string; type: string }>;
  active: number | null;
  preview: number | null;
  fadeToBlack: boolean;
  recording: boolean;
  streaming: boolean;
  transitions: Array<{ number: number; effect: string; duration: number }>;
  thumbnails: boolean;
}

export const VMIX_EFFECTS: Array<{ id: string; label: string }> = [
  { id: 'Fade', label: 'Fade' },
  { id: 'Merge', label: 'Merge' },
  { id: 'Wipe', label: 'Wipe' },
  { id: 'Zoom', label: 'Zoom' },
  { id: 'Slide', label: 'Slide' },
  { id: 'CrossZoom', label: 'Cross Zoom' },
];

/** Światło (quizgame/src/link/lightsLink.ts). */
export interface LightsLinkState {
  connected: boolean;
  address: string;
  armed: boolean;
  error: string | null;
  currentCueName: string | null;
  activeExecutorId: string | null;
  pressedExecutorIds: string[];
  intensity: number;
  speed: number;
  buttons: Array<{
    id: string; index: number; label: string; color: string; mode: string; cueName: string | null;
    /** Nowsza wersja komputera: jak w „EXEC na ekran”. */
    subtitle?: string; configured?: boolean; momentary?: boolean; active?: boolean;
  }>;
  execLayout?: 'easy' | 'full';
  currentCueId?: number;
  tempo?: number;
  faders?: Array<LightsLinkFader | null>;
  master?: LightsLinkFader | null;
  sceneButtons?: LightsLinkAux[];
  trackButtons?: Array<LightsLinkAux | null>;
  shiftButton?: { id: string; label: string } | null;
  fading?: Record<string, 'in' | 'out'>;
  /** Bank i kolor Position jak na Control One (nowsze wersje komputera). */
  one?: { page: number; color: number | null };
  colors?: Array<{ index: number; label: string; css: string | null }>;
  /** W konfiguracji jest wytwornica dymu (przycisk FOG). */
  fog?: boolean;
  /** Hazer (Light Desk → Dym): wł./wył., moc i wentylator 0–100. */
  haze?: { on: boolean; output: number; fan: number } | null;
  quiz?: { active: boolean; quizName: string; categoryName: string; slideNumber: number; totalSlides: number; questionNumber: number; totalQuestions: number; slideLabel: string } | null;
}

export interface LightsLinkFader { id: string; label: string; scope: string; value: number; externalChanged: boolean }

export interface LightsLinkAux { id: string; label: string; action: string; shiftAction: string; assigned: boolean; shiftAssigned: boolean }

/** Teleturnieje: strona otwarta na komputerze i kontekst quizu. */
export interface ShowsLinkState {
  route: string;
  quiz: {
    active: boolean;
    quizName: string;
    categoryName: string;
    phase: string;
    step: string | null;
    slideKind: string;
    slideLabel: string;
    slideNumber: number;
    totalSlides: number;
    questionNumber: number;
    totalQuestions: number;
  } | null;
}

export const EXEC_COLORS: Record<string, string> = {
  cyan: '#22d3ee',
  blue: '#3b82f6',
  amber: '#f59e0b',
  magenta: '#d946ef',
  green: '#22c55e',
  red: '#ef4444',
};

/** Quiz — panel prowadzącego (quizgame/src/link/quizLink.ts, temat „quiz”). */
export interface QuizLinkState {
  active: boolean;
  quizName?: string;
  phase?: string;
  phaseLabel?: string;
  categoryName?: string;
  categoryNumber?: number;
  totalCategories?: number;
  slideNumber?: number;
  totalSlides?: number;
  questionNumber?: number;
  totalQuestions?: number;
  slideKind?: string;
  slideTitle?: string;
  stepLabel?: string | null;
  nextStep?: { pilot: string; label: string; then?: string } | null;
  question?: {
    type: string;
    typeLabel: string;
    text: string;
    answers: string[];
    correct: string | null;
    hostNote: string | null;
    answered: number;
    expected: number;
    missing: string[];
    ftpBuzzer: string | null;
    revealed: boolean;
  } | null;
  timer?: { left: number; running: boolean } | null;
  revealLock?: { timeLeft: number; answered: number; expected: number } | null;
  /** Trwa zbieranie odpowiedzi (nowsze wersje komputera). */
  listening?: boolean;
  declaration?: {
    name: string; index: number; total: number; members: string[]; unassigned: number;
    /** Nowsze wersje komputera: pełna deklaracja jak w panelu prowadzącego. */
    isLast?: boolean;
    tables?: Array<{ index: number; name: string; defaultName: string; customName: string; active: boolean; members: QuizLinkPilot[] }>;
    unassignedPilots?: QuizLinkPilot[];
  } | null;
  /** Stoliki quizu — nazwy można zmieniać przez cały quiz (akcja `table-rename`). */
  tables?: Array<{ index: number; name: string; defaultName: string; customName: string; members: number }> | null;
  ranking?: Array<{ rank: number; name: string; score: number }>;
  teams?: Array<{ rank: number; name: string; score: number }>;
  language?: string | null;
  notice?: string | null;
  emergency?: boolean;
  canUndo?: boolean;
}

export interface QuizLinkPilot { playerId: string; pilotId: number | null; label: string }

export type QuizMasterButton = 'OK' | 'START' | 'STOP' | 'VIEW' | 'STATISTIC' | 'F1' | 'F2' | 'PREV' | 'POWER';

/** Familiada — panel prowadzącego (quizgame/src/link/familiadaLink.ts, temat „familiada”). */
export type FamiliadaTeamId = 'red' | 'blue';

export interface FamiliadaLinkTeam {
  id: FamiliadaTeamId;
  name: string;
  score: number;
  losses: number;
  status: string | null;
  active: boolean;
  buzzed: boolean;
  faceoff: boolean;
  canGiveChance: boolean;
  showBigMiss: boolean;
  canBigMiss: boolean;
  bigMissUsed: boolean;
  canMiss: boolean;
  canAward: boolean;
  awarded: boolean;
}

export interface FamiliadaLinkState {
  active: boolean;
  phase?: 'welcome' | 'intro' | 'game' | 'finish';
  showTitle?: string;
  gameName?: string | null;
  introSecondsLeft?: number;
  startBlocker?: string | null;
  roundNumber?: number;
  totalRounds?: number;
  question?: string;
  multiplier?: number;
  roundScore?: number;
  stage?: { code: string; title: string; hint: string };
  options?: Array<{ id: string; number: number; text: string; points: number; revealed: boolean }>;
  canChooseAnswer?: boolean;
  canNextFaceoff?: boolean;
  next?: { action: 'next-round' | 'finish'; label: string; enabled: boolean } | null;
  teams?: { red: FamiliadaLinkTeam; blue: FamiliadaLinkTeam };
  winner?: FamiliadaTeamId | null;
}
