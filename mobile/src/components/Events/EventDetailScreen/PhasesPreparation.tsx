import React, { useEffect, useMemo, useState } from 'react';
import { Alert, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';

import { SmallButton, useNotice } from '../../Inquiries/InquiryKit';
import {
  assignEmployeeToPhases, isWarehousePhase, loadArrangementTimes, loadEventTeamMembers, mutatePhaseRow, overlappingPhaseIds,
  sendTimelineToMember, type PhasesData, type PhasesType, type TeamMemberRow,
} from '../../../lib/eventPhaseResources';
import { openInCrmWeb } from '../../../navigation/navigationRef';
import { colors, glow, spacing, tone } from '../../../theme';
import { shortTime } from './PhaseResourceSheets';

/*
 * „Przygotowanie harmonogramu” krok po kroku nad harmonogramem — 1:1 z paskiem na Macu (`EventPhasesFlowBar`):
 * ① fazy z umowy i ustaleń sprzedawcy (montaż, realizacja, demontaż — brakujące, bez nakładania), ② zespół na fazach
 * („Dopasuj do faz” — osoby bez godzin do faz pracy bez załadunku i rozładunku; konflikty pomijane), ③ auta z Logistyki
 * („Czasy przejazdu”), ④ kontrola (nakładające się fazy, osoby bez godzin, auta bez fazy), ⑤ wysyłka aktualnego harmonogramu
 * każdej osobie na fazach (zablokowana przy nakładaniu się faz). Zapisy tymi samymi operacjami co ręcznie (serwer CRM).
 */

type Notice = ReturnType<typeof useNotice>;
type Planned = { type: PhasesType; name: string; start: Date; end: Date };

const FLOW_KEY = 'mavinci.eventPhases.flowOpen';
let rememberedOpen: boolean | null = null;

const HELP: Record<number, string> = {
  1: 'Fazy dzielą event na etapy pracy: montaż, realizację i demontaż (oraz załadunek, dojazd, powrót i rozładunek).\n\n„Utwórz z umowy i ustaleń” bierze godziny montażu i demontażu z ustaleń sprzedawcy albo z umowy, a realizację z terminu eventu. Brakujący czas uzupełnia domyślną długością typu fazy. Przed zapisem pokazuje godziny do potwierdzenia, a fazy możesz potem przesuwać na osi.\n\nPo co: z faz wynikają godziny pracy zespołu, wyjazdy aut i terminy montażu i demontażu w umowie.',
  2: 'Każda osoba z zakładki Zespół powinna mieć godziny pracy, czyli przypisanie do faz.\n\n„Dopasuj do faz” przypisuje osoby bez godzin do wszystkich faz pracy — bez załadunku i rozładunku, które robi magazyn. Osoby z konfliktem z innym eventem albo nieobecnością są pomijane: przypisz je ręcznie w „Osoby i auta” fazy, gdzie widać konflikt i można go świadomie zaakceptować.\n\nPo co: godziny trafiają do zaproszeń, timeline\'u wysyłanego zespołowi i do rozliczenia ekipy.',
  3: 'Auta dodajesz w zakładce Logistyka (pojazd, kierowca, trasa). Tutaj widzisz, czy każde auto jest przypięte do faz.\n\n„Czasy przejazdu” przenosi wyliczone w Logistyce czasy dojazdu i powrotu do faz przejazdu.\n\nPo co: wyjazd aut i praca kierowców wynikają z faz, a konflikty pojazdów widać na osi.',
  4: 'Kontrola zbiera, co trzeba poprawić przed wysłaniem harmonogramu: nakładające się fazy (czerwone — do poprawy), osoby bez godzin i auta bez fazy (żółte — warto uzupełnić).\n\nGdy wszystkie kropki są zielone, harmonogram jest spójny i można go wysłać.',
  5: '„Wyślij zespołowi” wysyła każdej osobie przypisanej do faz e-mail z aktualnym harmonogramem — tak jak „Wyślij aktualny timeline” w zakładce Zespół.\n\nPrzycisk jest zablokowany, dopóki fazy się nakładają. Wysyłaj po każdej istotnej zmianie godzin, żeby zespół miał aktualny plan.',
};

/** Nazwa bez polskich znaków, małymi literami (jak `normalize` na Macu). */
const normalize = (text: string) => text.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ł/g, 'l').replace(/Ł/g, 'L').toLocaleLowerCase('pl-PL');
const parse = (value: string | null | undefined) => {
  const time = value ? Date.parse(value) : Number.NaN;
  return Number.isFinite(time) ? new Date(time) : null;
};
const HOUR = 3_600_000;
const range = (start: Date, end: Date) => `${shortTime(start.toISOString())} – ${shortTime(end.toISOString())}`;

