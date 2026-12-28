import 'server-only';
import { fail, isObject, text, type Row } from './socialCommon.server';
import {
  SOCIAL_TAG_LIMITS, socialUsername, socialUsernames, type SocialMention, type SocialPlace, type SocialPostTags,
} from './socialShared';

/**
 * Oznaczenia posta (u338): lokalizacja (strona na Facebooku z adresem), współtwórcy Instagram, oznaczone konta na zdjęciach
 * posta i w relacji. Zapis w `social_posts` (location_page_id, location_name, collaborators, user_tags, story_tags) —
 * zmiana oznaczeń to zmiana treści (po akceptacji post wraca do szkicu, jak przy opisie).
 */
export const TAG_FIELDS = 'location_page_id, location_name, collaborators, user_tags, story_tags';
export const PLACE_FIELDS = 'id, company_id, name, page_id, address, has_location, location_id, instagram_username, created_at';
export const MENTION_FIELDS = 'id, company_id, platform, kind, author_name, author_username, message, permalink, mentioned_at';

const usernamesOf = (value: unknown) => (Array.isArray(value) ? value.map(text).filter((item) => /^[a-z0-9._]{1,30}$/.test(item)) : []);

export function tagsFromRow(row: Row | null | undefined): SocialPostTags {
  const pageId = text(row?.location_page_id);
  const userTags = Array.isArray(row?.user_tags)
    ? (row!.user_tags as unknown[]).filter(isObject).map((item) => ({ username: text(item.username), photo: Math.round(Number(item.photo) || 1) }))
      .filter((item) => /^[a-z0-9._]{1,30}$/.test(item.username) && item.photo >= 1 && item.photo <= SOCIAL_TAG_LIMITS.photos)
    : [];
  return {
    location: /^[0-9]{5,25}$/.test(pageId) ? { pageId, name: text(row?.location_name) || 'Lokalizacja' } : null,
    collaborators: usernamesOf(row?.collaborators),
    userTags,
    storyTags: usernamesOf(row?.story_tags),
  };
}

/** Kolumny posta z `tags` w żądaniu (brak klucza — bez zmiany; starsze wersje aplikacji nie wysyłają oznaczeń). */
export function tagsPatch(value: unknown): Row {
  if (!isObject(value)) fail('Nieprawidłowe oznaczenia posta.');
  const patch: Row = {};
  const wrongName = (entry: string) => fail(`„${entry.slice(0, 60)}” to nie jest nazwa konta Instagram.`);
  if ('location' in value) {
    const location = value.location;
    if (location === null) {
      patch.location_page_id = null;
      patch.location_name = null;
    } else if (isObject(location) && /^[0-9]{5,25}$/.test(text(location.pageId)) && text(location.name).trim()) {
      patch.location_page_id = text(location.pageId);
      patch.location_name = text(location.name).trim().replace(/\s+/g, ' ').slice(0, SOCIAL_TAG_LIMITS.placeName);
    } else {
      fail('Wybierz lokalizację z listy miejsc.');
    }
  }
  if ('collaborators' in value) {
    const { usernames, invalid } = socialUsernames(Array.isArray(value.collaborators) ? value.collaborators.map(text) : []);
    if (invalid.length) wrongName(invalid[0]);
    if (usernames.length > SOCIAL_TAG_LIMITS.collaborators) fail(`Instagram przyjmuje najwyżej ${SOCIAL_TAG_LIMITS.collaborators} współtwórców posta.`);
    patch.collaborators = usernames;
  }
  if ('userTags' in value) {
    const tags: Array<{ username: string; photo: number }> = [];
    for (const item of Array.isArray(value.userTags) ? value.userTags : []) {
      if (!isObject(item)) continue;
      const username = socialUsername(text(item.username));
      if (!username) wrongName(text(item.username));
      const photo = Math.round(Number(item.photo) || 1);
      if (photo < 1 || photo > SOCIAL_TAG_LIMITS.photos) fail(`Numer zdjęcia oznaczenia musi być od 1 do ${SOCIAL_TAG_LIMITS.photos}.`);
      if (!tags.some((tag) => tag.username === username && tag.photo === photo)) tags.push({ username: username as string, photo });
    }
    if (tags.length > SOCIAL_TAG_LIMITS.userTags) fail(`Post może mieć najwyżej ${SOCIAL_TAG_LIMITS.userTags} oznaczeń kont.`);
    patch.user_tags = tags;
  }
  if ('storyTags' in value) {
    const { usernames, invalid } = socialUsernames(Array.isArray(value.storyTags) ? value.storyTags.map(text) : []);
    if (invalid.length) wrongName(invalid[0]);
    if (usernames.length > SOCIAL_TAG_LIMITS.storyTags) fail(`Relacja może mieć najwyżej ${SOCIAL_TAG_LIMITS.storyTags} oznaczeń kont.`);
    patch.story_tags = usernames;
  }
  return patch;
}

/** Kolumny oznaczeń do kopii posta. */
export function tagsCopy(row: Row): Row {
  const tags = tagsFromRow(row);
  return {
    location_page_id: tags.location?.pageId ?? null,
    location_name: tags.location?.name ?? null,
    collaborators: tags.collaborators,
    user_tags: tags.userTags,
    story_tags: tags.storyTags,
  };
}

/**
 * Oznaczenia Instagram na jednym zdjęciu (`user_tags` kontenera): Instagram wymaga miejsca na zdjęciu (0–1), a oznaczenia
 * pokazuje dopiero po stuknięciu w zdjęcie — rozkładamy je równo w dolnej części zdjęcia.
 */
export function instagramUserTags(usernames: string[]): Array<{ username: string; x: number; y: number }> {
  return usernames.map((username, index) => ({
    username,
    x: Math.round(((index + 1) / (usernames.length + 1)) * 100) / 100,
    y: usernames.length > 5 && index % 2 ? 0.78 : 0.88,
  }));
}

export const placeDTO = (row: Row): SocialPlace => ({
  id: String(row.id),
  name: text(row.name),
  pageId: text(row.page_id),
  address: text(row.address),
  hasLocation: typeof row.has_location === 'boolean' ? row.has_location : null,
  locationId: text(row.location_id) || null,
  instagramUsername: /^[a-z0-9._]{1,30}$/.test(text(row.instagram_username)) ? text(row.instagram_username) : null,
});

export const mentionDTO = (row: Row): SocialMention => ({
  id: String(row.id),
  platform: row.platform === 'facebook' ? 'facebook' : 'instagram',
  kind: row.kind === 'mention' ? 'mention' : 'tag',
  authorName: text(row.author_name) || null,
  authorUsername: text(row.author_username) || null,
  message: text(row.message) || null,
  permalink: text(row.permalink) || null,
  mentionedAt: text(row.mentioned_at) || null,
});

/** Klucz wyszukiwania: małe litery bez polskich znaków i interpunkcji („Hotel Gołębiewski, Karpacz” → „hotel golebiewski karpacz”). */
export const searchKey = (value: string) => value.toLocaleLowerCase('pl-PL').replace(/ł/g, 'l').normalize('NFKD')
  .replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

/** Miejsce z listy pasujące do lokalizacji eventu (nazwa albo adres zawiera nazwę miejsca) — podpowiedź w edytorze. */
export function suggestedPlace(places: SocialPlace[], eventLocation: string | null | undefined): SocialPlace | null {
  const location = searchKey(text(eventLocation));
  if (location.length < 3) return null;
  return places.find((place) => {
    const name = searchKey(place.name);
    return name.length >= 3 && (location.includes(name) || name.includes(location));
  }) || null;
}
