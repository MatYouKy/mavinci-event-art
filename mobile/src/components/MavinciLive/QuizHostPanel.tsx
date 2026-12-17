import React, { useRef, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, TouchableOpacity, Vibration, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { mavinciLink } from '../../lib/mavinciLink';
import { useTabletLayout } from '../../hooks/useTabletLayout';
import { borderRadius, colors, spacing } from '../../theme';
import type { QuizLinkState, QuizMasterButton } from './linkTypes';
import { DeclarationEditor, TableNamesCard } from './DeclarationEditor';

const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F'];
const GREEN = '#3ccf7e';
const RED = '#ef4a5a';

/**
 * Panel prowadzącego quizu na tablecie: stan konsoli z komputera i przyciski pilota prowadzącego.
 * Przyciski idą do gry tą samą drogą co pilot master (blokady odsłonięcia, podwójne OK, cofanie działają tak samo).
 */
export function QuizHostPanel({ state }: { state: QuizLinkState }) {
  const { landscape } = useTabletLayout();
  const [error, setError] = useState<string | null>(null);
  const [standingsOpen, setStandingsOpen] = useState(false);

  const send = (action: string, payload: Record<string, unknown> = {}) => {
    mavinciLink.command('quiz', action, payload)
      .then(() => setError(null))
      .catch((reason) => setError(reason instanceof Error ? reason.message : String(reason)));
  };
  const press = (button: QuizMasterButton) => send('master', { button });

  const q = state.question;
  const next = state.nextStep;
  const nextButton = next?.pilot?.split(/\s*\/\s*/)[0]?.toUpperCase();
  // Trwa nasłuchiwanie, a czas jeszcze leci i nie wszyscy odpowiedzieli: nic nie przeskakuje dalej ani nie zrywa
  // zbierania odpowiedzi. Wcześniejsze odsłonięcie tylko przytrzymaniem „Odsłoń teraz”.
  const lock = state.revealLock;
  const locked = Boolean(lock);

  // Drużyny, ranking i nazwy stolików — na tablecie tylko na żądanie (nakładka), żeby przy pytaniach widać było konkrety.
  const hasStandings = Boolean(state.teams?.length || state.ranking?.length || state.tables?.length);
  const standings = <View style={styles.statusCol}>
    {!!state.tables?.length && <TableNamesCard tables={state.tables} send={send} />}

    {(state.teams?.length || state.ranking?.length) ? <View style={styles.rankRow}>
      {!!state.teams?.length && <View style={[styles.card, { flex: 1 }]}>
        <Text style={styles.kicker}>DRUŻYNY</Text>
        {state.teams.slice(0, 10).map((team) => <View key={team.name} style={styles.rankLine}>
          <Text style={styles.rankNo}>{team.rank}.</Text><Text style={styles.rankName} numberOfLines={1}>{team.name}</Text><Text style={styles.rankScore}>{team.score}</Text>
        </View>)}
      </View>}
      {!!state.ranking?.length && <View style={[styles.card, { flex: 1 }]}>
        <Text style={styles.kicker}>RANKING</Text>
        {state.ranking.slice(0, 10).map((player) => <View key={`${player.rank}-${player.name}`} style={styles.rankLine}>
          <Text style={styles.rankNo}>{player.rank}.</Text><Text style={styles.rankName} numberOfLines={1}>{player.name}</Text><Text style={styles.rankScore}>{player.score}</Text>
        </View>)}
      </View>}
    </View> : null}
  </View>;

  const status = <View style={styles.statusCol}>
    <View style={styles.headRow}>
      <View style={{ flex: 1 }}>
        <Text style={styles.eyebrow}>{state.quizName}</Text>
        <Text style={styles.phase} numberOfLines={1}>{state.categoryName || state.phaseLabel}</Text>
        <Text style={styles.meta}>
          {state.phase === 'question'
            ? `Kat. ${state.categoryNumber}/${state.totalCategories} · pytanie ${state.questionNumber}/${state.totalQuestions} · slajd ${state.slideNumber}/${state.totalSlides}`
            : state.phaseLabel}
        </Text>
      </View>
      {hasStandings && !state.declaration && <TouchableOpacity style={styles.standingsButton} onPress={() => setStandingsOpen(true)} accessibilityLabel="Pokaż drużyny i ranking">
        <Feather name="award" size={18} color={colors.primary.gold} />
        <Text style={styles.standingsButtonText}>Ranking i drużyny</Text>
      </TouchableOpacity>}
      {state.timer && <View style={[styles.timer, !state.timer.running && styles.timerPaused]}>
        <Text style={styles.timerText}>{String(Math.floor(state.timer.left / 60)).padStart(2, '0')}:{String(state.timer.left % 60).padStart(2, '0')}</Text>
        {!state.timer.running && <Text style={styles.timerHint}>PAUZA</Text>}
      </View>}
    </View>

    {next && <View style={styles.next}>
      <Text style={styles.nextLabel}>NASTĘPNY KROK · {next.pilot}</Text>
      <Text style={styles.nextText}>{next.label}</Text>
      {!!next.then && <Text style={styles.nextThen}>{next.then}</Text>}
    </View>}

    {state.notice && <Text style={styles.notice}>{state.notice}</Text>}
    {state.emergency && <Text style={styles.emergency}>EKRAN AWARYJNY WŁĄCZONY</Text>}
    {error && <Text style={styles.error}>{error}</Text>}

    {state.phase === 'question' && !q && !!state.slideTitle && <View style={styles.card}>
      <Text style={styles.kicker}>{state.slideKind === 'screen' ? 'PRZEBITKA' : state.slideKind === 'media' ? 'MEDIA' : 'SLAJD'}</Text>
      <Text style={styles.question}>{state.slideTitle}</Text>
    </View>}

    {q && <View style={styles.card}>
      <View style={styles.rowBetween}>
        <Text style={styles.kicker}>{q.typeLabel.toUpperCase()}</Text>
        {q.type !== 'first-to-answer' && q.type !== 'guess-the-melody' && <Text style={styles.count}>Odpowiedzi: {q.answered}/{q.expected}</Text>}
      </View>
      <Text style={styles.question}>{q.text}</Text>
      {q.answers.length > 0 && q.type !== 'first-to-answer' && q.type !== 'guess-the-melody' && <View style={styles.answers}>
        {q.answers.map((answer, index) => <View key={index} style={styles.answer}>
          <Text style={styles.answerLetter}>{LETTERS[index]}</Text>
          <Text style={styles.answerText} numberOfLines={2}>{answer}</Text>
        </View>)}
      </View>}
      {!!q.correct && <View style={styles.correct}>
        <Text style={styles.correctLabel}>POPRAWNA (tylko dla prowadzącego)</Text>
        <Text style={styles.correctText}>{q.correct}</Text>
      </View>}
      {!!q.ftpBuzzer && <View style={styles.buzzer}>
        <Text style={styles.correctLabel}>ZGŁOSIŁ SIĘ</Text>
        <Text style={styles.buzzerText}>{q.ftpBuzzer}</Text>
      </View>}
      {!!q.hostNote && <Text style={styles.noteText}>{q.hostNote}</Text>}
      {q.missing.length > 0 && !q.revealed && <Text style={styles.missing} numberOfLines={3}>Bez odpowiedzi: {q.missing.join(', ')}</Text>}
    </View>}

    {state.declaration?.tables && <DeclarationEditor declaration={state.declaration} send={send} />}
    {state.declaration && !state.declaration.tables && <View style={styles.card}>
      <Text style={styles.kicker}>DEKLARACJA · {state.declaration.index + 1}/{state.declaration.total}</Text>
      <Text style={styles.question}>{state.declaration.name}</Text>
      <Text style={styles.meta}>Przy stoliku: {state.declaration.members.length} · bez stolika: {state.declaration.unassigned}</Text>
      {state.declaration.members.length > 0 && <Text style={styles.members}>{state.declaration.members.join(' · ')}</Text>}
    </View>}

  </View>;

  const keypad = <View style={[styles.keypad, landscape && styles.keypadSide]}>
    <Text style={styles.keypadTitle}>PILOT PROWADZĄCEGO</Text>
    <View style={styles.gridRow}>
      <PadButton label="OK" sub={locked ? 'zablokowane' : 'zatwierdź / dalej'} icon="check" color={colors.primary.gold} highlight={!locked && nextButton === 'OK'} onPress={() => press('OK')} disabled={locked} />
      <PadButton label="START" sub={locked ? 'zablokowane' : 'czas / media'} icon="play" color={GREEN} highlight={!locked && nextButton === 'START'} onPress={() => press('START')} disabled={locked} />
    </View>
    {state.revealLock && <HoldButton
      label={`Odsłoń teraz (${state.revealLock.answered}/${state.revealLock.expected}, ${state.revealLock.timeLeft} s)`}
      onConfirm={() => send('force-reveal')}
    />}
    <View style={styles.gridRow}>
      <PadButton label="F1" sub="dobrze" icon="thumbs-up" color={GREEN} highlight={nextButton === 'F1'} onPress={() => press('F1')} />
      <PadButton label="F2" sub="źle" icon="thumbs-down" color={RED} highlight={nextButton === 'F2'} onPress={() => press('F2')} />
    </View>
    <View style={styles.gridRow}>
      <PadButton label="VIEW" sub="najszybszy / podium" icon="eye" color="#60a5fa" onPress={() => press('VIEW')} />
      <PadButton label="STAT" sub="statystyki" icon="bar-chart-2" color="#a78bfa" onPress={() => press('STATISTIC')} />
    </View>
    <View style={styles.gridRow}>
      <PadButton label="STOP" sub="pauza czasu" icon="pause" color="#f59e0b" onPress={() => press('STOP')} />
      <PadButton label="+10 s" sub="czas" icon="plus-circle" color="#f59e0b" onPress={() => send('add-time')} disabled={!state.timer} />
    </View>
    <View style={styles.gridRow}>
      <PadButton label="COFNIJ" sub="ostatni krok" icon="rotate-ccw" color="#94a3b8" onPress={() => press('PREV')} disabled={!state.canUndo || locked || Boolean(state.listening)} />
      <PadButton label={state.language || 'JĘZYK'} sub="język ekranu" icon="globe" color="#94a3b8" onPress={() => send('language')} disabled={!state.language} />
    </View>
    <HoldButton label={state.emergency ? 'Wyłącz ekran awaryjny' : 'Ekran awaryjny'} danger onConfirm={() => { press('POWER'); setTimeout(() => press('POWER'), 150); }} />
  </View>;

  // Jeden główny przycisk na dole: zawsze robi następny krok gry (sam wybiera OK albo START),
  // więc prowadzący nie musi pamiętać, który przycisk pilota jest teraz właściwy.
  const primaryButton: QuizMasterButton = nextButton === 'START' ? 'START' : 'OK';
  const bottomBar = <View style={styles.bottomBar}>
    <TouchableOpacity
      style={[styles.undo, (!state.canUndo || locked || state.listening) && styles.disabled]}
      disabled={!state.canUndo || locked || Boolean(state.listening)}
      onPress={() => { if (!locked && !state.listening) press('PREV'); }}
      accessibilityLabel="Cofnij ostatni krok"
    >
      <Feather name="rotate-ccw" size={20} color={colors.text.primary} />
      <Text style={styles.undoText}>COFNIJ</Text>
    </TouchableOpacity>
    {locked && lock
      ? <View style={styles.primaryLocked} accessibilityLabel="Zbieranie odpowiedzi — przycisk dalej zablokowany">
        <Feather name="lock" size={26} color={colors.text.primary} />
        <View style={{ flexShrink: 1 }}>
          <Text style={styles.primaryLockedText} numberOfLines={1}>Zbieram odpowiedzi · {lock.timeLeft} s · {lock.answered}/{lock.expected}</Text>
          <Text style={styles.primaryLockedSub} numberOfLines={1}>DALEJ odblokuje się po czasie albo gdy odpowiedzą wszyscy</Text>
        </View>
      </View>
      : <TouchableOpacity
        style={[styles.primary, primaryButton === 'START' && { backgroundColor: GREEN, borderColor: GREEN }]}
        onPress={() => press(primaryButton)}
        activeOpacity={0.7}
        accessibilityLabel={`Dalej: ${next?.label || 'następny krok'}`}
      >
        <Feather name={primaryButton === 'START' ? 'play' : 'arrow-right'} size={28} color="#111" />
        <View style={{ flexShrink: 1 }}>
          <Text style={styles.primaryText} numberOfLines={1}>DALEJ{next ? ` · ${next.label}` : ''}</Text>
          <Text style={styles.primarySub} numberOfLines={1}>{next?.then || `pilot: ${primaryButton}`}</Text>
        </View>
      </TouchableOpacity>}
  </View>;

  return <View style={{ flex: 1 }}>
    {landscape
      ? <View style={styles.split}>
        <ScrollView style={{ flex: 1 }} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">{status}</ScrollView>
        <ScrollView style={styles.side} contentContainerStyle={styles.content}>{keypad}</ScrollView>
      </View>
      : <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">{status}{keypad}</ScrollView>}
    {bottomBar}
    <Modal visible={standingsOpen} transparent animationType="fade" onRequestClose={() => setStandingsOpen(false)} supportedOrientations={['landscape', 'portrait']}>
      <Pressable style={styles.overlay} onPress={() => setStandingsOpen(false)}>
        <Pressable style={styles.sheet} onPress={() => undefined}>
          <View style={styles.sheetHead}>
            <Text style={styles.phase}>Ranking i drużyny</Text>
            <TouchableOpacity style={styles.sheetClose} onPress={() => setStandingsOpen(false)} accessibilityLabel="Zamknij">
              <Feather name="x" size={22} color={colors.text.primary} />
            </TouchableOpacity>
          </View>
          <ScrollView contentContainerStyle={{ gap: spacing.md }} keyboardShouldPersistTaps="handled">{standings}</ScrollView>
        </Pressable>
      </Pressable>
    </Modal>
  </View>;
}

function PadButton({ label, sub, icon, color, onPress, big, dark, highlight, disabled }: {
  label: string; sub?: string; icon: React.ComponentProps<typeof Feather>['name']; color: string;
  onPress: () => void; big?: boolean; dark?: boolean; highlight?: boolean; disabled?: boolean;
}) {
  const filled = big || highlight;
  return <TouchableOpacity
    style={[styles.pad, big && styles.padBig, { borderColor: color }, filled && { backgroundColor: color }, highlight && !big && styles.padHighlight, disabled && styles.disabled]}
    onPress={onPress}
    disabled={disabled}
    activeOpacity={0.6}
    accessibilityLabel={`${label}${sub ? ` — ${sub}` : ''}`}
  >
    <Feather name={icon} size={big ? 30 : 20} color={filled ? (dark ? '#111' : '#fff') : color} />
    <Text style={[styles.padLabel, big && styles.padLabelBig, filled && { color: dark ? '#111' : '#fff' }]}>{label}</Text>
    {!!sub && <Text style={[styles.padSub, filled && { color: dark ? '#111' : '#fff', opacity: 0.75 }]}>{sub}</Text>}
  </TouchableOpacity>;
}

/** Przytrzymaj 1,5 s (jak w panelu na komputerze) — przycisk z paskiem postępu, chroni przed przypadkowym dotknięciem. */
function HoldButton({ label, onConfirm, danger }: { label: string; onConfirm: () => void; danger?: boolean }) {
  const [progress, setProgress] = useState(0);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  const start = useRef(0);
  const stop = () => {
    if (timer.current) clearInterval(timer.current);
    timer.current = null;
    setProgress(0);
  };
  const color = danger ? RED : '#f59e0b';
  return <TouchableOpacity
    activeOpacity={0.8}
    style={[styles.hold, { borderColor: color }]}
    onPressIn={() => {
      start.current = Date.now();
      timer.current = setInterval(() => {
        const value = Math.min(1, (Date.now() - start.current) / 1500);
        setProgress(value);
        if (value >= 1) {
          stop();
          Vibration.vibrate(30);
          onConfirm();
        }
      }, 30);
    }}
    onPressOut={stop}
    accessibilityLabel={`${label} — przytrzymaj`}
  >
    <View style={[styles.holdFill, { width: `${progress * 100}%`, backgroundColor: color }]} />
    <Feather name={danger ? 'alert-octagon' : 'unlock'} size={18} color={colors.text.primary} />
    <Text style={styles.holdText}>{label} · przytrzymaj</Text>
  </TouchableOpacity>;
}

const styles = StyleSheet.create({
  split: { flex: 1, flexDirection: 'row' },
  side: { width: 380, flexGrow: 0, borderLeftWidth: 1, borderLeftColor: colors.layer.veil },
  content: { padding: spacing.md, gap: spacing.md, paddingBottom: spacing.xxl },
  statusCol: { gap: spacing.md },
  headRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  eyebrow: { color: colors.primary.gold, fontSize: 11, fontWeight: '800', letterSpacing: 2 },
  phase: { color: colors.text.primary, fontSize: 22, fontWeight: '800', marginTop: 2 },
  meta: { color: colors.text.tertiary, fontSize: 13, marginTop: 2 },
  timer: { minWidth: 110, paddingVertical: spacing.sm, paddingHorizontal: spacing.md, alignItems: 'center', borderRadius: borderRadius.lg, borderWidth: 2, borderColor: GREEN },
  timerPaused: { borderColor: '#f59e0b' },
  timerText: { color: colors.text.primary, fontSize: 30, fontWeight: '900', fontVariant: ['tabular-nums'] },
  timerHint: { color: '#f59e0b', fontSize: 11, fontWeight: '900', letterSpacing: 1 },
  next: { padding: spacing.md, borderRadius: borderRadius.lg, borderWidth: 2, borderColor: colors.primary.gold, backgroundColor: 'rgba(211,187,115,0.08)' },
  nextLabel: { color: colors.primary.gold, fontSize: 11, fontWeight: '900', letterSpacing: 1.5 },
  nextText: { color: colors.text.primary, fontSize: 19, fontWeight: '800', marginTop: 4 },
  nextThen: { color: colors.text.secondary, fontSize: 13, marginTop: 2 },
  notice: { color: '#fde68a', fontSize: 14, padding: spacing.sm, borderRadius: borderRadius.md, backgroundColor: 'rgba(245,158,11,0.12)' },
  emergency: { color: '#fff', fontSize: 14, fontWeight: '900', letterSpacing: 1, padding: spacing.sm, borderRadius: borderRadius.md, backgroundColor: RED, textAlign: 'center' },
  error: { color: colors.status.error, fontSize: 14 },
  card: { gap: spacing.sm, padding: spacing.md, backgroundColor: colors.background.tertiary, borderRadius: borderRadius.lg, borderWidth: 1, borderColor: colors.border.default },
  kicker: { color: colors.text.tertiary, fontSize: 11, fontWeight: '900', letterSpacing: 1.5 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  count: { color: colors.text.primary, fontSize: 15, fontWeight: '800' },
  question: { color: colors.text.primary, fontSize: 20, fontWeight: '700', lineHeight: 27 },
  answers: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  answer: { flexBasis: '48%', flexGrow: 1, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, padding: spacing.sm, borderRadius: borderRadius.md, backgroundColor: colors.layer.well },
  answerLetter: { width: 28, height: 28, borderRadius: 14, textAlign: 'center', lineHeight: 28, overflow: 'hidden', backgroundColor: colors.layer.veilStrong, color: colors.text.primary, fontWeight: '900' },
  answerText: { flex: 1, color: colors.text.primary, fontSize: 15 },
  correct: { padding: spacing.sm, borderRadius: borderRadius.md, backgroundColor: 'rgba(60,207,126,0.12)', borderWidth: 1, borderColor: 'rgba(60,207,126,0.4)' },
  correctLabel: { color: GREEN, fontSize: 11, fontWeight: '900', letterSpacing: 1 },
  correctText: { color: colors.text.primary, fontSize: 18, fontWeight: '800', marginTop: 2 },
  buzzer: { padding: spacing.sm, borderRadius: borderRadius.md, backgroundColor: 'rgba(96,165,250,0.12)', borderWidth: 1, borderColor: 'rgba(96,165,250,0.45)' },
  buzzerText: { color: colors.text.primary, fontSize: 22, fontWeight: '900', marginTop: 2 },
  noteText: { color: '#fde68a', fontSize: 14, lineHeight: 20 },
  missing: { color: colors.text.tertiary, fontSize: 13 },
  members: { color: colors.text.secondary, fontSize: 14, lineHeight: 20 },
  rankRow: { flexDirection: 'row', gap: spacing.md },
  rankLine: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  rankNo: { width: 26, color: colors.text.tertiary, fontWeight: '800' },
  rankName: { flex: 1, color: colors.text.primary, fontSize: 14 },
  rankScore: { color: colors.primary.gold, fontWeight: '900', fontVariant: ['tabular-nums'] },
  keypad: { gap: spacing.sm },
  standingsButton: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, paddingHorizontal: spacing.md, paddingVertical: spacing.sm, borderRadius: borderRadius.lg, borderWidth: 1, borderColor: colors.primary.gold },
  standingsButtonText: { color: colors.text.primary, fontSize: 14, fontWeight: '800' },
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', alignItems: 'center', justifyContent: 'center', padding: spacing.xl },
  sheet: { width: '100%', maxWidth: 900, maxHeight: '90%', gap: spacing.md, padding: spacing.lg, borderRadius: borderRadius.lg, backgroundColor: colors.background.elevated, borderWidth: 1, borderColor: colors.border.default },
  sheetHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  sheetClose: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 22, backgroundColor: colors.layer.veil },
  keypadTitle: { color: colors.text.tertiary, fontSize: 11, fontWeight: '900', letterSpacing: 1.5 },
  bottomBar: { flexDirection: 'row', gap: spacing.sm, padding: spacing.md, borderTopWidth: 1, borderTopColor: colors.layer.veil, backgroundColor: colors.background.secondary },
  undo: { width: 130, alignItems: 'center', justifyContent: 'center', gap: 2, borderRadius: borderRadius.lg, borderWidth: 2, borderColor: '#94a3b8', backgroundColor: colors.layer.well },
  undoText: { color: colors.text.primary, fontSize: 13, fontWeight: '900', letterSpacing: 1 },
  primary: { flex: 1, minHeight: 84, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.md, paddingHorizontal: spacing.lg, borderRadius: borderRadius.lg, borderWidth: 2, borderColor: colors.primary.gold, backgroundColor: colors.primary.gold },
  primaryLocked: { flex: 1, minHeight: 84, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.md, paddingHorizontal: spacing.lg, borderRadius: borderRadius.lg, borderWidth: 2, borderStyle: 'dashed', borderColor: colors.border.default, backgroundColor: colors.layer.well },
  primaryLockedText: { color: colors.text.primary, fontSize: 22, fontWeight: '900', fontVariant: ['tabular-nums'] },
  primaryLockedSub: { color: colors.text.tertiary, fontSize: 13, fontWeight: '700' },
  primaryText: { color: '#111', fontSize: 24, fontWeight: '900' },
  primarySub: { color: '#111', fontSize: 13, fontWeight: '700', opacity: 0.75 },
  keypadSide: {},
  bigRow: { flexDirection: 'row', gap: spacing.sm },
  gridRow: { flexDirection: 'row', gap: spacing.sm },
  pad: { flex: 1, minHeight: 74, alignItems: 'center', justifyContent: 'center', gap: 2, borderRadius: borderRadius.lg, borderWidth: 2, backgroundColor: colors.layer.well },
  padBig: { minHeight: 120 },
  padHighlight: { borderWidth: 3 },
  padLabel: { color: colors.text.primary, fontSize: 15, fontWeight: '900', letterSpacing: 1 },
  padLabelBig: { fontSize: 22 },
  padSub: { color: colors.text.tertiary, fontSize: 11, fontWeight: '700' },
  disabled: { opacity: 0.35 },
  hold: { minHeight: 56, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm, borderRadius: borderRadius.lg, borderWidth: 2, overflow: 'hidden', backgroundColor: colors.layer.well },
  holdFill: { position: 'absolute', left: 0, top: 0, bottom: 0, opacity: 0.45 },
  holdText: { color: colors.text.primary, fontSize: 14, fontWeight: '800' },
});
