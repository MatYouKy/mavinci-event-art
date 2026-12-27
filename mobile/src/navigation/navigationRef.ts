import { getEventNotificationTab, EventNotificationTab } from '../lib/eventNotificationTarget';
import { CommonActions, createNavigationContainerRef, NavigationState, PartialState, StackActions } from '@react-navigation/native';
import { Linking } from 'react-native';
import { supabase } from '../lib/supabase';
import { getSellerChatTarget } from '../lib/sellerChatTarget';

export const navigationRef = createNavigationContainerRef<any>();

export type NotificationTargetData = {
  type?: string;
  workflow?: string;
  metadata?: Record<string, unknown> | null;
  conversation_id?: string;
  task_id?: string;
  entity_type?: string;
  entity_id?: string;
  category?: string;
  action_url?: string;
  inbound_event_id?: string;
  notification_id?: string;
  meetingId?: string;
  initial_tab?: string;
  assignment_id?: string;
  event_id?: string;
  requires_response?: string;
  inquiry_id?: string;
  followup_kind?: string;
};

/** Pozycje menu, które są zakładkami ekranu głównego (`MainTabNavigator`); pozostałe to ekrany nad nim (`RootNavigator`). */
const MENU_TAB_SCREENS = new Set([
  'Dashboard', 'Calendar', 'Meetings', 'Profile', 'Settings', 'Messages', 'Inbox', 'Events', 'Tasks', 'Inquiries',
  'Equipment', 'TimeTracking', 'Employees', 'Fleet', 'Clients', 'Tenders',
]);

/** Ekrany otwierane z działu menu — w menu podświetlony jest ten dział. */
const MENU_SECTION_OF: Record<string, string> = {
  Presentation: 'Presentations',
  MavinciLive: 'MavinciLive',
  Whiteboard: 'Whiteboards',
  ShowcaseOffer: 'Presentations',
  SocialPost: 'SocialMedia',
  SocialQuickPost: 'SocialMedia',
  PortfolioItem: 'Portfolio',
  Materials: 'Drive',
  FinanceScan: 'Drive',
  TimeEmployee: 'TimeTracking',
  Offer: 'Offers',
};

type AnyNavigationState = NavigationState | PartialState<NavigationState>;

/** Ekran na wierzchu (`root`) i dział menu do podświetlenia (`menu`) ze stanu nawigacji. */
export function menuRouteOf(state: AnyNavigationState | undefined): { root?: string; menu?: string } {
  const route = state?.routes[state.index ?? state.routes.length - 1];
  if (!route) return {};
  if (route.name !== 'Main') return { root: route.name, menu: MENU_SECTION_OF[route.name] ?? route.name };
  const tabs = route.state as AnyNavigationState | undefined;
  const tab = tabs?.routes[tabs.index ?? 0]?.name
    ?? (typeof (route.params as { screen?: unknown } | undefined)?.screen === 'string' ? (route.params as { screen: string }).screen : 'Dashboard');
  return { root: 'Main', menu: tab };
}

/**
 * Przejście z menu (stały pasek boczny tabletu): jak menu CRM — zamyka ekrany otwarte nad zakładkami i otwiera dział
 * (bez narastającej historii). Ponowne wybranie otwartego działu nic nie zmienia.
 */
export function navigateFromMenu(screen: string) {
  if (!navigationRef.isReady()) return;
  const root = navigationRef.getRootState();
  const current = menuRouteOf(root);
  if (current.root === screen) return;
  if (root && root.index > 0) navigationRef.dispatch({ ...StackActions.popToTop(), target: root.key });
  if (screen === 'Tasks') {
    navigationRef.navigate('Main', { screen: 'Tasks', params: { screen: 'TasksList', initial: false } });
  } else if (screen === 'Events') {
    navigateToEventsList();
  } else if (screen === 'Inquiries') {
    navigationRef.navigate('Main', { screen: 'Inquiries', params: { screen: 'InquiriesList', initial: false } });
  } else if (MENU_TAB_SCREENS.has(screen)) {
    navigationRef.navigate('Main', { screen });
  } else {
    navigationRef.navigate(screen);
  }
}

