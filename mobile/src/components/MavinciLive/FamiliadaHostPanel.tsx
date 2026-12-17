import React, { useState } from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, Vibration, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { mavinciLink } from '../../lib/mavinciLink';
import { useTabletLayout } from '../../hooks/useTabletLayout';
import { borderRadius, colors, spacing } from '../../theme';
import type { FamiliadaLinkState, FamiliadaLinkTeam, FamiliadaTeamId } from './linkTypes';

const TEAM_COLOR: Record<FamiliadaTeamId, string> = { red: '#ef4a5a', blue: '#3b82f6' };
const GOLD = '#f5c542';

/**
 * Panel prowadzącego Familiady na tablecie. Przyciski wysyłają na komputer te same polecenia co panel
 * prowadzącego w Mavinci LIVE (odkryj odpowiedź, daj szansę, błąd, przyznaj punkty, dalej) — tablica,
 * dźwięki i światło reagują tak samo, a stan wraca z komputera.
 */
export function FamiliadaHostPanel({ state }: { state: FamiliadaLinkState }) {
  const { landscape } = useTabletLayout();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const send = (action: string, payload: Record<string, unknown> = {}) => {
    if (busy) return;
    setBusy(true);
    Vibration.vibrate(10);
    mavinciLink.command('familiada', action, payload)
      .then(() => setError(null))
      .catch((reason) => setError(reason instanceof Error ? reason.message : String(reason)))
      .finally(() => setBusy(false));
  };

  const teams = state.teams;
  const phase = state.phase || 'welcome';

  if (phase === 'welcome' || phase === 'intro') {
    return <ScrollView contentContainerStyle={styles.content}>
      <View style={styles.card}>
        <Text style={styles.eyebrow}>FAMILIADA · GOTOWOŚĆ STUDIA</Text>
        <Text style={styles.headline}>{state.showTitle || 'Familiada'}</Text>
        {!!state.gameName && <Text style={styles.meta}>Gra: {state.gameName} · {state.totalRounds} pytań</Text>}
        {teams && <View style={styles.versus}>
          <Text style={[styles.versusName, { color: TEAM_COLOR.red }]} numberOfLines={1}>{teams.red.name}</Text>
          <Text style={styles.versusVs}>vs</Text>
          <Text style={[styles.versusName, { color: TEAM_COLOR.blue, textAlign: 'right' }]} numberOfLines={1}>{teams.blue.name}</Text>
        </View>}
      </View>
      {phase === 'intro'
        ? <View style={[styles.card, styles.center]}>
          <Text style={styles.kicker}>INTRO GRA</Text>
          <Text style={styles.countdown}>{state.introSecondsLeft ?? 0}</Text>
          <Text style={styles.meta}>Pierwsza bitwa pojawi się po zakończeniu intro.</Text>
        </View>
        : <>
          <BigButton
            label="Rozpocznij grę"
            sub={state.startBlocker || 'zabrzmi pełne intro'}
            icon="play"
            color={colors.primary.gold}
            disabled={Boolean(state.startBlocker) || busy}
            onPress={() => send('start')}
          />
          <Text style={styles.hint}>Nazwę teleturnieju, drużyny i grę ustawiasz na komputerze.</Text>
        </>}
      {error && <Text style={styles.error}>{error}</Text>}
    </ScrollView>;
  }

  if (phase === 'finish' && teams) {
    const winner = state.winner ? teams[state.winner] : null;
    return <ScrollView contentContainerStyle={styles.content}>
      <View style={[styles.card, styles.center]}>
        <Text style={styles.eyebrow}>WYNIK KOŃCOWY</Text>
        <Text style={[styles.headline, winner && { color: TEAM_COLOR[winner.id] }]}>{winner ? `Wygrywa ${winner.name}` : 'Remis'}</Text>
        <View style={styles.finalRow}>
          {(['red', 'blue'] as const).map((id) => <View key={id} style={[styles.finalTeam, { borderColor: TEAM_COLOR[id] }]}>
            <Text style={[styles.teamName, { color: TEAM_COLOR[id] }]} numberOfLines={1}>{teams[id].name}</Text>
            <Text style={styles.teamScore}>{teams[id].score}</Text>
          </View>)}
        </View>
      </View>
      <Text style={styles.hint}>Kolejną turę albo powrót do Wedding Show wybierasz na komputerze.</Text>
    </ScrollView>;
  }

  const board = <View style={styles.boardCol}>
    <View style={styles.questionCard}>
      <View style={styles.rowBetween}>
        <Text style={styles.kicker}>PYTANIE {state.roundNumber}/{state.totalRounds}</Text>
        <Text style={styles.multiplier}>× {state.multiplier}</Text>
      </View>
      <Text style={styles.question}>{state.question}</Text>
    </View>

    <View style={styles.stage}>
      <View style={{ flex: 1 }}>
        <Text style={styles.stageTitle}>{state.stage?.title}</Text>
        {!!state.stage?.hint && <Text style={styles.stageHint}>{state.stage.hint}</Text>}
      </View>
      <View style={styles.pool}>
        <Text style={styles.poolLabel}>PULA</Text>
        <Text style={styles.poolValue}>{state.roundScore ?? 0}</Text>
      </View>
    </View>

    <View style={styles.answers}>
      {(state.options || []).map((option) => {
        const disabled = option.revealed || !state.canChooseAnswer || busy;
        return <TouchableOpacity
          key={option.id}
          style={[styles.answer, option.revealed && styles.answerRevealed, !option.revealed && !state.canChooseAnswer && styles.disabled]}
          disabled={disabled}
          activeOpacity={0.6}
          onPress={() => send('reveal', { optionId: option.id })}
          accessibilityLabel={`Odpowiedź ${option.number}: ${option.text}, ${option.points} punktów`}
        >
          <Text style={[styles.answerNo, option.revealed && styles.answerNoRevealed]}>{option.number}</Text>
          <Text style={[styles.answerText, option.revealed && styles.answerTextRevealed]} numberOfLines={2}>{option.text}</Text>
          <Text style={[styles.answerPoints, option.revealed && styles.answerTextRevealed]}>{option.points}</Text>
        </TouchableOpacity>;
      })}
    </View>

    {state.canNextFaceoff && <BigButton label="Następna bitwa" icon="refresh-cw" color={colors.primary.gold} onPress={() => send('next-faceoff')} disabled={busy} />}
    {state.next && <BigButton
      label={state.next.label}
      sub={state.next.enabled ? undefined : 'najpierw przyznaj punkty i odsłoń wszystkie odpowiedzi'}
      icon={state.next.action === 'finish' ? 'award' : 'skip-forward'}
      color={colors.primary.gold}
      disabled={!state.next.enabled || busy}
      onPress={() => send(state.next!.action)}
    />}
    {error && <Text style={styles.error}>{error}</Text>}
  </View>;

  if (!teams) return <ScrollView contentContainerStyle={styles.content}>{board}</ScrollView>;
  const red = <TeamColumn team={teams.red} roundScore={state.roundScore ?? 0} busy={busy} send={send} />;
  const blue = <TeamColumn team={teams.blue} roundScore={state.roundScore ?? 0} busy={busy} send={send} />;

  return landscape
    ? <View style={styles.split}>
      <ScrollView style={styles.side} contentContainerStyle={styles.content}>{red}</ScrollView>
      <ScrollView style={{ flex: 1 }} contentContainerStyle={styles.content}>{board}</ScrollView>
      <ScrollView style={styles.side} contentContainerStyle={styles.content}>{blue}</ScrollView>
    </View>
    : <ScrollView contentContainerStyle={styles.content}>
      <View style={styles.teamsRow}><View style={{ flex: 1 }}>{red}</View><View style={{ flex: 1 }}>{blue}</View></View>
      {board}
    </ScrollView>;
}

