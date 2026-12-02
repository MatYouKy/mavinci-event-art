import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Feather } from '@expo/vector-icons';

import { Sheet } from '../Inquiries/InquiryKit';
import { supabase } from '../../lib/supabase';
import { parseScheduleContext } from '../../lib/scheduleContext';
import {
  PREPARATION_STATUS_LABELS,
  firstOpenStep,
  parseEventPreparation,
  preparationIssues,
  preparationProgress,
  preparationSteps,
  type PreparationStatus,
  type PreparationStep,
  type PreparationTab,
  type PreparationTone,
} from '../../lib/eventPreparation';
import { colors, spacing } from '../../theme';

/*
 * „Przygotowanie eventu” w telefonie — ten sam kreator co w CRM (`EventPreparationWizard`) i na Macu (`EventPreparationView`):
 * ramy czasowe → sprzęt → stanowiska i kierownik → ludzie → logistyka → kontrola i wysyłka. Dane: `get_event_preparation`
 * i `get_event_schedule_context`, kroki liczy wspólny `lib/eventPreparation.ts` (kopia CRM). Niczego nie blokuje: każdy krok
 * można otworzyć w dowolnej chwili, „Otwórz …” zamyka okno i przełącza zakładkę eventu (tylko zakładki dostępne dla osoby).
 */

type IconName = React.ComponentProps<typeof Feather>['name'];

const STATUS_COLORS: Record<PreparationStatus, string> = {
  done: '#22c55e',
  attention: '#f59e0b',
  todo: colors.primary.gold,
  none: colors.text.tertiary,
};
const TONE: Record<PreparationTone, { icon: IconName; color: string }> = {
  ok: { icon: 'check', color: '#4ade80' },
  warn: { icon: 'alert-triangle', color: '#f59e0b' },
  bad: { icon: 'x-circle', color: '#f87171' },
  info: { icon: 'info', color: colors.text.tertiary },
};

type Loaded = { steps: PreparationStep[]; progress: { done: number; total: number }; current: number };

