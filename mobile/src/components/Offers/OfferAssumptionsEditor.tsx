import React, { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, Switch, Text, TextInput, View, useWindowDimensions } from 'react-native';

import { Label, SelectField, Sheet, SheetActions, SmallButton, kit, useNotice } from '../Inquiries/InquiryKit';
import {
  EVENT_ASSUMPTION_AI_INSTRUCTIONS_MAX_LENGTH, EVENT_ASSUMPTION_OPTIONS, EVENT_ASSUMPTION_VALUE_MAX_LENGTH, EVENT_GOAL_MAX_LENGTH,
  getEventAssumptionOption, syncGuestCountAssumptions, type EventAssumptionItem, type EventAssumptionKey,
} from '../../lib/eventAssumptions';
import { assumptionsAI, assumptionsEditor, saveAssumptions, type OfferDetail } from '../../lib/offersApi';
import { colors, glow, shade, spacing, typography, withAlpha } from '../../theme';

/*
 * „Założenia eventu” oferty — 1:1 z oknem na Macu (`OfferAssumptionsSheet`) i edytorem w CRM (`EventAssumptionsEditor`):
 * trzy karty do PDF (kategoria, własny tytuł, liczbowy znacznik, treść z limitem), karta liczby gości z informacji
 * podstawowych, cel eventu i „Zaproponuj z AI” (`assumptionsAI` → `assist-inquiry`, `draft_offer_assumptions`: ustalenia
 * i analizy zapytania, korespondencja, pozycje oferty, liczba osób i Twoje wskazówki). Propozycja AI trafia do pól —
 * zapis dopiero „Zapisz” (`assumptionsSave`).
 */

type Notice = ReturnType<typeof useNotice>;

