import { createCipheriv, randomInt } from 'node:crypto';
import { NextResponse } from 'next/server';
import { requireSessionUser } from '@/lib/auth/requireEmployee.server';
import {
  getLegalFormDisplayLabel,
  inferBusinessTypeFromRegistryData,
  inferLegalFormFromRegistryData,
  inferOrganizationAlias,
} from '@/lib/organizations/organizationLegalForm';

const GUS_URL = 'https://wyszukiwarkaregon.stat.gov.pl/wsBIR/UslugaBIRzewnPubl.svc';
const KRS_SEARCH_API_URL = 'https://wyszukiwarka-krs-api.ms.gov.pl/api/wyszukiwarka';
const KRS_SEARCH_API_HEADER = 'TopSecretApiKey';
const KRS_SEARCH_SECRET = 'TopSecretApiKey1';

const KRS_API_KEY_KRS_POSITIONS = [193, 8, 327, 501, 112, 74, 409, 226, 16, 306];
const KRS_API_KEY_TIMESTAMP_POSITIONS = [492, 141, 364, 78, 259, 12, 430, 384, 97, 503, 67, 35, 471, 218];
const KRS_API_KEY_CHECKSUM_POSITIONS = [24, 46, 174, 345];
const KRS_API_KEY_SHIFT_MARKER_POSITION = 11;

function cleanNip(value: string) {
  return value.replace(/\D/g, '');
}

function extractValue(xml: string, tag: string) {
  const match = xml.match(new RegExp(`<${tag}>(.*?)</${tag}>`, 's'));
  return match?.[1]?.trim() || '';
}

function decodeXml(value: string) {
  return value
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#xD;/g, '')
    .replace(/&#xA;/g, '');
}

const firstXmlValue = (xml: string, tags: string[]) => {
  for (const tag of tags) {
    const value = extractValue(xml, tag);
    if (value) return value;
  }
  return '';
};

const cleanKrs = (value?: string | null) => String(value || '').replace(/\D/g, '').padStart(10, '0');

const encryptKrsForSearchApi = (krs: string) => {
  const cipher = createCipheriv(
    'aes-128-cbc',
    Buffer.from(KRS_SEARCH_SECRET, 'utf8'),
    Buffer.from(KRS_SEARCH_SECRET, 'utf8'),
  );
  return cipher.update(krs, 'utf8', 'base64') + cipher.final('base64');
};

const getWarsawTimestamp = () => {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Warsaw',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date());
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}${values.month}${values.day}${values.hour}${values.minute}${values.second}`;
};

const generateKrsSearchApiKey = () => {
  const digits = Array.from({ length: 512 }, () => String(randomInt(10)));
  const timestamp = getWarsawTimestamp();

  for (let index = 508; index < 512; index += 1) digits[index] = '0';
  KRS_API_KEY_KRS_POSITIONS.forEach((position) => {
    digits[position] = '0';
  });
  KRS_API_KEY_TIMESTAMP_POSITIONS.forEach((position, index) => {
    digits[position] = timestamp[index];
  });

  const shift = randomInt(1, 10);
  digits[KRS_API_KEY_SHIFT_MARKER_POSITION] = String(shift);
  KRS_API_KEY_CHECKSUM_POSITIONS.forEach((position) => {
    for (let index = digits.length - 1; index > position; index -= 1) {
      digits[index] = digits[index - 1];
    }
    digits[position] = '0';
  });

  const checksum = String(digits.reduce((sum, value) => sum + Number(value), 0) % 10000).padStart(4, '0');
  KRS_API_KEY_CHECKSUM_POSITIONS.forEach((position, index) => {
    digits[position] = checksum[index];
  });

  const source = [...digits];
  for (let index = 0; index < digits.length; index += 1) {
    digits[(index + shift) % digits.length] = source[index];
  }
  return digits.join('');
};

async function fetchFromKrsSearchApi(path: string, body: Record<string, unknown>) {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const response = await fetch(`${KRS_SEARCH_API_URL}/${path}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apiKey: generateKrsSearchApiKey(),
        'x-api-key': KRS_SEARCH_API_HEADER,
      },
      body: JSON.stringify(body),
      cache: 'no-store',
      signal: AbortSignal.timeout(15_000),
    });
    if (response.status === 401 && attempt === 0) continue;
    if (!response.ok) throw new Error(`KRS_SEARCH_API_${response.status}`);
    return response;
  }
  throw new Error('KRS_SEARCH_API_UNAUTHORIZED');
}

const inferRepresentationType = (rule?: string | null) => {
  const normalized = String(rule || '').toLocaleLowerCase('pl-PL');
  if (!normalized) return undefined;
  // Alternative combinations involving board members and a proxy are joint representation.
  // Keep the complete registry wording as the authoritative rule.
  if (/prokurent/.test(normalized) && /(?:\balbo\b|\blub\b)/.test(normalized) && /(łącznie|współdział|dwóch|dwu |2 )/.test(normalized)) return 'joint' as const;
  if (/prokurent/.test(normalized) && /(łącznie|współdział|dwóch|dwu |2 )/.test(normalized)) {
    return 'joint_with_proxy' as const;
  }
  if (/(łącznie|współdział|dwóch|dwu |2 )/.test(normalized)) return 'joint' as const;
  if (/(samodzielnie|jednoosobowo|każdy członek)/.test(normalized)) return 'sole' as const;
  if (/(pełnomocnik|prokurent)/.test(normalized)) return 'proxy' as const;
  return 'other' as const;
};

const asArray = <T,>(value: T | T[] | null | undefined): T[] =>
  value == null ? [] : Array.isArray(value) ? value : [value];

type RegistrySource = 'gus' | 'mf_whitelist' | 'krs' | 'ceidg';

/** Odpowiedź jednego rejestru — formularz pokazuje, co odpowiedziało i dlaczego coś pominięto. */
type RegistryCheck = { source: RegistrySource; status: 'ok' | 'not_found' | 'error' | 'skipped'; note: string };

type RegistryRecord = Record<string, any>;

/** REGON z KRS ma 14 cyfr; jednostka główna kończy się „00000” — zapisujemy 9 cyfr jak GUS. */
const normalizeRegon = (value?: unknown) => {
  const digits = String(value || '').replace(/\D/g, '');
  return digits.length === 14 && digits.endsWith('00000') ? digits.slice(0, 9) : digits;
};

