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
  buttons: Array<{ id: string; index: number; label: string; color: string; mode: string; cueName: string | null }>;
}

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
