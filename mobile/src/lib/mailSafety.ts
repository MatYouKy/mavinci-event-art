/*
 * Ocena bezpieczeństwa wiadomości e-mail: phishing, podszywanie się pod firmy kurierskie, sklepy, banki, urzędy i media
 * społecznościowe. Kod wspólny CRM i aplikacji mobilnej (kopia `mobile/src/lib/mailSafety.ts`, pilnuje CI
 * `scripts/ci/check-shared-copies.mjs`); Mac dostaje wynik z serwera (`/bridge/native/v1/messages`).
 *
 * Heurystyka bez sieci i bez zależności — nadawca, temat, treść, linki (prawdziwy adres docelowy) i nazwy załączników.
 * Synchronizacja poczty nie zapisuje nagłówków SPF/DKIM, więc ocena opiera się na tym, co widać w wiadomości.
 * Wynik: poziom (`safe` / `suspicious` / `dangerous`), powody po polsku i lista linków z domeną docelową.
 */

export type MailSafetyLevel = 'safe' | 'suspicious' | 'dangerous';

export interface MailSafetySignal {
  code: string;
  weight: number;
  text: string;
}

export interface MailSafetyLink {
  url: string;
  domain: string;
  text: string;
  /** Domena, którą pokazuje tekst linku, gdy jest inna niż prawdziwy cel. */
  shownDomain?: string;
  risky: boolean;
}

export interface MailSafetyReport {
  level: MailSafetyLevel;
  score: number;
  title: string;
  advice: string;
  /** Firma, pod którą wiadomość się podszywa (gdy wykryto). */
  brand: string | null;
  senderAddress: string | null;
  senderDomain: string | null;
  signals: MailSafetySignal[];
  links: MailSafetyLink[];
  /** `true` — ocena tylko z nadawcy i tematu (lista wiadomości), bez treści i linków. */
  partial: boolean;
}

/** Skrót oceny do list (tylko wiadomości podejrzane i niebezpieczne). */
export interface MailSafetySummary {
  level: Exclude<MailSafetyLevel, 'safe'>;
  title: string;
  reasons: string[];
}

export interface MailSafetyInput {
  from?: string | null;
  subject?: string | null;
  text?: string | null;
  html?: string | null;
  attachments?: Array<string | null | undefined>;
  replyTo?: string | null;
  /** Domeny własnych skrzynek — wiadomości z nich nie są sprawdzane pod kątem podszywania się. */
  ownDomains?: Array<string | null | undefined>;
}

/** `claim` — nazwa w nadawcy; `subject` — nazwa w temacie (domyślnie jak `claim`, `null` — temat się nie liczy: metody płatności
 * i urzędy pojawiają się w tematach zwykłych faktur i wiadomości z biura rachunkowego). */
type Brand = { name: string; claim: RegExp; subject?: RegExp | null; domains: string[]; tokens: string[] };

