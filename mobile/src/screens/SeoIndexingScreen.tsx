import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator, Alert, Linking, Modal, RefreshControl, ScrollView, StyleSheet, Switch, Text, TouchableOpacity, View,
} from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { Feather } from '@expo/vector-icons';
import { useFocusEffect, useRoute } from '@react-navigation/native';
import { colors, spacing, borderRadius, typography } from '../theme';
import {
  seoDayLabel, seoErrorMessage, seoGet, seoPagesWord, seoPost, type SeoIndexState, type SeoPlanItem,
} from '../lib/seoApi';

/*
 * Strona → „Zgłoszenia w Google” w aplikacji (u349; CRM — `/crm/page/seo`, Mac — Strona → SEO i indeksowanie). Google
 * przyjmuje ok. 10 próśb o zindeksowanie dziennie, więc codziennie o wybranej godzinie CRM układa listę kolejnych stron
 * według znaczenia dla ruchu, sprawdza w Google, których jeszcze nie ma w indeksie, i wysyła powiadomienie (otwiera ten
 * ekran). „Zgłoś” kopiuje adres, oznacza go jako zgłoszony i otwiera „Sprawdź adres URL” w Search Console — tam zostaje
 * „Poproś o zindeksowanie”. Niżej plan kolejnych dni, strony do poprawy i ustawienia harmonogramu. Strony marek (u350):
 * wybór domeny u góry (mavinci.pl, eventrulers.pl, nastrojowo-event.pl…); powiadomienie otwiera stronę, której dotyczy.
 * u351: podsumowanie, faza (wszystko zgłoszone / indeksowanie zakończone), „Błędy i problemy” z opisem i dziennik zdarzeń.
 */

const EVENT_KINDS: Record<string, string> = {
  request: 'Zgłoszenie', request_undo: 'Cofnięcie', indexed: 'W indeksie', page_error: 'Błąd strony', page_fixed: 'Problem ustąpił',
  inspect_error: 'Błąd sprawdzania', batch_failed: 'Nieudana lista', phase: 'Harmonogram',
};
const dateLabel = (value: string | null | undefined) => (value ? new Date(value).toLocaleDateString('pl-PL', { timeZone: 'Europe/Warsaw' }) : '');
const stampLabel = (value: string) => new Date(value).toLocaleString('pl-PL', {
  timeZone: 'Europe/Warsaw', day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit',
});

const HOURS = [8, 9, 10, 11, 12, 13, 14];

function Badge({ text, color }: { text: string; color: string }) {
  return (
    <View style={[styles.badge, { borderColor: color }]}>
      <Text style={[styles.badgeText, { color }]}>{text}</Text>
    </View>
  );
}

