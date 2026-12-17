import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useState } from 'react';
import { Platform } from 'react-native';

/**
 * Mavinci Link – klient tabletu/telefonu dla Mavinci LIVE (Electron).
 * Ten sam protokół co między dwoma komputerami (quizgame/electron/Link/mavinci-link.ts):
 * WebSocket ws://<komputer>:8790/link, parowanie 6-cyfrowym kodem, potem token.
 *   → {t:'hello', v:1, id, name, kind:'tablet', code?|token?}
 *   ← {t:'welcome', id, name, token} | {t:'denied', reason}
 *   → {t:'cmd', rid, topic, action, payload}   ← {t:'res', rid, ok, result?, error?}
 *   ← {t:'state', topic, data}
 */

export const LINK_PORT = 8790;
const STORAGE_KEY = 'mavinciLink.v1';
const COMMAND_TIMEOUT_MS = 6000;

export interface LinkComputer {
  id: string;
  name: string;
  host: string;
  port: number;
  token?: string;
}

export type LinkConnectionState = 'idle' | 'connecting' | 'connected' | 'needs-code' | 'denied' | 'error' | 'closed';

export interface LinkSnapshot {
  state: LinkConnectionState;
  computer: LinkComputer | null;
  error: string | null;
  saved: LinkComputer[];
  topics: Record<string, unknown>;
}

interface Stored {
  deviceId: string;
  saved: LinkComputer[];
  lastId?: string;
}

