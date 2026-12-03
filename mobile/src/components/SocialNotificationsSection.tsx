import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, Switch, Text, View } from 'react-native';
import { supabase } from '../lib/supabase';
import { useAuth } from '../contexts/AuthContext';
import { hasPermission } from '../lib/permissions';
import { SOCIAL_NOTIFICATION_PREFERENCES, type SocialNotificationKey, type SocialNotificationPreferences } from '../lib/socialShared';
import { colors, spacing, typography, borderRadius } from '../theme';

/*
 * Ustawienia → Social media: wyłączniki powiadomień (posty, komentarze, oznaczenia i współpraca) — te same co w CRM
 * (Ustawienia → Powiadomienia) i na Macu (Ustawienia → Powiadomienia). Zapis w employees.preferences.notifications
 * przez RPC (`set_my_social_notification_preferences`); dotyczy tylko zalogowanej osoby.
 */

const SOCIAL_SCOPES = ['marketing_social_view', 'marketing_social_create', 'marketing_social_approve', 'marketing_social_publish'];

export default function SocialNotificationsSection() {
  const { employee } = useAuth();
  const allowed = SOCIAL_SCOPES.some((scope) => hasPermission(employee, scope));
  const [preferences, setPreferences] = useState<SocialNotificationPreferences | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!allowed) return;
    const { data, error: loadError } = await supabase.rpc('my_social_notification_preferences');
    if (loadError || !data) { setError('Nie udało się wczytać ustawień powiadomień.'); return; }
    setPreferences(data as SocialNotificationPreferences);
    setError(null);
  }, [allowed]);

  useEffect(() => { void load(); }, [load]);

  if (!allowed) return null;

  const toggle = async (key: SocialNotificationKey, value: boolean) => {
    if (!preferences) return;
    const previous = preferences;
    setPreferences({ ...preferences, [key]: value });
    setSaving(true);
    const { data, error: saveError } = await supabase.rpc('set_my_social_notification_preferences', { p_values: { [key]: value } });
    setSaving(false);
    if (saveError || !data) {
      setPreferences(previous);
      setError('Nie udało się zapisać ustawień powiadomień.');
      return;
    }
    setPreferences(data as SocialNotificationPreferences);
    setError(null);
  };

  return (
    <View style={styles.section}>
      <Text style={styles.title}>Social media — powiadomienia</Text>
      <Text style={styles.description}>
        Wybierz, o czym chcesz dostawać powiadomienia. Wyłączenie dotyczy tylko Ciebie i obowiązuje także w CRM i na Macu.
      </Text>
      {!preferences && !error ? <ActivityIndicator color={colors.primary.gold} style={{ marginVertical: spacing.md }} /> : null}
      {preferences && SOCIAL_NOTIFICATION_PREFERENCES.map((item) => (
        <View key={item.key} style={styles.card}>
          <View style={styles.row}>
            <Text style={styles.name}>{item.label}</Text>
            <Switch value={preferences[item.key]} disabled={saving} onValueChange={(value) => void toggle(item.key, value)}
              trackColor={{ false: colors.background.tertiary, true: `${colors.primary.gold}55` }}
              thumbColor={preferences[item.key] ? colors.primary.gold : colors.text.tertiary}
              accessibilityLabel={item.label} />
          </View>
          <Text style={styles.description}>{item.description}</Text>
        </View>
      ))}
      {!!error && <Text style={styles.error}>{error}</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  section: { padding: spacing.md, gap: spacing.sm },
  title: {
    fontSize: typography.fontSizes.sm,
    fontWeight: typography.fontWeights.semibold,
    color: colors.text.secondary,
    textTransform: 'uppercase',
    marginBottom: spacing.xs,
  },
  description: { fontSize: typography.fontSizes.xs, color: colors.text.tertiary, lineHeight: 18 },
  card: { padding: spacing.md, borderRadius: borderRadius.md, backgroundColor: colors.background.secondary, gap: 6 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm, minHeight: 36 },
  name: { flex: 1, fontSize: typography.fontSizes.sm, color: colors.text.primary, fontWeight: typography.fontWeights.semibold },
  error: { fontSize: typography.fontSizes.xs, color: colors.status.error },
});