type RegistryPerson = {
  firstName: string;
  lastName: string;
  fullName: string;
  title: string;
  kind?: 'board_member' | 'proxy' | 'representative' | 'partner';
  authorization?: string;
};

const mapRegistryPerson = (
  person: any,
  title = '',
  kind: RegistryPerson['kind'] = 'representative',
): RegistryPerson | null => {
  const firstName = String(person?.firstName || person?.imie || '').trim();
  const lastName = String(person?.lastName || person?.nazwisko || person?.companyName || '').trim();
  const fullName = [firstName, lastName].filter(Boolean).join(' ');
  if (!fullName || fullName.includes('*')) return null;
  return { firstName, lastName, fullName, title, kind };
};

const uniqueRegistryPeople = (people: Array<RegistryPerson | null | undefined>) => {
  const seen = new Set<string>();
  return people.filter((person): person is RegistryPerson => {
    if (!person || person.fullName.includes('*')) return false;
    const key = person.fullName.toLocaleLowerCase('pl-PL');
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
};

async function fetchDataFromCeidg(nip: string): Promise<{ status: RegistryCheck['status']; note: string; data: RegistryRecord | null }> {
  const token = process.env.CEIDG_API_TOKEN;
  if (!token) return { status: 'skipped', note: 'Brak tokenu CEIDG_API_TOKEN na serwerze.', data: null };
  const notFound = { status: 'not_found' as const, note: 'Brak firmy w CEIDG.', data: null };

  try {
    const headers = { Authorization: `Bearer ${token}` };
    const listResponse = await fetch(
      `https://dane.biznes.gov.pl/api/ceidg/v3/firmy?nip=${encodeURIComponent(nip)}`,
      { headers, cache: 'no-store', signal: AbortSignal.timeout(15_000) },
    );
    if (listResponse.status === 204 || listResponse.status === 404) return notFound;
    if (listResponse.status === 401 || listResponse.status === 403) {
      return { status: 'error', note: 'CEIDG odrzucił token CEIDG_API_TOKEN.', data: null };
    }
    if (!listResponse.ok) return { status: 'error', note: `CEIDG odpowiada błędem (HTTP ${listResponse.status}).`, data: null };

    const listPayload = await listResponse.json();
    // Firma wykreślona tylko wtedy, gdy pod tym NIP-em nie ma aktywnej.
    const listed = asArray(listPayload?.firmy);
    const listedCompany = listed.find((company: any) => String(company?.status || '').toUpperCase() !== 'WYKRESLONY') || listed[0];
    if (!listedCompany) return notFound;

    let company = listedCompany;
    const companyId = String(listedCompany?.id || '').trim();
    if (companyId) {
      const detailsResponse = await fetch(
        `https://dane.biznes.gov.pl/api/ceidg/v3/firma/${encodeURIComponent(companyId)}`,
        { headers, cache: 'no-store', signal: AbortSignal.timeout(15_000) },
      );
      if (detailsResponse.ok) {
        const detailsPayload = await detailsResponse.json();
        company = detailsPayload?.firma || detailsPayload || listedCompany;
      }
    }

    const owner = company?.wlasciciel || listedCompany?.wlasciciel || {};
    const businessAddress = company?.adresDzialalnosci || listedCompany?.adresDzialalnosci || {};
    const ownerPerson = mapRegistryPerson(
      {
        firstName: owner?.imie,
        lastName: owner?.nazwisko,
      },
      'Właściciel',
      'representative',
    );
    const proxies = asArray(company?.pelnomocnicy).map((person: any) =>
      mapRegistryPerson(person, 'Pełnomocnik ujawniony w CEIDG', 'proxy'),
    );
    const address = [
      businessAddress?.ulica,
      businessAddress?.budynek,
      businessAddress?.lokal ? `/ ${businessAddress.lokal}` : '',
    ]
      .filter(Boolean)
      .join(' ')
      .trim();

    return {
      status: 'ok',
      note: 'Dane z CEIDG.',
      data: {
        name: String(company?.nazwa || listedCompany?.nazwa || '').trim() || undefined,
        regon: String(owner?.regon || '').trim() || undefined,
        address: address || undefined,
        addressParts: {
          street: String(businessAddress?.ulica || '').trim(),
          buildingNumber: String(businessAddress?.budynek || '').trim(),
          apartmentNumber: String(businessAddress?.lokal || '').trim(),
        },
        city: String(businessAddress?.miasto || '').trim() || undefined,
        postalCode: String(businessAddress?.kod || '').trim() || undefined,
        country: String(businessAddress?.kraj || '').trim() || undefined,
        voivodeship: String(businessAddress?.wojewodztwo || '').trim() || undefined,
        email: String(company?.email || '').trim() || undefined,
        phone: String(company?.telefon || '').trim() || undefined,
        website: String(company?.www || '').trim() || undefined,
        registrationDate: String(company?.dataRozpoczecia || '').trim() || undefined,
        representatives: uniqueRegistryPeople([ownerPerson, ...proxies]),
        representationType: ownerPerson ? ('sole' as const) : undefined,
        representationRule: ownerPerson
          ? 'Przedsiębiorca wpisany do CEIDG działa osobiście lub przez prawidłowo umocowanego pełnomocnika.'
          : undefined,
        representationBasis: 'CEIDG',
        representationVerifiedAt: new Date().toISOString().split('T')[0],
      },
    };
  } catch (error) {
    console.warn('[CEIDG_ENRICHMENT_FALLBACK]', error);
    return { status: 'error', note: 'CEIDG nie odpowiada.', data: null };
  }
}

const parseKrsPerson = (person: any) => {
  const firstName = String(
    person?.imiona?.imie || person?.imiePierwsze || person?.imie || '',
  ).trim();
  const secondName = String(person?.imiona?.imieDrugie || '').trim();
  const surnameValue = person?.nazwisko;
  const lastName = (
    typeof surnameValue === 'string'
      ? surnameValue
      : [surnameValue?.nazwiskoICzlon, surnameValue?.drugiCzlonNazwiska]
          .filter(Boolean)
          .join('-')
  ).trim();
  const fullName = [firstName, secondName, lastName].filter(Boolean).join(' ');
  return {
    firstName: [firstName, secondName].filter(Boolean).join(' '),
    lastName,
    fullName,
    nameAvailable: Boolean(fullName) && !fullName.includes('*'),
  };
};

const parseKrsSearchBoardMember = (person: any, organName = '') => {
  const firstName = [person?.imiePierwsze, person?.imieDrugie]
    .map((value) => String(value || '').trim())
    .filter(Boolean)
    .join(' ');
  const lastName = [person?.nazwisko, person?.nazwiskoDrugiCzlon]
    .map((value) => String(value || '').trim())
    .filter(Boolean)
    .join('-');
  const fullName = [firstName, lastName].filter(Boolean).join(' ');
  return {
    firstName,
    lastName,
    fullName,
    nameAvailable: Boolean(fullName) && !fullName.includes('*'),
    title: String(person?.funkcja || organName || 'Członek organu').trim(),
    kind: 'board_member' as const,
    authorization: organName || undefined,
  };
};

async function fetchKrsSearchDetails(krs: string) {
  const response = await fetchFromKrsSearchApi('danepodmiotu', {
    krs: encryptKrsForSearchApi(krs),
  });
  return response.json();
}

/** Wpisy KRS z tym NIP-em (także wykreślone — aktywny wybiera `fetchDataFromKrs`, który pomija wpisy bez odpisu aktualnego). */
async function findKrsEntitiesByNip(nip: string): Promise<{ candidates: string[]; failed: boolean }> {
  try {
    const response = await fetchFromKrsSearchApi('krs', {
      rejestr: ['P', 'S'],
      podmiot: {
        krs: null,
        nip,
        regon: null,
        nazwa: null,
        wojewodztwo: null,
        powiat: null,
        gmina: null,
        miejscowosc: null,
        dokladnaNazwa: false,
      },
      status: {
        czyOpp: null,
        czyWpisDotyczacyPostepowaniaUpadlosciowego: null,
        dataPrzyznaniaStatutuOppOd: null,
        dataPrzyznaniaStatutuOppDo: null,
      },
      paginacja: {
        liczbaElementowNaStronie: 10,
        maksymalnaLiczbaWynikow: 100,
        numerStrony: 1,
      },
    });
    const payload = await response.json();
    const candidates = asArray(payload?.listaPodmiotow)
      .map((entity: any) => String(entity?.numer || '').trim())
      .filter((number) => /^\d{1,10}$/.test(number))
      .map((number) => cleanKrs(number));
    return { candidates: Array.from(new Set(candidates)).slice(0, 5), failed: false };
  } catch (error) {
    console.warn('[KRS_NIP_FALLBACK]', error);
    return { candidates: [], failed: true };
  }
}

function parseKrsPdfProxies(text: string): RegistryPerson[] {
  const lines = text.split(/\r?\n/).map((line) => line.trim());
  const start = lines.findIndex((line) => /^Rubryka 3 Prokurenci\b/i.test(line));
  if (start < 0) return [];

  const endCandidate = lines.findIndex(
    (line, index) => index > start && (/^Dział 3\b/i.test(line) || /^Rubryka 4\b/i.test(line)),
  );
  const section = lines.slice(start + 1, endCandidate > start ? endCandidate : undefined);
  const result: RegistryPerson[] = [];
  let current: { firstName?: string; lastName?: string; authorization?: string } | null = null;
  let pendingField: 'firstName' | 'lastName' | 'authorization' | null = null;

  const finish = () => {
    if (!current?.firstName || !current.lastName) return;
    const fullName = `${current.firstName} ${current.lastName}`.trim();
    if (!fullName.includes('*')) {
      result.push({
        firstName: current.firstName,
        lastName: current.lastName,
        fullName,
        title: 'Prokurent',
        kind: 'proxy',
        authorization: current.authorization,
      });
    }
  };

  for (const line of section) {
    if (!line || /^Strona \d+/i.test(line) || /^-- \d+ of \d+ --$/i.test(line)) continue;

    const surname = line.match(/^(?:\d+\s+)?1\.Nazwisko(?:\s*\/[^\n]*)?\s+(.+)$/i);
    if (surname) {
      finish();
      current = { lastName: surname[1].trim() };
      pendingField = null;
      continue;
    }

    const firstNames = line.match(/^2\.Imiona\s*(.*)$/i);
    if (firstNames && current) {
      current.firstName = firstNames[1].trim();
      pendingField = current.firstName ? null : 'firstName';
      continue;
    }

    const authorization = line.match(/^4\.Rodzaj prokury\s*(.*)$/i);
    if (authorization && current) {
      current.authorization = authorization[1].trim();
      pendingField = current.authorization ? null : 'authorization';
      continue;
    }

    if (pendingField && current && !/^\d+\./.test(line)) {
      current[pendingField] = [current[pendingField], line].filter(Boolean).join(' ').trim();
      pendingField = null;
    }
  }
  finish();

  return uniqueRegistryPeople(result);
}

async function fetchKrsPdfProxies(krs: string, registry: 'P' | 'S') {
  const response = await fetchFromKrsSearchApi('OdpisAktualny/pdf', {
    krs: encryptKrsForSearchApi(krs),
    register: registry,
    format: 'PDF',
  });
  const { PDFParse } = await import('pdf-parse');
  const parser = new PDFParse({ data: new Uint8Array(await response.arrayBuffer()) });
  try {
    const parsed = await parser.getText();
    return parseKrsPdfProxies(parsed.text);
  } finally {
    await parser.destroy();
  }
}

/**
 * Odpis aktualny KRS (rejestr przedsiębiorców, potem stowarzyszeń). Odpowiedź 204 — brak odpisu aktualnego (np. podmiot
 * wykreślony po przekształceniu); wcześniej traktowana jak sukces, więc dane z KRS przepadały.
 */
async function fetchKrsCurrentExtract(krs: string) {
  for (const registry of ['P', 'S'] as const) {
    const response = await fetch(
      `https://api-krs.ms.gov.pl/api/krs/OdpisAktualny/${krs}?rejestr=${registry}&format=json`,
      { cache: 'no-store', signal: AbortSignal.timeout(15_000) },
    );
    if (response.status !== 200) continue;
    const payload = await response.json().catch(() => null);
    if (payload?.odpis?.dane) return { payload, registry };
  }
  return null;
}

/** Następca wykreślonego podmiotu (przekształcenie, połączenie, podział) — numer KRS z działu 6 odpisu pełnego. */
async function fetchKrsSuccessor(krs: string) {
  for (const registry of ['P', 'S'] as const) {
    const response = await fetch(
      `https://api-krs.ms.gov.pl/api/krs/OdpisPelny/${krs}?rejestr=${registry}&format=json`,
      { cache: 'no-store', signal: AbortSignal.timeout(20_000) },
    );
    if (response.status !== 200) continue;
    const payload = await response.json().catch(() => null);
    const successors = asArray(payload?.odpis?.dane?.dzial6?.polaczeniePodzialPrzeksztalcenie)
      .flatMap((entry: any) => asArray(entry?.podmiotyPowstalePrzejmujace))
      .flatMap((entity: any) => asArray(entity?.krs))
      .map((item: any) => String((typeof item === 'object' ? item?.krs : item) || '').replace(/\D/g, ''))
      .filter((number) => /^\d{1,10}$/.test(number) && Number(number) > 0)
      .map((number) => cleanKrs(number))
      .filter((number) => number !== krs);
    return successors.length ? successors[successors.length - 1] : null;
  }
  return null;
}

async function fetchDataFromKrs(krs?: string | null) {
  const requestedKrs = cleanKrs(krs);
  if (!/^\d{10}$/.test(requestedKrs) || !Number(requestedKrs)) return null;

  try {
    let normalizedKrs = requestedKrs;
    let current = await fetchKrsCurrentExtract(requestedKrs);
    if (!current) {
      const successor = await fetchKrsSuccessor(requestedKrs).catch(() => null);
      current = successor ? await fetchKrsCurrentExtract(successor) : null;
      if (current && successor) normalizedKrs = successor;
    }
    if (!current) return null;

    const { payload, registry: selectedRegistry } = current;
    const sectionOne = payload?.odpis?.dane?.dzial1 || {};
    const sectionTwo = payload?.odpis?.dane?.dzial2 || {};
    const subject = sectionOne?.danePodmiotu || {};
    const registeredOffice = sectionOne?.siedzibaIAdres?.siedziba || {};
    const registeredAddress = sectionOne?.siedzibaIAdres?.adres || {};
    const representationEntries = asArray(sectionTwo?.reprezentacja);
    const proxyEntries = asArray(sectionTwo?.prokurenci);
    const rule = representationEntries
      .map((entry: any) => String(entry?.sposobReprezentacji || '').trim())
      .find(Boolean) || '';
    const publicBoardMembers = representationEntries.flatMap((entry: any) =>
      asArray(entry?.sklad).map((person: any) => ({
        ...parseKrsPerson(person),
        title: String(person?.funkcjaWOrganie || entry?.nazwaOrganu || 'Członek organu').trim(),
        kind: 'board_member' as const,
        authorization: String(entry?.nazwaOrganu || '').trim() || undefined,
      })),
    );
    const publicProxies = proxyEntries.map((person: any) => ({
      ...parseKrsPerson(person),
      title: 'Prokurent',
      kind: 'proxy' as const,
      authorization: String(person?.rodzajProkury || '').trim() || undefined,
    }));
    const [searchDetails, pdfProxies] = await Promise.all([
      fetchKrsSearchDetails(normalizedKrs).catch((error) => {
        console.warn('[KRS_DETAILS_FALLBACK]', error);
        return null;
      }),
      proxyEntries.length
        ? fetchKrsPdfProxies(normalizedKrs, selectedRegistry).catch((error) => {
            console.warn('[KRS_PDF_FALLBACK]', error);
            return [];
          })
        : Promise.resolve([]),
    ]);
    const detailedBoardMembers = asArray(searchDetails?.listaCzlonkowReprezentacji).map(
      (person: any) => parseKrsSearchBoardMember(person, String(searchDetails?.nazwaOrganuRep || '').trim()),
    );
    const boardMembers = detailedBoardMembers.some((person) => person.nameAvailable)
      ? detailedBoardMembers
      : publicBoardMembers;
    const proxies = pdfProxies.length
      ? pdfProxies.map((person) => ({ ...person, nameAvailable: true }))
      : publicProxies;
    const representatives = [...boardMembers, ...proxies]
      .filter((person) => person.nameAvailable)
      .map(({ nameAvailable: _nameAvailable, ...person }) => person);
    const address = [
      registeredAddress?.ulica,
      registeredAddress?.nrDomu,
      registeredAddress?.nrLokalu ? `/ ${registeredAddress.nrLokalu}` : '',
    ]
      .filter(Boolean)
      .join(' ')
      .trim();

    const officeContact = sectionOne?.siedzibaIAdres || {};
    const textOrUndefined = (value: unknown) => (typeof value === 'string' && value.trim() ? value.trim() : undefined);

    return {
      krs: normalizedKrs,
      /** Wpis wykreślony, z którego przeszliśmy na następcę (np. spółka jawna przekształcona w sp. z o.o.). */
      formerKrs: normalizedKrs !== requestedKrs ? requestedKrs : undefined,
      name: String(subject?.nazwa || '').trim() || undefined,
      regon: normalizeRegon(subject?.identyfikatory?.regon) || undefined,
      email: textOrUndefined(officeContact?.adresPocztyElektronicznej),
      website: textOrUndefined(officeContact?.adresStronyInternetowej),
      registryLegalFormName: String(subject?.formaPrawna || '').trim() || undefined,
      registryName: 'KRS',
      country: String(registeredAddress?.kraj || registeredOffice?.kraj || '').trim() || undefined,
      voivodeship: String(registeredOffice?.wojewodztwo || '').trim() || undefined,
      city: String(registeredAddress?.miejscowosc || registeredOffice?.miejscowosc || '').trim() || undefined,
      postalCode: String(registeredAddress?.kodPocztowy || '').trim() || undefined,
      address: address || undefined,
      addressParts: {
        street: String(registeredAddress?.ulica || '').trim(),
        buildingNumber: String(registeredAddress?.nrDomu || '').trim(),
        apartmentNumber: String(registeredAddress?.nrLokalu || '').trim(),
      },
      representationType: inferRepresentationType(rule),
      representationRule: rule || undefined,
      representationBasis: 'KRS, Dział 2',
      representationVerifiedAt: new Date().toISOString().split('T')[0],
      representatives,
      registryRoles: [...boardMembers, ...proxies].map((person) => ({
        kind: person.kind,
        title: person.title,
        authorization: person.authorization,
        fullName: person.nameAvailable ? person.fullName : undefined,
        nameAvailable: person.nameAvailable,
      })),
    };
  } catch (error) {
    console.warn('[KRS_ENRICHMENT_FALLBACK]', error);
    return null;
  }
}

function parseAddress(rawAddress: string) {
  let street = rawAddress || '';
  let city = '';
  let postalCode = '';

  const postalMatch = rawAddress.match(/(\d{2}-\d{3})\s+(.+)$/);

  if (postalMatch) {
    postalCode = postalMatch[1];
    city = postalMatch[2].trim();
    street = rawAddress.substring(0, postalMatch.index).trim().replace(/,\s*$/, '');
  }

  return {
    address: street || '',
    city,
    postalCode,
  };
}

async function fetchFullGusReport({
  regon,
  registryEntityType,
  sid,
}: {
  regon: string;
  registryEntityType: string;
  sid: string;
}) {
  const reportNames: Record<string, string[]> = {
    P: ['BIR11OsPrawna'],
    F: ['BIR11OsFizycznaDaneOgolne'],
    LP: ['BIR11JednLokalnaOsPrawnej'],
    LF: ['BIR11JednLokalnaOsFizycznej'],
  };
  const candidates = reportNames[registryEntityType] || [];

  for (const reportName of candidates) {
    const reportSoap = `<?xml version="1.0" encoding="utf-8"?>
      <soap:Envelope xmlns:soap="http://www.w3.org/2003/05/soap-envelope" xmlns:ns="http://CIS/BIR/PUBL/2014/07">
        <soap:Header xmlns:wsa="http://www.w3.org/2005/08/addressing">
          <wsa:Action>http://CIS/BIR/PUBL/2014/07/IUslugaBIRzewnPubl/DanePobierzPelnyRaport</wsa:Action>
          <wsa:To>${GUS_URL}</wsa:To>
        </soap:Header>
        <soap:Body>
          <ns:DanePobierzPelnyRaport>
            <ns:pRegon>${regon}</ns:pRegon>
            <ns:pNazwaRaportu>${reportName}</ns:pNazwaRaportu>
          </ns:DanePobierzPelnyRaport>
        </soap:Body>
      </soap:Envelope>`;
    const response = await fetch(GUS_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/soap+xml; charset=utf-8',
        sid,
      },
      body: reportSoap,
      cache: 'no-store',
    });
    if (!response.ok) continue;

    const responseXml = await response.text();
    const reportXml = decodeXml(extractValue(responseXml, 'DanePobierzPelnyRaportResult'));
    if (!reportXml || !reportXml.includes('<dane>')) continue;

    return {
      alias: firstXmlValue(reportXml, [
        'praw_nazwaSkrocona',
        'fiz_nazwaSkrocona',
        'lokpraw_nazwaSkrocona',
        'lokfiz_nazwaSkrocona',
      ]),
      email: firstXmlValue(reportXml, [
        'praw_adresEmail',
        'fiz_adresEmail',
        'lokpraw_adresEmail',
        'lokfiz_adresEmail',
      ]),
      phone: firstXmlValue(reportXml, [
        'praw_numerTelefonu',
        'fiz_numerTelefonu',
        'lokpraw_numerTelefonu',
        'lokfiz_numerTelefonu',
      ]),
      website: firstXmlValue(reportXml, [
        'praw_adresStronyinternetowej',
        'fiz_adresStronyinternetowej',
        'lokpraw_adresStronyinternetowej',
        'lokfiz_adresStronyinternetowej',
      ]),
      country: firstXmlValue(reportXml, [
        'praw_adSiedzKraj_Nazwa',
        'fiz_adSiedzKraj_Nazwa',
        'lokpraw_adSiedzKraj_Nazwa',
        'lokfiz_adSiedzKraj_Nazwa',
      ]),
      registryLegalFormName: firstXmlValue(reportXml, [
        'praw_nazwaSzczegolnejFormyPrawnej',
        'fiz_nazwaSzczegolnejFormyPrawnej',
      ]),
      registryNameFromGus: firstXmlValue(reportXml, [
        'praw_nazwaRejestruEwidencji',
        'fiz_nazwaRejestruEwidencji',
      ]),
      registryNumberFromGus: firstXmlValue(reportXml, [
        'praw_numerWRejestrzeEwidencji',
        'fiz_numerWRejestrzeEwidencji',
      ]),
      registrationDate: firstXmlValue(reportXml, [
        'praw_dataRozpoczeciaDzialalnosci',
        'fiz_dataRozpoczeciaDzialalnosci',
        'lokpraw_dataRozpoczeciaDzialalnosci',
        'lokfiz_dataRozpoczeciaDzialalnosci',
      ]),
    };
  }

  return null;
}