/**
 * Lista eventów — z menu, z dashboardu („Zobacz więcej”, skrót „Eventy”) i z powiadomień bez konkretnego eventu. Zawsze
 * lista, nie ostatnio otwarty event: event otwarty z dashboardu zostaje w stosie zakładki „Eventy” (powrót prowadzi na
 * dashboard), więc stos zakładki wraca tu do samej listy.
 */
export function navigateToEventsList() {
  if (!navigationRef.isReady()) return;
  const root = navigationRef.getRootState() as AnyNavigationState | undefined;
  const main = root?.routes.find((route) => route.name === 'Main');
  const tabs = main?.state as AnyNavigationState | undefined;
  const events = tabs?.routes.find((route) => route.name === 'Events');
  const stack = events?.state as AnyNavigationState | undefined;
  const onlyList = !stack || (stack.routes.length === 1 && stack.routes[0]?.name === 'EventsList');
  if (!onlyList && stack && typeof stack.key === 'string') {
    navigationRef.dispatch({ ...CommonActions.reset({ index: 0, routes: [{ name: 'EventsList' }] }), target: stack.key });
    navigationRef.navigate('Main', { screen: 'Events' });
  } else if (!onlyList) {
    // Stos jeszcze niezamontowany (stan częściowy) — przejście do listy po nazwie.
    navigationRef.navigate('Main', { screen: 'Events', params: { screen: 'EventsList' } });
  } else {
    navigationRef.navigate('Main', { screen: 'Events' });
  }
}

/** Tablica spotkania albo eventu (u562): istniejąca albo nowa, od razu na pełnym ekranie (`WhiteboardsScreen`). */
export function navigateToWhiteboard(link: { meetingId?: string; eventId?: string; title?: string }) {
  if (!navigationRef.isReady()) return;
  navigationRef.navigate('Whiteboards', link);
}

export function navigateToChat(conversationId: string) {
  if (navigationRef.isReady()) {
    navigationRef.navigate('Main', {
      screen: 'Messages',
      params: { conversationId, conversationKind: 'employee', chatRequestId: Date.now() },
    });
  }
}

export function navigateToSellerChat(conversationId: string) {
  if (navigationRef.isReady()) {
    navigationRef.navigate('Main', {
      screen: 'Messages',
      params: { conversationId, conversationKind: 'seller', chatRequestId: Date.now() },
    });
  }
}

export function navigateToTask(taskId: string) {
  if (navigationRef.isReady()) {
    navigationRef.navigate('Main', {
      screen: 'Tasks',
      params: { screen: 'TaskDetail', params: { taskId } },
    });
  }
}

/** Szybkie akcje w nagłówku: nowe zadanie — tablica „Moje” otwiera formularz nowego zadania. */
export function navigateToNewTask() {
  if (navigationRef.isReady()) {
    navigationRef.navigate('Main', {
      screen: 'Tasks',
      params: { screen: 'TasksList', params: { create: Date.now() } },
    });
  }
}

/** Szybkie akcje w nagłówku: nowe spotkanie — zakładka „Spotkania” otwiera formularz nowego spotkania. */
export function navigateToNewMeeting() {
  if (navigationRef.isReady()) {
    navigationRef.navigate('Main', { screen: 'Meetings', params: { create: Date.now() } });
  }
}

/** Spotkanie z planu dnia — zakładka „Spotkania” otwiera je po identyfikatorze. */
export function navigateToMeeting(meetingId: string) {
  if (navigationRef.isReady()) {
    navigationRef.navigate('Main', { screen: 'Meetings', params: { meetingId, requestId: Date.now() } });
  }
}

export function navigateToInquiry(taskId: string) {
  if (navigationRef.isReady()) {
    navigationRef.navigate('Main', {
      screen: 'Inquiries',
      params: { screen: 'InquiryDetail', params: { taskId }, initial: false },
    });
  }
}

export function navigateToTenders(tenderId?: string) {
  if (navigationRef.isReady()) {
    navigationRef.navigate('Main', { screen: 'Tenders', params: { tenderId, requestId: Date.now() } });
  }
}

