import { readNotificationFeed } from '../lib/notificationFeed';
import { getEventNotificationTab } from '../lib/eventNotificationTarget';
import { getSellerChatTarget } from '../lib/sellerChatTarget';
import { navigateToEventsList, navigateToSellerChat, routeRentalUrl, routeSalesUrl } from '../navigation/navigationRef';
import { respondToAssignment } from '../services/assignmentResponse';
import React, { useState, useRef } from 'react';
import { useForegroundEffect } from '../hooks/useForegroundEffect';
import { createRefreshQueue } from '../lib/refreshQueue';
import {
  View,
  Text,
  FlatList,
  TouchableOpacity,
  StyleSheet,
  RefreshControl,
  ActivityIndicator,
  Alert,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import { supabase } from '../lib/supabase';
import { useAuth } from '../contexts/AuthContext';
import { colors, spacing, typography, borderRadius } from '../theme';
import { getMessageTypeLabel, humanizeMessageEnums } from '../lib/messageLabels';
import SwipeableRow, { type SwipeAction } from '../components/SwipeableRow';

interface NotificationMetadata {
  assignment_id?: string;
  requires_response?: boolean;
  assignment_status?: string;
  responded_at?: string;
  inbound_event_id?: string;
  source_slug?: string;
  event_type?: string;
  [key: string]: any;
}

interface Notification {
  id: string;
  title: string;
  message: string;
  category: string;
  created_at: string;
  is_read: boolean;
  related_entity_type?: string;
  related_entity_id?: string;
  action_url?: string;
  metadata?: NotificationMetadata;
  recipient_id: string;
  message_type?: string;
}

export default function NotificationsScreen() {
  const navigation = useNavigation<any>();
  const { employee, session } = useAuth();
  const userId = session?.user.id;
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [respondingId, setRespondingId] = useState<string | null>(null);

  const pagesRef = useRef(1);
  const [hasMore, setHasMore] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);
  // Licznik w nagłówku (u364): wszystkie powiadomienia i osobno nieprzeczytane — samo „(0)” wyglądało jak brak powiadomień.
  const [totalCount, setTotalCount] = useState(0);
  const [loadingMore, setLoadingMore] = useState(false);
  const refreshRef = useRef<(() => Promise<void>) | null>(null);

  useForegroundEffect(
    (signal) => {
      if (employee?.id && userId) {
        pagesRef.current = 1;
        const queue = createRefreshQueue(signal, loadNotifications);
        refreshRef.current = queue.refresh;
        void queue.refresh();

        const channel = supabase
          .channel('notifications_screen_changes')
          .on(
            'postgres_changes',
            {
              event: '*',
              schema: 'public',
              table: 'notification_recipients',
              filter: `user_id=eq.${userId}`,
            },
            queue.schedule,
          )
          .on(
            'postgres_changes',
            {
              event: 'UPDATE',
              schema: 'public',
              table: 'employee_assignments',
              filter: `employee_id=eq.${employee.id}`,
            },
            queue.schedule,
          )
          .subscribe((status) => {
            if (status === 'SUBSCRIBED') queue.schedule();
          });

        return () => {
          if (refreshRef.current === queue.refresh) refreshRef.current = null;
          return supabase.removeChannel(channel);
        };
      }
    },
    [employee?.id, userId],
  );

  const fetchNotifications = async () => {
    await refreshRef.current?.();
  };

  const loadNotifications = async (signal: AbortSignal) => {
    if (!employee?.id || !userId || signal.aborted) return;

    try {
      const result = await readNotificationFeed(supabase, userId, pagesRef.current, false, true, signal);
      if (signal.aborted) return;
      setHasMore(result.hasMore);
      setUnreadCount(result.unread);
      setTotalCount(result.total);
      const formattedNotifications = result.rows.map((item: any) => ({
        ...item.notifications, is_read: item.is_read, recipient_id: item.id,
      }));

      const assignmentIds = Array.from(
        new Set<string>(
          formattedNotifications
            .map((n: Notification) => n.metadata?.assignment_id)
            .filter(Boolean) as string[],
        ),
      );
      if (assignmentIds.length) {
        const current = await supabase
          .from('employee_assignments')
          .select('id,status,responded_at')
          .in('id', assignmentIds)
          .eq('employee_id', employee.id)
          .abortSignal(signal);
        if (signal.aborted) return;
        if (current.error) throw current.error;
        const byId = new Map((current.data || []).map((a) => [a.id, a]));
        for (const notification of formattedNotifications) {
          const assignment = byId.get(notification.metadata?.assignment_id);
          if (assignment)
            notification.metadata = {
              ...notification.metadata,
              assignment_status: assignment.status,
              responded_at: assignment.responded_at,
              requires_response: assignment.status === 'pending',
            };
        }
      }

      const contactMessageIds = formattedNotifications
        .filter(
          (item: Notification) =>
            item.related_entity_type === 'contact_messages' && item.related_entity_id,
        )
        .map((item: Notification) => item.related_entity_id as string);

      let notificationsWithTypes = formattedNotifications;
      if (contactMessageIds.length > 0) {
        const { data: contactMessages } = await supabase
          .from('contact_messages')
          .select('id, category')
          .in('id', contactMessageIds)
          .abortSignal(signal);
        if (signal.aborted) return;

        const typeById = new Map((contactMessages || []).map((item) => [item.id, item.category]));
        notificationsWithTypes = formattedNotifications.map((item: Notification) => ({
          ...item,
          message_type: item.related_entity_id ? typeById.get(item.related_entity_id) : undefined,
        }));
      }

      if (!signal.aborted) setNotifications(notificationsWithTypes);
    } catch (error) {
      if (!signal.aborted) console.error('Error fetching notifications:', error);
    } finally {
      setLoadingMore(false);
      if (!signal.aborted) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  };

  const markAsRead = async (notificationId: string, recipientId: string) => {
    try {
      await supabase
        .from('notification_recipients')
        .update({ is_read: true, read_at: new Date().toISOString() })
        .eq('id', recipientId);

      setNotifications((prev) =>
        prev.map((n) => (n.id === notificationId ? { ...n, is_read: true } : n)),
      );
      void fetchNotifications();
    } catch (error) {
      console.error('Error marking notification as read:', error);
    }
  };

  // Przesunięcie powiadomienia (u363, jak w poczcie): w prawo — przeczytane / nieprzeczytane, w lewo — to samo i „Usuń”.
  // Zmiana od razu na liście; błąd zapisu — powrót i komunikat. Usunięcie jak w CRM (wpis odbiorcy, tylko u Ciebie).
  const setReadState = async (notification: Notification, read: boolean) => {
    if (notification.is_read === read) return;
    setNotifications((prev) => prev.map((n) => (n.id === notification.id ? { ...n, is_read: read } : n)));
    setUnreadCount((count) => Math.max(0, count + (read ? -1 : 1)));
    const { error } = await supabase
      .from('notification_recipients')
      .update({ is_read: read, read_at: read ? new Date().toISOString() : null })
      .eq('id', notification.recipient_id);
    if (error) {
      setNotifications((prev) => prev.map((n) => (n.id === notification.id ? { ...n, is_read: notification.is_read } : n)));
      setUnreadCount((count) => Math.max(0, count + (read ? 1 : -1)));
      Alert.alert('Nie udało się zmienić powiadomienia', error.message);
      return;
    }
    void fetchNotifications();
  };

  const deleteNotification = async (notification: Notification) => {
    setNotifications((prev) => prev.filter((n) => n.id !== notification.id));
    if (!notification.is_read) setUnreadCount((count) => Math.max(0, count - 1));
    setTotalCount((count) => Math.max(0, count - 1));
    const { error } = await supabase.from('notification_recipients').delete().eq('id', notification.recipient_id);
    if (error) {
      Alert.alert('Nie udało się usunąć powiadomienia', error.message);
    }
    void fetchNotifications();
  };

  const markAllAsRead = async () => {
    if (!employee?.id || !userId) return;

    try {
      await supabase
        .from('notification_recipients')
        .update({ is_read: true, read_at: new Date().toISOString() })
        .eq('user_id', userId!)
        .eq('is_read', false);

      fetchNotifications();
    } catch (error) {
      console.error('Error marking all as read:', error);
    }
  };

  const handleAssignmentResponse = async (
    notification: Notification,
    status: 'accepted' | 'rejected',
  ) => {
    const assignmentId = notification.metadata?.assignment_id;
    if (!assignmentId) return;

    setRespondingId(assignmentId);
    try {
      const current = await respondToAssignment(assignmentId, status);
      const actualStatus = current.status;

      setNotifications((prev) =>
        prev.map((n) =>
          n.id === notification.id
            ? {
                ...n,
                metadata: {
                  ...n.metadata,
                  requires_response: false,
                  assignment_status: actualStatus,
                  responded_at: current.responded_at,
                },
              }
            : n,
        ),
      );

      Alert.alert(
        actualStatus === 'accepted' ? 'Zaakceptowano' : 'Odrzucono',
        actualStatus === 'accepted'
          ? 'Zaproszenie do eventu zostało zaakceptowane.'
          : 'Zaproszenie do eventu zostało odrzucone.',
      );
    } catch (error) {
      console.error('Error responding to assignment:', error);
      Alert.alert('Błąd', 'Nie udało się zaktualizować statusu zaproszenia.');
    } finally {
      setRespondingId(null);
    }
  };

  const handleAccept = (notification: Notification) => {
    Alert.alert(
      'Akceptacja zaproszenia',
      'Czy na pewno chcesz zaakceptować zaproszenie do tego eventu?',
      [
        { text: 'Anuluj', style: 'cancel' },
        { text: 'Akceptuj', onPress: () => handleAssignmentResponse(notification, 'accepted') },
      ],
    );
  };

  const handleReject = (notification: Notification) => {
    Alert.alert(
      'Odrzucenie zaproszenia',
      'Czy na pewno chcesz odrzucić zaproszenie do tego eventu?',
      [
        { text: 'Anuluj', style: 'cancel' },
        {
          text: 'Odrzuć',
          style: 'destructive',
          onPress: () => handleAssignmentResponse(notification, 'rejected'),
        },
      ],
    );
  };

  const navigateToEntity = (notification: Notification) => {
    const timeDiscussion = notification.action_url?.match(/\/crm\/time-tracking\/[0-9a-f-]{36}\?[^#]*discussion=([0-9a-f-]{36})/i);
    if (timeDiscussion) {
      navigation.navigate('Main', { screen: 'TimeTracking', params: { discussionEntryId: timeDiscussion[1], discussionRequestId: Date.now() } });
      return;
    }

    const sellerId = getSellerChatTarget(notification);
    if (sellerId) { navigateToSellerChat(sellerId); return; }
    // Rental: karta wypożyczenia (`/crm/rental/<id>`) — także z related_entity_id.
    if (routeRentalUrl(notification.action_url)) return;
    // Powiadomienia sprzedażowe (przetargi, oferty, zapytania) — ten sam router co powiadomienia push.
    if (!notification.related_entity_id && routeSalesUrl(notification.action_url)) return;
    const entityType = notification.related_entity_type;
    const entityId = notification.related_entity_id;
    const category = notification.category;
    if (entityType === 'meeting' && entityId) {
      // Szczegóły spotkania; `requestId` — ponowne dotknięcie tego samego powiadomienia znów je otwiera.
      navigation.navigate('Main', { screen: 'Meetings', params: { meetingId: entityId, requestId: Date.now() } });
      return;
    }

    if (notification.metadata?.inbound_event_id) {
      navigation.navigate('InboundEventDetail', {
        eventId: notification.metadata.inbound_event_id,
      });
      return;
    }

    // Prefer the explicit URL discriminator for older notifications that may
    // have an incorrect related_entity_type.
    const receivedEmailUrlMatch = notification.action_url?.match(
      /\/crm\/messages\/([0-9a-f-]{36})\?[^#]*type=received(?:&|$)/i,
    );
    if (receivedEmailUrlMatch?.[1]) {
      navigation.navigate('EmailMessageDetail', { messageId: receivedEmailUrlMatch[1] });
      return;
    }

    const contactUrlMatch = notification.action_url?.match(
      /\/crm\/messages\/([0-9a-f-]{36})\?[^#]*type=contact_form(?:&|$)/i,
    );
    if (contactUrlMatch?.[1]) {
      navigation.navigate('ContactMessageDetail', { messageId: contactUrlMatch[1] });
      return;
    }

    if (entityType === 'contact_messages' && entityId) {
      navigation.navigate('ContactMessageDetail', { messageId: entityId });
      return;
    }

    if (entityType === 'received_email' && entityId) {
      navigation.navigate('EmailMessageDetail', { messageId: entityId });
      return;
    }

    const emailUrlMatch = notification.action_url?.match(/\/crm\/messages\/([0-9a-f-]{36})/i);
    if (emailUrlMatch?.[1]) {
      navigation.navigate('EmailMessageDetail', { messageId: emailUrlMatch[1] });
      return;
    }

    if (entityType === 'event' && entityId) {
      const initialTab = getEventNotificationTab(notification);
      navigation.navigate('Main', {
        screen: 'Events',
        params: {
          screen: 'EventDetail',
          params: { eventId: entityId, initialTab },
        },
      });
      return;
    }

    if (entityType === 'task' && entityId) {
      navigation.navigate('Main', {
        screen: 'Tasks',
        params: {
          screen: 'TaskDetail',
          params: { taskId: entityId },
        },
      });
      return;
    }

    if (entityType === 'vehicle') {
      return;
    }

    if (category === 'events' || category === 'team' || category === 'phase_assignment') {
      if (entityId) {
        navigation.navigate('Main', {
          screen: 'Events',
          params: {
            screen: 'EventDetail',
            params: { eventId: entityId },
          },
        });
      } else {
        navigateToEventsList();
      }
      return;
    }

    if (category === 'tasks') {
      if (entityId) {
        navigation.navigate('Main', {
          screen: 'Tasks',
          params: {
            screen: 'TaskDetail',
            params: { taskId: entityId },
          },
        });
      } else {
        navigation.navigate('Main', { screen: 'Tasks' });
      }
      return;
    }

    if (category === 'messages' || category === 'contact_form') {
      navigation.navigate('Main', { screen: 'Inbox' });
      return;
    }

    if (category === 'equipment') {
      navigation.navigate('Main', { screen: 'Equipment' });
      return;
    }

    if (category === 'webhook') {
      navigation.navigate('Main', { screen: 'Notifications' });
      return;
    }
  };

  const handleNotificationPress = (notification: Notification) => {
    markAsRead(notification.id, notification.recipient_id);
    navigateToEntity(notification);
  };

  const onRefresh = () => {
    setRefreshing(true);
    fetchNotifications();
  };

  const renderInvitationActions = (item: Notification) => {
    const metadata = item.metadata;
    if (!metadata?.assignment_id) return null;

    const isResponding = respondingId === metadata.assignment_id;

    if (metadata.requires_response) {
      return (
        <View style={styles.invitationActions}>
          <TouchableOpacity
            style={styles.acceptButton}
            onPress={() => handleAccept(item)}
            disabled={isResponding}
          >
            {isResponding ? (
              <ActivityIndicator size="small" color="#fff" />
            ) : (
              <>
                <Feather name="check-circle" size={14} color="#fff" />
                <Text style={styles.acceptButtonText}>Akceptuj</Text>
              </>
            )}
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.rejectButton}
            onPress={() => handleReject(item)}
            disabled={isResponding}
          >
            <Feather name="x-circle" size={14} color="#ef4444" />
            <Text style={styles.rejectButtonText}>Odrzuć</Text>
          </TouchableOpacity>
        </View>
      );
    }

    if (metadata.assignment_status === 'accepted') {
      return (
        <View style={styles.statusBadgeAccepted}>
          <Feather name="check-circle" size={13} color="#22c55e" />
          <Text style={styles.statusBadgeAcceptedText}>Zaakceptowano</Text>
          {metadata.responded_at && (
            <Text style={styles.statusBadgeDate}>
              {new Date(metadata.responded_at).toLocaleDateString('pl-PL', {
                day: '2-digit',
                month: '2-digit',
                hour: '2-digit',
                minute: '2-digit',
              })}
            </Text>
          )}
        </View>
      );
    }

    if (metadata.assignment_status === 'rejected') {
      return (
        <View style={styles.statusBadgeRejected}>
          <Feather name="x-circle" size={13} color="#ef4444" />
          <Text style={styles.statusBadgeRejectedText}>Odrzucono</Text>
          {metadata.responded_at && (
            <Text style={styles.statusBadgeDateRed}>
              {new Date(metadata.responded_at).toLocaleDateString('pl-PL', {
                day: '2-digit',
                month: '2-digit',
                hour: '2-digit',
                minute: '2-digit',
              })}
            </Text>
          )}
        </View>
      );
    }

    return null;
  };

  const renderNotification = ({ item }: { item: Notification }) => {
    const timeDiff = new Date().getTime() - new Date(item.created_at).getTime();
    const hours = Math.floor(timeDiff / (1000 * 60 * 60));
    const days = Math.floor(hours / 24);

    let timeText = '';
    if (days > 0) {
      timeText = `${days}d temu`;
    } else if (hours > 0) {
      timeText = `${hours}h temu`;
    } else {
      timeText = 'Teraz';
    }

    const hasInvitation = !!item.metadata?.assignment_id;
    const messageType =
      item.message_type ||
      item.metadata?.event_type ||
      (item.category === 'contact_form' ? 'contact_form' : undefined);
    const isNavigable = !!(
      item.related_entity_id ||
      item.metadata?.inbound_event_id ||
      item.action_url?.includes('/crm/messages/') ||
      item.category === 'events' ||
      item.category === 'tasks' ||
      item.category === 'messages' ||
      item.category === 'contact_form' ||
      item.category === 'team' ||
      item.category === 'phase_assignment' ||
      item.category === 'equipment' ||
      item.category === 'webhook'
    );

    const readAction: SwipeAction = {
      key: 'read',
      label: item.is_read ? 'Nieprzeczyt.' : 'Przeczytane',
      icon: item.is_read ? 'mail' : 'check',
      color: colors.background.tertiary,
      foreground: colors.primary.gold,
      onPress: () => void setReadState(item, !item.is_read),
    };
    const deleteAction: SwipeAction = {
      key: 'delete', label: 'Usuń', icon: 'trash-2', color: colors.status.error, onPress: () => void deleteNotification(item),
    };

    return (
      <SwipeableRow
        leadingActions={[readAction]}
        actions={[readAction, deleteAction]}
        actionWidth={80}
        containerStyle={styles.swipeContainer}
        rowStyle={styles.swipeRow}
      >
        <TouchableOpacity
          style={[
            styles.notificationItem,
            !item.is_read && styles.unreadNotification,
            hasInvitation && item.metadata?.requires_response && styles.invitationNotification,
          ]}
          onPress={() => handleNotificationPress(item)}
          accessibilityHint="Przesuń w prawo — przeczytane, w lewo — przeczytane albo usuń."
        >
          <View style={styles.notificationIcon}>
            <Feather
              name={
                hasInvitation && item.metadata?.requires_response
                  ? 'user-plus'
                  : item.metadata?.inbound_event_id
                    ? 'file-text'
                    : item.related_entity_type === 'contact_messages'
                      ? 'message-square'
                      : item.related_entity_type === 'event'
                        ? 'star'
                        : item.related_entity_type === 'task'
                          ? 'check-square'
                          : item.related_entity_type === 'vehicle'
                            ? 'truck'
                            : item.category === 'webhook'
                              ? 'globe'
                              : item.is_read
                                ? 'check-circle'
                                : 'bell'
              }
              color={
                hasInvitation && item.metadata?.requires_response
                  ? '#f59e0b'
                  : item.is_read
                    ? colors.text.tertiary
                    : colors.primary.gold
              }
              size={24}
            />
          </View>
          <View style={styles.notificationContent}>
            <Text style={styles.notificationTitle}>{humanizeMessageEnums(item.title)}</Text>
            <Text style={styles.notificationMessage} numberOfLines={2}>
              {humanizeMessageEnums(item.message)}
            </Text>
            {!!messageType && (
              <View style={styles.messageTypeBadge}>
                <Text style={styles.messageTypeBadgeText}>{getMessageTypeLabel(messageType)}</Text>
              </View>
            )}
            {renderInvitationActions(item)}
            <View style={styles.notificationFooter}>
              <Text style={styles.notificationTime}>{timeText}</Text>
              {isNavigable && (
                <View style={styles.navigateHint}>
                  <Text style={styles.navigateHintText}>Otwórz</Text>
                  <Feather name="chevron-right" size={12} color={colors.primary.gold} />
                </View>
              )}
            </View>
          </View>
          {!item.is_read && <View style={styles.unreadDot} />}
        </TouchableOpacity>
      </SwipeableRow>
    );
  };

  if (loading) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" color={colors.primary.gold} />
      </View>
    );
  }

  return (
    <View style={styles.container}>
      {notifications.length > 0 && (
        <View style={styles.header}>
          <View style={styles.headerText}>
            <Text style={styles.headerTitle}>
              Powiadomienia ({totalCount})
            </Text>
            <Text style={[styles.headerSubtitle, unreadCount > 0 && styles.headerSubtitleUnread]}>
              {unreadCount > 0 ? `Nieprzeczytane: ${unreadCount}` : 'Wszystkie przeczytane'}
            </Text>
          </View>
          <TouchableOpacity
            onPress={markAllAsRead}
            disabled={unreadCount === 0}
            style={[styles.markAllButton, unreadCount === 0 && styles.markAllDisabled]}
            accessibilityRole="button"
            accessibilityState={{ disabled: unreadCount === 0 }}
          >
            <Text style={styles.markAllText}>Przeczytaj wszystkie</Text>
          </TouchableOpacity>
        </View>
      )}

      <FlatList
        data={notifications}
        renderItem={renderNotification}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.listContent}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={colors.primary.gold}
          />
        }
        ListFooterComponent={hasMore ? <TouchableOpacity disabled={loadingMore} style={styles.markAllButton} onPress={() => {
          pagesRef.current += 1;
          setLoadingMore(true);
          void fetchNotifications();
        }}><Text style={styles.markAllText}>{loadingMore ? 'Wczytywanie…' : 'Pokaż starsze powiadomienia'}</Text></TouchableOpacity> : null}
        ListEmptyComponent={
          <View style={styles.emptyContainer}>
            <Feather name="bell-off" color={colors.text.tertiary} size={48} />
            <Text style={styles.emptyText}>Brak powiadomień</Text>
          </View>
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background.primary,
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: colors.background.primary,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: spacing.lg,
    backgroundColor: colors.background.secondary,
    borderBottomWidth: 1,
    borderBottomColor: colors.border.default,
  },
  headerTitle: {
    fontFamily: 'MBFAtom',
    textTransform: 'uppercase',
    fontSize: typography.fontSizes.lg,
    fontWeight: '400',
    color: colors.text.primary,
  },
  headerText: {
    flex: 1,
    gap: 2,
  },
  headerSubtitle: {
    fontSize: typography.fontSizes.sm,
    color: colors.text.tertiary,
  },
  headerSubtitleUnread: {
    color: colors.primary.gold,
  },
  markAllButton: {
    padding: spacing.sm,
  },
  markAllDisabled: {
    opacity: 0.4,
  },
  markAllText: {
    fontSize: typography.fontSizes.sm,
    fontWeight: typography.fontWeights.medium,
    color: colors.primary.gold,
  },
  listContent: {
    padding: spacing.md,
    gap: spacing.sm,
  },
  swipeContainer: {
    borderRadius: borderRadius.md,
  },
  // Tło pod kartą zasłania przyciski przesunięcia (karta nieprzeczytana jest półprzezroczysta).
  swipeRow: {
    backgroundColor: colors.background.primary,
  },
  notificationItem: {
    flexDirection: 'row',
    backgroundColor: colors.background.secondary,
    padding: spacing.md,
    borderRadius: borderRadius.md,
    borderWidth: 1,
    borderColor: colors.border.default,
    gap: spacing.md,
  },
  unreadNotification: {
    backgroundColor: colors.primary.gold + '10',
    borderColor: colors.primary.gold + '40',
  },
  invitationNotification: {
    borderColor: '#f59e0b',
    backgroundColor: '#fef3c7' + '20',
  },
  notificationIcon: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  notificationContent: {
    flex: 1,
    gap: spacing.xs,
  },
  notificationTitle: {
    fontFamily: 'MBFAtom',
    textTransform: 'uppercase',
    fontSize: typography.fontSizes.md,
    fontWeight: '400',
    color: colors.text.primary,
  },
  notificationMessage: {
    fontSize: typography.fontSizes.sm,
    color: colors.text.secondary,
    lineHeight: 18,
  },
  messageTypeBadge: {
    alignSelf: 'flex-start',
    paddingHorizontal: spacing.sm,
    paddingVertical: 3,
    borderRadius: borderRadius.full,
    backgroundColor: colors.primary.gold + '20',
  },
  messageTypeBadgeText: {
    fontSize: typography.fontSizes.xs,
    fontWeight: typography.fontWeights.semibold,
    color: colors.primary.gold,
  },
  notificationFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 2,
  },
  notificationTime: {
    fontSize: typography.fontSizes.xs,
    color: colors.text.tertiary,
  },
  navigateHint: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
  navigateHintText: {
    fontSize: typography.fontSizes.xs,
    color: colors.primary.gold,
    fontWeight: '500',
  },
  unreadDot: {
    width: 8,
    height: 8,
    borderRadius: borderRadius.full,
    backgroundColor: colors.primary.gold,
    alignSelf: 'center',
  },
  emptyContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: spacing.xxxl * 2,
    gap: spacing.lg,
  },
  emptyText: {
    fontSize: typography.fontSizes.md,
    color: colors.text.tertiary,
  },
  invitationActions: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 8,
  },
  acceptButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#22c55e',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 8,
  },
  acceptButtonText: {
    color: '#fff',
    fontSize: 12,
    fontWeight: '600',
  },
  rejectButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'transparent',
    borderWidth: 1,
    borderColor: '#ef4444',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 8,
  },
  rejectButtonText: {
    color: '#ef4444',
    fontSize: 12,
    fontWeight: '600',
  },
  statusBadgeAccepted: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#dcfce7',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
    alignSelf: 'flex-start',
    marginTop: 8,
  },
  statusBadgeAcceptedText: {
    color: '#166534',
    fontSize: 12,
    fontWeight: '600',
  },
  statusBadgeDate: {
    color: '#166534',
    fontSize: 10,
    opacity: 0.7,
    marginLeft: 4,
  },
  statusBadgeRejected: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#fee2e2',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
    alignSelf: 'flex-start',
    marginTop: 8,
  },
  statusBadgeRejectedText: {
    color: '#991b1b',
    fontSize: 12,
    fontWeight: '600',
  },
  statusBadgeDateRed: {
    color: '#991b1b',
    fontSize: 10,
    opacity: 0.7,
    marginLeft: 4,
  },
});