/* Firmy, pod które najczęściej podszywają się oszuści w Polsce: nazwa w nadawcy lub temacie i domeny, z których faktycznie piszą. */
const BRANDS: Brand[] = [
  { name: 'DPD', claim: /\bdpd\b/i, domains: ['dpd.com.pl', 'dpd.pl', 'dpd.com', 'dpdgroup.com', 'dpd.de', 'dpd.co.uk'], tokens: ['dpd'] },
  { name: 'InPost', claim: /\bin\s?post\b|paczkomat/i, domains: ['inpost.pl', 'paczkomaty.pl', 'inpost.eu', 'inpost.co.uk', 'inpost.it', 'inpost.es', 'inpost.fr'], tokens: ['inpost', 'paczkomat'] },
  { name: 'DHL', claim: /\bdhl\b/i, domains: ['dhl.com', 'dhl.pl', 'dhl.com.pl', 'dhl.de', 'dhlparcel.pl', 'dhl24.com.pl', 'dpdhl.com', 'dhlecommerce.com'], tokens: ['dhl'] },
  { name: 'Poczta Polska', claim: /poczt[aąy]\s+polsk|pocztex|\benvelo\b/i, domains: ['poczta-polska.pl', 'pocztex.pl', 'envelo.pl'], tokens: ['pocztapolska', 'poczta-polska', 'pocztex', 'envelo'] },
  { name: 'GLS', claim: /\bgls\b/i, domains: ['gls-poland.com', 'gls-group.eu', 'gls-group.com', 'gls-pakete.de', 'gls.pl'], tokens: ['gls'] },
  { name: 'UPS', claim: /\bUPS\b/, domains: ['ups.com'], tokens: ['ups'] },
  { name: 'FedEx', claim: /fed\s?ex/i, domains: ['fedex.com'], tokens: ['fedex'] },
  { name: 'ORLEN Paczka', claim: /orlen\s*paczk/i, domains: ['orlenpaczka.pl', 'orlen.pl'], tokens: ['orlenpaczka'] },
  { name: 'Allegro', claim: /\ballegro\b/i, domains: ['allegro.pl', 'allegro.com.pl', 'allegromail.pl', 'allegrogroup.com', 'allegro.eu', 'allegrolokalnie.pl'], tokens: ['allegro'] },
  { name: 'OLX', claim: /\bolx\b/i, domains: ['olx.pl', 'olx.com', 'olxgroup.com'], tokens: ['olx'] },
  { name: 'Vinted', claim: /\bvinted\b/i, domains: ['vinted.pl', 'vinted.com', 'vinted.net'], tokens: ['vinted'] },
  { name: 'Amazon', claim: /\bamazon\b/i, domains: ['amazon.com', 'amazon.pl', 'amazon.de', 'amazon.co.uk', 'amazonaws.com'], tokens: ['amazon'] },
  { name: 'Facebook (Meta)', claim: /\bfacebook\b|\bmeta\b/i, subject: /\bfacebook\b|\bmeta\s*-?\s*(business|support|verified|for\s+business|platforms|pro)\b/i, domains: ['facebook.com', 'facebookmail.com', 'fb.com', 'meta.com', 'metamail.com', 'fbworkmail.com', 'instagram.com', 'whatsapp.com'], tokens: ['facebook', 'faceb00k', 'metabusiness', 'meta-business', 'metasupport', 'meta-support', 'metaverified', 'meta-verified'] },
  { name: 'Instagram', claim: /\binstagram\b/i, domains: ['instagram.com', 'facebookmail.com', 'metamail.com', 'facebook.com', 'meta.com'], tokens: ['instagram', 'lnstagram'] },
  { name: 'WhatsApp', claim: /whats\s?app/i, domains: ['whatsapp.com', 'whatsapp.net', 'facebookmail.com', 'metamail.com', 'meta.com'], tokens: ['whatsapp'] },
  { name: 'TikTok', claim: /tik\s?tok/i, domains: ['tiktok.com', 'tiktokv.com', 'bytedance.com', 'tiktokglobalshop.com'], tokens: ['tiktok'] },
  { name: 'LinkedIn', claim: /linked\s?in/i, domains: ['linkedin.com'], tokens: ['linkedin'] },
  { name: 'X (Twitter)', claim: /\btwitter\b/i, domains: ['twitter.com', 'x.com'], tokens: ['twitter'] },
  { name: 'YouTube', claim: /you\s?tube/i, domains: ['youtube.com', 'google.com'], tokens: ['youtube'] },
  { name: 'Google', claim: /\bgoogle\b|\bgmail\b/i, domains: ['google.com', 'googlemail.com', 'youtube.com', 'withgoogle.com', 'google.pl'], tokens: ['google', 'gmail-'] },
  { name: 'Microsoft', claim: /microsoft|office\s?365|\boutlook\b|onedrive|sharepoint/i, domains: ['microsoft.com', 'office.com', 'office365.com', 'outlook.com', 'live.com', 'microsoftonline.com', 'sharepoint.com', 'onedrive.com'], tokens: ['microsoft', 'office365', 'onedrive', 'sharepoint'] },
  { name: 'Apple', claim: /\bapple\b|\bicloud\b|app\s?store|\bitunes\b/i, domains: ['apple.com', 'icloud.com'], tokens: ['appleid', 'apple-id', 'icloud'] },
  { name: 'PayPal', claim: /pay\s?pal/i, domains: ['paypal.com', 'paypal.pl', 'paypal-communication.com'], tokens: ['paypal', 'paypa1'] },
  { name: 'Netflix', claim: /netflix/i, domains: ['netflix.com', 'netflix.net'], tokens: ['netflix'] },
  { name: 'Spotify', claim: /spotify/i, domains: ['spotify.com'], tokens: ['spotify'] },
  { name: 'PKO BP', claim: /\bpko\b|\bipko\b/i, domains: ['pkobp.pl', 'pko.pl', 'ipko.pl'], tokens: ['pkobp', 'ipko', 'pko-'] },
  { name: 'mBank', claim: /\bmbank\b/i, domains: ['mbank.pl', 'mbank.com'], tokens: ['mbank'] },
  { name: 'ING', claim: /\bING\b|\bing\s?bank/, domains: ['ing.pl', 'ingbank.pl', 'ing.com'], tokens: ['ingbank', 'ing-bank'] },
  { name: 'Santander', claim: /santander/i, domains: ['santander.pl', 'santander.com', 'santanderconsumer.pl'], tokens: ['santander'] },
  { name: 'Pekao', claim: /\bpekao\b/i, domains: ['pekao.com.pl', 'pekao24.pl'], tokens: ['pekao'] },
  { name: 'Bank Millennium', claim: /millenn?ium/i, domains: ['bankmillennium.pl'], tokens: ['millennium', 'millenium'] },
  { name: 'Alior Bank', claim: /\balior\b/i, domains: ['aliorbank.pl'], tokens: ['alior'] },
  { name: 'Revolut', claim: /revolut/i, domains: ['revolut.com', 'revolut.me'], tokens: ['revolut'] },
  { name: 'BLIK', claim: /\bblik\b/i, subject: null, domains: ['blik.com'], tokens: ['blik'] },
  { name: 'Przelewy24', claim: /przelewy\s?24/i, subject: null, domains: ['przelewy24.pl'], tokens: ['przelewy24'] },
  { name: 'PayU', claim: /\bpayu\b/i, subject: null, domains: ['payu.pl', 'payu.com'], tokens: ['payu'] },
  { name: 'ZUS', claim: /\bZUS\b|\be-?ZUS\b/, subject: null, domains: ['zus.pl'], tokens: ['zus-', 'ezus'] },
  { name: 'Urząd Skarbowy', claim: /urz[aą]d\w*\s+skarbow|administracj\w+\s+skarbow|e-?urz[aą]d/i, subject: null, domains: ['gov.pl'], tokens: ['podatki-', 'e-urzad', 'eurzad', 'urzadskarbowy'] },
  { name: 'gov.pl', claim: /\bgov\.pl\b|mobywatel|\be-?puap\b|e-?dor[eę]czeni|\bcepik\b|\bpolicj[aię]/i, subject: null, domains: ['gov.pl'], tokens: ['gov-pl', 'govpl', 'mobywatel', 'epuap', 'edoreczenia'] },
];

