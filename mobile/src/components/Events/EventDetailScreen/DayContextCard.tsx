import { useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Feather } from '@expo/vector-icons';

import { colors, spacing } from '../../../theme';
import {
  contextEventName,
  laneBars,
  laneMeta,
  personIssues,
  scheduleRangeText,
  vehicleIssues,
  type ScheduleContext,
  type ScheduleIssue,
  type ScheduleSpan,
} from '../../../lib/scheduleContext';
import type { TimelineData } from './TimelineTab';

/*
 * Kontekst dnia na „Timeline” eventu (jak w CRM i na Macu — `get_event_schedule_context`, `lib/scheduleContext.ts`):
 * kolizje i za mało czasu na przejazd ludzi i aut tego eventu wobec innych eventów tego dnia, spotkań i nieobecności,
 * a w widoku „Fazy” także lista innych eventów tego dnia (wspólni ludzie, auta albo to samo miejsce) — dotknięcie otwiera event,
 * gdy osoba ma do niego dostęp. Na „Osi czasu” inne eventy są torami pod fazami (`PhaseTimelineBoard`).
 * Kolory jak w CRM: czerwone — kolizja; pomarańczowe — „do sprawdzenia” (w zespole innego eventu bez godzin w fazach) i przejazd.
 */

const SEVERITY_COLORS: Record<ScheduleIssue['severity'], string> = { conflict: '#f87171', possible: '#f59e0b', travel: '#f59e0b' };

const parse = (value: string | null | undefined) => {
  const time = value ? Date.parse(value) : Number.NaN;
  return Number.isFinite(time) ? time : null;
};

export type DayIssueGroup = { id: string; name: string; issues: ScheduleIssue[] };

/** Kolizje i przejazdy ludzi (godziny w fazach) i aut (od pierwszej do ostatniej fazy z autem albo dostępność z logistyki). */
export function dayIssueGroups(data: TimelineData, context: ScheduleContext): DayIssueGroup[] {
  if (!context.people.length && !context.vehicles.length) return [];
  const phaseById = new Map(data.phases.map((phase) => [phase.id, phase]));
  const names = new Map<string, string>();
  data.team.forEach((member) => names.set(member.employeeId, member.name));
  const people = new Map<string, ScheduleSpan[]>();
  for (const person of data.people) {
    if (!names.has(person.employeeId)) names.set(person.employeeId, person.name);
    if (person.status === 'rejected') continue;
    const phase = phaseById.get(person.phaseId);
    const start = parse(person.assignmentStart) ?? parse(phase?.start);
    const end = parse(person.assignmentEnd) ?? parse(phase?.end);
    if (start == null || end == null) continue;
    people.set(person.employeeId, [...(people.get(person.employeeId) ?? []), { start, end }]);
  }
  const groups: DayIssueGroup[] = [];
  people.forEach((spans, id) => {
    const issues = personIssues(id, spans, context);
    if (issues.length) groups.push({ id, name: names.get(id) || 'Pracownik', issues });
  });
  const vehicles = new Map<string, { name: string; spans: ScheduleSpan[] }>();
  for (const vehicle of data.vehicles) {
    if (!vehicle.vehicleId) continue;
    const phase = phaseById.get(vehicle.phaseId);
    const start = parse(vehicle.start) ?? parse(phase?.start);
    const end = parse(vehicle.end) ?? parse(phase?.end);
    if (start == null || end == null) continue;
    const entry = vehicles.get(vehicle.vehicleId) ?? { name: vehicle.name, spans: [] };
    entry.spans.push({ start, end });
    vehicles.set(vehicle.vehicleId, entry);
  }
  for (const vehicle of data.eventVehicles) {
    if (!vehicle.vehicleId || vehicles.has(vehicle.vehicleId)) continue;
    const start = parse(vehicle.availableFrom);
    const end = parse(vehicle.availableUntil);
    if (start != null && end != null) vehicles.set(vehicle.vehicleId, { name: vehicle.name, spans: [{ start, end }] });
  }
  vehicles.forEach((entry, id) => {
    // Auto w kilku fazach — jeden ciągły czas (jak pasek auta na osi).
    const span = { start: Math.min(...entry.spans.map((item) => item.start)), end: Math.max(...entry.spans.map((item) => item.end)) };
    const issues = vehicleIssues(id, [span], context);
    if (issues.length) groups.push({ id, name: entry.name, issues });
  });
  return groups;
}

