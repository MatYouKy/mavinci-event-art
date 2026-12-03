/*
 * Poradniki na stronie (/poradniki) — wspólne typy, limity i zamiana Markdownu na bezpieczny HTML (strona, podgląd w CRM).
 * Markdown w wersji prostej: `## nagłówek`, `### podnagłówek`, akapity, listy `- ` i `1. `, **pogrubienie**, *kursywa*,
 * [link](https://… albo /ścieżka). Inny HTML nie przechodzi — tekst jest zawsze escapowany.
 */

export type ArticleStatus = 'draft' | 'published';
export type ArticleItem = {
  id: string; slug: string; title: string; lead: string; body: string; coverUrl: string | null; coverAlt: string;
  citySlugs: string[]; status: ArticleStatus; publishedAt: string | null; updatedAt: string; createdByName: string | null;
};
export type ArticleCity = { slug: string; name: string; region: string };
export type ArticlesHome = { items: ArticleItem[]; cities: ArticleCity[]; aiEnabled: boolean };

export const ARTICLE_LIMITS = { title: 120, lead: 320, body: 60000, slug: 90, coverAlt: 200, cities: 12, topic: 600 } as const;

const escape = (value: string) => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function inline(value: string) {
  let html = escape(value);
  html = html.replace(/\[([^\]]+)\]\(((?:https:\/\/|\/)[^\s)]*)\)/g, (_, label: string, href: string) => {
    const external = href.startsWith('https://') && !href.startsWith('https://mavinci.pl');
    return `<a href="${href}"${external ? ' target="_blank" rel="noopener noreferrer"' : ''}>${label}</a>`;
  });
  html = html.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>').replace(/(^|[^*])\*([^*\s][^*]*)\*/g, '$1<em>$2</em>');
  return html;
}

/** Markdown poradnika → HTML (tylko znane znaczniki, tekst escapowany). */
export function renderArticleMarkdown(markdown: string): string {
  const out: string[] = [];
  let list: 'ul' | 'ol' | null = null;
  let paragraph: string[] = [];
  const flushParagraph = () => { if (paragraph.length) { out.push(`<p>${inline(paragraph.join(' '))}</p>`); paragraph = []; } };
  const closeList = () => { if (list) { out.push(`</${list}>`); list = null; } };
  for (const raw of markdown.replace(/\r\n?/g, '\n').split('\n')) {
    const line = raw.trim();
    const heading = /^(#{2,3})\s+(.+)$/.exec(line);
    const bullet = /^[-*]\s+(.+)$/.exec(line);
    const numbered = /^\d+[.)]\s+(.+)$/.exec(line);
    if (!line) { flushParagraph(); closeList(); continue; }
    if (heading) { flushParagraph(); closeList(); out.push(`<h${heading[1].length}>${inline(heading[2])}</h${heading[1].length}>`); continue; }
    if (bullet || numbered) {
      flushParagraph();
      const kind = bullet ? 'ul' : 'ol';
      if (list !== kind) { closeList(); out.push(`<${kind}>`); list = kind; }
      out.push(`<li>${inline((bullet || numbered)![1])}</li>`);
      continue;
    }
    closeList();
    paragraph.push(line);
  }
  flushParagraph();
  closeList();
  return out.join('\n');
}

/** Nagłówki `##` poradnika — spis treści i dane strukturalne. */
export const articleHeadings = (markdown: string) =>
  markdown.split('\n').map((line) => /^##\s+(.+)$/.exec(line.trim())?.[1]).filter((value): value is string => Boolean(value));

/** Szacowany czas czytania (min) — 200 słów na minutę. */
export const articleReadingMinutes = (markdown: string) => Math.max(1, Math.round(markdown.split(/\s+/).filter(Boolean).length / 200));
