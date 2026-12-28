/*
 * Social media (Marketing → „Social media”) — wspólne dla CRM, serwera Next i aplikacji mobilnej
 * (kopia: mobile/src/lib/socialShared.ts, pilnuje scripts/ci/check-shared-copies.mjs). Bez importów.
 * Formaty grafik, kanały, statusy, zgody klienta, kadry (prostokąt znormalizowany do zdjęcia 0…1) i hashtagi —
 * te same reguły co w bazie (migracje 20261119200000_marketing_social_media.sql, 20261119220000_social_media_publishing.sql,
 * 20261119230000_social_media_insights.sql, 20261120140000_social_graphic_styles.sql i 20261121120000_social_carousels.sql).
 * Statystyki: metryki, pory publikacji i formatowanie liczb (bez `Intl`). Style grafik i napis nad tytułem. Karuzele.
 * LinkedIn (`linkedin_page`, migracja 20261121140000_social_linkedin.sql). Relacje Instagram i Facebook (u505, migracja
 * 20261217170000_social_stories.sql): kanał `facebook_story`, klatki relacji (kolejne zdjęcia 9:16), styl „Samo zdjęcie”.
 */

export const SOCIAL_FORMATS = ['4:5', '1:1', '9:16', '1.91:1'] as const;
export type SocialFormat = (typeof SOCIAL_FORMATS)[number];

export const SOCIAL_FORMAT_INFO: Record<SocialFormat, { width: number; height: number; label: string; hint: string }> = {
  '4:5': { width: 1080, height: 1350, label: 'Post 4:5', hint: 'Instagram, Facebook i LinkedIn — najlepszy zasięg w feedzie' },
  '1:1': { width: 1080, height: 1080, label: 'Kwadrat 1:1', hint: 'Instagram, Facebook i LinkedIn' },
  '9:16': { width: 1080, height: 1920, label: 'Relacja 9:16', hint: 'Relacje — strefy bezpieczne u góry i u dołu' },
  '1.91:1': { width: 1200, height: 628, label: 'Poziomy 1,91:1', hint: 'Facebook i LinkedIn — post poziomy' },
};

export const isSocialFormat = (value: unknown): value is SocialFormat =>
  typeof value === 'string' && (SOCIAL_FORMATS as readonly string[]).includes(value);

/** Proporcja szerokość / wysokość formatu. */
export const formatAspect = (format: SocialFormat) => SOCIAL_FORMAT_INFO[format].width / SOCIAL_FORMAT_INFO[format].height;

/** Nazwa pliku bez dwukropka: „4x5”, „1x1”, „9x16”, „1.91x1”. */
export const formatSlug = (format: SocialFormat) => format.replace(':', 'x');

export const SOCIAL_CHANNELS = ['instagram_feed', 'instagram_story', 'facebook_feed', 'facebook_story', 'linkedin_page'] as const;
export type SocialChannel = (typeof SOCIAL_CHANNELS)[number];

export const isSocialChannel = (value: unknown): value is SocialChannel =>
  typeof value === 'string' && (SOCIAL_CHANNELS as readonly string[]).includes(value);

export const SOCIAL_CHANNEL_LABELS: Record<SocialChannel, string> = {
  instagram_feed: 'Instagram — post',
  instagram_story: 'Instagram — relacja',
  facebook_feed: 'Facebook — post',
  facebook_story: 'Facebook — relacja',
  linkedin_page: 'LinkedIn — post',
};

/** Formaty grafiki kanału w kolejności wyboru (pierwszy istniejący trafia do publikacji). */
export const SOCIAL_CHANNEL_FORMATS: Record<SocialChannel, SocialFormat[]> = {
  instagram_feed: ['4:5', '1:1'],
  instagram_story: ['9:16'],
  facebook_feed: ['1.91:1', '4:5', '1:1'],
  facebook_story: ['9:16'],
  linkedin_page: ['1.91:1', '4:5', '1:1'],
};

/** Kanały relacji (Instagram, Facebook): grafika 9:16, każda klatka (okładka i kolejne zdjęcia) to osobna relacja. */
export const SOCIAL_STORY_CHANNELS: readonly SocialChannel[] = ['instagram_story', 'facebook_story'];
export const isSocialStoryChannel = (channel: SocialChannel) => SOCIAL_STORY_CHANNELS.includes(channel);
/** Relacja — post wyłącznie z kanałami relacji (jak `private.social_post_is_story` w bazie). */
export const socialIsStory = (channels: readonly SocialChannel[]) => channels.length > 0 && channels.every(isSocialStoryChannel);

/** Kanały publikowane przez Meta (Facebook, Instagram); LinkedIn — osobna integracja marki. */
export const isMetaChannel = (channel: SocialChannel) => channel !== 'linkedin_page';
/** Platforma kanału (zgoda klienta, komentarze). */
export const socialChannelPlatform = (channel: SocialChannel): 'instagram' | 'facebook' | 'linkedin' =>
  channel.startsWith('instagram') ? 'instagram' : channel === 'linkedin_page' ? 'linkedin' : 'facebook';

/** Format grafiki, który trafi do kanału (z formatów posta ze zdjęciem) albo `null`. */
export function channelFormat(channel: SocialChannel, formats: SocialFormat[]): SocialFormat | null {
  return SOCIAL_CHANNEL_FORMATS[channel].find((format) => formats.includes(format)) || null;
}

/** Formaty proponowane dla kanałów nowego posta (feed i Facebook — 4:5, relacja — 9:16). */
export function defaultFormatsForChannels(channels: SocialChannel[]): SocialFormat[] {
  const formats = new Set<SocialFormat>();
  if (channels.includes('instagram_feed') || channels.includes('facebook_feed') || channels.includes('linkedin_page')) formats.add('4:5');
  if (channels.some(isSocialStoryChannel)) formats.add('9:16');
  if (!formats.size) formats.add('4:5');
  return SOCIAL_FORMATS.filter((format) => formats.has(format));
}

export const SOCIAL_POST_STATUSES = [
  'draft', 'in_review', 'changes_requested', 'approved', 'scheduled', 'publishing', 'failed', 'published', 'cancelled',
] as const;
export type SocialPostStatus = (typeof SOCIAL_POST_STATUSES)[number];

export const SOCIAL_POST_STATUS_LABELS: Record<SocialPostStatus, string> = {
  draft: 'Szkic',
  in_review: 'Do akceptacji',
  changes_requested: 'Do poprawy',
  approved: 'Zatwierdzony',
  scheduled: 'Zaplanowany',
  publishing: 'Publikowanie…',
  failed: 'Błąd publikacji',
  published: 'Opublikowany',
  cancelled: 'Anulowany',
};

/** Etykieta statusu (także nieznanego — np. ze starszej wersji aplikacji). */
export const socialPostStatusLabel = (status: string) =>
  (SOCIAL_POST_STATUS_LABELS as Record<string, string>)[status] || status;

/** Treść posta można zmieniać (opublikowany, anulowany i publikowany — nie; po części opublikowanych kanałów — tylko kopia). */
export const socialPostEditable = (status: SocialPostStatus) =>
  status !== 'published' && status !== 'cancelled' && status !== 'publishing';

export type SocialPostAction = 'submit' | 'approve' | 'request_changes' | 'reopen' | 'cancel' | 'schedule' | 'unschedule' | 'publish';

export const SOCIAL_POST_ACTION_LABELS: Record<SocialPostAction, string> = {
  submit: 'Wyślij do akceptacji',
  approve: 'Zatwierdź',
  request_changes: 'Do poprawy',
  reopen: 'Przywróć do szkicu',
  cancel: 'Anuluj post',
  schedule: 'Zaplanuj publikację',
  unschedule: 'Wstrzymaj publikację',
  publish: 'Oznacz jako opublikowany',
};

export const SOCIAL_POST_ACTION_SUCCESS: Record<SocialPostAction, string> = {
  submit: 'Wysłano post do akceptacji',
  approve: 'Post zatwierdzony',
  request_changes: 'Post wrócił do poprawy',
  reopen: 'Post jest znowu szkicem',
  cancel: 'Post anulowany',
  schedule: 'Publikacja zaplanowana',
  unschedule: 'Publikacja wstrzymana — post jest zatwierdzony',
  publish: 'Post oznaczony jako opublikowany',
};

/** Stan publikacji kanału w Meta. */
export const SOCIAL_PUBLICATION_STATUS_LABELS: Record<string, string> = {
  pending: 'Czeka',
  sending: 'Wysyłanie',
  published: 'Opublikowano',
  failed: 'Błąd',
};

