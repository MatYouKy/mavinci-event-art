import React, { useEffect, useMemo, useRef } from 'react';
import {
  Animated,
  GestureResponderEvent,
  PanResponder,
  PanResponderGestureState,
  StyleProp,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  ViewStyle,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { colors, typography } from '../theme';

const DEFAULT_ACTION_WIDTH = 88;
const SWIPE_ACTIVATION_THRESHOLD = 8;
const SWIPE_DIRECTION_RATIO = 1.4;
const SWIPE_VELOCITY_THRESHOLD = 0.35;
const OVERSHOOT_RESISTANCE = 0.2;
/** Pas w kolorze ostatniej akcji za przyciskami — widoczny tylko przy przeciągnięciu dalej niż szerokość akcji. */
const OVERSHOOT_FILL = 96;

/** Akcja odsłaniana przesunięciem w lewo (jak w Outlooku): kilka obok siebie, ostatnia przy prawej krawędzi. */
export interface SwipeAction {
  key: string;
  label: string;
  icon: keyof typeof Feather.glyphMap;
  /** Tło przycisku. */
  color: string;
  /** Kolor ikony i podpisu (domyślnie biały). */
  foreground?: string;
  onPress: () => void;
}

interface SwipeableRowProps {
  children: React.ReactNode;
  /** Jedna akcja (dotychczasowe użycie) — pomijana, gdy podano `actions`. */
  onDelete?: () => void;

  actionLabel?: string;
  actionIcon?: keyof typeof Feather.glyphMap;
  actionColor?: string;
  actionWidth?: number;
  disabled?: boolean;
  /** Kilka akcji (np. Edytuj, Usuń). */
  actions?: SwipeAction[];
  /**
   * Akcje odsłaniane przesunięciem w prawo, przy lewej krawędzi (jak „Przeczytane” w Mailu na iPhonie) — tylko `reveal="slide"`.
   * Pierwsza akcja stoi przy lewej krawędzi. Bez nich przesunięcie w prawo tylko lekko odchyla wiersz (jak dotąd).
   */
  leadingActions?: SwipeAction[];
  /** Uchwyt przy prawej krawędzi wiersza: podpowiada przesunięcie, dotknięcie odsłania i chowa akcje. */
  edgeHint?: boolean;
  /** Wygląd kontenera (np. zaokrąglenie) i wiersza (tło zasłaniające akcje). */
  containerStyle?: StyleProp<ViewStyle>;
  rowStyle?: StyleProp<ViewStyle>;
  /**
   * `slide` (domyślnie) — wiersz przesuwa się w lewo, a przyciski akcji wsuwają się z prawej razem z nim (jak w Mailu na iPhonie):
   * krótkie przesunięcie nie pokazuje czerwonego paska, po odsłonięciu widać przyciski z ikonami (np. kosz), a akcja wykonuje się
   * dopiero po ich naciśnięciu — samo przesunięcie niczego nie usuwa. `overlay` — wiersz stoi w miejscu (zdjęcie, nazwa, ilości
   * zostają widoczne), a akcje wsuwają się z prawej nad jego prawą część; uchwyt ‹‹ jedzie razem z nimi.
   */
  reveal?: 'slide' | 'overlay';
}

export default function SwipeableRow({
  children,
  onDelete,
  actionLabel = 'Usuń',
  actionIcon = 'trash-2',
  actionColor = '#DC2626',
  actionWidth: singleActionWidth = DEFAULT_ACTION_WIDTH,
  disabled = false,
  actions,
  leadingActions,
  edgeHint = false,
  containerStyle,
  rowStyle,
  reveal = 'slide',
}: SwipeableRowProps) {
  const overlay = reveal === 'overlay';
  const buttons: SwipeAction[] = actions?.length
    ? actions
    : [{ key: 'delete', label: actionLabel, icon: actionIcon, color: actionColor, onPress: () => onDelete?.() }];
  /** Szerokość odsłanianego pasa akcji. */
  const actionWidth = singleActionWidth * buttons.length;
  const leading: SwipeAction[] = !overlay && leadingActions?.length ? leadingActions : [];
  /** Szerokość pasa akcji z lewej (0 — brak akcji z lewej). */
  const leadingWidth = singleActionWidth * leading.length;
  const translateX = useRef(new Animated.Value(0)).current;

  /**
   * Pozycja wiersza w chwili rozpoczęcia gestu.
   * Nie aktualizujemy jej podczas przesuwania.
   */
  const gestureStartXRef = useRef(0);

  /**
   * Aktualna faktyczna pozycja wiersza.
   */
  const currentXRef = useRef(0);

  const isOpenRef = useRef(false);
  /** Pozycja otwartego wiersza: `-actionWidth` (akcje z prawej) albo `leadingWidth` (akcje z lewej). */
  const openValueRef = useRef(0);
  const animationRef = useRef<Animated.CompositeAnimation | null>(null);
  const isDraggingRef = useRef(false);

  useEffect(() => {
    const listenerId = translateX.addListener(({ value }) => {
      currentXRef.current = value;
    });

    return () => {
      translateX.removeListener(listenerId);
      animationRef.current?.stop();
    };
  }, [translateX]);

  const stopAnimation = () => {
    animationRef.current?.stop();
    animationRef.current = null;
  };

  const animateTo = (toValue: number) => {
    stopAnimation();

    isDraggingRef.current = false;
    isOpenRef.current = toValue !== 0;
    openValueRef.current = toValue;

    const animation = Animated.spring(translateX, {
      toValue,
      useNativeDriver: true,
      stiffness: 280,
      damping: 30,
      mass: 0.8,
      overshootClamping: true,
      restDisplacementThreshold: 0.5,
      restSpeedThreshold: 0.5,
    });

    animationRef.current = animation;

    animation.start(({ finished }) => {
      if (finished) {
        currentXRef.current = toValue;
      }

      if (animationRef.current === animation) {
        animationRef.current = null;
      }
    });
  };

  const close = () => {
    animateTo(0);
  };

  const open = () => {
    animateTo(-actionWidth);
  };

  const openLeading = () => {
    animateTo(leadingWidth);
  };

  const isHorizontalGesture = (gestureState: PanResponderGestureState) => {
    const absX = Math.abs(gestureState.dx);
    const absY = Math.abs(gestureState.dy);

    return (
      absX > SWIPE_ACTIVATION_THRESHOLD &&
      absX > absY * SWIPE_DIRECTION_RATIO
    );
  };

  const clampDragPosition = (position: number) => {
    /**
     * Bez akcji z lewej nie pozwalamy przesuwać w prawo poza pozycję 0; z akcjami — opór po ich szerokości.
     */
    if (position > 0) {
      if (!leadingWidth) return position * OVERSHOOT_RESISTANCE;
      if (position > leadingWidth) return leadingWidth + (position - leadingWidth) * OVERSHOOT_RESISTANCE;
      return position;
    }

    /**
     * Po przekroczeniu szerokości przycisku dodajemy opór.
     */
    if (position < -actionWidth) {
      const overshoot = position + actionWidth;

      return -actionWidth + overshoot * OVERSHOOT_RESISTANCE;
    }

    return position;
  };

  const handleGrant = () => {
    stopAnimation();
    isDraggingRef.current = true;

    translateX.stopAnimation((value) => {
      gestureStartXRef.current = value;
      currentXRef.current = value;
    });
  };

  const handleMove = (
    _event: GestureResponderEvent,
    gestureState: PanResponderGestureState,
  ) => {
    const nextPosition = gestureStartXRef.current + gestureState.dx;
    const clampedPosition = clampDragPosition(nextPosition);

    translateX.setValue(clampedPosition);
  };

  const handleRelease = (
    _event: GestureResponderEvent,
    gestureState: PanResponderGestureState,
  ) => {
    isDraggingRef.current = false;

    const finalPosition = currentXRef.current;
    const startPosition = gestureStartXRef.current;

    // Przesunięcie przez środek z otwartego wiersza (np. z akcji z prawej w lewo do prawej) — tylko zamyka.
    if ((startPosition < 0 && finalPosition > 0) || (startPosition > 0 && finalPosition < 0)) {
      close();
      return;
    }

    if (leadingWidth && finalPosition > 0) {
      if (gestureState.vx <= -SWIPE_VELOCITY_THRESHOLD) {
        close();
        return;
      }
      if (gestureState.vx >= SWIPE_VELOCITY_THRESHOLD || finalPosition >= leadingWidth / 2) {
        openLeading();
        return;
      }
      close();
      return;
    }

    const draggedPastHalf = finalPosition <= -(actionWidth / 2);

    const fastSwipeLeft =
      gestureState.vx <= -SWIPE_VELOCITY_THRESHOLD;

    const fastSwipeRight =
      gestureState.vx >= SWIPE_VELOCITY_THRESHOLD;

    if (fastSwipeRight) {
      close();
      return;
    }

    if (fastSwipeLeft || draggedPastHalf) {
      open();
      return;
    }

    close();
  };

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => false,
        onStartShouldSetPanResponderCapture: () => false,

        onMoveShouldSetPanResponder: (_event, gestureState) => {
          if (disabled) return false;

          return isHorizontalGesture(gestureState);
        },

        /**
         * Nie przechwytujemy gestu w fazie capture.
         * Dzięki temu TouchableOpacity wewnątrz działa stabilniej.
         */
        onMoveShouldSetPanResponderCapture: () => false,

        onPanResponderGrant: handleGrant,
        onPanResponderMove: handleMove,
        onPanResponderRelease: handleRelease,

        onPanResponderTerminate: () => {
          isDraggingRef.current = false;
          animateTo(isOpenRef.current ? openValueRef.current : 0);
        },

        /**
         * Pozwala rodzicowi przejąć pionowe przewijanie FlatListy.
         */
        onPanResponderTerminationRequest: (_event, gestureState) => {
          return Math.abs(gestureState.dy) > Math.abs(gestureState.dx);
        },

        onShouldBlockNativeResponder: () => true,
      }),
    [actionWidth, leadingWidth, disabled],
  );

  const handleActionPress = (action: SwipeAction) => {
    close();
    action.onPress();
  };

  const renderButton = (action: SwipeAction) => (
    <TouchableOpacity
      key={action.key}
      style={[
        styles.actionButton,
        {
          width: singleActionWidth,
          backgroundColor: action.color,
        },
      ]}
      activeOpacity={0.8}
      onPress={() => handleActionPress(action)}
      accessibilityRole="button"
      accessibilityLabel={action.label}
    >
      <Feather
        name={action.icon}
        size={20}
        color={action.foreground || '#FFFFFF'}
      />

      <Text style={[styles.actionText, action.foreground ? { color: action.foreground } : null]}>
        {action.label}
      </Text>
    </TouchableOpacity>
  );
  const actionButtons = buttons.map(renderButton);

  const edge = edgeHint ? (
    <TouchableOpacity
      style={overlay ? styles.edgeOverlay : styles.edge}
      onPress={() => (isOpenRef.current ? close() : open())}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={buttons.map((action) => action.label).join(', ')}
      accessibilityHint="Pokazuje akcje wiersza. Możesz też przesunąć wiersz w lewo."
    >
      <View style={styles.edgeGrip}>
        <Feather name="chevrons-left" size={16} color={colors.text.tertiary} />
      </View>
    </TouchableOpacity>
  ) : null;

  if (overlay) {
    // Wiersz bez ruchu; pas akcji (z uchwytem) przesuwa się o szerokość akcji: zamknięty — widać tylko uchwyt przy krawędzi.
    return (
      <View style={[styles.container, containerStyle]}>
        <View {...panResponder.panHandlers} style={[styles.row, rowStyle]}>
          {children}
        </View>
        <Animated.View
          pointerEvents="box-none"
          style={[
            styles.overlayLayer,
            {
              width: actionWidth + SWIPE_EDGE_WIDTH,
              transform: [{ translateX: Animated.add(translateX, actionWidth) }],
            },
          ]}
        >
          {edge || <View style={{ width: SWIPE_EDGE_WIDTH }} pointerEvents="none" />}
          <View style={styles.overlayActions}>{actionButtons}</View>
        </Animated.View>
      </View>
    );
  }

  return (
    <View style={[styles.container, containerStyle]}>
      <Animated.View
        {...panResponder.panHandlers}
        style={[
          styles.row,
          rowStyle,
          {
            transform: [{ translateX }],
          },
        ]}
      >
        {children}
        {edge}
      </Animated.View>

      {/* Przyciski tuż za prawą krawędzią wiersza, przesuwane razem z nim. */}
      <Animated.View
        style={[
          styles.followActions,
          {
            width: actionWidth + OVERSHOOT_FILL,
            right: -(actionWidth + OVERSHOOT_FILL),
            transform: [{ translateX }],
          },
        ]}
      >
        {actionButtons}
        <View style={{ width: OVERSHOOT_FILL, backgroundColor: buttons[buttons.length - 1].color }} pointerEvents="none" />
      </Animated.View>

      {/* Akcje z lewej (przesunięcie w prawo): tuż przed lewą krawędzią wiersza, przesuwane razem z nim. */}
      {leading.length ? (
        <Animated.View
          style={[
            styles.followActions,
            {
              width: leadingWidth + OVERSHOOT_FILL,
              left: -(leadingWidth + OVERSHOOT_FILL),
              transform: [{ translateX }],
            },
          ]}
        >
          <View style={{ width: OVERSHOOT_FILL, backgroundColor: leading[0].color }} pointerEvents="none" />
          {leading.map(renderButton)}
        </Animated.View>
      ) : null}
    </View>
  );
}

/** Szerokość uchwytu przy prawej krawędzi (`edgeHint`) — treść wiersza zostawia tyle miejsca z prawej. */
export const SWIPE_EDGE_WIDTH = 32;

const styles = StyleSheet.create({
  container: {
    position: 'relative',
    overflow: 'hidden',
  },

  followActions: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    flexDirection: 'row',
  },

  actionButton: {
    justifyContent: 'center',
    alignItems: 'center',
    gap: 3,
  },

  edge: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    width: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },

  overlayLayer: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    flexDirection: 'row',
  },

  edgeOverlay: {
    width: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },

  overlayActions: {
    flex: 1,
    flexDirection: 'row',
    shadowColor: '#000',
    shadowOpacity: 0.25,
    shadowRadius: 8,
    shadowOffset: { width: -2, height: 0 },
    elevation: 6,
  },

  edgeGrip: {
    width: 22,
    paddingVertical: 10,
    alignItems: 'center',
    borderRadius: 11,
    backgroundColor: 'rgba(127,127,127,0.12)',
  },

  actionText: {
    color: '#FFFFFF',
    fontSize: typography.fontSizes.xs,
    fontWeight: typography.fontWeights.semibold as any,
  },

  row: {
    backgroundColor: colors.background.primary,
  },
});