/** Adres CRM w przeglądarce — dla modułów, których aplikacja nie ma (oferty, faktury, ustawienia). */
export const CRM_WEB_URL = (process.env.EXPO_PUBLIC_CRM_URL || 'https://mavinci.pl').replace(/\/+$/, '');

export function openInCrmWeb(path: string) {
  const target = /^https?:\/\//i.test(path) ? path : `${CRM_WEB_URL}${path.startsWith('/') ? '' : '/'}${path}`;
  void Linking.openURL(target).catch(() => undefined);
}

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';

/**
 * Linki z powiadomień sprzedażowych (przypomnienia o przetargach i ofertach, akceptacja oferty,
 * przekazanie do fakturowania). Zwraca true, gdy link został obsłużony.
 */
export function routeSalesUrl(url: string | null | undefined): boolean {
  if (!url) return false;
  if (routeRentalUrl(url)) return true;
  if (routePurchasesUrl(url)) return true;
  if (url === '/crm/events/actions') { openInCrmWeb(url); return true; }
  const inquiry = url.match(new RegExp(`/crm/inquiries/(${UUID})`, 'i'));
  if (inquiry) { navigateToInquiry(inquiry[1]); return true; }
  if (url.startsWith('/crm/tenders')) {
    const tender = url.match(new RegExp(`[?&]tender=(${UUID})`, 'i'));
    navigateToTenders(tender?.[1]);
    return true;
  }
  const event = url.match(new RegExp(`/crm/events/(${UUID})`, 'i'));
  if (event) {
    // np. /crm/events/<id>?tab=overview (kroki realizacji) → zakładka Szczegóły.
    const tab = url.match(/[?&]tab=([a-z_-]+)/i)?.[1];
    // Zakładki handlowe (kalkulacje, umowa, ustalenia, korespondencja, finanse, historia) są tylko w CRM; oferty eventu —
    // zakładka „Oferty” w aplikacji. „Podsumowanie” (?tab=summary) otwiera się w aplikacji (getEventNotificationTab → 'summary').
    if (tab && /^offer$/i.test(tab)) {
      navigateToEvent(event[1], 'offers');
      return true;
    }
    if (tab && /^(calculations|contract|seller-arrangements|correspondence|finances|history)$/i.test(tab)) {
      openInCrmWeb(url);
      return true;
    }
    navigateToEvent(event[1], tab ? getEventNotificationTab({ initial_tab: tab }) : undefined);
    return true;
  }
  // Oferta (akceptacja rabatu, przypomnienia o ofercie) i lista ofert — dział „Oferty” w aplikacji; produkty, szablony — w CRM.
  const offer = url.match(new RegExp(`^/crm/offers/(${UUID})(?:[?#/]|$)`, 'i'));
  if (offer) { navigateToOffer(offer[1]); return true; }
  if (/^\/crm\/offers\/?(\?|$)/i.test(url)) {
    if (navigationRef.isReady()) navigationRef.navigate('Offers');
    return true;
  }
  if (/^\/crm\/(offers|invoices|settings|salespeople)(\/|\?|$)/i.test(url)) { openInCrmWeb(url); return true; }
  // SEO i indeksowanie (lista stron do zgłoszenia w Google na dziś) — ekran „Zgłoszenia w Google”.
  if (/^\/crm\/page\/seo(\/|\?|$)/i.test(url)) {
    const site = url.match(/[?&]site=([a-z0-9.-]+)/i)?.[1]?.toLowerCase();
    if (navigationRef.isReady()) navigationRef.navigate('SeoIndexing', site && site !== 'mavinci.pl' ? { site } : { site: '' });
    return true;
  }
  if (/^\/crm\/marketing\/social(\/|\?|$)/i.test(url)) {
    // Akceptacja, plan, publikacja, komentarze i raport tygodniowy — w aplikacji (karta posta albo ekran Social media).
    const post = url.match(new RegExp(`[?&]post=(${UUID})`, 'i'));
    const comments = /[?&]tab=comments(&|$)/i.test(url);
    if (post) navigateToSocialPost(post[1], comments);
    else if (/[?&]tab=stats(&|$)/i.test(url)) navigateToSocialStats(url.match(new RegExp(`[?&]report=(${UUID})`, 'i'))?.[1]);
    else navigateToSocialMedia(comments);
    return true;
  }
  return false;
}

