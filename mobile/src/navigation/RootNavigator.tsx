import React from 'react';
import { NavigationContainer } from '@react-navigation/native';
import { menuRouteOf, navigateFromMenu, navigationRef } from './navigationRef';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { useAuth } from '../contexts/AuthContext';
import { ActivityIndicator, TouchableOpacity, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { appPalette, colors, typography } from '../theme';
import { TabletSidebar } from '../components/CustomDrawer';
import { useTabletLayout } from '../hooks/useTabletLayout';
import StackBackButton, { usesStackBackButton } from './StackBackButton';

import LoginScreen from '../screens/LoginScreen';
import MainTabNavigator from './MainTabNavigator';
import MavinciLiveScreen from '../screens/MavinciLiveScreen';
import WhiteboardsScreen from '../screens/WhiteboardsScreen';
import WhiteboardScreen from '../screens/WhiteboardScreen';
import NotificationsScreen from '../screens/NotificationsScreen';
import EmailMessageDetailScreen from '../screens/EmailMessageDetailScreen';
import MailComposeScreen, { type MailComposeMode } from '../screens/MailComposeScreen';
import InboundEventDetailScreen from '../screens/InboundEventDetailScreen';
import ContactMessageDetailScreen from '../screens/ContactMessageDetailScreen';
import MyCommissionsScreen from '../screens/MyCommissionsScreen';
import SellerCockpitScreen from '../screens/SellerCockpitScreen';
import SellerDetailScreen from '../screens/SellerDetailScreen';
import SellerHelpScreen from '../screens/SellerHelpScreen';
import SocialMediaScreen from '../screens/SocialMediaScreen';
import SocialPostScreen from '../screens/SocialPostScreen';
import SocialQuickPostScreen from '../screens/SocialQuickPostScreen';
import PortfolioScreen from '../screens/PortfolioScreen';
import PortfolioItemScreen from '../screens/PortfolioItemScreen';
import SeoIndexingScreen from '../screens/SeoIndexingScreen';
import PresentationsScreen from '../screens/PresentationsScreen';
import PresentationScreen from '../screens/PresentationScreen';
import ShowcaseOfferScreen, { type ShowcaseOfferRouteParams } from '../screens/ShowcaseOfferScreen';
import MaterialsScreen from '../screens/MaterialsScreen';
import DriveScreen from '../screens/DriveScreen';
import RentalScreen from '../screens/RentalScreen';
import PurchasesScreen from '../screens/PurchasesScreen';
import FinanceScanScreen from '../screens/FinanceScanScreen';
import TimeEmployeeScreen from '../screens/TimeEmployeeScreen';
import type { TimePeriodKind } from '../lib/timeTrackingApi';
import PdfViewerScreen from '../screens/PdfViewerScreen';
import OfferWizardScreen, { type OfferWizardRouteParams } from '../screens/OfferWizardScreen';
import EventCreateScreen, { type EventCreateRouteParams } from '../screens/EventCreateScreen';
import OffersScreen from '../screens/OffersScreen';
import OfferScreen, { type OfferRouteParams } from '../screens/OfferScreen';
import OfferItemScreen, { type OfferItemRouteParams } from '../screens/OfferItemScreen';
import type { DriveSection } from '../lib/driveShared';

export type RootStackParamList = {
  Login: undefined;
  Main: undefined;
  Notifications: undefined;
  /** Wiadomość e-mail; `type` — odebrana (domyślnie) albo wysłana. */
  EmailMessageDetail: { messageId: string; type?: 'received' | 'sent' };
  /** Nowa wiadomość, odpowiedź, odpowiedź wszystkim albo przekazanie (`messageId` + `type` — wiadomość, do której się odnosi). */
  MailCompose: { mode: MailComposeMode; messageId?: string; type?: 'received' | 'sent' | 'contact_form'; accountId?: string; to?: string; subject?: string } | undefined;
  InboundEventDetail: { eventId: string };
  ContactMessageDetail: { messageId: string };
  MyCommissions: undefined;
  SellerCockpit: undefined;
  SellerDetail: { sellerId: string; contactId: string | null; name: string; organization: string | null };
  /** Instrukcja opiekuna sprzedawców; `chapter` — rozdział otwarty na start (id z managerHelp.ts). */
  SellerHelp: { chapter?: string; audience?: 'manager' | 'presentations' } | undefined;
  /** Marketing → Social media: akceptacja szkiców, plan publikacji, biblioteka zdjęć marki. */
  SocialMedia: { segment?: 'comments' | 'stats'; report?: string } | undefined;
  /** `comments` — z powiadomienia o komentarzach (przewinięcie do komentarzy). */
  SocialPost: { postId: string; comments?: boolean };
  /** Szybki post lub relacja z szablonu; parametry — zdjęcie z biblioteki, marka i wydarzenie; `kind: 'story'` — relacja (u505). */
  SocialQuickPost: {
    companyId?: string | null; assetId?: string; assetThumb?: string | null; eventId?: string | null; eventName?: string | null;
    kind?: 'post' | 'story';
    /** Wideo z biblioteki (u506): rodzaj i długość (ms). */
    assetKind?: string; assetDuration?: number | null;
  } | undefined;
  /** Marketing → Realizacje: portfolio strony (kopie robocze, SEO, publikacja). */
  /** `eventId` — szkic realizacji z karty eventu („Dodaj realizację do portfolio”). */
  Portfolio: { eventId?: string } | undefined;
  PortfolioItem: { id: string };
  /** Strona → „Zgłoszenia w Google”: lista stron do zgłoszenia na dziś, plan kolejnych dni, harmonogram (powiadomienie `/crm/page/seo`). */
  /** `site` — domena strony marki (eventrulers.pl…; bez niej — mavinci.pl). */
  SeoIndexing: { site?: string } | undefined;
  /** Strefa sprzedawcy → Prezentacje: działy i karty na spotkania z klientami (podgląd jak u klienta). */
  Presentations: undefined;
  Presentation: { id: string; title?: string };
  /** Mavinci LIVE: pełny ekran sterowania realizacją (iPad), powrót przyciskiem „CRM”. */
  MavinciLive: undefined;
  /** Tablice (u562): lista; `meetingId` / `eventId` — od razu tablica spotkania/eventu (istniejąca albo nowa). */
  Whiteboards: { meetingId?: string; eventId?: string; title?: string } | undefined;
  /** Tablica na pełnym ekranie (WebView strony CRM `/tablica/<id>`), na żywo z komputerami i Makiem. */
  Whiteboard: { id: string; title?: string };
  /**
   * Oferta ze spotkania (koszyk z pokazu, klient, utworzenie oferty i PDF); `configure` — konfigurator sceny lub ekranu LED na start;
   * `inquiry` — oferta do zapytania z karty zapytania (klient i zapytanie od razu w szkicu).
   */
  ShowcaseOffer: ShowcaseOfferRouteParams;
  /** Materiały — baza plików firmy (marki, foldery, podgląd, udostępnianie, wgrywanie); `folder` — folder otwarty na start. */
  Materials: { company?: string; folder?: string } | undefined;
  /** Dysk — chmura firmy jak w CRM, na Macu i w Finderze (Eventy, Materiały, Oferty, Kalkulacje, Umowy, Magazyn); `section`, `node` — folder na start. */
  Drive: { section?: DriveSection; node?: string } | undefined;
  /** Rental → Wypożyczenia klientom (lista i karta; `rentalId` — karta z powiadomienia, `requestId` — ponowne otwarcie listy). */
  Rental: { rentalId?: string; requestId?: number } | undefined;
  /**
   * Zakupy → „Moje wydatki” i rozliczenia pracowników; z powiadomienia: `employee` + `year` + `month` — rozliczenie pracownika,
   * `year` + `month` — własny miesiąc (`requestId` — ponowne otwarcie).
   */
  Purchases: { employee?: string; year?: number; month?: number; requestId?: number } | undefined;
  /** Dysk → „Skanuj dokument”: zdjęcia stron → PDF w wybranym folderze Finansów (Koszty, Dokumenty spółki, umowa stała). */
  /** `settlementEventId` — skan dokumentu spoza KSeF z podsumowania eventu (po zapisie powrót do przypisania). */
  FinanceScan: { settlementEventId?: string } | undefined;
  /** Czas pracy → pracownik (administrator): wpisy, czas według zadań, historia zmian; `kind`, `offset` — okres z raportu zespołu. */
  TimeEmployee: { employeeId: string; name?: string; kind?: TimePeriodKind; offset?: number };
  /** PDF na ekranie (iOS; Android otwiera PDF w systemowej przeglądarce — `openPdf` w `lib/driveApi.ts`). */
  PdfViewer: { url: string; title?: string };
  /** Kreator oferty dla eventu (karta eventu → „Nowa oferta”): klient, dane, katalog, podsumowanie, potem PDF i wysyłka. */
  OfferWizard: OfferWizardRouteParams;
  /** „Nowy event” (lista eventów): szczegóły → oferta (kreator oferty) → sprzęt, potem karta nowego eventu. */
  EventCreate: EventCreateRouteParams;
  /** Dział „Oferty” (menu): lista ofert, „Nowa oferta” z wyborem eventu. */
  Offers: undefined;
  /** Strona oferty; `created` — po kreatorze (PDF od razu), `send` — okno wysyłki od razu. */
  Offer: OfferRouteParams;
  /** Dodawanie (bez `itemId`) albo edycja pozycji oferty. */
  OfferItem: OfferItemRouteParams;
  EventDetail: {
    eventId: string;
  };
};

const Stack = createNativeStackNavigator<RootStackParamList>();

/** Ekrany pełnoekranowe bez stałego paska bocznego tabletu (prezentacja u klienta — cały ekran dla karty). */
const SIDEBAR_HIDDEN = new Set(['Presentation', 'MavinciLive', 'Whiteboard']);

export default function RootNavigator() {
  const { session, loading } = useAuth();
  const { sidebar } = useTabletLayout();
  const [route, setRoute] = React.useState<{ root?: string; menu?: string }>({});
  const trackRoute = React.useCallback(() => {
    const next = menuRouteOf(navigationRef.isReady() ? navigationRef.getRootState() : undefined);
    setRoute((prev) => (prev.root === next.root && prev.menu === next.menu ? prev : next));
  }, []);
  // Tablet w poziomie: menu zawsze widoczne obok treści (jak CRM na komputerze); w pionie i na telefonie — „burger” w nagłówku.
  const showSidebar = !!session && sidebar && !SIDEBAR_HIDDEN.has(route.root ?? '');

  if (loading) {
    return (
      <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: colors.background.primary }}>
        <ActivityIndicator size="large" color={colors.primary.gold} />
      </View>
    );
  }

  return (
    <NavigationContainer
      ref={navigationRef}
      onReady={trackRoute}
      onStateChange={trackRoute}
      theme={{
        dark: appPalette().scheme === 'dark',
        colors: {
          primary: colors.primary.gold,
          background: colors.background.primary,
          card: colors.background.secondary,
          text: colors.text.primary,
          border: colors.border.default,
          notification: colors.status.error,
        },
      }}
    >
      <View style={{ flex: 1, flexDirection: 'row', backgroundColor: colors.background.primary }}>
        {showSidebar && <TabletSidebar currentScreen={route.menu} onNavigate={navigateFromMenu} />}
        <View style={{ flex: 1 }}>
          <Stack.Navigator screenOptions={({ navigation }) => ({
            headerShown: false,
            // Przycisk powrotu „Wstecz” (zamiast nazwy trasy „Main” przy ekranach otwieranych z zakładek).
            headerBackTitle: 'Wstecz',
            headerTitleStyle: {
              fontFamily: typography.fontFamilies.heading,
              fontWeight: '400',
            },
            // iOS 26: systemowy „Wstecz” działał tylko raz (react-native-screens 4.16) — własny przycisk (`StackBackButton.tsx`).
            ...(usesStackBackButton ? {
              headerLeft: ({ canGoBack, tintColor }: { canGoBack?: boolean; tintColor?: string }) => (canGoBack
                ? <StackBackButton tintColor={tintColor} onPress={() => navigation.goBack()} />
                : null),
            } : {}),
          })}>
            {session ? (
              <>
                <Stack.Screen name="Main" component={MainTabNavigator} />
                <Stack.Screen
                  name="Notifications"
                  component={NotificationsScreen}
                  options={{
                    headerShown: true,
                    title: 'Powiadomienia'.toLocaleUpperCase('pl-PL'),
                    headerStyle: {
                      backgroundColor: colors.background.secondary,
                    },
                    headerTintColor: colors.text.primary,
                  }}
                />
                <Stack.Screen
                  name="EmailMessageDetail"
                  component={EmailMessageDetailScreen}
                  options={{
                    headerShown: true,
                    title: 'Wiadomość e-mail'.toLocaleUpperCase('pl-PL'),
                    headerStyle: { backgroundColor: colors.background.secondary },
                    headerTintColor: colors.text.primary,
                  }}
                />
                <Stack.Screen
                  name="MailCompose"
                  component={MailComposeScreen}
                  options={{
                    headerShown: true,
                    title: 'Nowa wiadomość'.toLocaleUpperCase('pl-PL'),
                    headerStyle: { backgroundColor: colors.background.secondary },
                    headerTintColor: colors.text.primary,
                  }}
                />
                <Stack.Screen
                  name="InboundEventDetail"
                  component={InboundEventDetailScreen}
                  options={{
                    headerShown: true,
                    title: 'Wiadomość z formularza'.toLocaleUpperCase('pl-PL'),
                    headerStyle: { backgroundColor: colors.background.secondary },
                    headerTintColor: colors.text.primary,
                  }}
                />
                <Stack.Screen
                  name="ContactMessageDetail"
                  component={ContactMessageDetailScreen}
                  options={{
                    headerShown: true,
                    title: 'Wiadomość kontaktowa'.toLocaleUpperCase('pl-PL'),
                    headerStyle: { backgroundColor: colors.background.secondary },
                    headerTintColor: colors.text.primary,
                  }}
                />
                <Stack.Screen
                  name="MyCommissions"
                  component={MyCommissionsScreen}
                  options={{
                    headerShown: true,
                    title: 'Moje prowizje'.toLocaleUpperCase('pl-PL'),
                    headerStyle: { backgroundColor: colors.background.secondary },
                    headerTintColor: colors.text.primary,
                  }}
                />
                <Stack.Screen
                  name="SellerCockpit"
                  component={SellerCockpitScreen}
                  options={({ navigation }) => ({
                    headerShown: true,
                    title: 'Moi sprzedawcy'.toLocaleUpperCase('pl-PL'),
                    headerStyle: { backgroundColor: colors.background.secondary },
                    headerTintColor: colors.text.primary,
                    headerRight: () => (
                      <HelpButton onPress={() => navigation.navigate('SellerHelp', { chapter: 'kokpit' })} />
                    ),
                  })}
                />
                <Stack.Screen
                  name="SellerDetail"
                  component={SellerDetailScreen}
                  options={({ navigation }) => ({
                    headerShown: true,
                    title: 'Sprzedawca'.toLocaleUpperCase('pl-PL'),
                    headerStyle: { backgroundColor: colors.background.secondary },
                    headerTintColor: colors.text.primary,
                    headerRight: () => (
                      <HelpButton onPress={() => navigation.navigate('SellerHelp', { chapter: 'nowy-sprzedawca' })} />
                    ),
                  })}
                />
                <Stack.Screen
                  name="SellerHelp"
                  component={SellerHelpScreen}
                  options={({ route }) => ({
                    headerShown: true,
                    title: (route.params?.audience === 'presentations' ? 'Prezentacje — instrukcja' : 'Instrukcja opiekuna').toLocaleUpperCase('pl-PL'),
                    headerStyle: { backgroundColor: colors.background.secondary },
                    headerTintColor: colors.text.primary,
                  })}
                />
                <Stack.Screen
                  name="SocialMedia"
                  component={SocialMediaScreen}
                  options={{
                    headerShown: true,
                    title: 'Social media'.toLocaleUpperCase('pl-PL'),
                    headerStyle: { backgroundColor: colors.background.secondary },
                    headerTintColor: colors.text.primary,
                  }}
                />
                <Stack.Screen
                  name="SocialPost"
                  component={SocialPostScreen}
                  options={{
                    headerShown: true,
                    title: 'Post'.toLocaleUpperCase('pl-PL'),
                    headerStyle: { backgroundColor: colors.background.secondary },
                    headerTintColor: colors.text.primary,
                  }}
                />
                <Stack.Screen
                  name="SocialQuickPost"
                  component={SocialQuickPostScreen}
                  options={{
                    headerShown: true,
                    title: 'Szybki post'.toLocaleUpperCase('pl-PL'),
                    headerStyle: { backgroundColor: colors.background.secondary },
                    headerTintColor: colors.text.primary,
                  }}
                />
                <Stack.Screen
                  name="Portfolio"
                  component={PortfolioScreen}
                  options={{
                    headerShown: true,
                    title: 'Realizacje'.toLocaleUpperCase('pl-PL'),
                    headerStyle: { backgroundColor: colors.background.secondary },
                    headerTintColor: colors.text.primary,
                  }}
                />
                <Stack.Screen
                  name="PortfolioItem"
                  component={PortfolioItemScreen}
                  options={{
                    headerShown: true,
                    title: 'Realizacja'.toLocaleUpperCase('pl-PL'),
                    headerStyle: { backgroundColor: colors.background.secondary },
                    headerTintColor: colors.text.primary,
                  }}
                />
                <Stack.Screen
                  name="SeoIndexing"
                  component={SeoIndexingScreen}
                  options={{
                    headerShown: true,
                    title: 'Zgłoszenia w Google'.toLocaleUpperCase('pl-PL'),
                    headerStyle: { backgroundColor: colors.background.secondary },
                    headerTintColor: colors.text.primary,
                  }}
                />
                <Stack.Screen
                  name="Presentations"
                  component={PresentationsScreen}
                  options={({ navigation }) => ({
                    headerShown: true,
                    title: 'Prezentacje'.toLocaleUpperCase('pl-PL'),
                    headerStyle: { backgroundColor: colors.background.secondary },
                    headerTintColor: colors.text.primary,
                    headerRight: () => (
                      <HelpButton label="Instrukcja prezentacji z przykładem" onPress={() => navigation.navigate('SellerHelp', { audience: 'presentations' })} />
                    ),
                  })}
                />
                <Stack.Screen
                  name="MavinciLive"
                  component={MavinciLiveScreen}
                  options={{ headerShown: false, gestureEnabled: false }}
                />
                <Stack.Screen
                  name="Whiteboards"
                  component={WhiteboardsScreen}
                  options={{
                    headerShown: true,
                    title: 'Tablice'.toLocaleUpperCase('pl-PL'),
                    headerStyle: { backgroundColor: colors.background.secondary },
                    headerTintColor: colors.text.primary,
                  }}
                />
                <Stack.Screen
                  name="Whiteboard"
                  component={WhiteboardScreen}
                  options={{ headerShown: false, gestureEnabled: false }}
                />
                <Stack.Screen
                  name="Presentation"
                  component={PresentationScreen}
                  options={({ route }) => ({
                    headerShown: true,
                    title: (route.params?.title || 'Prezentacja').toLocaleUpperCase('pl-PL'),
                    headerStyle: { backgroundColor: colors.background.secondary },
                    headerTintColor: colors.text.primary,
                  })}
                />
                <Stack.Screen
                  name="ShowcaseOffer"
                  component={ShowcaseOfferScreen}
                  options={{
                    headerShown: true,
                    title: 'Oferta dla klienta'.toLocaleUpperCase('pl-PL'),
                    headerStyle: { backgroundColor: colors.background.secondary },
                    headerTintColor: colors.text.primary,
                  }}
                />
                <Stack.Screen
                  name="Materials"
                  component={MaterialsScreen}
                  options={{
                    headerShown: true,
                    title: 'Materiały'.toLocaleUpperCase('pl-PL'),
                    headerStyle: { backgroundColor: colors.background.secondary },
                    headerTintColor: colors.text.primary,
                  }}
                />
                <Stack.Screen
                  name="Drive"
                  component={DriveScreen}
                  options={{
                    headerShown: true,
                    title: 'Dysk'.toLocaleUpperCase('pl-PL'),
                    headerStyle: { backgroundColor: colors.background.secondary },
                    headerTintColor: colors.text.primary,
                  }}
                />
                <Stack.Screen
                  name="Rental"
                  component={RentalScreen}
                  options={{
                    headerShown: true,
                    title: 'Rental'.toLocaleUpperCase('pl-PL'),
                    headerStyle: { backgroundColor: colors.background.secondary },
                    headerTintColor: colors.text.primary,
                  }}
                />
                <Stack.Screen
                  name="Purchases"
                  component={PurchasesScreen}
                  options={{
                    headerShown: true,
                    title: 'Zakupy'.toLocaleUpperCase('pl-PL'),
                    headerStyle: { backgroundColor: colors.background.secondary },
                    headerTintColor: colors.text.primary,
                  }}
                />
                <Stack.Screen
                  name="FinanceScan"
                  component={FinanceScanScreen}
                  options={{
                    headerShown: true,
                    title: 'Skanuj dokument'.toLocaleUpperCase('pl-PL'),
                    headerStyle: { backgroundColor: colors.background.secondary },
                    headerTintColor: colors.text.primary,
                  }}
                />
                <Stack.Screen
                  name="TimeEmployee"
                  component={TimeEmployeeScreen}
                  options={({ route }) => ({
                    headerShown: true,
                    title: (route.params?.name || 'Czas pracy').toLocaleUpperCase('pl-PL'),
                    headerStyle: { backgroundColor: colors.background.secondary },
                    headerTintColor: colors.text.primary,
                  })}
                />
                <Stack.Screen
                  name="Offers"
                  component={OffersScreen}
                  options={{
                    headerShown: true,
                    title: 'Oferty'.toLocaleUpperCase('pl-PL'),
                    headerStyle: { backgroundColor: colors.background.secondary },
                    headerTintColor: colors.text.primary,
                  }}
                />
                <Stack.Screen
                  name="Offer"
                  component={OfferScreen}
                  options={{
                    headerShown: true,
                    title: 'Oferta'.toLocaleUpperCase('pl-PL'),
                    headerStyle: { backgroundColor: colors.background.secondary },
                    headerTintColor: colors.text.primary,
                  }}
                />
                <Stack.Screen
                  name="OfferItem"
                  component={OfferItemScreen}
                  options={{
                    headerShown: true,
                    title: 'Pozycja oferty'.toLocaleUpperCase('pl-PL'),
                    headerStyle: { backgroundColor: colors.background.secondary },
                    headerTintColor: colors.text.primary,
                  }}
                />
                <Stack.Screen
                  name="EventCreate"
                  component={EventCreateScreen}
                  options={{
                    headerShown: true,
                    title: 'Nowy event'.toLocaleUpperCase('pl-PL'),
                    headerStyle: { backgroundColor: colors.background.secondary },
                    headerTintColor: colors.text.primary,
                  }}
                />
                <Stack.Screen
                  name="OfferWizard"
                  component={OfferWizardScreen}
                  options={{
                    headerShown: true,
                    title: 'Nowa oferta'.toLocaleUpperCase('pl-PL'),
                    headerStyle: { backgroundColor: colors.background.secondary },
                    headerTintColor: colors.text.primary,
                  }}
                />
                <Stack.Screen
                  name="PdfViewer"
                  component={PdfViewerScreen}
                  options={({ route }) => ({
                    headerShown: true,
                    title: route.params?.title || 'PDF',
                    headerStyle: { backgroundColor: colors.background.secondary },
                    headerTintColor: colors.text.primary,
                  })}
                />
              </>
            ) : (
              <Stack.Screen name="Login" component={LoginScreen} />
            )}
          </Stack.Navigator>
        </View>
      </View>
    </NavigationContainer>
  );
}

/** „?” w nagłówku — instrukcja opiekuna albo prezentacji (ta sama treść co w CRM i na Macu). */
function HelpButton({ onPress, label = 'Instrukcja opiekuna sprzedawców' }: { onPress: () => void; label?: string }) {
  return (
    <TouchableOpacity
      onPress={onPress}
      hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
      accessibilityRole="button"
      accessibilityLabel={label}
    >
      <Feather name="help-circle" size={20} color={colors.primary.gold} />
    </TouchableOpacity>
  );
}