export default function EventPreparationButton({
  eventId,
  canOpen,
  onOpenTab,
}: {
  eventId: string;
  /** Czy osoba ma w tym widoku zakładkę dla kroku (Harmonogram, Sprzęt, Zespół, Logistyka). */
  canOpen: (tab: PreparationTab) => boolean;
  onOpenTab: (tab: PreparationTab) => void;
}) {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const [help, setHelp] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    const [prep, day] = await Promise.all([
      supabase.rpc('get_event_preparation', { p_event_id: eventId }),
      supabase.rpc('get_event_schedule_context', { p_event_id: eventId }),
    ]);
    const data = prep.error ? null : parseEventPreparation(prep.data);
    if (!data) {
      setError(prep.error?.message || 'Brak danych przygotowania eventu.');
      setLoading(false);
      return;
    }
    const steps = preparationSteps(data, preparationIssues(data, day.error ? null : parseScheduleContext(day.data)));
    setLoaded({ steps, progress: preparationProgress(steps), current: firstOpenStep(steps) });
    setLoading(false);
  }, [eventId]);

  // Przy każdym otwarciu — świeży stan (po zmianach w zakładkach).
  useEffect(() => {
    if (!open) return;
    setSelected(null);
    setHelp(false);
    void load();
  }, [open, load]);

  const steps = loaded?.steps ?? [];
  const index = steps.length ? Math.min(Math.max(selected ?? loaded?.current ?? 0, 0), steps.length - 1) : 0;
  const go = (next: number) => {
    setSelected(next);
    setHelp(false);
  };
  const openTab = (tab: PreparationTab) => {
    setOpen(false);
    onOpenTab(tab);
  };

  const mark = (step: PreparationStep) => {
    const color = STATUS_COLORS[step.status];
    const filled = step.status === 'done' || step.status === 'attention';
    return (
      <View style={[styles.mark, { borderColor: color }, filled && { backgroundColor: color }]}>
        {step.status === 'done' ? <Feather name="check" size={13} color="#111111" /> : null}
        {step.status === 'attention' ? <Feather name="alert-circle" size={13} color="#111111" /> : null}
        {step.status === 'none' ? <Feather name="minus" size={13} color={color} /> : null}
        {step.status === 'todo' ? <Text style={[styles.markNumber, { color }]}>{step.number}</Text> : null}
      </View>
    );
  };

  const stepRow = (step: PreparationStep, position: number) => {
    const active = position === index;
    const color = STATUS_COLORS[step.status];
    return (
      <View key={step.key} style={[styles.step, active && styles.stepActive]}>
        <TouchableOpacity onPress={() => go(position)} style={styles.stepHead} accessibilityRole="button"
          accessibilityState={{ expanded: active }}
          accessibilityLabel={`Krok ${step.number}: ${step.title}, ${PREPARATION_STATUS_LABELS[step.status]}. ${step.summary}`}>
          {mark(step)}
          <View style={styles.flex}>
            <View style={styles.titleRow}>
              <Text style={[styles.stepTitle, step.status === 'none' && styles.muted]}>{step.number}. {step.title}</Text>
              <View style={[styles.pill, { backgroundColor: color + '22' }]}>
                <Text style={[styles.pillText, { color }]}>{PREPARATION_STATUS_LABELS[step.status]}</Text>
              </View>
            </View>
            <Text style={styles.summary}>{step.summary}</Text>
          </View>
          <Feather name={active ? 'chevron-up' : 'chevron-down'} size={16} color={colors.text.tertiary} />
        </TouchableOpacity>
        {active ? (
          <View style={styles.stepBody}>
            {step.facts.map((fact, factIndex) => (
              <View key={factIndex} style={styles.fact}>
                <Feather name={TONE[fact.tone].icon} size={13} color={TONE[fact.tone].color} style={styles.factIcon} />
                <Text style={styles.factText}>{fact.text}</Text>
              </View>
            ))}
            <View style={styles.actions}>
              {canOpen(step.tab) ? (
                <TouchableOpacity onPress={() => openTab(step.tab)} style={styles.primary} accessibilityRole="button">
                  <Text style={styles.primaryText}>Otwórz: {step.tabLabel}</Text>
                </TouchableOpacity>
              ) : null}
              {step.key === 'control' && canOpen('team') ? (
                <TouchableOpacity onPress={() => openTab('team')} style={styles.secondary} accessibilityRole="button">
                  <Text style={styles.secondaryText}>Wyślij timeline: Zespół</Text>
                </TouchableOpacity>
              ) : null}
              <TouchableOpacity onPress={() => setHelp((value) => !value)} style={styles.link} accessibilityRole="button"
                accessibilityState={{ expanded: help }}>
                <Feather name="help-circle" size={13} color={colors.primary.gold} />
                <Text style={styles.linkText}>Po co ten krok?</Text>
              </TouchableOpacity>
            </View>
            {help ? <Text style={styles.help}>{step.help}</Text> : null}
          </View>
        ) : null}
      </View>
    );
  };

  const footer = (
    <View style={styles.footer}>
      <TouchableOpacity onPress={() => go(index - 1)} disabled={!steps.length || index === 0}
        style={[styles.nav, (!steps.length || index === 0) && styles.disabled]} accessibilityRole="button">
        <Feather name="chevron-left" size={15} color={colors.text.primary} />
        <Text style={styles.navText}>Wstecz</Text>
      </TouchableOpacity>
      <Text style={styles.position}>{steps.length ? `Krok ${index + 1} z ${steps.length}` : ''}</Text>
      <TouchableOpacity onPress={() => go(index + 1)} disabled={!steps.length || index >= steps.length - 1}
        style={[styles.nav, (!steps.length || index >= steps.length - 1) && styles.disabled]} accessibilityRole="button">
        <Text style={styles.navText}>Dalej</Text>
        <Feather name="chevron-right" size={15} color={colors.text.primary} />
      </TouchableOpacity>
      <TouchableOpacity onPress={() => setOpen(false)} style={styles.nav} accessibilityRole="button">
        <Text style={styles.navText}>Zamknij</Text>
      </TouchableOpacity>
    </View>
  );

  return (
    <>
      <TouchableOpacity onPress={() => setOpen(true)} accessibilityRole="button" accessibilityLabel="Przygotowanie eventu krok po kroku"
        style={styles.button}>
        <Text style={styles.buttonTitle}>Przygotowanie eventu →</Text>
        <Text style={styles.buttonText}>Krok po kroku: fazy, sprzęt, stanowiska, ludzie, logistyka, kontrola i wysyłka</Text>
      </TouchableOpacity>
      <Sheet visible={open} title="Przygotowanie eventu" width={640} onClose={() => setOpen(false)} footer={footer}
        subtitle="W dowolnej kolejności — nic nie blokuje, kreator podpowiada i prowadzi do właściwej zakładki.">
        <View style={styles.headRow}>
          {loaded ? (
            <View style={styles.progress}>
              <Text style={styles.progressText}>{loaded.progress.done}/{loaded.progress.total} gotowe</Text>
            </View>
          ) : <View style={styles.flex} />}
          <TouchableOpacity onPress={() => void load()} disabled={loading} style={styles.refresh} accessibilityRole="button" accessibilityLabel="Odśwież">
            {loading ? <ActivityIndicator size="small" color={colors.primary.gold} /> : <Feather name="refresh-cw" size={15} color={colors.primary.gold} />}
          </TouchableOpacity>
        </View>
        {error ? (
          <View style={styles.error} accessibilityLiveRegion="polite">
            <Text style={styles.errorText}>Nie udało się wczytać stanu przygotowania.</Text>
            <Text style={styles.summary}>{error}</Text>
            <TouchableOpacity onPress={() => void load()} accessibilityRole="button">
              <Text style={styles.linkText}>Spróbuj ponownie</Text>
            </TouchableOpacity>
          </View>
        ) : null}
        {!loaded && loading ? <ActivityIndicator color={colors.primary.gold} style={styles.loader} /> : null}
        {steps.map(stepRow)}
      </Sheet>
    </>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  muted: { color: colors.text.tertiary },
  disabled: { opacity: 0.35 },
  button: { marginHorizontal: 16, marginTop: 12, padding: 12, borderRadius: 10, backgroundColor: colors.background.secondary },
  buttonTitle: { color: colors.primary.gold, fontWeight: '600' },
  buttonText: { color: colors.text.secondary, fontSize: 12, marginTop: 2 },
  headRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  progress: { paddingHorizontal: 10, paddingVertical: 3, borderRadius: 12, backgroundColor: colors.primary.gold + '22' },
  progressText: { color: colors.primary.gold, fontSize: 12, fontWeight: '600' },
  refresh: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.background.secondary },
  loader: { paddingVertical: spacing.lg },
  error: { gap: 4, padding: 10, borderRadius: 10, borderWidth: 1, borderColor: colors.status.error },
  errorText: { color: colors.text.primary, fontSize: 13 },
  step: { padding: 10, borderRadius: 10, gap: 8 },
  stepActive: { backgroundColor: colors.background.secondary },
  stepHead: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, minHeight: 40 },
  mark: { width: 26, height: 26, borderRadius: 13, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  markNumber: { fontSize: 12, fontWeight: '700' },
  titleRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6 },
  stepTitle: { color: colors.text.primary, fontSize: 14, fontWeight: '600' },
  pill: { paddingHorizontal: 7, paddingVertical: 1, borderRadius: 8 },
  pillText: { fontSize: 10, fontWeight: '700' },
  summary: { color: colors.text.secondary, fontSize: 12, marginTop: 2 },
  stepBody: { gap: 6, paddingLeft: 36 },
  fact: { flexDirection: 'row', alignItems: 'flex-start', gap: 6 },
  factIcon: { marginTop: 2 },
  factText: { flex: 1, color: colors.text.primary, fontSize: 13, lineHeight: 18 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8, marginTop: 4 },
  primary: { minHeight: 36, justifyContent: 'center', paddingHorizontal: 12, borderRadius: 8, backgroundColor: colors.primary.gold },
  primaryText: { color: colors.background.primary, fontSize: 13, fontWeight: '600' },
  secondary: { minHeight: 36, justifyContent: 'center', paddingHorizontal: 12, borderRadius: 8, borderWidth: 1, borderColor: colors.primary.gold + '4d' },
  secondaryText: { color: colors.primary.gold, fontSize: 13 },
  link: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 36 },
  linkText: { color: colors.primary.gold, fontSize: 12 },
  help: { color: colors.text.secondary, fontSize: 12, lineHeight: 17 },
  footer: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm, flexWrap: 'wrap' },
  nav: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 38, paddingHorizontal: 10, borderRadius: 8, backgroundColor: colors.background.secondary },
  navText: { color: colors.text.primary, fontSize: 13 },
  position: { color: colors.text.tertiary, fontSize: 12 },
});
