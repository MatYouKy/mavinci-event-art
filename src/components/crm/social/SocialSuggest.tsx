'use client';

import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { AlertTriangle, AtSign, ExternalLink, Loader2, MapPin, X } from 'lucide-react';
import {
  SOCIAL_ACCOUNT_SEARCH_HINT, SOCIAL_ACCOUNT_SOURCES, SOCIAL_PLACE_PAGE_HINT, socialFollowers, socialInsertMention, socialMentionAt,
  socialPlaceKey, socialPlaceNeedsPage, socialUnknownAccountText, socialUsername, type SocialAccountSearch, type SocialAccountSuggestion,
  type SocialPlaceSearch, type SocialPlaceSuggestion,
} from '@/lib/social/socialShared';
import { socialGet } from './socialApi';
import { primaryButton, secondaryButton } from './socialUi';

/*
 * Podpowiedzi przy oznaczeniach i opisie posta (u504) — jak przy wpisywaniu „@” w aplikacji Instagram:
 * konta (współtwórcy, oznaczenia na zdjęciach i w relacji, @wzmianki w opisie) i miejsca (lokalizacja: lista marki,
 * wcześniejsze posty, Lokalizacje CRM — u576, strony z Facebooka, wklejony link). ↑ / ↓ — wybór, Enter lub Tab — wstawienie,
 * Esc — zamknięcie listy. Instagram nie udostępnia wyszukiwarki kont — bez podpowiedzi stopka mówi, że trzeba wpisać pełną nazwę.
 * Serwer: `GET /bridge/native/v1/social?op=accountSearch | placeSearch` (ten sam co na Macu i w telefonie).
 */

const DELAY = 300;
const CACHE_MS = 2 * 60_000;
const cache = new Map<string, { at: number; value: unknown }>();

async function cached<T>(key: string, load: () => Promise<T>): Promise<T> {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.value as T;
  const value = await load();
  if (cache.size > 300) cache.clear();
  cache.set(key, { at: Date.now(), value });
  return value;
}

/** Konta pasujące do wpisanego fragmentu; pełna nazwa (od 3 znaków) — także sprawdzenie w Instagramie. */
function useAccounts(companyId: string, eventId: string | null, query: string | null) {
  const ticket = useRef(0);
  const [result, setResult] = useState<SocialAccountSearch>({ accounts: [], unknown: null });
  /** Fragment, dla którego przyszła odpowiedź — stopka „brak podpowiedzi” dopiero po odpowiedzi na wpisany tekst. */
  const [answered, setAnswered] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    if (query === null) {
      ticket.current += 1;
      setResult({ accounts: [], unknown: null });
      setAnswered(null);
      setLoading(false);
      return undefined;
    }
    const current = ++ticket.current;
    const typed = socialUsername(query);
    const lookup = Boolean(typed && typed.length >= 3);
    const timer = setTimeout(() => {
      setLoading(true);
      void cached(`a|${companyId}|${eventId || ''}|${query.toLowerCase()}|${lookup ? 1 : 0}`, () => socialGet<SocialAccountSearch>('accountSearch', {
        company: companyId, event: eventId, q: query, lookup: lookup ? 1 : null,
      })).then((value) => {
        if (current !== ticket.current) return;
        setResult(value);
        setAnswered(query);
      }).catch(() => {
        if (current === ticket.current) setResult({ accounts: [], unknown: null });
      }).finally(() => {
        if (current === ticket.current) setLoading(false);
      });
    }, DELAY);
    return () => clearTimeout(timer);
  }, [companyId, eventId, query]);
  return { ...result, answered, loading };
}

function Avatar({ account }: { account: SocialAccountSuggestion }) {
  if (account.pictureUrl) {
    // Zdjęcie profilowe z CDN Instagrama (adres ważny kilka dni).
    return <img src={account.pictureUrl} alt="" className="h-7 w-7 shrink-0 rounded-full object-cover" />;
  }
  return (
    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#d3bb73]/10 text-xs uppercase text-[#d3bb73]" aria-hidden>
      {account.username.slice(0, 1)}
    </span>
  );
}

