import React, { useMemo, useRef } from 'react';
import { Animated, Image, PanResponder, StyleSheet, View, type GestureResponderEvent } from 'react-native';

/*
 * Zdjęcie z powiększaniem na całym ekranie (bez dodatkowych bibliotek natywnych — działa w aktualizacji OTA na iOS i Androidzie):
 * dwa palce — powiększenie do 4×, jeden palec przy powiększeniu — przesuwanie (w granicach zdjęcia), dwukrotne stuknięcie —
 * powiększenie 2,5× albo powrót, przesunięcie w bok bez powiększenia — poprzednie / następne zdjęcie (`onSwipe`).
 */

type Props = {
  uri: string;
  width: number;
  height: number;
  /** 1 — następne zdjęcie (przesunięcie w lewo), -1 — poprzednie. */
  onSwipe?: (direction: 1 | -1) => void;
  onZoomChange?: (zoomed: boolean) => void;
};

const MAX_SCALE = 4;
const DOUBLE_TAP_SCALE = 2.5;
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const distanceOf = (event: GestureResponderEvent) => {
  const [a, b] = event.nativeEvent.touches;
  return a && b ? Math.hypot(a.pageX - b.pageX, a.pageY - b.pageY) : 0;
};
/** Środek między dwoma palcami (współrzędne okna). */
const midpointOf = (event: GestureResponderEvent) => {
  const [a, b] = event.nativeEvent.touches;
  return a && b ? { x: (a.pageX + b.pageX) / 2, y: (a.pageY + b.pageY) / 2 } : { x: 0, y: 0 };
};

