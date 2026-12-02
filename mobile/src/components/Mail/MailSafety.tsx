import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Linking, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Feather } from '@expo/vector-icons';

import { borderRadius, colors, spacing, typography } from '../../theme';
import { blockableSenderDomain, parseMailSender, spamPurgeDate, SPAM_RETENTION_DAYS, type MailSafetyReport } from '../../lib/mailSafety';
import { loadSpamSenders, markMailSpam, unblockSpamSender, type MailItem, type MailSpamBlock, type MailSpamSender } from '../../lib/mailApi';
import { Sheet, SheetActions, kit, type useNotice } from '../Inquiries/InquiryKit';

/*
 * Bezpieczeństwo poczty w telefonie — jak w CRM i na Macu: ocena wiadomości (`mailSafety.ts`, wynik z serwera w `safetyReport`),
 * pasek wiadomości w Spamie, „Oznacz jako spam” z blokadą nadawcy (adres, domena albo tylko ta wiadomość), zablokowani nadawcy
 * skrzynki i potwierdzenie przed otwarciem linku z wiadomości podejrzanej.
 */

type Notice = ReturnType<typeof useNotice>;
type FeatherName = React.ComponentProps<typeof Feather>['name'];

const TONE: Record<MailSafetyReport['level'], { color: string; icon: FeatherName }> = {
  dangerous: { color: colors.status.error, icon: 'alert-octagon' },
  suspicious: { color: colors.status.warning, icon: 'alert-triangle' },
  safe: { color: colors.status.success, icon: 'shield' },
};

/** Ocena wiadomości: podejrzana i niebezpieczna — zawsze widoczna; bezpieczna — po „Sprawdź wiadomość”. */
export function MailSafetyCard({ report, open, onToggle, onSpam }: {
  report: MailSafetyReport; open: boolean; onToggle: () => void; onSpam?: () => void;
}) {
  if (report.level === 'safe' && !open) return null;
  const tone = TONE[report.level];
  return (
    <View style={[styles.card, { borderColor: tone.color + '80', backgroundColor: tone.color + '1A' }]} accessibilityLiveRegion="polite">
      <TouchableOpacity style={styles.head} onPress={onToggle} accessibilityRole="button" accessibilityState={{ expanded: open }}>
        <Feather name={tone.icon} size={18} color={tone.color} />
        <View style={styles.flex}>
          <Text style={[styles.title, { color: tone.color }]}>{report.title}</Text>
          <Text style={styles.text}>{report.signals[0]?.text || report.advice}</Text>
        </View>
        <Feather name={open ? 'chevron-up' : 'chevron-down'} size={18} color={colors.text.tertiary} />
      </TouchableOpacity>
      {onSpam && report.level !== 'safe' ? (
        <TouchableOpacity style={styles.spamButton} onPress={onSpam} accessibilityRole="button">
          <Feather name="slash" size={15} color={colors.white} />
          <Text style={styles.spamButtonText}>Przenieś do Spamu</Text>
        </TouchableOpacity>
      ) : null}
      {open ? (
        <View style={styles.details}>
          <Text style={styles.text}>{report.advice}</Text>
          {report.signals.map((signal) => (
            <View key={signal.code} style={styles.bullet}>
              <Text style={styles.text}>•</Text>
              <Text style={[styles.text, styles.flex]}>{signal.text}</Text>
            </View>
          ))}
          {report.senderAddress ? <Text style={styles.muted} selectable>Faktyczny adres nadawcy: {report.senderAddress}</Text> : null}
          {report.links.length ? (
            <>
              <Text style={styles.muted}>Dokąd naprawdę prowadzą linki ({report.links.length}):</Text>
              {report.links.map((link, index) => (
                <View key={`${link.url}-${index}`} style={[styles.link, link.risky && styles.linkRisky]}>
                  <Text style={[styles.linkDomain, link.risky && { color: colors.status.error }]} selectable>
                    {link.domain}{link.shownDomain ? ` — tekst linku udaje ${link.shownDomain}` : ''}
                  </Text>
                  <Text style={styles.linkUrl} numberOfLines={2} selectable>{link.url}</Text>
                </View>
              ))}
            </>
          ) : !report.partial ? <Text style={styles.muted}>Wiadomość nie zawiera linków.</Text> : null}
        </View>
      ) : null}
    </View>
  );
}

const SPAM_REASON: Record<string, string> = {
  manual: 'oznaczona jako spam',
  sender: 'nadawca jest zablokowany',
  domain: 'domena nadawcy jest zablokowana',
};

