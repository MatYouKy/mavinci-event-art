/** Ekrany TV (u564) — wspólne dla serwera, CRM i strony `/ekran`. */
export type ScreenMode = 'idle' | 'whiteboard' | 'weekly';
export const SCREEN_TOPIC = (liveKey: string) => `screen-live:${liveKey}`;
export const SCREEN_STORAGE_KEY = 'mavinci-screen';

/** Ustawienia ekranu (administrator): przewijanie list weekly (czas przesunięcia i postoju, sekundy) i motyw ekranu. */
export type ScreenSettings = { scrollTransition: number; scrollPause: number; theme: 'dark' | 'light' };
export const SCREEN_SETTINGS_DEFAULT: ScreenSettings = { scrollTransition: 0.6, scrollPause: 1.5, theme: 'dark' };

/** Ustawienia z bazy/formularza → bezpieczne wartości (przejście 0,1–5 s, postój 0–60 s). */
export function screenSettings(raw: unknown): ScreenSettings {
  const value = raw && typeof raw === 'object' ? raw as Record<string, unknown> : {};
  const num = (input: unknown, fallback: number, min: number, max: number) => {
    const parsed = Number(input);
    return Number.isFinite(parsed) ? Math.min(max, Math.max(min, Math.round(parsed * 10) / 10)) : fallback;
  };
  return {
    scrollTransition: num(value.scrollTransition, SCREEN_SETTINGS_DEFAULT.scrollTransition, 0.1, 5),
    scrollPause: num(value.scrollPause, SCREEN_SETTINGS_DEFAULT.scrollPause, 0, 60),
    theme: value.theme === 'light' ? 'light' : 'dark',
  };
}

export type ScreenSummary = {
  id: string;
  name: string;
  mode: ScreenMode;
  boardId: string | null;
  boardTitle: string | null;
  week: string | null;
  liveKey: string;
  lastSeenAt: string | null;
  online: boolean;
  /** Ostatni adres sieci, z którego ekran się odezwał. */
  lastIp: string | null;
  settings: ScreenSettings;
};

/** Ekran „w sieci”, gdy odezwał się w ciągu ostatnich 2 minut (sprawdza stan co ~10 s). */
export const screenOnline = (lastSeenAt: string | null, now = Date.now()) => Boolean(lastSeenAt && now - Date.parse(lastSeenAt) < 120_000);