function AccountRow({ account }: { account: SocialAccountSuggestion }) {
  const details = [account.name, socialFollowers(account.followers)].filter(Boolean).join(' · ');
  return (
    <>
      <Avatar account={account} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[#e5e4e2]">@{account.username}</span>
        {details && <span className="block truncate text-xs text-[#e5e4e2]/45">{details}</span>}
      </span>
      <span className="shrink-0 rounded-full border border-[#d3bb73]/20 px-2 py-0.5 text-[10px] text-[#d3bb73]/80">{SOCIAL_ACCOUNT_SOURCES[account.source]}</span>
    </>
  );
}

/** Lista podpowiedzi pod polem (role ARIA jak w polu adresatów wiadomości). */
function SuggestionList<T>({
  id, items, active, keyOf, render, onPick, onHover, footer, label,
}: {
  id: string;
  items: T[];
  active: number;
  keyOf: (item: T) => string;
  render: (item: T) => ReactNode;
  onPick: (item: T) => void;
  onHover: (index: number) => void;
  footer?: ReactNode;
  label: string;
}) {
  return (
    <div className="absolute left-0 right-0 top-full z-50 mt-1 overflow-hidden rounded-lg border border-[#d3bb73]/25 bg-[#0f1119] shadow-2xl">
      {items.length > 0 && (
        <ul id={id} role="listbox" aria-label={label} className="max-h-72 overflow-y-auto py-1">
          {items.map((item, index) => (
            <li key={keyOf(item)} id={`${id}-${index}`} role="option" aria-selected={index === active}
              onMouseDown={(event) => { event.preventDefault(); onPick(item); }}
              onMouseEnter={() => onHover(index)}
              className={`flex cursor-pointer items-center gap-2.5 px-3 py-1.5 text-sm ${index === active ? 'bg-[#d3bb73]/15' : ''}`}>
              {render(item)}
            </li>
          ))}
        </ul>
      )}
      {footer && <p className="border-t border-[#d3bb73]/10 px-3 py-2 text-[11px] text-[#e5e4e2]/50">{footer}</p>}
    </div>
  );
}

/** Klawiatura listy: ↑ / ↓, Enter lub Tab — wybór, Esc — zamknięcie. `true` — klawisz obsłużony. */
function listKey(event: KeyboardEvent, count: number, setActive: (update: (index: number) => number) => void, pick: () => void, close: () => void) {
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault();
    const step = event.key === 'ArrowDown' ? 1 : -1;
    setActive((index) => (index + step + count) % count);
    return true;
  }
  if (event.key === 'Enter' || (event.key === 'Tab' && !event.shiftKey)) {
    event.preventDefault();
    event.stopPropagation();
    pick();
    return true;
  }
  if (event.key === 'Escape') {
    event.preventDefault();
    event.stopPropagation();
    close();
    return true;
  }
  return false;
}

/**
 * Pole konta Instagram z podpowiedziami (współtwórca, oznaczenie). Enter bez wybranej podpowiedzi dodaje wpisany tekst —
 * `onAdd` sprawdza nazwę i zwraca `true`, gdy konto zostało dodane (pole się czyści).
 */
