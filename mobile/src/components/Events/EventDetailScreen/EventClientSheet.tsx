import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Feather } from '@expo/vector-icons';

import { Label, Segmented, SelectList, Sheet, SheetActions, SmallButton, kit, useNotice, type SelectOption } from '../../Inquiries/InquiryKit';
import { clientAction, loadClientEditor, organizationContacts, type ClientEditor, type ClientPerson } from '../../../lib/eventDetailsApi';
import { colors, glow, spacing } from '../../../theme';

/*
 * „Edytuj klienta” w telefonie i na tablecie — 1:1 z `EditEventClientModal` w CRM i `EventClientSheet` na Macu (moduł `details`
 * serwera): impreza indywidualna (klient z listy albo nowy) albo firma — organizacja, osoby kontaktowe eventu (główna, rola,
 * usuwanie), dodanie istniejącej osoby z organizacji albo nowej. Zapis: `clientSave` (firma wymaga osoby kontaktowej).
 */

type Notice = ReturnType<typeof useNotice>;
type Tab = 'individual' | 'business';
const TABS: ReadonlyArray<{ id: Tab; label: string }> = [{ id: 'individual', label: 'Impreza indywidualna' }, { id: 'business', label: 'Firma' }];
const EMPTY_FORM = { first: '', last: '', email: '', phone: '', position: '', role: '' };

