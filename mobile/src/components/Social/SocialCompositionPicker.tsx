import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Image, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { colors, spacing, borderRadius, typography } from '../../theme';
import { SOCIAL_GRAPHIC_STYLES, SOCIAL_GRAPHIC_STYLE_LIST, type SocialFormat, type SocialGraphicStyle } from '../../lib/socialShared';
import { socialGet, socialOverlay, type SocialLayoutsReply, type SocialOverlayRequest } from '../../lib/socialApi';

/*
 * Wybór kompozycji grafiki w szybkim poście i relacji (u509) — jak przy dodawaniu posta w CRM i na Macu: style marki
 * (przyciemnienia i gradienty, ramy, passe-partout, kino, winieta, okładka, samo zdjęcie) i układy z jednym zdjęciem (układy
 * marki i gotowe). Miniatury: wybrane zdjęcie pod warstwą z serwera (logo, tytuł i podpis w foncie z księgi znaku) w ćwierci
 * rozdzielczości. Na starcie — domyślny styl marki.
 */

/** Wybrana kompozycja: styl albo układ (z definicją — podgląd w edytorze relacji, u511). */
export type SocialComposition = {
  style: SocialGraphicStyle; layout: { id: string | null; key: string | null; name: string; definition?: Record<string, unknown> } | null;
};

type Option = {
  key: string; label: string; style: SocialGraphicStyle; layout: { id: string | null; key: string | null; name: string; definition: Record<string, unknown> } | null;
};

const CARD = 66;

export default function SocialCompositionPicker({ companyId, templateId = null, format, photoUri, headline, subline, value, onChange }: {
  companyId: string | null;
  /** Szablon posta (brak — domyślny szablon marki). */
  templateId?: string | null;
  format: SocialFormat;
  photoUri: string | null;
  headline: string;
  subline: string;
  value: SocialComposition | null;
  onChange: (value: SocialComposition) => void;
}) {
  const [reply, setReply] = useState<SocialLayoutsReply | null>(null);
  const [thumbs, setThumbs] = useState<Record<string, string | null>>({});
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const valueRef = useRef(value);
  valueRef.current = value;

  // Układy i szablon marki; domyślny styl marki, gdy nic nie wybrano.
  useEffect(() => {
    if (!companyId) return undefined;
    let alive = true;
    socialGet<SocialLayoutsReply>('layouts', { company: companyId, template: templateId }).then((result) => {
      if (!alive) return;
      setReply(result);
      if (!valueRef.current) onChangeRef.current({ style: result.template?.defaultStyle || 'classic', layout: null });
    }).catch(() => {
      if (alive && !valueRef.current) onChangeRef.current({ style: 'classic', layout: null });
    });
    return () => { alive = false; };
  }, [companyId, templateId]);

  const defaultStyle: SocialGraphicStyle = reply?.template?.defaultStyle || 'classic';
  const options: Option[] = [
    ...SOCIAL_GRAPHIC_STYLE_LIST.map((style) => ({ key: `s:${style}`, label: SOCIAL_GRAPHIC_STYLES[style], style, layout: null })),
    ...(reply?.layouts || []).filter((item) => !item.archived && item.slots === 1 && !item.definition.canvas)
      .map((item) => ({ key: `l:${item.id}`, label: item.name, style: defaultStyle, layout: { id: item.id, key: null, name: item.name, definition: item.definition } })),
    ...(reply?.presets || []).filter((item) => item.slots === 1 && !item.definition.canvas)
      .map((item) => ({ key: `p:${item.key}`, label: item.name, style: defaultStyle, layout: { id: null, key: item.key, name: item.name, definition: item.definition } })),
  ];
  const request = (option: Option): SocialOverlayRequest | null => (companyId && reply?.template?.ready && !(option.style === 'photo' && !option.layout) ? {
    companyId, templateId, format, headline: headline.trim(), subline: subline.trim(), style: option.style, kicker: '',
    layout: option.layout?.definition || null, thumb: true,
  } : null);
  const requests = options.map((option) => request(option)).map((item) => (item ? JSON.stringify(item) : ''));
  const plan = requests.filter(Boolean).join('\n');

  // Miniatury po chwili bez zmian (tytuł, podpis, format), po kolei; ostatnie zapytanie unieważnia poprzednie.
  const generation = useRef(0);
  useEffect(() => {
    const current = ++generation.current;
    if (!plan) return undefined;
    const timer = setTimeout(() => {
      void (async () => {
        for (const key of plan.split('\n')) {
          if (current !== generation.current) return;
          const uri = await socialOverlay(JSON.parse(key) as SocialOverlayRequest);
          if (current !== generation.current) return;
          setThumbs((all) => ({ ...all, [key]: uri }));
        }
      })();
    }, 800);
    return () => clearTimeout(timer);
  }, [plan]);

  const height = format === '9:16' ? Math.round((CARD * 16) / 9) : format === '1:1' ? CARD : Math.round(CARD * 1.25);
  const selectedKey = value ? (value.layout ? (value.layout.id ? `l:${value.layout.id}` : `p:${value.layout.key}`) : `s:${value.style}`) : null;

  return (
    <View style={{ gap: spacing.xs }}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.bar} contentContainerStyle={styles.row}>
        {options.map((option, index) => {
          const key = requests[index];
          const thumb = key ? thumbs[key] : null;
          const on = selectedKey === option.key;
          return (
            <TouchableOpacity key={option.key} style={{ width: CARD, gap: 3 }} accessibilityRole="button" accessibilityState={{ selected: on }}
              accessibilityLabel={`Kompozycja: ${option.label}`}
              onPress={() => onChange({
                style: option.style,
                layout: option.layout ? { id: option.layout.id, key: option.layout.key, name: option.layout.name, definition: option.layout.definition } : null,
              })}>
              <View style={[styles.card, { height }, on && styles.cardActive]}>
                {photoUri ? <Image source={{ uri: photoUri }} resizeMode="cover" style={StyleSheet.absoluteFill} /> : null}
                {thumb ? <Image source={{ uri: thumb }} resizeMode="stretch" style={StyleSheet.absoluteFill} /> : null}
                {key && thumb === undefined ? <ActivityIndicator size="small" color={colors.primary.gold} style={styles.loading} /> : null}
              </View>
              <Text style={[styles.label, on && styles.labelActive]} numberOfLines={2}>
                {option.label}{!option.layout && option.style === defaultStyle ? ' ★' : ''}
              </Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>
      {companyId && reply && !reply.template?.ready && (
        <Text style={styles.muted}>Szablon marki nie jest jeszcze gotowy — podgląd kompozycji pojawi się po uzupełnieniu go w CRM.</Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { flexGrow: 0, flexShrink: 0 },
  row: { gap: spacing.sm },
  card: { width: CARD, borderRadius: borderRadius.sm, overflow: 'hidden', backgroundColor: colors.background.tertiary, borderWidth: 2, borderColor: 'transparent' },
  cardActive: { borderColor: colors.primary.gold },
  loading: { position: 'absolute', top: '40%', alignSelf: 'center' },
  label: { color: colors.text.secondary, fontSize: 10, textAlign: 'center' },
  labelActive: { color: colors.primary.gold, fontWeight: typography.fontWeights.semibold },
  muted: { color: colors.text.tertiary, fontSize: typography.fontSizes.xs },
});