/** Rental → Wypożyczenia klientom: karta wypożyczenia albo lista. */
export function navigateToRental(rentalId?: string) {
  if (navigationRef.isReady()) {
    navigationRef.navigate('Rental', rentalId ? { rentalId, requestId: Date.now() } : { requestId: Date.now() });
  }
}

/** Adres Rentalu z powiadomienia (`/crm/rental/<id>`, `/crm/rental`); wynajem od podwykonawców — w CRM. Zwraca true, gdy obsłużony. */
export function routeRentalUrl(url: string | null | undefined): boolean {
  if (!url || !/^\/crm\/rental(\/|\?|$)/i.test(url)) return false;
  if (/^\/crm\/rental\/subcontractors/i.test(url)) { openInCrmWeb(url); return true; }
  navigateToRental(url.match(new RegExp(`^/crm/rental/(${UUID})`, 'i'))?.[1]);
  return true;
}

/** Zakupy: rozliczenie pracownika (`employee`), własny miesiąc albo sam ekran. */
export function navigateToPurchases(params: { employee?: string; year?: number; month?: number } = {}) {
  if (navigationRef.isReady()) {
    navigationRef.navigate('Purchases', { ...params, requestId: Date.now() });
  }
}

/** Adres Zakupów z powiadomienia (`/crm/purchases?employee=…&year=…&month=…`, `?year=…&month=…`). Zwraca true, gdy obsłużony. */
export function routePurchasesUrl(url: string | null | undefined): boolean {
  if (!url || !/^\/crm\/purchases(\/|\?|$)/i.test(url)) return false;
  const employee = url.match(new RegExp(`[?&]employee=(${UUID})`, 'i'))?.[1];
  const year = Number(url.match(/[?&]year=(\d{4})(&|$)/)?.[1]);
  const month = Number(url.match(/[?&]month=(\d{1,2})(&|$)/)?.[1]);
  navigateToPurchases(year && month ? { employee, year, month } : {});
  return true;
}

export function navigateToSocialMedia(comments = false) {
  if (navigationRef.isReady()) {
    navigationRef.navigate('SocialMedia', comments ? { segment: 'comments' } : undefined);
  }
}

/** Zakładka „Statystyki” z raportem tygodniowym (powiadomienie „Raport tygodniowy social media”). */
export function navigateToSocialStats(reportId?: string) {
  if (navigationRef.isReady()) {
    navigationRef.navigate('SocialMedia', { segment: 'stats', ...(reportId ? { report: reportId } : {}) });
  }
}

export function navigateToSocialPost(postId: string, comments = false) {
  if (navigationRef.isReady()) {
    navigationRef.navigate('SocialPost', { postId, comments });
  }
}

/** Strona oferty (dział „Oferty”). */
export function navigateToOffer(offerId: string) {
  if (navigationRef.isReady()) navigationRef.navigate('Offer', { offerId });
}

export function navigateToEvent(eventId: string, initialTab?: EventNotificationTab) {
  if (navigationRef.isReady()) {
    navigationRef.navigate('Main', {
      screen: 'Events',
      params: { screen: 'EventDetail', params: { eventId, initialTab } },
    });
  }
}

export function navigateToMessagesTab() {
  if (navigationRef.isReady()) {
    navigationRef.navigate('Main', { screen: 'Messages' });
  }
}

export function navigateToInbox() {
  if (navigationRef.isReady()) {
    navigationRef.navigate('Main', { screen: 'Inbox' });
  }
}

export function navigateToClients() {
  if (navigationRef.isReady()) {
    navigationRef.navigate('Main', { screen: 'Clients' });
  }
}

export function navigateToNotifications() {
  if (navigationRef.isReady()) {
    navigationRef.navigate('Notifications');
  }
}

