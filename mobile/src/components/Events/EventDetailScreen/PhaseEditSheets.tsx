import React, { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, Switch, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Feather } from '@expo/vector-icons';

import { DateTimeField, Label, SelectField, Sheet, SheetActions, SmallButton, kit, useNotice, type SelectOption } from '../../Inquiries/InquiryKit';
import { supabase } from '../../../lib/supabase';
import { hoursLabel, isTravelRank, loadPhaseSetup, type PhaseSetup, type PhaseTypeOption } from '../../../lib/eventPhasesApi';
import { withOpacity } from '../../../lib/scheduleTimeline';
import { colors, spacing } from '../../../theme';
import type { Phase } from './TimelineTab';

/*
 * Ustalanie faz w telefonie i na tablecie (zakładka „Timeline”) — 1:1 z oknami „Dodaj nową fazę” i „Edytuj fazę” w CRM
 * (`AddPhaseModal`, `EditPhaseModal`) i na Macu (`AddPhaseSheet`, `EditPhaseSheet`):
 * - nowa faza: typ (kolejność załadunek → rozładunek, domyślny czas albo „z logistyki”), nazwa, opis, podpowiedź godzin
 *   z kolejności faz i zapisanych terminów, „Wpisz godziny ręcznie”, „Ustaw +X h”, dojazd i powrót z czasem z logistyki albo
 *   jako faza oczekująca na trasę (`save_flexible_travel_phase`), kontrola nakładania się z istniejącymi fazami;
 * - edycja: nazwa, opis, kolor (10 kolorów i własny), a w aplikacji także godziny rozpoczęcia i zakończenia (w CRM — przeciąganie
 *   na osi); nakładanie się z inną fazą jest ostrzeżeniem, jak na osi.
 * Zapis jak w CRM: `event_phases` (RLS), okno ładowania i komunikat (`useNotice`, `NoticeScope` w zakładce).
 */

type Notice = ReturnType<typeof useNotice>;

const HOUR_MS = 3_600_000;
const parse = (value: string | null | undefined) => {
  const time = value ? Date.parse(value) : Number.NaN;
  return Number.isFinite(time) ? time : null;
};
const overlapsWith = (phases: Phase[], start: number, end: number, skip?: string) =>
  phases.filter((phase) => {
    if (phase.id === skip) return false;
    const from = parse(phase.start);
    const to = parse(phase.end);
    return from != null && to != null && start < to && end > from;
  });

/** „Montaż — 6 h (360 min)”, „Dojazd — z logistyki”. */
function typeDetail(type: PhaseTypeOption): string {
  if (isTravelRank(type.rank)) return 'z logistyki';
  return type.durationHours ? hoursLabel(type.durationHours * 60) : 'oblicz trasę w logistyce';
}

// ── Nowa faza ──────────────────────────────────────────────────────────────────────────────────────────────────────