/* Poczta ogólnodostępna — ta sama lista co `private.email_free_domain` w bazie (takiej domeny nie blokujemy w całości). */
const FREE_MAIL = new Set([
  'gmail.com', 'googlemail.com', 'wp.pl', 'o2.pl', 'onet.pl', 'onet.eu', 'op.pl', 'poczta.onet.pl', 'interia.pl', 'interia.eu', 'poczta.fm',
  'vp.pl', 'gazeta.pl', 'tlen.pl', 'buziaczek.pl', 'go2.pl', 'spoko.pl', 'autograf.pl', 'outlook.com', 'outlook.pl', 'hotmail.com', 'live.com',
  'msn.com', 'yahoo.com', 'yahoo.pl', 'icloud.com', 'me.com', 'mac.com', 'aol.com', 'proton.me', 'protonmail.com', 'gmx.com', 'gmx.net',
  'gmx.de', 'mail.com', 'yandex.com', 'zoho.com',
]);

/* Systemy mailingowe i przekierowania linków — inna domena linku niż w tekście jest u nich normalna. */
const LINK_TRACKERS = [
  'list-manage.com', 'mailchimp.com', 'mcusercontent.com', 'sendgrid.net', 'mlsend.com', 'mlsend2.com', 'mailerlite.com', 'sparkpostmail.com',
  'amazonses.com', 'awstrack.me', 'hubspotlinks.com', 'hubspotemail.net', 'hs-sites.com', 'mandrillapp.com', 'mailgun.org', 'mailgun.net',
  'exct.net', 'exacttarget.com', 'sfmc-content.com', 'createsend.com', 'cmail19.com', 'cmail20.com', 'getresponse.com', 'gr8.com',
  'freshmail.pl', 'freshmail.io', 'sendibt3.com', 'sendinblue.com', 'brevo.com', 'mjt.lu', 'mailjet.com', 'klaviyo.com', 'klclick.com',
  'klclick1.com', 'rs6.net', 'constantcontact.com', 'safelinks.protection.outlook.com', 'urldefense.com', 'urldefense.proofpoint.com',
  'googleadservices.com', 'doubleclick.net', 'pstmrk.it', 'postmarkapp.com', 'salesmanago.com', 'salesmanago.pl', 'ecomailapp.cz',
  'substack.com', 'beehiiv.com', 'convertkit-mail.com', 'ck.page', 'sender.net', 'msgfocus.com', 'emlnk.com',
];

const SHORTENERS = [
  'bit.ly', 'bitly.com', 'tinyurl.com', 'cutt.ly', 'is.gd', 'v.gd', 'rebrand.ly', 'tiny.cc', 'ow.ly', 's.id', 'shorturl.at', 'rb.gy',
  'goo.su', 't.ly', 'short.io', 'qrco.de', 'clck.ru', 'u.to', 'urlz.fr', 'shorturl.com', 'tiny.one', 'shrtco.de',
];

const RISKY_TLDS = new Set([
  'sbs', 'cyou', 'top', 'xyz', 'icu', 'click', 'buzz', 'rest', 'monster', 'cfd', 'bond', 'zip', 'mov', 'quest', 'tk', 'ml', 'ga', 'cf', 'gq',
  'cam', 'autos', 'boats', 'lat', 'skin', 'hair', 'beauty', 'makeup', 'lol', 'mom', 'yachts', 'motorcycles', 'loan', 'win', 'bid', 'kim',
]);

/* Domeny drugiego poziomu, pod którymi rejestruje się domeny (example.com.pl, example.co.uk) — do porównania „ta sama firma”. */
const SECOND_LEVEL = new Set(['com', 'net', 'org', 'co', 'edu', 'gov', 'ac', 'biz', 'info', 'waw', 'olsztyn', 'krakow', 'gda', 'wroc', 'poznan', 'lodz', 'szczecin', 'katowice', 'lublin', 'nom', 'ne', 'or', 'go', 'gob', 'mil']);