/**
 * Wiadomość otwarta z powiadomienia: pod nią lista poczty (Wiadomości), więc „Wstecz” i gest powrotu wracają do skrzynki,
 * a nie na zakładkę, która była akurat otwarta. Tylko gdy nad zakładkami nie ma innego ekranu (np. pisanej wiadomości).
 */
function showInboxUnderneath() {
  const root = navigationRef.getRootState();
  const top = root?.routes[root.index ?? 0]?.name;
  if (top === 'Main') navigationRef.navigate('Main', { screen: 'Inbox' });
}

/** `overInbox` — z powiadomienia (lista poczty pod wiadomością); z karty zapytania — powrót do karty. */
export function navigateToEmailMessage(messageId: string, type: 'received' | 'sent' = 'received', options: { overInbox?: boolean } = {}) {
  if (navigationRef.isReady()) {
    if (options.overInbox) showInboxUnderneath();
    navigationRef.navigate('EmailMessageDetail', { messageId, type });
  }
}

export function navigateToInboundEvent(eventId: string) {
  if (navigationRef.isReady()) {
    navigationRef.navigate('InboundEventDetail', { eventId });
  }
}

export function navigateToContactMessage(messageId: string, options: { overInbox?: boolean } = {}) {
  if (navigationRef.isReady()) {
    if (options.overInbox) showInboxUnderneath();
    navigationRef.navigate('ContactMessageDetail', { messageId });
  }
}

export function navigateToCalendarTab() {
  if (navigationRef.isReady()) {
    navigationRef.navigate('Main', { screen: 'Calendar' });
  }
}

function isMeetingTarget(d: NotificationTargetData): boolean {
  const url = d.action_url ?? '';
  return (
    d.type === 'meeting_reminder' ||
    d.entity_type === 'meeting' ||
    d.category === 'meetings' ||
    d.category === 'meeting' ||
    d.category === 'calendar' ||
    url.includes('/calendar/meeting') ||
    url.includes('/meetings')
  );
}

function isInquiryTarget(d: NotificationTargetData): boolean {
  const url = d.action_url ?? '';
  return (
    d.type === 'inquiry' ||
    d.type === 'inquiry_reminder' ||
    d.entity_type === 'inquiry' ||
    d.category === 'inquiries' ||
    d.category === 'inquiry' ||
    url.includes('/inquir')
  );
}

/**
 * Central router for a tapped notification. Opens the specific detail screen for
 * chat / task / inquiry / event / messages. Meetings need the Calendar tab's local
 * state, so this returns the meetingId and lets MainTabNavigator open it.
 */
