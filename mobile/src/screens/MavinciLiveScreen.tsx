import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import Slider from '@react-native-community/slider';
import { Feather } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Segmented } from '../components/Inquiries/InquiryKit';
import { LINK_PORT, discoverComputers, localNetworkPrefixes, mavinciLink, useMavinciLink, type LinkComputer } from '../lib/mavinciLink';
import {
  GAIN_OPTIONS,
  SHUTTER_OPTIONS,
  VISION_TRANSITIONS,
  VMIX_EFFECTS,
  WB_PRESETS,
  cameraCommands,
  type CameraCommand,
  type CameraLinkState,
  type VisionLinkState,
  type VmixLinkState,
  type LightsLinkState,
  type ShowsLinkState,
  type QuizLinkState,
  type FamiliadaLinkState,
  EXEC_COLORS,
} from '../components/MavinciLive/linkTypes';
import { borderRadius, colors, spacing } from '../theme';
import { useContentWidth, useTabletLayout } from '../hooks/useTabletLayout';
import { QuizHostPanel } from '../components/MavinciLive/QuizHostPanel';
import { FamiliadaHostPanel } from '../components/MavinciLive/FamiliadaHostPanel';
import { LightsExecPanel } from '../components/MavinciLive/LightsExecPanel';

const PGM = '#ef4a5a';
const PVW = '#3ccf7e';

/**
 * Mavinci LIVE na tablecie: sterowanie komputerem realizacji przez Mavinci Link.
 * Celowo bez obrazu na żywo – tylko źródła, przejścia i ustawienia kamer.
 */
export default function MavinciLiveScreen() {
  const link = useMavinciLink();
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
  const [module, setModule] = useState<'stream' | 'lights' | 'shows'>('stream');
  const [tab, setTab] = useState<'vmix' | 'vision' | 'cameras'>('vmix');
  // Realizacja Mavinci jako zakładka tylko wtedy, gdy na komputerze są w niej źródła.
  const visionState = link.topics.vision as VisionLinkState | undefined;
  const hasMavinciSources = Boolean(visionState?.sources.some((source) => source.kind !== 'black'));
  const tabs = hasMavinciSources
    ? [{ id: 'vmix', label: 'vMix' }, { id: 'vision', label: 'Realizacja Mavinci' }, { id: 'cameras', label: 'Kamery' }] as const
    : [{ id: 'vmix', label: 'vMix' }, { id: 'cameras', label: 'Kamery' }] as const;
  useEffect(() => { if (tab === 'vision' && !hasMavinciSources) setTab('vmix'); }, [hasMavinciSources, tab]);

  useEffect(() => { void mavinciLink.resume(); }, []);

  // Pełny ekran (bez menu i nagłówka CRM) — wyjście tylko przyciskiem „CRM”.
  const backToCrm = () => {
    if (navigation.canGoBack()) navigation.goBack();
    else (navigation as unknown as { navigate: (name: string) => void }).navigate('Main');
  };
  const crmButton = <TouchableOpacity style={styles.crmButton} onPress={backToCrm} accessibilityLabel="Wróć do CRM">
    <Feather name="chevron-left" size={18} color={colors.primary.gold} />
    <Text style={styles.crmText}>CRM</Text>
  </TouchableOpacity>;

  return <View style={[styles.screen, { paddingTop: insets.top, paddingBottom: insets.bottom, paddingLeft: insets.left, paddingRight: insets.right }]}>
    <View style={styles.topBar}>
      {crmButton}
      <View style={{ flex: 1 }}>
        <Text style={styles.eyebrow}>MAVINCI LIVE</Text>
        <Text style={styles.title} numberOfLines={1}>{link.state === 'connected' ? link.computer?.name : 'Połącz z komputerem realizacji'}</Text>
      </View>
      {link.state === 'connected' && <View style={{ width: 420 }}>
        <Segmented value={module} options={[{ id: 'stream', label: 'Realizacja' }, { id: 'lights', label: 'Światło' }, { id: 'shows', label: 'Teleturnieje' }] as const} onChange={setModule} />
      </View>}
      {link.state === 'connected' && <TouchableOpacity style={styles.ghostButton} onPress={() => mavinciLink.disconnect()} accessibilityLabel="Rozłącz">
        <Feather name="link-2" size={16} color={colors.text.secondary} />
        <Text style={styles.ghostText}>Rozłącz</Text>
      </TouchableOpacity>}
    </View>
    {link.state === 'connected' && module === 'stream' && <View style={styles.subTabs}>
      <View style={{ width: hasMavinciSources ? 460 : 300 }}><Segmented value={tab} options={tabs} onChange={setTab} /></View>
    </View>}
    {link.state !== 'connected'
      ? <ConnectView />
      : module === 'lights'
        ? <LightsTab state={link.topics.lights as LightsLinkState | undefined} />
        : module === 'shows'
          ? <ShowsTab
            state={link.topics.shows as ShowsLinkState | undefined}
            quiz={link.topics.quiz as QuizLinkState | undefined}
            familiada={link.topics.familiada as FamiliadaLinkState | undefined}
          />
          : tab === 'vmix'
            ? <VmixTab state={link.topics.vmix as VmixLinkState | undefined} />
            : tab === 'vision'
              ? <VisionTab state={visionState} />
              : <CamerasTab state={link.topics.camera as CameraLinkState | undefined} />}
  </View>;
}

const run = async (topic: string, action: string, payload: Record<string, unknown> = {}) => {
  try {
    await mavinciLink.command(topic, action, payload);
  } catch (error) {
    Alert.alert('Mavinci LIVE', error instanceof Error ? error.message : 'Komenda nie dotarła do komputera.');
  }
};

// ---------- połączenie ----------

