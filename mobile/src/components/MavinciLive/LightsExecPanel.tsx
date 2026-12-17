import React, { useEffect, useRef, useState } from 'react';
import { Animated, Easing, GestureResponderEvent, Modal, Pressable, ScrollView, StyleProp, StyleSheet, Text, TouchableOpacity, View, ViewStyle, useWindowDimensions } from 'react-native';
import Slider from '@react-native-community/slider';
import { Feather } from '@expo/vector-icons';
import { mavinciLink } from '../../lib/mavinciLink';
import { borderRadius, colors, spacing } from '../../theme';
import { EXEC_COLORS, type LightsLinkAux, type LightsLinkFader, type LightsLinkState } from './linkTypes';

const ONLINE = '#3ccf7e';
const OFFLINE = '#ef4a5a';
const GOLD = '#f5c542';

/**
 * Widok „EXEC na ekran” z Mavinci LIVE na tablecie: te same EXEC-i (EASY 32 / FULL 64), przyciski scen,
 * 8 faderów grup z przyciskami track, MASTER z FADE IN / FADE OUT, SHIFT i tempo.
 * Każdy przycisk i fader działa na komputerze jak kontroler MIDI — stan wraca z komputera.
 */
export function LightsExecPanel({ state }: { state: LightsLinkState }) {
  const { width } = useWindowDimensions();
  const [tempoOpen, setTempoOpen] = useState(false);
  // Bank 1–4 jak na Control One (32 EXEC na bank) — wspólny z komputerem i kontrolerem.
  const serverPage = state.one?.page ?? 0;
  const [page, setPage] = useState(serverPage);
  useEffect(() => { setPage(serverPage); }, [serverPage]);
  const [view, setView] = useState<'pad' | 'color'>('pad');
  const shift = false; // SHIFT z APC nie jest używany na tablecie (bez scen Akai)
  const effect = (name: 'black' | 'white' | 'strobe' | 'fog' | 'haze', phase: 'press' | 'release') => send('effect', { effect: name, phase });
  const [, setDragging] = useState(false);
  const [faderPage, setFaderPage] = useState(0);
  const [rootHeight, setRootHeight] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const send = (action: string, payload: Record<string, unknown>) => {
    mavinciLink.command('lights', action, payload)
      .then(() => setError(null))
      .catch((reason) => setError(reason instanceof Error ? reason.message : String(reason)));
  };
  const armed = state.armed;
  const columns = 8;
  const gap = spacing.sm;
  // Niskie pady, żeby na jednym ekranie mieściły się EXEC-i, przełączniki i fadery.
  // Podział wysokości: fadery o 25% niższe niż „wszystko, co zostaje pod padami”, a odzyskane miejsce idzie na pady.
  const railMin = 34 + 34 + 48 * 4 + 34 + 34 + 30 + 8 * gap;
  const deckBase = Math.max(4 * (58 + gap) - gap, railMin);
  const messageLines = (state.armed ? 0 : 22) + (error ? 22 : 0);
  const inner = Math.max(0, rootHeight - spacing.md * 2 - messageLines);
  const faderAreaHeight = rootHeight ? Math.max(200, Math.round((inner - deckBase - gap) * 0.75)) : 300;
  const deckHeight = Math.max(deckBase, inner - faderAreaHeight - gap);
  const padHeight = Math.max(58, Math.floor((deckHeight - 3 * gap) / 4));
  const railWidth = 160;
  const deckWidth = width - spacing.md * 2 - railWidth - gap;
  const padWidth = Math.floor((deckWidth - gap * (columns - 1)) / columns);
  const buttons = state.buttons.slice(page * 32, page * 32 + 32);
  const banks = [0, 1, 2, 3];
  const padRows = 4;
  // Przyciski track/SHIFT nad faderami tylko, gdy mają funkcję (inaczej więcej miejsca na suwaki).
  const tracksUsed = (state.trackButtons || []).some((button) => button && (button.assigned || button.shiftAssigned));
  // Prawa kolumna: bank, PAD/KOLOR, BLACKOUT, WHITE, STROBE, FOG, tempo, ARM, status.

  const tempo = state.tempo ?? state.speed;

  const aux = (button: LightsLinkAux, compact = false, fill = false) => {
    const label = shift ? button.shiftAction : button.action;
    const assigned = shift ? button.shiftAssigned : button.assigned;
    return <HoldArea
      key={button.id}
      style={[styles.aux, compact && styles.auxCompact, fill && styles.auxFill, assigned && styles.auxAssigned, !armed && styles.disabled]}
      disabled={!armed}
      onPress={(phase) => send('aux', { id: button.id, phase, shift })}
      accessibilityLabel={`${button.label}: ${label}`}
    >
      <Text style={styles.auxLabel} numberOfLines={1}>{button.label}</Text>
      <Text style={styles.auxSub} numberOfLines={2}>{label}</Text>
    </HoldArea>;
  };

  const allFaders = state.faders || [];
  // Strony submasterów (po 8) jak w ChamSys — maks. 4.
  const faderPages = Math.max(1, Math.min(4, Math.ceil(allFaders.length / 8)));
  const visiblePage = Math.min(faderPage, faderPages - 1);
  const faders = allFaders.slice(visiblePage * 8, visiblePage * 8 + 8);
  const tracks = state.trackButtons || [];
  const showTracks = tracksUsed && visiblePage === 0;
  // Suwaki zawsze na dole: wysokość toru z miejsca, które naprawdę zostało (pomiar obszaru faderów).
  const trackHeight = Math.max(60, faderAreaHeight - 16 - 48 - (showTracks ? 42 : 0) - 62);

  return <View style={styles.root} onLayout={(event) => setRootHeight(Math.round(event.nativeEvent.layout.height))}>
    {!armed && <Text style={styles.warn}>Sterowanie rozbrojone — włącz ARM (pod scenami), żeby EXEC-i i fadery działały.</Text>}
    {error && <Text style={styles.error}>{error}</Text>}

    <View style={styles.deck}>
      {view === 'color'
        ? <View style={[styles.grid, { width: deckWidth }]}>
          {(state.colors || []).map((color) => {
            const active = state.one?.color === color.index;
            const tileWidth = Math.floor((deckWidth - gap * 2) / 3);
            const tileHeight = Math.floor((padRows * (padHeight + gap) - gap * 3) / 3);
            return <TouchableOpacity
              key={color.index}
              style={[styles.colorTile, { width: tileWidth, height: tileHeight, borderColor: active ? '#fff' : colors.border.default }, active && styles.colorTileActive, !armed && styles.disabled]}
              disabled={!armed}
              onPress={() => send('color', { index: color.index })}
              accessibilityLabel={`Kolor ${color.label}${active ? ', aktywny' : ''}`}
            >
              {color.css
                ? <View style={[styles.swatch, { backgroundColor: color.css }]} />
                : <View style={[styles.swatch, styles.rainbow]}>{['#ff0000', '#ff8800', '#ffee00', '#00dd00', '#00ccff', '#2244ff', '#aa00ff'].map((c) => <View key={c} style={{ flex: 1, backgroundColor: c }} />)}</View>}
              <Text style={styles.colorLabel}>{color.index + 1} · {color.label}</Text>
              {active && <Text style={styles.colorActive}>AKTYWNY · dotknij, aby wyłączyć</Text>}
            </TouchableOpacity>;
          })}
        </View>
        : <View style={[styles.grid, { width: deckWidth }]}>
        {buttons.map((button) => {
          const color = EXEC_COLORS[button.color] || GOLD;
          const pressed = state.pressedExecutorIds.includes(button.id);
          const active = button.active ?? (state.activeExecutorId === button.id);
          const lit = active || pressed;
          const configured = button.configured ?? Boolean(button.label || button.cueName);
          return <HoldArea
            key={button.id}
            style={[styles.exec, { width: padWidth, height: padHeight, borderColor: color }, lit && { backgroundColor: color }, pressed && styles.execPressed, (!armed || !configured) && styles.disabled]}
            disabled={!armed || !configured}
            onPress={(phase) => send('exec', { buttonId: button.id, phase })}
            accessibilityLabel={`EXEC ${button.index + 1} ${button.label || button.cueName || ''}`}
          >
            <View style={styles.execTop}>
              <Text style={[styles.execNo, lit && styles.dark]}>{button.index + 1}</Text>
              <Feather name="zap" size={14} color={lit ? '#111' : color} />
            </View>
            <Text style={[styles.execLabel, lit && styles.dark]} numberOfLines={1}>{button.label || button.cueName || '—'}</Text>
            {!!button.subtitle && <Text style={[styles.execSub, lit && styles.dark]} numberOfLines={1}>{button.subtitle}</Text>}
          </HoldArea>;
        })}
        {buttons.length === 0 && <Text style={styles.warn}>Bank {page + 1} jest pusty.</Text>}
      </View>}
      {/* Prawa kolumna jak na Control One: banki, widok PAD/KOLOR, efekty, tempo, ARM. */}
      <View style={[styles.rail, { width: railWidth }]}>
        <View style={[styles.layoutSwitch, styles.controlRow, { width: railWidth }]}>
          {banks.map((bank) => <TouchableOpacity key={bank} style={[styles.layoutButton, { flex: 1, alignItems: 'center' }, page === bank && styles.layoutActive]} onPress={() => { setPage(bank); setView('pad'); send('bank', { page: bank }); }} accessibilityLabel={`Bank ${bank + 1}: EXEC ${bank * 32 + 1}–${bank * 32 + 32}`}>
            <Text style={[styles.layoutText, page === bank && { color: '#111' }]}>{bank + 1}</Text>
          </TouchableOpacity>)}
        </View>
        <View style={[styles.layoutSwitch, styles.controlRow, { width: railWidth }]}>
          {(['pad', 'color'] as const).map((value) => <TouchableOpacity key={value} style={[styles.layoutButton, { flex: 1, alignItems: 'center' }, view === value && styles.layoutActive]} onPress={() => setView(value)}>
            <Text style={[styles.layoutText, view === value && { color: '#111' }]}>{value === 'pad' ? 'PAD' : 'KOLOR'}</Text>
          </TouchableOpacity>)}
        </View>
        <EffectButton label="BLACKOUT" color="#64748b" width={railWidth} disabled={!armed} onPress={(phase) => effect('black', phase)} />
        <EffectButton label="WHITE" color="#f8fafc" width={railWidth} disabled={!armed} onPress={(phase) => effect('white', phase)} />
        <EffectButton label="STROBE" color={GOLD} width={railWidth} disabled={!armed} onPress={(phase) => effect('strobe', phase)} />
        {/* FOG: dym tylko na czas trzymania. Nieaktywny, gdy w konfiguracji nie ma wytwornicy (FOG/Smoke/Dym). */}
        {state.haze ? (
          <View style={[styles.controlRow, { width: railWidth, flexDirection: 'row', gap: 6 }]}>
            <EffectButton label="FOG" color="#7dd3fc" width={(railWidth - 6) / 2} disabled={!armed || state.fog === false} onPress={(phase) => effect('fog', phase)} />
            {/* HAZE: wł./wył. (jak SHIFT + SMOKE na Control One); moc i wentylator — pokrętła SPEED / COLOR z SHIFT */}
            <HoldArea
              style={[styles.effect, { width: (railWidth - 6) / 2, borderColor: '#a5b4fc' }, state.haze.on && { backgroundColor: '#a5b4fc' }, !armed && !state.haze.on && styles.disabled]}
              disabled={!armed && !state.haze.on}
              dimWhenHeld={false}
              onPress={(phase) => { if (phase === 'press') effect('haze', 'press'); }}
              accessibilityLabel={state.haze.on ? 'Hazer — wyłącz' : 'Hazer — włącz'}
            >
              <Text style={[styles.effectText, state.haze.on && styles.dark]}>HAZE {state.haze.on ? `${state.haze.output}%` : 'WYŁ.'}</Text>
            </HoldArea>
          </View>
        ) : (
          <EffectButton label="FOG" color="#7dd3fc" width={railWidth} disabled={!armed || state.fog === false} onPress={(phase) => effect('fog', phase)} />
        )}
        <TouchableOpacity style={[styles.tempoButton, { width: railWidth }]} onPress={() => setTempoOpen(true)} accessibilityLabel="Tempo efektów">
          <Feather name="activity" size={14} color={colors.primary.gold} />
          <Text style={styles.tempoButtonText}>Tempo efektów {tempo > 0 ? '+' : ''}{tempo}</Text>
        </TouchableOpacity>
        <TouchableOpacity style={[styles.arm, { width: railWidth }, armed && styles.armOn]} onPress={() => send('arm', { armed: !armed })} accessibilityLabel={armed ? 'Rozbrój sterowanie' : 'Uzbrój sterowanie'}>
          <Feather name={armed ? 'unlock' : 'lock'} size={16} color={armed ? '#111' : colors.text.primary} />
          <Text style={[styles.armText, armed && { color: '#111' }]}>{armed ? 'ARM' : 'ROZBROJONE'}</Text>
        </TouchableOpacity>
        <View style={[styles.status, { width: railWidth, borderColor: state.connected ? ONLINE : OFFLINE }]}>
          <View style={[styles.dot, { backgroundColor: state.connected ? ONLINE : OFFLINE }]} />
          <Text style={styles.statusTitle} numberOfLines={1}>{state.connected ? `CUE ${state.currentCueId ?? ''} · ${state.currentCueName || 'bez nazwy'}` : 'LightMagic offline'}</Text>
        </View>
      </View>
    </View>

    <View style={[styles.faders, { height: faderAreaHeight }]}>
      <View style={styles.faderRow}>
        {Array.from({ length: 8 }, (_, index) => <View key={faders[index]?.id || `empty-${visiblePage}-${index}`} style={styles.faderCol}>
          {showTracks && <View style={styles.slot}>{tracks[index] ? aux(tracks[index]!, true) : <View style={styles.auxEmpty} />}</View>}
          <FlashButton label={`SUB ${visiblePage * 8 + index + 1}`} disabled={!armed || !faders[index]} onPress={(phase) => faders[index] && send('flash', { id: faders[index]!.id, phase })} />
          <FaderStrip fader={faders[index] || null} placeholder={`SUB ${visiblePage * 8 + index + 1}`} fading={state.fading} armed={armed} send={send} onDrag={setDragging} trackHeight={trackHeight} />
        </View>)}
        <View style={styles.faderCol}>
          {showTracks && <View style={styles.slot} />}
          <FlashButton label="MASTER" disabled={!armed || !state.master} onPress={(phase) => state.master && send('flash', { id: state.master.id, phase })} />
          <FaderStrip fader={state.master || null} placeholder="MASTER" fading={state.fading} armed={armed} send={send} onDrag={setDragging} trackHeight={trackHeight} master />
        </View>
        {/* Strony submasterów 1–4 (jak w ChamSys) — wąska kolumna z prawej. */}
        <View style={styles.pageColumn}>
          <Text style={styles.pageLabel}>STR.</Text>
          {[0, 1, 2, 3].map((value) => <TouchableOpacity
            key={value}
            style={[styles.pageButton, visiblePage === value && styles.layoutActive, value >= faderPages && styles.disabled]}
            disabled={value >= faderPages}
            onPress={() => setFaderPage(value)}
            accessibilityLabel={`Strona submasterów ${value + 1}`}
          >
            <Text style={[styles.layoutText, visiblePage === value && { color: '#111' }]}>{value + 1}</Text>
          </TouchableOpacity>)}
        </View>
      </View>
    </View>

    <Modal visible={tempoOpen} transparent animationType="fade" onRequestClose={() => setTempoOpen(false)} supportedOrientations={['landscape', 'portrait']}>
      <Pressable style={styles.overlay} onPress={() => setTempoOpen(false)}>
        <Pressable style={styles.sheet} onPress={() => undefined}>
          <View style={styles.tempoHead}>
            <Text style={styles.eyebrow}>TEMPO EFEKTÓW</Text>
            <Text style={styles.tempoValue}>{tempo > 0 ? '+' : ''}{tempo}</Text>
            <TouchableOpacity style={styles.sheetClose} onPress={() => setTempoOpen(false)} accessibilityLabel="Zamknij">
              <Feather name="x" size={22} color={colors.text.primary} />
            </TouchableOpacity>
          </View>
          <TempoSlider value={tempo} disabled={!armed} onChange={(value) => send('tempo', { value })} />
          <View style={styles.tempoPresets}>
            {[-50, -25, 0, 25, 50].map((value) => <TouchableOpacity key={value} style={[styles.tempoPreset, tempo === value && styles.layoutActive, !armed && styles.disabled]} disabled={!armed} onPress={() => send('tempo', { value })}>
              <Text style={[styles.layoutText, tempo === value && { color: '#111' }]}>{value > 0 ? '+' : ''}{value}</Text>
            </TouchableOpacity>)}
          </View>
          {!armed && <Text style={styles.warn}>Włącz ARM, aby zmieniać tempo.</Text>}
        </Pressable>
      </Pressable>
    </Modal>
  </View>;
}