const randomId = () => `tablet-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

class MavinciLinkClient {
  private stored: Stored | null = null;
  private socket: WebSocket | null = null;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private pending = new Map<string, { resolve: (value: unknown) => void; reject: (error: Error) => void; timer: ReturnType<typeof setTimeout> }>();
  private listeners = new Set<(snapshot: LinkSnapshot) => void>();
  private snapshot: LinkSnapshot = { state: 'idle', computer: null, error: null, saved: [], topics: {} };
  private wantConnected = false;

  async load() {
    if (this.stored) return this.stored;
    try {
      const raw = await AsyncStorage.getItem(STORAGE_KEY);
      const parsed = raw ? JSON.parse(raw) as Stored : null;
      this.stored = parsed?.deviceId ? { deviceId: parsed.deviceId, saved: parsed.saved || [], lastId: parsed.lastId } : { deviceId: randomId(), saved: [] };
    } catch {
      this.stored = { deviceId: randomId(), saved: [] };
    }
    await this.persist();
    this.update({ saved: this.stored.saved });
    return this.stored;
  }

  private async persist() {
    if (!this.stored) return;
    try { await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(this.stored)); } catch { /* ignore */ }
  }

  private update(patch: Partial<LinkSnapshot>) {
    this.snapshot = { ...this.snapshot, ...patch };
    this.listeners.forEach((listener) => listener(this.snapshot));
  }

  getSnapshot() { return this.snapshot; }

  subscribe(listener: (snapshot: LinkSnapshot) => void) {
    this.listeners.add(listener);
    listener(this.snapshot);
    return () => { this.listeners.delete(listener); };
  }

  /** Reconnects to the last used computer (app start / screen open). */
  async resume() {
    const stored = await this.load();
    if (this.socket || this.snapshot.state === 'connected') return;
    const last = stored.saved.find((item) => item.id === stored.lastId);
    if (last?.token) void this.connect(last.host, last.port);
  }

  /** Ostatnio używany komputer (do automatycznego połączenia, gdy zmienił adres IP). */
  lastComputerId() { return this.stored?.lastId || null; }

  /**
   * `computerId` — zaufany komputer rozpoznajemy po identyfikatorze, nie po adresie: po zmianie IP
   * (inne Wi‑Fi, kabel, DHCP) token nadal jest wysyłany i nie trzeba parować od nowa.
   */
  async connect(host: string, port = LINK_PORT, code?: string, computerId?: string) {
    const stored = await this.load();
    this.disconnect(false);
    this.wantConnected = true;
    const known = (computerId ? stored.saved.find((item) => item.id === computerId) : undefined)
      || stored.saved.find((item) => item.host === host && item.port === port);
    const computer: LinkComputer = known || { id: '', name: host, host, port };
    this.update({ state: 'connecting', computer, error: null, topics: {} });
    const socket = new WebSocket(`ws://${host}:${port}/link`);
    this.socket = socket;
    const openTimer = setTimeout(() => {
      if (this.socket === socket && this.snapshot.state === 'connecting') {
        this.update({ state: 'error', error: `Brak odpowiedzi z ${host}:${port}. Sprawdź Wi-Fi i czy na komputerze włączono „Pozwól sterować tym komputerem”.` });
        socket.close();
      }
    }, 5000);
    socket.onopen = () => {
      socket.send(JSON.stringify({
        t: 'hello', v: 1, id: stored.deviceId, name: `${Platform.OS === 'ios' ? (Platform.isPad ? 'iPad' : 'iPhone') : 'Android'} – Mavinci`, kind: 'tablet',
        ...(code ? { code } : known?.token ? { token: known.token } : {}),
      }));
    };
    socket.onmessage = (event) => {
      if (this.socket !== socket) return;
      let message: Record<string, unknown>;
      try { message = JSON.parse(String(event.data)); } catch { return; }
      if (message.t === 'welcome') {
        clearTimeout(openTimer);
        const saved: LinkComputer = { id: String(message.id || host), name: String(message.name || host), host, port, token: String(message.token || known?.token || '') };
        stored.saved = [...stored.saved.filter((item) => item.id !== saved.id && !(item.host === host && item.port === port)), saved];
        stored.lastId = saved.id;
        void this.persist();
        this.update({ state: 'connected', computer: saved, error: null, saved: stored.saved });
      } else if (message.t === 'denied') {
        clearTimeout(openTimer);
        const bad = message.reason === 'bad-code';
        this.wantConnected = false;
        this.update({ state: bad ? 'denied' : 'needs-code', error: bad ? 'Nieprawidłowy kod parowania.' : 'Wpisz kod parowania widoczny na komputerze.' });
      } else if (message.t === 'res') {
        const pending = this.pending.get(String(message.rid));
        if (!pending) return;
        this.pending.delete(String(message.rid));
        clearTimeout(pending.timer);
        if (message.ok) pending.resolve(message.result);
        else pending.reject(new Error(String(message.error || 'Komenda nie powiodła się.')));
      } else if (message.t === 'state') {
        this.update({ topics: { ...this.snapshot.topics, [String(message.topic)]: message.data } });
      }
    };
    socket.onerror = () => {
      if (this.socket !== socket || this.snapshot.state !== 'connecting') return;
      clearTimeout(openTimer);
      this.update({ state: 'error', error: `Nie można połączyć z ${host}:${port}.` });
    };
    socket.onclose = () => {
      clearTimeout(openTimer);
      if (this.socket !== socket) return;
      this.socket = null;
      this.rejectPending(new Error('Połączenie z komputerem zostało przerwane.'));
      const wasConnected = this.snapshot.state === 'connected';
      if (wasConnected) this.update({ state: 'closed', error: 'Połączenie przerwane — ponawiam…', topics: {} });
      if (wasConnected && this.wantConnected) {
        this.retryTimer = setTimeout(() => { void this.connect(host, port); }, 2000);
      }
    };
  }

  disconnect(emit = true) {
    this.wantConnected = false;
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = null;
    const socket = this.socket;
    this.socket = null;
    this.rejectPending(new Error('Rozłączono.'));
    try { socket?.close(); } catch { /* ignore */ }
    if (emit) this.update({ state: 'idle', computer: null, error: null, topics: {} });
  }

  async forget(computerId: string) {
    const stored = await this.load();
    stored.saved = stored.saved.filter((item) => item.id !== computerId);
    await this.persist();
    if (this.snapshot.computer?.id === computerId) this.disconnect();
    this.update({ saved: stored.saved });
  }

  private rejectPending(error: Error) {
    this.pending.forEach((pending) => { clearTimeout(pending.timer); pending.reject(error); });
    this.pending.clear();
  }

  /** Stores a state fetched with a direct `state` command (same as a pushed state). */
  setTopic(topic: string, data: unknown) {
    if (data === undefined || data === null) return;
    this.update({ topics: { ...this.snapshot.topics, [topic]: data } });
  }

  command<T = unknown>(topic: string, action: string, payload: unknown = {}): Promise<T> {
    const socket = this.socket;
    if (!socket || socket.readyState !== WebSocket.OPEN || this.snapshot.state !== 'connected') {
      return Promise.reject(new Error('Brak połączenia z komputerem Mavinci LIVE.'));
    }
    const rid = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(rid);
        reject(new Error('Komputer nie odpowiedział na komendę.'));
      }, COMMAND_TIMEOUT_MS);
      this.pending.set(rid, { resolve: resolve as (value: unknown) => void, reject, timer });
      socket.send(JSON.stringify({ t: 'cmd', rid, topic, action, payload }));
    });
  }
}