function TeamColumn({ team, roundScore, busy, send }: {
  team: FamiliadaLinkTeam; roundScore: number; busy: boolean; send: (action: string, payload?: Record<string, unknown>) => void;
}) {
  const color = TEAM_COLOR[team.id];
  const highlighted = team.active || team.buzzed;
  return <View style={[styles.team, { borderColor: highlighted ? color : colors.border.default }, highlighted && { backgroundColor: `${color}1f` }]}>
    <View style={styles.rowBetween}>
      <Text style={[styles.teamName, { color }]} numberOfLines={1}>{team.name}</Text>
      {(team.buzzed || team.status) && <Text style={[styles.status, { backgroundColor: color }]}>{team.buzzed ? 'PIERWSI' : team.status}</Text>}
    </View>
    <Text style={styles.teamScore}>{team.score}</Text>
    <View style={styles.losses}>
      {[0, 1, 2].map((index) => <Text key={index} style={[styles.loss, index < team.losses && styles.lossOn]}>✕</Text>)}
    </View>
    {team.faceoff
      ? <>
        {team.canGiveChance && <TeamButton label="Daj szansę" icon="check-circle" color={color} filled onPress={() => send('chance', { team: team.id })} disabled={busy} />}
        {team.showBigMiss && <TeamButton
          label={team.bigMissUsed ? 'Duży błąd wykorzystany' : 'Duży błąd'}
          icon="x-octagon"
          color={color}
          onPress={() => send('big-miss', { team: team.id })}
          disabled={!team.canBigMiss || busy}
        />}
      </>
      : <TeamButton label="Utrata szansy" icon="x" color={color} onPress={() => send('miss', { team: team.id })} disabled={!team.canMiss || busy} />}
    <TeamButton
      label={team.awarded ? 'Punkty przyznane' : `Przyznaj ${roundScore} pkt`}
      icon="award"
      color={GOLD}
      filled={team.canAward}
      onPress={() => send('award', { team: team.id })}
      disabled={!team.canAward || busy}
    />
  </View>;
}