/** FLASH nad suwakiem: trzymany = 100% od razu, puszczony = wartość suwaka (suwak się nie rusza). */
function FlashButton({ label, disabled, onPress }: { label: string; disabled: boolean; onPress: (phase: 'press' | 'release') => void }) {
  const [held, setHeld] = useState(false);
  return <HoldArea
    style={[styles.flash, held && styles.flashHeld, disabled && styles.disabled]}
    disabled={disabled}
    dimWhenHeld={false}
    onPress={(phase) => { setHeld(phase === 'press'); onPress(phase); }}
    accessibilityLabel={`Flash ${label} — przytrzymaj`}
  >
    <Text style={[styles.flashText, held && styles.dark]}>FLASH</Text>
    <Text style={[styles.flashSub, held && styles.dark]} numberOfLines={1}>{label}</Text>
  </HoldArea>;
}

/** Efekt trzymany jak na Control One: działa, dopóki palec jest na przycisku. */
function EffectButton({ label, color, width, disabled, onPress }: {
  label: string; color: string; width: number; disabled: boolean; onPress: (phase: 'press' | 'release') => void;
}) {
  const [held, setHeld] = useState(false);
  return <HoldArea
    style={[styles.effect, { width, borderColor: color }, held && { backgroundColor: color }, disabled && styles.disabled]}
    disabled={disabled}
    dimWhenHeld={false}
    onPress={(phase) => { setHeld(phase === 'press'); onPress(phase); }}
    accessibilityLabel={`${label} — przytrzymaj`}
  >
    <Text style={[styles.effectText, held && styles.dark]}>{label}</Text>
  </HoldArea>;
}

