import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator, Image, StyleSheet, Text, TextInput, TouchableOpacity, View,
  type NativeSyntheticEvent, type StyleProp, type TextInputSelectionChangeEventData, type TextStyle, type ViewStyle,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { colors, spacing, borderRadius, typography } from '../../theme';
import {
  SOCIAL_ACCOUNT_SOURCES, socialFollowers, socialInsertMention, socialMentionAt, socialUsername, type SocialAccountSearch,
  type SocialAccountSuggestion, type SocialPlaceSearch, type SocialPlaceSuggestion,
} from '../../lib/socialShared';
import { socialErrorMessage, socialGet } from '../../lib/socialApi';

/*
 * Podpowiedzi przy oznaczeniach i opisie posta (u504) — jak w CRM (`SocialSuggest.tsx`) i na Macu: konta Instagram
 * (współtwórcy, oznaczenia na zdjęciach i w relacji, @wzmianki w opisie) oraz miejsca (lokalizacja: lista marki, wcześniejsze
 * posty, strony z Facebooka, wklejony link). Lista pod polem, dotknięcie wstawia. Serwer: `op=accountSearch | placeSearch`.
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

/** Konta pasujące do wpisanego fragmentu; pełna nazwa (od 3 znaków) — także sprawdzenie w Instagramie. `null` — bez zapytania. */
function useAccounts(companyId: string, eventId: string | null, query: string | null) {
  const ticket = useRef(0);
  const [result, setResult] = useState<SocialAccountSearch>({ accounts: [], unknown: null });
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    if (query === null) {
      ticket.current += 1;
      setResult({ accounts: [], unknown: null });
      setLoading(false);
      return undefined;
    }
    const current = ++ticket.current;
    const typed = socialUsername(query);
    const lookup = Boolean(typed && typed.length >= 3);
    const timer = setTimeout(() => {
      setLoading(true);
      void cached(`a|${companyId}|${eventId || ''}|${query.toLowerCase()}|${lookup ? 1 : 0}`, () => socialGet<SocialAccountSearch>('accountSearch', {
        company: companyId, event: eventId, q: query, lookup: lookup ? '1' : null,
      })).then((value) => {
        if (current === ticket.current) setResult(value);
      }).catch(() => {
        if (current === ticket.current) setResult({ accounts: [], unknown: null });
      }).finally(() => {
        if (current === ticket.current) setLoading(false);
      });
    }, DELAY);
    return () => clearTimeout(timer);
  }, [companyId, eventId, query]);
  return { ...result, loading };
}

function AccountList({ accounts, unknown, onPick }: { accounts: SocialAccountSuggestion[]; unknown: string | null; onPick: (username: string) => void }) {
  return (
    <View style={styles.list} accessibilityLabel="Podpowiedzi kont Instagram">
      {accounts.map((account, index) => {
        const details = [account.name, socialFollowers(account.followers)].filter(Boolean).join(' · ');
        return (
          <TouchableOpacity key={account.username} onPress={() => onPick(account.username)} accessibilityRole="button"
            accessibilityLabel={`@${account.username}`} style={[styles.row, index > 0 && styles.rowBorder]}>
            {account.pictureUrl
              ? <Image source={{ uri: account.pictureUrl }} style={styles.avatar} />
              : <View style={[styles.avatar, styles.avatarEmpty]}><Text style={styles.avatarText}>{account.username.slice(0, 1).toUpperCase()}</Text></View>}
            <View style={styles.texts}>
              <Text style={styles.name} numberOfLines={1}>@{account.username}</Text>
              {details ? <Text style={styles.detail} numberOfLines={1}>{details}</Text> : null}
            </View>
            <Text style={styles.kind}>{SOCIAL_ACCOUNT_SOURCES[account.source]}</Text>
          </TouchableOpacity>
        );
      })}
      {unknown ? <Text style={[styles.footer, accounts.length > 0 && styles.rowBorder]}>@{unknown} — Instagram nie zna takiego konta firmowego ani twórcy.</Text> : null}
    </View>
  );
}

/**
 * Pole konta Instagram z podpowiedziami. Przycisk obok (lub „Gotowe” na klawiaturze) dodaje wpisany tekst — `onAdd` sprawdza
 * nazwę i zwraca `true`, gdy konto zostało dodane (pole się czyści).
 */