function TeamButton({ label, icon, color, onPress, disabled, filled }: {
  label: string; icon: React.ComponentProps<typeof Feather>['name']; color: string; onPress: () => void; disabled?: boolean; filled?: boolean;
}) {
  return <TouchableOpacity
    style={[styles.teamButton, { borderColor: color }, filled && !disabled && { backgroundColor: color }, disabled && styles.disabled]}
    onPress={onPress}
    disabled={disabled}
    activeOpacity={0.6}
    accessibilityLabel={label}
  >
    <Feather name={icon} size={20} color={filled && !disabled ? '#111' : color} />
    <Text style={[styles.teamButtonText, filled && !disabled && { color: '#111' }]}>{label}</Text>
  </TouchableOpacity>;
}

function BigButton({ label, sub, icon, color, onPress, disabled }: {
  label: string; sub?: string; icon: React.ComponentProps<typeof Feather>['name']; color: string; onPress: () => void; disabled?: boolean;
}) {
  return <TouchableOpacity
    style={[styles.big, { borderColor: color, backgroundColor: disabled ? colors.layer.well : color }, disabled && styles.disabledSoft]}
    onPress={onPress}
    disabled={disabled}
    activeOpacity={0.6}
    accessibilityLabel={label}
  >
    <Feather name={icon} size={24} color={disabled ? color : '#111'} />
    <View>
      <Text style={[styles.bigText, disabled && { color: colors.text.primary }]}>{label}</Text>
      {!!sub && <Text style={[styles.bigSub, disabled && { color: colors.text.tertiary }]}>{sub}</Text>}
    </View>
  </TouchableOpacity>;
}