export function SocialAccountInput({
  companyId, eventId, onAdd, disabled = false, ariaLabel, placeholder = '@konto', className, trailing,
}: {
  companyId: string;
  eventId: string | null;
  onAdd: (username: string) => boolean;
  disabled?: boolean;
  ariaLabel: string;
  placeholder?: string;
  className: string;
  /** Dodatkowe kontrolki w wierszu pola (np. numer zdjęcia, przycisk „Dodaj”). */
  trailing?: (add: () => void, empty: boolean) => ReactNode;
}) {
  const listId = useId();
  const [value, setValue] = useState('');
  const [focused, setFocused] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const [active, setActive] = useState(0);
  const query = value.trim();
  const { accounts, unknown, answered, loading } = useAccounts(companyId, eventId, focused && !dismissed ? query : null);
  const footer = unknown ? socialUnknownAccountText(unknown)
    : query.length >= 2 && answered === query && !accounts.length ? SOCIAL_ACCOUNT_SEARCH_HINT : undefined;
  const open = focused && !dismissed && (accounts.length > 0 || Boolean(footer));

  useEffect(() => setActive(0), [accounts]);

  const add = (raw: string) => {
    if (!raw.trim()) return;
    if (onAdd(raw)) {
      setValue('');
      setDismissed(false);
    }
  };

  return (
    <div className="flex gap-2">
      <div className="relative min-w-0 flex-1">
        <input value={value} disabled={disabled} aria-label={ariaLabel} placeholder={placeholder} className={className}
          autoComplete="off" spellCheck={false} role="combobox" aria-autocomplete="list" aria-expanded={open}
          aria-controls={open && accounts.length ? listId : undefined}
          aria-activedescendant={open && accounts.length ? `${listId}-${active}` : undefined}
          onChange={(event) => { setValue(event.target.value); setDismissed(false); }}
          onFocus={() => setFocused(true)}
          onBlur={() => { setFocused(false); setDismissed(false); }}
          onKeyDown={(event) => {
            if (open && accounts.length && listKey(event, accounts.length, setActive, () => add(accounts[Math.min(active, accounts.length - 1)].username), () => setDismissed(true))) return;
            if (event.key === 'Enter') { event.preventDefault(); add(value); }
          }} />
        {focused && loading && !open && value.trim() && (
          <Loader2 className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-[#d3bb73]/60" aria-hidden />
        )}
        {open && (
          <SuggestionList id={listId} label="Podpowiedzi kont Instagram" items={accounts} active={active} keyOf={(item) => item.username}
            render={(item) => <AccountRow account={item} />} onPick={(item) => add(item.username)} onHover={setActive}
            footer={footer} />
        )}
      </div>
      {trailing?.(() => add(value), !value.trim())}
    </div>
  );
}

const PLACE_SOURCES: Record<SocialPlaceSuggestion['source'], string> = {
  saved: 'Lista marki', used: 'Wcześniej', crm: 'Lokalizacje', facebook: 'Facebook', link: 'Z linku',
};

/**
 * Pole lokalizacji: wyszukiwanie miejsca po nazwie lub adresie albo wklejony link / numer ID strony na Facebooku. Lokalizacja
 * z CRM bez strony (u576) — zamiast pola krótki formularz: link albo ID strony na Facebooku (raz) i konto na Instagramie.
 * `onPick` — `false`: zapis się nie udał (formularz zostaje).
 */
export function SocialPlaceInput({
  companyId, onPick, disabled = false, className,
}: {
  companyId: string;
  onPick: (place: SocialPlaceSuggestion, instagram?: string) => boolean | void | Promise<boolean | void>;
  disabled?: boolean;
  className: string;
}) {
  const listId = useId();
  const ticket = useRef(0);
  const [value, setValue] = useState('');
  const [linking, setLinking] = useState<SocialPlaceSuggestion | null>(null);
  const [pageInput, setPageInput] = useState('');
  const [accountInput, setAccountInput] = useState('');
  const [saving, setSaving] = useState(false);
  const [focused, setFocused] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const [active, setActive] = useState(0);
  const [result, setResult] = useState<SocialPlaceSearch | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const query = value.trim();

  useEffect(() => {
    if (!focused || dismissed) {
      ticket.current += 1;
      setLoading(false);
      return undefined;
    }
    const current = ++ticket.current;
    const timer = setTimeout(() => {
      setLoading(true);
      void cached(`p|${companyId}|${query.toLowerCase()}`, () => socialGet<SocialPlaceSearch>('placeSearch', { company: companyId, q: query }))
        .then((value) => {
          if (current !== ticket.current) return;
          setResult(value);
          setFailure(null);
          setActive(0);
        })
        .catch((cause) => {
          if (current !== ticket.current) return;
          setResult(null);
          setFailure(cause instanceof Error && cause.message ? cause.message : 'Nie udało się wyszukać miejsca.');
        })
        .finally(() => {
          if (current === ticket.current) setLoading(false);
        });
    }, query ? DELAY + 100 : 0);
    return () => clearTimeout(timer);
  }, [companyId, query, focused, dismissed]);

  const places = result?.places || [];
  // Brak wyszukiwania stron na Facebooku — wyjaśnienie tylko, gdy nic nie znaleźliśmy.
  const problem = failure || (!places.length && query.length >= 3 && result?.facebook.problem) || null;
  const empty = query.length >= 2 && !loading && !places.length && !problem ? 'Brak takiego miejsca — wklej link do jego strony na Facebooku.' : null;
  const open = focused && !dismissed && (places.length > 0 || Boolean(problem) || Boolean(empty));

  const pick = (place: SocialPlaceSuggestion) => {
    setValue('');
    setDismissed(true);
    if (socialPlaceNeedsPage(place)) {
      setLinking(place);
      setPageInput('');
      setAccountInput('');
      return;
    }
    void onPick(place);
  };

  const saveLinked = async () => {
    if (!linking || !pageInput.trim() || saving) return;
    setSaving(true);
    try {
      const done = await onPick({ ...linking, pageId: pageInput.trim() }, accountInput.trim());
      if (done !== false) setLinking(null);
    } finally {
      setSaving(false);
    }
  };

  if (linking) {
    return (
      <div className="space-y-2 rounded-lg border border-[#d3bb73]/20 bg-[#0f1119] p-3">
        <div className="flex items-center gap-2 text-sm">
          <MapPin className="h-4 w-4 shrink-0 text-[#d3bb73]" aria-hidden />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[#e5e4e2]">{linking.name}</span>
            {linking.address && <span className="block truncate text-xs text-[#e5e4e2]/45">{linking.address}</span>}
          </span>
          <a href={`https://www.facebook.com/search/pages/?q=${encodeURIComponent(linking.name)}`} target="_blank" rel="noreferrer"
            className="inline-flex shrink-0 items-center gap-1 text-xs text-[#d3bb73] hover:underline">
            Znajdź na Facebooku<ExternalLink className="h-3 w-3" aria-hidden />
          </a>
          <button type="button" className="text-[#e5e4e2]/45 hover:text-[#e5e4e2]" aria-label="Anuluj" onClick={() => setLinking(null)}><X className="h-4 w-4" /></button>
        </div>
        <input value={pageInput} autoFocus disabled={saving} aria-label="Link albo ID strony miejsca na Facebooku" className={className}
          placeholder="Link albo ID strony na Facebooku" autoComplete="off" spellCheck={false}
          onChange={(event) => setPageInput(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') { event.preventDefault(); void saveLinked(); }
            if (event.key === 'Escape') { event.preventDefault(); setLinking(null); }
          }} />
        <input value={accountInput} disabled={saving} aria-label="Konto miejsca na Instagramie" className={className}
          placeholder="@konto miejsca na Instagramie (opcjonalnie)" autoComplete="off" spellCheck={false}
          onChange={(event) => setAccountInput(event.target.value)}
          onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); void saveLinked(); } }} />
        <p className="text-[11px] text-[#e5e4e2]/45">{SOCIAL_PLACE_PAGE_HINT}</p>
        <div className="flex justify-end gap-2">
          <button type="button" className={secondaryButton} disabled={saving} onClick={() => setLinking(null)}>Anuluj</button>
          <button type="button" className={primaryButton} disabled={saving || !pageInput.trim()} onClick={() => void saveLinked()}>
            {saving && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}Zapisz miejsce
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="relative">
      <input value={value} disabled={disabled} aria-label="Szukaj lokalizacji" placeholder="Szukaj miejsca albo wklej link z Facebooka" className={className}
        autoComplete="off" spellCheck={false} role="combobox" aria-autocomplete="list" aria-expanded={open}
        aria-controls={open && places.length ? listId : undefined}
        aria-activedescendant={open && places.length ? `${listId}-${active}` : undefined}
        onChange={(event) => { setValue(event.target.value); setDismissed(false); }}
        onFocus={() => { setFocused(true); setDismissed(false); }}
        onBlur={() => setFocused(false)}
        onKeyDown={(event) => {
          if (open && places.length) listKey(event, places.length, setActive, () => pick(places[Math.min(active, places.length - 1)]), () => setDismissed(true));
          else if (event.key === 'Enter') event.preventDefault();
        }} />
      {focused && loading && (
        <Loader2 className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-[#d3bb73]/60" aria-hidden />
      )}
      {open && (
        <SuggestionList id={listId} label="Podpowiedzi miejsc" items={places} active={active} keyOf={socialPlaceKey}
          onPick={pick} onHover={setActive} footer={problem || empty}
          render={(place) => (
            <>
              <MapPin className="h-4 w-4 shrink-0 text-[#d3bb73]" aria-hidden />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[#e5e4e2]">{place.name}</span>
                {place.address && <span className="block truncate text-xs text-[#e5e4e2]/45">{place.address}</span>}
              </span>
              {place.hasLocation === false && (
                <span title="Strona bez adresu — Instagram nie przyjmie lokalizacji (Facebook tak)"><AlertTriangle className="h-4 w-4 shrink-0 text-amber-300" aria-label="Bez adresu" /></span>
              )}
              <span className="shrink-0 rounded-full border border-[#d3bb73]/20 px-2 py-0.5 text-[10px] text-[#d3bb73]/80">{PLACE_SOURCES[place.source]}</span>
            </>
          )} />
      )}
    </div>
  );
}

/**
 * Opis posta z podpowiedziami @kont: po wpisaniu „@” i początku nazwy lista pokazuje pasujące konta; wybór wstawia
 * „@konto ” w miejscu wpisywanej wzmianki.
 */
export function SocialCaptionInput({
  value, onChange, companyId, eventId, disabled = false, maxLength, rows, className, placeholder,
}: {
  value: string;
  onChange: (value: string) => void;
  companyId: string;
  eventId: string | null;
  disabled?: boolean;
  maxLength: number;
  rows: number;
  className: string;
  placeholder: string;
}) {
  const listId = useId();
  const field = useRef<HTMLTextAreaElement>(null);
  const [caret, setCaret] = useState<number | null>(null);
  const [focused, setFocused] = useState(false);
  const [dismissedAt, setDismissedAt] = useState<number | null>(null);
  const [active, setActive] = useState(0);
  const mention = focused && caret !== null ? socialMentionAt(value, caret) : null;
  const visible = mention && dismissedAt !== mention.start ? mention : null;
  const { accounts } = useAccounts(companyId, eventId, visible ? visible.query : null);
  const open = Boolean(visible) && accounts.length > 0;

  useEffect(() => setActive(0), [accounts]);

  const choose = (account: SocialAccountSuggestion) => {
    if (caret === null) return;
    const next = socialInsertMention(value, caret, account.username);
    if (next.text.length > maxLength) return;
    onChange(next.text);
    setCaret(next.cursor);
    requestAnimationFrame(() => {
      const element = field.current;
      if (!element) return;
      element.focus();
      element.setSelectionRange(next.cursor, next.cursor);
    });
  };

  return (
    <div className="relative">
      <textarea ref={field} disabled={disabled} value={value} maxLength={maxLength} rows={rows} className={className} placeholder={placeholder}
        aria-label="Opis posta" aria-autocomplete="list" aria-controls={open ? listId : undefined}
        aria-activedescendant={open ? `${listId}-${active}` : undefined}
        onChange={(event) => { setCaret(event.target.selectionStart); onChange(event.target.value); }}
        onSelect={(event) => setCaret(event.currentTarget.selectionStart)}
        onFocus={() => setFocused(true)}
        onBlur={() => { setFocused(false); setDismissedAt(null); }}
        onKeyDown={(event) => {
          if (open && visible) listKey(event, accounts.length, setActive, () => choose(accounts[Math.min(active, accounts.length - 1)]), () => setDismissedAt(visible.start));
        }} />
      {open && (
        <SuggestionList id={listId} label="Podpowiedzi kont Instagram" items={accounts} active={active} keyOf={(item) => item.username}
          render={(item) => <AccountRow account={item} />} onPick={choose} onHover={setActive} />
      )}
      {focused && !open && mention?.query === '' && (
        <p className="mt-1 flex items-center gap-1 text-[11px] text-[#e5e4e2]/45"><AtSign className="h-3 w-3" />Zacznij pisać nazwę konta.</p>
      )}
    </div>
  );
}
