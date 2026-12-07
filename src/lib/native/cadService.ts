/**
 * Wizualizator na serwerze (cad-service, `cad-service/mavinci_cad/server.py`): usługa HTTP na tym samym serwerze co CRM,
 * tylko `127.0.0.1`. Adres: `MAVINCI_CAD_URL` (domyślnie `http://127.0.0.1:8765`), token: `MAVINCI_CAD_TOKEN`
 * (ten sam w `.env` CRM i w usłudze — `cad-service/deploy/ecosystem.config.cjs` czyta go z `.env` CRM).
 */

export class CadServiceError extends Error {}

export interface CadModelResult {
  /** Raport z kluczami cad-service (`jednostka`, `wymiary_m`, `ostrzezenia`…) — `visualModelReport` go odczytuje. */
  report: Record<string, unknown>;
  glb: Uint8Array;
  usdz: Uint8Array;
  preview: Uint8Array;
}

const DEFAULT_URL = 'http://127.0.0.1:8765';
/** Usługa: do 5 min w kolejce i do 5 min zamiany. */
const TIMEOUT_MS = 660_000;

function config() {
  const token = process.env.MAVINCI_CAD_TOKEN?.trim();
  if (!token) throw new CadServiceError('Wizualizator na serwerze nie jest skonfigurowany (brak MAVINCI_CAD_TOKEN w .env).');
  return { url: (process.env.MAVINCI_CAD_URL?.trim() || DEFAULT_URL).replace(/\/+$/, ''), token };
}

type CadJob = '/v1/model' | '/v1/rzut' | '/v1/uklad' | '/v1/pakiet';

/**
 * Zadanie wizualizatora: plik (bajty albo strumień — plik prosto z żądania, bez trzymania w pamięci serwera CRM; usługa
 * zapisuje go na dysk kawałkami) → raport (klucze cad-service) i pliki wyniku.
 */
export async function runCadJob(
  path: CadJob, data: Uint8Array | ReadableStream<Uint8Array>, filename: string, query: URLSearchParams = new URLSearchParams(),
): Promise<{ report: Record<string, unknown>; files: Record<string, Uint8Array> }> {
  const { url, token } = config();
  let response: Response;
  try {
    const init: RequestInit & { duplex?: 'half' } = {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'X-Filename': encodeURIComponent(filename), 'Content-Type': 'application/octet-stream' },
      body: data as unknown as BodyInit,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    };
    if (data instanceof ReadableStream) init.duplex = 'half';
    response = await fetch(`${url}${path}?${query}`, init);
  } catch (error) {
    if ((error as { name?: string })?.name === 'TimeoutError') {
      throw new CadServiceError('Wizualizator pracował za długo — uprość plik albo spróbuj ponownie.');
    }
    console.error('[cad-service] połączenie', error);
    throw new CadServiceError('Wizualizator na serwerze nie odpowiada — sprawdź usługę mavinci-cad (pm2).');
  }
  const payload = (await response.json().catch(() => null)) as Record<string, any> | null;
  if (!response.ok || !payload) {
    if (response.status === 401) throw new CadServiceError('Wizualizator na serwerze odrzucił token (MAVINCI_CAD_TOKEN).');
    throw new CadServiceError(typeof payload?.blad === 'string' && payload.blad ? payload.blad : 'Wizualizator nie przetworzył pliku.');
  }
  const files: Record<string, Uint8Array> = {};
  for (const [key, value] of Object.entries((payload.pliki || {}) as Record<string, unknown>)) {
    if (typeof value === 'string' && value) files[key] = new Uint8Array(Buffer.from(value, 'base64'));
  }
  return { report: (payload.raport || {}) as Record<string, unknown>, files };
}

/**
 * Model 3D od producenta → GLB, USDZ i podgląd PNG dopasowane do wymiarów z karty (`size` w metrach: szerokość, głębokość,
 * wysokość). `unit` / `up` / `rotation` — gdy automatyczne dopasowanie trzeba poprawić.
 */
export async function convertEquipmentModel(
  data: Uint8Array | ReadableStream<Uint8Array>,
  filename: string,
  options: { size: { w: number; d: number; h: number } | null; unit?: string | null; up?: string | null; rotation?: number | null },
): Promise<CadModelResult> {
  const query = new URLSearchParams();
  if (options.size) {
    query.set('w', String(options.size.w));
    query.set('d', String(options.size.d));
    query.set('h', String(options.size.h));
  }
  if (options.unit) query.set('jednostka', options.unit);
  if (options.up) query.set('os', options.up);
  if (options.rotation) query.set('obrot', String(options.rotation));
  const { report, files } = await runCadJob('/v1/model', data, filename, query);
  if (!files.glb || !files.usdz || !files.podglad) throw new CadServiceError('Wizualizator nie zwrócił plików modelu.');
  return { report, glb: files.glb, usdz: files.usdz, preview: files.podglad };
}