export async function routeNotification(
  d: NotificationTargetData,
): Promise<{ meetingId: string | null }> {
  let target = d;
  const directSellerId = getSellerChatTarget(d);
  if (directSellerId) {
    navigateToSellerChat(directSellerId);
    return { meetingId: null };
  }

  // Older webhook banners did not contain inbound_event_id. Resolve it from the
  // stored CRM notification so an already delivered banner can still open details.
  if (d.notification_id && !d.inbound_event_id && !d.workflow) {
    const { data: notification } = await supabase
      .from('notifications')
      .select('category, related_entity_type, related_entity_id, action_url, metadata')
      .eq('id', d.notification_id)
      .maybeSingle();

    if (notification) {
      const metadata = notification.metadata as Record<string, unknown> | null;
      target = {
        ...d,
        metadata: d.metadata || metadata,
        category: d.category || notification.category || undefined,
        entity_type: d.entity_type || notification.related_entity_type || undefined,
        entity_id: d.entity_id || notification.related_entity_id || undefined,
        action_url: d.action_url || notification.action_url || undefined,
        inbound_event_id:
          d.inbound_event_id ||
          (typeof metadata?.inbound_event_id === 'string' ? metadata.inbound_event_id : undefined),
      };
    }
  }

  const sellerId = getSellerChatTarget(target);
  if (sellerId) {
    navigateToSellerChat(sellerId);
    return { meetingId: null };
  }

  if (isMeetingTarget(target)) {
    return { meetingId: target.meetingId || target.entity_id || null };
  }

  if (target.type === 'chat_message' && target.conversation_id) {
    navigateToChat(target.conversation_id);
    return { meetingId: null };
  }

  const url = target.action_url ?? '';
  const timeDiscussion = url.match(/\/crm\/time-tracking\/[0-9a-f-]{36}\?[^#]*discussion=([0-9a-f-]{36})/i);
  if (timeDiscussion && navigationRef.isReady()) {
    navigationRef.navigate('Main', { screen: 'TimeTracking', params: { discussionEntryId: timeDiscussion[1], discussionRequestId: Date.now() } });
    return { meetingId: null };
  }


  // The explicit message type in the URL is more reliable for legacy
  // notifications whose related_entity_type was saved incorrectly.
  const receivedEmailUrlMatch = url.match(
    /\/crm\/messages\/([0-9a-f-]{36})\?[^#]*type=received(?:&|$)/i,
  );
  if (receivedEmailUrlMatch?.[1]) {
    navigateToEmailMessage(receivedEmailUrlMatch[1], 'received', { overInbox: true });
    return { meetingId: null };
  }

  const contactUrlMatch = url.match(
    /\/crm\/messages\/([0-9a-f-]{36})\?[^#]*type=contact_form(?:&|$)/i,
  );
  if (contactUrlMatch?.[1]) {
    navigateToContactMessage(contactUrlMatch[1], { overInbox: true });
    return { meetingId: null };
  }

  if (target.inbound_event_id) {
    navigateToInboundEvent(target.inbound_event_id);
    return { meetingId: null };
  }

  if (target.entity_type === 'contact_messages' && target.entity_id) {
    navigateToContactMessage(target.entity_id, { overInbox: true });
    return { meetingId: null };
  }

  if (target.entity_type === 'received_email' && target.entity_id) {
    navigateToEmailMessage(target.entity_id, 'received', { overInbox: true });
    return { meetingId: null };
  }

  const emailUrlMatch = url.match(/\/crm\/messages\/([0-9a-f-]{36})/i);
  if (emailUrlMatch?.[1]) {
    navigateToEmailMessage(emailUrlMatch[1], 'received', { overInbox: true });
    return { meetingId: null };
  }

  // Rental: karta wypożyczenia (powiadomienia `rental` mają related_entity_id i adres `/crm/rental/<id>`).
  if (routeRentalUrl(url)) return { meetingId: null };
  // Zakupy: rozliczenie pracownika albo własny miesiąc (`/crm/purchases?…`).
  if (routePurchasesUrl(url)) return { meetingId: null };

  // Przetargi, oferty, zapytania i wydarzenia wskazane tylko w adresie (bez related_entity_id).
  if (!target.entity_id && !target.inquiry_id && !target.task_id && routeSalesUrl(url)) {
    return { meetingId: null };
  }

  if (isInquiryTarget(target)) {
    const id = target.inquiry_id || target.entity_id || target.task_id
      || url.match(new RegExp(`/crm/inquiries/(${UUID})`, 'i'))?.[1];
    if (id) navigateToInquiry(id);
    return { meetingId: null };
  }

  if (
    target.type === 'task' ||
    target.type === 'task_assignment' ||
    target.entity_type === 'task' ||
    target.category === 'tasks' ||
    url.includes('/crm/tasks/')
  ) {
    const id = target.task_id || target.entity_id;
    if (id) navigateToTask(id);
    return { meetingId: null };
  }

  if (
    target.entity_type === 'event' ||
    target.category === 'events' ||
    target.category === 'team' ||
    url.includes('/crm/events/')
  ) {
    if (target.entity_id) {
      navigateToEvent(target.entity_id, getEventNotificationTab(target));
    }
    return { meetingId: null };
  }

  if (target.entity_type === 'vehicle' || url.includes('/crm/fleet/')) {
    navigateToNotifications();
    return { meetingId: null };
  }

  if (url.includes('/crm/contacts')) {
    navigateToClients();
    return { meetingId: null };
  }

  if (
    target.category === 'messages' ||
    target.category === 'contact_form' ||
    url.includes('/crm/messages')
  ) {
    navigateToInbox();
    return { meetingId: null };
  }

  return { meetingId: null };
}