/** Pasek wiadomości w Spamie: powód, dzień automatycznego usunięcia i „To nie spam”. */
export function SpamBanner({ spamAt, reason, onNotSpam }: { spamAt: string; reason?: string | null; onNotSpam?: () => void }) {
  const purge = spamPurgeDate(spamAt);
  return (
    <View style={[styles.card, styles.spamBanner]}>
      <View style={styles.head}>
        <Feather name="slash" size={17} color={colors.status.error} />
        <Text style={[styles.text, styles.flex]}>
          Wiadomość w Spamie{reason && SPAM_REASON[reason] ? ` — ${SPAM_REASON[reason]}` : ''}.
          {purge ? ` Zostanie usunięta automatycznie ${purge.toLocaleDateString('pl-PL', { timeZone: 'Europe/Warsaw' })}.` : ''}
        </Text>
      </View>
      {onNotSpam ? (
        <TouchableOpacity style={styles.notSpam} onPress={onNotSpam} accessibilityRole="button">
          <Feather name="check-circle" size={15} color={colors.primary.gold} />
          <Text style={styles.notSpamText}>To nie spam</Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

/** Link z wiadomości podejrzanej lub ze Spamu — najpierw prawdziwy adres i pytanie, potem przeglądarka. */
export function confirmMailLink(url: string) {
  const host = /^[a-z][a-z0-9+.-]*:\/\/(?:[^@/?#]*@)?([^/?#:]+)/i.exec(url)?.[1] || url;
  Alert.alert(
    'Otworzyć link z podejrzanej wiadomości?',
    `Link prowadzi do: ${host}\n\n${url.slice(0, 300)}\n\nOtwórz go tylko, jeśli znasz nadawcę i ufasz tej stronie. Nie podawaj na niej haseł, danych karty ani kodów BLIK.`,
    [
      { text: 'Anuluj', style: 'cancel' },
      { text: 'Otwórz mimo to', style: 'destructive', onPress: () => { void Linking.openURL(url).catch(() => undefined); } },
    ],
  );
}

/**
 * „Oznacz jako spam”: zablokuj adres nadawcy (domyślnie), całą domenę (nie dla poczty ogólnodostępnej i domeny firmy) albo
 * tylko tę wiadomość. `onDone` — po zapisie (komunikat pokazuje okno).
 */
export function SpamSheet({ target, mailboxAddress, notice, onClose, onDone }: {
  target: Pick<MailItem, 'id' | 'from'> | null; mailboxAddress?: string | null; notice: Notice; onClose: () => void; onDone: () => void;
}) {
  const [choice, setChoice] = useState<MailSpamBlock | null>(null);
  useEffect(() => { setChoice(null); }, [target?.id]);
  if (!target) return null;
  const sender = parseMailSender(target.from);
  const own = (mailboxAddress || '').split('@')[1]?.toLowerCase() || null;
  const fromOwn = Boolean(own && sender.domain === own);
  const domain = fromOwn ? null : blockableSenderDomain(target.from);
  const canAddress = Boolean(sender.address) && !fromOwn;
  const block: MailSpamBlock = choice || (canAddress ? 'address' : 'none');
  const save = async () => {
    const result = await notice.run('Przenoszenie do Spamu…', () => markMailSpam(target, block));
    if (result) {
      notice.notify(result.feedback || 'Przeniesiono do Spamu.');
      onDone();
    }
  };
  const option = (value: MailSpamBlock, title: string, description: string, disabled = false) => (
    <TouchableOpacity key={value} disabled={disabled} onPress={() => setChoice(value)}
      style={[styles.option, block === value && styles.optionActive, disabled && kit.disabled]}
      accessibilityRole="radio" accessibilityState={{ checked: block === value, disabled }}>
      <Feather name={block === value ? 'check-circle' : 'circle'} size={18} color={block === value ? colors.primary.gold : colors.text.tertiary} />
      <View style={styles.flex}>
        <Text style={styles.optionTitle}>{title}</Text>
        <Text style={styles.muted}>{description}</Text>
      </View>
    </TouchableOpacity>
  );
  return (
    <Sheet visible title="Oznacz jako spam" subtitle={sender.address || target.from} onClose={onClose}
      footer={<SheetActions onCancel={onClose} onConfirm={() => void save()} label="Przenieś do Spamu" danger />}>
      {option('address', `Zablokuj nadawcę${sender.address ? ` ${sender.address}` : ''}`,
        fromOwn ? 'To adres z domeny firmy — nie można go zablokować.' : 'Kolejne wiadomości z tego adresu trafią od razu do Spamu, a wcześniejsze zostaną tam przeniesione.',
        !canAddress)}
      {option('domain', domain ? `Zablokuj całą domenę ${domain}` : 'Zablokuj całą domenę',
        domain ? 'Wszystkie adresy z tej domeny.' : 'Niedostępne dla poczty ogólnodostępnej (np. gmail.com, wp.pl) i domeny firmy.', !domain)}
      {option('none', 'Tylko ta wiadomość', 'Nadawca nie zostanie zablokowany.')}
      <Text style={styles.muted}>
        Wiadomości w Spamie nie liczą się do nieprzeczytanych i są usuwane automatycznie po {SPAM_RETENTION_DAYS} dniach. Na serwerze
        pocztowym (np. w Thunderbirdzie) wiadomość pozostaje bez zmian.
      </Text>
    </Sheet>
  );
}

/** Zablokowani nadawcy skrzynki — „Odblokuj” przywraca ich wiadomości do Odebranych. */
export function SpamSendersSheet({ accountId, accountName, notice, onClose, onChanged }: {
  accountId: string | null; accountName?: string; notice: Notice; onClose: () => void; onChanged: () => void;
}) {
  const [senders, setSenders] = useState<MailSpamSender[] | null>(null);
  const [problem, setProblem] = useState('');
  const [version, setVersion] = useState(0);
  useEffect(() => {
    if (!accountId) return;
    let active = true;
    setProblem('');
    loadSpamSenders(accountId)
      .then((list) => { if (active) setSenders(list); })
      .catch((cause: unknown) => { if (active) setProblem(cause instanceof Error ? cause.message : 'Nie udało się odczytać zablokowanych nadawców.'); });
    return () => { active = false; };
  }, [accountId, version]);
  useEffect(() => { if (!accountId) setSenders(null); }, [accountId]);
  if (!accountId) return null;
  const unblock = async (sender: MailSpamSender) => {
    const result = await notice.run('Odblokowywanie…', () => unblockSpamSender(sender.id));
    if (result) {
      notice.notify(result.feedback || 'Odblokowano.');
      setVersion((current) => current + 1);
      onChanged();
    }
  };
  return (
    <Sheet visible title="Zablokowani nadawcy" subtitle={accountName} onClose={onClose}
      footer={<TouchableOpacity onPress={onClose} style={kit.secondary}><Text style={kit.secondaryText}>Zamknij</Text></TouchableOpacity>}>
      <Text style={styles.muted}>Wiadomości od tych nadawców trafiają od razu do Spamu. Odblokowanie przywraca je do Odebranych.</Text>
      {problem ? <Text style={[styles.text, { color: colors.status.error }]}>{problem}</Text> : null}
      {!senders && !problem ? <ActivityIndicator color={colors.primary.gold} /> : null}
      {senders && !senders.length ? <Text style={styles.muted}>Brak zablokowanych nadawców. Użyj „Oznacz jako spam” przy wiadomości.</Text> : null}
      {(senders || []).map((sender) => (
        <View key={sender.id} style={styles.senderRow}>
          <Text style={[styles.kind, sender.kind === 'domain' && { color: colors.status.error }]}>{sender.kind === 'domain' ? 'Domena' : 'Adres'}</Text>
          <View style={styles.flex}>
            <Text style={styles.text} numberOfLines={1} selectable>{sender.value}</Text>
            <Text style={styles.muted}>od {new Date(sender.created_at).toLocaleDateString('pl-PL', { timeZone: 'Europe/Warsaw' })}</Text>
          </View>
          <TouchableOpacity onPress={() => void unblock(sender)} style={styles.unblock} accessibilityRole="button" accessibilityLabel={`Odblokuj ${sender.value}`}>
            <Text style={styles.notSpamText}>Odblokuj</Text>
          </TouchableOpacity>
        </View>
      ))}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  card: { padding: spacing.md, gap: spacing.sm, borderRadius: borderRadius.lg, borderWidth: 1 },
  head: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
  title: { fontSize: typography.fontSizes.md, fontWeight: typography.fontWeights.semibold },
  text: { fontSize: typography.fontSizes.sm, lineHeight: 20, color: colors.text.primary },
  muted: { fontSize: typography.fontSizes.xs, lineHeight: 18, color: colors.text.tertiary },
  details: { gap: spacing.xs, paddingTop: spacing.xs, borderTopWidth: 1, borderTopColor: colors.border.default },
  bullet: { flexDirection: 'row', gap: 6 },
  link: { padding: spacing.sm, borderRadius: borderRadius.md, backgroundColor: colors.background.secondary },
  linkRisky: { backgroundColor: colors.status.error + '1F' },
  linkDomain: { fontSize: typography.fontSizes.sm, fontWeight: typography.fontWeights.semibold, color: colors.text.primary },
  linkUrl: { fontSize: typography.fontSizes.xs, color: colors.text.tertiary },
  spamButton: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, minHeight: 40, borderRadius: borderRadius.md,
    backgroundColor: colors.status.error,
  },
  spamButtonText: { color: colors.white, fontSize: typography.fontSizes.sm, fontWeight: typography.fontWeights.semibold },
  spamBanner: { borderColor: colors.status.error + '66', backgroundColor: colors.status.error + '14' },
  notSpam: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, minHeight: 40, borderRadius: borderRadius.md,
    borderWidth: 1, borderColor: colors.primary.gold + '80',
  },
  notSpamText: { color: colors.primary.gold, fontSize: typography.fontSizes.sm, fontWeight: typography.fontWeights.semibold },
  option: {
    flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm, padding: spacing.sm, borderRadius: borderRadius.lg, borderWidth: 1,
    borderColor: colors.border.default,
  },
  optionActive: { borderColor: colors.primary.gold, backgroundColor: colors.primary.gold + '14' },
  optionTitle: { fontSize: typography.fontSizes.md, color: colors.text.primary },
  senderRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.xs },
  kind: { width: 58, fontSize: typography.fontSizes.xs, color: colors.text.secondary },
  unblock: { minHeight: 40, justifyContent: 'center', paddingHorizontal: spacing.sm },
});