export function DayContextCard({
  data,
  context,
  showEvents,
  onOpenEvent,
}: {
  data: TimelineData;
  context: ScheduleContext;
  /** Lista innych eventów (widok „Fazy”); na osi czasu są torami pod fazami. */
  showEvents: boolean;
  onOpenEvent: (eventId: string) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const groups = dayIssueGroups(data, context);
  const lines = groups.flatMap((group) => group.issues.map((issue) => ({ ...issue, name: group.name })));
  const events = showEvents ? context.events : [];
  if (!lines.length && !events.length) return null;
  const overlaps = lines.filter((line) => line.severity === 'conflict').length;
  const possible = lines.filter((line) => line.severity === 'possible').length;
  const travel = lines.filter((line) => line.severity === 'travel').length;
  const shown = expanded ? lines : lines.slice(0, 4);
  const personName = (id: string) => data.team.find((member) => member.employeeId === id)?.name ?? data.people.find((person) => person.employeeId === id)?.name;
  const vehicleName = (id: string) => data.eventVehicles.find((vehicle) => vehicle.vehicleId === id)?.name ?? data.vehicles.find((vehicle) => vehicle.vehicleId === id)?.name;

  return (
    <View style={styles.card}>
      {lines.length ? (
        <View style={[styles.issues, !overlaps && styles.issuesSoft]}>
          <View style={styles.head}>
            <Feather name="alert-triangle" size={15} color={overlaps ? SEVERITY_COLORS.conflict : SEVERITY_COLORS.possible} />
            <Text style={styles.headTitle}>Ten sam dzień w innych eventach</Text>
          </View>
          <Text style={styles.meta}>
            {[
              overlaps ? `kolizje: ${overlaps}` : null,
              possible ? `do sprawdzenia: ${possible}` : null,
              travel ? `za mało czasu na przejazd: ${travel}` : null,
            ].filter(Boolean).join(' · ')}
          </Text>
          {shown.map((line) => (
            <TouchableOpacity
              key={line.key}
              disabled={!line.eventId}
              onPress={() => line.eventId && onOpenEvent(line.eventId)}
              style={styles.issue}
              accessibilityRole={line.eventId ? 'button' : 'text'}
              accessibilityHint={line.eventId ? 'Otwiera ten event' : undefined}
            >
              <Feather name={line.severity === 'travel' ? 'navigation' : 'alert-circle'} size={13} color={SEVERITY_COLORS[line.severity]} />
              <Text style={styles.issueText}>
                <Text style={[styles.issueName, { color: SEVERITY_COLORS[line.severity] }]}>{line.name}</Text>
                {`  ${line.message}`}
              </Text>
              {line.eventId ? <Feather name="chevron-right" size={14} color={colors.text.tertiary} /> : null}
            </TouchableOpacity>
          ))}
          {lines.length > 4 ? (
            <TouchableOpacity onPress={() => setExpanded((value) => !value)} accessibilityRole="button">
              <Text style={styles.more}>{expanded ? 'Pokaż mniej' : `Pokaż wszystkie (${lines.length})`}</Text>
            </TouchableOpacity>
          ) : null}
        </View>
      ) : null}
      {events.length ? (
        <View style={styles.events}>
          <Text style={styles.section}>INNE EVENTY TEGO DNIA ({events.length})</Text>
          {events.map((event) => {
            const bars = laneBars(event);
            const color = event.visible ? bars.find((bar) => bar.color)?.color ?? '#94a3b8' : '#94a3b8';
            const meta = laneMeta(event, personName, vehicleName);
            const times = bars
              .map((bar) => `${event.visible && bar.name ? `${bar.name} ` : event.visible ? '' : 'Zajęte '}${scheduleRangeText(bar.start, bar.end)}`)
              .join(' · ');
            return (
              <TouchableOpacity
                key={event.id}
                disabled={!event.visible}
                onPress={() => onOpenEvent(event.id)}
                style={styles.event}
                accessibilityRole={event.visible ? 'button' : 'text'}
                accessibilityLabel={`${contextEventName(event)}${event.samePlace ? ', to samo miejsce' : ''}${meta ? `, ${meta}` : ''}, ${times}`}
              >
                <View style={[styles.stripe, { backgroundColor: color }]} />
                <View style={styles.flex}>
                  <View style={styles.titleRow}>
                    <Text style={[styles.eventName, !event.visible && styles.muted]} numberOfLines={1}>{contextEventName(event)}</Text>
                    {event.samePlace ? (
                      <View style={styles.badge}>
                        <Feather name="map-pin" size={10} color={colors.primary.gold} />
                        <Text style={styles.badgeText}>To samo miejsce</Text>
                      </View>
                    ) : null}
                  </View>
                  {meta ? <Text style={styles.meta} numberOfLines={2}>{meta}</Text> : null}
                  <Text style={styles.times} numberOfLines={2}>{times}</Text>
                </View>
                {event.visible ? <Feather name="chevron-right" size={16} color={colors.text.tertiary} /> : null}
              </TouchableOpacity>
            );
          })}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  card: { gap: spacing.sm },
  issues: { gap: 6, padding: 12, borderRadius: 12, borderWidth: 1, borderColor: 'rgba(239,68,68,0.35)', backgroundColor: 'rgba(239,68,68,0.07)' },
  issuesSoft: { borderColor: 'rgba(245,158,11,0.35)', backgroundColor: 'rgba(245,158,11,0.06)' },
  head: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  headTitle: { flex: 1, color: colors.text.primary, fontSize: 14, fontWeight: '600' },
  meta: { color: colors.text.tertiary, fontSize: 11 },
  issue: { flexDirection: 'row', alignItems: 'flex-start', gap: 6, paddingVertical: 3 },
  issueText: { flex: 1, color: colors.text.secondary, fontSize: 12, lineHeight: 17 },
  issueName: { fontWeight: '700' },
  more: { color: colors.primary.gold, fontSize: 12, paddingVertical: 4 },
  events: { gap: 6 },
  section: { color: colors.text.secondary, fontSize: 11, fontWeight: '700', letterSpacing: 0.6 },
  event: {
    flexDirection: 'row', alignItems: 'center', gap: 10, padding: 10, borderRadius: 10, opacity: 0.85,
    borderWidth: 1, borderColor: colors.border.default, backgroundColor: colors.background.secondary,
  },
  stripe: { width: 4, alignSelf: 'stretch', borderRadius: 2, opacity: 0.7 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' },
  eventName: { flexShrink: 1, color: colors.text.primary, fontSize: 13, fontWeight: '600' },
  muted: { color: colors.text.tertiary },
  badge: { flexDirection: 'row', alignItems: 'center', gap: 3, paddingHorizontal: 6, paddingVertical: 2, borderRadius: 8, backgroundColor: colors.primary.gold + '1f' },
  badgeText: { color: colors.primary.gold, fontSize: 10, fontWeight: '600' },
  times: { color: colors.text.secondary, fontSize: 11 },
});