async function fetchWhiteListRecord(clean: string): Promise<{ status: RegistryCheck['status']; note: string; record: RegistryRecord | null }> {
  const today = new Date().toISOString().split('T')[0];
  let response: Response;
  try {
    response = await fetch(`https://wl-api.mf.gov.pl/api/search/nip/${clean}?date=${today}`, {
      cache: 'no-store',
      signal: AbortSignal.timeout(15_000),
    });
  } catch (error) {
    console.warn('[MF_WHITELIST_FALLBACK]', error);
    return { status: 'error', note: 'Biała lista VAT nie odpowiada.', record: null };
  }

  if (response.status === 404) return { status: 'not_found', note: 'Brak firmy na białej liście VAT.', record: null };
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    const message = String(body?.message || '').trim().slice(0, 160);
    console.warn('[MF_WHITELIST_FALLBACK]', response.status, message);
    return {
      status: 'error',
      note: response.status === 429
        ? 'Biała lista VAT: wyczerpany dzienny limit zapytań.'
        : `Biała lista VAT odpowiada błędem (HTTP ${response.status})${message ? `: ${message}` : ''}.`,
      record: null,
    };
  }

  const json = await response.json().catch(() => null);
  const subject = json?.result?.subject;
  if (!subject) return { status: 'not_found', note: 'Brak firmy na białej liście VAT.', record: null };

  const rawAddress = subject.workingAddress || subject.residenceAddress || '';
  const representatives = uniqueRegistryPeople([
    ...asArray(subject.representatives).map((person) =>
      mapRegistryPerson(person, 'Osoba reprezentująca', 'representative'),
    ),
    ...asArray(subject.authorizedClerks).map((person) =>
      mapRegistryPerson(person, 'Prokurent / osoba upoważniona', 'proxy'),
    ),
  ]);
  const partners = uniqueRegistryPeople(
    asArray(subject.partners).map((person) => mapRegistryPerson(person, 'Wspólnik', 'partner')),
  );

  return {
    status: 'ok',
    note: subject.statusVat ? `Status VAT: ${subject.statusVat}.` : 'Dane z białej listy VAT.',
    record: {
      nip: subject.nip || clean,
      name: subject.name || '',
      regon: normalizeRegon(subject.regon),
      krs: subject.krs || '',
      vatStatus: subject.statusVat || '',
      registrationDate: subject.registrationLegalDate || '',
      workingAddress: subject.workingAddress || '',
      residenceAddress: subject.residenceAddress || '',
      country: 'POLSKA',
      bankAccountCount: asArray(subject.accountNumbers).length,
      hasVirtualAccounts: Boolean(subject.hasVirtualAccounts),
      hasPesel: Boolean(subject.pesel),
      representatives,
      partners,
      ...parseAddress(rawAddress),
    },
  };
}