export default function ZoomableImage({ uri, width, height, onSwipe, onZoomChange }: Props) {
  const scale = useRef(new Animated.Value(1)).current;
  const translateX = useRef(new Animated.Value(0)).current;
  const translateY = useRef(new Animated.Value(0)).current;
  const size = useRef({ width, height });
  size.current = { width, height };
  const callbacks = useRef({ onSwipe, onZoomChange });
  callbacks.current = { onSwipe, onZoomChange };
  // Środek ramki w oknie — powiększanie wokół palców (punkt pod palcami zostaje w miejscu).
  const frame = useRef<View>(null);
  const center = useRef({ x: width / 2, y: height / 2 });
  const measure = () => {
    frame.current?.measureInWindow((x, y, w, h) => {
      if (w > 0 && h > 0) center.current = { x: x + w / 2, y: y + h / 2 };
    });
  };

  const responder = useMemo(() => {
    // Stan gestu poza Reactem (zmiany co klatkę bez ponownego renderowania).
    const state = {
      scale: 1, x: 0, y: 0, baseScale: 1, baseDistance: 0, baseX: 0, baseY: 0, offsetDx: 0, offsetDy: 0,
      baseMidX: 0, baseMidY: 0, touches: 0, start: 0, lastTap: 0, moved: false, pinched: false,
    };
    const bounds = (value: number) => ({
      x: (size.current.width * (value - 1)) / 2,
      y: (size.current.height * (value - 1)) / 2,
    });
    const show = () => {
      scale.setValue(state.scale);
      translateX.setValue(state.x);
      translateY.setValue(state.y);
    };
    /** Powiększenie `value`; `focus` — punkt (względem środka ramki), który ma zostać pod palcem. */
    const animateTo = (value: number, focus?: { x: number; y: number }) => {
      const limit = bounds(value);
      state.scale = value;
      state.x = focus ? clamp(focus.x * (1 - value), -limit.x, limit.x) : 0;
      state.y = focus ? clamp(focus.y * (1 - value), -limit.y, limit.y) : 0;
      Animated.parallel([
        Animated.spring(scale, { toValue: value, useNativeDriver: true, friction: 8 }),
        Animated.spring(translateX, { toValue: state.x, useNativeDriver: true, friction: 8 }),
        Animated.spring(translateY, { toValue: state.y, useNativeDriver: true, friction: 8 }),
      ]).start();
      callbacks.current.onZoomChange?.(value > 1.01);
    };
    const rebase = (event: GestureResponderEvent, dx: number, dy: number) => {
      state.touches = event.nativeEvent.touches.length;
      state.baseScale = state.scale;
      state.baseX = state.x;
      state.baseY = state.y;
      state.offsetDx = dx;
      state.offsetDy = dy;
      state.baseDistance = state.touches >= 2 ? distanceOf(event) : 0;
      if (state.touches >= 2) {
        const mid = midpointOf(event);
        state.baseMidX = mid.x - center.current.x;
        state.baseMidY = mid.y - center.current.y;
      }
    };

    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (event) => {
        rebase(event, 0, 0);
        state.start = Date.now();
        state.moved = false;
        state.pinched = false;
      },
      onPanResponderMove: (event, gesture) => {
        // Zmiana liczby palców — nowy punkt odniesienia, bez skoku zdjęcia.
        if (event.nativeEvent.touches.length !== state.touches) rebase(event, gesture.dx, gesture.dy);
        const dx = gesture.dx - state.offsetDx;
        const dy = gesture.dy - state.offsetDy;
        if (Math.abs(gesture.dx) > 6 || Math.abs(gesture.dy) > 6) state.moved = true;
        if (state.touches >= 2 && state.baseDistance > 0) {
          state.moved = true;
          state.pinched = true;
          const next = clamp(state.baseScale * (distanceOf(event) / state.baseDistance), 1, MAX_SCALE);
          const limit = bounds(next);
          // Punkt zdjęcia pod palcami na początku gestu zostaje pod palcami (także przy przesuwaniu dwoma palcami).
          const mid = midpointOf(event);
          const focusX = (state.baseMidX - state.baseX) / state.baseScale;
          const focusY = (state.baseMidY - state.baseY) / state.baseScale;
          state.scale = next;
          state.x = clamp(mid.x - center.current.x - next * focusX, -limit.x, limit.x);
          state.y = clamp(mid.y - center.current.y - next * focusY, -limit.y, limit.y);
          show();
          return;
        }
        if (state.scale > 1.01) {
          const limit = bounds(state.scale);
          state.x = clamp(state.baseX + dx, -limit.x, limit.x);
          state.y = clamp(state.baseY + dy, -limit.y, limit.y);
          show();
        } else if (callbacks.current.onSwipe && !state.pinched) {
          // Podgląd przesunięcia do następnego zdjęcia.
          translateX.setValue(dx);
        }
      },
      onPanResponderRelease: (event, gesture) => {
        const now = Date.now();
        if (!state.moved && now - state.start < 250) {
          if (now - state.lastTap < 300) {
            state.lastTap = 0;
            const focus = { x: event.nativeEvent.pageX - center.current.x, y: event.nativeEvent.pageY - center.current.y };
            if (state.scale > 1.01) animateTo(1);
            else animateTo(DOUBLE_TAP_SCALE, focus);
          } else {
            state.lastTap = now;
          }
          return;
        }
        if (state.scale <= 1.01) {
          const dx = gesture.dx - state.offsetDx;
          const dy = gesture.dy - state.offsetDy;
          const swipe = Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy);
          animateTo(1);
          if (swipe && !state.pinched) callbacks.current.onSwipe?.(dx < 0 ? 1 : -1);
          return;
        }
        callbacks.current.onZoomChange?.(true);
      },
      onPanResponderTerminate: () => {
        if (state.scale <= 1.01) animateTo(1);
      },
    });
  }, [scale, translateX, translateY]);

  return (
    <View ref={frame} onLayout={measure} style={[styles.frame, { width, height }]} {...responder.panHandlers}>
      <Animated.View style={{ width, height, transform: [{ translateX }, { translateY }, { scale }] }}>
        <Image source={{ uri }} style={{ width, height }} resizeMode="contain" />
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  frame: { overflow: 'hidden' },
});