const styles = StyleSheet.create({
  split: { flex: 1, flexDirection: 'row' },
  side: { width: 270, flexGrow: 0 },
  content: { padding: spacing.md, gap: spacing.md, paddingBottom: spacing.xxl },
  center: { alignItems: 'center' },
  card: { gap: spacing.sm, padding: spacing.lg, backgroundColor: colors.background.tertiary, borderRadius: borderRadius.lg, borderWidth: 1, borderColor: colors.border.default },
  eyebrow: { color: colors.primary.gold, fontSize: 11, fontWeight: '800', letterSpacing: 2 },
  headline: { color: colors.text.primary, fontSize: 30, fontWeight: '900' },
  meta: { color: colors.text.tertiary, fontSize: 14 },
  hint: { color: colors.text.tertiary, fontSize: 13 },
  kicker: { color: colors.text.tertiary, fontSize: 11, fontWeight: '900', letterSpacing: 1.5 },
  error: { color: colors.status.error, fontSize: 14 },
  versus: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, marginTop: spacing.sm },
  versusName: { flex: 1, fontSize: 24, fontWeight: '900' },
  versusVs: { color: colors.text.tertiary, fontSize: 16, fontWeight: '800' },
  countdown: { color: colors.primary.gold, fontSize: 72, fontWeight: '900', fontVariant: ['tabular-nums'] },
  finalRow: { flexDirection: 'row', gap: spacing.md, marginTop: spacing.md, alignSelf: 'stretch' },
  finalTeam: { flex: 1, alignItems: 'center', padding: spacing.md, borderRadius: borderRadius.lg, borderWidth: 2 },
  boardCol: { gap: spacing.md },
  questionCard: { gap: spacing.xs, padding: spacing.md, borderRadius: borderRadius.lg, backgroundColor: colors.background.tertiary, borderWidth: 1, borderColor: colors.border.default },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: spacing.sm },
  multiplier: { color: colors.primary.gold, fontSize: 18, fontWeight: '900' },
  question: { color: colors.text.primary, fontSize: 22, fontWeight: '800', lineHeight: 29 },
  stage: { flexDirection: 'row', gap: spacing.md, alignItems: 'center', padding: spacing.md, borderRadius: borderRadius.lg, borderWidth: 2, borderColor: colors.primary.gold, backgroundColor: 'rgba(211,187,115,0.08)' },
  stageTitle: { color: colors.text.primary, fontSize: 18, fontWeight: '800' },
  stageHint: { color: colors.text.secondary, fontSize: 13, marginTop: 2 },
  pool: { alignItems: 'center', minWidth: 86 },
  poolLabel: { color: colors.primary.gold, fontSize: 11, fontWeight: '900', letterSpacing: 1.5 },
  poolValue: { color: colors.text.primary, fontSize: 32, fontWeight: '900', fontVariant: ['tabular-nums'] },
  answers: { gap: spacing.sm },
  answer: { minHeight: 64, flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingHorizontal: spacing.md, borderRadius: borderRadius.lg, borderWidth: 2, borderColor: GOLD, backgroundColor: colors.layer.well },
  answerRevealed: { borderColor: colors.border.default, backgroundColor: 'rgba(245,197,66,0.08)' },
  answerNo: { width: 36, height: 36, borderRadius: 18, overflow: 'hidden', textAlign: 'center', lineHeight: 36, backgroundColor: GOLD, color: '#111', fontSize: 18, fontWeight: '900' },
  answerNoRevealed: { backgroundColor: colors.layer.veilStrong, color: colors.text.tertiary },
  answerText: { flex: 1, color: colors.text.primary, fontSize: 19, fontWeight: '800' },
  answerTextRevealed: { color: colors.text.tertiary, textDecorationLine: 'line-through' },
  answerPoints: { color: GOLD, fontSize: 22, fontWeight: '900', fontVariant: ['tabular-nums'] },
  teamsRow: { flexDirection: 'row', gap: spacing.md },
  team: { gap: spacing.sm, padding: spacing.md, borderRadius: borderRadius.lg, borderWidth: 2, backgroundColor: colors.background.tertiary },
  teamName: { flex: 1, fontSize: 20, fontWeight: '900' },
  status: { color: '#111', fontSize: 10, fontWeight: '900', letterSpacing: 1, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999, overflow: 'hidden' },
  teamScore: { color: colors.text.primary, fontSize: 44, fontWeight: '900', fontVariant: ['tabular-nums'] },
  losses: { flexDirection: 'row', gap: spacing.sm },
  loss: { color: colors.layer.veilStrong, fontSize: 26, fontWeight: '900' },
  lossOn: { color: '#ef4a5a' },
  teamButton: { minHeight: 60, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm, paddingHorizontal: spacing.sm, borderRadius: borderRadius.lg, borderWidth: 2, backgroundColor: colors.layer.well },
  teamButtonText: { color: colors.text.primary, fontSize: 15, fontWeight: '900', textAlign: 'center', flexShrink: 1 },
  big: { minHeight: 72, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.md, borderRadius: borderRadius.lg, borderWidth: 2, paddingHorizontal: spacing.md },
  bigText: { color: '#111', fontSize: 20, fontWeight: '900' },
  bigSub: { color: '#111', fontSize: 12, fontWeight: '700', opacity: 0.75 },
  disabled: { opacity: 0.35 },
  disabledSoft: { opacity: 0.7 },
});
