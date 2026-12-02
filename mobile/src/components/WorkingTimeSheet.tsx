import { useMemo } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { Sheet, kit } from './Inquiries/InquiryKit';
import { colors, spacing, typography, borderRadius, tone } from '../theme';
import { holidayDateLabel, isoWeekday, workingTimeNorm, type HolidayIndex } from '../lib/publicHolidays';

/*
 * Czas pracy i święta pod ikoną (i) przy nazwie miesiąca w kalendarzu — jak okienko (i) w kalendarzu CRM i na Macu:
 * dni robocze i wymiar pełnego etatu w miesiącu, dni ustawowo wolne (święto w sobotę — dzień wolny w zamian), wymiar
 * w każdym miesiącu roku i wszystkie święta roku. Ta sama reguła co w CRM (`workingTimeNorm`, art. 130 Kodeksu pracy).
 */

const MONTHS = ['Styczeń', 'Luty', 'Marzec', 'Kwiecień', 'Maj', 'Czerwiec', 'Lipiec', 'Sierpień', 'Wrzesień', 'Październik', 'Listopad', 'Grudzień'];
const WEEKDAYS = ['', 'pon.', 'wt.', 'śr.', 'czw.', 'pt.', 'sob.', 'niedz.'];

type Props = {
  visible: boolean;
  onClose: () => void;
  year: number;
  /** 1–12. */
  month: number;
  holidays: HolidayIndex;
};

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.stat}>
      <Text style={styles.statValue}>{value}</Text>
      <Text style={styles.statLabel} numberOfLines={1}>{label}</Text>
    </View>
  );
}