export type SocialAccess = {
  view: boolean;
  create: boolean;
  consent: boolean;
  approve: boolean;
  publish: boolean;
  admin: boolean;
  employeeId: string | null;
};

export const NO_SOCIAL_ACCESS: SocialAccess = {
  view: false, create: false, consent: false, approve: false, publish: false, admin: false, employeeId: null,
};

/**
 * Akcje dostępne dla posta (te same reguły co `social_post_transition`; ostateczną decyzję podejmuje baza).
 * `partial` — część kanałów jest już opublikowana w Meta (wtedy bez cofania do szkicu, poprawek i anulowania).
 * „Opublikuj teraz” i „Ponów publikację” — `socialCanPublishNow`.
 */
export function socialPostActions(
  post: { status: SocialPostStatus; authorId: string | null; revision: number; approvedRevision: number | null },
  access: SocialAccess,
  options: { partial?: boolean } = {},
): SocialPostAction[] {
  const actions: SocialPostAction[] = [];
  const own = Boolean(access.employeeId && post.authorId === access.employeeId);
  const approvedVersion = post.approvedRevision === post.revision;
  const partial = options.partial === true;
  // Administrator zatwierdza własny post od razu ze szkicu — bez „Wyślij do akceptacji” (u519, docs/admin-own-actions.md).
  const selfApprove = own && access.admin && access.approve;
  if (access.create && (post.status === 'draft' || post.status === 'changes_requested')) actions.push(selfApprove ? 'approve' : 'submit');
  if (access.approve && post.status === 'in_review' && (!own || access.admin)) actions.push('approve');
  if (access.approve && !partial && ['in_review', 'approved', 'scheduled', 'failed'].includes(post.status)) actions.push('request_changes');
  if (access.publish && (post.status === 'approved' || post.status === 'failed') && approvedVersion) actions.push('schedule');
  if (access.publish && (post.status === 'scheduled' || post.status === 'failed')) actions.push('unschedule');
  if (access.publish && ['approved', 'scheduled', 'failed'].includes(post.status) && approvedVersion) actions.push('publish');
  if (access.create && !partial && ['changes_requested', 'approved', 'cancelled', 'in_review', 'scheduled', 'failed'].includes(post.status)) {
    actions.push('reopen');
  }
  if (access.create && !partial && !['published', 'cancelled', 'publishing'].includes(post.status)) actions.push('cancel');
  return actions;
}

/**
 * „Opublikuj relację” bez akceptacji (decyzja właściciela 17.12.2026): osoba z uprawnieniem „Publikacja”, relacja (tylko
 * kanały relacji), szkic, post do poprawy albo czekający na akceptację. Pozostali wysyłają relację do akceptacji — po
 * zatwierdzeniu relacja wychodzi od razu (albo w terminie ustawionym przez autora).
 */
export const socialCanPublishStory = (
  post: { status: SocialPostStatus; channels: readonly SocialChannel[] },
  access: SocialAccess,
) => access.publish && socialIsStory(post.channels) && ['draft', 'changes_requested', 'in_review'].includes(post.status);

/** „Opublikuj teraz” (zatwierdzony, zaplanowany) albo „Ponów publikację” (błąd) — publikujący, zatwierdzona wersja. */
export const socialCanPublishNow = (
  post: { status: SocialPostStatus; revision: number; approvedRevision: number | null },
  access: SocialAccess,
) => access.publish && ['approved', 'scheduled', 'failed'].includes(post.status) && post.approvedRevision === post.revision;

export const SOCIAL_CONSENT_STATUSES = ['inherit', 'unknown', 'requested', 'granted', 'denied', 'not_required'] as const;
export type SocialConsentStatus = (typeof SOCIAL_CONSENT_STATUSES)[number];
export type SocialConsentSource = 'asset' | 'event' | 'organization' | 'none';
export const SOCIAL_CONSENT_PLATFORMS = ['instagram', 'facebook', 'linkedin', 'website'] as const;
export type SocialConsentPlatform = (typeof SOCIAL_CONSENT_PLATFORMS)[number];

export const SOCIAL_CONSENT_LABELS: Record<SocialConsentStatus, string> = {
  inherit: 'Jak dla eventu i klienta',
  unknown: 'Nieustalona',
  requested: 'Czeka na odpowiedź klienta',
  granted: 'Jest zgoda',
  denied: 'Brak zgody',
  not_required: 'Niepotrzebna',
};

export const SOCIAL_CONSENT_SOURCE_LABELS: Record<SocialConsentSource, string> = {
  asset: 'ustawiona dla zdjęcia',
  event: 'z eventu',
  organization: 'z klienta',
  none: 'brak ustaleń',
};

export const SOCIAL_CONSENT_PLATFORM_LABELS: Record<SocialConsentPlatform, string> = {
  instagram: 'Instagram',
  facebook: 'Facebook',
  linkedin: 'LinkedIn',
  website: 'Strona WWW',
};

/** Platforma komentarza (skrzynka komentarzy): Facebook, Instagram albo LinkedIn. */
export type SocialCommentPlatform = 'facebook' | 'instagram' | 'linkedin';
export const socialCommentPlatform = (value: unknown): SocialCommentPlatform =>
  value === 'facebook' || value === 'linkedin' ? value : 'instagram';
export const SOCIAL_COMMENT_PLATFORM_LABELS: Record<SocialCommentPlatform, string> = {
  facebook: 'Facebook',
  instagram: 'Instagram',
  linkedin: 'LinkedIn',
};
/** Komunikat po opublikowaniu odpowiedzi marki. */
export const SOCIAL_REPLY_SUCCESS: Record<SocialCommentPlatform, string> = {
  facebook: 'Odpowiedź opublikowana na Facebooku',
  instagram: 'Odpowiedź opublikowana na Instagramie',
  linkedin: 'Odpowiedź opublikowana na LinkedInie',
};
/** Kto odpowiada (podpowiedź pola odpowiedzi). */
export const SOCIAL_REPLY_AUTHOR: Record<SocialCommentPlatform, string> = {
  facebook: 'strona marki',
  instagram: 'profil marki',
  linkedin: 'strona firmowa marki',
};

/** Zgoda pozwala na publikację (jak w bazie: „jest” albo „niepotrzebna”). */
export const socialConsentAllows = (status: string) => status === 'granted' || status === 'not_required';

export const SOCIAL_ASSET_STATUSES = ['uploading', 'proposed', 'ready', 'archived'] as const;
export type SocialAssetStatus = (typeof SOCIAL_ASSET_STATUSES)[number];
export const SOCIAL_ASSET_STATUS_LABELS: Record<SocialAssetStatus, string> = {
  uploading: 'Wgrywanie',
  proposed: 'Propozycja',
  ready: 'W bibliotece',
  archived: 'Archiwum',
};

export type SocialAssetSource = 'upload' | 'event_file' | 'portfolio' | 'camera' | 'mac' | 'material';
export const SOCIAL_ASSET_SOURCE_LABELS: Record<SocialAssetSource, string> = {
  upload: 'Z dysku',
  event_file: 'Z plików eventu',
  portfolio: 'Z realizacji na stronie',
  camera: 'Z telefonu',
  mac: 'Z Maca',
  material: 'Z Materiałów',
};

/** Limity jak w bazie. */
export const SOCIAL_LIMITS = {
  title: 160,
  caption: 2200,
  hashtags: 30,
  headline: 80,
  subline: 120,
  /** Zalecana długość tytułu na grafice (dłuższy tytuł jest zmniejszany, żeby zmieścił się w marginesach). */
  headlineRecommended: 30,
  sublineRecommended: 60,
  /** Napis nad tytułem (np. „Realizacja”, „Za kulisami”). */
  kicker: 40,
  kickerRecommended: 22,
  note: 1000,
  /** Odpowiedź na komentarz (Facebook i Instagram). */
  reply: 1000,
  uploadBytes: 40 * 1024 * 1024,
  /** Wideo do relacji (u506): MP4 / MOV do 100 MB, od 3 do 60 s (Instagram i Facebook). */
  videoBytes: 100 * 1024 * 1024,
  videoMinMs: 3_000,
  videoMaxMs: 60_000,
  /** Kolejne zdjęcia karuzeli (poza okładką) — Instagram przyjmuje najwyżej 10 zdjęć w poście. */
  slides: 9,
} as const;

/** Formaty z kolejnymi zdjęciami: karuzela (feed Instagram, Facebook, LinkedIn) i klatki relacji (9:16 — każda osobno). */
export const SOCIAL_SLIDE_FORMATS: SocialFormat[] = ['4:5', '1:1', '9:16', '1.91:1'];
export const isSocialSlideFormat = (format: SocialFormat) => SOCIAL_SLIDE_FORMATS.includes(format);