export function SocialAccountField({
  companyId, eventId, onAdd, accessibilityLabel, inputStyle, buttonIcon = 'plus', buttonStyle,
}: {
  companyId: string;
  eventId: string | null;
  onAdd: (username: string) => boolean;
  accessibilityLabel: string;
  inputStyle: StyleProp<TextStyle>;
  buttonIcon?: keyof typeof Feather.glyphMap;
  buttonStyle: StyleProp<ViewStyle>;
}) {
  const [value, setValue] = useState('');
  const [focused, setFocused] = useState(false);
  const { accounts, unknown, loading } = useAccounts(companyId, eventId, focused ? value.trim() : null);

  const add = (raw: string) => {
    if (!raw.trim()) return;
    if (onAdd(raw)) setValue('');
  };

  return (
    <View style={styles.field}>
      <View style={styles.inputRow}>
        <TextInput value={value} onChangeText={setValue} style={[inputStyle, { flex: 1 }]} autoCapitalize="none" autoCorrect={false}
          autoComplete="off" placeholder="@konto" placeholderTextColor={colors.text.tertiary} accessibilityLabel={accessibilityLabel}
          onFocus={() => setFocused(true)} onBlur={() => setFocused(false)} returnKeyType="done" onSubmitEditing={() => add(value)} />
        <TouchableOpacity style={[buttonStyle, !value.trim() && styles.disabled]} disabled={!value.trim()} accessibilityRole="button"
          accessibilityLabel={`Dodaj: ${accessibilityLabel}`} onPress={() => add(value)}>
          <Feather name={buttonIcon} size={16} color={colors.primary.gold} />
        </TouchableOpacity>
      </View>
      {focused && loading && !accounts.length ? <ActivityIndicator style={styles.loader} color={colors.primary.gold} size="small" /> : null}
      {focused && (accounts.length > 0 || unknown) ? <AccountList accounts={accounts} unknown={unknown} onPick={add} /> : null}
    </View>
  );
}

const PLACE_SOURCES: Record<SocialPlaceSuggestion['source'], string> = {
  saved: 'Lista marki', used: 'Wcześniej', facebook: 'Facebook', link: 'Z linku',
};

/** Pole lokalizacji: wyszukiwanie miejsca po nazwie lub adresie albo wklejony link / numer ID strony na Facebooku. */
export function SocialPlaceField({ companyId, onPick, inputStyle }: {
  companyId: string;
  onPick: (place: SocialPlaceSuggestion) => void;
  inputStyle: StyleProp<TextStyle>;
}) {
  const ticket = useRef(0);
  const [value, setValue] = useState('');
  const [focused, setFocused] = useState(false);
  const [result, setResult] = useState<SocialPlaceSearch | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const query = value.trim();

  useEffect(() => {
    if (!focused) {
      ticket.current += 1;
      setLoading(false);
      return undefined;
    }
    const current = ++ticket.current;
    const timer = setTimeout(() => {
      setLoading(true);
      void cached(`p|${companyId}|${query.toLowerCase()}`, () => socialGet<SocialPlaceSearch>('placeSearch', { company: companyId, q: query }))
        .then((next) => {
          if (current !== ticket.current) return;
          setResult(next);
          setFailure(null);
        })
        .catch((cause) => {
          if (current !== ticket.current) return;
          setResult(null);
          setFailure(socialErrorMessage(cause, 'Nie udało się wyszukać miejsca.'));
        })
        .finally(() => {
          if (current === ticket.current) setLoading(false);
        });
    }, query ? DELAY + 100 : 0);
    return () => clearTimeout(timer);
  }, [companyId, query, focused]);

  const places = result?.places || [];
  const problem = failure || (query.length >= 3 && result?.facebook.problem) || null;
  const empty = query.length >= 2 && !loading && !places.length && !problem ? 'Brak takiego miejsca na liście — wklej link do jego strony na Facebooku.' : null;

  return (
    <View style={styles.field}>
      <TextInput value={value} onChangeText={setValue} style={inputStyle} autoCapitalize="none" autoCorrect={false} autoComplete="off"
        placeholder="Szukaj miejsca albo wklej link z Facebooka" placeholderTextColor={colors.text.tertiary} accessibilityLabel="Szukaj lokalizacji"
        onFocus={() => setFocused(true)} onBlur={() => setFocused(false)} />
      {focused && loading ? <ActivityIndicator style={styles.loader} color={colors.primary.gold} size="small" /> : null}
      {focused && (places.length > 0 || problem || empty) ? (
        <View style={styles.list} accessibilityLabel="Podpowiedzi miejsc">
          {places.map((place, index) => (
            <TouchableOpacity key={place.pageId} accessibilityRole="button" accessibilityLabel={place.name} style={[styles.row, index > 0 && styles.rowBorder]}
              onPress={() => { setValue(''); onPick(place); }}>
              <Feather name="map-pin" size={15} color={colors.primary.gold} style={styles.icon} />
              <View style={styles.texts}>
                <Text style={styles.name} numberOfLines={1}>{place.name}</Text>
                {place.address ? <Text style={styles.detail} numberOfLines={1}>{place.address}</Text> : null}
              </View>
              {place.hasLocation === false ? <Feather name="alert-triangle" size={14} color={colors.status.warning} accessibilityLabel="Bez adresu" /> : null}
              <Text style={styles.kind}>{PLACE_SOURCES[place.source]}</Text>
            </TouchableOpacity>
          ))}
          {problem || empty ? <Text style={[styles.footer, places.length > 0 && styles.rowBorder]}>{problem || empty}</Text> : null}
        </View>
      ) : null}
    </View>
  );
}