/**
 * Przycisk wielodotykowy. TouchableOpacity/PanResponder korzystają z systemu „respondera” React Native,
 * który obsługuje tylko JEDEN palec naraz w całej aplikacji — dlatego nie dało się trzymać FLASH i ruszać suwaka.
 * Zdarzenia onTouch* trafiają do każdego widoku osobno, więc kilka przycisków i suwaków działa jednocześnie.
 * Wciśnięty, dopóki leży na nim choć jeden palec.
 */
function HoldArea({ style, disabled, onPress, children, accessibilityLabel, dimWhenHeld = true }: {
  style: StyleProp<ViewStyle>; disabled?: boolean; onPress: (phase: 'press' | 'release') => void;
  children?: React.ReactNode; accessibilityLabel?: string; dimWhenHeld?: boolean;
}) {
  const fingers = useRef(new Set<string>());
  const [held, setHeld] = useState(false);
  const latest = useRef({ onPress, disabled });
  latest.current = { onPress, disabled };
  const release = () => {
    if (!fingers.current.size) return;
    fingers.current.clear();
    setHeld(false);
    latest.current.onPress('release');
  };
  // rozbrojenie / zniknięcie przycisku w trakcie trzymania = puść (efekt nie może zostać włączony)
  useEffect(() => { if (disabled) release(); }, [disabled]);
  useEffect(() => () => release(), []);
  return <View
    style={[style, dimWhenHeld && held && { opacity: 0.7 }]}
    accessible
    accessibilityRole="button"
    accessibilityLabel={accessibilityLabel}
    accessibilityState={{ disabled: Boolean(disabled) }}
    onAccessibilityTap={() => { if (!disabled) { onPress('press'); setTimeout(() => latest.current.onPress('release'), 150); } }}
    onTouchStart={(event: GestureResponderEvent) => {
      if (latest.current.disabled) return;
      const first = fingers.current.size === 0;
      fingers.current.add(String(event.nativeEvent.identifier));
      if (first) { setHeld(true); latest.current.onPress('press'); }
    }}
    onTouchEnd={(event: GestureResponderEvent) => {
      if (!fingers.current.delete(String(event.nativeEvent.identifier))) return;
      if (fingers.current.size === 0) { setHeld(false); latest.current.onPress('release'); }
    }}
    onTouchCancel={(event: GestureResponderEvent) => {
      if (!fingers.current.delete(String(event.nativeEvent.identifier))) return;
      if (fingers.current.size === 0) { setHeld(false); latest.current.onPress('release'); }
    }}
  >{children}</View>;
}