export const SOCIAL_UPLOAD_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
/** Wideo do relacji (u506) — film z telefonu (MOV) albo MP4. */
export const SOCIAL_VIDEO_TYPES = ['video/mp4', 'video/quicktime'] as const;
export const isSocialVideoType = (mime: string | null | undefined) =>
  (SOCIAL_VIDEO_TYPES as readonly string[]).includes(String(mime || '').toLowerCase());

/** Długość wideo: „0:45”, „1:05”. */
export function socialVideoDuration(ms: number | null | undefined) {
  const seconds = Math.max(0, Math.round((Number(ms) || 0) / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

/** Wideo pasuje do relacji (3–60 s); `null` — w porządku, inaczej powód. */
export function socialStoryVideoProblem(ms: number | null | undefined): string | null {
  const value = Number(ms) || 0;
  if (value < SOCIAL_LIMITS.videoMinMs) return 'Wideo w relacji musi mieć co najmniej 3 s.';
  if (value > SOCIAL_LIMITS.videoMaxMs) {
    return `Wideo w relacji może mieć najwyżej 60 s (ten film: ${(value / 1000).toFixed(1).replace('.', ',')} s) — przytnij go w telefonie i dodaj ponownie.`;
  }
  return null;
}

// Napisy na relacji (u508) ------------------------------------------------------------------------------------------------

/**
 * Tło napisu: brak, pasek w kolorze napisu (tekst w kontrastowym kolorze — jak w Instagramie), cień pod tekstem albo gradient
 * (u509) — pas przez całą szerokość grafiki w kolorze przyciemnienia marki, miękko zanikający w górę i w dół.
 */
export type SocialStoryTextBackground = 'none' | 'box' | 'shadow' | 'gradient';
/** Font napisu z księgi znaku: tytułowy albo podpisu. */
export type SocialStoryTextFont = 'title' | 'caption';
/**
 * Napis na grafice relacji (9:16): środek (`x`, `y`) w ułamkach szerokości i wysokości grafiki, wielkość w px przy szerokości
 * 1080 px, kolor `#rrggbb`. Kilka linii — znak nowej linii; szerokość najwyżej 88% grafiki (dłuższy tekst się zawija).
 * Logo (u509): `logo` — logo z księgi znaku marki (identyfikator) zamiast tekstu; `size` — wysokość logo, `color` — kolor
 * tła „box”.
 */
export type SocialStoryText = {
  id: string;
  text: string;
  x: number;
  y: number;
  size: number;
  color: string;
  background: SocialStoryTextBackground;
  font: SocialStoryTextFont;
  logo?: string;
};

export const SOCIAL_STORY_TEXT_LIMITS = {
  count: 6, length: 140, lines: 4, minSize: 28, maxSize: 200, defaultSize: 76, step: 8,
  logoMinSize: 32, logoMaxSize: 640, logoDefaultSize: 160, logoStep: 16,
} as const;
/** Kolory napisów (jak paleta w Instagramie: biały, czarny, złoty marki i kilka wyrazistych). */
export const SOCIAL_STORY_TEXT_COLORS = ['#ffffff', '#111111', '#d3bb73', '#ffd60a', '#ff453a', '#ff2d92', '#0a84ff', '#30d158'] as const;
export const SOCIAL_STORY_TEXT_BACKGROUNDS: Record<SocialStoryTextBackground, string> = { none: 'Bez tła', box: 'Tło', shadow: 'Cień', gradient: 'Gradient' };
export const SOCIAL_STORY_TEXT_FONTS: Record<SocialStoryTextFont, string> = { title: 'Tytuł', caption: 'Podpis' };

const storyTextNumber = (value: unknown, fallback: number, min: number, max: number) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? Math.min(max, Math.max(min, parsed)) : fallback;
};

/**
 * Napisy z żądania albo bazy: najwyżej 6, tekst do 140 znaków i 4 linii, położenie w kadrze, wielkość, kolor z `#rrggbb`;
 * logo (u509) — identyfikator logo z księgi znaku i wysokość (napis bez tekstu).
 */
export function normalizeSocialStoryTexts(value: unknown): SocialStoryText[] {
  if (!Array.isArray(value)) return [];
  const result: SocialStoryText[] = [];
  for (const item of value) {
    if (!item || typeof item !== 'object' || result.length >= SOCIAL_STORY_TEXT_LIMITS.count) continue;
    const row = item as Record<string, unknown>;
    const logo = typeof row.logo === 'string' && /^[0-9a-f-]{36}$/i.test(row.logo) ? row.logo.toLowerCase() : null;
    const lines = String(row.text ?? '').replace(/\r\n?/g, '\n').split('\n').map((line) => line.replace(/\s+/g, ' ').trim());
    const text = logo ? '' : lines.filter((line, index) => line || (index > 0 && index < lines.length - 1)).slice(0, SOCIAL_STORY_TEXT_LIMITS.lines)
      .join('\n').trim().slice(0, SOCIAL_STORY_TEXT_LIMITS.length);
    if (!text && !logo) continue;
    const color = String(row.color ?? '').toLowerCase();
    const id = String(row.id ?? '').replace(/[^a-z0-9-]/gi, '').slice(0, 40) || `t${result.length + 1}`;
    const size = logo
      ? storyTextNumber(row.size, SOCIAL_STORY_TEXT_LIMITS.logoDefaultSize, SOCIAL_STORY_TEXT_LIMITS.logoMinSize, SOCIAL_STORY_TEXT_LIMITS.logoMaxSize)
      : storyTextNumber(row.size, SOCIAL_STORY_TEXT_LIMITS.defaultSize, SOCIAL_STORY_TEXT_LIMITS.minSize, SOCIAL_STORY_TEXT_LIMITS.maxSize);
    result.push({
      id: result.some((entry) => entry.id === id) ? `${id}-${result.length + 1}` : id,
      text,
      x: Math.round(storyTextNumber(row.x, 0.5, 0, 1) * 10000) / 10000,
      y: Math.round(storyTextNumber(row.y, 0.5, 0, 1) * 10000) / 10000,
      size: Math.round(size),
      color: /^#[0-9a-f]{6}$/.test(color) ? color : '#ffffff',
      background: row.background === 'box' || row.background === 'shadow' || row.background === 'gradient' ? row.background : 'none',
      font: row.font === 'caption' ? 'caption' : 'title',
      ...(logo ? { logo } : {}),
    });
  }
  return result;
}

/** Kolor tekstu na tle w kolorze napisu: czarny na jasnym, biały na ciemnym. */
export function socialStoryTextContrast(color: string): string {
  const hex = /^#[0-9a-f]{6}$/i.test(color) ? color.slice(1) : 'ffffff';
  const [r, g, b] = [0, 2, 4].map((at) => parseInt(hex.slice(at, at + 2), 16) / 255);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.6 ? '#111111' : '#ffffff';
}

/** Nowy napis na środku kadru (biały, font tytułowy, cień — czytelny na każdym zdjęciu). */
export function newSocialStoryText(existing: SocialStoryText[], text = 'Napis'): SocialStoryText {
  let index = existing.length + 1;
  while (existing.some((item) => item.id === `t${index}`)) index += 1;
  return { id: `t${index}`, text, x: 0.5, y: 0.5 + Math.min(0.3, existing.length * 0.08), size: SOCIAL_STORY_TEXT_LIMITS.defaultSize, color: '#ffffff', background: 'shadow', font: 'title' };
}

/** Nowe logo z księgi znaku (u509) — u góry grafiki, poniżej strefy zasłanianej przez Instagram. */
export function newSocialStoryLogo(existing: SocialStoryText[], logo: string): SocialStoryText {
  let index = existing.length + 1;
  while (existing.some((item) => item.id === `t${index}`)) index += 1;
  return {
    id: `t${index}`, text: '', x: 0.5, y: 0.2, size: SOCIAL_STORY_TEXT_LIMITS.logoDefaultSize, color: '#ffffff', background: 'none', font: 'title',
    logo: logo.toLowerCase(),
  };
}

/** Logo z księgi znaku do napisów relacji (u509): identyfikator, nazwa, wariant, adres pliku i proporcje (szerokość / wysokość). */
export type SocialStoryLogoOption = { id: string; label: string; variant: string; src: string; aspect: number | null };

// Kadry ------------------------------------------------------------------------------------------------------------------

export type SocialCrop = { x: number; y: number; w: number; h: number };
export type SocialCrops = Partial<Record<SocialFormat, SocialCrop>>;

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const round = (value: number) => Math.round(value * 10000) / 10000;

export function isSocialCrop(value: unknown): value is SocialCrop {
  if (!value || typeof value !== 'object') return false;
  const crop = value as Record<string, unknown>;
  return ['x', 'y', 'w', 'h'].every((key) => typeof crop[key] === 'number' && Number.isFinite(crop[key] as number))
    && (crop.x as number) >= 0 && (crop.y as number) >= 0 && (crop.w as number) > 0.01 && (crop.h as number) > 0.01
    && (crop.x as number) + (crop.w as number) <= 1.0001 && (crop.y as number) + (crop.h as number) <= 1.0001;
}

/** Największy kadr formatu pośrodku zdjęcia. */
export function centerCrop(imageWidth: number, imageHeight: number, format: SocialFormat): SocialCrop {
  const aspect = formatAspect(format);
  const imageAspect = imageWidth / imageHeight;
  if (imageAspect > aspect) {
    const w = aspect / imageAspect;
    return { x: round((1 - w) / 2), y: 0, w: round(w), h: 1 };
  }
  const h = imageAspect / aspect;
  return { x: 0, y: round((1 - h) / 2), w: 1, h: round(h) };
}

/**
 * Kadr dopasowany do proporcji formatu i granic zdjęcia: zachowuje środek i szerokość (o ile się mieści),
 * najmniejszy kadr — 8% szerokości zdjęcia.
 */
export function fitCrop(crop: SocialCrop, imageWidth: number, imageHeight: number, format: SocialFormat): SocialCrop {
  const aspect = formatAspect(format);
  const centerX = crop.x + crop.w / 2;
  const centerY = crop.y + crop.h / 2;
  let widthPx = clamp(crop.w, 0.08, 1) * imageWidth;
  let heightPx = widthPx / aspect;
  if (heightPx > imageHeight) {
    heightPx = imageHeight;
    widthPx = heightPx * aspect;
  }
  if (widthPx > imageWidth) {
    widthPx = imageWidth;
    heightPx = widthPx / aspect;
  }
  const w = widthPx / imageWidth;
  const h = heightPx / imageHeight;
  return {
    x: round(clamp(centerX - w / 2, 0, 1 - w)),
    y: round(clamp(centerY - h / 2, 0, 1 - h)),
    w: round(w),
    h: round(h),
  };
}

/** Przesunięcie kadru o (dx, dy) w ułamkach zdjęcia. */
export const moveCrop = (crop: SocialCrop, dx: number, dy: number): SocialCrop => ({
  ...crop,
  x: round(clamp(crop.x + dx, 0, 1 - crop.w)),
  y: round(clamp(crop.y + dy, 0, 1 - crop.h)),
});

/** Powiększenie (factor < 1 — przybliżenie) wokół środka kadru, w granicach zdjęcia. */
export function zoomCrop(crop: SocialCrop, factor: number, imageWidth: number, imageHeight: number, format: SocialFormat): SocialCrop {
  return fitCrop({ ...crop, w: crop.w * factor, h: crop.h * factor, x: crop.x + (crop.w - crop.w * factor) / 2, y: crop.y + (crop.h - crop.h * factor) / 2 },
    imageWidth, imageHeight, format);
}

/** Kadr wariantu: własny, propozycja zdjęcia albo środek. */
export function effectiveCrop(
  own: SocialCrop | null | undefined,
  proposals: SocialCrops | null | undefined,
  imageWidth: number,
  imageHeight: number,
  format: SocialFormat,
): SocialCrop {
  if (own && isSocialCrop(own)) return own;
  const proposal = proposals?.[format];
  if (proposal && isSocialCrop(proposal)) return proposal;
  return centerCrop(imageWidth, imageHeight, format);
}

// Tekst ------------------------------------------------------------------------------------------------------------------

/** Hashtagi jak w bazie: „#” na początku, bez spacji i interpunkcji, bez powtórzeń, w kolejności wpisania. */
export function normalizeHashtags(input: string | readonly string[] | null | undefined): string[] {
  const raw = typeof input === 'string' ? input.split(/[\s,;]+/) : Array.from(input || []);
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of raw) {
    const tag = `#${String(item || '').replace(/[\]\[\s#.,;:!?"'()<>{}/\\|]+/g, '')}`;
    if (tag === '#' || seen.has(tag.toLocaleLowerCase('pl'))) continue;
    seen.add(tag.toLocaleLowerCase('pl'));
    result.push(tag);
  }
  return result;
}

/** Tekst do publikacji: opis i hashtagi (oddzielone pustą linią). */
export function socialPublicationText(caption: string, hashtags: readonly string[]): string {
  const body = caption.trim();
  const tags = hashtags.join(' ').trim();
  return body && tags ? `${body}\n\n${tags}` : body || tags;
}

/** Tytuł i podpis na grafice — wersaliki jak w szablonie marki. */
export const socialGraphicText = (value: string) => value.trim().replace(/\s+/g, ' ').toLocaleUpperCase('pl-PL');

// Asystent AI (opisy i hashtagi) ----------------------------------------------------------------------------------------------

/** Cel posta — podpowiada asystentowi AI, o czym pisać. */
export const SOCIAL_AI_GOALS = {
  realization: 'Realizacja',
  backstage: 'Za kulisami',
  announcement: 'Zapowiedź',
  offer: 'Oferta i usługi',
  team: 'Zespół i sprzęt',
  inspiration: 'Inspiracja',
} as const;
export type SocialAiGoal = keyof typeof SOCIAL_AI_GOALS;

export const SOCIAL_AI_TONES = {
  elegant: 'Elegancki',
  warm: 'Ciepły',
  factual: 'Rzeczowy',
  energetic: 'Energiczny',
} as const;
export type SocialAiTone = keyof typeof SOCIAL_AI_TONES;

export const SOCIAL_AI_LENGTHS = {
  short: 'Krótki',
  medium: 'Średni',
  long: 'Dłuższy',
} as const;
export type SocialAiLength = keyof typeof SOCIAL_AI_LENGTHS;

/** Szybkie poprawki opisu (asystent przepisuje bieżący opis). */
export const SOCIAL_AI_REWRITES = {
  shorter: 'Krócej',
  elegant: 'Bardziej elegancko',
  cta: 'Dodaj zaproszenie do kontaktu',
  story: 'Jak krótka historia',
  fix: 'Popraw język',
  english: 'Po angielsku',
} as const;
export type SocialAiRewrite = keyof typeof SOCIAL_AI_REWRITES;

export type SocialAiMode = 'write' | 'rewrite' | 'hashtags';

/** Grupy podpowiedzi hashtagów: marka, branża, lokalne, temat posta. */
export const SOCIAL_AI_HASHTAG_GROUPS = {
  brand: 'Marka',
  industry: 'Branża',
  local: 'Lokalne',
  topic: 'Temat posta',
} as const;
export type SocialAiHashtagGroupKey = keyof typeof SOCIAL_AI_HASHTAG_GROUPS;
export type SocialAiHashtagGroup = { key: SocialAiHashtagGroupKey; label: string; tags: string[] };

/** Zalecana liczba hashtagów w poście (Instagram pozwala na 30, najlepiej działa kilka trafnych). */
export const SOCIAL_HASHTAGS_RECOMMENDED = { min: 3, max: 12 } as const;

const isKey = <T extends Record<string, string>>(map: T) => (value: unknown): value is keyof T & string =>
  typeof value === 'string' && Object.prototype.hasOwnProperty.call(map, value);
export const isSocialAiGoal = isKey(SOCIAL_AI_GOALS);
export const isSocialAiTone = isKey(SOCIAL_AI_TONES);
export const isSocialAiLength = isKey(SOCIAL_AI_LENGTHS);
export const isSocialAiRewrite = isKey(SOCIAL_AI_REWRITES);

/** Przełącza hashtag w liście (dodaje na końcu albo usuwa) — bez względu na wielkość liter. */
export function toggleHashtag(current: readonly string[], tag: string): string[] {
  const [normalized] = normalizeHashtags([tag]);
  if (!normalized) return [...current];
  const key = normalized.toLocaleLowerCase('pl');
  return current.some((item) => item.toLocaleLowerCase('pl') === key)
    ? current.filter((item) => item.toLocaleLowerCase('pl') !== key)
    : [...current, normalized];
}

// Style grafik -----------------------------------------------------------------------------------------------------------

/**
 * Style grafiki posta — ten sam HTML na serwerze (render), w podglądzie na żywo CRM i w warstwie podglądu Maca.
 * Logo, kolory i fonty zawsze z szablonu marki (księga znaku); styl zmienia tylko układ, ramki, maski i cienie.
 * Zdjęcie zawsze wypełnia całą grafikę pod pozostałymi warstwami (passe-partout i kinowe pasy je zasłaniają).
 */
export const SOCIAL_GRAPHIC_STYLES = {
  classic: 'Klasyczny',
  frame: 'Rama',
  mat: 'Passe-partout',
  cinema: 'Kino',
  vignette: 'Winieta',
  cover: 'Okładka',
  photo: 'Samo zdjęcie',
} as const;
export type SocialGraphicStyle = keyof typeof SOCIAL_GRAPHIC_STYLES;
export const SOCIAL_GRAPHIC_STYLE_LIST = Object.keys(SOCIAL_GRAPHIC_STYLES) as SocialGraphicStyle[];

export const SOCIAL_GRAPHIC_STYLE_HINTS: Record<SocialGraphicStyle, string> = {
  classic: 'Zdjęcie na całej grafice, przyciemniona góra i dół, logo u góry, tytuł i podpis na dole.',
  frame: 'Jak klasyczny, z cienką ramką w kolorze akcentu i miękkim cieniem przy krawędziach.',
  mat: 'Zdjęcie w passe-partout w kolorze marki z linią akcentu; tytuł i podpis na pasie pod zdjęciem.',
  cinema: 'Kinowe pasy u góry i u dołu: logo na górnym pasie, tytuł i podpis na dolnym.',
  vignette: 'Ciemna winieta wokół kadru — mocniejszy nastrój i uwaga na środku zdjęcia.',
  cover: 'Układ okładki: logo w rogu, duży tytuł wyrównany do lewej.',
  photo: 'Zdjęcie bez logo i napisów — relacja „na żywo” z eventu.',
};

/** Podpowiedzi napisu nad tytułem (wpisać można dowolny). */
export const SOCIAL_KICKER_SUGGESTIONS = ['Realizacja', 'Za kulisami', 'Zapowiedź', 'Case study', 'Nowość'] as const;

export const isSocialGraphicStyle = isKey(SOCIAL_GRAPHIC_STYLES);

/** Termin w kalendarzu: „pt 21.11, 18:30” (strefa Warszawa). */
export function socialDateLabel(value: string | null | undefined): string {
  if (!value) return 'Bez terminu';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Bez terminu';
  return date.toLocaleString('pl-PL', {
    timeZone: 'Europe/Warsaw', weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit',
  });
}

// Statystyki (Etap 3) ------------------------------------------------------------------------------------------------------

/** Metryki opublikowanych postów (stan narastająco od publikacji). Klucze w bazie: snake_case (`profile_visits`). */
export const SOCIAL_METRICS = [
  'views', 'reach', 'interactions', 'saves', 'profileVisits', 'shares', 'likes', 'comments', 'follows', 'clicks', 'replies',
] as const;
export type SocialMetricKey = (typeof SOCIAL_METRICS)[number];
export type SocialMetricValues = Partial<Record<SocialMetricKey, number>>;

export const SOCIAL_METRIC_LABELS: Record<SocialMetricKey, string> = {
  views: 'Wyświetlenia',
  reach: 'Zasięg',
  interactions: 'Interakcje',
  saves: 'Zapisania',
  profileVisits: 'Wejścia na profil',
  shares: 'Udostępnienia',
  likes: 'Polubienia i reakcje',
  comments: 'Komentarze',
  follows: 'Nowi obserwujący',
  clicks: 'Kliknięcia',
  replies: 'Odpowiedzi na relację',
};

export const SOCIAL_METRIC_HINTS: Record<SocialMetricKey, string> = {
  views: 'Ile razy treść została wyświetlona (z powtórzeniami).',
  reach: 'Liczba osób (kont), które zobaczyły treść — na Facebooku: unikalne wyświetlenia.',
  interactions: 'Polubienia, komentarze, zapisania i udostępnienia razem.',
  saves: 'Ile osób zapisało post na Instagramie.',
  profileVisits: 'Wejścia na profil Instagram z tego posta lub relacji.',
  shares: 'Udostępnienia posta.',
  likes: 'Polubienia (Instagram) i reakcje (Facebook).',
  comments: 'Komentarze pod postem.',
  follows: 'Konta, które zaczęły obserwować profil po tym poście.',
  clicks: 'Kliknięcia w post na Facebooku.',
  replies: 'Odpowiedzi na relację Instagram.',
};

/** Kafelki podsumowania (web, Mac, telefon). */
export const SOCIAL_KPI_METRICS: SocialMetricKey[] = ['views', 'reach', 'interactions', 'saves', 'profileVisits'];

export const SOCIAL_METRIC_COLUMNS: Record<SocialMetricKey, string> = {
  views: 'views', reach: 'reach', interactions: 'interactions', saves: 'saves', profileVisits: 'profile_visits', shares: 'shares',
  likes: 'likes', comments: 'comments', follows: 'follows', clicks: 'clicks', replies: 'replies',
};

/** Metryki z wiersza bazy (`social_publications.metrics` / `social_post_metrics_daily`) — tylko liczby ≥ 0. */
export function socialMetricsFromRow(row: Record<string, unknown> | null | undefined): SocialMetricValues {
  const result: SocialMetricValues = {};
  if (!row) return result;
  for (const key of SOCIAL_METRICS) {
    const value = Number(row[SOCIAL_METRIC_COLUMNS[key]]);
    if (row[SOCIAL_METRIC_COLUMNS[key]] != null && Number.isFinite(value) && value >= 0) result[key] = value;
  }
  return result;
}

/** Wskaźnik zaangażowania: interakcje / zasięg (gdy brak zasięgu — / wyświetlenia); `null` — brak danych. */
export function socialEngagementRate(metrics: SocialMetricValues): number | null {
  const base = metrics.reach && metrics.reach > 0 ? metrics.reach : metrics.views && metrics.views > 0 ? metrics.views : 0;
  return base > 0 && metrics.interactions != null ? metrics.interactions / base : null;
}

/** Pory publikacji (godziny w strefie Warszawa) do „Najlepszych godzin”. */
export const SOCIAL_TIME_BANDS = [
  { id: 'night', from: 0, to: 6, label: '0–6' },
  { id: 'morning', from: 6, to: 9, label: '6–9' },
  { id: 'forenoon', from: 9, to: 12, label: '9–12' },
  { id: 'noon', from: 12, to: 15, label: '12–15' },
  { id: 'afternoon', from: 15, to: 18, label: '15–18' },
  { id: 'evening', from: 18, to: 21, label: '18–21' },
  { id: 'late', from: 21, to: 24, label: '21–24' },
] as const;

export const socialTimeBand = (hour: number) =>
  Math.max(0, SOCIAL_TIME_BANDS.findIndex((band) => hour >= band.from && hour < band.to));

/** Dni tygodnia od poniedziałku (0 = poniedziałek). */
export const SOCIAL_WEEKDAYS = ['poniedziałek', 'wtorek', 'środa', 'czwartek', 'piątek', 'sobota', 'niedziela'] as const;
export const SOCIAL_WEEKDAYS_SHORT = ['pon', 'wt', 'śr', 'czw', 'pt', 'sob', 'nd'] as const;

export const socialSlotLabel = (weekday: number, band: number) =>
  `${SOCIAL_WEEKDAYS[weekday] || ''} ${SOCIAL_TIME_BANDS[band]?.label || ''}`.trim();

/** Najmniej opublikowanych postów z wynikami, by pokazać najlepsze pory (i najmniej postów w jednej porze). */
export const SOCIAL_BEST_TIMES_MIN_SAMPLE = 5;
export const SOCIAL_BEST_TIMES_MIN_POSTS = 2;

/** Zakresy statystyk (dni). */
export const SOCIAL_STATS_RANGES = [7, 28, 90] as const;

/** Liczba: „1 234”, „12,3 tys.”, „1,2 mln”; brak danych — „—”. */
export function formatSocialNumber(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return '—';
  const abs = Math.abs(value);
  const sign = value < 0 ? '−' : '';
  if (abs >= 1_000_000) return `${sign}${(abs / 1_000_000).toFixed(1).replace('.', ',')} mln`;
  if (abs >= 10_000) return `${sign}${(abs / 1000).toFixed(1).replace('.', ',')} tys.`;
  return `${sign}${String(Math.round(abs)).replace(/\B(?=(\d{3})+(?!\d))/g, '\u00a0')}`;
}

/** Odsetek: „4,2%”. */
export const formatSocialPercent = (value: number | null | undefined) =>
  value == null || !Number.isFinite(value) ? '—' : `${(value * 100).toFixed(1).replace('.', ',')}%`;

/** Zmiana wobec poprzedniego okresu: „+12%”, „−5%”, „nowe” (poprzednio 0), `null` — brak porównania. */
export function socialChangeLabel(current: number | null | undefined, previous: number | null | undefined): string | null {
  if (current == null || previous == null) return null;
  if (previous === 0) return current > 0 ? 'nowe' : null;
  const change = Math.round(((current - previous) / previous) * 100);
  return change === 0 ? '0%' : change > 0 ? `+${change}%` : `−${Math.abs(change)}%`;
}

/** Okres raportu z dat „RRRR-MM-DD”: „10–16.11.2026”, „27.10–02.11.2026”, „29.12.2025–04.01.2026”. */
export function socialPeriodLabel(start: string, end: string): string {
  const a = /^(\d{4})-(\d{2})-(\d{2})/.exec(start || '');
  const b = /^(\d{4})-(\d{2})-(\d{2})/.exec(end || '');
  if (!a || !b) return [start, end].filter(Boolean).join(' – ');
  if (a[1] !== b[1]) return `${a[3]}.${a[2]}.${a[1]}–${b[3]}.${b[2]}.${b[1]}`;
  if (a[2] !== b[2]) return `${a[3]}.${a[2]}–${b[3]}.${b[2]}.${b[1]}`;
  return `${a[3]}–${b[3]}.${b[2]}.${b[1]}`;
}

/** Odmiana: 1 post, 2 posty, 5 postów. */
export function socialPlural(count: number, one: string, few: string, many: string): string {
  const n = Math.abs(Math.trunc(count));
  if (n === 1) return one;
  return n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? few : many;
}

export const SOCIAL_RECOMMENDATION_PRIORITY_LABELS: Record<string, string> = { high: 'Wysoki', medium: 'Średni', low: 'Niski' };

// Zainteresowanie marką ------------------------------------------------------------------------------------------------------

/*
 * Statystyki → „Zainteresowanie marką” (migracja 20261130130000_brand_interest.sql): jak często ktoś szuka marki z nazwy
 * i wchodzi na jej profile — wyłącznie liczby (Google i Meta nie podają, kto szukał ani kto odwiedził profil).
 *  - Google: ile razy strona marki pokazała się w wynikach na frazy z nazwą (praktycznie liczba wyszukiwań nazwy)
 *    i ile było kliknięć — Search Console, frazy marki z ustawień albo z nazwy i adresu strony marki,
 *  - Facebook: wyświetlenia strony (`page_views_total`),
 *  - Instagram: wejścia na profil konta (`profile_views`); gdy Meta ich nie podaje — wejścia z postów opublikowanych z CRM.
 */

export const SOCIAL_BRAND_CHANNELS = ['google', 'facebook', 'instagram'] as const;
export type SocialBrandChannel = (typeof SOCIAL_BRAND_CHANNELS)[number];

export const SOCIAL_BRAND_LABELS: Record<SocialBrandChannel, string> = {
  google: 'Wyszukiwania nazwy w Google',
  facebook: 'Wejścia na stronę Facebook',
  instagram: 'Wejścia na profil Instagram',
};

export const SOCIAL_BRAND_SHORT_LABELS: Record<SocialBrandChannel, string> = { google: 'Google', facebook: 'Facebook', instagram: 'Instagram' };

export const SOCIAL_BRAND_HINTS: Record<SocialBrandChannel, string> = {
  google: 'Ile razy nasza strona pokazała się w Google na frazy z nazwą marki — praktycznie tyle, ile razy ktoś wpisał naszą nazwę. Google podaje dane z 1–3-dniowym opóźnieniem i pomija bardzo rzadkie frazy.',
  facebook: 'Ile razy ktoś otworzył stronę marki na Facebooku (zalogowani i niezalogowani). Meta nie podaje, kto to był.',
  instagram: 'Ile razy ktoś wszedł na profil marki na Instagramie. Meta nie podaje, kto to był.',
};

export const SOCIAL_BRAND_INSTAGRAM_POSTS_HINT = 'Wejścia na profil z postów opublikowanych z CRM — Meta nie podaje wejść na profil całego konta.';

/** Kolory serii wykresu (paleta wykresów CRM). */
export const SOCIAL_BRAND_COLORS: Record<SocialBrandChannel, string> = { google: '#d3bb73', facebook: '#93c5fd', instagram: '#fda4af' };

export type SocialBrandStatus = 'ok' | 'pending' | 'unavailable' | 'error' | 'not_connected';

export const SOCIAL_BRAND_STATUS_LABELS: Record<SocialBrandStatus, string> = {
  ok: 'Pobrane', pending: 'Czeka na pobranie', unavailable: 'Niedostępne', error: 'Błąd pobrania', not_connected: 'Niepołączone',
};

export type SocialBrandChannelState = {
  status: SocialBrandStatus;
  message: string | null;
  /** Ostatnie udane pobranie. */
  syncedAt: string | null;
  /** Ostatnia próba pobrania. */
  checkedAt: string | null;
};

/** `null` — kanał bez danych (niepołączony albo Meta / Google nie podaje), 0 — dane są, ale zero. */
export type SocialBrandValues = { google: number | null; googleClicks: number | null; facebook: number | null; instagram: number | null };
export type SocialBrandDay = SocialBrandValues & { date: string };
export type SocialBrandQuery = { query: string; searches: number; clicks: number };

export type SocialBrandInterest = {
  /** Frazy liczone w Google (zapisane albo domyślne). */
  terms: string[];
  /** Frazy domyślne — z nazwy i adresu strony marki. */
  defaultTerms: boolean;
  canEditTerms: boolean;
  canRefresh: boolean;
  range: { from: string; to: string; previousFrom: string; previousTo: string };
  totals: SocialBrandValues;
  previous: SocialBrandValues;
  days: SocialBrandDay[];
  queries: SocialBrandQuery[];
  channels: Record<SocialBrandChannel, SocialBrandChannelState>;
  /** Instagram: wejścia na profil konta (`account`) albo z postów opublikowanych z CRM (`posts`). */
  instagramSource: 'account' | 'posts' | null;
};

export const SOCIAL_BRAND_TERMS_LIMITS = { count: 10, min: 2, max: 60 } as const;

const BRAND_TERM_PATTERN = /^[a-z0-9à-öø-ÿąćęłńśźż][a-z0-9à-öø-ÿąćęłńśźż &.'+-]*$/;
const BRAND_TERM_STRIP = /[^a-z0-9à-öø-ÿąćęłńśźż &.'+-]+/g;
const BRAND_LEGAL_SUFFIX = /(?:\s|,)+(?:sp\.?\s*z\s*o\.?\s*o\.?|sp\.?\s*j\.?|sp\.?\s*k\.?|sp\.?\s*p\.?|s\.?\s*a\.?|s\.?\s*c\.?|spółka.*)$/;

/** Fraza marki: małe litery, pojedyncze spacje, bez skrajnych spacji. */
export function socialBrandTerm(value: string): string {
  return String(value || '').normalize('NFC').toLowerCase().replace(/’/g, "'").replace(/[\s ]+/g, ' ').trim();
}

/** Frazy z pola tekstowego (każda w osobnym wierszu albo po przecinku) — błąd po polsku albo `null`. */
export function socialBrandTermsFromText(value: string): { terms: string[]; error: string | null } {
  const terms: string[] = [];
  for (const part of String(value || '').split(/[\n,;]+/)) {
    const term = socialBrandTerm(part);
    if (!term) continue;
    if (term.length < SOCIAL_BRAND_TERMS_LIMITS.min || term.length > SOCIAL_BRAND_TERMS_LIMITS.max) {
      return { terms, error: `Fraza „${term.slice(0, 40)}” musi mieć od ${SOCIAL_BRAND_TERMS_LIMITS.min} do ${SOCIAL_BRAND_TERMS_LIMITS.max} znaków.` };
    }
    if (!BRAND_TERM_PATTERN.test(term)) {
      return { terms, error: `Fraza „${term.slice(0, 40)}” może zawierać tylko litery, cyfry, spacje i znaki & . ' + -.` };
    }
    if (!terms.includes(term)) terms.push(term);
  }
  if (terms.length > SOCIAL_BRAND_TERMS_LIMITS.count) {
    return { terms, error: `Najwyżej ${SOCIAL_BRAND_TERMS_LIMITS.count} fraz.` };
  }
  return { terms, error: null };
}

const brandCompact = (term: string) => term.replace(/[\s.'+&-]+/g, '');

function brandCandidate(value: string): string {
  return socialBrandTerm(value).replace(BRAND_LEGAL_SUFFIX, '').replace(BRAND_TERM_STRIP, ' ').replace(/\s+/g, ' ')
    .replace(/^[\s&.'+-]+|[\s&.'+-]+$/g, '').slice(0, SOCIAL_BRAND_TERMS_LIMITS.max).trim();
}

/**
 * Frazy domyślne marki: nazwa (bez formy prawnej) i nazwa domeny strony („www.event-rulers.pl” → „event rulers”).
 * Fraza zawierająca krótszą (po pominięciu spacji i łączników) jest pomijana — krótsza i tak ją obejmuje.
 */
export function socialBrandDefaultTerms(name: string | null | undefined, website?: string | null): string[] {
  const host = String(website || '').trim().toLowerCase().replace(/^[a-z]+:\/\//, '').replace(/^www\./, '').split(/[/?#:]/)[0] || '';
  const candidates = [brandCandidate(String(name || '')), brandCandidate((host.split('.')[0] || '').replace(/[-_]+/g, ' '))]
    .filter((term) => term.length >= SOCIAL_BRAND_TERMS_LIMITS.min && BRAND_TERM_PATTERN.test(term));
  const ordered = candidates.map((term, index) => ({ term, index, compact: brandCompact(term) }))
    .filter((item) => item.compact.length >= SOCIAL_BRAND_TERMS_LIMITS.min)
    .sort((a, b) => a.compact.length - b.compact.length || a.index - b.index);
  const kept: typeof ordered = [];
  for (const item of ordered) {
    if (!kept.some((other) => item.compact.includes(other.compact))) kept.push(item);
  }
  return kept.sort((a, b) => a.index - b.index).map((item) => item.term);
}

/**
 * Wyrażenie RE2 dla filtra Search Console (`includingRegex`): dowolna z fraz, bez względu na wielkość liter,
 * spacja / kropka / łącznik między słowami opcjonalne („event rulers” obejmuje też „eventrulers” i „event-rulers”).
 */
export function socialBrandTermsRegex(terms: readonly string[]): string {
  const parts = terms.map(socialBrandTerm).filter(Boolean).map((term) => term.split(/[\s.-]+/).filter(Boolean)
    .map((word) => word.replace(/[\\^$.|?*+()[\]{}]/g, '\\$&')).join('[\\s.\\-]*')).filter(Boolean);
  return parts.length ? `(?i)(?:${parts.join('|')})` : '';
}

/** Dzień wykresu: „RRRR-MM-DD” → „24.11”. */
export const socialBrandDayLabel = (date: string) => (/^\d{4}-\d{2}-\d{2}$/.test(date) ? `${date.slice(8, 10)}.${date.slice(5, 7)}` : date);

/** Suma wartości kanału w dniach; `null`, gdy żaden dzień nie ma danych. */
export function socialBrandSum(days: readonly SocialBrandDay[], key: keyof SocialBrandValues): number | null {
  let total: number | null = null;
  for (const day of days) {
    const value = day[key];
    if (value != null && Number.isFinite(value)) total = (total ?? 0) + value;
  }
  return total;
}

// Oznaczenia posta (Instagram i Facebook) --------------------------------------------------------------------------------

/**
 * Oznaczenia posta: lokalizacja (strona na Facebooku z adresem — Instagram `location_id`, Facebook `place`), współtwórcy
 * Instagram (do 3 kont; post trafia też na ich profil po przyjęciu zaproszenia), oznaczone konta na zdjęciach posta
 * (numer zdjęcia: 1 — okładka, kolejne — karuzela) i w relacji (bez naklejki — API Instagrama nie publikuje naklejek).
 */
export type SocialPostTags = {
  location: { pageId: string; name: string } | null;
  collaborators: string[];
  userTags: Array<{ username: string; photo: number }>;
  storyTags: string[];
};

export const EMPTY_SOCIAL_TAGS: SocialPostTags = { location: null, collaborators: [], userTags: [], storyTags: [] };

/**
 * Miejsce marki do wyboru jako lokalizacja (hotel, sala, plener) — `hasLocation: false` — strona bez adresu (Instagram jej nie
 * przyjmie). Od u576: `locationId` — lokalizacja z CRM (Lokalizacje), której to strona; `instagramUsername` — konto miejsca
 * na Instagramie (podpowiedź przy oznaczaniu kont, także po nazwie miejsca).
 */
export type SocialPlace = {
  id: string;
  name: string;
  pageId: string;
  address: string;
  hasLocation: boolean | null;
  locationId: string | null;
  instagramUsername: string | null;
};

/** Oznaczenie naszego konta przez kogoś innego (zdjęcie lub post na Instagramie albo Facebooku). */
export type SocialMention = {
  id: string;
  platform: 'instagram' | 'facebook';
  kind: 'tag' | 'mention';
  authorName: string | null;
  authorUsername: string | null;
  message: string | null;
  permalink: string | null;
  mentionedAt: string | null;
};

export const SOCIAL_TAG_LIMITS = { collaborators: 3, userTags: 20, storyTags: 20, photos: 20, placeName: 120, placeAddress: 200 } as const;

/** Nazwa konta Instagram z „@konto”, linku do profilu albo samej nazwy (małe litery); null — to nie jest nazwa konta. */
export function socialUsername(value: string): string | null {
  let name = String(value || '').trim();
  const link = name.match(/instagram\.com\/([^/?#\s]+)/i);
  if (link) name = link[1];
  name = name.replace(/^@+/, '').trim().toLowerCase();
  return /^[a-z0-9._]{1,30}$/.test(name) ? name : null;
}

/** Konta z tekstu (przecinki, spacje, nowe wiersze) bez powtórzeń; `invalid` — wpisy, które nie są nazwą konta Instagram. */
export function socialUsernames(value: string | readonly string[]): { usernames: string[]; invalid: string[] } {
  const parts = (typeof value === 'string' ? value.split(/[\s,;]+/) : value.flatMap((item) => String(item).split(/[\s,;]+/)))
    .map((item) => item.trim()).filter(Boolean);
  const usernames: string[] = [];
  const invalid: string[] = [];
  for (const part of parts) {
    const name = socialUsername(part);
    if (!name) invalid.push(part);
    else if (!usernames.includes(name)) usernames.push(name);
  }
  return { usernames, invalid };
}

/**
 * ID strony na Facebooku z numeru, linku z `id=` (profile.php?id=…) albo końcówki „-123456789” w adresie strony;
 * null — adres z nazwą strony (np. facebook.com/hotelxyz), ID odczytuje serwer z Facebooka.
 */
export function facebookPageIdFromInput(value: string): string | null {
  const input = String(value || '').trim();
  if (/^[0-9]{5,25}$/.test(input)) return input;
  const param = input.match(/[?&]id=([0-9]{5,25})(?:[&#]|$)/);
  if (param) return param[1];
  const suffix = input.match(/facebook\.com\/(?:pages\/)?[^/?#]*?-([0-9]{5,25})\/?(?:[?#]|$)/i)
    || input.match(/facebook\.com\/pages\/[^/?#]+\/([0-9]{5,25})\/?(?:[?#]|$)/i);
  return suffix ? suffix[1] : null;
}

/** Nazwa strony z adresu facebook.com/<nazwa> (bez ID) — do odczytu ID z Facebooka. */
export function facebookPageSlugFromInput(value: string): string | null {
  const match = String(value || '').trim().match(/^(?:https?:\/\/)?(?:[a-z]+\.)?facebook\.com\/([A-Za-z0-9.\-]{2,100})\/?(?:[?#]|$)/i);
  if (!match || ['profile.php', 'pages', 'people', 'groups', 'events'].includes(match[1].toLowerCase())) return null;
  return match[1];
}

/** Gdzie działa które oznaczenie — podpowiedzi w edytorze posta. */
export const SOCIAL_TAG_HINTS = {
  location: 'Instagram (post i karuzela) i Facebook. Relacja bez lokalizacji — API Instagrama nie publikuje naklejek.',
  collaborators: 'Instagram — post i karuzela, do 3 kont. Po przyjęciu zaproszenia post widać też na ich profilu.',
  userTags: 'Instagram — tylko konta publiczne. Na Facebooku oznaczanie osób przez API nie jest możliwe.',
  storyTags: 'Instagram — relacja. Oznaczenie bez naklejki (konto dostaje powiadomienie).',
} as const;

/** Krótki opis oznaczeń posta (lista, nagłówek sekcji), np. „Hotel X · 2 współtwórców · 3 oznaczenia”. */
export function socialTagsSummary(tags: SocialPostTags | null | undefined): string {
  if (!tags) return '';
  const tagged = tags.userTags.length + tags.storyTags.length;
  return [
    tags.location?.name || '',
    tags.collaborators.length ? `${tags.collaborators.length} ${tags.collaborators.length === 1 ? 'współtwórca' : 'współtwórców'}` : '',
    tagged ? `${tagged} ${tagged === 1 ? 'oznaczenie' : tagged % 10 >= 2 && tagged % 10 <= 4 && (tagged % 100 < 12 || tagged % 100 > 14) ? 'oznaczenia' : 'oznaczeń'}` : '',
  ].filter(Boolean).join(' · ');
}

// Podpowiedzi miejsc i kont (u504) ---------------------------------------------------------------------------------------

/**
 * Podpowiedź lokalizacji: miejsce z listy marki (`saved`), z wcześniejszego posta (`used`), z Lokalizacji CRM (`crm`, od u576 —
 * bez strony na Facebooku `pageId` jest puste: przy wyborze trzeba raz wkleić link albo ID strony), z wyszukiwania stron na
 * Facebooku (`facebook` — Meta udostępnia je z funkcją „Page Public Metadata Access”) albo z wklejonego linku (`link`).
 */
export type SocialPlaceSuggestion = {
  pageId: string;
  name: string;
  address: string;
  /** `false` — strona bez adresu (Instagram nie przyjmie lokalizacji); `null` — nie sprawdzono. */
  hasLocation: boolean | null;
  source: 'saved' | 'used' | 'crm' | 'facebook' | 'link';
  /** Wpis na liście miejsc marki (`social_places.id`); `null` — miejsca nie ma jeszcze na liście. */
  placeId: string | null;
  /** Lokalizacja z CRM (`locations.id`), której dotyczy podpowiedź; `null` — bez powiązania. */
  locationId: string | null;
};

/** Klucz podpowiedzi miejsca (lista, wybór): strona na Facebooku, a bez niej — lokalizacja z CRM. */
export const socialPlaceKey = (place: Pick<SocialPlaceSuggestion, 'pageId' | 'locationId' | 'name'>) =>
  place.pageId || `crm:${place.locationId || place.name}`;

/** Lokalizacja z CRM bez strony na Facebooku — przy wyborze trzeba raz wkleić link albo ID strony. */
export const socialPlaceNeedsPage = (place: Pick<SocialPlaceSuggestion, 'pageId'>) => !/^[0-9]{5,25}$/.test(place.pageId);

/** Podpowiedzi przy uzupełnianiu strony miejsca z CRM (u576). */
export const SOCIAL_PLACE_PAGE_HINT = 'Wklej link do strony miejsca na Facebooku albo jej ID (Informacje → Przejrzystość strony) — zapiszemy go na stałe.';

/**
 * Stopka podpowiedzi kont (u576): Instagram nie udostępnia aplikacjom wyszukiwarki kont — podpowiadamy konta znane z CRM
 * i z listy miejsc, inne trzeba wpisać w pełni (sprawdzenie `business_discovery`).
 */
export const SOCIAL_ACCOUNT_SEARCH_HINT = 'Instagram nie udostępnia wyszukiwania kont — wpisz pełną nazwę konta, sprawdzimy ją.';

/** Wpisana pełna nazwa, której Instagram nie zna jako konta firmowego ani twórcy (osobiste publiczne też da się oznaczyć). */
export const socialUnknownAccountText = (username: string) =>
  `@${username} — nie ma takiego konta firmowego ani twórcy. Wpisz pełną nazwę z profilu.`;

export type SocialPlaceSearch = {
  places: SocialPlaceSuggestion[];
  /** Wyszukiwanie stron na Facebooku: `problem` — dlaczego nie działa (lista marki i wklejony link działają zawsze). */
  facebook: { available: boolean; problem: string | null };
};

export type SocialAccountSource = 'instagram' | 'event' | 'place' | 'used' | 'mentioned' | 'contact' | 'brand' | 'team' | 'commented';

/**
 * Podpowiedź konta Instagram: skąd je znamy (konto miejsca z listy marki, oznaczane wcześniej, oznaczyło nas, kontakt eventu
 * lub CRM, nasza marka, zespół, komentarz) oraz — gdy Instagram zna konto firmowe albo twórcy — nazwa, zdjęcie profilowe i liczba obserwujących.
 */
export type SocialAccountSuggestion = {
  username: string;
  name: string | null;
  pictureUrl: string | null;
  followers: number | null;
  source: SocialAccountSource;
};

export type SocialAccountSearch = {
  accounts: SocialAccountSuggestion[];
  /** Wpisana pełna nazwa, której Instagram nie zna jako konta firmowego ani twórcy (konto osobiste, prywatne albo literówka). */
  unknown: string | null;
};

export const SOCIAL_ACCOUNT_SOURCES: Record<SocialAccountSource, string> = {
  instagram: 'Instagram',
  event: 'Event',
  place: 'Miejsce',
  used: 'Oznaczane',
  mentioned: 'Oznaczył nas',
  contact: 'Kontakt',
  brand: 'Marka',
  team: 'Zespół',
  commented: 'Komentarz',
};

/** Liczba obserwujących: „842 obserwujących”, „12,3 tys. obserwujących”, „1,2 mln obserwujących”. */
export function socialFollowers(count: number | null | undefined): string {
  if (count === null || count === undefined || !Number.isFinite(count) || count < 0) return '';
  const short = (value: number, unit: string) => `${String(Math.round(value * 10) / 10).replace('.', ',')} ${unit}`;
  const label = count >= 999_950 ? short(count / 1_000_000, 'mln') : count >= 10_000 ? short(count / 1000, 'tys.') : String(Math.round(count));
  return `${label} obserwujących`;
}

/**
 * Wzmianka „@ko…” wpisywana tuż przed kursorem (opis posta): początek (znak @) i wpisany fragment nazwy (małe litery);
 * `null` — kursor nie stoi we wzmiance (także adres e-mail „a@b” — przed @ jest litera).
 */
export function socialMentionAt(value: string, cursor: number): { start: number; query: string } | null {
  const end = Math.max(0, Math.min(value.length, Math.round(cursor)));
  const match = value.slice(0, end).match(/(?:^|[^A-Za-z0-9._@])@([A-Za-z0-9._]{0,30})$/);
  if (!match) return null;
  return { start: end - match[1].length - 1, query: match[1].toLowerCase() };
}

/**
 * Opis z wybranym kontem w miejscu wpisywanej wzmianki: „@konto ” (spacja, jeśli dalej nie ma odstępu), także gdy kursor
 * stoi w środku nazwy — reszta wpisanej nazwy jest zastępowana. `cursor` — pozycja za wstawioną wzmianką i odstępem.
 */
export function socialInsertMention(value: string, cursor: number, username: string): { text: string; cursor: number } {
  const end = Math.max(0, Math.min(value.length, Math.round(cursor)));
  const mention = socialMentionAt(value, end);
  if (!mention) return { text: value, cursor: end };
  const rest = value.slice(end).replace(/^[A-Za-z0-9._]+/, '');
  const spaced = /^\s/.test(rest);
  const inserted = `@${username}${spaced ? '' : ' '}`;
  return { text: value.slice(0, mention.start) + inserted + rest, cursor: mention.start + inserted.length + (spaced ? 1 : 0) };
}

/** Wyłączniki powiadomień social media w profilu (employees.preferences.notifications; brak klucza — włączone). */
export const SOCIAL_NOTIFICATION_PREFERENCES = [
  {
    key: 'socialPosts',
    label: 'Posty: akceptacja i publikacja',
    description: 'Post czeka na akceptację, został zatwierdzony albo odesłany do poprawy, publikacja się nie udała.',
  },
  {
    key: 'socialComments',
    label: 'Komentarze pod naszymi postami',
    description: 'Nowe komentarze na Facebooku, Instagramie i LinkedIn pod postami opublikowanymi z CRM.',
  },
  {
    key: 'socialMentions',
    label: 'Oznaczenia i współpraca',
    description: 'Ktoś oznaczył nasze konto na Instagramie albo Facebooku; współtwórca przyjął lub odrzucił zaproszenie.',
  },
] as const;
export type SocialNotificationKey = (typeof SOCIAL_NOTIFICATION_PREFERENCES)[number]['key'];
export type SocialNotificationPreferences = Record<SocialNotificationKey, boolean>;