/** Opis posta z podpowiedziami @kont: po „@” i początku nazwy lista pod polem; dotknięcie wstawia „@konto ”. */
export function SocialCaptionField({
  value, onChangeText, companyId, eventId, editable, maxLength, style,
}: {
  value: string;
  onChangeText: (value: string) => void;
  companyId: string;
  eventId: string | null;
  editable: boolean;
  maxLength: number;
  style: StyleProp<TextStyle>;
}) {
  const [caret, setCaret] = useState<number | null>(null);
  const [selection, setSelection] = useState<{ start: number; end: number } | undefined>(undefined);
  const [focused, setFocused] = useState(false);
  const mention = focused && caret !== null ? socialMentionAt(value, caret) : null;
  const { accounts } = useAccounts(companyId, eventId, mention ? mention.query : null);

  const choose = (username: string) => {
    if (caret === null) return;
    const next = socialInsertMention(value, caret, username);
    if (next.text.length > maxLength) return;
    onChangeText(next.text);
    setCaret(next.cursor);
    setSelection({ start: next.cursor, end: next.cursor });
  };

  return (
    <View>
      <TextInput style={style} multiline value={value} editable={editable} maxLength={maxLength} accessibilityLabel="Opis posta"
        selection={selection}
        onChangeText={(next) => { setSelection(undefined); onChangeText(next); }}
        onSelectionChange={(event: NativeSyntheticEvent<TextInputSelectionChangeEventData>) => {
          setSelection(undefined);
          setCaret(event.nativeEvent.selection.end);
        }}
        onFocus={() => setFocused(true)} onBlur={() => setFocused(false)} />
      {mention && accounts.length > 0 ? <AccountList accounts={accounts} unknown={null} onPick={choose} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  field: { gap: 0 },
  inputRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  loader: { position: 'absolute', right: 56, top: 10 },
  list: {
    marginTop: 4, borderRadius: borderRadius.md, borderWidth: 1, borderColor: colors.border.hover,
    backgroundColor: colors.background.elevated, overflow: 'hidden',
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.sm, paddingHorizontal: spacing.sm },
  rowBorder: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border.default },
  icon: { width: 18 },
  avatar: { width: 28, height: 28, borderRadius: 14 },
  avatarEmpty: { alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(211,187,115,0.12)' },
  avatarText: { color: colors.primary.gold, fontSize: typography.fontSizes.xs },
  texts: { flex: 1, gap: 1 },
  name: { color: colors.text.primary, fontSize: typography.fontSizes.sm },
  detail: { color: colors.text.tertiary, fontSize: 11 },
  kind: { color: colors.primary.gold, fontSize: 10 },
  footer: { color: colors.text.tertiary, fontSize: 11, paddingVertical: spacing.sm, paddingHorizontal: spacing.sm },
  disabled: { opacity: 0.4 },
});
