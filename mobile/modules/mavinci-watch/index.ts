import { requireOptionalNativeModule } from 'expo-modules-core';

/*
 * Mavinci na Apple Watch (u362) — moduł natywny `ios/MavinciWatchModule.swift` (pod `MavinciWatchBridge`, WatchConnectivity).
 * Na Androidzie i w wersji aplikacji sprzed aplikacji na zegarek (aktualizacja OTA bez nowego buildu) modułu nie ma: `null`.
 * Używaj przez `src/lib/watchLink.ts`.
 */

export type MavinciWatchStatus = {
  /** iPhone z WatchConnectivity (na iPadzie — `false`). */
  supported: boolean;
  /** Sparowany Apple Watch. */
  paired: boolean;
  /** Mavinci zainstalowane na zegarku. */
  installed: boolean;
  /** Aplikacja na zegarku otwarta i w zasięgu. */
  reachable: boolean;
  /** Zegarek dostał klucz (ostatni kontekst wysłany z tego iPhone'a). */
  linked: boolean;
  keyId?: string | null;
  /** Pracownik, którego klucz ma zegarek. */
  employeeId?: string | null;
  /** Zegarek dostał też sesję do odczytu eventów i spotkań (u365). */
  hasSession: boolean;
  /** Zegarek prosi o nowy klucz (odrzucony albo brak). */
  needsKey: boolean;
};

export type MavinciWatchLink = {
  key: string;
  keyId: string;
  employeeId: string;
  origin: string;
  name: string;
  /** JSON osobnej sesji zegarka (`/bridge/native/v1/device-session`). */
  session: string;
  /** JSON `{ url, publicKey, native, crm }` — Supabase Auth do odświeżania sesji i serwer CRM. */
  connection: string;
};

export type MavinciWatchNative = {
  status(): Promise<MavinciWatchStatus>;
  /** Klucz dla zegarka (kontekst aplikacji WatchConnectivity). Błąd: brak zegarka albo Mavinci na zegarku. */
  link(payload: MavinciWatchLink): Promise<void>;
  /** Odłączenie — zegarek usuwa klucz. */
  unlink(): Promise<void>;
};

export const MavinciWatch = requireOptionalNativeModule<MavinciWatchNative>('MavinciWatch');
