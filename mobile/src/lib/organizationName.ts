/*
 * Nazwa organizacji w systemie: alias (krótka nazwa, np. „Hotel Warmiński”), a gdy go nie ma — pełna nazwa.
 * Pełna (prawna) nazwa zostaje tam, gdzie wymaga jej prawo: faktury (nabywca, odbiorca, KSeF), umowy i pola
 * „Nazwa pełna / prawna” w karcie organizacji. Wyszukiwanie organizacji — zawsze po aliasie, pełnej nazwie i NIP.
 *
 * Bez importów — działa w przeglądarce, na serwerze (także serwer aplikacji na Maca) i w aplikacji mobilnej.
 */

export type OrganizationNameSource = { name?: string | null; alias?: string | null; nip?: string | null } | null | undefined;

const clean = (value: unknown) => (typeof value === 'string' ? value.trim() : '');

/** Nazwa do wyświetlenia: alias, inaczej pełna nazwa, inaczej `fallback`. */
export function organizationLabel(organization: OrganizationNameSource, fallback = ''): string {
  return clean(organization?.alias) || clean(organization?.name) || fallback;
}

/** Pełna nazwa pod aliasem w listach wyboru (pusto, gdy nie ma aliasu albo jest taki sam jak nazwa). */
export function organizationFullNameHint(organization: OrganizationNameSource): string {
  const alias = clean(organization?.alias);
  const name = clean(organization?.name);
  return alias && name && alias.toLocaleLowerCase('pl-PL') !== name.toLocaleLowerCase('pl-PL') ? name : '';
}

/** Tekst do wyszukiwania: alias, pełna nazwa i NIP (z cyframi bez kresek). */
export function organizationSearchText(organization: OrganizationNameSource): string {
  const nip = clean(organization?.nip);
  return [clean(organization?.alias), clean(organization?.name), nip, nip.replace(/\D/g, '')].filter(Boolean).join(' ');
}

const fold = (value: string) => value.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ł/g, 'l').replace(/Ł/g, 'L').toLocaleLowerCase('pl-PL');

/** Czy organizacja pasuje do wpisanego tekstu (każde słowo w aliasie, pełnej nazwie albo NIP; bez polskich znaków i wielkości liter). */
export function organizationMatches(organization: OrganizationNameSource, query: string): boolean {
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const haystack = fold(organizationSearchText(organization));
  return words.every((word) => haystack.includes(word));
}

/**
 * Filtr PostgREST (`.or(...)`) szukający organizacji po aliasie, pełnej nazwie i NIP (oraz `extraColumns`, np. `email`).
 * Znaki zastrzeżone filtra (przecinek, nawiasy, `%`, `*`) są pomijane. Pusto — brak tekstu (nie filtrujemy).
 */
export function organizationSearchOr(query: string, extraColumns: readonly string[] = []): string {
  const term = query.replace(/[%,()*\\"]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!term) return '';
  return ['name', 'alias', 'nip', ...extraColumns].map((column) => `${column}.ilike.%${term}%`).join(',');
}