function FadeButtons({ id, fading, armed, send, wide }: {
  id: string; fading?: Record<string, 'in' | 'out'>; armed: boolean; send: (action: string, payload: Record<string, unknown>) => void; wide?: boolean;
}) {
  const current = fading?.[id];
  const button = (direction: 'in' | 'out') => <TouchableOpacity
    key={direction}
    style={[styles.fade, wide && styles.fadeWide, current === direction && styles.fadeActive, !armed && styles.disabled]}
    disabled={!armed}
    onPress={() => send('fade', { id, direction: current === direction ? 'stop' : direction })}
    accessibilityLabel={direction === 'in' ? 'Fade in' : 'Fade out'}
  >
    <Feather name={direction === 'in' ? 'arrow-up' : 'arrow-down'} size={16} color={current === direction ? '#111' : colors.text.primary} />
    {wide && <Text style={[styles.fadeText, current === direction && styles.dark]}>{direction === 'in' ? 'FADE IN' : 'FADE OUT'}</Text>}
  </TouchableOpacity>;
  return <View style={styles.fadeRow}>{button('in')}{button('out')}</View>;
}

function FaderStrip({ fader, placeholder, fading, armed, send, onDrag, master, trackHeight }: {
  fader: LightsLinkFader | null; placeholder: string; fading?: Record<string, 'in' | 'out'>; armed: boolean;
  send: (action: string, payload: Record<string, unknown>) => void; onDrag: (dragging: boolean) => void; master?: boolean; trackHeight: number;
}) {
  const disabled = !armed || !fader;
  // Wartość % pokazywana na bieżąco z suwaka (także w trakcie ruchu palcem i animacji).
  const [shown, setShown] = useState(fader?.value ?? 0);
  return <View style={[styles.strip, master && styles.stripMaster, !fader && styles.stripEmpty, fader?.externalChanged && styles.stripExternal]}>
    <View style={styles.stripTop}>
      <Text style={styles.stripValue}>{shown}%</Text>
      {fader ? <FadeButtons id={fader.id} fading={fading} armed={armed} send={send} /> : <View style={{ height: 28 }} />}
    </View>
    <VerticalFader
      trackHeight={trackHeight}
      value={fader?.value ?? 0}
      disabled={disabled}
      color={master ? GOLD : colors.primary.gold}
      onDrag={onDrag}
      onDisplay={setShown}
      onChange={(value) => fader && send('fader', { id: fader.id, value })}
    />
    <Text style={styles.stripName} numberOfLines={1}>{fader?.externalChanged ? 'LM ↗ ' : ''}{fader?.label || placeholder}</Text>
  </View>;
}