export function OfferAssumptionsEditor({ offerId, visible, notice, onClose, onSaved, startWithAI = false }: {
  offerId: string;
  visible: boolean;
  notice: Notice;
  onClose: () => void;
  onSaved: (detail: OfferDetail) => void;
  /** Otwarcie od razu z panelem „Zaproponuj z AI”. */
  startWithAI?: boolean;
}) {
  const { width } = useWindowDimensions();
  const [items, setItems] = useState<EventAssumptionItem[] | null>(null);
  const [goal, setGoal] = useState('');
  const [guestCount, setGuestCount] = useState<number | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [aiOpen, setAiOpen] = useState(false);
  const [instructions, setInstructions] = useState('');
  const [withGoal, setWithGoal] = useState(true);
  const [sources, setSources] = useState<string | null>(null);

  useEffect(() => {
    if (!visible) return;
    let active = true;
    setItems(null);
    setLoadError(null);
    setSources(null);
    setAiOpen(startWithAI);
    setInstructions('');
    assumptionsEditor(offerId)
      .then((value) => {
        if (!active) return;
        setItems(value.items);
        setGoal(value.goal);
        setGuestCount(value.guestCount);
      })
      .catch((cause) => { if (active) setLoadError(cause instanceof Error ? cause.message : 'Nie udało się pobrać założeń.'); });
    return () => { active = false; };
  }, [visible, offerId, startWithAI]);

  const generate = async () => {
    if (!items) return;
    const proposal = await notice.run('AI przygotowuje założenia… (do 2 minut)', () => assumptionsAI(offerId, {
      items, goal, instructions: instructions.trim(), generateGoal: withGoal,
    }));
    if (!proposal) return;
    if (proposal.items.length !== 3) {
      notice.notify('AI nie przygotowało trzech kompletnych założeń. Spróbuj ponownie.', true);
      return;
    }
    setItems(syncGuestCountAssumptions(proposal.items, guestCount));
    if (withGoal && proposal.goal) setGoal(proposal.goal.slice(0, EVENT_GOAL_MAX_LENGTH));
    setSources(proposal.sources);
    setAiOpen(false);
    notice.notify(withGoal ? 'AI uzupełniło wybrane założenia i cel eventu — sprawdź i zapisz.' : 'AI uzupełniło wybrane założenia — sprawdź i zapisz.');
  };

  const save = async () => {
    if (!items) return;
    const detail = await notice.run('Zapisywanie założeń…', () => saveAssumptions(offerId, items, goal.trim()), 'Założenia eventu zapisane');
    if (detail) onSaved(detail);
  };

  const used = new Set((items || []).map((item) => item.key));
  const busy = Boolean(notice.busy);

  return (
    <Sheet visible={visible} title="Założenia eventu" width={Math.min(820, width - 32)} onClose={() => { if (!busy) onClose(); }}
      subtitle="Trzy najważniejsze informacje o realizacji — te same karty i liczbowe znaczniki trafią do oferty PDF."
      footer={<SheetActions onCancel={onClose} onConfirm={() => void save()} label="Zapisz" disabled={!items || busy} saving={busy} />}>
      {loadError ? <Text style={styles.error}>{loadError}</Text> : !items ? <ActivityIndicator color={colors.primary.gold} /> : (
        <>
          {aiOpen ? (
            <View style={styles.aiBox}>
              <View style={kit.between}>
                <Text style={styles.aiTitle}>Zaproponuj założenia z AI</Text>
                <SmallButton label="Zamknij" icon="x" onPress={() => setAiOpen(false)} />
              </View>
              <Text style={styles.muted}>
                AI uzupełni trzy wybrane karty w tej samej kolejności. Wykorzysta ustalenia, historię analiz zapytania, zatwierdzone podsumowanie,
                korespondencję oraz pozycje oferty. Brakujące fakty oznaczy do doprecyzowania.
              </Text>
              {items.map((item, index) => (
                <Text key={`${index}-${item.key}`} style={styles.accent}>{index + 1}. {item.label || getEventAssumptionOption(item.key).label}</Text>
              ))}
              <View style={styles.switchRow}>
                <Text style={[styles.text, styles.flex]}>Uzupełnij również cel eventu</Text>
                <Switch value={withGoal} onValueChange={setWithGoal} trackColor={{ false: shade(0.4), true: colors.primary.gold }} thumbColor={colors.white} />
              </View>
              <Label>Wskazówki (opcjonalnie)</Label>
              <TextInput value={instructions} onChangeText={(value) => setInstructions(value.slice(0, EVENT_ASSUMPTION_AI_INSTRUCTIONS_MAX_LENGTH))}
                style={[kit.input, kit.multiline]} multiline textAlignVertical="top" placeholderTextColor={colors.text.tertiary}
                placeholder="Np. konferencja: podkreśl, że systemy liniowe dają każdemu na sali doskonały dźwięk. Ton profesjonalny, bez sloganów." />
              <Text style={styles.muted}>Propozycja zastąpi treść trzech kart{withGoal ? ' i cel eventu' : ''}. Zapisujesz ją sam przyciskiem „Zapisz”.</Text>
              <View style={kit.row}><SmallButton label="Przygotuj propozycję" icon="zap" primary disabled={busy} onPress={() => void generate()} /></View>
            </View>
          ) : (
            <View style={kit.row}><SmallButton label="Zaproponuj z AI" icon="zap" primary onPress={() => setAiOpen(true)} /></View>
          )}
          {sources ? <Text style={styles.muted}>{sources}</Text> : null}
          {guestCount != null && !used.has('guest_count') ? (
            <Text style={styles.muted}>Liczba gości: {guestCount}. Możesz wybrać „Liczba gości” w jednej z trzech kart — wartość uzupełni się automatycznie.</Text>
          ) : null}
          <AssumptionCards items={items} guestCount={guestCount} wide={width >= 900} onChange={setItems} />
          <Label>Cel eventu</Label>
          <TextInput value={goal} onChangeText={(value) => setGoal(value.slice(0, EVENT_GOAL_MAX_LENGTH))} style={[kit.input, kit.multiline]} multiline
            textAlignVertical="top" placeholder="Rezultat, który klient chce osiągnąć…" placeholderTextColor={colors.text.tertiary} />
        </>
      )}
    </Sheet>
  );
}

/**
 * Trzy karty założeń do PDF (kategoria, własny tytuł, liczbowy znacznik, treść z limitem) — w oknie „Założenia eventu” oferty
 * i w kroku „Dane podstawowe” kreatora. Karta liczby gości z liczby osób (zablokowana, gdy liczba jest znana).
 */
