import React, { useMemo, useRef, useState } from 'react';
import { Linking, StyleSheet, Text, View } from 'react-native';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';

import { borderRadius, colors, spacing, typography } from '../../theme';

/*
 * Treść wiadomości: dokument HTML z serwera CRM (`messagePreviewHtml` — bez skryptów, ramek i aktywnej treści, obrazy stopki,
 * białe tło jak w CRM) w WebView o wysokości treści (przewija się cały ekran wiadomości). Linki otwierają się poza aplikacją.
 * Bez HTML — zwykły tekst w kolorach aplikacji.
 *
 * Dopasowanie do szerokości telefonu (jak w aplikacjach pocztowych): własny `viewport` (bez `viewport` z wiadomości), zawijanie
 * długich słów i tekstu preformatowanego, obrazy nie szersze niż ekran, a gdy treść i tak jest szersza (newslettery i stopki
 * o stałej szerokości, np. 600 px) — cała wiadomość zmniejszona do szerokości ekranu. Nic nie jest ucinane z prawej.
 */

const VIEWPORT = '<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1" />';
const FIT_STYLE = `<style>
  html, body { min-height: 0 !important; height: auto !important; overflow-x: hidden !important; -webkit-text-size-adjust: 100%; }
  body { overflow-wrap: anywhere; word-break: break-word; }
  pre { white-space: pre-wrap !important; }
  img { max-width: 100% !important; height: auto !important; }
</style>`;

/** Dokument do telefonu: bez `viewport` z wiadomości, z własnym `viewport` i regułami zawijania (na końcu `<head>`). */
export function mobileMailDocument(html: string): string {
  const cleaned = html.replace(/<meta\b[^>]*\bname\s*=\s*["']?viewport["']?[^>]*>/gi, '');
  const extra = `${VIEWPORT}${FIT_STYLE}`;
  if (/<\/head>/i.test(cleaned)) return cleaned.replace(/<\/head>/i, `${extra}</head>`);
  if (/<html\b[^>]*>/i.test(cleaned)) return cleaned.replace(/<html\b[^>]*>/i, (root) => `${root}<head>${extra}</head>`);
  return `<!doctype html><html><head>${extra}</head><body>${cleaned}</body></html>`;
}

/**
 * Po wczytaniu: treść szersza niż ekran — zmniejszenie całego `body` (szerokość układu = szerokość treści, potem skala), potem
 * wysokość treści do aplikacji (znacznik na końcu treści, z uwzględnieniem skali). Ponownie po wczytaniu obrazów i obrocie.
 */
const FIT = `(function () {
  var scale = 1, timer = null;
  function marker() {
    var body = document.body, end = document.getElementById('mavinci-end');
    if (!end && body) { end = document.createElement('div'); end.id = 'mavinci-end'; end.style.cssText = 'clear:both;height:0;margin:0;padding:0;'; body.appendChild(end); }
    return end;
  }
  function post() {
    var body = document.body, end = marker();
    if (!body || !end) return;
    var padding = parseFloat(window.getComputedStyle(body).paddingBottom) || 0;
    var height = end.getBoundingClientRect().bottom + (window.scrollY || 0) + padding * scale;
    window.ReactNativeWebView.postMessage(String(Math.ceil(height)));
  }
  function fit() {
    var body = document.body, root = document.documentElement;
    if (!body) return;
    body.style.transform = ''; body.style.transformOrigin = ''; body.style.width = ''; scale = 1;
    var view = root.clientWidth || window.innerWidth;
    var wide = Math.max(body.scrollWidth, root.scrollWidth);
    if (view > 0 && wide > view + 1) {
      scale = Math.max(0.3, view / wide);
      body.style.width = (view / scale) + 'px';
      body.style.transformOrigin = '0 0';
      body.style.transform = 'scale(' + scale + ')';
    }
    post();
  }
  function later() { clearTimeout(timer); timer = setTimeout(fit, 120); }
  window.addEventListener('load', fit);
  window.addEventListener('resize', later);
  Array.prototype.forEach.call(document.images || [], function (image) { image.addEventListener('load', later); image.addEventListener('error', later); });
  if (window.ResizeObserver && document.body) new ResizeObserver(post).observe(document.body);
  fit(); setTimeout(fit, 600); setTimeout(fit, 2000);
})(); true;`;

/** `onOpenLink` — wiadomość podejrzana lub w Spamie: link (http/https) najpierw do potwierdzenia, bez niej — od razu w przeglądarce. */
export default function MailBody({ html, text, onOpenLink }: { html: string | null; text: string; onOpenLink?: (url: string) => void }) {
  const [height, setHeight] = useState(160);
  const loaded = useRef(false);
  const source = useMemo(() => (html ? { html: mobileMailDocument(html), baseUrl: '' } : null), [html]);

  if (!source) {
    return (
      <View style={styles.plain}>
        <Text style={styles.text} selectable>{text.trim() || 'Wiadomość nie zawiera treści.'}</Text>
      </View>
    );
  }

  const measured = (event: WebViewMessageEvent) => {
    const value = Number(event.nativeEvent.data);
    if (Number.isFinite(value) && value > 0) setHeight(Math.min(30000, Math.ceil(value) + 4));
  };

  return (
    <View style={[styles.frame, { height }]}>
      <WebView
        source={source}
        originWhitelist={['*']}
        style={styles.web}
        scrollEnabled={false}
        javaScriptEnabled
        injectedJavaScript={FIT}
        onMessage={measured}
        onLoadEnd={() => { loaded.current = true; }}
        setSupportMultipleWindows={false}
        // Linki z wiadomości — w przeglądarce telefonu (WebView pokazuje tylko treść wiadomości).
        onShouldStartLoadWithRequest={(request) => {
          const url = request.url || '';
          if (!loaded.current || url === 'about:blank' || url.startsWith('about:') || url.startsWith('data:')) return true;
          if (onOpenLink && /^https?:/i.test(url)) onOpenLink(url);
          else if (/^(https?:|mailto:|tel:)/i.test(url)) void Linking.openURL(url).catch(() => undefined);
          return false;
        }}
        accessibilityLabel="Treść wiadomości"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  frame: { borderRadius: borderRadius.lg, overflow: 'hidden', backgroundColor: '#ffffff' },
  web: { flex: 1, backgroundColor: '#ffffff' },
  plain: {
    padding: spacing.md, borderRadius: borderRadius.lg, borderWidth: 1, borderColor: colors.border.default,
    backgroundColor: colors.background.secondary,
  },
  text: { fontSize: typography.fontSizes.md, lineHeight: 24, color: colors.text.primary },
});
