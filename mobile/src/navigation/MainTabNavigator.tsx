import React, { useState, useEffect } from 'react';
import { useForegroundEffect } from '../hooks/useForegroundEffect';
import { createRefreshQueue } from '../lib/refreshQueue';
import { TouchableOpacity, View, Text, Image } from 'react-native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { useNavigation, NavigatorScreenParams } from '@react-navigation/native';
import { Feather } from '@expo/vector-icons';
import * as Notifications from 'expo-notifications';
import { colors, typography } from '../theme';
import { supabase } from '../lib/supabase';
import { useAuth } from '../contexts/AuthContext';
import { canView } from '../lib/permissions';

import DashboardScreen from '../screens/DashboardScreen';
import CalendarScreen from '../screens/CalendarScreen';
import MeetingsScreen from '../screens/MeetingsScreen';
import ProfileScreen from '../screens/ProfileScreen';
import SettingsScreen from '../screens/SettingsScreen';
import MessagesStackNavigator from './MessagesStackNavigator';
import TasksStackNavigator from './TasksStackNavigator';
import EventsStackNavigator from './EventsStackNavigator';
import EquipmentStackNavigator from './EquipmentStackNavigator';
import InquiriesStackNavigator, { InquiriesStackParamList } from './InquiriesStackNavigator';
import TimeTrackingScreen from '../screens/TimeTrackingScreen';
import EmployeesScreen from '../screens/EmployeesScreen';
import FleetScreen from '../screens/FleetScreen';
import ClientsScreen from '../screens/ClientsScreen';
import TendersScreen from '../screens/TendersScreen';
import MessagesScreen from '../screens/MessagesScreen';
import CustomDrawer, { setMenuBadge } from '../components/CustomDrawer';
import QuickActions from '../components/QuickActions';
import { useTabletLayout } from '../hooks/useTabletLayout';
import { useUnreadChatCount } from '../services/chatNotifications';
import { useUnreadMailCount } from '../hooks/useUnreadMailCount';
import { consumeNotificationTarget } from '../../App';
import { routeNotification, navigateToMeeting, NotificationTargetData } from './navigationRef';
import { handleEventInvitationNotificationAction, handleInquiryFollowupNotificationAction } from '../services/pushNotifications';
import { listenWidgetLinks } from '../lib/widgetLinks';

export type MainTabParamList = {
  Dashboard: undefined;
  Calendar: undefined;
  Meetings: undefined;
  Profile: undefined;
  Settings: undefined;
  Messages: undefined;
  Inbox: undefined;
  Events: undefined;
  Tasks: undefined;
  Inquiries: NavigatorScreenParams<InquiriesStackParamList> | undefined;
  Equipment: { equipmentId?: string } | undefined;
  TimeTracking: { discussionEntryId?: string; discussionRequestId?: number } | undefined;
  Employees: undefined;
  Fleet: undefined;
  Clients: undefined;
  Tenders: { tenderId?: string; requestId?: number } | undefined;
};

const Tab = createBottomTabNavigator<MainTabParamList>();