export function EventClientSheet({ eventId, visible, notice, onClose, onSaved }: {
  eventId: string; visible: boolean; notice: Notice; onClose: () => void; onSaved: () => void;
}) {
  const [data, setData] = useState<ClientEditor | null>(null);
  const [loadError, setLoadError] = useState('');
  const [tab, setTab] = useState<Tab>('business');
  const [individualId, setIndividualId] = useState('');
  const [organizationId, setOrganizationId] = useState('');
  const [contacts, setContacts] = useState<ClientPerson[]>([]);
  const [form, setForm] = useState<typeof EMPTY_FORM | null>(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async (initial: boolean) => {
    try {
      const reply = await loadClientEditor(eventId);
      if (initial) {
        setTab(reply.clientType);
        setIndividualId(reply.clientType === 'individual' ? reply.contactPersonId || '' : '');
        setOrganizationId(reply.clientType === 'business' ? reply.organizationId || '' : '');
      }
      setData(reply);
    } catch (cause: any) {
      setLoadError(cause?.message || 'Nie udało się wczytać klientów.');
    }
  }, [eventId]);

  useEffect(() => {
    if (!visible) return;
    setData(null);
    setLoadError('');
    setForm(null);
    void load(true);
  }, [visible, load]);

  useEffect(() => {
    if (!visible || !organizationId) {
      setContacts([]);
      return;
    }
    let active = true;
    organizationContacts(eventId, organizationId).then((rows) => { if (active) setContacts(rows); }).catch(() => { if (active) setContacts([]); });
    return () => { active = false; };
  }, [visible, eventId, organizationId]);

  const run = async (action: string, payload: Record<string, unknown>, success: string) => {
    const reply = await notice.run('Zapisywanie…', () => clientAction(eventId, action, payload), success);
    if (reply) await load(false);
    return reply;
  };

  const createIndividual = async () => {
    if (!form?.first.trim() || !form.last.trim()) return notice.notify('Imię i nazwisko są wymagane', true);
    const reply = await run('clientCreateIndividual', { firstName: form.first, lastName: form.last, email: form.email, phone: form.phone }, 'Klient dodany');
    if (!reply) return;
    if (reply.id) setIndividualId(String(reply.id));
    setForm(null);
  };

  const createPerson = async () => {
    if (!organizationId) return notice.notify('Wybierz najpierw organizację', true);
    if (!form?.first.trim() || !form.last.trim()) return notice.notify('Imię i nazwisko są wymagane', true);
    const reply = await run('clientCreateBusiness', {
      organizationId, firstName: form.first, lastName: form.last, email: form.email, phone: form.phone, position: form.position, role: form.role,
    }, 'Osoba kontaktowa dodana');
    if (!reply) return;
    setForm(null);
    setContacts(await organizationContacts(eventId, organizationId).catch(() => contacts));
  };

  const save = async () => {
    if (!data) return;
    if (tab === 'individual' && !individualId) return notice.notify('Wybierz osobę kontaktową', true);
    if (tab === 'business' && !organizationId) return notice.notify('Wybierz organizację', true);
    if (tab === 'business' && !data.persons.length) return notice.notify('Dodaj przynajmniej jedną osobę kontaktową', true);
    setSaving(true);
    const reply = await notice.run('Zapisywanie…', () => clientAction(eventId, 'clientSave',
      tab === 'individual' ? { type: 'individual', contactId: individualId } : { type: 'business', organizationId }));
    setSaving(false);
    if (reply) onSaved();
  };

  const field = (key: keyof typeof EMPTY_FORM, placeholder: string, options: { keyboard?: 'email-address' | 'phone-pad' } = {}) => (
    <TextInput value={form?.[key] ?? ''} onChangeText={(value) => setForm((current) => ({ ...(current || EMPTY_FORM), [key]: value }))} style={[kit.input, styles.field]}
      placeholder={placeholder} placeholderTextColor={colors.text.tertiary} keyboardType={options.keyboard} autoCapitalize={options.keyboard ? 'none' : 'words'}
      autoCorrect={false} />
  );

  const individualOptions: SelectOption[] = (data?.individuals || []).map((person) => ({
    id: person.id, label: person.name, detail: [person.email, person.phone].filter(Boolean).join(' · ') || undefined,
  }));
  const organizationOptions: SelectOption[] = (data?.organizations || []).map((organization) => ({
    id: organization.id, label: organization.alias || organization.name, detail: organization.alias ? organization.name : undefined,
  }));
  const assigned = new Set((data?.persons || []).map((person) => person.contactId));
  const available = contacts.filter((contact) => !assigned.has(contact.id));

  return (
    <Sheet visible={visible} title="Edytuj klienta" width={680} onClose={() => { if (!saving) onClose(); }}
      footer={<SheetActions onCancel={onClose} onConfirm={() => void save()} label="Zapisz" saving={saving} disabled={!data} />}>
      <Segmented value={tab} options={TABS} onChange={(next) => { setTab(next); setForm(null); }} />
      {!data ? (
        loadError ? <Text style={styles.error}>{loadError}</Text> : <ActivityIndicator color={colors.primary.gold} />
      ) : tab === 'individual' ? (
        <>
          <Label>Osoba kontaktowa / klient indywidualny</Label>
          <SelectList options={individualOptions} selected={individualId ? [individualId] : []} onToggle={setIndividualId} searchable maxHeight={300}
            emptyText="Brak pasujących klientów" />
          <SmallButton icon={form ? 'x' : 'plus'} label={form ? 'Anuluj' : 'Dodaj nowego klienta'} onPress={() => setForm(form ? null : { ...EMPTY_FORM })} />
          {form ? (
            <View style={styles.form}>
              <View style={styles.pair}>{field('first', 'Imię *')}{field('last', 'Nazwisko *')}</View>
              <View style={styles.pair}>{field('email', 'E-mail', { keyboard: 'email-address' })}{field('phone', 'Telefon', { keyboard: 'phone-pad' })}</View>
              <SmallButton icon="user-plus" label="Dodaj klienta" primary onPress={() => void createIndividual()} />
            </View>
          ) : null}
        </>
      ) : (
        <>
          <Label>Organizacja</Label>
          <SelectList options={organizationOptions} selected={organizationId ? [organizationId] : []} onToggle={setOrganizationId} searchable maxHeight={260}
            emptyText="Brak pasujących firm" />
          <Label>Osoby kontaktowe eventu</Label>
          {data.persons.length === 0 ? <Text style={styles.muted}>Brak przypisanych osób kontaktowych</Text> : data.persons.map((person) => (
            <View key={person.id} style={styles.person}>
              <View style={styles.flex}>
                <View style={styles.nameRow}>
                  <Text style={styles.name}>{person.contact?.name || 'Kontakt'}</Text>
                  {person.primary ? <Text style={styles.primary}>Główna</Text> : null}
                </View>
                {person.contact?.position ? <Text style={styles.muted}>{person.contact.position}</Text> : null}
                {person.role ? <Text style={styles.muted}>Rola: {person.role}</Text> : null}
              </View>
              {!person.primary ? (
                <TouchableOpacity onPress={() => void run('clientSetPrimary', { id: person.id }, 'Główna osoba kontaktowa ustawiona')} accessibilityRole="button">
                  <Text style={styles.link}>Ustaw główną</Text>
                </TouchableOpacity>
              ) : null}
              <TouchableOpacity accessibilityRole="button" accessibilityLabel={`Usuń ${person.contact?.name || 'osobę'}`} style={styles.icon}
                onPress={() => Alert.alert('Usuń osobę kontaktową', `Usunąć ${person.contact?.name || 'tę osobę'} z eventu?`, [
                  { text: 'Anuluj', style: 'cancel' },
                  { text: 'Usuń', style: 'destructive', onPress: () => void run('clientRemoveContact', { id: person.id }, 'Osoba usunięta') },
                ])}>
                <Feather name="trash-2" size={16} color={colors.status.error} />
              </TouchableOpacity>
            </View>
          ))}
          {organizationId ? (
            <>
              <SmallButton icon={form ? 'x' : 'plus'} label={form ? 'Anuluj' : 'Dodaj nową osobę'} onPress={() => setForm(form ? null : { ...EMPTY_FORM })} />
              {form ? (
                <View style={styles.form}>
                  <View style={styles.pair}>{field('first', 'Imię *')}{field('last', 'Nazwisko *')}</View>
                  {field('position', 'Stanowisko (np. Dyrektor)')}
                  <View style={styles.pair}>{field('email', 'E-mail', { keyboard: 'email-address' })}{field('phone', 'Telefon', { keyboard: 'phone-pad' })}</View>
                  {field('role', 'Rola w evencie (np. Decydent)')}
                  <SmallButton icon="user-plus" label="Dodaj osobę" primary onPress={() => void createPerson()} />
                </View>
              ) : null}
              {available.length ? (
                <>
                  <Label>Osoby z organizacji</Label>
                  <SelectList options={available.map((contact) => ({
                    id: contact.id, label: contact.name, detail: [contact.position, contact.email].filter(Boolean).join(' · ') || undefined,
                  }))} selected={[]} onToggle={(id) => void run('clientAddContact', { contactId: id }, 'Osoba dodana do eventu')} searchable maxHeight={240}
                    emptyText="Brak pasujących osób" />
                </>
              ) : null}
            </>
          ) : null}
        </>
      )}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  error: { color: colors.status.error, fontSize: 13 },
  muted: { color: colors.text.tertiary, fontSize: 12 },
  form: { gap: 8, padding: 12, borderRadius: 10, backgroundColor: glow(0.05) },
  pair: { flexDirection: 'row', gap: spacing.sm },
  field: { flex: 1 },
  person: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 10, borderRadius: 10, backgroundColor: glow(0.05) },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  name: { color: colors.text.primary, fontSize: 14 },
  primary: { color: colors.primary.gold, fontSize: 11, paddingHorizontal: 6, paddingVertical: 1, borderRadius: 4, backgroundColor: colors.primary.gold + '26', overflow: 'hidden' },
  link: { color: colors.primary.gold, fontSize: 12, paddingVertical: 6 },
  icon: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
});