export default function WorkingTimeSheet({ visible, onClose, year, month, holidays }: Props) {
  const norm = useMemo(() => workingTimeNorm(year, month, holidays), [year, month, holidays]);
  const yearNorms = useMemo(() => MONTHS.map((label, index) => ({ label, month: index + 1, norm: workingTimeNorm(year, index + 1, holidays) })), [year, holidays]);
  const yearHolidays = useMemo(
    () => Array.from(holidays.values()).filter((holiday) => holiday.date.startsWith(`${year}-`)).sort((a, b) => a.date.localeCompare(b.date)),
    [holidays, year],
  );
  const yearHours = yearNorms.reduce((sum, entry) => sum + entry.norm.hoursFullTime, 0);

  return (
    <Sheet
      visible={visible}
      title="Czas pracy i święta"
      subtitle={`${MONTHS[month - 1] || ''} ${year}`}
      onClose={onClose}
      footer={(
        <TouchableOpacity onPress={onClose} style={kit.secondary} accessibilityRole="button">
          <Text style={kit.secondaryText}>Zamknij</Text>
        </TouchableOpacity>
      )}
    >
      <View style={styles.stats}>
        <Stat label="dni roboczych" value={String(norm.workingDays)} />
        <Stat label="pełny etat" value={`${norm.hoursFullTime} h`} />
        <Stat label={norm.holidays.length === 1 ? 'święto' : 'święta'} value={String(norm.holidays.length)} />
      </View>

      {norm.saturdayHolidays > 0 ? (
        <View style={styles.warning}>
          <Feather name="alert-triangle" size={15} color={tone('#fcd34d')} />
          <Text style={styles.warningText}>Święto w sobotę — pracownikom należy się inny dzień wolny w okresie rozliczeniowym.</Text>
        </View>
      ) : null}

      <Text style={styles.section}>Dni ustawowo wolne w miesiącu</Text>
      {norm.holidays.length === 0 ? (
        <Text style={styles.muted}>W tym miesiącu nie ma dni ustawowo wolnych.</Text>
      ) : norm.holidays.map((holiday) => (
        <View key={holiday.date} style={styles.holiday}>
          <Text style={styles.holidayDate}>{holidayDateLabel(holiday)}</Text>
          <Text style={styles.holidayDay}>{WEEKDAYS[isoWeekday(holiday.date)]}</Text>
          <Text style={styles.holidayName}>{holiday.name}</Text>
        </View>
      ))}

      <Text style={styles.section}>Wymiar czasu pracy w {year} r. (pełny etat)</Text>
      <View style={styles.grid}>
        {yearNorms.map((entry) => (
          <View key={entry.label} style={[styles.tile, entry.month === month && styles.tileCurrent]}>
            <Text style={styles.tileMonth} numberOfLines={1}>{entry.label}</Text>
            <Text style={styles.tileHours}>{entry.norm.hoursFullTime} h</Text>
            <Text style={styles.tileDays} numberOfLines={1}>
              {entry.norm.workingDays} dni{entry.norm.saturdayHolidays ? ' · sob.' : ''}
            </Text>
          </View>
        ))}
      </View>
      <Text style={styles.muted}>
        Razem w roku: {yearHours} h. Dla części etatu pomnóż przez jego wymiar (np. ½ etatu = połowa godzin). „sob.” — święto w sobotę.
      </Text>

      <Text style={styles.section}>Święta w {year} r.</Text>
      {yearHolidays.length === 0 ? (
        <Text style={styles.muted}>Brak listy świąt dla tego roku.</Text>
      ) : yearHolidays.map((holiday) => (
        <View key={holiday.date} style={styles.holiday}>
          <Text style={styles.holidayDate}>{holidayDateLabel(holiday)}</Text>
          <Text style={styles.holidayDay}>{WEEKDAYS[isoWeekday(holiday.date)]}</Text>
          <Text style={[styles.holidayName, styles.holidayNameYear]}>{holiday.name}</Text>
        </View>
      ))}

      <Text style={[styles.muted, styles.note]}>
        Wymiar: 8 h × dni od poniedziałku do piątku, minus 8 h za każde święto w inny dzień niż niedziela (art. 130 Kodeksu pracy).
        Listę świąt aktualizuje CRM (ustawa i cotygodniowe porównanie ze źródłem zewnętrznym).
      </Text>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  stats: { flexDirection: 'row', gap: spacing.sm },
  stat: {
    flex: 1, alignItems: 'center', paddingVertical: spacing.sm, borderRadius: borderRadius.md,
    backgroundColor: colors.background.tertiary,
  },
  statValue: { fontSize: typography.fontSizes.xl, fontWeight: typography.fontWeights.semibold, color: colors.text.primary },
  statLabel: { fontSize: typography.fontSizes.xs, color: colors.text.tertiary, marginTop: 2 },
  warning: {
    flexDirection: 'row', gap: spacing.sm, alignItems: 'flex-start', padding: spacing.sm, borderRadius: borderRadius.md,
    backgroundColor: 'rgba(245, 158, 11, 0.12)',
  },
  warningText: { flex: 1, fontSize: typography.fontSizes.xs, lineHeight: 17, color: tone('#fcd34d') },
  section: {
    fontSize: typography.fontSizes.sm, fontWeight: typography.fontWeights.semibold, color: colors.text.primary,
    marginTop: spacing.sm,
  },
  muted: { fontSize: typography.fontSizes.xs, lineHeight: 17, color: colors.text.tertiary },
  note: { marginTop: spacing.sm },
  holiday: { flexDirection: 'row', alignItems: 'baseline', gap: spacing.sm, paddingVertical: 3 },
  holidayDate: { width: 104, fontSize: typography.fontSizes.sm, color: colors.text.primary },
  holidayDay: { width: 40, fontSize: typography.fontSizes.xs, color: colors.text.tertiary },
  holidayName: { flex: 1, fontSize: typography.fontSizes.sm, color: tone('#fca5a5') },
  holidayNameYear: { color: colors.text.secondary },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  tile: {
    width: '31.5%', paddingHorizontal: spacing.sm, paddingVertical: 6, borderRadius: borderRadius.md,
    backgroundColor: colors.background.tertiary, borderWidth: 1, borderColor: 'transparent',
  },
  tileCurrent: { borderColor: colors.primary.gold },
  tileMonth: { fontSize: 11, color: colors.text.tertiary },
  tileHours: { fontSize: typography.fontSizes.sm, fontWeight: typography.fontWeights.semibold, color: colors.text.primary },
  tileDays: { fontSize: 10, color: colors.text.tertiary },
});