export default function MainTabNavigator() {
  const navigation = useNavigation();
  const { employee } = useAuth();
  const [drawerVisible, setDrawerVisible] = useState(false);
  const [currentScreen, setCurrentScreen] = useState('Dashboard');
  const [unreadCount, setUnreadCount] = useState(0);
  const { unreadCount: unreadChatCount } = useUnreadChatCount(canView(employee, 'chat') ? employee?.id : undefined);
  // Poczta na dolnym pasku obok Komunikatora — z liczbą nieprzeczytanych.
  const canSeeMail = canView(employee, 'messages');
  const unreadMailCount = useUnreadMailCount(employee?.id, canSeeMail);
  // Tablet w poziomie: stały pasek boczny (RootNavigator) zastępuje przycisk menu i dolny pasek zakładek.
  const { sidebar } = useTabletLayout();

  useEffect(() => {
    if (sidebar) setDrawerVisible(false);
  }, [sidebar]);

  // Licznik Komunikatora także w menu (na tablecie w poziomie dolny pasek zakładek jest ukryty).
  useEffect(() => {
    setMenuBadge('Messages', unreadChatCount);
  }, [unreadChatCount]);

  useEffect(() => {
    setMenuBadge('Inbox', unreadMailCount);
  }, [unreadMailCount]);

  useForegroundEffect((signal) => {
    if (!employee?.id) {
      setUnreadCount(0);
      return;
    }
    const queue = createRefreshQueue(signal, async (requestSignal) => {
      const { count, error } = await supabase.from('notification_recipients')
        .select('*, notifications!inner(related_entity_type)', { count: 'exact', head: true })
        .eq('user_id', employee.id).eq('is_read', false)
        .neq('notifications.related_entity_type', 'event_phase_assignment')
        .abortSignal(requestSignal);
      if (signal.aborted || requestSignal.aborted) return;
      if (error) throw error;
      setUnreadCount(count || 0);
    });
    void queue.refresh();
    const channel = supabase.channel(`notification_recipients_changes_${employee.id}`)
      .on('postgres_changes', {
        event: '*', schema: 'public', table: 'notification_recipients',
        filter: `user_id=eq.${employee.id}`,
      }, queue.schedule)
      .subscribe((status) => { if (status === 'SUBSCRIBED') queue.schedule(); });
    return () => supabase.removeChannel(channel);
  }, [employee?.id]);

  // Spotkanie z powiadomienia: od razu szczegóły na ekranie Spotkań (jak w CRM i na Macu); każde dotknięcie powiadomienia
  // otwiera je ponownie (`requestId` w `navigateToMeeting`), także gdy ekran Spotkań jest już otwarty.
  const openMeeting = (meetingId: string) => {
    navigateToMeeting(meetingId);
  };

  // Handle notification taps - open the specific task / inquiry / event / meeting / chat
  useEffect(() => {
    let cancelled = false;
    let coldStartTimer: ReturnType<typeof setTimeout> | null = null;
    const handledResponseIds = new Set<string>();

    const handleTarget = (data: NotificationTargetData) => {
      void routeNotification(data).then(({ meetingId }) => {
        if (!cancelled && meetingId) openMeeting(meetingId);
      });
    };

    const handleResponse = async (response: Notifications.NotificationResponse) => {
      const responseId = response.notification.request.identifier;
      if (handledResponseIds.has(responseId)) return;
      handledResponseIds.add(responseId);

      const invitationHandled = await handleEventInvitationNotificationAction(
        response,
        employee?.id,
      );
      if (invitationHandled) return;
      const inquiryHandled = await handleInquiryFollowupNotificationAction(response, employee?.id);
      if (inquiryHandled) return;

      const data = response.notification.request.content.data as NotificationTargetData;
      handleTarget(data);
    };

    const sub = Notifications.addNotificationResponseReceivedListener((response) => {
      void handleResponse(response);
    });

    // Also handle a pending target captured before navigation was ready (cold start)
    const coldStartTarget = consumeNotificationTarget();
    if (coldStartTarget) {
      // Defer so the navigation container and nested stacks are mounted
      coldStartTimer = setTimeout(() => {
        handleTarget(coldStartTarget);
      }, 400);
    } else {
      // A tap that launched a previously closed app can happen before listeners
      // mount. Expo keeps that response until it is explicitly cleared.
      void Notifications.getLastNotificationResponseAsync().then((response) => {
        if (cancelled || !response) return;
        void handleResponse(response);
        void Notifications.clearLastNotificationResponseAsync();
        consumeNotificationTarget();
      });
    }

    return () => {
      cancelled = true;
      if (coldStartTimer) clearTimeout(coldStartTimer);
      sub.remove();
    };
  }, [employee?.id]);

  // Widżety na ekranie głównym i blokady (iPhone, iPad): `mavinci-crm://…` otwiera zadanie, event, spotkanie, zapytanie albo
  // sekcję (Moje zadania, Kalendarz, Spotkania) — `lib/widgetLinks.ts`.
  useEffect(() => {
    if (!employee?.id) return;
    return listenWidgetLinks();
  }, [employee?.id]);

  return (
    <>
      <Tab.Navigator
        screenOptions={({ route }) => ({
          headerShown: true,
          headerLeft: sidebar ? undefined : () => (
            <TouchableOpacity
              onPress={() => setDrawerVisible(true)}
              style={{ marginLeft: 16 }}
              accessibilityRole="button"
              accessibilityLabel="Menu"
            >
              <Feather name="menu" color={colors.text.primary} size={24} />
            </TouchableOpacity>
          ),
          headerTitle: () => (
            <View style={{ alignItems: 'center' }}>
              <Image
                source={require('../assets/logo.png')}
                style={{ height: 32, width: 120 }}
                resizeMode="contain"
              />
            </View>
          ),
          headerRight: () => (
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            {/* Szybkie akcje: głosem, zadanie, zapytanie, spotkanie (20.12.2026). */}
            <QuickActions />
            <TouchableOpacity
              onPress={() => navigation.navigate('Notifications' as never)}
              style={{ marginRight: 16, position: 'relative' }}
              accessibilityRole="button"
              accessibilityLabel="Powiadomienia"
            >
              <Feather name="bell" color={colors.text.primary} size={24} />
              {unreadCount > 0 && (
                <View
                  style={{
                    position: 'absolute',
                    top: -4,
                    right: -4,
                    backgroundColor: colors.status.error,
                    borderRadius: 10,
                    minWidth: 20,
                    height: 20,
                    alignItems: 'center',
                    justifyContent: 'center',
                    paddingHorizontal: 4,
                  }}
                >
                  <Text style={{ color: 'white', fontSize: 10, fontWeight: 'bold' }}>
                    {unreadCount > 99 ? '99+' : unreadCount}
                  </Text>
                </View>
              )}
            </TouchableOpacity>
            </View>
          ),
          headerStyle: {
            backgroundColor: colors.background.secondary,
          },
          headerTintColor: colors.text.primary,
          tabBarStyle: sidebar ? { display: 'none' } : {
            backgroundColor: colors.background.secondary,
            borderTopColor: colors.border.default,
            borderTopWidth: 1,
          },
          tabBarActiveTintColor: colors.primary.gold,
          tabBarInactiveTintColor: colors.text.tertiary,
          tabBarLabelStyle: {
            fontFamily: typography.fontFamilies.heading,
            fontSize: 8,
            fontWeight: '400',
            textTransform: 'uppercase',
          },
        })}
        screenListeners={{
          state: (e) => {
            const state = e.data.state;
            if (state) {
              const currentRoute = state.routes[state.index];
              setCurrentScreen(currentRoute.name);
            }
          },
        }}
      >
        {/* === Bottom tab bar items === */}
        <Tab.Screen
          name="Dashboard"
          component={DashboardScreen}
          options={{
            title: 'Dashboard',
            tabBarIcon: ({ color, size }) => <Feather name="home" color={color} size={size} />,
          }}
        />
        <Tab.Screen
          name="Calendar"
          options={{
            title: 'Kalendarz',
            tabBarButton: canView(employee, 'calendar') ? undefined : () => null,
            tabBarItemStyle: canView(employee, 'calendar') ? undefined : { display: 'none' },
            tabBarIcon: ({ color, size }) => <Feather name="calendar" color={color} size={size} />,
          }}
        >
          {() => <CalendarScreen />}
        </Tab.Screen>
        <Tab.Screen
          name="Meetings"
          component={MeetingsScreen}
          options={{
            title: 'Spotkania',
            headerShown: false,
            tabBarButton: canView(employee, 'calendar') ? undefined : () => null,
            tabBarItemStyle: canView(employee, 'calendar') ? undefined : { display: 'none' },
            tabBarIcon: ({ color, size }) => <Feather name="users" color={color} size={size} />,
          }}
        />
        <Tab.Screen
          name="Messages"
          component={MessagesStackNavigator}
          options={{
            title: 'Komunikator',
            tabBarButton: canView(employee, 'chat') ? undefined : () => null,
            tabBarItemStyle: canView(employee, 'chat') ? undefined : { display: 'none' },
            tabBarIcon: ({ color, size }) => (
              <Feather name="message-circle" color={color} size={size} />
            ),
            tabBarBadge:
              unreadChatCount > 0 ? (unreadChatCount > 99 ? '99+' : unreadChatCount) : undefined,
            tabBarBadgeStyle: {
              backgroundColor: colors.status.error,
              fontSize: 10,
              fontWeight: 'bold',
              minWidth: 18,
              height: 18,
              lineHeight: 14,
            },
          }}
        />
        <Tab.Screen
          name="Profile"
          component={ProfileScreen}
          options={{
            title: 'Profil',
            tabBarButton: () => null,
            tabBarIcon: ({ color, size }) => <Feather name="user" color={color} size={size} />,
          }}
        />
        <Tab.Screen
          name="Settings"
          component={SettingsScreen}
          options={{
            title: 'Ustawienia',
            tabBarButton: () => null,
            tabBarIcon: ({ color, size }) => <Feather name="settings" color={color} size={size} />,
          }}
        />

        {/* Poczta — na dolnym pasku zaraz za Komunikatorem (Profil i Ustawienia powyżej nie mają przycisków). */}
        <Tab.Screen
          name="Inbox"
          component={MessagesScreen}
          options={{
            title: 'Wiadomości',
            tabBarButton: canSeeMail ? undefined : () => null,
            tabBarItemStyle: canSeeMail ? undefined : { display: 'none' },
            tabBarIcon: ({ color, size }) => <Feather name="mail" color={color} size={size} />,
            tabBarBadge:
              unreadMailCount > 0 ? (unreadMailCount > 99 ? '99+' : unreadMailCount) : undefined,
            tabBarBadgeStyle: {
              backgroundColor: colors.status.error,
              fontSize: 10,
              fontWeight: 'bold',
              minWidth: 18,
              height: 18,
              lineHeight: 14,
            },
          }}
        />

        {/* === Hidden from tab bar, accessible from drawer === */}
        <Tab.Screen
          name="Events"
          component={EventsStackNavigator}
          options={{
            title: 'Eventy',
            tabBarButton: () => null,
            tabBarIcon: ({ color, size }) => <Feather name="star" color={color} size={size} />,
          }}
        />
        <Tab.Screen
          name="Tasks"
          component={TasksStackNavigator}
          options={{
            title: 'Zadania',
            tabBarButton: () => null,
            tabBarIcon: ({ color, size }) => (
              <Feather name="check-square" color={color} size={size} />
            ),
          }}
        />
        <Tab.Screen
          name="Inquiries"
          component={InquiriesStackNavigator}
          listeners={({ navigation }) => ({
            tabPress: (event) => {
              event.preventDefault();
              navigation.navigate('Inquiries', { screen: 'InquiriesList', initial: false });
            },
          })}
          options={{
            title: 'Zapytania',
            tabBarButton: canView(employee, 'inquiries') ? undefined : () => null,
            tabBarItemStyle: canView(employee, 'inquiries') ? undefined : { display: 'none' },
            tabBarIcon: ({ color, size }) => <Feather name="phone-call" color={color} size={size} />,
          }}
        />
        <Tab.Screen
          name="Equipment"
          component={EquipmentStackNavigator}
          options={{
            title: 'Sprzęt',
            tabBarButton: () => null,
            tabBarIcon: ({ color, size }) => <Feather name="package" color={color} size={size} />,
          }}
        />
        <Tab.Screen
          name="TimeTracking"
          component={TimeTrackingScreen}
          options={{
            title: 'Czas pracy',
            tabBarButton: () => null,
            tabBarIcon: ({ color, size }) => <Feather name="clock" color={color} size={size} />,
          }}
        />
        <Tab.Screen
          name="Employees"
          component={EmployeesScreen}
          options={{
            title: 'Pracownicy',
            tabBarButton: () => null,
            tabBarIcon: ({ color, size }) => <Feather name="users" color={color} size={size} />,
          }}
        />
        <Tab.Screen
          name="Clients"
          component={ClientsScreen}
          options={{
            title: 'Kontakty',
            tabBarButton: () => null,
            tabBarIcon: ({ color, size }) => <Feather name="book-open" color={color} size={size} />,
          }}
        />
        <Tab.Screen
          name="Tenders"
          component={TendersScreen}
          options={{
            title: 'Przetargi',
            tabBarButton: () => null,
            tabBarIcon: ({ color, size }) => <Feather name="briefcase" color={color} size={size} />,
          }}
        />
        <Tab.Screen
          name="Fleet"
          component={FleetScreen}
          options={{
            title: 'Flota',
            tabBarButton: () => null,
            tabBarIcon: ({ color, size }) => <Feather name="truck" color={color} size={size} />,
          }}
        />
      </Tab.Navigator>

      <CustomDrawer
        visible={drawerVisible}
        onClose={() => setDrawerVisible(false)}
        navigation={navigation}
        currentScreen={currentScreen}
      />
    </>
  );
}