export function PhasesPreparation({
  eventId,
  data,
  notice,
  onAddPhase,
  onApplyTravel,
  onOpenLogistics,
  onChanged,
}: {
  eventId: string;
  data: PhasesData;
  notice: Notice;
  onAddPhase: () => void;
  onApplyTravel: () => void;
  /** Zakładka Logistyka w aplikacji; bez niej — Logistyka w CRM. */
  onOpenLogistics?: () => void;
  onChanged: () => Promise<void> | void;
}) {
  const [open, setOpen] = useState(rememberedOpen ?? true);
  const [arrangements, setArrangements] = useState<{ eventId: string; setupAt: Date | null; teardownAt: Date | null } | null>(null);
  const [team, setTeam] = useState<{ eventId: string; members: TeamMemberRow[] } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (rememberedOpen !== null) return;
    AsyncStorage.getItem(FLOW_KEY).then((saved) => {
      if (saved === '0' || saved === '1') {
        rememberedOpen = saved === '1';
        setOpen(rememberedOpen);
      }
    }).catch(() => undefined);
  }, []);
  const toggle = () => {
    const next = !open;
    rememberedOpen = next;
    setOpen(next);
    void AsyncStorage.setItem(FLOW_KEY, next ? '1' : '0').catch(() => undefined);
  };

  useEffect(() => {
    let active = true;
    loadArrangementTimes(eventId).then((times) => { if (active) setArrangements({ eventId, ...times }); });
    return () => { active = false; };
  }, [eventId]);
  // Zespół (adresaci wysyłki) — po każdej zmianie harmonogramu (przypisanie spoza zespołu dodaje osobę do zespołu).
  useEffect(() => {
    let active = true;
    loadEventTeamMembers(eventId)
      .then((members) => { if (active) setTeam({ eventId, members }); })
      .catch(() => { if (active) setTeam({ eventId, members: [] }); });
    return () => { active = false; };
  }, [eventId, data]);

  // ① Brakujące fazy główne: montaż od terminu z ustaleń / umowy do startu, realizacja w terminie eventu, demontaż od końca.
  const planned = useMemo<Planned[]>(() => {
    const start = parse(data.event.start);
    const end = parse(data.event.end);
    if (!start || !end || end <= start) return [];
    const times = arrangements?.eventId === eventId ? arrangements : null;
    const setup = times?.setupAt ?? parse(data.event.plannedSetupAt);
    const teardown = times?.teardownAt ?? parse(data.event.plannedTeardownAt);
    const types = [...data.phaseTypes].sort((a, b) => a.rank - b.rank);
    const find = (match: (name: string) => boolean) => types.find((type) => match(normalize(type.name)));
    const exists = (type: PhasesType) => data.phases.some((phase) => phase.typeId === type.id || normalize(phase.typeName || phase.name) === normalize(type.name));
    const result: Planned[] = [];
    const montage = find((name) => name.includes('montaz') && !name.includes('demontaz'));
    if (montage && !exists(montage)) {
      const hours = montage.durationHours ?? 4;
      const from = setup && setup < start ? setup : new Date(start.getTime() - hours * HOUR);
      result.push({ type: montage, name: montage.name, start: from, end: start });
    }
    const main = find((name) => name.includes('realizac') || name.includes('wydarzen'));
    if (main && !exists(main)) result.push({ type: main, name: main.name, start, end });
    const teardownType = find((name) => name.includes('demontaz'));
    if (teardownType && !exists(teardownType)) {
      const from = teardown && teardown > end ? teardown : end;
      result.push({ type: teardownType, name: teardownType.name, start: from, end: new Date(from.getTime() + (teardownType.durationHours ?? 3) * HOUR) });
    }
    return result.filter((plan) => !data.phases.some((phase) => plan.start.getTime() < Date.parse(phase.end) && plan.end.getTime() > Date.parse(phase.start)));
  }, [data, arrangements, eventId]);

  const assigned = useMemo(() => new Set(data.assignments.map((item) => item.employeeId)), [data]);
  const missingPeople = data.team.filter((person) => !assigned.has(person.id));
  const workPhases = useMemo(() => {
    const work = data.phases.filter((phase) => !isWarehousePhase(phase));
    return work.length ? work : data.phases;
  }, [data]);
  const freeVehicles = data.eventVehicles.filter((vehicle) => !data.phaseVehicles.some((item) => item.vehicleId != null && item.vehicleId === vehicle.vehicleId));
  const recipients = (team?.eventId === eventId ? team.members : []).filter((member) => member.hasEmployee && member.status !== 'rejected' && assigned.has(member.employeeId));
  const conflicts = overlappingPhaseIds(data.phases).size;

  const createPhases = async () => {
    setBusy(true);
    let order = data.phases.length;
    let created = 0;
    for (const plan of planned) {
      order += 1;
      const done = await notice.run('Tworzenie faz…', () => mutatePhaseRow(eventId, 'event_phases', 'insert', null, {
        phase_type_id: plan.type.id, name: plan.name, start_time: plan.start.toISOString(), end_time: plan.end.toISOString(), sequence_order: order,
      }));
      if (done === null) break;
      created += 1;
    }
    setBusy(false);
    if (created > 0) {
      notice.notify(created === 1 ? 'Utworzono fazę' : `Utworzono fazy: ${created}`);
      await onChanged();
    }
  };

  const assignTeam = async () => {
    setBusy(true);
    const people = missingPeople;
    const phaseIds = workPhases.map((phase) => phase.id);
    const failed: string[] = [];
    await notice.run('Przypisywanie zespołu do faz…', async () => {
      for (const person of people) {
        try {
          await assignEmployeeToPhases(eventId, { employeeId: person.id, phaseIds, role: '', acceptConflicts: false, reason: null });
        } catch {
          failed.push(person.name);
        }
      }
      return true;
    });
    setBusy(false);
    if (failed.length) {
      notice.notify(`Nie przypisano: ${failed.join(', ')} — prawdopodobnie konflikt z innym eventem lub nieobecność. Przypisz te osoby ręcznie („Osoby i auta” w fazie).`, true);
    } else {
      notice.notify(`Zespół przypisany do faz (${people.length})`);
    }
    await onChanged();
  };

  const sendTimeline = async () => {
    setBusy(true);
    let sent = 0;
    const failed: string[] = [];
    await notice.run("Wysyłanie timeline'u…", async () => {
      for (const member of recipients) {
        try {
          await sendTimelineToMember(eventId, member.id);
          sent += 1;
        } catch {
          failed.push(member.name);
        }
      }
      return true;
    });
    setBusy(false);
    if (failed.length) notice.notify(`Nie wysłano do: ${failed.join(', ')}`, true);
    else notice.notify(`Timeline wysłany do zespołu (${sent})`);
  };

  const confirmPhases = () => Alert.alert('Utworzyć brakujące fazy?',
    `${planned.map((plan) => `${plan.name}: ${range(plan.start, plan.end)}`).join('\n')}\n\nGodziny z ustaleń sprzedawcy i terminów eventu — możesz je potem przesunąć na osi.`,
    [{ text: 'Anuluj', style: 'cancel' }, { text: 'Utwórz', onPress: () => void createPhases() }]);
  const confirmTeam = () => Alert.alert('Przypisać osoby bez godzin do faz?',
    `${missingPeople.map((person) => person.name).join(', ')}\n\nFazy: ${workPhases.map((phase) => phase.name).join(', ')}. Osoby z konfliktem lub nieobecnością pominę — przypiszesz je ręcznie.`,
    [{ text: 'Anuluj', style: 'cancel' }, { text: 'Przypisz', onPress: () => void assignTeam() }]);
  const confirmSend = () => Alert.alert("Wysłać aktualny timeline zespołowi?", recipients.map((member) => member.name).join(', '),
    [{ text: 'Anuluj', style: 'cancel' }, { text: `Wyślij (${recipients.length})`, onPress: () => void sendTimeline() }]);

  const green = tone('#4ade80');
  const yellow = tone('#facc15');
  const red = tone('#f87171');
  const grey = colors.text.tertiary;
  const issues = conflicts + missingPeople.length + freeVehicles.length;
  const ready = issues === 0 && planned.length === 0;
  const problems = [
    conflicts > 0 ? `${conflicts} nakładających się faz` : null,
    missingPeople.length > 0 ? `${missingPeople.length} osób bez godzin` : null,
    freeVehicles.length > 0 ? `${freeVehicles.length} aut bez fazy` : null,
  ].filter((item): item is string => item !== null);

  const steps: Array<{ number: number; title: string; status: string; color: string; actions: React.ReactNode }> = [
    {
      number: 1, title: 'Fazy',
      status: planned.length ? `brakuje: ${planned.map((plan) => plan.name).join(', ')}` : `${data.phases.length} faz · główne są`,
      color: planned.length ? yellow : data.phases.length ? green : red,
      actions: (
        <>
          {planned.length ? <SmallButton label="Utwórz z umowy i ustaleń" icon="zap" disabled={busy} onPress={confirmPhases} /> : null}
          <SmallButton label="Dodaj fazę" icon="plus" onPress={onAddPhase} />
        </>
      ),
    },
    {
      number: 2, title: 'Zespół na fazach',
      status: data.team.length === 0 ? 'brak osób w zespole' : missingPeople.length ? `${missingPeople.length} bez godzin` : 'wszyscy mają godziny',
      color: data.team.length === 0 ? grey : missingPeople.length ? yellow : green,
      actions: missingPeople.length && data.phases.length ? <SmallButton label="Dopasuj do faz" icon="users" disabled={busy} onPress={confirmTeam} /> : null,
    },
    {
      number: 3, title: 'Auta',
      status: data.eventVehicles.length === 0 ? 'brak aut w Logistyce' : freeVehicles.length ? `${freeVehicles.length} bez fazy` : `${data.eventVehicles.length} aut na fazach`,
      color: data.eventVehicles.length === 0 ? grey : freeVehicles.length ? yellow : green,
      actions: (
        <>
          <SmallButton label="Czasy przejazdu" icon="navigation" disabled={busy} onPress={onApplyTravel} />
          <SmallButton label="Logistyka" icon="truck" onPress={() => (onOpenLogistics ? onOpenLogistics() : openInCrmWeb(`/crm/events/${eventId}?tab=logistics`))} />
        </>
      ),
    },
    {
      number: 4, title: 'Kontrola',
      status: problems.length ? problems.join(' · ') : 'bez konfliktów i braków',
      color: conflicts > 0 ? red : problems.length ? yellow : green,
      actions: null,
    },
    {
      number: 5, title: 'Wysyłka',
      status: recipients.length ? `${recipients.length} osób dostanie timeline` : 'brak osób na fazach',
      color: recipients.length ? colors.primary.gold : grey,
      actions: recipients.length ? (
        <SmallButton label="Wyślij zespołowi" icon="send" disabled={busy || conflicts > 0} onPress={confirmSend} />
      ) : null,
    },
  ];

  return (
    <View style={styles.container}>
      <TouchableOpacity onPress={toggle} style={styles.header} accessibilityRole="button" accessibilityState={{ expanded: open }}>
        <Feather name={open ? 'chevron-down' : 'chevron-right'} size={16} color={colors.text.secondary} />
        <Text style={styles.title}>Przygotowanie harmonogramu</Text>
        <View style={[styles.dot, { backgroundColor: ready ? green : yellow }]} />
        <Text style={styles.summary}>{ready ? 'gotowe' : `do zrobienia: ${issues + (planned.length ? 1 : 0)}`}</Text>
      </TouchableOpacity>
      {open ? (
        <View style={styles.grid}>
          {steps.map((step) => (
            <View key={step.number} style={styles.card}>
              <View style={styles.cardHead}>
                <View style={[styles.number, { backgroundColor: step.color }]}><Text style={styles.numberText}>{step.number}</Text></View>
                <Text style={styles.cardTitle}>{step.title}</Text>
                <TouchableOpacity onPress={() => Alert.alert(`${step.number}. ${step.title}`, HELP[step.number])} hitSlop={10}
                  accessibilityRole="button" accessibilityLabel={`Co robi etap: ${step.title}`}>
                  <Feather name="help-circle" size={16} color={colors.text.tertiary} />
                </TouchableOpacity>
              </View>
              <Text style={styles.status}>{step.status}</Text>
              {step.actions ? <View style={styles.actions}>{step.actions}</View> : null}
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { gap: 8, padding: 12, borderRadius: 12, backgroundColor: glow(0.035) },
  header: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 32 },
  title: { color: colors.text.primary, fontSize: 14, fontWeight: '600' },
  dot: { width: 8, height: 8, borderRadius: 4 },
  summary: { color: colors.text.secondary, fontSize: 12 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  card: { flexGrow: 1, flexBasis: 190, minHeight: 92, gap: 6, padding: 10, borderRadius: 10, backgroundColor: glow(0.04) },
  cardHead: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  number: { width: 20, height: 20, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  numberText: { color: '#000', fontSize: 11, fontWeight: '700' },
  cardTitle: { flex: 1, color: colors.text.primary, fontSize: 13, fontWeight: '600' },
  status: { color: colors.text.secondary, fontSize: 12 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
});