export function AddPhaseSheet({
  eventId,
  visible,
  phases,
  notice,
  onClose,
  onSaved,
}: {
  eventId: string;
  visible: boolean;
  /** Wszystkie fazy eventu (kolejność i kontrola nakładania). */
  phases: Phase[];
  notice: Notice;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [setup, setSetup] = useState<PhaseSetup | null>(null);
  const [loadError, setLoadError] = useState('');
  const [typeId, setTypeId] = useState('');
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [automaticTravel, setAutomaticTravel] = useState(true);
  const [timesSet, setTimesSet] = useState(false);
  const [start, setStart] = useState(() => new Date());
  const [end, setEnd] = useState(() => new Date());
  const [endManual, setEndManual] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!visible) return;
    let active = true;
    setSetup(null);
    setLoadError('');
    setTypeId('');
    setName('');
    setDescription('');
    setAutomaticTravel(true);
    setTimesSet(false);
    setEndManual(false);
    setError('');
    loadPhaseSetup(eventId)
      .then((value) => {
        if (active) setSetup(value);
      })
      .catch((cause) => {
        if (active) setLoadError(cause?.message || 'Nie udało się wczytać typów faz.');
      });
    return () => {
      active = false;
    };
  }, [visible, eventId]);

  const types = [...(setup?.phaseTypes ?? [])].sort((a, b) => a.rank - b.rank);
  const type = types.find((item) => item.id === typeId) ?? null;
  const travel = type ? isTravelRank(type.rank) : false;
  const flexible = travel && automaticTravel && type?.durationHours == null;
  const options: SelectOption[] = types.map((item) => ({ id: item.id, label: item.name, detail: typeDetail(item) }));
  const saving = Boolean(notice.busy);

  /** Koniec z domyślnego czasu trwania typu (brak — bez zmiany). */
  const endFor = (from: Date, of: PhaseTypeOption | null = type) =>
    of?.durationHours && of.durationHours > 0 ? new Date(from.getTime() + of.durationHours * HOUR_MS) : null;

  const selectType = (id: string) => {
    const next = types.find((item) => item.id === id);
    if (!next) return;
    setAutomaticTravel(true);
    if (!name.trim() || name === type?.name) setName(next.name);
    const suggestion = setup?.suggestions[id] ?? null;
    const from = parse(suggestion?.start);
    const to = parse(suggestion?.end);
    if (from != null && to != null) {
      setStart(new Date(from));
      setEnd(new Date(to));
      setTimesSet(true);
    } else {
      setTimesSet(false);
    }
    setEndManual(false);
    setError('');
    setTypeId(id);
  };

  const manualTimes = () => {
    const from = parse(setup?.eventStart) ?? Date.now();
    const begin = new Date(from);
    setStart(begin);
    setEnd(endFor(begin) ?? new Date(from + HOUR_MS));
    setEndManual(false);
    setTimesSet(true);
  };

  const changeStart = (value: Date) => {
    setStart(value);
    setError('');
    if (!endManual) {
      const next = endFor(value);
      if (next) setEnd(next);
    }
  };

  const finish = travel && automaticTravel ? endFor(start) ?? end : end;
  const minutes = Math.round((finish.getTime() - start.getTime()) / 60_000);
  const plannedTravel = type?.rank === 2 ? setup?.travel.outbound : setup?.travel.inbound;

  const save = async () => {
    setError('');
    if (!type) { setError('Wybierz typ fazy'); return; }
    const title = name.trim();
    if (!title) { setError('Podaj nazwę fazy'); return; }
    const key = type.rank === 2 ? 'outbound' : 'inbound';
    if (flexible) {
      const done = await notice.run('Zapisywanie fazy…', async () => {
        const { error: rpcError } = await supabase.rpc('save_flexible_travel_phase', {
          p_event_id: eventId, p_key: key, p_name: title, p_description: description.trim(),
        });
        if (rpcError) throw new Error(rpcError.message || 'Nie udało się zapisać fazy elastycznej');
        return true;
      }, 'Faza oczekuje na estymację trasy. Po jej zapisaniu zastosuj czasy w Timeline.');
      if (done) { onSaved(); onClose(); }
      return;
    }
    if (!timesSet) { setError('Podaj czas rozpoczęcia i zakończenia'); return; }
    if (finish.getTime() <= start.getTime()) { setError('Czas zakończenia musi być późniejszy niż rozpoczęcie'); return; }
    const from = start.getTime();
    const to = finish.getTime();
    // Jak w CRM: nowa faza nie może zaczynać się, kończyć ani obejmować istniejącej fazy.
    const overlap = phases.some((phase) => {
      const phaseStart = parse(phase.start);
      const phaseEnd = parse(phase.end);
      if (phaseStart == null || phaseEnd == null) return false;
      return (from >= phaseStart && from < phaseEnd) || (to > phaseStart && to <= phaseEnd) || (from <= phaseStart && to >= phaseEnd);
    });
    if (overlap) { setError('Ta faza nakłada się z istniejącą fazą. Zmień czas.'); return; }
    const done = await notice.run('Tworzenie fazy…', async () => {
      const row: Record<string, unknown> = {
        event_id: eventId,
        phase_type_id: type.id,
        name: title,
        start_time: start.toISOString(),
        end_time: finish.toISOString(),
        sequence_order: phases.length + 1,
      };
      if (description.trim()) row.description = description.trim();
      const { error: insertError } = await supabase.from('event_phases').insert(row);
      if (insertError) throw new Error(insertError.message || 'Błąd podczas tworzenia fazy');
      if (travel && automaticTravel) {
        // Faza jest na osi — wcześniejszy wpis oczekujący na trasę nie jest już potrzebny (jak w CRM).
        await supabase.rpc('save_flexible_travel_phase', { p_event_id: eventId, p_key: key, p_name: null, p_description: '' });
      }
      return true;
    }, 'Faza została utworzona');
    if (done) { onSaved(); onClose(); }
  };

  return (
    <Sheet
      visible={visible}
      title="Dodaj nową fazę"
      onClose={() => { if (!saving) onClose(); }}
      footer={<SheetActions onCancel={onClose} onConfirm={() => void save()} label="Utwórz fazę" saving={saving} disabled={!setup} />}
    >
      {error ? (
        <View style={styles.error} accessibilityLiveRegion="polite">
          <Feather name="alert-circle" size={15} color="#f87171" />
          <Text style={styles.errorText}>{error}</Text>
        </View>
      ) : null}
      {!setup ? (
        loadError ? <Text style={styles.errorText}>{loadError}</Text> : (
          <View style={styles.loading}><ActivityIndicator color={colors.primary.gold} /><Text style={kit.muted}>Wczytywanie typów faz…</Text></View>
        )
      ) : (
        <>
          {setup.source === 'local' ? (
            <Text style={kit.muted}>Brak połączenia z serwerem CRM — bez podpowiedzi godzin i czasów przejazdu z logistyki. Godziny wpisz ręcznie.</Text>
          ) : null}
          <Label>Typ fazy</Label>
          <SelectField value={typeId} options={options} onChange={selectType} placeholder="Wybierz typ fazy" emptyText="Brak aktywnych typów faz." />
          <Label>Nazwa fazy</Label>
          <TextInput value={name} onChangeText={(value) => { setName(value); setError(''); }} style={kit.input}
            placeholder={type?.name ?? 'Wprowadź nazwę'} placeholderTextColor={colors.text.tertiary} maxLength={200} />
          <Label>Opis (opcjonalnie)</Label>
          <TextInput value={description} onChangeText={setDescription} style={[kit.input, kit.multiline]} multiline
            placeholder="Dodatkowe informacje o fazie" placeholderTextColor={colors.text.tertiary} maxLength={2000} />
          {travel ? (
            <View style={styles.switchRow}>
              <Switch value={automaticTravel} onValueChange={(value) => { setAutomaticTravel(value); setError(''); if (value) { const next = endFor(start); if (next) setEnd(next); } }}
                trackColor={{ true: colors.primary.gold, false: colors.background.tertiary }} thumbColor={colors.text.primary} accessibilityLabel="Pobierz czas trwania z logistyki" />
              <Text style={kit.text}>Pobierz czas trwania z logistyki</Text>
            </View>
          ) : null}
          {flexible ? (
            <Text style={styles.info}>
              Możesz zapisać fazę bez godzin. Po obliczeniu trasy i zapisaniu pojazdu w Logistyce zastosuj czasy przejazdu z logistyki w Timeline (CRM albo Mac). Faza pojawi się na osi, gdzie ustawisz jej rozpoczęcie.
            </Text>
          ) : type ? (
            <>
              <Text style={kit.muted}>Podpowiedź uwzględnia kolejność faz, zapisane terminy i domyślne czasy trwania brakujących faz. Możesz zmienić godziny przed zapisem.</Text>
              {!timesSet ? (
                <>
                  <Text style={styles.info}>Brak wyliczonej trasy dla tej części harmonogramu. W Logistyce oblicz trasę i zapisz pojazd albo wpisz godziny ręcznie.</Text>
                  <View style={kit.row}><SmallButton label="Wpisz godziny ręcznie" icon="edit-3" onPress={manualTimes} /></View>
                </>
              ) : null}
              {type.rank === 6 || type.rank === 7 ? (
                <Text style={styles.info}>Powrót zaczyna się po demontażu, a rozładunek po powrocie. Czasy aktualizują się automatycznie po zapisaniu trasy w logistyce lub zmianie demontażu.</Text>
              ) : null}
              {travel && type.durationHours && plannedTravel != null ? (
                <Text style={styles.info}>Planowany czas przejazdu: {hoursLabel(type.durationHours * 60)}, z zapasem i przerwami. Przy kilku pojazdach uwzględniamy najdłuższy przejazd.</Text>
              ) : null}
              {timesSet ? (
                <>
                  <Label>Rozpoczęcie</Label>
                  <DateTimeField value={start} onChange={changeStart} />
                  <Label>Zakończenie</Label>
                  {travel && automaticTravel ? (
                    <Text style={kit.text}>{finish.toLocaleString('pl-PL', { weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })} — z logistyki</Text>
                  ) : (
                    <DateTimeField value={end} onChange={(value) => { setEnd(value); setEndManual(true); setError(''); }} />
                  )}
                  {type.durationHours && !(travel && automaticTravel) ? (
                    <View style={kit.row}>
                      <SmallButton label={`Ustaw +${hoursLabel(type.durationHours * 60, false)}`} icon="clock" onPress={() => {
                        setEndManual(false);
                        const next = endFor(start);
                        if (next) setEnd(next);
                      }} />
                    </View>
                  ) : null}
                  <View style={styles.duration}>
                    <Feather name="clock" size={14} color="#60a5fa" />
                    <Text style={styles.durationText}>Czas trwania: {minutes > 0 ? hoursLabel(minutes) : '—'}</Text>
                  </View>
                </>
              ) : null}
            </>
          ) : null}
        </>
      )}
    </Sheet>
  );
}