export function AssumptionCards({ items, guestCount, wide = false, onChange }: {
  items: EventAssumptionItem[]; guestCount: number | null; wide?: boolean; onChange: (items: EventAssumptionItem[]) => void;
}) {
  const used = new Set(items.map((item) => item.key));
  const update = (index: number, patch: Partial<EventAssumptionItem>) =>
    onChange(items.map((item, position) => (position === index ? { ...item, ...patch } : item)));
  /** Zmiana kategorii karty (jak `onChange` listy w `EventAssumptionsEditor`). */
  const changeKey = (index: number, key: EventAssumptionKey) => {
    const option = getEventAssumptionOption(key);
    onChange(syncGuestCountAssumptions(items.map((item, position) => (position === index ? {
      key,
      label: key === 'custom' ? '' : option.label,
      value: key === 'guest_count' && guestCount != null ? `${guestCount} osób` : option.defaultValue || '',
      badge_value: key === 'guest_count' && guestCount != null ? String(guestCount) : option.defaultBadgeValue || '',
    } : item)), guestCount));
  };
  return (
    <View style={[styles.cards, wide && styles.cardsRow]}>
      {items.map((item, index) => {
        const option = getEventAssumptionOption(item.key);
        const guestLocked = item.key === 'guest_count' && guestCount != null;
        const choices = EVENT_ASSUMPTION_OPTIONS.filter((entry) => entry.key === 'custom' || entry.key === item.key || !used.has(entry.key))
          .map((entry) => ({ id: entry.key, label: entry.key === 'custom' ? 'Własne założenie' : entry.label, detail: entry.question }));
        return (
          <View key={`${index}-${item.key}`} style={[styles.card, wide && styles.cardColumn]}>
            <View style={styles.cardHead}>
              <View style={styles.number}><Text style={styles.numberText}>{index + 1}</Text></View>
              <View style={styles.flex}><SelectField value={item.key} options={choices} onChange={(key) => changeKey(index, key as EventAssumptionKey)} /></View>
            </View>
            {item.key === 'custom' ? (
              <TextInput value={item.label === option.label ? '' : item.label} onChangeText={(value) => update(index, { label: value.slice(0, 80) })}
                style={kit.input} placeholder="Własny tytuł (np. Energia na parkiecie)" placeholderTextColor={colors.text.tertiary} maxLength={80} />
            ) : null}
            {guestLocked ? (
              <Text style={styles.muted}>{guestCount} osób — z liczby osób oferty. Zmień ją w liczbie osób, aby zaktualizować również wycenę.</Text>
            ) : (
              <>
                <Label>Wartość w znaczniku PDF</Label>
                <TextInput value={item.badge_value || ''} onChangeText={(value) => update(index, { badge_value: value.toLocaleUpperCase('pl-PL').slice(0, 7) })}
                  style={kit.input} placeholder={`Np. 180, 6 H, 2 SALE (puste: 0${index + 1})`} placeholderTextColor={colors.text.tertiary}
                  autoCapitalize="characters" maxLength={7} />
                <Label>{option.question || item.label}</Label>
                <TextInput value={item.value} onChangeText={(value) => update(index, { value: value.slice(0, EVENT_ASSUMPTION_VALUE_MAX_LENGTH) })}
                  style={[kit.input, option.multiline && kit.multiline]} multiline={Boolean(option.multiline)} textAlignVertical="top"
                  placeholder={option.placeholder || ''} placeholderTextColor={colors.text.tertiary} maxLength={EVENT_ASSUMPTION_VALUE_MAX_LENGTH} />
                <Text style={styles.counter}>{item.value.length}/{EVENT_ASSUMPTION_VALUE_MAX_LENGTH}</Text>
              </>
            )}
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  text: { color: colors.text.primary, fontSize: typography.fontSizes.md },
  muted: { color: colors.text.tertiary, fontSize: typography.fontSizes.sm },
  accent: { color: colors.primary.gold, fontSize: typography.fontSizes.sm },
  error: { color: colors.status.error, fontSize: typography.fontSizes.sm },
  counter: { alignSelf: 'flex-end', color: colors.text.tertiary, fontSize: typography.fontSizes.xs },
  aiBox: { gap: spacing.sm, padding: spacing.md, borderRadius: 12, backgroundColor: glow(0.04), borderWidth: 1, borderColor: withAlpha(colors.primary.gold, 0.3) },
  aiTitle: { color: colors.text.primary, fontSize: typography.fontSizes.md, fontWeight: typography.fontWeights.semibold },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  cards: { gap: spacing.sm },
  cardsRow: { flexDirection: 'row', alignItems: 'flex-start' },
  card: { gap: 6, padding: spacing.sm, borderRadius: 12, backgroundColor: shade(0.2), borderWidth: 1, borderColor: glow(0.08) },
  cardColumn: { flex: 1 },
  cardHead: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  number: { width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: glow(0.12) },
  numberText: { color: colors.primary.gold, fontSize: typography.fontSizes.sm, fontWeight: typography.fontWeights.semibold },
});