export default function SeoIndexingScreen() {
  const route = useRoute<any>();
  // Strona marki: '' — mavinci.pl; z powiadomienia — domena z adresu (`?site=`).
  const [site, setSite] = useState<string>(route.params?.site || '');
  useEffect(() => {
    if (typeof route.params?.site === 'string') setSite(route.params.site);
  }, [route.params?.site]);
  const [state, setState] = useState<SeoIndexState | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [toggledDays, setToggledDays] = useState<Record<string, boolean>>({});
  const [journalOpen, setJournalOpen] = useState(false);

  const load = useCallback(async () => {
    try {
      setState(await seoGet<SeoIndexState>('seo', site));
      setError('');
    } catch (cause) {
      setError(seoErrorMessage(cause, 'Nie udało się pobrać listy zgłoszeń.'));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [site]);

  // Po powrocie z Search Console — świeży stan (zgłoszone, w indeksie).
  useFocusEffect(useCallback(() => { void load(); }, [load]));

  const schedule = state?.schedule || null;
  const preparing = schedule?.today.status === 'preparing';

  // Lista w przygotowaniu (sprawdzanie w Google) — co 5 s stan; po zakończeniu pełne odświeżenie.
  useEffect(() => {
    if (!preparing) return undefined;
    let stopped = false;
    const timer = setInterval(() => {
      void seoGet<{ status: string }>('seoPlanStatus', site).then((result) => {
        if (stopped || result.status === 'preparing') return;
        stopped = true;
        clearInterval(timer);
        void load();
      }).catch(() => undefined);
    }, 5000);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [preparing, load, site]);

  const run = async (label: string, body: Record<string, unknown>) => {
    setBusy(label);
    try {
      setState(await seoPost<SeoIndexState>({ ...body, site: state?.site || site || undefined }));
      return true;
    } catch (cause) {
      Alert.alert('Zgłoszenia w Google', seoErrorMessage(cause, 'Operacja nie powiodła się.'));
      return false;
    } finally {
      setBusy(null);
    }
  };

  const openConsole = (url: string) => {
    if (!state) return;
    void Linking.openURL(`${state.inspectBase}${encodeURIComponent(url)}`)
      .catch(() => Alert.alert('Zgłoszenia w Google', 'Nie udało się otworzyć Search Console.'));
  };

  // „Zgłoś”: adres w schowku i oznaczenie jako zgłoszony, potem Search Console w przeglądarce („Poproś o zindeksowanie”).
  const submit = async (url: string) => {
    if (!state) return;
    await Clipboard.setStringAsync(url).catch(() => false);
    if (state.access.canEdit && !(await run('Zapisuję zgłoszenie', { op: 'seoRequested', urls: [url], requested: true }))) return;
    openConsole(url);
  };

  const copy = (url: string) => {
    void Clipboard.setStringAsync(url).then(() => Alert.alert('Zgłoszenia w Google', 'Skopiowano adres.')).catch(() => undefined);
  };

  const save = (values: Record<string, unknown>) => { void run('Zapisuję harmonogram', { op: 'seoSchedule', ...values }); };
  const prepare = () => { void run('Przygotowuję listę na dziś', { op: 'seoPlanPrepare' }); };

  if (loading && !state) {
    return <View style={styles.center}><ActivityIndicator color={colors.primary.gold} size="large" /></View>;
  }
  if (!state) {
    return (
      <View style={styles.center}>
        <Text style={styles.muted}>{error || 'Nie udało się pobrać listy zgłoszeń.'}</Text>
        <TouchableOpacity style={[styles.secondary, { marginTop: spacing.md, paddingHorizontal: spacing.lg }]} onPress={() => { setLoading(true); void load(); }}>
          <Text style={styles.secondaryText}>Spróbuj ponownie</Text>
        </TouchableOpacity>
      </View>
    );
  }

  const renderItem = (item: SeoPlanItem, index: number | null) => (
    <View key={item.url} style={styles.item}>
      <View style={{ flexDirection: 'row', gap: spacing.sm }}>
        {index !== null && <Text style={styles.number}>{index + 1}.</Text>}
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={index !== null ? styles.bodyStrong : styles.body}>{item.label}</Text>
          <Text style={styles.path} numberOfLines={1}>{item.path}</Text>
          <Text style={styles.muted}>{item.reason}</Text>
        </View>
      </View>
      <View style={styles.actions}>
        {item.indexed ? <Badge text="W indeksie Google" color={colors.status.success} />
          : item.done ? <Badge text="Zgłoszona" color={colors.status.info} /> : null}
        <View style={{ flex: 1 }} />
        <TouchableOpacity style={styles.iconButton} onPress={() => copy(item.url)} accessibilityLabel="Kopiuj adres">
          <Feather name="copy" size={15} color={colors.primary.gold} />
        </TouchableOpacity>
        {!item.indexed && item.done && (
          <TouchableOpacity style={styles.smallButton} onPress={() => openConsole(item.url)}>
            <Text style={styles.secondaryText}>Search Console</Text>
          </TouchableOpacity>
        )}
        {!item.indexed && item.done && schedule?.canEdit && (
          <TouchableOpacity style={styles.smallButton}
            onPress={() => { void run('Cofam oznaczenie', { op: 'seoRequested', urls: [item.url], requested: false }); }}>
            <Text style={styles.secondaryText}>Cofnij</Text>
          </TouchableOpacity>
        )}
        {!item.indexed && !item.done && (
          <TouchableOpacity style={styles.submit} onPress={() => { void submit(item.url); }}>
            <Feather name="send" size={14} color={colors.background.primary} />
            <Text style={styles.primaryText}>Zgłoś</Text>
          </TouchableOpacity>
        )}
      </View>
    </View>
  );

  const today = schedule?.today;
  const done = today ? today.items.filter((item) => item.done || item.indexed).length : 0;
  const shown = schedule ? schedule.upcoming.reduce((sum, day) => sum + day.items.length, 0) : 0;

  return (
    <View style={styles.container}>
      <ScrollView
        contentContainerStyle={{ padding: spacing.md, gap: spacing.md, paddingBottom: spacing.xxl }}
        refreshControl={<RefreshControl refreshing={refreshing} tintColor={colors.primary.gold} onRefresh={() => { setRefreshing(true); void load(); }} />}
      >
        {state.sites.length > 1 && (
          <View style={styles.chips}>
            {state.sites.map((option) => (
              <TouchableOpacity key={option.key} style={[styles.chip, state.site === option.key && styles.chipActive]}
                onPress={() => {
                  if (state.site === option.key) return;
                  setLoading(true);
                  setState(null);
                  setSite(option.own ? '' : option.key);
                }}>
                <Text style={[styles.chipText, state.site === option.key && { color: colors.primary.gold }]}>{option.key}</Text>
              </TouchableOpacity>
            ))}
          </View>
        )}
        <Text style={styles.muted}>
          Google przyjmuje ok. 10 próśb o zindeksowanie dziennie (osobno dla każdej domeny). Lista zaczyna się od stron najważniejszych dla ruchu.
          „Zgłoś” kopiuje adres i otwiera Search Console — tam stuknij „Poproś o zindeksowanie”.
        </Text>
        {!schedule && <Text style={styles.warning}>Harmonogram zgłoszeń jest niedostępny{state.scheduleProblem ? `: ${state.scheduleProblem}` : '.'}</Text>}
        {schedule && !schedule.googleConnected && (
          <Text style={styles.warning}>Bez połączenia z Google Search Console lista nie sprawdza, które strony są już w indeksie — połącz Google w ustawieniach marketingu w CRM.</Text>
        )}

        {schedule?.summary && (
          <View style={styles.chips}>
            <Badge text={`W indeksie: ${schedule.summary.indexed} z ${schedule.summary.total}`} color={colors.status.success} />
            <Badge text={`Czeka na Google: ${schedule.summary.waiting}`} color={colors.status.info} />
            <Badge text={`Do zgłoszenia: ${schedule.summary.queue}`} color={colors.text.secondary} />
            <Badge text={`Błędy: ${schedule.summary.errors}`} color={schedule.summary.errors ? colors.status.warning : colors.text.tertiary} />
          </View>
        )}
        {schedule?.phase === 'submitted' && (
          <Text style={[styles.banner, { borderColor: colors.status.info }]}>
            Wszystkie strony zgłoszone{schedule.phaseAt ? ` (${dateLabel(schedule.phaseAt)})` : ''} — czekam, aż Google je zindeksuje. Sprawdzam codziennie i dam znać,
            gdy indeksowanie się zakończy albo pojawi się błąd.
          </Text>
        )}
        {schedule?.phase === 'done' && (
          <Text style={[styles.banner, { borderColor: colors.status.success }]}>
            Indeksowanie zakończone{schedule.phaseAt ? ` ${dateLabel(schedule.phaseAt)}` : ''}.
            {schedule.summary?.errors ? ` Zostały błędy do poprawy: ${schedule.summary.errors} — niżej.` : ' Wszystkie strony są w indeksie Google.'}
            {' '}Harmonogram czuwa — wróci sam przy nowych lub zmienionych stronach i da znać o błędach.
          </Text>
        )}

        {schedule && today && (
          <View style={styles.card}>
            <Text style={styles.title}>{seoDayLabel(today.day, today.day)}</Text>
            {today.status === 'ready' && today.items.length > 0 && (
              <View style={{ gap: 4 }}>
                <Text style={styles.body}>Zgłoszono {done} z {today.items.length}</Text>
                <View style={styles.progress}>
                  <View style={[styles.progressFill, { flex: done }]} />
                  <View style={{ flex: today.items.length - done }} />
                </View>
              </View>
            )}
            {today.status === 'preparing' && (
              <View style={{ flexDirection: 'row', gap: spacing.sm, alignItems: 'center' }}>
                <ActivityIndicator color={colors.primary.gold} />
                <Text style={[styles.muted, { flex: 1 }]}>Przygotowuję listę — sprawdzam w Google, których stron jeszcze nie ma w indeksie (zwykle do minuty).</Text>
              </View>
            )}
            {today.status === 'failed' && <Text style={[styles.body, { color: colors.status.error }]}>{today.error || 'Nie udało się przygotować listy.'}</Text>}
            {today.status === 'none' && (
              <Text style={styles.muted}>
                {schedule.enabled ? `Lista na dziś pojawi się o ${schedule.sendHour}:00 — podgląd w planie poniżej.` : 'Harmonogram jest wyłączony — listę na dziś możesz przygotować teraz.'}
              </Text>
            )}
            {(today.status === 'none' || today.status === 'failed') && schedule.canEdit && (
              <TouchableOpacity style={styles.primary} onPress={prepare}>
                <Feather name="calendar" size={16} color={colors.background.primary} />
                <Text style={styles.primaryText}>{today.status === 'failed' ? 'Spróbuj ponownie' : 'Przygotuj listę na dziś teraz'}</Text>
              </TouchableOpacity>
            )}
            {today.status === 'ready' && today.items.length === 0 && (
              <Text style={styles.muted}>
                {state.requestedToday >= schedule.dailyLimit ? 'Dzisiejszy limit zgłoszeń jest już wykorzystany — kolejne strony jutro.'
                  : schedule.phase === 'done' ? 'Indeksowanie zakończone — dziś nie ma nic do zgłoszenia.'
                    : 'Wszystkie strony są w indeksie albo zgłoszone — dziś nie ma nic do zgłoszenia.'}
              </Text>
            )}
            {today.status === 'ready' && today.items.map((item, index) => renderItem(item, index))}
            {today.status === 'ready' && (
              <Text style={styles.muted}>Dziś oznaczono jako zgłoszone: {state.requestedToday} / ok. {schedule.dailyLimit}</Text>
            )}
          </View>
        )}

        {schedule && (
          <View style={styles.card}>
            <Text style={styles.title}>Plan na kolejne dni</Text>
            <Text style={styles.muted}>
              {schedule.remaining
                ? `W kolejce ${schedule.remaining} ${seoPagesWord(schedule.remaining)} — ok. ${schedule.daysNeeded} ${schedule.daysNeeded === 1 ? 'dzień' : 'dni'} przy ${schedule.dailyLimit} dziennie. Przed każdą listą CRM sprawdza w Google, które strony są już w indeksie, więc plan może się skrócić.`
                : 'Kolejka jest pusta — nowe i zmienione strony wejdą do niej same.'}
            </Text>
            {schedule.upcoming.map((day, index) => {
              const open = (toggledDays[day.day] ?? false) !== (index === 0);
              return (
                <View key={day.day} style={{ gap: spacing.xs }}>
                  <TouchableOpacity style={styles.dayHeader} onPress={() => setToggledDays((current) => ({ ...current, [day.day]: !(current[day.day] ?? false) }))}>
                    <Feather name={open ? 'chevron-down' : 'chevron-right'} size={16} color={colors.text.secondary} />
                    <Text style={[styles.body, { flex: 1 }]}>
                      {seoDayLabel(day.day, schedule.today.day)}{day.day === schedule.today.day ? ' (podgląd)' : ''} — {day.items.length} {seoPagesWord(day.items.length)}
                    </Text>
                  </TouchableOpacity>
                  {open && day.items.map((item) => renderItem(item, null))}
                </View>
              );
            })}
            {schedule.remaining > shown && <Text style={styles.muted}>…i kolejne {schedule.remaining - shown} w dalszych dniach.</Text>}
          </View>
        )}

        {schedule && schedule.needsFix.length > 0 && (
          <View style={styles.card}>
            <Text style={styles.title}>Błędy i problemy ({schedule.needsFix.length})</Text>
            <Text style={styles.muted}>
              Tych stron harmonogram nie zgłasza, dopóki nie usuniesz przyczyny. Po poprawce stuknij „Sprawdź w Google” — gdy problem ustąpi, strona wróci do kolejki.
            </Text>
            {schedule.needsFix.map((item) => (
              <View key={item.url} style={styles.item}>
                <Text style={styles.body}>{item.label}</Text>
                <Text style={styles.path} numberOfLines={1}>{item.path}</Text>
                <Text style={[styles.muted, { color: colors.status.warning }]}>{item.reason}</Text>
                {!!item.since && <Text style={styles.muted}>od {dateLabel(item.since)}</Text>}
                <View style={styles.actions}>
                  {schedule.canEdit && schedule.googleConnected && (
                    <TouchableOpacity style={styles.smallButton}
                      onPress={() => { void run('Sprawdzam w Google', { op: 'seoInspect', urls: [item.url] }); }}>
                      <Text style={styles.secondaryText}>Sprawdź w Google</Text>
                    </TouchableOpacity>
                  )}
                  <TouchableOpacity style={styles.smallButton} onPress={() => openConsole(item.url)}>
                    <Text style={styles.secondaryText}>Search Console</Text>
                  </TouchableOpacity>
                </View>
              </View>
            ))}
          </View>
        )}

        {schedule?.events && schedule.events.length > 0 && (
          <View style={styles.card}>
            <TouchableOpacity style={styles.dayHeader} onPress={() => setJournalOpen((open) => !open)}>
              <Feather name={journalOpen ? 'chevron-down' : 'chevron-right'} size={16} color={colors.text.secondary} />
              <Text style={[styles.title, { flex: 1 }]}>Dziennik</Text>
              <Text style={styles.muted}>{schedule.events.length}</Text>
            </TouchableOpacity>
            {journalOpen && schedule.events.slice(0, 25).map((event) => (
              <View key={event.id} style={styles.item}>
                <Text style={styles.muted}>{stampLabel(event.at)} · {EVENT_KINDS[event.kind] || event.kind}{event.byName ? ` · ${event.byName}` : ''}</Text>
                {!!event.path && <Text style={styles.path} numberOfLines={1}>{event.path}</Text>}
                <Text style={styles.body}>{event.message}</Text>
              </View>
            ))}
          </View>
        )}

        {schedule && (
          <View style={styles.card}>
            <Text style={styles.title}>Harmonogram</Text>
            {schedule.canEdit ? (
              <>
                <View style={styles.settingRow}>
                  <Text style={[styles.body, { flex: 1 }]}>Codziennie przygotowuj listę</Text>
                  <Switch value={schedule.enabled} onValueChange={(value) => save({ enabled: value })}
                    trackColor={{ true: colors.primary.gold, false: colors.border.default }} />
                </View>
                <Text style={styles.label}>Godzina listy</Text>
                <View style={styles.chips}>
                  {HOURS.map((hour) => (
                    <TouchableOpacity key={hour} style={[styles.chip, schedule.sendHour === hour && styles.chipActive]}
                      onPress={() => { if (schedule.sendHour !== hour) save({ sendHour: hour }); }}>
                      <Text style={[styles.chipText, schedule.sendHour === hour && { color: colors.primary.gold }]}>{hour}:00</Text>
                    </TouchableOpacity>
                  ))}
                </View>
                <View style={styles.settingRow}>
                  <Text style={[styles.body, { flex: 1 }]}>Stron dziennie</Text>
                  <TouchableOpacity style={styles.iconButton} disabled={schedule.dailyLimit <= 1} onPress={() => save({ dailyLimit: schedule.dailyLimit - 1 })}>
                    <Feather name="minus" size={16} color={schedule.dailyLimit <= 1 ? colors.text.tertiary : colors.primary.gold} />
                  </TouchableOpacity>
                  <Text style={[styles.bodyStrong, { minWidth: 28, textAlign: 'center' }]}>{schedule.dailyLimit}</Text>
                  <TouchableOpacity style={styles.iconButton} disabled={schedule.dailyLimit >= 12} onPress={() => save({ dailyLimit: schedule.dailyLimit + 1 })}>
                    <Feather name="plus" size={16} color={schedule.dailyLimit >= 12 ? colors.text.tertiary : colors.primary.gold} />
                  </TouchableOpacity>
                </View>
                <View style={styles.settingRow}>
                  <Text style={[styles.body, { flex: 1 }]}>Powiadamiaj mnie</Text>
                  <Switch value={schedule.notifyMe} onValueChange={(value) => save({ notifyMe: value })}
                    trackColor={{ true: colors.primary.gold, false: colors.border.default }} />
                </View>
              </>
            ) : <Text style={styles.muted}>Harmonogram zmienia osoba z uprawnieniem do edycji strony WWW.</Text>}
            <Text style={styles.muted}>
              {schedule.recipients.length
                ? `Powiadomienie o liście: ${schedule.recipients.map((recipient) => recipient.name).join(', ')}. Dochodzi między 8:00 a 15:00.`
                : 'Nikt nie dostaje powiadomienia o liście — włącz „Powiadamiaj mnie”.'}
            </Text>
          </View>
        )}
      </ScrollView>

      <Modal visible={busy !== null} transparent animationType="fade">
        <View style={styles.modalBackdrop}>
          <View style={[styles.modal, { alignItems: 'center' }]}>
            <ActivityIndicator color={colors.primary.gold} size="large" />
            <Text style={styles.body}>{busy}…</Text>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background.primary },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.background.primary, padding: spacing.lg },
  card: { gap: spacing.sm, padding: spacing.md, borderRadius: borderRadius.lg, backgroundColor: colors.background.tertiary, borderWidth: 1, borderColor: colors.border.default },
  title: { color: colors.text.primary, fontFamily: typography.fontFamilies.heading, textTransform: 'uppercase', fontSize: 16, fontWeight: '400' },
  item: { gap: spacing.xs, paddingVertical: spacing.sm, borderTopWidth: 1, borderTopColor: colors.border.default },
  number: { width: 22, textAlign: 'right', color: colors.text.tertiary, fontSize: typography.fontSizes.xs, paddingTop: 2 },
  actions: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, flexWrap: 'wrap' },
  body: { color: colors.text.primary, fontSize: typography.fontSizes.sm },
  bodyStrong: { color: colors.text.primary, fontSize: typography.fontSizes.sm, fontWeight: typography.fontWeights.semibold },
  path: { color: colors.primary.gold, fontSize: typography.fontSizes.xs },
  muted: { color: colors.text.tertiary, fontSize: typography.fontSizes.xs },
  label: { color: colors.text.secondary, fontSize: typography.fontSizes.xs },
  warning: { color: colors.status.warning, fontSize: typography.fontSizes.xs },
  banner: { color: colors.text.primary, fontSize: typography.fontSizes.sm, borderWidth: 1, borderRadius: borderRadius.md, padding: spacing.sm },
  badge: { borderWidth: 1, borderRadius: borderRadius.full, paddingHorizontal: 8, paddingVertical: 1 },
  badgeText: { fontSize: 11 },
  progress: { flexDirection: 'row', height: 6, borderRadius: 3, backgroundColor: colors.border.default, overflow: 'hidden' },
  progressFill: { height: 6, backgroundColor: colors.status.success },
  dayHeader: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, paddingVertical: spacing.xs },
  settingRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: { paddingHorizontal: spacing.sm, paddingVertical: 4, borderRadius: borderRadius.md, borderWidth: 1, borderColor: colors.border.default },
  chipActive: { borderColor: colors.primary.gold, backgroundColor: 'rgba(211,187,115,0.12)' },
  chipText: { color: colors.text.secondary, fontSize: typography.fontSizes.xs },
  iconButton: { padding: spacing.xs + 2, borderRadius: borderRadius.md, borderWidth: 1, borderColor: colors.border.hover },
  smallButton: { paddingHorizontal: spacing.sm, paddingVertical: spacing.xs + 2, borderRadius: borderRadius.md, borderWidth: 1, borderColor: colors.border.hover },
  submit: { flexDirection: 'row', gap: 6, alignItems: 'center', backgroundColor: colors.primary.gold, paddingHorizontal: spacing.md, paddingVertical: spacing.xs + 2, borderRadius: borderRadius.md },
  primary: { flexDirection: 'row', gap: 6, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primary.gold, paddingVertical: spacing.sm + 2, borderRadius: borderRadius.md },
  primaryText: { color: colors.background.primary, fontWeight: typography.fontWeights.semibold, fontSize: typography.fontSizes.sm },
  secondary: { flexDirection: 'row', gap: 6, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: colors.border.hover, paddingVertical: spacing.sm + 2, borderRadius: borderRadius.md },
  secondaryText: { color: colors.primary.gold, fontSize: typography.fontSizes.xs },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', alignItems: 'center', justifyContent: 'center', padding: spacing.lg },
  modal: { width: '100%', backgroundColor: colors.background.elevated, borderRadius: borderRadius.xl, padding: spacing.lg, gap: spacing.sm },
});