const PL_FOLD: Record<string, string> = { ą: 'a', ć: 'c', ę: 'e', ł: 'l', ń: 'n', ó: 'o', ś: 's', ź: 'z', ż: 'z' };
/** Małe litery bez polskich znaków — długość zachowana, więc indeks dopasowania wskazuje oryginalny fragment. */
const fold = (value: string) => value.toLowerCase().replace(/[ąćęłńóśźż]/g, (c) => PL_FOLD[c] || c);

type Phrase = { code: string; weight: number; text: string; patterns: RegExp[] };
const PHRASES: Phrase[] = [
  {
    code: 'parcel', weight: 1, text: 'Schemat fałszywego powiadomienia kurierskiego (wstrzymana paczka, dopłata, „potwierdź adres”)',
    patterns: [
      /(paczk|przesylk)\w*\s+(\S+\s+){0,3}?(zostal\w*\s+|jest\s+)?(wstrzyman|zatrzyman|oczekuj\w*\s+na\s+(oplat|doplat|potwierdz)|nie\s+(moze|mogla|zostala)\s+(byc\s+)?(doreczon|dostarczon))/,
      /nie\s+(udalo\s+sie|moglismy|mozemy|bylo\s+mozliwe)\s+(\S+\s+){0,2}?(doreczyc|dostarczyc|doreczenie|dostarczenie)/,
      /nieudan\w*\s+prob\w*\s+(doreczeni|dostarczeni|dostawy)/,
      /(potwierdz|uzupelnij|zaktualizuj|popraw)\w*\s+(swoj\w*\s+|sw[oó]j\s+)?(adres|dane\s+(adresowe|dostawy|odbiorcy))/,
      /oplat\w*\s+(celn|dodatkow\w*\s+za\s+(dostaw|przesylk)|za\s+(ponown|dostaw|przesylk|doreczeni))|doplat\w*\s+(\S+\s+){0,2}?(paczk|przesylk|dostaw|wysylk)/,
      /(ponown\w*\s+(dostaw|doreczeni|wysylk)|zmien\w*\s+termin\w*\s+dostaw)/,
      /(delivery|package|parcel|shipment)\s+(\S+\s+){0,2}?(failed|suspended|on\s+hold|held|could\s+not\s+be\s+delivered)|customs\s+fee|redelivery|update\s+(your\s+)?(delivery\s+|shipping\s+)?address/,
    ],
  },
  {
    code: 'account', weight: 1, text: 'Groźba blokady lub usunięcia konta albo strony, prośba o „weryfikację” lub „odwołanie” — typowy schemat oszustw',
    patterns: [
      /(kont\w*|stron\w*|profil\w*|fanpage\w*|subskrypcj\w*|skrzynk\w*)\s+(\S+\s+){0,3}?(zostanie|zostal\w*|bedzie|jest|moze\s+zostac)\s+(\S+\s+)?(zablokowan|zawieszon|usunie?t|wylaczon|ograniczon|dezaktywowan|wstrzyman|trwale\s+usun)/,
      /(narusz\w*)\s+(\S+\s+){0,2}?(praw\w*\s+autorsk|zasad|standard\w*\s+spolecznosci|regulamin|warunk)/,
      /(zweryfikuj|potwierdz|weryfikacj\w*)\s+(\S+\s+){0,2}?(kont\w*|tozsamos\w*|dan\w*\s+(osobow|logowani))/,
      /(nieautoryzowan|podejrzan|nietypow)\w*\s+(\S+\s+)?(logowani|aktywnos|dostep|transakcj|probe?\s+logowani)/,
      /(odwolaj\s+sie|zloz\s+odwolanie|formularz\w*\s+odwolawcz)/,
      /(haslo\s+(\S+\s+)?(wygasa|wygaslo|wygasnie))|skrzynk\w*\s+(\S+\s+)?(jest\s+)?(pelna|przepelnion)|limit\w*\s+(miejsca\s+)?skrzynki/,
      /(account|page|profile)\s+(\S+\s+){0,3}?(suspended|disabled|deleted|restricted|locked|deactivated|unpublished|removed)|copyright\s+infringement|community\s+standards|verify\s+your\s+(account|identity)|unusual\s+(sign-?in|activity)|password\s+(expires|expired)|mailbox\s+(is\s+)?full/,
    ],
  },
  {
    code: 'money', weight: 1, text: 'Prośba o płatność lub dopłatę albo obietnica zwrotu pieniędzy czy wygranej',
    patterns: [
      /(zaplac|oplac|ureguluj|uisc)\w*\s+(\S+\s+){0,3}?(\d+[.,]\d{2}|naleznos|zaleglos|oplat|kwot)/,
      /doplat\w*\s+(\S+\s+){0,2}?\d+[.,]\d{2}|kwot\w*\s+\d+[.,]\d{2}\s*(zl|pln)\b/,
      /(zwrot|nadplat)\w*\s+(\S+\s+)?(podatk|pieniedzy|srodkow)|odbierz\s+(swoj\w*\s+)?(zwrot|nagrod|srodki|wygran|prezent)|wygral\w*|nagrod\w*\s+(czeka|do\s+odebrania)/,
      /(payment|invoice)\s+(\S+\s+){0,2}?(due|required|failed|overdue)|claim\s+your\s+(refund|prize|reward)|you\s+(have\s+)?won\b/,
    ],
  },
  {
    code: 'urgency', weight: 1, text: 'Presja czasu („w ciągu 24 godzin”, „natychmiast”, „ostatnie ostrzeżenie”)',
    patterns: [
      /w\s+ciagu\s+(\d+\s*(h\b|godz|dni|dnia)|24|48|72|(jednej|dwoch|trzech)\s+(godzin|dni|doby))/,
      /\bnatychmiast\w*|niezwlocznie|\bpilne\b|ostatnie\s+ostrzezenie|ostatnia\s+szansa|ostateczn\w*\s+(termin|wezwani|ostrzezeni)|wygasa\s+dzis|dzis\s+wygasa|termin\s+(mija|uplywa)\s+dzis/,
      /within\s+(24|48|72)\s+hours|\bimmediately\b|\burgent\b|final\s+(notice|warning)|last\s+chance|expires\s+today/,
    ],
  },
  {
    code: 'credentials', weight: 2, text: 'Prośba o hasło, dane logowania, dane karty lub kod BLIK — żadna firma nie prosi o nie e-mailem',
    patterns: [
      /(podaj|wpisz|potwierdz|zaktualizuj|uzupelnij)\w*\s+(\S+\s+){0,2}?(haslo|login\b|dane\s+logowania|\bpin\b|dane\s+karty|numer\s+karty|kod\s+blik|kod\s+cvv|\bcvv\b)/,
      /zaloguj\s+sie\s+(\S+\s+){0,3}?(aby|w\s+celu|zeby)\s+(\S+\s+)?(potwierdz|zweryfik|odblok|uniknac|zachowac|przywroci)/,
      /(enter|confirm|update|verify)\s+(your\s+)?(password|login|credentials|card\s+details|payment\s+details)/,
    ],
  },
];