// ── Edycja fazy ────────────────────────────────────────────────────────────────────────────────────────────────────

const PRESETS: ReadonlyArray<{ label: string; color: string }> = [
  { label: 'Niebieski', color: '#3b82f6' },
  { label: 'Zielony', color: '#10b981' },
  { label: 'Żółty', color: '#f59e0b' },
  { label: 'Czerwony', color: '#ef4444' },
  { label: 'Fioletowy', color: '#8b5cf6' },
  { label: 'Różowy', color: '#ec4899' },
  { label: 'Złoty', color: '#d3bb73' },
  { label: 'Pomarańczowy', color: '#f97316' },
  { label: 'Turkusowy', color: '#14b8a6' },
  { label: 'Indygo', color: '#6366f1' },
];
const HEX = /^#[0-9a-f]{6}$/i;

export function EditPhaseSheet({
  phase,
  phases,
  notice,
  onClose,
  onSaved,
}: {
  /** Faza do edycji; null — okno zamknięte. */
  phase: Phase | null;
  phases: Phase[];
  notice: Notice;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [color, setColor] = useState('#3b82f6');
  const [custom, setCustom] = useState('');
  const [start, setStart] = useState(() => new Date());
  const [end, setEnd] = useState(() => new Date());
  const [error, setError] = useState('');
  const saving = Boolean(notice.busy);

  useEffect(() => {
    if (!phase) return;
    setName(phase.name);
    setDescription(phase.description ?? '');
    setColor(phase.color && HEX.test(phase.color) ? phase.color : '#3b82f6');
    setCustom('');
    setStart(new Date(parse(phase.start) ?? Date.now()));
    setEnd(new Date(parse(phase.end) ?? Date.now() + HOUR_MS));
    setError('');
  }, [phase]);

  const finalColor = custom.trim() || color;
  const minutes = Math.round((end.getTime() - start.getTime()) / 60_000);
  const clashes = phase ? overlapsWith(phases, start.getTime(), end.getTime(), phase.id) : [];

  const save = async () => {
    if (!phase) return;
    setError('');
    const title = name.trim();
    if (!title) { setError('Podaj nazwę fazy'); return; }
    if (!HEX.test(finalColor)) { setError('Kolor musi mieć postać #RRGGBB, np. #3b82f6.'); return; }
    if (end.getTime() <= start.getTime()) { setError('Czas zakończenia musi być późniejszy niż rozpoczęcie'); return; }
    const done = await notice.run('Zapisywanie fazy…', async () => {
      const changes: Record<string, unknown> = { name: title, color: finalColor, description: description.trim() || null };
      if (parse(phase.start) !== start.getTime()) changes.start_time = start.toISOString();
      if (parse(phase.end) !== end.getTime()) changes.end_time = end.toISOString();
      const { data, error: updateError } = await supabase.from('event_phases').update(changes).eq('id', phase.id).select('id');
      if (updateError) throw new Error(updateError.message || 'Błąd podczas aktualizacji fazy');
      if (!data?.length) throw new Error('Nie masz uprawnień do zmiany tej fazy.');
      return true;
    }, 'Faza zaktualizowana');
    if (done) { onSaved(); onClose(); }
  };

  return (
    <Sheet
      visible={Boolean(phase)}
      title="Edytuj fazę"
      subtitle={phase?.typeName ?? undefined}
      onClose={() => { if (!saving) onClose(); }}
      footer={<SheetActions onCancel={onClose} onConfirm={() => void save()} label="Zapisz zmiany" saving={saving} />}
    >
      {error ? (
        <View style={styles.error} accessibilityLiveRegion="polite">
          <Feather name="alert-circle" size={15} color="#f87171" />
          <Text style={styles.errorText}>{error}</Text>
        </View>
      ) : null}
      <Label>Nazwa fazy</Label>
      <TextInput value={name} onChangeText={(value) => { setName(value); setError(''); }} style={kit.input}
        placeholder="np. Załadunek, Realizacja, Rozładunek" placeholderTextColor={colors.text.tertiary} maxLength={200} />
      <Label>Rozpoczęcie</Label>
      <DateTimeField value={start} onChange={(value) => { setStart(value); setError(''); }} />
      <Label>Zakończenie</Label>
      <DateTimeField value={end} onChange={(value) => { setEnd(value); setError(''); }} />
      <View style={styles.duration}>
        <Feather name="clock" size={14} color="#60a5fa" />
        <Text style={styles.durationText}>Czas trwania: {minutes > 0 ? hoursLabel(minutes) : '—'}</Text>
      </View>
      {clashes.length ? (
        <Text style={styles.warning}>Faza będzie nakładać się z: {clashes.map((item) => item.name).join(', ')}.</Text>
      ) : null}
      <Label>Opis (opcjonalny)</Label>
      <TextInput value={description} onChangeText={setDescription} style={[kit.input, kit.multiline]} multiline
        placeholder="Dodatkowe informacje o fazie" placeholderTextColor={colors.text.tertiary} maxLength={2000} />
      <Label>Kolor fazy</Label>
      <View style={styles.swatches}>
        {PRESETS.map((preset) => {
          const active = !custom.trim() && color.toLowerCase() === preset.color;
          return (
            <TouchableOpacity key={preset.color} onPress={() => { setColor(preset.color); setCustom(''); }}
              style={[styles.swatch, { backgroundColor: preset.color }, active && styles.swatchActive]}
              accessibilityRole="radio" accessibilityState={{ checked: active }} accessibilityLabel={preset.label} />
          );
        })}
      </View>
      <Label>Własny kolor (opcjonalnie)</Label>
      <TextInput value={custom} onChangeText={(value) => { setCustom(value); setError(''); }} style={kit.input} autoCapitalize="none" autoCorrect={false}
        placeholder={color} placeholderTextColor={colors.text.tertiary} maxLength={7} />
      <View style={[styles.preview, { backgroundColor: withOpacity(HEX.test(finalColor) ? finalColor : color, 0.2) }]}>
        <View style={[styles.previewStripe, { backgroundColor: HEX.test(finalColor) ? finalColor : color }]} />
        <Text style={styles.previewText} numberOfLines={1}>{name.trim() || 'Podgląd'}</Text>
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  loading: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.md },
  error: {
    flexDirection: 'row', alignItems: 'center', gap: 8, padding: 10, borderRadius: 10,
    backgroundColor: 'rgba(239,68,68,0.1)',
  },
  errorText: { flex: 1, color: '#f87171', fontSize: 13 },
  info: { color: colors.primary.gold, fontSize: 13, lineHeight: 19 },
  warning: { color: '#fbbf24', fontSize: 13, lineHeight: 19 },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginTop: spacing.xs },
  duration: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: spacing.xs },
  durationText: { color: '#60a5fa', fontSize: 13 },
  swatches: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  swatch: { width: 44, height: 36, borderRadius: 8, borderWidth: 2, borderColor: 'transparent' },
  swatchActive: { borderColor: colors.text.primary, transform: [{ scale: 1.08 }] },
  preview: { height: 44, borderRadius: 8, overflow: 'hidden', justifyContent: 'center', marginTop: spacing.xs },
  previewStripe: { position: 'absolute', left: 0, top: 0, bottom: 0, width: 4 },
  previewText: { color: colors.text.primary, fontSize: 14, fontWeight: '600', paddingHorizontal: 14 },
});