export const mavinciLink = new MavinciLinkClient();

export const useMavinciLink = () => {
  const [snapshot, setSnapshot] = useState(mavinciLink.getSnapshot());
  useEffect(() => mavinciLink.subscribe(setSnapshot), []);
  return snapshot;
};

/**
 * Finds Mavinci LIVE computers in a /24 network (e.g. "192.168.0") – every
 * computer that allows control answers a small JSON on http://IP:8790/.
 */
export const scanForComputers = async (prefix: string, onFound: (computer: LinkComputer) => void, signal?: { cancelled: boolean }) => {
  const clean = prefix.trim().replace(/\.$/, '');
  if (!/^\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(clean)) throw new Error('Podaj początek adresu sieci, np. 192.168.0');
  const hosts = Array.from({ length: 254 }, (_, index) => `${clean}.${index + 1}`);
  let cursor = 0;
  const worker = async () => {
    while (cursor < hosts.length && !signal?.cancelled) {
      const host = hosts[cursor++];
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 700);
      try {
        const response = await fetch(`http://${host}:${LINK_PORT}/`, { signal: controller.signal });
        const data = await response.json() as { app?: string; id?: string; name?: string };
        if (data.app === 'mavinci-live' && data.id) onFound({ id: data.id, name: data.name || host, host, port: LINK_PORT });
      } catch { /* nothing there */ } finally {
        clearTimeout(timer);
      }
    }
  };
  await Promise.all(Array.from({ length: 24 }, worker));
};

// ---------- automatyczne wykrywanie ----------

/**
 * Prefiks sieci iPada (np. "192.168.0"). Korzysta z expo-network, jeśli jest w buildzie
 * (`npx expo install expo-network`); bez niego wracamy do typowych sieci eventowych.
 */
export const localNetworkPrefixes = async (saved: LinkComputer[]): Promise<string[]> => {
  const prefixes: string[] = [];
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { requireOptionalNativeModule } = require('expo-modules-core') as { requireOptionalNativeModule: (name: string) => { getIpAddressAsync?: () => Promise<string> } | null };
    const network = requireOptionalNativeModule('ExpoNetwork');
    const ip = await network?.getIpAddressAsync?.();
    if (ip && /^\d+\.\d+\.\d+\.\d+$/.test(ip) && ip !== '0.0.0.0') prefixes.push(ip.split('.').slice(0, 3).join('.'));
  } catch { /* moduł niedostępny */ }
  saved.forEach((computer) => {
    if (/^\d+\.\d+\.\d+\.\d+$/.test(computer.host)) prefixes.push(computer.host.split('.').slice(0, 3).join('.'));
  });
  if (!prefixes.length) prefixes.push('192.168.0', '192.168.1', '192.168.2', '10.0.0', '172.20.10');
  return Array.from(new Set(prefixes));
};

/** Szuka komputerów Mavinci LIVE we wszystkich podanych sieciach /24 jednocześnie. */
export const discoverComputers = async (prefixes: string[], onFound: (computer: LinkComputer) => void, signal?: { cancelled: boolean }) => {
  await Promise.all(prefixes.map((prefix) => scanForComputers(prefix, onFound, signal).catch(() => undefined)));
};