function ConnectView() {
  const link = useMavinciLink();
  const [found, setFound] = useState<LinkComputer[]>([]);
  const [scanning, setScanning] = useState(false);
  const [codeFor, setCodeFor] = useState<LinkComputer | null>(null);
  const [code, setCode] = useState('');
  const [manualHost, setManualHost] = useState('');
  const scanSignal = useRef({ cancelled: false });

  const scan = async () => {
    scanSignal.current.cancelled = true;
    const signal = { cancelled: false };
    scanSignal.current = signal;
    setScanning(true);
    try {
      const prefixes = await localNetworkPrefixes(mavinciLink.getSnapshot().saved);
      await discoverComputers(prefixes, (computer) => {
        setFound((current) => current.some((item) => item.id === computer.id) ? current : [...current, computer]);
        // Zaufany komputer, z którym iPad był ostatnio połączony, łączy się sam — także pod nowym adresem IP.
        const snapshot = mavinciLink.getSnapshot();
        const saved = snapshot.saved.find((item) => item.id === computer.id);
        if (saved?.token && computer.id === mavinciLink.lastComputerId() && snapshot.state !== 'connected' && snapshot.state !== 'connecting') {
          void mavinciLink.connect(computer.host, computer.port, undefined, computer.id);
        }
      }, signal);
    } finally {
      if (!signal.cancelled) setScanning(false);
    }
  };

  // Szukaj od razu po otwarciu ekranu.
  useEffect(() => {
    void mavinciLink.load().then(() => scan());
    return () => { scanSignal.current.cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Komputer odrzucił token (np. usunięte parowanie) – poproś o kod.
  useEffect(() => {
    if ((link.state === 'needs-code' || link.state === 'denied') && link.computer) setCodeFor(link.computer);
  }, [link.state, link.computer]);

  // Lista: znalezione w sieci + sparowane (zaufane), bez duplikatów.
  const devices = useMemo(() => {
    const byKey = new Map<string, LinkComputer & { online: boolean; trusted: boolean }>();
    link.saved.forEach((computer) => byKey.set(computer.id, { ...computer, online: false, trusted: Boolean(computer.token) }));
    found.forEach((computer) => {
      const saved = byKey.get(computer.id);
      byKey.set(computer.id, { ...computer, token: saved?.token, online: true, trusted: Boolean(saved?.token) });
    });
    return Array.from(byKey.values()).sort((a, b) => Number(b.online) - Number(a.online) || a.name.localeCompare(b.name));
  }, [found, link.saved]);

  const open = (computer: LinkComputer & { trusted?: boolean }) => {
    if (computer.trusted) {
      void mavinciLink.connect(computer.host, computer.port, undefined, computer.id);
    } else {
      setCode('');
      setCodeFor(computer);
    }
  };

  return <ScrollView style={styles.screen} contentContainerStyle={styles.connectContent} keyboardShouldPersistTaps="handled">
    <Text style={styles.lead}>Na komputerze: Ustawienia aplikacji → Mavinci Link → „Pozwól sterować tym komputerem”. iPad musi być w tej samej sieci Wi‑Fi.</Text>

    {link.state === 'connecting' && <View style={styles.statusRow}><ActivityIndicator color={colors.primary.gold} /><Text style={styles.statusText}>Łączę z {link.computer?.name}…</Text></View>}
    {link.error && link.state !== 'connecting' && link.state !== 'needs-code' && <Text style={styles.errorText}>{link.error}</Text>}

    <View style={styles.card}>
      <View style={styles.row}>
        <Text style={[styles.cardTitle, { flex: 1 }]}>Dostępne komputery</Text>
        {scanning ? <ActivityIndicator color={colors.primary.gold} /> : <TouchableOpacity style={styles.ghostButton} onPress={() => void scan()}>
          <Feather name="refresh-cw" size={16} color={colors.text.secondary} /><Text style={styles.ghostText}>Szukaj ponownie</Text>
        </TouchableOpacity>}
      </View>
      {devices.length === 0 && <Text style={styles.hint}>{scanning ? 'Szukam komputerów z Mavinci LIVE w sieci…' : 'Nie znaleziono żadnego komputera. Sprawdź, czy na komputerze włączono „Pozwól sterować tym komputerem” i czy iPad jest w tej samej sieci.'}</Text>}
      {devices.map((computer) => <View key={computer.id} style={styles.listRow}>
        <View style={[styles.dot, { backgroundColor: computer.online ? PVW : colors.text.disabled }]} />
        <TouchableOpacity style={{ flex: 1 }} onPress={() => open(computer)}>
          <Text style={styles.listTitle}>{computer.name}</Text>
          <Text style={styles.listSub}>{computer.host}{computer.trusted ? ' · zaufany' : ' · wymaga kodu'}{computer.online ? '' : ' · nie widać w sieci'}</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.primaryButtonSmall} onPress={() => open(computer)}>
          <Text style={styles.primaryText}>{computer.trusted ? 'Połącz' : 'Paruj'}</Text>
        </TouchableOpacity>
        {computer.trusted && <TouchableOpacity style={styles.iconButton} onPress={() => void mavinciLink.forget(computer.id)} accessibilityLabel={`Usuń z zaufanych: ${computer.name}`}>
          <Feather name="trash-2" size={18} color={colors.status.error} />
        </TouchableOpacity>}
      </View>)}
    </View>

    {codeFor && <View style={styles.card}>
      <Text style={styles.cardTitle}>Kod parowania · {codeFor.name}</Text>
      <Text style={styles.hint}>Wpisz 6 cyfr widocznych na komputerze w panelu Mavinci Link. Po sparowaniu iPad będzie łączył się bez kodu.</Text>
      {link.state === 'denied' && <Text style={styles.errorText}>Nieprawidłowy kod — sprawdź aktualny kod na komputerze.</Text>}
      <View style={styles.row}>
        <TextInput style={[styles.input, styles.codeInput]} value={code} onChangeText={(value) => setCode(value.replace(/[^0-9]/g, '').slice(0, 6))} keyboardType="number-pad" placeholder="000000" placeholderTextColor={colors.text.tertiary} maxLength={6} autoFocus />
        <TouchableOpacity style={[styles.primaryButton, code.length !== 6 && styles.disabled]} disabled={code.length !== 6} onPress={() => void mavinciLink.connect(codeFor.host, codeFor.port, code, codeFor.id || undefined)}>
          <Text style={styles.primaryText}>Paruj</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.ghostButton} onPress={() => setCodeFor(null)}><Text style={styles.ghostText}>Anuluj</Text></TouchableOpacity>
      </View>
    </View>}

    <View style={styles.card}>
      <Text style={styles.cardTitle}>Adres IP komputera</Text>
      <Text style={styles.hint}>Gdy komputer nie pojawia się na liście: adres jest widoczny na komputerze w panelu Mavinci Link.</Text>
      <View style={styles.row}>
        <TextInput style={[styles.input, { flex: 1 }]} value={manualHost} onChangeText={(value) => setManualHost(value.trim())} placeholder="np. 192.168.0.121" placeholderTextColor={colors.text.tertiary} keyboardType="numbers-and-punctuation" autoCapitalize="none" />
        <TouchableOpacity style={[styles.primaryButton, !manualHost && styles.disabled]} disabled={!manualHost} onPress={() => {
          const known = link.saved.find((computer) => computer.host === manualHost);
          open(known ? { ...known, trusted: Boolean(known.token) } : { id: manualHost, name: manualHost, host: manualHost, port: LINK_PORT });
        }}>
          <Text style={styles.primaryText}>Dalej</Text>
        </TouchableOpacity>
      </View>
    </View>
  </ScrollView>;
}

// ---------- vMix ----------

function VmixTab({ state }: { state: VmixLinkState | undefined }) {
  const link = useMavinciLink();
  const thumbs = (link.topics['vmix-thumbs'] || {}) as Record<string, string>;
  const contentWidth = useContentWidth();
  const { landscape } = useTabletLayout();
  const [busy, setBusy] = useState(false);
  const [effect, setEffect] = useState('Fade');
  const [duration, setDuration] = useState(500);
  const [probeError, setProbeError] = useState<string | null>(null);
  // Brak stanu po chwili: zapytaj komputer wprost — odpowiedź (albo błąd) mówi, co jest nie tak.
  useEffect(() => {
    if (state) { setProbeError(null); return undefined; }
    let cancelled = false;
    const ask = () => mavinciLink.command('vmix', 'state')
      .then((result) => { if (!cancelled) mavinciLink.setTopic('vmix', result); })
      .catch((error) => { if (!cancelled) setProbeError(error instanceof Error ? error.message : String(error)); });
    const timer = setTimeout(() => { void ask(); }, 1500);
    const retry = setInterval(() => { void ask(); }, 5000);
    return () => { cancelled = true; clearTimeout(timer); clearInterval(retry); };
  }, [state]);
  if (!state) {
    return <View style={styles.center}>
      {probeError ? <Feather name="alert-triangle" size={28} color={colors.status.warning} /> : <ActivityIndicator color={colors.primary.gold} />}
      <Text style={styles.statusText}>{probeError ? 'Komputer nie wysyła stanu vMix' : 'Pobieram inputy vMix…'}</Text>
      {probeError && <Text style={[styles.hint, { textAlign: 'center', maxWidth: 560 }]}>
        {probeError.includes('nie obsługuje')
          ? 'Na tym komputerze działa starsza wersja Mavinci LIVE bez sterowania vMix z iPada. Zaktualizuj i zbuduj Mavinci LIVE na tym komputerze.'
          : probeError}
      </Text>}
    </View>;
  }
  if (!state.connected) {
    return <View style={styles.center}>
      <Feather name="alert-triangle" size={28} color={colors.status.warning} />
      <Text style={styles.cardTitle}>vMix nie jest połączony z Mavinci LIVE</Text>
      <Text style={[styles.hint, { textAlign: 'center', maxWidth: 520 }]}>Na komputerze: Realizacja wizji → Konfiguracja → vMix: włącz integrację i sprawdź adres (gdy vMix działa na tym samym komputerze: 127.0.0.1).{state.error ? `\n${state.error}` : ''}</Text>
    </View>;
  }
  const exec = async (action: string, payload: Record<string, unknown> = {}) => {
    setBusy(true);
    await run('vmix', action, payload);
    setBusy(false);
  };
  const program = state.inputs.find((input) => input.number === state.active);
  const preview = state.inputs.find((input) => input.number === state.preview);
  // iPad w poziomie: PROGRAM | przejścia + CUT/AUTO | PREVIEW u góry, inputy na całą szerokość pod spodem.
  const wide = landscape && contentWidth >= 900;
  const gridWidth = contentWidth - spacing.md * 2;
  const columns = Math.max(2, Math.min(7, Math.floor(gridWidth / 190)));
  const tileWidth = Math.floor((gridWidth - spacing.sm * (columns - 1)) / columns);
  const stepDuration = (delta: number) => setDuration((value) => Math.max(0, Math.min(5000, value + delta)));

  const inputsView = <>
    <View style={styles.row}>
      <Text style={[styles.sectionTitle, { flex: 1 }]}>Inputy vMix</Text>
      {state.recording && <Text style={[styles.badgeInline, { backgroundColor: PGM }]}>REC</Text>}
      {state.streaming && <Text style={[styles.badgeInline, { backgroundColor: '#3b82f6' }]}>STREAM</Text>}
      {state.fadeToBlack && <Text style={[styles.badgeInline, { backgroundColor: '#000' }]}>FTB</Text>}
    </View>
    <View style={styles.sourceGrid}>
      {state.inputs.map((input) => {
        const isProgram = input.number === state.active;
        const isPreview = input.number === state.preview;
        return <TouchableOpacity
          key={input.key}
          style={[styles.source, { width: tileWidth }, isPreview && { borderColor: PVW }, isProgram && { borderColor: PGM }]}
          onPress={() => void exec('preview', { key: input.key })}
          onLongPress={() => void exec('program', { key: input.key })}
          disabled={busy}
          accessibilityLabel={`${input.number}. ${input.title}${isProgram ? ', na PROGRAM' : isPreview ? ', w PREVIEW' : ''}`}
        >
          <View style={styles.thumb}>
            {thumbs[input.key]
              ? <Image source={{ uri: thumbs[input.key] }} style={styles.thumbImage} resizeMode="contain" />
              : <Text style={styles.thumbPlaceholder}>{input.type.toUpperCase()}</Text>}
            <Text style={[styles.badge, { backgroundColor: isProgram ? PGM : isPreview ? PVW : 'rgba(0,0,0,0.65)' }]}>{input.number}</Text>
          </View>
          <Text style={styles.sourceName} numberOfLines={1}>{input.title}</Text>
          <Text style={styles.sourceKind} numberOfLines={1}>{isProgram ? 'PROGRAM' : isPreview ? 'PREVIEW' : input.type}</Text>
        </TouchableOpacity>;
      })}
    </View>
    <Text style={styles.hint}>Dotknij inputu → PREVIEW. Przytrzymaj → od razu na PROGRAM (cięcie).{state.thumbnails ? '' : ' Miniatury są dostępne tylko, gdy vMix działa na tym samym komputerze co Mavinci LIVE.'}</Text>
  </>;

  const busView = (label: string, color: string, input: typeof program) => <View style={[styles.bus, styles.vmixBus, { borderColor: color }]}>
    <Text style={[styles.busLabel, { color }]}>{label}</Text>
    <Text style={styles.vmixBusName} numberOfLines={2}>{input ? `${input.number}. ${input.title}` : '—'}</Text>
    {input && thumbs[input.key] && <Image source={{ uri: thumbs[input.key] }} style={styles.vmixBusThumb} resizeMode="contain" />}
  </View>;

  // Przejścia w jednym zwartym bloku między PROGRAM i PREVIEW.
  const transitionView = <View style={[styles.vmixMiddle, wide && { width: Math.min(460, Math.round(contentWidth * 0.42)) }]}>
    <View style={styles.compactChips}>
      {VMIX_EFFECTS.map((item) => <TouchableOpacity key={item.id} style={[styles.compactChip, effect === item.id && styles.chipActive]} onPress={() => setEffect(item.id)}>
        <Text style={[styles.compactChipText, effect === item.id && styles.chipTextActive]}>{item.label}</Text>
      </TouchableOpacity>)}
    </View>
    <View style={styles.compactChips}>
      <TouchableOpacity style={styles.compactStep} onPress={() => stepDuration(-100)} accessibilityLabel="Krótsze przejście"><Feather name="minus" size={16} color="#fff" /></TouchableOpacity>
      <Text style={styles.compactDuration}>{(duration / 1000).toFixed(1)} s</Text>
      <TouchableOpacity style={styles.compactStep} onPress={() => stepDuration(100)} accessibilityLabel="Dłuższe przejście"><Feather name="plus" size={16} color="#fff" /></TouchableOpacity>
      {state.transitions.slice(0, 4).map((transition) => <TouchableOpacity key={transition.number} style={[styles.compactChip, busy && styles.disabled]} disabled={busy} onPress={() => void exec('transition', { number: transition.number })}>
        <Text style={styles.compactChipText}>T{transition.number} {transition.effect} {(transition.duration / 1000).toFixed(1)}s</Text>
      </TouchableOpacity>)}
    </View>
    <View style={styles.bigRow}>
      <TouchableOpacity style={[styles.bigButton, styles.vmixBig, { backgroundColor: '#2b3b55' }, busy && styles.disabled]} disabled={busy} onPress={() => void exec('cut')}>
        <Feather name="scissors" size={20} color="#fff" /><Text style={styles.bigText}>CUT</Text>
      </TouchableOpacity>
      <TouchableOpacity style={[styles.bigButton, styles.vmixBig, { backgroundColor: '#c9364a' }, busy && styles.disabled]} disabled={busy} onPress={() => void exec('auto', { effect, duration })}>
        <Feather name="play-circle" size={20} color="#fff" /><Text style={styles.bigText}>AUTO</Text>
      </TouchableOpacity>
      <TouchableOpacity style={[styles.bigButton, styles.vmixBig, styles.vmixFtb, state.fadeToBlack && { borderColor: PGM }, busy && styles.disabled]} disabled={busy} onPress={() => void exec('ftb')}>
        <Feather name="stop-circle" size={20} color="#fff" /><Text style={styles.bigText}>{state.fadeToBlack ? 'FTB ●' : 'FTB'}</Text>
      </TouchableOpacity>
    </View>
  </View>;

  return <ScrollView contentContainerStyle={styles.content}>
    <View style={wide ? styles.vmixTopRow : { gap: spacing.md }}>
      {busView('PROGRAM', PGM, program)}
      {transitionView}
      {busView('PREVIEW', PVW, preview)}
    </View>
    {inputsView}
  </ScrollView>;
}

// ---------- realizacja wizji ----------

function VisionTab({ state }: { state: VisionLinkState | undefined }) {
  const link = useMavinciLink();
  const thumbs = (link.topics['vision-thumbs'] || {}) as Record<string, string>;
  const contentWidth = useContentWidth();
  const { landscape } = useTabletLayout();
  const [busy, setBusy] = useState(false);
  if (!state) return <View style={styles.center}><ActivityIndicator color={colors.primary.gold} /><Text style={styles.statusText}>Pobieram stan realizacji…</Text></View>;
  const exec = async (action: string, payload: Record<string, unknown> = {}) => {
    setBusy(true);
    await run('vision', action, payload);
    setBusy(false);
  };
  const program = state.sources.find((source) => source.id === state.programSourceId);
  const preview = state.sources.find((source) => source.id === state.previewSourceId);
  const hasSlides = state.programSlideCount != null;
  // iPad 11"/13" w poziomie: źródła po lewej, sterowanie po prawej.
  const twoColumns = landscape && contentWidth >= 900;
  const controlsWidth = twoColumns ? Math.min(400, Math.round(contentWidth * 0.34)) : contentWidth;
  const gridWidth = (twoColumns ? contentWidth - controlsWidth : contentWidth) - spacing.md * 2;
  const columns = Math.max(2, Math.min(5, Math.floor(gridWidth / 210)));
  const tileWidth = Math.floor((gridWidth - spacing.sm * (columns - 1)) / columns);

  const sourcesView = <>
    <Text style={styles.sectionTitle}>Źródła</Text>
    <View style={styles.sourceGrid}>
      {state.sources.filter((source) => source.kind !== 'black').map((source) => {
        const isProgram = source.id === state.programSourceId;
        const isPreview = source.id === state.previewSourceId;
        return <TouchableOpacity
          key={source.id}
          style={[styles.source, { width: tileWidth }, isPreview && { borderColor: PVW }, isProgram && { borderColor: PGM }]}
          onPress={() => void exec('preview', { sourceId: source.id })}
          disabled={busy}
          accessibilityState={{ selected: isPreview }}
          accessibilityLabel={`${source.name}${isProgram ? ', na PROGRAM' : isPreview ? ', w PREVIEW' : ''}`}
        >
          <View style={styles.thumb}>
            {thumbs[source.id]
              ? <Image source={{ uri: thumbs[source.id] }} style={styles.thumbImage} resizeMode="contain" />
              : <Text style={styles.thumbPlaceholder}>{source.kindLabel}</Text>}
            {(isProgram || isPreview) && <Text style={[styles.badge, { backgroundColor: isProgram ? PGM : PVW }]}>{isProgram ? 'PGM' : 'PVW'}</Text>}
          </View>
          <Text style={styles.sourceName} numberOfLines={1}>{source.name}</Text>
          <Text style={styles.sourceKind} numberOfLines={1}>{source.kindLabel}{source.slideCount != null ? ` · ${(source.slide ?? 0) + 1}/${source.slideCount}` : ''}</Text>
        </TouchableOpacity>;
      })}
    </View>
    <Text style={styles.hint}>Dotknij źródła, żeby wybrać je do PREVIEW, potem CUT albo AUTO.</Text>
  </>;

  const controlsView = <>
    <View style={[styles.bus, { borderColor: PGM }]}>
      <Text style={styles.busLabel}>PROGRAM</Text>
      <Text style={styles.busName} numberOfLines={1}>{program?.name || '—'}{hasSlides ? `  ${(state.programSlide ?? 0) + 1}/${state.programSlideCount}` : ''}</Text>
    </View>
    <View style={[styles.bus, { borderColor: PVW }]}>
      <Text style={styles.busLabel}>PREVIEW</Text>
      <Text style={styles.busName} numberOfLines={1}>{preview?.name || '—'}</Text>
    </View>
    <Text style={[styles.hint, { color: state.outputActive ? PVW : colors.text.tertiary }]}>Wyjście PROGRAM {state.outputActive ? 'jest na ekranie' : 'jest zamknięte'}</Text>

    <View style={styles.bigRow}>
      <TouchableOpacity style={[styles.bigButton, { backgroundColor: '#2b3b55' }, (!preview || busy) && styles.disabled]} disabled={!preview || busy} onPress={() => void exec('cut')}>
        <Feather name="scissors" size={22} color="#fff" /><Text style={styles.bigText}>CUT</Text>
      </TouchableOpacity>
      <TouchableOpacity style={[styles.bigButton, { backgroundColor: '#c9364a' }, (!preview || busy) && styles.disabled]} disabled={!preview || busy} onPress={() => void exec('take')}>
        <Feather name="play-circle" size={22} color="#fff" /><Text style={styles.bigText}>AUTO</Text>
      </TouchableOpacity>
    </View>
    <TouchableOpacity style={[styles.ftbButton, busy && styles.disabled]} disabled={busy} onPress={() => void exec('blackout')}>
      <Feather name="stop-circle" size={18} color="#fff" /><Text style={styles.bigText}>CZERŃ</Text>
    </TouchableOpacity>

    <View style={styles.card}>
      <Text style={styles.cardTitle}>Przejście</Text>
      <View style={styles.chips}>
        {VISION_TRANSITIONS.map((transition) => <TouchableOpacity key={transition.id} style={[styles.chip, state.transition.type === transition.id && styles.chipActive]} onPress={() => void exec('transition', { type: transition.id })}>
          <Text style={[styles.chipText, state.transition.type === transition.id && styles.chipTextActive]}>{transition.label}</Text>
        </TouchableOpacity>)}
      </View>
      <LabeledSlider label="Czas przejścia" value={state.transition.durationMs} min={0} max={3000} step={100} format={(value) => `${(value / 1000).toFixed(1)} s`} onChange={(durationMs) => void run('vision', 'transition', { durationMs })} />
    </View>

    <View style={styles.card}>
      <Text style={styles.cardTitle}>Prezentacja na PROGRAM</Text>
      <View style={styles.iconRow}>
        {([['first', 'chevrons-left'], ['previous', 'chevron-left'], ['next', 'chevron-right'], ['last', 'chevrons-right']] as const).map(([command, icon]) => (
          <TouchableOpacity key={command} style={[styles.iconTile, !hasSlides && styles.disabled]} disabled={!hasSlides} onPress={() => void exec('presentation', { command })}>
            <Feather name={icon} size={24} color={colors.text.primary} />
          </TouchableOpacity>
        ))}
      </View>
      <Text style={styles.cardTitle}>Dźwięk</Text>
      <View style={styles.iconRow}>
        <TouchableOpacity style={[styles.iconTile, state.audio.muted && { borderColor: colors.status.error }]} onPress={() => void exec('audio-mute')}>
          <Feather name={state.audio.muted ? 'volume-x' : 'volume-2'} size={24} color={state.audio.muted ? colors.status.error : colors.text.primary} />
        </TouchableOpacity>
        <TouchableOpacity style={styles.iconTile} onPress={() => void exec('timer-toggle')}>
          <Feather name="clock" size={24} color={colors.text.primary} />
        </TouchableOpacity>
      </View>
      <LabeledSlider label="MASTER" value={state.audio.masterGain} min={0} max={100} step={1} format={(value) => `${Math.round(value)}%`} onChange={(gain) => void run('vision', 'audio-master', { gain })} />
    </View>
  </>;

  if (!twoColumns) {
    return <ScrollView contentContainerStyle={styles.content}>{controlsView}{sourcesView}</ScrollView>;
  }
  return <View style={styles.split}>
    <ScrollView style={{ flex: 1 }} contentContainerStyle={styles.content}>{sourcesView}</ScrollView>
    <ScrollView style={[styles.sidePanel, { width: controlsWidth }]} contentContainerStyle={styles.content}>{controlsView}</ScrollView>
  </View>;
}

// ---------- światło ----------

function LightsTab({ state }: { state: LightsLinkState | undefined }) {
  if (!state) return <View style={styles.center}><ActivityIndicator color={colors.primary.gold} /><Text style={styles.statusText}>Pobieram stan światła…</Text></View>;
  // Nowsza wersja komputera wysyła pełny widok „EXEC na ekran” (fadery, sceny, opisy EXEC).
  if (state.faders) return <LightsExecPanel state={state} />;
  return <LegacyLightsTab state={state} />;
}

function LegacyLightsTab({ state }: { state: LightsLinkState }) {
  const contentWidth = useContentWidth();
  const [error, setError] = useState<string | null>(null);
  const columns = 8;
  const gap = spacing.sm;
  const padWidth = Math.floor((contentWidth - spacing.md * 2 - gap * (columns - 1)) / columns);
  const exec = (buttonId: string, phase: 'press' | 'release') => {
    mavinciLink.command('lights', 'exec', { buttonId, phase }).then(() => setError(null)).catch((reason) => setError(reason instanceof Error ? reason.message : String(reason)));
  };
  const pressed = new Set(state.pressedExecutorIds);
  return <ScrollView contentContainerStyle={styles.content}>
    <View style={styles.row}>
      <View style={[styles.bus, { flex: 1, borderColor: state.connected ? PVW : colors.status.error }]}>
        <Text style={styles.busLabel}>STEROWNIK ŚWIATŁA</Text>
        <Text style={styles.busName} numberOfLines={1}>{state.connected ? `Połączony${state.address ? ` · ${state.address}` : ''}` : 'Brak połączenia'}</Text>
        {state.error && <Text style={styles.listSub}>{state.error}</Text>}
      </View>
      <View style={[styles.bus, { flex: 1 }]}>
        <Text style={styles.busLabel}>AKTYWNY CUE</Text>
        <Text style={styles.busName} numberOfLines={1}>{state.currentCueName || '—'}</Text>
      </View>
      <TouchableOpacity style={[styles.armButton, state.armed && styles.armButtonOn]} onPress={() => void run('lights', 'arm', { armed: !state.armed })} accessibilityLabel={state.armed ? 'Rozbrój sterowanie światłem' : 'Uzbrój sterowanie światłem'}>
        <Feather name={state.armed ? 'unlock' : 'lock'} size={20} color={state.armed ? '#111' : colors.text.primary} />
        <Text style={[styles.armText, state.armed && { color: '#111' }]}>{state.armed ? 'ARM' : 'ROZBROJONE'}</Text>
      </TouchableOpacity>
    </View>
    {!state.armed && <Text style={styles.warnText}>Sterowanie jest rozbrojone — EXEC-y nie zadziałają, dopóki nie włączysz ARM.</Text>}
    {error && <Text style={styles.errorText}>{error}</Text>}

    <View style={styles.padGrid}>
      {state.buttons.map((button) => {
        const color = EXEC_COLORS[button.color] || colors.primary.gold;
        const active = state.activeExecutorId === button.id || pressed.has(button.id);
        const empty = !button.label && !button.cueName;
        return <TouchableOpacity
          key={button.id}
          style={[styles.pad, { width: padWidth, borderColor: color }, active && { backgroundColor: color }, empty && { opacity: 0.35 }]}
          onPressIn={() => exec(button.id, 'press')}
          onPressOut={() => exec(button.id, 'release')}
          activeOpacity={0.7}
          disabled={!state.armed}
          accessibilityLabel={`EXEC ${button.index + 1} ${button.label || button.cueName || ''}`}
        >
          <Text style={[styles.padNumber, active && { color: '#111' }]}>{button.index + 1}</Text>
          <Text style={[styles.padLabel, active && { color: '#111' }]} numberOfLines={2}>{button.label || button.cueName || '—'}</Text>
        </TouchableOpacity>;
      })}
    </View>
    <LabeledSlider label="Tempo efektów" value={state.speed} min={0} max={100} step={1} format={(value) => `${Math.round(value)}`} onChange={(value) => void run('lights', 'tempo', { value })} />
  </ScrollView>;
}

// ---------- teleturnieje ----------

const ROUTE_NAMES: Array<[string, string]> = [
  ['quiz-control', 'Quiz — panel prowadzącego'],
  ['quiz-show', 'Quiz Show'],
  ['familiada', 'Familiada'],
  ['wedding-show', 'Wedding Show'],
  ['game', 'Gra'],
  ['vision', 'Realizacja wizji'],
  ['light-magic', 'Światło (Light Magic)'],
  ['live-dmx', 'Live DMX'],
  ['shows', 'Teleturnieje'],
];

function ShowsTab({ state, quiz: quizHost, familiada }: {
  state: ShowsLinkState | undefined;
  quiz: QuizLinkState | undefined;
  familiada: FamiliadaLinkState | undefined;
}) {
  // Trwa quiz na komputerze: pełny panel prowadzącego (przyciski pilota master, pytanie, poprawna odpowiedź).
  if (quizHost?.active) return <QuizHostPanel state={quizHost} />;
  // Familiada otwarta na komputerze: panel prowadzącego (odpowiedzi, szanse, błędy, punkty).
  if (familiada?.active) return <FamiliadaHostPanel state={familiada} />;
  if (!state) return <View style={styles.center}><ActivityIndicator color={colors.primary.gold} /><Text style={styles.statusText}>Pobieram stan teleturniejów…</Text></View>;
  const page = ROUTE_NAMES.find(([key]) => state.route.toLowerCase().includes(key))?.[1] || state.route;
  const quiz = state.quiz;
  return <ScrollView contentContainerStyle={styles.content}>
    <View style={styles.bus}>
      <Text style={styles.busLabel}>OTWARTE NA KOMPUTERZE</Text>
      <Text style={styles.busName}>{page}</Text>
    </View>
    {quiz ? <View style={styles.card}>
      <Text style={styles.eyebrow}>QUIZ W TOKU</Text>
      <Text style={styles.title}>{quiz.quizName}</Text>
      {!!quiz.categoryName && <Text style={styles.listSub}>{quiz.categoryName}</Text>}
      <View style={styles.busRow}>
        <View style={styles.bus}><Text style={styles.busLabel}>PYTANIE</Text><Text style={styles.busName}>{quiz.questionNumber} / {quiz.totalQuestions}</Text></View>
        <View style={styles.bus}><Text style={styles.busLabel}>SLAJD</Text><Text style={styles.busName}>{quiz.slideNumber} / {quiz.totalSlides}</Text></View>
        <View style={styles.bus}><Text style={styles.busLabel}>ETAP</Text><Text style={styles.busName} numberOfLines={1}>{quiz.step || quiz.phase}</Text></View>
      </View>
      {!!quiz.slideLabel && <Text style={styles.hint}>{quiz.slideLabel}</Text>}
    </View> : <View style={styles.card}>
      <Text style={styles.cardTitle}>{state.route.toLowerCase().includes('familiada')
        ? 'Familiada jest otwarta, ale komputer nie wysyła jej stanu'
        : 'Żaden teleturniej nie jest teraz prowadzony'}</Text>
      {state.route.toLowerCase().includes('familiada') && <Text style={styles.hint}>Zaktualizuj Mavinci LIVE na komputerze — panel Familiady na tablecie wymaga nowej wersji.</Text>}
    </View>}
    <Text style={styles.hint}>Gdy na komputerze wystartuje quiz (Quiz Show → Zagraj) albo otworzysz Familiadę, pojawi się tu panel prowadzącego.</Text>
  </ScrollView>;
}

// ---------- kamery ----------

interface CameraValues { iris: number; focus: number; zoom: number; kelvin: number; tint: number; tally: number; contrast: number; saturation: number; gain: number; shutter: number }
const DEFAULT_VALUES: CameraValues = { iris: 0.5, focus: 0.5, zoom: 0, kelvin: 5600, tint: 0, tally: 1, contrast: 1, saturation: 1, gain: 0, shutter: 50 };
const cameraMemory = new Map<string, CameraValues>();

function CamerasTab({ state }: { state: CameraLinkState | undefined }) {
  const link = useMavinciLink();
  const cameras = useMemo(() => {
    const byId = new Map<number, string>();
    (state?.mappings || []).filter((mapping) => mapping.enabled).forEach((mapping) => {
      if (!byId.has(mapping.cameraId)) byId.set(mapping.cameraId, mapping.label || `Kamera ${mapping.cameraId}`);
    });
    return [...Array.from(byId.entries()).sort(([a], [b]) => a - b).map(([id, label]) => ({ id, label })), { id: 255, label: 'Wszystkie' }];
  }, [state?.mappings]);
  const [cameraId, setCameraId] = useState(1);
  useEffect(() => { if (!cameras.some((camera) => camera.id === cameraId)) setCameraId(cameras[0]?.id ?? 255); }, [cameraId, cameras]);
  const memoryKey = `${link.computer?.id}:${cameraId}`;
  const [values, setValues] = useState<CameraValues>(DEFAULT_VALUES);
  useEffect(() => { setValues(cameraMemory.get(memoryKey) || DEFAULT_VALUES); }, [memoryKey]);

  if (!state) return <View style={styles.center}><ActivityIndicator color={colors.primary.gold} /><Text style={styles.statusText}>Pobieram stan kamer…</Text></View>;
  const ready = state.bridgeEnabled && state.bridge.ready && state.bridge.cameraControl;
  const reason = !state.bridgeEnabled ? 'Na komputerze włącz most USB (Realizacja wizji → Konfiguracja).'
    : !state.bridge.connected ? 'Arduino z shieldem nie jest podłączone do komputera.'
    : !state.bridge.ready ? 'Czekam na gotowość firmware Arduino.'
    : !state.bridge.cameraControl ? 'Firmware Arduino obsługuje tylko Tally — wgraj wersję 1.1.0.' : null;

  const set = (patch: Partial<CameraValues>, command: CameraCommand, key: string) => {
    const next = { ...values, ...patch };
    setValues(next);
    cameraMemory.set(memoryKey, next);
    void mavinciLink.command('camera', 'command', { command, coalesceKey: `${cameraId}:${key}` }).catch((error) => Alert.alert('Kamery', error instanceof Error ? error.message : 'Komenda nie dotarła.'));
  };
  const action = (command: CameraCommand) => void run('camera', 'command', { command });

  return <ScrollView contentContainerStyle={styles.content}>
    {reason && <Text style={styles.warnText}>{reason}</Text>}
    <View style={styles.chips}>
      {cameras.map((camera) => <TouchableOpacity key={camera.id} style={[styles.chip, camera.id === cameraId && styles.chipActive]} onPress={() => setCameraId(camera.id)}>
        <Text style={[styles.chipText, camera.id === cameraId && styles.chipTextActive]}>{camera.label}{camera.id !== 255 ? ` · ID ${camera.id}` : ''}</Text>
      </TouchableOpacity>)}
    </View>

    {cameraId !== 255 && <View style={styles.card}>
      <Text style={styles.cardTitle}>Test tally</Text>
      <View style={styles.row}>
        <TouchableOpacity style={[styles.tallyButton, { borderColor: PGM }]} disabled={!state.bridge.ready} onPress={() => void run('camera', 'tally-test', { cameraId, mode: 'program' })}><Text style={[styles.chipText, { color: PGM }]}>Czerwony</Text></TouchableOpacity>
        <TouchableOpacity style={[styles.tallyButton, { borderColor: PVW }]} disabled={!state.bridge.ready} onPress={() => void run('camera', 'tally-test', { cameraId, mode: 'preview' })}><Text style={[styles.chipText, { color: PVW }]}>Zielony</Text></TouchableOpacity>
        <TouchableOpacity style={styles.tallyButton} disabled={!state.bridge.ready} onPress={() => void run('camera', 'tally-test', { cameraId, mode: 'off' })}><Text style={styles.chipText}>Off</Text></TouchableOpacity>
      </View>
    </View>}

    <View style={[styles.card, !ready && styles.disabled]} pointerEvents={ready ? 'auto' : 'none'}>
      <View style={styles.chips}>
        <ActionChip icon="crosshair" label="Autofocus" onPress={() => action(cameraCommands.autoFocus(cameraId))} />
        <ActionChip icon="aperture" label="Auto przysłona" onPress={() => action(cameraCommands.autoIris(cameraId))} />
        <ActionChip icon="sun" label="Auto balans bieli" onPress={() => action(cameraCommands.autoWhiteBalance(cameraId))} />
        <ActionChip icon="bar-chart-2" label="Pasy 10 s" onPress={() => action(cameraCommands.colorBars(cameraId, 10))} />
        <ActionChip icon="x-square" label="Wyłącz pasy" onPress={() => action(cameraCommands.colorBars(cameraId, 0))} />
        <ActionChip icon="rotate-ccw" label="Reset koloru" onPress={() => { action(cameraCommands.resetColor(cameraId)); setValues((current) => ({ ...current, contrast: 1, saturation: 1 })); }} />
      </View>

      <Text style={styles.cardTitle}>Obiektyw</Text>
      <LabeledSlider label="Przysłona" value={values.iris} min={0} max={1} step={0.01} format={(value) => `${Math.round(value * 100)}%`} onChange={(iris) => set({ iris }, cameraCommands.iris(cameraId, iris), 'iris')} />
      <LabeledSlider label="Ostrość" value={values.focus} min={0} max={1} step={0.005} format={(value) => `${Math.round(value * 100)}%`} onChange={(focus) => set({ focus }, cameraCommands.focus(cameraId, focus), 'focus')} />
      <LabeledSlider label="Zoom (power zoom)" value={values.zoom} min={0} max={1} step={0.01} format={(value) => `${Math.round(value * 100)}%`} onChange={(zoom) => set({ zoom }, cameraCommands.zoom(cameraId, zoom), 'zoom')} />

      <Text style={styles.cardTitle}>Ekspozycja</Text>
      <Text style={styles.hint}>Wzmocnienie (gain)</Text>
      <View style={styles.chips}>
        {GAIN_OPTIONS.map((db) => <TouchableOpacity key={db} style={[styles.chip, values.gain === db && styles.chipActive]} onPress={() => set({ gain: db }, cameraCommands.gain(cameraId, db), 'gain')}>
          <Text style={[styles.chipText, values.gain === db && styles.chipTextActive]}>{db > 0 ? `+${db}` : db} dB</Text>
        </TouchableOpacity>)}
      </View>
      <Text style={styles.hint}>Migawka</Text>
      <View style={styles.chips}>
        {SHUTTER_OPTIONS.map((oneOver) => <TouchableOpacity key={oneOver} style={[styles.chip, values.shutter === oneOver && styles.chipActive]} onPress={() => set({ shutter: oneOver }, cameraCommands.shutter(cameraId, oneOver), 'shutter')}>
          <Text style={[styles.chipText, values.shutter === oneOver && styles.chipTextActive]}>1/{oneOver}</Text>
        </TouchableOpacity>)}
      </View>

      <Text style={styles.cardTitle}>Balans bieli</Text>
      <View style={styles.chips}>
        {WB_PRESETS.map((kelvin) => <TouchableOpacity key={kelvin} style={[styles.chip, values.kelvin === kelvin && styles.chipActive]} onPress={() => set({ kelvin }, cameraCommands.whiteBalance(cameraId, kelvin, values.tint), 'wb')}>
          <Text style={[styles.chipText, values.kelvin === kelvin && styles.chipTextActive]}>{kelvin} K</Text>
        </TouchableOpacity>)}
      </View>
      <LabeledSlider label="Temperatura" value={values.kelvin} min={2500} max={10000} step={50} format={(value) => `${Math.round(value)} K`} onChange={(kelvin) => set({ kelvin }, cameraCommands.whiteBalance(cameraId, kelvin, values.tint), 'wb')} />
      <LabeledSlider label="Tint" value={values.tint} min={-50} max={50} step={1} format={(value) => `${Math.round(value)}`} onChange={(tint) => set({ tint }, cameraCommands.whiteBalance(cameraId, values.kelvin, tint), 'wb')} />

      <Text style={styles.cardTitle}>Obraz</Text>
      <LabeledSlider label="Kontrast" value={values.contrast} min={0} max={2} step={0.01} format={(value) => `${Math.round(value * 100)}%`} onChange={(contrast) => set({ contrast }, cameraCommands.contrast(cameraId, contrast), 'contrast')} />
      <LabeledSlider label="Nasycenie" value={values.saturation} min={0} max={2} step={0.01} format={(value) => `${Math.round(value * 100)}%`} onChange={(saturation) => set({ saturation }, cameraCommands.saturation(cameraId, saturation), 'saturation')} />
      <LabeledSlider label="Jasność diod tally" value={values.tally} min={0} max={1} step={0.05} format={(value) => `${Math.round(value * 100)}%`} onChange={(tally) => set({ tally }, cameraCommands.tallyBrightness(cameraId, tally), 'tally')} />
    </View>
    <Text style={styles.hint}>Kamera nie odsyła swoich ustawień — suwaki pokazują ostatnio wysłane wartości.</Text>
  </ScrollView>;
}

function ActionChip({ icon, label, onPress }: { icon: React.ComponentProps<typeof Feather>['name']; label: string; onPress: () => void }) {
  return <TouchableOpacity style={styles.actionChip} onPress={onPress}>
    <Feather name={icon} size={16} color={colors.text.primary} />
    <Text style={styles.chipText}>{label}</Text>
  </TouchableOpacity>;
}

function LabeledSlider({ label, value, min, max, step, format, onChange }: {
  label: string; value: number; min: number; max: number; step: number; format: (value: number) => string; onChange: (value: number) => void;
}) {
  const [local, setLocal] = useState(value);
  const lastSent = useRef(0);
  useEffect(() => { setLocal(value); }, [value]);
  return <View style={styles.sliderBox}>
    <View style={styles.sliderHead}><Text style={styles.hint}>{label}</Text><Text style={styles.sliderValue}>{format(local)}</Text></View>
    <Slider
      value={value}
      minimumValue={min}
      maximumValue={max}
      step={step}
      minimumTrackTintColor={colors.primary.gold}
      maximumTrackTintColor={colors.layer.veilStrong}
      thumbTintColor={colors.primary.gold}
      onValueChange={(next) => {
        setLocal(next);
        // ~12 komend na sekundę wystarcza; komputer i tak wysyła do kamery tylko najnowszą wartość.
        const now = Date.now();
        if (now - lastSent.current > 80) {
          lastSent.current = now;
          onChange(next);
        }
      }}
      onSlidingComplete={(next) => { setLocal(next); onChange(next); }}
    />
  </View>;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background.primary },
  topBar: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingHorizontal: spacing.md, paddingVertical: spacing.sm, borderBottomWidth: 1, borderBottomColor: colors.layer.veil },
  crmButton: { flexDirection: 'row', alignItems: 'center', gap: 2, minHeight: 44, paddingHorizontal: spacing.md, borderRadius: borderRadius.md, borderWidth: 1, borderColor: colors.border.hover },
  crmText: { color: colors.primary.gold, fontSize: 14, fontWeight: '800', letterSpacing: 1 },
  eyebrow: { color: colors.primary.gold, fontSize: 11, fontWeight: '800', letterSpacing: 2 },
  title: { color: colors.text.primary, fontSize: 22, fontWeight: '700', marginTop: 2 },
  lead: { color: colors.text.secondary, fontSize: 14, lineHeight: 20, marginTop: spacing.sm },
  connectContent: { padding: spacing.md, gap: spacing.md, paddingBottom: spacing.xxl },
  content: { padding: spacing.md, gap: spacing.md, paddingBottom: spacing.xxl },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.sm },
  card: { gap: spacing.sm, padding: spacing.md, backgroundColor: colors.background.tertiary, borderRadius: borderRadius.lg, borderWidth: 1, borderColor: colors.border.default },
  cardTitle: { color: colors.text.primary, fontSize: 15, fontWeight: '700', marginTop: spacing.xs },
  hint: { color: colors.text.tertiary, fontSize: 12 },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  input: { minHeight: 46, paddingHorizontal: spacing.md, color: colors.text.primary, backgroundColor: colors.layer.well, borderRadius: borderRadius.md, borderWidth: 1, borderColor: colors.layer.veil, fontSize: 16 },
  codeInput: { width: 140, textAlign: 'center', letterSpacing: 6, fontSize: 20 },
  primaryButton: { minHeight: 46, paddingHorizontal: spacing.lg, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primary.gold, borderRadius: borderRadius.md },
  primaryButtonSmall: { minHeight: 38, paddingHorizontal: spacing.md, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primary.gold, borderRadius: borderRadius.md },
  primaryText: { color: colors.background.primary, fontWeight: '800', fontSize: 14 },
  ghostButton: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: spacing.md, minHeight: 40, borderRadius: borderRadius.md, borderWidth: 1, borderColor: colors.layer.veilStrong },
  ghostText: { color: colors.text.secondary, fontWeight: '700' },
  iconButton: { padding: spacing.sm },
  dot: { width: 10, height: 10, borderRadius: 5 },
  subTabs: { paddingHorizontal: spacing.md, paddingTop: spacing.sm, alignItems: 'flex-start' },
  armButton: { minWidth: 150, minHeight: 64, alignItems: 'center', justifyContent: 'center', gap: 4, borderRadius: borderRadius.lg, borderWidth: 2, borderColor: colors.layer.veilStrong },
  armButtonOn: { backgroundColor: '#facc15', borderColor: '#facc15' },
  armText: { color: colors.text.primary, fontSize: 13, fontWeight: '900', letterSpacing: 1 },
  padGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  pad: { aspectRatio: 1.15, padding: 8, justifyContent: 'space-between', borderRadius: borderRadius.md, borderWidth: 2, backgroundColor: colors.layer.well },
  padNumber: { color: colors.text.tertiary, fontSize: 11, fontWeight: '900' },
  padLabel: { color: colors.text.primary, fontSize: 13, fontWeight: '800' },
  badgeInline: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 4, overflow: 'hidden', color: '#fff', fontSize: 11, fontWeight: '900' },
  disabled: { opacity: 0.45 },
  statusRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  statusText: { color: colors.text.secondary, fontSize: 14 },
  errorText: { color: colors.status.error, fontSize: 14 },
  warnText: { color: colors.status.warning, fontSize: 14, padding: spacing.sm, borderRadius: borderRadius.md, backgroundColor: 'rgba(245,158,11,0.1)' },
  listRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.sm, borderTopWidth: 1, borderTopColor: colors.layer.veil },
  listTitle: { color: colors.text.primary, fontSize: 15, fontWeight: '700' },
  listSub: { color: colors.text.tertiary, fontSize: 12 },
  busRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  bus: { flexGrow: 1, minWidth: 150, padding: spacing.md, borderRadius: borderRadius.lg, borderWidth: 2, borderColor: colors.layer.veilStrong, backgroundColor: colors.background.tertiary },
  busLabel: { color: colors.text.tertiary, fontSize: 11, fontWeight: '800', letterSpacing: 1.5 },
  busName: { color: colors.text.primary, fontSize: 17, fontWeight: '700', marginTop: 2 },
  sectionTitle: { color: colors.text.primary, fontSize: 16, fontWeight: '700' },
  sourceGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  source: { padding: 6, gap: 3, borderRadius: borderRadius.lg, borderWidth: 3, borderColor: colors.layer.veilStrong, backgroundColor: colors.background.tertiary },
  thumb: { aspectRatio: 16 / 9, alignItems: 'center', justifyContent: 'center', overflow: 'hidden', borderRadius: borderRadius.md, backgroundColor: '#05080f' },
  thumbImage: { width: '100%', height: '100%' },
  thumbPlaceholder: { color: colors.text.disabled, fontSize: 11, fontWeight: '800', letterSpacing: 1 },
  badge: { position: 'absolute', top: 6, left: 6, paddingHorizontal: 6, paddingVertical: 2, borderRadius: 4, overflow: 'hidden', color: '#fff', fontSize: 11, fontWeight: '900' },
  split: { flex: 1, flexDirection: 'row' },
  sidePanel: { borderLeftWidth: 1, borderLeftColor: colors.layer.veil },
  ftbButton: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, minHeight: 52, borderRadius: borderRadius.lg, backgroundColor: '#05080f', borderWidth: 1, borderColor: '#2b3b55' },
  sourceKind: { color: colors.text.tertiary, fontSize: 10, fontWeight: '800', letterSpacing: 1, paddingHorizontal: 4, paddingBottom: 2 },
  sourceName: { color: colors.text.primary, fontSize: 15, fontWeight: '700', paddingHorizontal: 4 },
  sourceState: { color: colors.text.tertiary, fontSize: 12, fontWeight: '800' },
  bigRow: { flexDirection: 'row', gap: spacing.sm },
  vmixTopRow: { flexDirection: 'row', alignItems: 'stretch', gap: spacing.md },
  vmixBus: { flex: 1, minWidth: 0, gap: 4 },
  vmixBusName: { color: colors.text.primary, fontSize: 16, fontWeight: '700' },
  vmixBusThumb: { width: '100%', aspectRatio: 16 / 9, marginTop: 4, borderRadius: borderRadius.md, backgroundColor: '#05080f' },
  vmixMiddle: { gap: spacing.sm, padding: spacing.sm, borderRadius: borderRadius.lg, borderWidth: 1, borderColor: colors.border.default, backgroundColor: colors.background.tertiary },
  vmixBig: { minHeight: 60, gap: 4 },
  vmixFtb: { backgroundColor: '#05080f', borderWidth: 1, borderColor: '#2b3b55' },
  compactChips: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 },
  compactChip: { minHeight: 34, paddingHorizontal: 10, justifyContent: 'center', borderRadius: borderRadius.full, borderWidth: 1, borderColor: colors.layer.veilStrong, backgroundColor: colors.layer.well },
  compactChipText: { color: colors.text.secondary, fontSize: 12, fontWeight: '700' },
  compactStep: { width: 34, height: 34, alignItems: 'center', justifyContent: 'center', borderRadius: borderRadius.full, borderWidth: 1, borderColor: colors.layer.veilStrong, backgroundColor: colors.layer.well },
  compactDuration: { minWidth: 46, textAlign: 'center', color: colors.text.primary, fontSize: 14, fontWeight: '800' },
  bigButton: { flex: 1, minHeight: 84, alignItems: 'center', justifyContent: 'center', gap: 6, borderRadius: borderRadius.lg },
  bigText: { color: '#fff', fontSize: 17, fontWeight: '900', letterSpacing: 1.5 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  chip: { minHeight: 42, paddingHorizontal: spacing.md, justifyContent: 'center', borderRadius: borderRadius.full, borderWidth: 1, borderColor: colors.layer.veilStrong, backgroundColor: colors.layer.well },
  chipActive: { backgroundColor: colors.primary.gold, borderColor: colors.primary.gold },
  chipText: { color: colors.text.secondary, fontSize: 14, fontWeight: '700' },
  chipTextActive: { color: colors.background.primary },
  actionChip: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 44, paddingHorizontal: spacing.md, borderRadius: borderRadius.md, borderWidth: 1, borderColor: colors.layer.veilStrong, backgroundColor: colors.layer.well },
  tallyButton: { flex: 1, minHeight: 46, alignItems: 'center', justifyContent: 'center', borderRadius: borderRadius.md, borderWidth: 2, borderColor: colors.layer.veilStrong },
  iconRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  iconTile: { width: 64, height: 56, alignItems: 'center', justifyContent: 'center', borderRadius: borderRadius.md, borderWidth: 1, borderColor: colors.layer.veilStrong, backgroundColor: colors.layer.well },
  sliderBox: { gap: 2 },
  sliderHead: { flexDirection: 'row', justifyContent: 'space-between' },
  sliderValue: { color: colors.text.primary, fontSize: 13, fontWeight: '700' },
});
