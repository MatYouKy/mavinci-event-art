/** Ekrany TV (u564) — wspólne dla serwera, CRM i strony `/ekran`. */
export type ScreenMode = 'idle' | 'whiteboard' | 'weekly';
export const SCREEN_TOPIC = (liveKey: string) => `screen-live:${liveKey}`;
export const SCREEN_STORAGE_KEY = 'mavinci-screen';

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
};

/** Ekran „w sieci”, gdy odezwał się w ciągu ostatnich 2 minut (sprawdza stan co ~10 s). */
export const screenOnline = (lastSeenAt: string | null, now = Date.now()) => Boolean(lastSeenAt && now - Date.parse(lastSeenAt) < 120_000);