/** Rejestr REGON (BIR). Błędy: `GUS_LOGIN_FAILED` (klucz), `GUS_NOT_FOUND`, `GUS_ERROR`. */
async function fetchGusRecord(clean: string, apiKey: string): Promise<RegistryRecord> {
  const loginSoap = `<?xml version="1.0" encoding="utf-8"?>
    <soap:Envelope xmlns:soap="http://www.w3.org/2003/05/soap-envelope" xmlns:ns="http://CIS/BIR/PUBL/2014/07">
      <soap:Header xmlns:wsa="http://www.w3.org/2005/08/addressing">
        <wsa:Action>http://CIS/BIR/PUBL/2014/07/IUslugaBIRzewnPubl/Zaloguj</wsa:Action>
        <wsa:To>${GUS_URL}</wsa:To>
      </soap:Header>
      <soap:Body>
        <ns:Zaloguj>
          <ns:pKluczUzytkownika>${apiKey}</ns:pKluczUzytkownika>
        </ns:Zaloguj>
      </soap:Body>
    </soap:Envelope>`;

  const loginRes = await fetch(GUS_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/soap+xml; charset=utf-8',
    },
    body: loginSoap,
    cache: 'no-store',
    signal: AbortSignal.timeout(15_000),
  });
  if (!loginRes.ok) throw new Error('GUS_ERROR');

  const loginXml = await loginRes.text();
  const sid = extractValue(loginXml, 'ZalogujResult');

  if (!sid) {
    throw new Error('GUS_LOGIN_FAILED');
  }

  const searchSoap = `<?xml version="1.0" encoding="utf-8"?>
    <soap:Envelope xmlns:soap="http://www.w3.org/2003/05/soap-envelope" xmlns:ns="http://CIS/BIR/PUBL/2014/07" xmlns:dat="http://CIS/BIR/PUBL/2014/07/DataContract">
      <soap:Header xmlns:wsa="http://www.w3.org/2005/08/addressing">
        <wsa:Action>http://CIS/BIR/PUBL/2014/07/IUslugaBIRzewnPubl/DaneSzukajPodmioty</wsa:Action>
        <wsa:To>${GUS_URL}</wsa:To>
      </soap:Header>
      <soap:Body>
        <ns:DaneSzukajPodmioty>
          <ns:pParametryWyszukiwania>
            <dat:Nip>${clean}</dat:Nip>
          </ns:pParametryWyszukiwania>
        </ns:DaneSzukajPodmioty>
      </soap:Body>
    </soap:Envelope>`;

  const searchRes = await fetch(GUS_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/soap+xml; charset=utf-8',
      sid,
    },
    body: searchSoap,
    cache: 'no-store',
    signal: AbortSignal.timeout(15_000),
  });
  if (!searchRes.ok) throw new Error('GUS_ERROR');

  const searchXml = await searchRes.text();
  const resultRaw = decodeXml(extractValue(searchXml, 'DaneSzukajPodmiotyResult'));
  // Kilka wpisów pod jednym NIP-em: aktywny (bez daty zakończenia działalności), jednostka główna przed lokalną.
  const entries = resultRaw.match(/<dane>[\s\S]*?<\/dane>/g) || [];
  const rank = (entry: string) =>
    (extractValue(entry, 'DataZakonczeniaDzialalnosci') ? 2 : 0) + (/^L/.test(extractValue(entry, 'Typ')) ? 1 : 0);
  const entry = entries.slice().sort((a, b) => rank(a) - rank(b))[0];
  if (!entry) throw new Error('GUS_NOT_FOUND');
  const errorCode = extractValue(entry, 'ErrorCode');
  if (errorCode) throw new Error(errorCode === '4' ? 'GUS_NOT_FOUND' : 'GUS_ERROR');
  if (!extractValue(entry, 'Nazwa')) throw new Error('GUS_NOT_FOUND');

  const address = [
    extractValue(entry, 'Ulica'),
    extractValue(entry, 'NrNieruchomosci'),
    extractValue(entry, 'NrLokalu') ? `/ ${extractValue(entry, 'NrLokalu')}` : '',
  ]
    .filter(Boolean)
    .join(' ')
    .trim();

  const registryEntityType = extractValue(entry, 'Typ');
  const regon = extractValue(entry, 'Regon');
  const fullReport = regon
    ? await fetchFullGusReport({ regon, registryEntityType, sid }).catch(() => null)
    : null;
  // Numer KRS z pełnego raportu (wyszukiwanie GUS go nie zwraca) — tylko dla rejestru KRS, nie np. rejestru szkół.
  const registryNumber = String(fullReport?.registryNumberFromGus || '').replace(/\D/g, '');
  const krs = /przedsiębiorc|stowarzysz|sądow|krs/i.test(fullReport?.registryNameFromGus || '') && /^\d{1,10}$/.test(registryNumber)
    ? cleanKrs(registryNumber)
    : '';

  return {
    nip: clean,
    name: extractValue(entry, 'Nazwa'),
    regon: normalizeRegon(regon),
    krs: extractValue(entry, 'Krs') || krs,
    postalCode: extractValue(entry, 'KodPocztowy'),
    city: extractValue(entry, 'Miejscowosc'),
    address,
    addressParts: {
      street: extractValue(entry, 'Ulica'),
      buildingNumber: extractValue(entry, 'NrNieruchomosci'),
      apartmentNumber: extractValue(entry, 'NrLokalu'),
    },
    voivodeship: extractValue(entry, 'Wojewodztwo'),
    registryEntityType,
    ...(fullReport || {}),
  };
}