const ADDRESS = /([A-Za-z0-9._%+'-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,})/;

/** Nadawca: nazwa wyświetlana i adres z „Nazwa <adres@domena>” albo samego adresu. */
export function parseMailSender(from: string | null | undefined): { name: string; address: string | null; domain: string | null } {
  const raw = String(from || '').trim();
  const angle = /<\s*([^<>\s]+@[^<>\s]+)\s*>/.exec(raw);
  const address = (angle?.[1] || ADDRESS.exec(raw)?.[1] || '').toLowerCase() || null;
  const name = (angle ? raw.slice(0, angle.index) : address ? raw.replace(ADDRESS, '') : raw).replace(/["']/g, '').trim();
  const domain = address && address.includes('@') ? address.split('@').pop()!.replace(/\.$/, '') : null;
  return { name, address, domain };
}

const domainOf = (host: string, domains: string[]) => domains.some((d) => host === d || host.endsWith(`.${d}`));
/** Nadawca należy do firmy — adres z jej domeny (nie ze skrzynki w darmowej poczcie, np. „Microsoft” z outlook.com). */
const sentByBrand = (host: string, brand: Brand) => !FREE_MAIL.has(host) && domainOf(host, brand.domains);
const subjectClaim = (brand: Brand, subject: string) => (brand.subject === undefined ? brand.claim : brand.subject)?.test(subject) ?? false;

/** Domena „firmy” (rejestrowana): mail.firma.com.pl → firma.com.pl, a.b.example.com → example.com. */
export function registrableDomain(host: string): string {
  const labels = host.toLowerCase().replace(/\.$/, '').split('.').filter(Boolean);
  if (labels.length <= 2) return labels.join('.');
  const take = SECOND_LEVEL.has(labels[labels.length - 2]) && labels[labels.length - 1].length === 2 ? 3 : 2;
  return labels.slice(-take).join('.');
}

const decodeEntities = (value: string) =>
  value
    .replace(/&nbsp;/gi, ' ')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#0?39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_m, code: string) => String.fromCharCode(Number(code)))
    .replace(/&amp;/gi, '&');

const htmlText = (html: string) =>
  decodeEntities(
    html
      .replace(/<(head|style|script|title)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(p|div|li|tr|h[1-6])>/gi, '\n')
      .replace(/<[^>]*>/g, ' '),
  ).replace(/[ \t]+/g, ' ');

type UrlParts = { host: string; userinfo: boolean };
function urlParts(url: string): UrlParts | null {
  const match = /^\s*(?:[a-z][a-z0-9+.-]*:)?\/\/([^/?#]*)/i.exec(url);
  if (!match) return null;
  const authority = match[1];
  const at = authority.lastIndexOf('@');
  const hostPort = at >= 0 ? authority.slice(at + 1) : authority;
  const host = hostPort.replace(/:\d+$/, '').replace(/\.$/, '').toLowerCase();
  if (!host) return null;
  return { host, userinfo: at >= 0 };
}

/** Domena pokazana w tekście linku (gdy tekst wygląda jak adres strony). */
function shownHost(text: string): string | null {
  const match = /^\s*(?:https?:\/\/)?(?:www\.)?([a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,})(?:[/:?#]\S*)?\s*$/i.exec(text);
  return match ? match[1].toLowerCase() : null;
}

const isIp = (host: string) => /^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.startsWith('[');
const isPunycode = (host: string) => host.split('.').some((label) => label.startsWith('xn--'));
const tldOf = (host: string) => host.split('.').pop() || '';
const hasToken = (host: string, token: string) => {
  const h = host.toLowerCase();
  if (token.length >= 5) return h.includes(token);
  return h.split('.').some((label) => label.startsWith(token) || label.includes(`-${token}`) || label.endsWith(token));
};

const WORD_CHAR = /[A-Za-z0-9ąćęłńóśźżĄĆĘŁŃÓŚŹŻ]/;
/** Fragment oryginalnego tekstu odpowiadający dopasowaniu w wersji `fold` (ta sama długość), dociągnięty do końca słowa. */
function quote(original: string, folded: string, match: RegExpExecArray): string {
  const source = original.length === folded.length ? original : folded;
  let end = match.index + match[0].length;
  while (end < source.length && end - match.index < 90 && WORD_CHAR.test(source[end])) end += 1;
  return source.slice(match.index, end).replace(/\s+/g, ' ').trim();
}

function collectLinks(html: string, text: string): Array<{ url: string; text: string }> {
  const out: Array<{ url: string; text: string }> = [];
  const seen = new Set<string>();
  const push = (url: string, label: string) => {
    const clean = decodeEntities(url).trim();
    if (!/^(https?:)?\/\//i.test(clean) || out.length >= 200) return;
    const key = `${clean}|${label}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ url: clean, text: label });
  };
  const anchor = /<a\b[^>]*?\bhref\s*=\s*(["'])([\s\S]*?)\1[^>]*>([\s\S]*?)<\/a>/gi;
  let match: RegExpExecArray | null;
  while ((match = anchor.exec(html))) push(match[2], decodeEntities(match[3].replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim());
  const bare = /\bhttps?:\/\/[^\s<>"'()[\]]+/gi;
  while ((match = bare.exec(text))) push(match[0].replace(/[.,;:!?]+$/, ''), '');
  return out;
}

const SUMMARY: Record<MailSafetyLevel, { title: string; advice: string }> = {
  dangerous: {
    title: 'Prawdopodobne oszustwo (phishing)',
    advice: 'Nie klikaj linków, nie otwieraj załączników, nie płać i nie podawaj danych ani kodów BLIK. Przenieś wiadomość do Spamu i zablokuj nadawcę.',
  },
  suspicious: {
    title: 'Wiadomość podejrzana',
    advice: 'Sprawdź adres nadawcy i prawdziwe adresy linków, zanim w coś klikniesz. W razie wątpliwości wejdź na stronę firmy samodzielnie, a nie z linku.',
  },
  safe: {
    title: 'Nie znaleziono oznak oszustwa',
    advice: 'Ocena jest automatyczna i nie daje gwarancji — prośbę o płatność lub dane potwierdź u nadawcy innym kanałem.',
  },
};

/** Ocena wiadomości. Bez `text` / `html` — ocena z samego nadawcy i tematu (`partial`). */
export function analyzeMailSafety(input: MailSafetyInput): MailSafetyReport {
  const signals: MailSafetySignal[] = [];
  const add = (code: string, weight: number, text: string) => {
    if (!signals.some((signal) => signal.code === code)) signals.push({ code, weight, text });
  };
  const sender = parseMailSender(input.from);
  const subject = String(input.subject || '');
  const html = String(input.html || '');
  const plain = String(input.text || '') || (html ? htmlText(html) : '');
  const partial = !html.trim() && !plain.trim();
  const own = (input.ownDomains || []).filter((d): d is string => !!d).map((d) => d.toLowerCase());
  const fromOwn = !!sender.domain && own.some((d) => sender.domain === d || sender.domain!.endsWith(`.${d}`));
  const senderHost = sender.domain || '';
  const localPart = sender.address ? sender.address.split('@')[0] : '';
  // Nazwa wyświetlana, a gdy jej brak — część adresu przed @ (sklepy mają adresy typu allegro@sklep.pl, więc tylko bez nazwy).
  const claimText = sender.name || localPart.replace(/[._-]+/g, ' ');

  // 1. Nadawca podpisuje się nazwą firmy, ale pisze z cudzej domeny.
  let brand: Brand | null = null;
  if (!fromOwn && senderHost) {
    const claimed = BRANDS.filter((b) => b.claim.test(claimText));
    if (claimed.length && !claimed.some((b) => sentByBrand(senderHost, b))) {
      brand = claimed[0];
      add('brand-sender', 4, FREE_MAIL.has(senderHost)
        ? `Nadawca podpisuje się jako ${brand.name}, ale pisze z darmowej poczty (${senderHost}).`
        : `Nadawca podpisuje się jako ${brand.name}, ale wiadomość przyszła z domeny ${senderHost} — ${brand.name} wysyła z ${brand.domains[0]}.`);
    }
  }
  if (own.length && !fromOwn && senderHost && /administrator|admin\w*\s+poczty|dzia[lł]\w*\s+it\b|helpdesk|help\s?desk|webmail|poczta\s+firmowa|mail\s?admin|it\s+support/i.test(sender.name)) {
    add('admin-sender', 2, `Nadawca podaje się za administratora poczty lub dział IT, ale nie pisze z domeny firmy (${own[0]}), tylko z ${senderHost}.`);
  }
  const nameAddress = ADDRESS.exec(sender.name)?.[1]?.toLowerCase();
  if (nameAddress && sender.address && nameAddress !== sender.address && !fromOwn) {
    add('name-address', 3, `W nazwie nadawcy widnieje adres ${nameAddress}, a wiadomość przyszła z ${sender.address}.`);
  }
  if (senderHost && RISKY_TLDS.has(tldOf(senderHost))) add('sender-tld', 1, `Domena nadawcy kończy się na .${tldOf(senderHost)} — takie domeny są tanie i często używane do oszustw.`);
  if (senderHost && isPunycode(senderHost)) add('sender-punycode', 2, `Domena nadawcy (${senderHost}) zawiera znaki z innych alfabetów — może udawać znany adres.`);
  if (input.replyTo) {
    const reply = parseMailSender(input.replyTo);
    if (reply.domain && senderHost && registrableDomain(reply.domain) !== registrableDomain(senderHost)) {
      add('reply-to', 1, `Odpowiedź trafi na inny adres (${reply.address}) niż adres nadawcy.`);
    }
  }

  // 2. Typowe sformułowania (temat i treść).
  const original = `${subject}\n${plain}`.slice(0, 60000);
  const folded = fold(original);
  for (const phrase of PHRASES) {
    for (const pattern of phrase.patterns) {
      const match = pattern.exec(folded);
      if (match) {
        add(phrase.code, phrase.weight, `${phrase.text}: „${quote(original, folded, match).slice(0, 80)}”.`);
        break;
      }
    }
  }
  const phraseHits = signals.filter((s) => PHRASES.some((p) => p.code === s.code)).length;

  // 3. Temat o firmie (paczka, konto), nadawca spoza niej i sformułowania oszustów.
  if (!brand && !fromOwn && senderHost && phraseHits) {
    const mentioned = BRANDS.filter((b) => subjectClaim(b, subject));
    if (mentioned.length && !mentioned.some((b) => sentByBrand(senderHost, b))) {
      brand = mentioned[0];
      add('brand-subject', 2, `Temat dotyczy ${brand.name}, ale nadawca nie należy do ${brand.name} (domena ${senderHost}).`);
    }
  }

  // 4. Linki: prawdziwy adres docelowy.
  const links: MailSafetyLink[] = [];
  const mentionedAnywhere = BRANDS.filter((b) => b.claim.test(claimText) || subjectClaim(b, subject) || (!!plain && b.claim.test(plain.slice(0, 20000))));
  const lookalike = (host: string) =>
    !fromOwn ? mentionedAnywhere.find((b) => !domainOf(host, b.domains) && !domainOf(host, LINK_TRACKERS) && b.tokens.some((t) => hasToken(host, t))) : undefined;
  const senderLookalike = senderHost ? lookalike(senderHost) : undefined;
  if (senderLookalike) add('lookalike', 3, `Domena nadawcy ${senderHost} udaje adres ${senderLookalike.name}.`);
  if (!partial) {
    for (const raw of collectLinks(html, plain)) {
      const parts = urlParts(raw.url);
      if (!parts) continue;
      const host = parts.host;
      const shown = shownHost(raw.text);
      const tracker = domainOf(host, LINK_TRACKERS);
      let risky = false;
      let shownDomain: string | undefined;
      if (parts.userinfo) { risky = true; add('link-userinfo', 3, `Link zawiera „@” — pokazuje jeden adres, a prowadzi do ${host}.`); }
      if (isIp(host)) { risky = true; add('link-ip', 3, `Link prowadzi do adresu IP (${host}) zamiast do strony firmy.`); }
      if (isPunycode(host)) { risky = true; add('link-punycode', 2, `Link prowadzi do domeny ze znakami z innych alfabetów (${host}) — może udawać znany adres.`); }
      if (domainOf(host, SHORTENERS)) { risky = true; add('link-shortener', 1, `Skrócony link (${host}) ukrywa prawdziwy adres docelowy.`); }
      if (RISKY_TLDS.has(tldOf(host))) { risky = true; add('link-tld', 1, `Link prowadzi do domeny .${tldOf(host)} (${host}) — takie domeny są często używane do oszustw.`); }
      if (shown && registrableDomain(shown) !== registrableDomain(host) && !tracker) {
        shownDomain = shown;
        risky = true;
        const shownBrand = BRANDS.find((b) => domainOf(shown, b.domains));
        if (shownBrand) add('link-mismatch-brand', 3, `Link pokazuje adres ${shown} (${shownBrand.name}), a naprawdę prowadzi do ${host}.`);
        else if (domainOf(shown, own)) add('link-mismatch-brand', 3, `Link pokazuje adres firmy (${shown}), a naprawdę prowadzi do ${host}.`);
        else add('link-mismatch', 1, `Tekst linku pokazuje ${shown}, a link prowadzi do ${host}.`);
      }
      const fake = lookalike(host);
      if (fake) { risky = true; add('lookalike', 3, `Link prowadzi do domeny ${host}, która udaje adres ${fake.name}.`); }
      if (brand && !tracker && !domainOf(host, brand.domains) && registrableDomain(host) !== registrableDomain(senderHost)) risky = true;
      links.push({ url: raw.url, domain: host, text: raw.text, ...(shownDomain ? { shownDomain } : {}), risky });
    }
    if (brand) {
      const actionLinks = links.filter((link) => !domainOf(link.domain, LINK_TRACKERS));
      const foreign = actionLinks.filter((link) => !domainOf(link.domain, brand!.domains));
      if (actionLinks.length && foreign.length === actionLinks.length) {
        const hosts = Array.from(new Set(foreign.map((link) => link.domain))).slice(0, 3).join(', ');
        add('brand-links', 1, `Linki nie prowadzą na stronę ${brand.name}, tylko do: ${hosts}.`);
      }
    }
  }

  // 5. Załączniki.
  for (const name of (input.attachments || []).map((a) => String(a || '').trim()).filter(Boolean)) {
    const lower = name.toLowerCase();
    if (/\.(exe|scr|pif|com|bat|cmd|js|jse|vbs|vbe|wsf|wsh|hta|msi|msix|jar|ps1|lnk|reg|cpl|iso|img|vhdx?|appx|dll)$/.test(lower)) {
      add('attachment-exec', 4, `Niebezpieczny załącznik (program lub skrypt): ${name}.`);
    } else if (/\.(html?|shtml|xhtml|svg)$/.test(lower)) {
      add('attachment-html', 3, `Załącznik ${name} to strona internetowa — tak często podsyła się fałszywe strony logowania.`);
    } else if (/\.(docm|xlsm|pptm|xlsb|dotm)$/.test(lower)) {
      add('attachment-macro', 2, `Załącznik ${name} może zawierać makra.`);
    } else if (/\.(zip|rar|7z|gz|ace|arj|cab|tar)$/.test(lower)) {
      add('attachment-archive', 1, `Załącznik ${name} to archiwum — sprawdź, co zawiera, zanim je otworzysz.`);
    }
    if (/\.(pdf|docx?|xlsx?|jpe?g|png|txt)\.[a-z0-9]{2,5}$/.test(lower)) add('attachment-double', 2, `Załącznik ${name} ma podwójne rozszerzenie.`);
  }

  const score = signals.reduce((sum, signal) => sum + signal.weight, 0);
  // Podejrzana: 3 punkty albo 2 z mocnym sygnałem — same drobiazgi („w ciągu 24 godzin” i archiwum) nie wystarczą.
  const strong = signals.some((signal) => signal.weight >= 2);
  const level: MailSafetyLevel = score >= 5 ? 'dangerous' : score >= 3 || (score >= 2 && strong) ? 'suspicious' : 'safe';
  signals.sort((a, b) => b.weight - a.weight);
  links.sort((a, b) => Number(b.risky) - Number(a.risky));
  return {
    level, score, title: SUMMARY[level].title, advice: SUMMARY[level].advice, brand: brand?.name ?? null,
    senderAddress: sender.address, senderDomain: sender.domain, signals, links: links.slice(0, 50), partial,
  };
}

/** Skrót do list — `null` dla wiadomości bez oznak oszustwa. */
export function summarizeMailSafety(report: MailSafetyReport): MailSafetySummary | null {
  if (report.level === 'safe') return null;
  return { level: report.level, title: report.title, reasons: report.signals.slice(0, 3).map((signal) => signal.text) };
}

/** Ocena z samego nadawcy i tematu — lista wiadomości (bez pobierania treści). */
export const mailHeaderSafety = (from: string | null | undefined, subject: string | null | undefined) =>
  summarizeMailSafety(analyzeMailSafety({ from, subject }));

/** Spam jest usuwany po tylu dniach (`private.purge_spam_emails`, pg_cron). */
export const SPAM_RETENTION_DAYS = 60;

/** Dzień automatycznego usunięcia wiadomości ze Spamu. */
export function spamPurgeDate(spamAt: string | null | undefined): Date | null {
  const time = spamAt ? Date.parse(spamAt) : NaN;
  return Number.isFinite(time) ? new Date(time + SPAM_RETENTION_DAYS * 86400000) : null;
}

/** Domena adresu (do blokady całej domeny); `null` dla poczty ogólnodostępnej (gmail.com, wp.pl…), której nie blokujemy w całości. */
export function blockableSenderDomain(from: string | null | undefined): string | null {
  const domain = parseMailSender(from).domain;
  return domain && !FREE_MAIL.has(domain) ? domain : null;
}
