'use client';

import { useEffect, useRef } from 'react';

/**
 * Cytat odpowiedzi albo przekazywana wiadomość w oknie treści (jak w Thunderbirdzie): edytowalny dokument pod stopką,
 * w ramce bez skryptów (`sandbox` bez `allow-scripts`) — style oryginału nie wpływają na CRM, a jego treść niczego nie
 * uruchamia. Wysokość dopasowuje się do treści (okno treści przewija się jako całość). `html` — wersja wyjściowa (zmiana
 * wczytuje ją od nowa), `onChange` — bieżąca wersja po edycji.
 */
export default function EmailQuoteFrame({ html, onChange, label }: { html: string; onChange?: (html: string) => void; label: string }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const changeRef = useRef(onChange);
  changeRef.current = onChange;

  useEffect(() => {
    const iframe = frame.current;
    const doc = iframe?.contentDocument;
    if (!iframe || !doc) return undefined;
    doc.open();
    doc.write(`<!doctype html><html><head><meta charset="utf-8"><meta name="color-scheme" content="light"><style>
      html, body { margin: 0; background: #ffffff; color: #1f2937; font-family: Arial, sans-serif; font-size: 13px; line-height: 1.5; }
      body { padding: 4px 16px 16px; outline: none; overflow-wrap: anywhere; }
      img { max-width: 100%; height: auto; }
      table { max-width: 100%; }
    </style></head><body contenteditable="true" spellcheck="false"></body></html>`);
    doc.close();
    doc.body.innerHTML = html;
    const resize = () => {
      iframe.style.height = `${Math.max(80, Math.ceil(doc.documentElement.scrollHeight))}px`;
    };
    const input = () => {
      changeRef.current?.(doc.body.innerHTML);
      resize();
    };
    doc.body.addEventListener('input', input);
    doc.querySelectorAll('img').forEach((image) => image.addEventListener('load', resize));
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(resize);
    observer?.observe(doc.body);
    resize();
    return () => {
      doc.body?.removeEventListener('input', input);
      observer?.disconnect();
    };
  }, [html]);

  return <iframe ref={frame} title={label} sandbox="allow-same-origin" className="block w-full border-0 bg-white" style={{ height: 120 }} />;
}