/** Pierwsza niepusta wartość z kolejnych rejestrów i rejestr, z którego pochodzi. */
const firstFrom = (entries: Array<[RegistrySource, unknown]>) => {
  for (const [source, value] of entries) {
    const text = String(value ?? '').trim();
    if (text) return { value: text, source: source as RegistrySource | undefined };
  }
  return { value: '', source: undefined as RegistrySource | undefined };
};

/**
 * Dane firmy ze wszystkich rejestrów, które coś wiedzą (wcześniej — tylko z pierwszego, który odpowiedział):
 * GUS (REGON) → biała lista VAT (gdy GUS nic nie dał; dzienny limit MF) → KRS (numer z GUS / białej listy albo
 * wyszukiwanie po NIP; wpis wykreślony → następca) → CEIDG (jednoosobowa działalność albo brak w pozostałych).
 * Każde pole bierze pierwszą wartość według pierwszeństwa rejestrów; `fieldSources` mówi skąd, `registryChecks` — co
 * odpowiedział każdy rejestr (formularz organizacji pokazuje to przy przycisku „GUS / rejestry”).
 */
async function lookupCompany(nip: string, apiKey: string | undefined) {
  const checks: RegistryCheck[] = [];
  const check = (source: RegistrySource, status: RegistryCheck['status'], note: string) => {
    checks.push({ source, status, note });
  };

  let gus: RegistryRecord | null = null;
  if (!apiKey) {
    check('gus', 'skipped', 'Brak klucza GUS_API_KEY na serwerze — rejestr REGON pominięty.');
  } else {
    try {
      gus = await fetchGusRecord(nip, apiKey);
      check('gus', 'ok', 'Dane z rejestru REGON.');
    } catch (error: any) {
      const code = String(error?.message || '');
      console.warn('[GUS_FALLBACK]', code || error);
      if (code === 'GUS_NOT_FOUND') check('gus', 'not_found', 'Brak podmiotu w rejestrze REGON.');
      else if (code === 'GUS_LOGIN_FAILED') check('gus', 'error', 'GUS odrzucił klucz GUS_API_KEY (logowanie nieudane) — potrzebny klucz produkcyjny.');
      else check('gus', 'error', 'Rejestr REGON nie odpowiada.');
    }
  }

  let whiteList: RegistryRecord | null = null;
  if (gus) {
    check('mf_whitelist', 'skipped', 'Niepotrzebna — dane z GUS.');
  } else {
    const result = await fetchWhiteListRecord(nip);
    whiteList = result.record;
    check('mf_whitelist', result.status, result.note);
  }

  const base = gus || whiteList;
  const formOf = (krsData: RegistryRecord | null) => inferLegalFormFromRegistryData({
    name: base?.name || krsData?.name,
    registryEntityType: base?.registryEntityType,
    krs: krsData?.krs || base?.krs,
    registryLegalFormName: krsData?.registryLegalFormName || base?.registryLegalFormName,
    hasPesel: Boolean(base?.hasPesel),
    partnersCount: asArray(base?.partners).length,
  });

  let krsData: Awaited<ReturnType<typeof fetchDataFromKrs>> = null;
  if (base && formOf(null) === 'jdg') {
    check('krs', 'skipped', 'Nie dotyczy — jednoosobowa działalność gospodarcza.');
  } else {
    const knownKrs = base?.krs ? cleanKrs(base.krs) : '';
    if (knownKrs) krsData = await fetchDataFromKrs(knownKrs);
    let searchFailed = false;
    if (!krsData) {
      const search = await findKrsEntitiesByNip(nip);
      searchFailed = search.failed;
      for (const candidate of search.candidates.filter((number) => number !== knownKrs)) {
        krsData = await fetchDataFromKrs(candidate);
        if (krsData) break;
      }
    }
    if (krsData) {
      check('krs', 'ok', krsData.formerKrs
        ? `Wpis KRS ${krsData.formerKrs} wykreślony — dane następcy (KRS ${krsData.krs}).`
        : 'Odpis aktualny z KRS.');
    } else {
      check('krs', searchFailed ? 'error' : 'not_found', searchFailed ? 'Wyszukiwarka KRS nie odpowiada.' : 'Brak aktualnego wpisu w KRS.');
    }
  }

  let ceidg: RegistryRecord | null = null;
  if ((base || krsData) && formOf(krsData) !== 'jdg') {
    check('ceidg', 'skipped', 'Nie dotyczy — podmiot spoza CEIDG.');
  } else {
    const result = await fetchDataFromCeidg(nip);
    ceidg = result.data;
    check('ceidg', result.status, result.note);
  }

  if (!base && !krsData && !ceidg) return { checks, data: null };

  const legalForm = !base && !krsData ? 'jdg' : formOf(krsData);
  const name = firstFrom([['gus', gus?.name], ['mf_whitelist', whiteList?.name], ['krs', krsData?.name], ['ceidg', ceidg?.name]]);
  // Ulica, kod i miasto z jednego rejestru (części adresu do siebie pasują): GUS, CEIDG, KRS, biała lista.
  const addressRecords: Array<[RegistrySource, RegistryRecord | null]> = [
    ['gus', gus], ['ceidg', ceidg], ['krs', krsData], ['mf_whitelist', whiteList],
  ];
  const [addressSource, addressRecord]: [RegistrySource | undefined, RegistryRecord | null] =
    addressRecords.find(([, record]) => String(record?.address || '').trim())
    || addressRecords.find(([, record]) => String(record?.city || '').trim())
    || [undefined, null];
  const addressField = (key: string) => firstFrom([
    ...(addressSource ? [[addressSource, addressRecord?.[key]] as [RegistrySource, unknown]] : []),
    ...addressRecords.map(([source, record]) => [source, record?.[key]] as [RegistrySource, unknown]),
  ]);
  const address = addressSource ? { value: String(addressRecord?.address || '').trim(), source: addressSource } : firstFrom([]);
  const postalCode = addressField('postalCode');
  const city = addressField('city');
  const country = addressField('country');
  const voivodeship = addressField('voivodeship');
  const regon = firstFrom([['gus', gus?.regon], ['mf_whitelist', whiteList?.regon], ['krs', krsData?.regon], ['ceidg', ceidg?.regon]]);
  const krs = firstFrom([['krs', krsData?.krs], ['gus', gus?.krs], ['mf_whitelist', whiteList?.krs]]);
  const email = firstFrom([['gus', gus?.email], ['ceidg', ceidg?.email], ['krs', krsData?.email]]);
  const phone = firstFrom([['gus', gus?.phone], ['ceidg', ceidg?.phone]]);
  const website = firstFrom([['gus', gus?.website], ['ceidg', ceidg?.website], ['krs', krsData?.website]]);
  const registrationDate = firstFrom([['gus', gus?.registrationDate], ['ceidg', ceidg?.registrationDate], ['mf_whitelist', whiteList?.registrationDate]]);
  const representation = krsData?.representationRule ? krsData : ceidg?.representationRule ? ceidg : null;
  const representationSource: RegistrySource | undefined = representation ? (representation === krsData ? 'krs' : 'ceidg') : undefined;
  const legalFormSource = krsData?.registryLegalFormName
    ? 'krs'
    : gus?.registryEntityType
      ? 'gus'
      : legalForm === 'jdg' && ceidg
        ? 'ceidg'
        : 'inference';

  return {
    checks,
    data: {
      source: (gus ? 'gus' : whiteList ? 'mf_whitelist' : krsData ? 'krs' : 'ceidg') as RegistrySource,
      fallback: !gus,
      nip: String(base?.nip || nip).replace(/\D/g, '') || nip,
      name: name.value,
      alias: String(gus?.alias || '').trim() || inferOrganizationAlias({ name: name.value, legalForm }),
      regon: regon.value,
      krs: krs.value,
      formerKrs: krsData?.formerKrs,
      address: address.value,
      addressParts: addressRecord?.addressParts,
      city: city.value,
      postalCode: postalCode.value,
      country: /^polska$/i.test(country.value) ? 'Polska' : country.value,
      voivodeship: voivodeship.value,
      email: email.value,
      phone: phone.value,
      website: website.value,
      registrationDate: registrationDate.value,
      vatStatus: whiteList?.vatStatus || '',
      workingAddress: whiteList?.workingAddress || '',
      residenceAddress: whiteList?.residenceAddress || '',
      bankAccountCount: whiteList?.bankAccountCount,
      hasVirtualAccounts: whiteList?.hasVirtualAccounts,
      registryEntityType: gus?.registryEntityType || '',
      legalForm,
      legalFormName: getLegalFormDisplayLabel(legalForm),
      legalFormSource,
      businessType: inferBusinessTypeFromRegistryData(name.value),
      registryName: legalForm === 'jdg' ? 'CEIDG' : krs.value ? 'KRS' : 'REGON',
      registryNumber: legalForm === 'jdg' ? '' : krs.value,
      representationType: representation?.representationType,
      representationRule: representation?.representationRule,
      representationBasis: representation?.representationBasis,
      representationVerifiedAt: representation?.representationVerifiedAt,
      registryRoles: krsData?.registryRoles || [],
      representatives: uniqueRegistryPeople([
        ...asArray(krsData?.representatives),
        ...asArray(ceidg?.representatives),
        ...asArray(whiteList?.representatives),
      ]),
      partners: whiteList?.partners || [],
      dataSources: checks.filter((entry) => entry.status === 'ok').map((entry) => entry.source),
      registryChecks: checks,
      /** Rejestr, z którego pochodzi wartość pola (formularz oznacza pola uzupełnione z rejestru). */
      fieldSources: {
        name: name.source,
        regon: regon.source,
        krs: krs.source,
        legalForm: legalFormSource === 'inference' ? undefined : legalFormSource,
        address: address.source,
        postalCode: postalCode.source,
        city: city.source,
        country: country.source,
        email: email.source,
        phone: phone.source,
        website: website.source,
        representation: representationSource,
      },
    },
  };
}

