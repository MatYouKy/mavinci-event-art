import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { colors, ink } from '../../theme';
import {
  calcCopySuccess, copyCalculationTo, loadCalcCopyTargets, type CalcCopyFilter, type CalcCopyReply, type CalcCopyTarget,
} from '../../lib/inquiryCalculations';
import { showcaseOfferDraftId } from '../../lib/showcaseShared';
import { Label, Segmented, Sheet, kit } from './InquiryKit';

/*
 * „Kopiuj do…” (u540, jak `CopyCalculationModal` w CRM i `CalculationCopySheet` na Macu): kalkulacja zapytania trafia do
 * innego eventu albo zapytania z nazwą, notatkami i wszystkimi pozycjami (bez PDF i akceptacji). Lista: najnowsze
 * zapytania i eventy, wyszukiwanie po nazwie, miejscu i kliencie.
 */

type Run = <T>(label: string, action: () => Promise<T>, success?: string) => Promise<T | null>;

const FILTERS: ReadonlyArray<{ id: CalcCopyFilter; label: string }> = [
  { id: 'all', label: 'Wszystkie' },
  { id: 'inquiry', label: 'Zapytania' },
  { id: 'event', label: 'Eventy' },
];
const keyOf = (target: Pick<CalcCopyTarget, 'kind' | 'id'>) => `${target.kind}:${target.id}`;

export function CalculationCopySheet({ inquiryId, calculation, run, onClose, onCopied }: {
  inquiryId: string; calculation: { id: string; name: string }; run: Run; onClose: () => void;
  /** Po kopii (okno już zamknięte); `open` — „Kopiuj i otwórz”. */
  onCopied: (target: CalcCopyTarget, reply: CalcCopyReply, open: boolean) => void;
}) {
  const [filter, setFilter] = useState<CalcCopyFilter>('all');
  const [search, setSearch] = useState('');
  const [targets, setTargets] = useState<CalcCopyTarget[] | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [problem, setProblem] = useState('');
  const [saving, setSaving] = useState(false);
  // Jedna kopia na otwarcie okna — ponowienie po błędzie sieci nie tworzy drugiej.
  const requestId = useRef(showcaseOfferDraftId());

  useEffect(() => {
    let active = true;
    const text = search.trim();
    setProblem('');
    const timer = setTimeout(() => {
      setTargets(null);
      loadCalcCopyTargets(inquiryId, text, filter)
        .then((reply) => { if (active) setTargets(reply.targets); })
        .catch((cause) => {
          if (!active) return;
          setTargets([]);
          setProblem(cause instanceof Error ? cause.message : 'Nie udało się wyszukać eventów i zapytań.');
        });
    }, text ? 300 : 0);
    return () => { active = false; clearTimeout(timer); };
  }, [inquiryId, search, filter]);

  const picked = useMemo(() => (targets ?? []).find((target) => keyOf(target) === selected) ?? null, [targets, selected]);
  const groups = useMemo(() => {
    const list = targets ?? [];
    return [
      { kind: 'inquiry', title: 'Zapytania', items: list.filter((target) => target.kind === 'inquiry') },
      { kind: 'event', title: 'Eventy', items: list.filter((target) => target.kind === 'event') },
    ].filter((group) => group.items.length);
  }, [targets]);

  const copy = async (open: boolean) => {
    if (!picked || saving) return;
    setSaving(true);
    const reply = await run('Kopiuję kalkulację…', () => copyCalculationTo(inquiryId, calculation.id, picked, requestId.current), calcCopySuccess(picked));
    setSaving(false);
    if (!reply) return;
    onClose();
    onCopied(picked, reply, open);
  };

  const blocked = !picked || saving;
  return (
    <Sheet visible title="Kopiuj kalkulację" subtitle={calculation.name} onClose={onClose} width={640}
      footer={(
        <>
          <TouchableOpacity onPress={onClose} disabled={saving} style={kit.secondary} accessibilityRole="button"><Text style={kit.secondaryText}>Anuluj</Text></TouchableOpacity>
          <TouchableOpacity onPress={() => void copy(true)} disabled={blocked} style={[kit.secondary, blocked && kit.disabled]} accessibilityRole="button">
            <Text style={kit.secondaryText}>Kopiuj i otwórz</Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={() => void copy(false)} disabled={blocked} style={[kit.primary, blocked && kit.disabled]} accessibilityRole="button">
            {saving ? <ActivityIndicator color={colors.background.primary} /> : <Text style={kit.primaryText}>Kopiuj</Text>}
          </TouchableOpacity>
        </>
      )}>
      <Segmented value={filter} onChange={setFilter} options={FILTERS} />
      <View style={kit.selectList}>
        <View style={kit.selectSearch}>
          <Feather name="search" size={15} color={colors.text.tertiary} />
          <TextInput value={search} onChangeText={setSearch} placeholder="Szukaj po nazwie, miejscu lub kliencie…" placeholderTextColor={ink(0.35)}
            style={kit.selectSearchInput} autoCorrect={false} returnKeyType="search" />
        </View>
        {targets === null ? (
          <View style={kit.selectEmpty}><ActivityIndicator color={colors.primary.gold} /></View>
        ) : !groups.length ? (
          <Text style={[kit.muted, kit.selectEmpty]}>{search.trim() ? 'Brak eventów i zapytań pasujących do wyszukiwania.' : 'Brak eventów i zapytań.'}</Text>
        ) : groups.map((group) => (
          <View key={group.kind}>
            {filter === 'all' ? <View style={kit.selectEmpty}><Label>{group.title}</Label></View> : null}
            {group.items.map((target) => {
              const active = keyOf(target) === selected;
              return (
                <TouchableOpacity key={keyOf(target)} onPress={() => setSelected(keyOf(target))} style={[kit.selectRow, active && kit.selectRowActive]}
                  accessibilityRole="radio" accessibilityState={{ checked: active }}>
                  <Feather name={target.kind === 'event' ? 'calendar' : 'inbox'} size={18} color={active ? colors.primary.gold : colors.text.tertiary} />
                  <View style={kit.flex}>
                    <Text style={[kit.text, active && { color: colors.primary.gold }]} numberOfLines={2}>{target.name}</Text>
                    {target.detail ? <Text style={kit.muted} numberOfLines={1}>{target.detail}</Text> : null}
                  </View>
                  {active ? <Feather name="check-circle" size={18} color={colors.primary.gold} /> : null}
                </TouchableOpacity>
              );
            })}
          </View>
        ))}
      </View>
      {problem ? <Text style={kit.warningText}>{problem}</Text> : null}
    </Sheet>
  );
}