/**
 * Pionowy fader, płynny jak w konsoli:
 * - pozycja to Animated.Value (natywny sterownik animacji) — ruch palca nie przerysowuje komponentu;
 * - chwyt bez skoku: suwak rusza się względnie od miejsca, w którym był (dotknięcie go nie przestawia);
 * - wartości z komputera (fade, Control One, Light Magic) przychodzą co ~150 ms — między nimi animacja liniowa,
 *   więc ruch z zewnątrz też jest gładki;
 * - po puszczeniu suwak przez chwilę ufa sobie, żeby spóźnione echo z komputera nie cofało go o krok.
 */
function VerticalFader({ value, disabled, color, onChange, onDrag, onDisplay, trackHeight }: {
  value: number; disabled: boolean; color: string; onChange: (value: number) => void; onDrag: (dragging: boolean) => void;
  onDisplay: (value: number) => void; trackHeight: number;
}) {
  const position = useRef(new Animated.Value(value)).current;
  const current = useRef(value);
  const draggingRef = useRef(false);
  const holdUntil = useRef(0);
  const lastSent = useRef(0);
  const lastShown = useRef(Math.round(value));
  const startValue = useRef(value);
  const heightRef = useRef(trackHeight);
  heightRef.current = trackHeight;
  const latest = useRef({ onChange, onDrag, onDisplay, disabled });
  latest.current = { onChange, onDrag, onDisplay, disabled };

  const show = (next: number) => {
    const rounded = Math.round(next);
    if (rounded === lastShown.current) return;
    lastShown.current = rounded;
    latest.current.onDisplay(rounded);
  };

  useEffect(() => {
    if (draggingRef.current) return;
    const apply = () => {
      if (draggingRef.current) return;
      current.current = value;
      show(value);
      Animated.timing(position, { toValue: value, duration: 160, easing: Easing.linear, useNativeDriver: true }).start();
    };
    const wait = holdUntil.current - Date.now();
    if (wait <= 0) { apply(); return undefined; }
    const timer = setTimeout(apply, wait);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  // Jeden palec na suwak (pierwszy, który go dotknął); inne palce mogą w tym czasie ruszać innymi suwakami i przyciskami.
  const finger = useRef<string | null>(null);
  const startY = useRef(0);
  const finish = () => {
    if (finger.current == null) return;
    finger.current = null;
    draggingRef.current = false;
    holdUntil.current = Date.now() + 700;
    latest.current.onDrag(false);
    latest.current.onChange(Math.round(current.current));
  };
  const touchHandlers = {
    onTouchStart: (event: GestureResponderEvent) => {
      if (latest.current.disabled || finger.current != null) return;
      finger.current = String(event.nativeEvent.identifier);
      startY.current = event.nativeEvent.pageY;
      draggingRef.current = true;
      position.stopAnimation((stopped) => { current.current = stopped; startValue.current = stopped; });
      startValue.current = current.current;
      latest.current.onDrag(true);
    },
    onTouchMove: (event: GestureResponderEvent) => {
      if (finger.current !== String(event.nativeEvent.identifier)) return;
      const dy = event.nativeEvent.pageY - startY.current;
      const next = Math.max(0, Math.min(100, startValue.current - (dy / heightRef.current) * 100));
      current.current = next;
      position.setValue(next);
      show(next);
      const now = Date.now();
      if (now - lastSent.current > 40) {
        lastSent.current = now;
        latest.current.onChange(Math.round(next));
      }
    },
    onTouchEnd: (event: GestureResponderEvent) => { if (finger.current === String(event.nativeEvent.identifier)) finish(); },
    onTouchCancel: (event: GestureResponderEvent) => { if (finger.current === String(event.nativeEvent.identifier)) finish(); },
  };

  const thumbSize = 18;
  const fillShift = position.interpolate({ inputRange: [0, 100], outputRange: [trackHeight, 0], extrapolate: 'clamp' });
  const thumbShift = position.interpolate({ inputRange: [0, 100], outputRange: [trackHeight - thumbSize / 2, -thumbSize / 2], extrapolate: 'clamp' });

  return <View style={[styles.track, { height: trackHeight }, disabled && styles.disabled]} {...touchHandlers}>
    <View style={[styles.trackClip, { height: trackHeight }]}>
      <Animated.View style={[styles.trackFill, { height: trackHeight, backgroundColor: color, transform: [{ translateY: fillShift }] }]} />
    </View>
    <Animated.View style={[styles.thumb, { borderColor: color, transform: [{ translateY: thumbShift }] }]} />
  </View>;
}

function TempoSlider({ value, disabled, onChange }: { value: number; disabled: boolean; onChange: (value: number) => void }) {
  const lastSent = useRef(0);
  return <Slider
    value={value}
    minimumValue={-100}
    maximumValue={100}
    step={1}
    disabled={disabled}
    minimumTrackTintColor={colors.primary.gold}
    maximumTrackTintColor={colors.layer.veilStrong}
    thumbTintColor={colors.primary.gold}
    onValueChange={(next) => {
      const now = Date.now();
      if (now - lastSent.current > 80) { lastSent.current = now; onChange(next); }
    }}
    onSlidingComplete={onChange}
  />;
}

const styles = StyleSheet.create({
  root: { flex: 1, padding: spacing.md, gap: spacing.sm },
  slot: { height: 34, justifyContent: 'center' },
  slotLabel: { color: colors.text.tertiary, fontSize: 11, fontWeight: '900', letterSpacing: 1, textAlign: 'center' },
  pageColumn: { width: 40, gap: 4, justifyContent: 'center' },
  pageLabel: { color: colors.text.tertiary, fontSize: 9, fontWeight: '900', textAlign: 'center' },
  flash: { height: 40, alignItems: 'center', justifyContent: 'center', borderRadius: borderRadius.md, borderWidth: 2, borderColor: '#f8fafc', backgroundColor: colors.layer.well },
  flashHeld: { backgroundColor: '#f8fafc' },
  flashText: { color: colors.text.primary, fontSize: 12, fontWeight: '900', letterSpacing: 1 },
  flashSub: { color: colors.text.tertiary, fontSize: 9, fontWeight: '800' },
  pageButton: { height: 36, alignItems: 'center', justifyContent: 'center', borderRadius: borderRadius.sm, borderWidth: 1, borderColor: colors.border.default },
  content: { padding: spacing.md, gap: spacing.md, paddingBottom: spacing.xxl },
  header: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, flexWrap: 'wrap' },
  eyebrow: { color: colors.primary.gold, fontSize: 11, fontWeight: '800', letterSpacing: 2 },
  title: { color: colors.text.primary, fontSize: 26, fontWeight: '900' },
  layoutSwitch: { flexDirection: 'row', borderRadius: borderRadius.lg, borderWidth: 1, borderColor: colors.border.default, overflow: 'hidden' },
  layoutButton: { paddingHorizontal: 10, justifyContent: 'center' },
  layoutActive: { backgroundColor: colors.primary.gold },
  layoutText: { color: colors.text.primary, fontSize: 12, fontWeight: '900', letterSpacing: 1 },
  quiz: { flex: 1, minWidth: 180, padding: spacing.sm, borderRadius: borderRadius.md, backgroundColor: 'rgba(245,197,66,0.08)', borderWidth: 1, borderColor: 'rgba(245,197,66,0.35)' },
  quizLabel: { color: GOLD, fontSize: 10, fontWeight: '900', letterSpacing: 1.5 },
  quizTitle: { color: colors.text.primary, fontSize: 15, fontWeight: '800' },
  quizSub: { color: colors.text.tertiary, fontSize: 12 },
  effect: { height: 48, alignItems: 'center', justifyContent: 'center', borderRadius: borderRadius.md, borderWidth: 2, backgroundColor: colors.layer.well },
  effectText: { color: colors.text.primary, fontSize: 14, fontWeight: '900', letterSpacing: 1 },
  colorTile: { justifyContent: 'center', alignItems: 'center', gap: 6, padding: spacing.sm, borderRadius: borderRadius.lg, borderWidth: 2, backgroundColor: colors.layer.well },
  colorTileActive: { borderWidth: 4 },
  swatch: { width: '70%', flex: 1, maxHeight: 48, borderRadius: borderRadius.md },
  rainbow: { flexDirection: 'row', overflow: 'hidden' },
  colorLabel: { color: colors.text.primary, fontSize: 14, fontWeight: '900' },
  colorActive: { color: colors.text.tertiary, fontSize: 10, fontWeight: '800' },
  controlRow: { flexDirection: 'row', gap: spacing.xs, height: 34 },
  status: { height: 34, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: spacing.sm, borderRadius: borderRadius.md, borderWidth: 1 },
  dot: { width: 10, height: 10, borderRadius: 5 },
  statusTitle: { flex: 1, color: colors.text.primary, fontSize: 11, fontWeight: '800' },
  statusSub: { color: colors.text.tertiary, fontSize: 12 },
  arm: { height: 34, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.xs, borderRadius: borderRadius.md, borderWidth: 2, borderColor: ONLINE },
  armOn: { backgroundColor: ONLINE },
  armText: { color: colors.text.primary, fontSize: 13, fontWeight: '900', letterSpacing: 1 },
  warn: { color: '#fde68a', fontSize: 13 },
  error: { color: colors.status.error, fontSize: 13 },
  deck: { flexDirection: 'row', gap: spacing.sm },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  exec: { padding: spacing.xs + 2, borderRadius: borderRadius.md, borderWidth: 2, backgroundColor: colors.layer.well, gap: 2 },
  execPressed: { transform: [{ scale: 0.97 }] },
  execTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  execNo: { color: colors.text.tertiary, fontSize: 11, fontWeight: '900' },
  execLabel: { color: colors.text.primary, fontSize: 14, fontWeight: '900' },
  execSub: { color: colors.text.tertiary, fontSize: 9, fontWeight: '700' },
  dark: { color: '#111' },
  rail: { flexDirection: 'row', flexWrap: 'wrap', alignContent: 'flex-start', gap: spacing.sm },
  auxFill: { flex: 1, minHeight: 0 },
  tempoButton: { height: 34, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4, borderRadius: borderRadius.md, borderWidth: 1, borderColor: colors.primary.gold },
  tempoButtonText: { color: colors.text.primary, fontWeight: '900', fontVariant: ['tabular-nums'] },
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', alignItems: 'center', justifyContent: 'center', padding: spacing.xl },
  sheet: { width: '100%', maxWidth: 640, gap: spacing.md, padding: spacing.lg, borderRadius: borderRadius.lg, backgroundColor: colors.background.elevated, borderWidth: 1, borderColor: colors.border.default },
  sheetClose: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 22, backgroundColor: colors.layer.veil },
  tempoPresets: { flexDirection: 'row', gap: spacing.sm },
  tempoPreset: { flex: 1, alignItems: 'center', paddingVertical: spacing.sm, borderRadius: borderRadius.md, borderWidth: 1, borderColor: colors.border.default },
  stripTop: { alignSelf: 'stretch', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 4 },
  aux: { minHeight: 56, justifyContent: 'center', padding: spacing.xs + 2, borderRadius: borderRadius.md, borderWidth: 1, borderColor: colors.border.default, backgroundColor: colors.layer.well },
  auxCompact: { minHeight: 48 },
  auxAssigned: { borderColor: GOLD },
  auxEmpty: { minHeight: 48 },
  auxLabel: { color: colors.text.primary, fontSize: 12, fontWeight: '900' },
  auxSub: { color: colors.text.tertiary, fontSize: 9, fontWeight: '700' },
  shiftOn: { backgroundColor: GOLD, borderColor: GOLD },
  faders: { justifyContent: 'flex-end', gap: spacing.sm, padding: spacing.sm, borderRadius: borderRadius.lg, borderWidth: 1, borderColor: colors.border.default, backgroundColor: colors.background.tertiary },
  fadersHead: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  fadersTitle: { color: colors.text.primary, fontSize: 16, fontWeight: '800' },
  armedLabel: { fontSize: 11, fontWeight: '900', letterSpacing: 1 },
  faderRow: { flexDirection: 'row', gap: spacing.sm },
  faderCol: { flex: 1, gap: spacing.xs },
  trackSlot: { minHeight: 48 },
  strip: { alignItems: 'center', gap: spacing.xs, padding: spacing.xs, borderRadius: borderRadius.md, borderWidth: 1, borderColor: colors.border.default, backgroundColor: colors.layer.well },
  stripMaster: { borderColor: GOLD },
  stripEmpty: { opacity: 0.45 },
  stripExternal: { borderColor: '#60a5fa' },
  stripValue: { color: colors.text.primary, fontSize: 15, fontWeight: '900', fontVariant: ['tabular-nums'] },
  stripName: { color: colors.text.primary, fontSize: 12, fontWeight: '900' },
  stripScope: { color: colors.text.tertiary, fontSize: 9 },
  stripBadge: { color: '#60a5fa', fontSize: 10, fontWeight: '900' },
  fadeRow: { flexDirection: 'row', gap: 4 },
  fade: { width: 28, height: 28, alignItems: 'center', justifyContent: 'center', borderRadius: borderRadius.sm, borderWidth: 1, borderColor: colors.border.default },
  fadeWide: { width: undefined, height: 36, flexDirection: 'row', gap: 4, paddingHorizontal: spacing.sm },
  fadeActive: { backgroundColor: GOLD, borderColor: GOLD },
  fadeText: { color: colors.text.primary, fontSize: 12, fontWeight: '900' },
  track: { width: 44, borderRadius: 10, backgroundColor: colors.layer.veil },
  trackClip: { position: 'absolute', left: 0, right: 0, top: 0, borderRadius: 10, overflow: 'hidden' },
  trackFill: { position: 'absolute', left: 0, right: 0, top: 0, opacity: 0.55 },
  thumb: { position: 'absolute', left: -4, right: -4, top: 0, height: 18, borderRadius: 6, borderWidth: 3, backgroundColor: '#1f2937' },
  tempo: { gap: spacing.xs, padding: spacing.md, borderRadius: borderRadius.lg, borderWidth: 1, borderColor: colors.border.default, backgroundColor: colors.background.tertiary },
  tempoHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md },
  tempoValue: { color: colors.text.primary, fontSize: 16, fontWeight: '900', fontVariant: ['tabular-nums'] },
  disabled: { opacity: 0.35 },
});