export async function POST(req: Request) {
  try {
    // Rejestry GUS/CEIDG mają limity i płatne klucze — tylko dla zalogowanych.
    const access = await requireSessionUser(req);
    if (!access.ok) return access.response;

    const { nip } = await req.json();
    const clean = cleanNip(nip || '');

    if (clean.length !== 10) {
      return NextResponse.json({ error: 'Nieprawidłowy NIP' }, { status: 400 });
    }

    const { checks, data } = await lookupCompany(clean, process.env.GUS_API_KEY);
    if (data) return NextResponse.json(data);

    const asked = checks.filter((entry) => entry.status !== 'skipped');
    const allFailed = asked.length > 0 && asked.every((entry) => entry.status === 'error');
    const gusSkipped = checks.some((entry) => entry.source === 'gus' && entry.status === 'skipped');
    return NextResponse.json(
      {
        error: allFailed
          ? 'Rejestry nie odpowiadają. Spróbuj ponownie za chwilę.'
          : gusSkipped
            ? 'Podmiot nie występuje w KRS, CEIDG ani na białej liście VAT. Do wyszukania instytucji z rejestru REGON (np. szkoły) potrzebny jest klucz GUS_API_KEY.'
            : 'Nie znaleziono podmiotu w rejestrach (GUS, biała lista VAT, KRS, CEIDG).',
        reason: allFailed ? 'REGISTRY_UNAVAILABLE' : gusSkipped ? 'GUS_API_KEY_REQUIRED' : 'REGISTRY_NOT_FOUND',
        registryChecks: checks,
      },
      { status: allFailed ? 502 : gusSkipped ? 503 : 404 },
    );
  } catch (error: any) {
    return NextResponse.json(
      {
        error: error.message || 'Błąd pobierania danych firmy',
        reason: 'UNKNOWN_ERROR',
      },
      { status: 500 },
    );
  }
}
