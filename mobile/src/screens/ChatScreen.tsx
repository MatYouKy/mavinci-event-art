import { saveChatPhoto, PhotoPermissionError } from '../services/saveChatPhoto';
import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useForegroundEffect } from '../hooks/useForegroundEffect';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  TextInput,
  Platform,
  ActivityIndicator,
  Keyboard,
  Image,
  Alert,
  Modal,
  Pressable,
  Dimensions,
  Linking,
  AppState,
  type KeyboardEvent,
} from 'react-native';
import { useIsFocused } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useBottomTabBarHeight } from '@react-navigation/bottom-tabs';
import { Feather } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import * as DocumentPicker from 'expo-document-picker';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { colors, spacing, typography } from '../theme';
import { supabase, supabaseUrl, supabaseAnonKey } from '../lib/supabase';
import { currentTestMode } from '../lib/testMode';
import { useAuth } from '../contexts/AuthContext';
import EmployeeAvatar from '../components/EmployeeAvatar';
import ChatVideoPreview from '../components/ChatVideoPreview';
import ChatTypingBubble from '../components/ChatTypingBubble';
import ChatMessageText, { copyChatMessage, showChatMessageActions } from '../components/ChatMessageText';
import ChatReactionMenu, {
  CHAT_REACTIONS,
  ChatReactionSheet,
  type ChatBubbleFrame,
  type ChatMenuAction,
} from '../components/ChatReactionMenu';
import { Conversation } from './ChatListScreen';
import {
  notifyChatConversationOpened,
  notifyChatReadPersisted,
  setActiveChatConversation,
} from '../services/chatNotifications';
import * as FileSystem from 'expo-file-system/legacy';
import { decode } from 'base64-arraybuffer';
import PdfPreviewModal from '../components/PdfPreviewModal';
import {
  CHAT_TYPING_EVENT,
  CHAT_TYPING_SEND_INTERVAL_MS,
  CHAT_TYPING_VISIBLE_MS,
  chatReadersOf,
  chatReceiptStatus,
  chatTypingLabel,
  chatTypingTopic,
  markChatDelivered,
  markChatRead,
  setChatMessageReaction,
} from '../lib/chatReadState';

interface MessageReaction {
  emoji: string;
  user_id: string;
}
interface Message {
  id: string;
  conversation_id: string;
  sender_id: string;
  content: string;
  message_type: string;
  attachment_url: string | null;
  attachment_filename?: string | null;
  attachment_size?: number | null;
  is_edited: boolean;
  created_at: string;
  reactions?: MessageReaction | null;
  pending?: boolean;
}
interface SenderInfo {
  id: string;
  name: string;
  surname: string;
  nickname?: string | null;
  avatar_url?: string | null;
  avatar_metadata?: any;
}

interface PendingAttachment {
  uri: string;
  name: string;
  size: number;
  mimeType: string;
}

interface Props {
  conversation: Conversation;
  onBack: () => void;
}

const MAX_FILE_SIZE = 20 * 1024 * 1024;
const MESSAGE_PAGE_SIZE = 20;
// Dwa dotknięcia wiadomości w tym czasie — reakcja ❤️ (jak w Messengerze).
const DOUBLE_TAP_MS = 280;
const HEART = CHAT_REACTIONS[0];

// Treść do skopiowania: tekst wiadomości albo podpis załącznika (nie sama nazwa pliku).
function messageText(message: { message_type: string; content: string; attachment_filename?: string | null }): string {
  if (message.message_type === 'text') return message.content || '';
  return message.content && message.content !== (message.attachment_filename || '') ? message.content : '';
}

function getMessageType(mimeType: string): string {
  if (mimeType.startsWith('image/')) return 'image';
  if (mimeType.startsWith('video/')) return 'video';
  return 'file';
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * Ile klawiatura zasłania od dołu ekranu (dp). iOS — wysokość klawiatury. Android (edge-to-edge, Expo 54): okno nie zmniejsza
 * się pod klawiaturą, a `height` z React Native nie liczy paska nawigacji systemu, który klawiatura też przykrywa — dlatego od
 * górnej krawędzi klawiatury w ekranie (`screenY`) do dołu ekranu; bez niej — wysokość + dolny pasek systemu.
 */
function keyboardCover(frame: KeyboardEvent['endCoordinates'] | undefined, bottomInset: number): number {
  if (!frame) return 0;
  if (Platform.OS !== 'android') return frame.height ?? 0;
  const screenHeight = Dimensions.get('screen').height;
  if (frame.screenY > 0 && frame.screenY < screenHeight) return screenHeight - frame.screenY;
  return Math.max(frame.height ?? 0, 0) + bottomInset;
}

export default function ChatScreen({ conversation, onBack }: Props) {
  const { employee, onlineEmployeeIds } = useAuth();
  const insets = useSafeAreaInsets();
  const tabBarHeight = useBottomTabBarHeight();
  const [messages, setMessages] = useState<Message[]>([]);
  const [senders, setSenders] = useState<Map<string, SenderInfo>>(new Map());
  const [inputText, setInputText] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [isLoadingOlder, setIsLoadingOlder] = useState(false);
  const [hasOlderMessages, setHasOlderMessages] = useState(true);
  const [isSending, setIsSending] = useState(false);
  const [typingIds, setTypingIds] = useState<string[]>([]);
  const isFocused = useIsFocused();
  const isFocusedRef = useRef(isFocused);
  isFocusedRef.current = isFocused;
  const [pendingAttachment, setPendingAttachment] = useState<PendingAttachment | null>(null);
  const [previewImage, setPreviewImage] = useState<string | null>(null);
  const [savingPhoto, setSavingPhoto] = useState(false);
  const savingPhotoRef = useRef(false);
  const savePhoto = async (url: string) => {
    if (savingPhotoRef.current) return;
    savingPhotoRef.current = true;
    setSavingPhoto(true);
    try {
      await saveChatPhoto(url);
      Alert.alert('Zapisano zdjęcie', 'Zdjęcie znajdziesz w galerii telefonu.');
    } catch (error) {
      if (error instanceof PhotoPermissionError) {
        Alert.alert('Dostęp do zdjęć', 'Zezwól aplikacji na dodawanie zdjęć w ustawieniach telefonu.', [
          { text: 'Anuluj', style: 'cancel' },
          { text: 'Otwórz ustawienia', onPress: () => { void Linking.openSettings().catch(() => {}); } },
        ]);
      } else {
        Alert.alert('Nie zapisano zdjęcia', 'Sprawdź połączenie i wolne miejsce w telefonie, a następnie spróbuj ponownie.');
      }
    } finally {
      savingPhotoRef.current = false;
      setSavingPhoto(false);
    }
  };
  const savePreviewPhoto = async () => {
    if (previewImage) await savePhoto(previewImage);
  };

  const [previewVideo, setPreviewVideo] = useState<string | null>(null);
  const [previewPdf, setPreviewPdf] = useState<string | null>(null);
  const [isSelectMode, setIsSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [deletedIds, setDeletedIds] = useState<Set<string>>(new Set());
  const [showMenu, setShowMenu] = useState(false);
  // Reakcje jak w Messengerze: pasek nad wiadomością (przytrzymanie albo mała buźka obok dymka), kto zareagował
  // (dotknięcie reakcji pod dymkiem). Dotknięta wiadomość pokazuje godzinę i buźkę także przy własnej wiadomości.
  const [reactionMenu, setReactionMenu] = useState<{ id: string; frame: ChatBubbleFrame; withActions: boolean } | null>(null);
  const [reactionSheetMsgId, setReactionSheetMsgId] = useState<string | null>(null);
  const [activeMsgId, setActiveMsgId] = useState<string | null>(null);
  // Ile klawiatura zasłania od dołu ekranu (`keyboardCover`); 0 — klawiatura schowana.
  const [keyboardHeight, setKeyboardHeight] = useState(0);
  const bottomInsetRef = useRef(insets.bottom);
  bottomInsetRef.current = insets.bottom;
  const [participantsState, setParticipantsState] = useState<
    Map<string, { last_read_at: string | null; last_delivered_at: string | null }>
  >(new Map());

  useEffect(() => {
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const showSub = Keyboard.addListener(showEvent, (e) => {
      setKeyboardHeight(keyboardCover(e.endCoordinates, bottomInsetRef.current));
      // Pisząc, widzisz ostatnie wiadomości (chyba że przewinięto wyżej, do starszych).
      if (!userHasScrolledRef.current) {
        setTimeout(() => flatListRef.current?.scrollToEnd({ animated: true }), 60);
      }
    });
    const hideSub = Keyboard.addListener(hideEvent, () => setKeyboardHeight(0));
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);
  const flatListRef = useRef<FlatList>(null);
  const typingTimeoutsRef = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const typingChannelRef = useRef<ReturnType<typeof supabase.channel> | null>(null);
  const lastTypingSentRef = useRef(0);
  const initialReadNotifiedRef = useRef(false);
  const sendersRef = useRef<Map<string, SenderInfo>>(new Map());
  const loadingOlderRef = useRef(false);
  const userHasScrolledRef = useRef(false);

  const otherParticipant = conversation.participants.find((p) => p.employee_id !== employee?.id);
  const otherParticipantOnline = otherParticipant
    ? onlineEmployeeIds.includes(otherParticipant.employee_id)
    : false;

  const participantName = (employeeId: string) => {
    const person = conversation.participants.find((p) => p.employee_id === employeeId)?.employee;
    return person?.nickname || person?.name || 'Ktoś';
  };
  const typingLabel = chatTypingLabel(typingIds.map(participantName), conversation.is_group);

  const stopTyping = useCallback((employeeId: string) => {
    const timeout = typingTimeoutsRef.current.get(employeeId);
    if (timeout) clearTimeout(timeout);
    typingTimeoutsRef.current.delete(employeeId);
    setTypingIds((prev) => (prev.includes(employeeId) ? prev.filter((id) => id !== employeeId) : prev));
  }, []);

  const startTyping = useCallback((employeeId: string) => {
    const timeout = typingTimeoutsRef.current.get(employeeId);
    if (timeout) clearTimeout(timeout);
    typingTimeoutsRef.current.set(employeeId, setTimeout(() => stopTyping(employeeId), CHAT_TYPING_VISIBLE_MS));
    setTypingIds((prev) => (prev.includes(employeeId) ? prev : [...prev, employeeId]));
  }, [stopTyping]);

  const notifyTyping = () => {
    if (!employee) return;
    const now = Date.now();
    if (now - lastTypingSentRef.current < CHAT_TYPING_SEND_INTERVAL_MS) return;
    lastTypingSentRef.current = now;
    void typingChannelRef.current?.send({
      type: 'broadcast',
      event: CHAT_TYPING_EVENT,
      payload: { employee_id: employee.id },
    });
  };

  const conversationTitle =
    conversation.title ||
    (otherParticipant?.employee
      ? otherParticipant.employee.nickname ||
        `${otherParticipant.employee.name} ${otherParticipant.employee.surname}`
      : 'Czat');

  const fetchMessages = useCallback(async () => {
    if (employee) {
      const storageKey = `chat_deleted_${employee.id}`;
      try {
        const stored = await AsyncStorage.getItem(storageKey);
        if (stored) {
          setDeletedIds(new Set(JSON.parse(stored)));
        }
      } catch {}
    }

    const { data, error } = await supabase
      .from('employee_messages')
      .select('*')
      .eq('conversation_id', conversation.id)
      .order('created_at', { ascending: false })
      .limit(MESSAGE_PAGE_SIZE);

    if (!error && data) {
      const latestMessages = [...data].reverse();
      setMessages(latestMessages);
      setHasOlderMessages(data.length === MESSAGE_PAGE_SIZE);

      const senderIds = [...new Set(latestMessages.map((m) => m.sender_id))];
      const { data: sendersData } = await supabase
        .from('employees')
        .select('id, name, surname, nickname, avatar_url, avatar_metadata')
        .in('id', senderIds);

      if (sendersData) {
        const map = new Map<string, SenderInfo>();
        sendersData.forEach((s) => map.set(s.id, s));
        sendersRef.current = map;
        setSenders(map);
      }
    }
  }, [conversation.id, employee]);

  const loadOlderMessages = useCallback(async () => {
    if (isLoading || loadingOlderRef.current || !hasOlderMessages || messages.length === 0) return;

    const oldestMessage = messages[0];
    loadingOlderRef.current = true;
    setIsLoadingOlder(true);

    const { data, error } = await supabase
      .from('employee_messages')
      .select('*')
      .eq('conversation_id', conversation.id)
      .lt('created_at', oldestMessage.created_at)
      .order('created_at', { ascending: false })
      .limit(MESSAGE_PAGE_SIZE);

    if (!error && data) {
      const olderMessages = [...data].reverse() as Message[];
      setHasOlderMessages(data.length === MESSAGE_PAGE_SIZE);
      setMessages((current) => {
        const currentIds = new Set(current.map((message) => message.id));
        return [...olderMessages.filter((message) => !currentIds.has(message.id)), ...current];
      });

      const missingSenderIds = [
        ...new Set(
          olderMessages
            .map((message) => message.sender_id)
            .filter((senderId) => !sendersRef.current.has(senderId)),
        ),
      ];

      if (missingSenderIds.length > 0) {
        const { data: sendersData } = await supabase
          .from('employees')
          .select('id, name, surname, nickname, avatar_url, avatar_metadata')
          .in('id', missingSenderIds);

        if (sendersData) {
          setSenders((current) => {
            const next = new Map(current);
            sendersData.forEach((sender) => next.set(sender.id, sender));
            sendersRef.current = next;
            return next;
          });
        }
      }
    }

    loadingOlderRef.current = false;
    setIsLoadingOlder(false);
  }, [conversation.id, hasOlderMessages, isLoading, messages]);

  // Jak w Messengerze: „wyświetlono” tylko, gdy rozmowa jest na ekranie, a aplikacja aktywna.
  // Na innej zakładce lub w tle wiadomość jest jedynie „dostarczona” i nadal liczy się jako nieprzeczytana.
  const markAsRead = useCallback(async () => {
    if (!employee) return;
    if (!isFocusedRef.current || AppState.currentState !== 'active') {
      await markChatDelivered(supabase, conversation.id);
      return;
    }

    if (!initialReadNotifiedRef.current) {
      initialReadNotifiedRef.current = true;
      notifyChatConversationOpened(conversation.unread_count);
    }

    await markChatRead(supabase, conversation.id);
    notifyChatReadPersisted();
  }, [employee, conversation.id, conversation.unread_count]);

  const markAsDelivered = useCallback(async () => {
    if (!employee) return;
    await markChatDelivered(supabase, conversation.id);
  }, [employee, conversation.id]);

  const fetchParticipantsState = useCallback(async () => {
    const { data } = await supabase
      .from('employee_conversation_participants')
      .select('employee_id, last_read_at, last_delivered_at')
      .eq('conversation_id', conversation.id);
    if (data) {
      setParticipantsState(
        new Map(
          data.map((p: any) => [
            p.employee_id,
            { last_read_at: p.last_read_at, last_delivered_at: p.last_delivered_at },
          ]),
        ),
      );
    }
  }, [conversation.id]);

  useForegroundEffect((signal) => {
    userHasScrolledRef.current = false;
    setHasOlderMessages(true);

    const load = async () => {
      setIsLoading(true);
      await Promise.all([fetchMessages(), fetchParticipantsState()]);
      if (!signal.aborted) setIsLoading(false);
    };
    void load();
  }, [fetchMessages, fetchParticipantsState]);

  // Rozmowa na ekranie (ta zakładka, aplikacja aktywna): wyświetlono, bez powiadomień z tej rozmowy.
  useForegroundEffect(() => {
    if (!isFocused) {
      void markAsDelivered();
      return;
    }
    setActiveChatConversation(conversation.id);
    void markAsRead();
    return () => {
      setActiveChatConversation(null);
    };
  }, [isFocused, conversation.id, markAsRead, markAsDelivered]);

  // „pisze…” — sygnał przez Realtime (broadcast), wspólny z CRM.
  useForegroundEffect(() => {
    const typingChannel = supabase
      .channel(chatTypingTopic(conversation.id), { config: { broadcast: { self: false } } })
      .on('broadcast', { event: CHAT_TYPING_EVENT }, ({ payload }) => {
        const employeeId = (payload as { employee_id?: string } | undefined)?.employee_id;
        if (employeeId && employeeId !== employee?.id) startTyping(employeeId);
      })
      .subscribe();
    typingChannelRef.current = typingChannel;
    const typingTimeouts = typingTimeoutsRef.current;
    return () => {
      typingChannelRef.current = null;
      typingTimeouts.forEach((timeout) => clearTimeout(timeout));
      typingTimeouts.clear();
      setTypingIds([]);
      return supabase.removeChannel(typingChannel);
    };
  }, [conversation.id, employee?.id, startTyping]);

  useForegroundEffect((signal) => {
    const channel = supabase
      .channel(`chat-${conversation.id}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'employee_messages',
          filter: `conversation_id=eq.${conversation.id}`,
        },
        async (payload) => {
          if (signal.aborted) return;
          const newMsg = payload.new as Message;
          setMessages((prev) => {
            if (prev.some((m) => m.id === newMsg.id)) {
              return prev.map((m) => (m.id === newMsg.id ? { ...newMsg, pending: false } : m));
            }
            return [...prev, newMsg];
          });

          if (!sendersRef.current.has(newMsg.sender_id)) {
            const { data } = await supabase
              .from('employees')
              .select('id, name, surname, nickname, avatar_url, avatar_metadata')
              .eq('id', newMsg.sender_id)
              .abortSignal(signal).maybeSingle();
            if (signal.aborted) return;
            if (data) {
              setSenders((prev) => {
                const next = new Map(prev).set(data.id, data);
                sendersRef.current = next;
                return next;
              });
            }
          }

          if (newMsg.sender_id !== employee?.id) {
            stopTyping(newMsg.sender_id);
            void markAsRead();
          }
          setTimeout(() => {
            if (signal.aborted) return;
            flatListRef.current?.scrollToEnd({ animated: true });
          }, 100);
        },
      )
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'employee_messages',
          filter: `conversation_id=eq.${conversation.id}`,
        },
        (payload) => {
          const updated = payload.new as Message;
          setMessages((prev) =>
            prev.map((m) => (m.id === updated.id ? { ...updated, pending: false } : m)),
          );
        },
      )
      .on(
        'postgres_changes',
        {
          event: 'DELETE',
          schema: 'public',
          table: 'employee_messages',
          filter: `conversation_id=eq.${conversation.id}`,
        },
        (payload) => {
          const deleted = payload.old as { id: string };
          setMessages((prev) => prev.filter((m) => m.id !== deleted.id));
        },
      )
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'employee_conversation_participants',
          filter: `conversation_id=eq.${conversation.id}`,
        },
        (payload) => {
          const row = payload.new as {
            employee_id: string;
            last_read_at: string | null;
            last_delivered_at: string | null;
          };
          setParticipantsState((prev) => {
            const next = new Map(prev);
            next.set(row.employee_id, {
              last_read_at: row.last_read_at,
              last_delivered_at: row.last_delivered_at,
            });
            return next;
          });
        },
      )
      .subscribe();

    return () => {
      return supabase.removeChannel(channel);
    };
  }, [conversation.id, markAsRead, stopTyping, employee?.id]);

  const uploadAttachment = async (
    attachment: PendingAttachment,
  ): Promise<{ url: string } | null> => {
    try {
      const mimeExtensionMap: Record<string, string> = {
        'image/jpeg': 'jpg',
        'image/jpg': 'jpg',
        'image/png': 'png',
        'image/webp': 'webp',
        'image/heic': 'heic',
        'image/heif': 'heif',
        'video/mp4': 'mp4',
        'video/quicktime': 'mov',
        'application/pdf': 'pdf',
      };

      const originalExtension = attachment.name.split('.').pop()?.toLowerCase();

      const extension =
        originalExtension && originalExtension !== attachment.name.toLowerCase()
          ? originalExtension
          : mimeExtensionMap[attachment.mimeType] || 'bin';

      const storagePath = `${conversation.id}/${Date.now()}_${Math.random()
        .toString(36)
        .slice(2, 8)}.${extension}`;

      console.log('[Chat] Reading attachment:', {
        uri: attachment.uri,
        name: attachment.name,
        mimeType: attachment.mimeType,
        declaredSize: attachment.size,
        storagePath,
      });

      const base64 = await FileSystem.readAsStringAsync(attachment.uri, {
        encoding: FileSystem.EncodingType.Base64,
      });

      if (!base64) {
        throw new Error('Odczytany plik jest pusty');
      }

      const arrayBuffer = decode(base64);

      if (arrayBuffer.byteLength === 0) {
        throw new Error('Plik po konwersji ma rozmiar 0 bajtów');
      }

      console.log('[Chat] Uploading attachment:', {
        storagePath,
        mimeType: attachment.mimeType,
        arrayBufferSize: arrayBuffer.byteLength,
      });

      const { error: uploadError } = await supabase.storage
        .from('chat-attachments')
        .upload(storagePath, arrayBuffer, {
          contentType: attachment.mimeType,
          cacheControl: '3600',
          upsert: false,
        });

      if (uploadError) {
        console.error('[Chat] Upload error:', uploadError);
        return null;
      }

      const { data: urlData } = supabase.storage.from('chat-attachments').getPublicUrl(storagePath);

      if (!urlData.publicUrl) {
        throw new Error('Nie udało się wygenerować publicznego adresu pliku');
      }

      return {
        url: urlData.publicUrl,
      };
    } catch (error) {
      console.error('[Chat] Attachment processing error:', error);
      return null;
    }
  };

  const sendMessage = async () => {
    const text = inputText.trim();
    const attachment = pendingAttachment;

    if (!text && !attachment) return;
    if (!employee || isSending) return;

    setIsSending(true);
    try {
      const { data: auth, error: authError } = await supabase.auth.getUser();
      if (authError || !auth.user) throw new Error('Nie udało się potwierdzić zalogowanego konta.');
      const { data: actor, error: actorError } = await supabase.from('employees').select('id')
        .eq('auth_user_id', auth.user.id).eq('is_active', true).maybeSingle();
      if (actorError || actor?.id !== employee.id) throw new Error('Konto czatu nie odpowiada zalogowanemu użytkownikowi. Zaloguj się ponownie.');
    } catch (cause: any) {
      setIsSending(false);
      Alert.alert('Nie wysłano wiadomości', cause?.message || 'Sprawdź zalogowane konto.');
      return;
    }
    setInputText('');
    lastTypingSentRef.current = 0;
    setPendingAttachment(null);
    Keyboard.dismiss();

    let attachmentUrl: string | null = null;
    let messageType = 'text';

    if (attachment) {
      const result = await uploadAttachment(attachment);
      if (!result) {
        Alert.alert('Błąd', 'Nie udało się wysłać załącznika. Spróbuj ponownie.');
        setIsSending(false);
        setPendingAttachment(attachment);
        if (text) setInputText(text);
        return;
      }
      attachmentUrl = result.url;
      messageType = getMessageType(attachment.mimeType);
    }

    const insertPayload: Record<string, unknown> = {
      conversation_id: conversation.id,
      sender_id: employee.id,
      content: text || (attachment?.name ?? ''),
      message_type: messageType,
    };

    if (attachmentUrl && attachment) {
      insertPayload.attachment_url = attachmentUrl;
      insertPayload.attachment_filename = attachment.name;
      insertPayload.attachment_size = attachment.size;
    }

    const tempId = `temp_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const optimisticMsg: Message = {
      id: tempId,
      conversation_id: conversation.id,
      sender_id: employee.id,
      content: (insertPayload.content as string) || '',
      message_type: messageType,
      attachment_url: attachmentUrl,
      attachment_filename: attachment?.name ?? null,
      attachment_size: attachment?.size ?? null,
      is_edited: false,
      created_at: new Date().toISOString(),
      pending: true,
    };
    setMessages((prev) => [...prev, optimisticMsg]);
    setTimeout(() => {
      flatListRef.current?.scrollToEnd({ animated: true });
    }, 50);

    const { data: insertedMsg, error } = await supabase
      .from('employee_messages')
      .insert(insertPayload)
      .select('*')
      .single();

    if (error) {
      setMessages((prev) => prev.filter((m) => m.id !== tempId));
      if (text) setInputText(text);
      if (attachment) setPendingAttachment(attachment);
      console.error('Failed to send:', error.message);
      Alert.alert('Błąd', 'Nie udało się wysłać wiadomości. Spróbuj ponownie.');
    } else if (insertedMsg) {
      setMessages((prev) => {
        const withoutTemp = prev.filter((m) => m.id !== tempId);
        if (withoutTemp.some((m) => m.id === insertedMsg.id)) {
          return withoutTemp.map((m) =>
            m.id === insertedMsg.id ? { ...insertedMsg, pending: false } : m,
          );
        }
        return [...withoutTemp, { ...insertedMsg, pending: false }];
      });
      triggerChatPush(
        conversation.id,
        employee.id,
        text || attachment?.name || '',
        insertedMsg.id,
        messageType,
      );
    }

    setIsSending(false);
  };

  const triggerChatPush = async (
    convId: string,
    senderId: string,
    content: string,
    messageId: string,
    messageType: string,
  ) => {
    // Tryb testowy „widok jako”: wiadomość nie została zapisana (zapis wycofany) — bez powiadomień na telefony.
    if (currentTestMode()) return;
    try {
      await fetch(`${supabaseUrl}/functions/v1/send-chat-push`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${supabaseAnonKey}`,
        },
        body: JSON.stringify({
          type: 'INSERT',
          table: 'employee_messages',
          schema: 'public',
          record: {
            id: messageId,
            conversation_id: convId,
            sender_id: senderId,
            content,
            message_type: messageType,
            created_at: new Date().toISOString(),
          },
          old_record: null,
        }),
      });
    } catch (err) {
      console.warn('Push notification trigger failed:', err);
    }
  };

  const toggleSelectMessage = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const exitSelectMode = () => {
    setIsSelectMode(false);
    setSelectedIds(new Set());
  };

  // „Usuń u mnie” — wiadomości znikają tylko u Ciebie (zaznaczone albo jedna z menu przytrzymania).
  const hideForMe = (ids: string[], onHidden?: () => void) => {
    if (ids.length === 0 || !employee) return;
    const one = ids.length === 1;
    Alert.alert(
      one ? 'Usuń wiadomość' : 'Usuń wiadomości',
      one ? 'Usunąć tę wiadomość? Zostanie ukryta tylko u Ciebie.' : `Usunąć ${ids.length} wiadomości? Zostaną ukryte tylko u Ciebie.`,
      [
        { text: 'Anuluj', style: 'cancel' },
        {
          text: 'Usuń',
          style: 'destructive',
          onPress: () => {
            const storageKey = `chat_deleted_${employee.id}`;
            setDeletedIds((prev) => {
              const next = new Set(prev);
              ids.forEach((id) => next.add(id));
              AsyncStorage.setItem(storageKey, JSON.stringify(Array.from(next))).catch(() => {});
              return next;
            });
            onHidden?.();
          },
        },
      ],
    );
  };

  const deleteSelectedForMe = () => hideForMe(Array.from(selectedIds), exitSelectMode);

  const bubbleRefs = useRef(new Map<string, View>());
  const lastTapRef = useRef<{ id: string; at: number } | null>(null);
  const tapTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    const tapTimer = tapTimerRef;
    return () => {
      if (tapTimer.current) clearTimeout(tapTimer.current);
    };
  }, []);

  // Twoja reakcja na wiadomość — podświetlona w pasku; cudzej reakcji nie podświetlamy (jak w Messengerze).
  const myReaction = (message: Message) =>
    employee && message.reactions?.user_id === employee.id ? message.reactions.emoji : null;

  // Reakcja na własną lub cudzą wiadomość — zapis przez serwer, widoczna u wszystkich uczestników.
  const saveReaction = async (messageId: string, emoji: string | null) => {
    if (!employee) return;
    const previous = messages.find((m) => m.id === messageId)?.reactions ?? null;
    const optimistic = emoji ? { emoji, user_id: employee.id } : null;
    setMessages((current) => current.map((m) => (m.id === messageId ? { ...m, reactions: optimistic } : m)));
    try {
      const saved = await setChatMessageReaction(supabase, messageId, emoji);
      setMessages((current) => current.map((m) => (m.id === messageId ? { ...m, reactions: saved } : m)));
    } catch (error) {
      console.warn('[Chat] reaction error:', error);
      setMessages((current) => current.map((m) => (m.id === messageId ? { ...m, reactions: previous } : m)));
      Alert.alert('Nie zapisano reakcji', 'Sprawdź połączenie i spróbuj ponownie.');
    }
  };

  // Pasek reakcji nad dymkiem: z czynnościami pod spodem (przytrzymanie) albo sam (mała buźka obok dymka).
  const openReactionMenu = (message: Message, withActions: boolean) => {
    setActiveMsgId(null);
    Keyboard.dismiss();
    const node = bubbleRefs.current.get(message.id);
    const fallback = () => {
      const text = messageText(message);
      if (withActions && text) showChatMessageActions(text);
    };
    if (!node) {
      fallback();
      return;
    }
    node.measureInWindow((x, y, width, height) => {
      if (!width || !height) {
        fallback();
        return;
      }
      setReactionMenu({ id: message.id, frame: { x, y, width, height }, withActions });
    });
  };

  const handleLongPress = (id: string) => {
    if (isSelectMode) {
      toggleSelectMessage(id);
      return;
    }
    const message = messages.find((item) => item.id === id);
    if (!message) return;
    // Wiadomość jeszcze się wysyła — reakcja nie ma czego się złapać, zostaje kopiowanie.
    if (message.pending) {
      const text = messageText(message);
      if (text) showChatMessageActions(text);
      return;
    }
    openReactionMenu(message, true);
  };

  // Dotknięcie — godzina wiadomości (i buźka obok własnej); dwa szybkie dotknięcia — ❤️, kolejne dwa — zdejmują serce.
  const handleMessagePress = (message: Message) => {
    if (isSelectMode) {
      toggleSelectMessage(message.id);
      return;
    }
    if (tapTimerRef.current) {
      clearTimeout(tapTimerRef.current);
      tapTimerRef.current = null;
    }
    const now = Date.now();
    const last = lastTapRef.current;
    if (last && last.id === message.id && now - last.at < DOUBLE_TAP_MS) {
      lastTapRef.current = null;
      if (!message.pending) void saveReaction(message.id, myReaction(message) === HEART ? null : HEART);
      return;
    }
    lastTapRef.current = { id: message.id, at: now };
    tapTimerRef.current = setTimeout(() => {
      tapTimerRef.current = null;
      setActiveMsgId((current) => (current === message.id ? null : message.id));
    }, DOUBLE_TAP_MS);
  };

  // Czynności pod wiadomością w menu przytrzymania (jak w Messengerze: kopiuj, zapisz, zaznacz, usuń).
  const messageActions = (message: Message): ChatMenuAction[] => {
    const actions: ChatMenuAction[] = [];
    const text = messageText(message);
    if (text) actions.push({ key: 'copy', label: 'Kopiuj', icon: 'copy', onPress: () => { void copyChatMessage(text); } });
    if (message.message_type === 'image' && message.attachment_url) {
      const url = message.attachment_url;
      actions.push({ key: 'save', label: 'Zapisz zdjęcie', icon: 'download', onPress: () => { void savePhoto(url); } });
    }
    actions.push({
      key: 'select',
      label: 'Zaznacz',
      icon: 'check-circle',
      onPress: () => {
        setIsSelectMode(true);
        setSelectedIds(new Set([message.id]));
      },
    });
    actions.push({ key: 'hide', label: 'Usuń u mnie', icon: 'trash-2', destructive: true, onPress: () => hideForMe([message.id]) });
    return actions;
  };

  // Wiadomość z otwartym menu albo listą reakcji zniknęła (usunięta, odświeżona) — zamknij je.
  useEffect(() => {
    if (reactionMenu && !messages.some((m) => m.id === reactionMenu.id)) setReactionMenu(null);
    if (reactionSheetMsgId && !messages.find((m) => m.id === reactionSheetMsgId)?.reactions?.emoji) {
      setReactionSheetMsgId(null);
    }
  }, [messages, reactionMenu, reactionSheetMsgId]);

  const showAttachmentOptions = () => {
    Alert.alert('Dodaj załącznik', 'Wybierz źródło', [
      {
        text: 'Aparat',
        onPress: takePhoto,
      },
      {
        text: 'Zdjęcie lub wideo',
        onPress: pickImage,
      },
      {
        text: 'Dokument',
        onPress: pickDocument,
      },
      { text: 'Anuluj', style: 'cancel' },
    ]);
  };

  const takePhoto = async () => {
    const permission = await ImagePicker.requestCameraPermissionsAsync();

    if (!permission.granted) {
      Alert.alert('Brak uprawnień', 'Zezwól na dostęp do aparatu w ustawieniach.');
      return;
    }

    const result = await ImagePicker.launchCameraAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      quality: 0.8,
      exif: false,
    });

    if (result.canceled || !result.assets?.[0]) return;

    const asset = result.assets[0];
    const fileSize = asset.fileSize || 0;

    if (fileSize > MAX_FILE_SIZE) {
      Alert.alert('Za duży plik', `Maksymalny rozmiar to ${formatFileSize(MAX_FILE_SIZE)}`);
      return;
    }

    const mimeType = asset.mimeType || 'image/jpeg';
    const extensionMap: Record<string, string> = {
      'image/jpeg': 'jpg',
      'image/jpg': 'jpg',
      'image/png': 'png',
      'image/webp': 'webp',
      'image/heic': 'heic',
      'image/heif': 'heif',
    };
    const fallbackExtension = extensionMap[mimeType] || 'jpg';
    const fileName = `photo_${Date.now()}.${fallbackExtension}`;

    setPendingAttachment({
      uri: asset.uri,
      name: fileName,
      size: fileSize,
      mimeType,
    });
  };

  const pickImage = async () => {
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();

    if (!permission.granted) {
      Alert.alert('Brak uprawnień', 'Zezwól na dostęp do galerii w ustawieniach.');
      return;
    }

    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.All,
      quality: 0.8,
      videoMaxDuration: 60,
    });

    if (result.canceled || !result.assets?.[0]) return;

    const asset = result.assets[0];
    const fileSize = asset.fileSize || 0;
    const isVideo = asset.type === 'video';

    if (fileSize > MAX_FILE_SIZE) {
      Alert.alert('Za duży plik', `Maksymalny rozmiar to ${formatFileSize(MAX_FILE_SIZE)}`);
      return;
    }

    const mimeType = asset.mimeType || (isVideo ? 'video/mp4' : 'image/jpeg');

    const extensionMap: Record<string, string> = {
      'image/jpeg': 'jpg',
      'image/jpg': 'jpg',
      'image/png': 'png',
      'image/webp': 'webp',
      'image/heic': 'heic',
      'image/heif': 'heif',
      'video/mp4': 'mp4',
      'video/quicktime': 'mov',
    };

    const fallbackExtension = extensionMap[mimeType] || (isVideo ? 'mp4' : 'jpg');

    const originalName = asset.fileName?.trim();

    const fileName =
      originalName && originalName.includes('.')
        ? originalName
        : `${isVideo ? 'video' : 'image'}_${Date.now()}.${fallbackExtension}`;

    setPendingAttachment({
      uri: asset.uri,
      name: fileName,
      size: fileSize,
      mimeType,
    });
  };

  const pickDocument = async () => {
    const result = await DocumentPicker.getDocumentAsync({
      type: '*/*',
      copyToCacheDirectory: true,
    });

    if (result.canceled || !result.assets?.[0]) return;

    const doc = result.assets[0];

    if (doc.size && doc.size > MAX_FILE_SIZE) {
      Alert.alert('Za duży plik', `Maksymalny rozmiar to ${formatFileSize(MAX_FILE_SIZE)}`);
      return;
    }

    setPendingAttachment({
      uri: doc.uri,
      name: doc.name,
      size: doc.size || 0,
      mimeType: doc.mimeType || 'application/octet-stream',
    });
  };

  const formatMessageTime = (dateStr: string): string => {
    const date = new Date(dateStr);
    return date.toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' });
  };

  const formatDateSeparator = (dateStr: string): string => {
    const date = new Date(dateStr);
    const today = new Date();
    const yesterday = new Date(today);
    yesterday.setDate(yesterday.getDate() - 1);

    if (date.toDateString() === today.toDateString()) return 'Dzisiaj';
    if (date.toDateString() === yesterday.toDateString()) return 'Wczoraj';
    return date.toLocaleDateString('pl-PL', {
      day: 'numeric',
      month: 'long',
      year: date.getFullYear() !== today.getFullYear() ? 'numeric' : undefined,
    });
  };

  const openAttachment = (item: Message) => {
    if (!item.attachment_url) return;

    if (item.message_type === 'image') {
      setPreviewImage(item.attachment_url);
      return;
    }

    if (item.message_type === 'video') {
      Keyboard.dismiss();
      setPreviewVideo(item.attachment_url);
      return;
    }

    if (item.attachment_filename?.toLowerCase().endsWith('.pdf') || item.message_type === 'file') {
      setPreviewPdf(item.attachment_url);
      return;
    }
  };

  const renderAttachment = (item: Message, isMine: boolean) => {
    if (!item.attachment_url) return null;
  
    if (item.message_type === 'image') {
      return (
        <TouchableOpacity
          onPress={() => setPreviewImage(item.attachment_url)}
          onLongPress={() => handleLongPress(item.id)}
          activeOpacity={0.8}
        >
          <Image
            source={{ uri: item.attachment_url }}
            style={styles.attachmentImage}
            resizeMode="cover"
          />
        </TouchableOpacity>
      );
    }
  
    if (item.message_type === 'video') {
      return (
        <TouchableOpacity
          onPress={() => openAttachment(item)}
          onLongPress={() => handleLongPress(item.id)}
          style={styles.videoPlaceholder}
          activeOpacity={0.7}
        >
          <Feather name="play-circle" size={32} color="#fff" />
          <Text style={styles.videoLabel}>Odtwórz wideo</Text>
        </TouchableOpacity>
      );
    }
  
    const isPdf =
      item.attachment_filename?.toLowerCase().endsWith('.pdf') ||
      item.attachment_url.toLowerCase().includes('.pdf');
  
    return (
      <TouchableOpacity
        onPress={() => {
          if (isPdf) {
            setPreviewPdf(item.attachment_url);
          } else {
            openAttachment(item);
          }
        }}
        onLongPress={() => handleLongPress(item.id)}
        style={[
          styles.fileAttachment,
          isMine ? styles.fileAttachmentMine : styles.fileAttachmentTheirs,
        ]}
        activeOpacity={0.7}
      >
        <Feather
          name={isPdf ? 'file-text' : 'file'}
          size={18}
          color={isMine ? colors.background.primary : colors.primary.gold}
        />
  
        <View style={styles.fileInfo}>
          <Text
            style={[
              styles.fileName,
              isMine && styles.fileNameMine,
            ]}
            numberOfLines={1}
          >
            {item.attachment_filename || 'Plik'}
          </Text>
  
          {item.attachment_size ? (
            <Text
              style={[
                styles.fileSize,
                isMine && styles.fileSizeMine,
              ]}
            >
              {formatFileSize(item.attachment_size)}
            </Text>
          ) : null}
        </View>
  
        <Feather
          name={isPdf ? 'eye' : 'download'}
          size={14}
          color={isMine ? colors.background.primary : colors.text.tertiary}
        />
      </TouchableOpacity>
    );
  };

  const visibleMessages = messages.filter((m) => !deletedIds.has(m.id));

  const lastMineIndex = (() => {
    for (let i = visibleMessages.length - 1; i >= 0; i--) {
      if (visibleMessages[i].sender_id === employee?.id) return i;
    }
    return -1;
  })();

  const getReceiptStatus = (msg: Message): 'sending' | 'sent' | 'delivered' | 'read' => {
    if (msg.pending || !employee) return 'sending';
    return chatReceiptStatus(msg.created_at, participantsState, employee.id);
  };

  // „Wyświetlono 23:10” w rozmowie 1:1, „Wyświetlili: Anna, Piotr” w grupie.
  const readLabel = (msg: Message) => {
    if (!employee) return '✓✓ Wyświetlono';
    const readers = chatReadersOf(msg.created_at, participantsState, employee.id);
    if (conversation.is_group) return `✓✓ Wyświetlili: ${readers.map(participantName).join(', ')}`;
    const readAt = participantsState.get(readers[0] ?? '')?.last_read_at;
    return readAt ? `✓✓ Wyświetlono ${formatMessageTime(readAt)}` : '✓✓ Wyświetlono';
  };

  // Wnętrze dymka — w liście i na wierzchu menu reakcji (ten sam wygląd).
  const bubbleStyle = (item: Message, isMine: boolean) => [
    styles.bubble,
    isMine ? styles.bubbleMine : styles.bubbleTheirs,
    !!item.attachment_url && styles.bubbleWithAttachment,
    item.pending && styles.bubblePending,
  ];
  const renderBubbleContent = (item: Message, isMine: boolean) => {
    const hasTextContent = item.message_type === 'text' && !!item.content;
    const hasCaption =
      item.message_type !== 'text' &&
      !!item.content &&
      item.content !== (item.attachment_filename || '');
    return (
      <>
        {!!item.attachment_url && renderAttachment(item, isMine)}

        {hasCaption && (
          <ChatMessageText
            content={item.content}
            style={[styles.messageText, isMine && styles.messageTextMine, { marginTop: 6 }]}
            onLongPress={() => handleLongPress(item.id)}
            onPress={() => handleMessagePress(item)}
            onSelect={isSelectMode ? () => toggleSelectMessage(item.id) : undefined}
          />
        )}

        {hasTextContent && (
          <ChatMessageText
            content={item.content}
            style={[styles.messageText, isMine && styles.messageTextMine]}
            onLongPress={() => handleLongPress(item.id)}
            onPress={() => handleMessagePress(item)}
            onSelect={isSelectMode ? () => toggleSelectMessage(item.id) : undefined}
          />
        )}
      </>
    );
  };

  const renderMessage = ({ item, index }: { item: Message; index: number }) => {
    const isMine = item.sender_id === employee?.id;
    const sender = senders.get(item.sender_id) || conversation.participants.find(participant => participant.employee_id === item.sender_id)?.employee;
    const showAvatar =
      !isMine &&
      (index === visibleMessages.length - 1 ||
        item.sender_id !== visibleMessages[index + 1]?.sender_id ||
        new Date(visibleMessages[index + 1].created_at).getTime() - new Date(item.created_at).getTime() >= 60000);
    const isLastMine = isMine && index === lastMineIndex;
    const receiptStatus = isLastMine ? getReceiptStatus(item) : null;
    const showDateSep =
      index === 0 ||
      new Date(item.created_at).toDateString() !==
        new Date(visibleMessages[index - 1].created_at).toDateString();
    const consecutive =
      index > 0 &&
      visibleMessages[index - 1].sender_id === item.sender_id &&
      new Date(item.created_at).getTime() -
        new Date(visibleMessages[index - 1].created_at).getTime() <
        60000;
    const isSelected = selectedIds.has(item.id);
    const isActive = activeMsgId === item.id;
    // Mała buźka obok dymka (jak w Messengerze): przy cudzych wiadomościach zawsze, przy własnej — po dotknięciu.
    const showReactButton = !isSelectMode && !item.pending && (!isMine || isActive);
    const reaction = item.reactions?.emoji ? item.reactions : null;

    return (
      <View>
        {showDateSep && (
          <View style={styles.dateSeparator}>
            <View style={styles.dateLine} />
            <Text style={styles.dateText}>{formatDateSeparator(item.created_at)}</Text>
            <View style={styles.dateLine} />
          </View>
        )}

        <TouchableOpacity
          activeOpacity={isSelectMode ? 0.6 : 0.9}
          onLongPress={() => handleLongPress(item.id)}
          onPress={isSelectMode ? () => toggleSelectMessage(item.id) : undefined}
          style={[
            styles.messageRow,
            isMine && styles.messageRowMine,
            consecutive && styles.messageConsecutive,
          ]}
        >
          {isSelectMode && (
            <View style={styles.selectCircle}>
              <Feather
                name={isSelected ? 'check-circle' : 'circle'}
                size={20}
                color={isSelected ? colors.primary.gold : colors.text.tertiary}
              />
            </View>
          )}

          {!isMine && !isSelectMode && (
            <View style={styles.avatarSlot}>
              {showAvatar ? (
                <EmployeeAvatar
                  avatarUrl={sender?.avatar_url}
                  avatarMetadata={sender?.avatar_metadata}
                  employeeName={sender?.nickname || sender?.name || 'Pracownik'}
                  size={28}
                />
              ) : (
                <View style={{ width: 28 }} />
              )}
            </View>
          )}

          <View style={styles.bubbleWrapper}>
            {conversation.is_group && !isMine && !consecutive && sender && (
              <Text style={styles.senderName}>{sender.nickname || sender.name}</Text>
            )}
            <View
              style={[
                styles.bubbleContainer,
                reaction && styles.bubbleContainerWithReactions,
              ]}
            >
              <Pressable
                ref={(node) => {
                  if (node) bubbleRefs.current.set(item.id, node);
                  else bubbleRefs.current.delete(item.id);
                }}
                collapsable={false}
                onPress={() => handleMessagePress(item)}
                onLongPress={() => handleLongPress(item.id)}
                style={({ pressed }) => [bubbleStyle(item, isMine), pressed && !item.pending && styles.bubblePressed]}
              >
                {renderBubbleContent(item, isMine)}
              </Pressable>

              {reaction && (
                <View
                  style={[
                    styles.reactionsOverlay,
                    isMine ? styles.reactionsOverlayMine : styles.reactionsOverlayTheirs,
                  ]}
                >
                  <TouchableOpacity
                    activeOpacity={0.8}
                    onPress={() => setReactionSheetMsgId(item.id)}
                    onLongPress={() => setReactionSheetMsgId(item.id)}
                    disabled={isSelectMode}
                    accessibilityRole="button"
                    accessibilityLabel={`Reakcja ${reaction.emoji}`}
                    accessibilityHint="Pokazuje, kto zareagował"
                    style={[
                      styles.reactionBadge,
                      employee && reaction.user_id === employee.id && styles.reactionBadgeActive,
                    ]}
                  >
                    <Text style={styles.reactionBadgeEmoji}>{reaction.emoji}</Text>
                  </TouchableOpacity>
                </View>
              )}
            </View>

            {(showAvatar || isLastMine || isActive) && (
              <View style={[styles.messageMetaRow, isMine && styles.messageMetaRowMine]}>
                <Text style={[styles.messageTime, isMine && styles.messageTimeMine]}>
                  {formatMessageTime(item.created_at)}
                  {item.is_edited && ' (edytowane)'}
                </Text>
                {isLastMine && receiptStatus && (
                  <Text
                    style={[styles.receiptText, receiptStatus === 'read' && styles.receiptTextRead]}
                  >
                    {receiptStatus === 'sending'
                      ? 'Wysyłanie...'
                      : receiptStatus === 'sent'
                        ? '✓ Wysłano'
                        : receiptStatus === 'delivered'
                          ? '✓✓ Dostarczono'
                          : readLabel(item)}
                  </Text>
                )}
              </View>
            )}
          </View>

          {showReactButton && (
            <TouchableOpacity
              onPress={() => openReactionMenu(item, false)}
              hitSlop={8}
              style={[styles.reactButton, isMine ? styles.reactButtonMine : styles.reactButtonTheirs]}
              accessibilityRole="button"
              accessibilityLabel="Dodaj reakcję"
            >
              <Feather name="smile" size={16} color={colors.text.tertiary} />
            </TouchableOpacity>
          )}
        </TouchableOpacity>
      </View>
    );
  };

  // Klawiatura na iPhonie i Androidzie (edge-to-edge, Expo 54 — okno nie zmniejsza się pod klawiaturą): ekran czatu kończy się
  // nad paskiem zakładek, który zostaje pod klawiaturą, więc pole wpisywania podnosi się o to, co klawiatura zasłania ponad
  // paskiem; lista wiadomości kurczy się nad polem. (Wcześniej na Androidzie KeyboardAvoidingView liczył położenie ekranu bez
  // nagłówka aplikacji nad nim — pole zostawało pod klawiaturą.)
  const keyboardOverlap = keyboardHeight > 0 ? Math.max(keyboardHeight - tabBarHeight, 0) : 0;
  const reactionMenuMessage = reactionMenu ? visibleMessages.find((m) => m.id === reactionMenu.id) ?? null : null;
  const reactionSheetMessage = reactionSheetMsgId ? visibleMessages.find((m) => m.id === reactionSheetMsgId) ?? null : null;
  const reactorId = reactionSheetMessage?.reactions?.user_id;
  const reactor = reactorId
    ? senders.get(reactorId) || conversation.participants.find((participant) => participant.employee_id === reactorId)?.employee
    : undefined;
  return (
    <View style={styles.container}>
      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity onPress={onBack} style={styles.backButton}>
          <Feather name="chevron-left" size={26} color={colors.text.primary} />
        </TouchableOpacity>

        <View style={styles.headerInfo}>
          {!conversation.is_group && otherParticipant?.employee ? (
            <EmployeeAvatar
              avatarUrl={otherParticipant.employee.avatar_url}
              avatarMetadata={otherParticipant.employee.avatar_metadata}
              employeeName={otherParticipant.employee.nickname || otherParticipant.employee.name}
              size={36}
            />
          ) : (
            <View style={styles.headerGroupIcon}>
              <Feather name="users" size={16} color={colors.primary.gold} />
            </View>
          )}
          <View style={styles.headerTextWrap}>
            <Text style={styles.headerTitle} numberOfLines={1}>
              {conversationTitle}
            </Text>
            {(!conversation.is_group || !!typingLabel) && (
              <Text
                numberOfLines={1}
                style={[
                  styles.headerSubtitle,
                  !typingLabel && !otherParticipantOnline && styles.headerSubtitleOffline,
                ]}
              >
                {typingLabel || (otherParticipantOnline ? 'aktywny(a)' : 'offline')}
              </Text>
            )}
          </View>
        </View>

        <TouchableOpacity style={styles.headerAction} onPress={() => setShowMenu(!showMenu)}>
          <Feather name="more-vertical" size={20} color={colors.text.secondary} />
        </TouchableOpacity>
      </View>

      {showMenu && (
        <View style={styles.menuOverlay}>
          <TouchableOpacity
            style={styles.menuItem}
            onPress={() => {
              setIsSelectMode(true);
              setShowMenu(false);
            }}
          >
            <Feather name="check-circle" size={16} color={colors.primary.gold} />
            <Text style={styles.menuItemText}>Zaznacz wiadomo\u015bci</Text>
          </TouchableOpacity>
        </View>
      )}

      {/* Messages */}
      {isLoading ? (
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color={colors.primary.gold} />
        </View>
      ) : (
        <FlatList
          ref={flatListRef}
          data={visibleMessages}
          extraData={{ employeeId: employee?.id, senders, participantsState, selectedIds, activeMsgId, isSelectMode }}
          renderItem={renderMessage}
          keyboardShouldPersistTaps="handled"
          initialNumToRender={MESSAGE_PAGE_SIZE}
          onScrollBeginDrag={() => {
            userHasScrolledRef.current = true;
          }}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.messagesList}
          showsVerticalScrollIndicator={false}
          maintainVisibleContentPosition={{ minIndexForVisible: 0 }}
          onScroll={({ nativeEvent }) => {
            if (userHasScrolledRef.current && nativeEvent.contentOffset.y <= 80) {
              loadOlderMessages();
            }
          }}
          scrollEventThrottle={100}
          onLayout={() => {
            if (!userHasScrolledRef.current) {
              requestAnimationFrame(() => {
                flatListRef.current?.scrollToEnd({ animated: false });
              });
            }
          }}
          onContentSizeChange={() => {
            if (!userHasScrolledRef.current) {
              requestAnimationFrame(() => {
                flatListRef.current?.scrollToEnd({ animated: false });
              });
            }
          }}
          ListHeaderComponent={
            isLoadingOlder ? (
              <View style={{ paddingVertical: spacing.sm }}>
                <ActivityIndicator size="small" color={colors.primary.gold} />
              </View>
            ) : null
          }
          ListFooterComponent={
            // Trzy kropki jak w Messengerze, gdy rozmówca pisze (ten sam sygnał co „pisze…” w nagłówku).
            typingIds.length && !isSelectMode ? (
              <ChatTypingBubble
                person={conversation.participants.find((p) => p.employee_id === typingIds[0])?.employee}
                names={typingIds.map(participantName)}
              />
            ) : null
          }
          ListEmptyComponent={
            <View style={styles.emptyMessages}>
              <Feather name="message-circle" size={40} color={colors.text.tertiary} />
              <Text style={styles.emptyMessagesText}>Rozpocznij rozmowę!</Text>
            </View>
          }
        />
      )}

      {/* Selection mode action bar */}
      {isSelectMode && (
        <View style={styles.selectBar}>
          <TouchableOpacity onPress={exitSelectMode} style={styles.selectBarCancel}>
            <Text style={styles.selectBarCancelText}>Anuluj</Text>
          </TouchableOpacity>
          <Text style={styles.selectBarCount}>
            {selectedIds.size > 0 ? `Zaznaczono: ${selectedIds.size}` : 'Zaznacz wiadomości'}
          </Text>
          <TouchableOpacity
            onPress={deleteSelectedForMe}
            style={[styles.selectBarDelete, selectedIds.size === 0 && { opacity: 0.3 }]}
            disabled={selectedIds.size === 0}
          >
            <Feather name="trash-2" size={16} color="#ef4444" />
            <Text style={styles.selectBarDeleteText}>Usuń</Text>
          </TouchableOpacity>
        </View>
      )}

      {/* Pending attachment preview */}
      {pendingAttachment && (
        <View style={styles.pendingBar}>
          {pendingAttachment.mimeType.startsWith('image/') ? (
            <Image source={{ uri: pendingAttachment.uri }} style={styles.pendingThumb} />
          ) : (
            <View style={styles.pendingIconBox}>
              <Feather
                name={pendingAttachment.mimeType.startsWith('video/') ? 'video' : 'file-text'}
                size={16}
                color={colors.primary.gold}
              />
            </View>
          )}
          <View style={styles.pendingInfo}>
            <Text style={styles.pendingName} numberOfLines={1}>
              {pendingAttachment.name}
            </Text>
            <Text style={styles.pendingSize}>{formatFileSize(pendingAttachment.size)}</Text>
          </View>
          <TouchableOpacity onPress={() => setPendingAttachment(null)} style={styles.pendingRemove}>
            <Feather name="x" size={16} color={colors.text.tertiary} />
          </TouchableOpacity>
        </View>
      )}

      {previewVideo && (
        <ChatVideoPreview uri={previewVideo} onClose={() => setPreviewVideo(null)} />
      )}

      <Modal
        visible={!!previewImage}
        transparent
        animationType="fade"
        onRequestClose={() => setPreviewImage(null)}
      >
        <View style={styles.previewOverlay}>
          {previewImage && (
            <Image
              source={{ uri: previewImage }}
              style={styles.previewImageFull}
              resizeMode="contain"
            />
          )}

          <TouchableOpacity accessibilityRole="button" accessibilityLabel="Zamknij podgląd" style={[styles.previewClose, { top: insets.top + 12 }]} onPress={() => setPreviewImage(null)}>
            <Feather name="x" size={28} color="#fff" />
          </TouchableOpacity>
          <TouchableOpacity
            accessibilityRole="button" accessibilityLabel="Zapisz zdjęcie w galerii"
            accessibilityState={{ disabled: savingPhoto, busy: savingPhoto }}
            disabled={savingPhoto} onPress={() => void savePreviewPhoto()}
            style={{ position: 'absolute', bottom: insets.bottom + 24, flexDirection: 'row',
              alignItems: 'center', gap: 10, backgroundColor: colors.primary.gold,
              paddingHorizontal: 20, paddingVertical: 14, borderRadius: 24, opacity: savingPhoto ? 0.6 : 1 }}>
            {savingPhoto ? <ActivityIndicator color={colors.background.primary} /> :
              <Feather name="download" size={20} color={colors.background.primary} />}
            <Text style={{ color: colors.background.primary, fontWeight: '600' }}>
              {savingPhoto ? 'Zapisywanie…' : 'Zapisz zdjęcie'}
            </Text>
          </TouchableOpacity>
        </View>
      </Modal>

      <PdfPreviewModal url={previewPdf} title="Dokument PDF" onClose={() => setPreviewPdf(null)} />

      {reactionMenuMessage && reactionMenu && (
        <ChatReactionMenu
          frame={reactionMenu.frame}
          isMine={reactionMenuMessage.sender_id === employee?.id}
          current={myReaction(reactionMenuMessage)}
          bubble={
            <View style={bubbleStyle(reactionMenuMessage, reactionMenuMessage.sender_id === employee?.id)}>
              {renderBubbleContent(reactionMenuMessage, reactionMenuMessage.sender_id === employee?.id)}
            </View>
          }
          actions={reactionMenu.withActions ? messageActions(reactionMenuMessage) : []}
          onReact={(emoji) => { void saveReaction(reactionMenuMessage.id, emoji); }}
          onClose={() => setReactionMenu(null)}
        />
      )}

      <ChatReactionSheet
        reaction={reactionSheetMessage?.reactions?.emoji ? reactionSheetMessage.reactions : null}
        name={reactionSheetMessage?.reactions ? participantName(reactionSheetMessage.reactions.user_id) : ''}
        avatar={reactor ? (
          <EmployeeAvatar
            avatarUrl={reactor.avatar_url}
            avatarMetadata={reactor.avatar_metadata}
            employeeName={reactor.nickname || reactor.name || 'Pracownik'}
            size={32}
          />
        ) : null}
        mine={!!employee && reactionSheetMessage?.reactions?.user_id === employee.id}
        onRemove={() => {
          if (reactionSheetMessage) void saveReaction(reactionSheetMessage.id, null);
        }}
        onClose={() => setReactionSheetMsgId(null)}
      />

      {/* Input */}
      <View
        style={[
          styles.inputContainer,
          {
            paddingBottom: keyboardHeight > 0 ? keyboardOverlap + spacing.sm : Math.max(insets.bottom, spacing.sm),
          },
        ]}
      >
        <View style={styles.inputWrapper}>
          <TextInput
            style={styles.textInput}
            placeholder={pendingAttachment ? 'Komentarz (opcjonalnie)...' : 'Aa'}
            placeholderTextColor={colors.text.tertiary}
            value={inputText}
            onChangeText={(text) => {
              setInputText(text);
              if (text.trim()) notifyTyping();
            }}
            onFocus={() => markAsRead()}
            multiline
            maxLength={2000}
          />
          {inputText.trim().length > 0 || pendingAttachment ? (
            <TouchableOpacity style={styles.sendButton} onPress={sendMessage} disabled={isSending}>
              {isSending ? (
                <ActivityIndicator size="small" color="#fff" />
              ) : (
                <Feather name="send" size={18} color="#fff" />
              )}
            </TouchableOpacity>
          ) : (
            <TouchableOpacity style={styles.attachButton} onPress={showAttachmentOptions}>
              <Feather name="plus-circle" size={24} color={colors.primary.gold} />
            </TouchableOpacity>
          )}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background.primary,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border.default,
    backgroundColor: colors.background.secondary,
  },
  backButton: {
    padding: spacing.xs,
  },
  headerInfo: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    marginLeft: spacing.xs,
    gap: spacing.sm,
  },
  headerGroupIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.primary.gold + '20',
    justifyContent: 'center',
    alignItems: 'center',
  },
  headerTextWrap: {
    flex: 1,
  },
  headerTitle: {
    fontFamily: 'MBFAtom',
    textTransform: 'uppercase',
    fontSize: typography.fontSizes.md,
    fontWeight: '400',
    color: colors.text.primary,
  },
  headerSubtitle: {
    fontSize: typography.fontSizes.xs,
    color: colors.status.success,
  },
  headerSubtitleOffline: {
    color: colors.text.tertiary,
  },
  headerAction: {
    padding: spacing.sm,
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  messagesList: {
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.md,
    flexGrow: 1,
    justifyContent: 'flex-end',
  },
  dateSeparator: {
    flexDirection: 'row',
    alignItems: 'center',
    marginVertical: spacing.md,
    paddingHorizontal: spacing.md,
  },
  dateLine: {
    flex: 1,
    height: StyleSheet.hairlineWidth,
    backgroundColor: colors.border.default,
  },
  dateText: {
    fontSize: typography.fontSizes.xs,
    color: colors.text.tertiary,
    paddingHorizontal: spacing.sm,
  },
  messageRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    marginBottom: 2,
    paddingRight: 60,
  },
  messageRowMine: {
    flexDirection: 'row-reverse',
    paddingRight: 0,
    paddingLeft: 60,
  },
  messageConsecutive: {
    marginBottom: 1,
  },
  avatarSlot: {
    width: 32,
    marginRight: 6,
    alignItems: 'center',
    justifyContent: 'flex-end',
  },
  bubbleWrapper: {
    maxWidth: '80%',
  },
  senderName: {
    fontSize: 11,
    color: colors.text.tertiary,
    marginBottom: 2,
    marginLeft: 12,
    fontWeight: typography.fontWeights.medium as any,
  },
  bubble: {
    borderRadius: 18,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  bubbleMine: {
    backgroundColor: colors.primary.gold,
    borderBottomRightRadius: 4,
  },
  bubbleTheirs: {
    backgroundColor: colors.secondary.burgundyLight,
    borderBottomLeftRadius: 4,
  },
  bubbleWithAttachment: {
    paddingHorizontal: 6,
    paddingVertical: 6,
  },
  bubblePending: {
    opacity: 0.65,
  },
  bubblePressed: {
    opacity: 0.85,
  },
  messageText: {
    fontSize: typography.fontSizes.md,
    color: colors.text.primary,
    lineHeight: 20,
  },
  messageTextMine: {
    color: colors.background.primary,
  },
  messageTime: {
    fontSize: 10,
    color: colors.text.tertiary,
  },
  messageTimeMine: {
    textAlign: 'right',
  },
  messageMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 3,
    marginLeft: 12,
  },
  messageMetaRowMine: {
    justifyContent: 'flex-end',
    marginLeft: 0,
    marginRight: 12,
  },
  receiptText: {
    fontSize: 11,
    color: colors.text.tertiary,
    marginLeft: 4,
    fontWeight: '700',
  },
  receiptTextRead: {
    color: colors.primary.gold,
  },
  emptyMessages: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingBottom: 40,
  },
  emptyMessagesText: {
    fontSize: typography.fontSizes.sm,
    color: colors.text.tertiary,
    marginTop: spacing.sm,
  },
  // Attachment styles
  attachmentImage: {
    width: 200,
    height: 150,
    borderRadius: 12,
  },
  videoPlaceholder: {
    width: 200,
    height: 120,
    borderRadius: 12,
    backgroundColor: '#000',
    justifyContent: 'center',
    alignItems: 'center',
  },
  videoLabel: {
    color: '#fff',
    fontSize: 11,
    marginTop: 4,
    opacity: 0.8,
  },
  fileAttachment: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 10,
    gap: 8,
  },
  fileAttachmentMine: {
    backgroundColor: 'rgba(33,8,17,0.12)',
  },
  fileAttachmentTheirs: {
    backgroundColor: 'rgba(211,187,115,0.08)',
  },
  fileInfo: {
    flex: 1,
  },
  fileName: {
    fontSize: 12,
    fontWeight: '500' as any,
    color: colors.text.primary,
  },
  fileNameMine: {
    color: colors.background.primary,
  },
  fileSize: {
    fontSize: 10,
    color: colors.text.tertiary,
    marginTop: 1,
  },
  fileSizeMine: {
    color: 'rgba(33,8,17,0.55)',
  },
  // Pending attachment bar
  pendingBar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border.default,
    backgroundColor: colors.background.secondary,
    gap: 8,
  },
  pendingThumb: {
    width: 36,
    height: 36,
    borderRadius: 8,
  },
  pendingIconBox: {
    width: 36,
    height: 36,
    borderRadius: 8,
    backgroundColor: colors.primary.gold + '15',
    justifyContent: 'center',
    alignItems: 'center',
  },
  pendingInfo: {
    flex: 1,
  },
  pendingName: {
    fontSize: 12,
    color: colors.text.primary,
  },
  pendingSize: {
    fontSize: 10,
    color: colors.text.tertiary,
  },
  pendingRemove: {
    padding: 6,
  },
  // Input
  inputContainer: {
    paddingHorizontal: spacing.sm,
    paddingTop: spacing.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border.default,
    backgroundColor: colors.background.secondary,
  },
  inputWrapper: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    backgroundColor: colors.background.tertiary,
    borderRadius: 22,
    paddingLeft: 14,
    paddingRight: 4,
    paddingVertical: 4,
    minHeight: 42,
  },
  textInput: {
    flex: 1,
    fontSize: typography.fontSizes.md,
    color: colors.text.primary,
    maxHeight: 100,
    paddingVertical: 8,
  },
  sendButton: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: colors.primary.gold,
    justifyContent: 'center',
    alignItems: 'center',
  },
  attachButton: {
    padding: 5,
  },
  // Selection mode styles
  selectCircle: {
    marginRight: 8,
    justifyContent: 'center' as const,
  },
  selectBar: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    justifyContent: 'space-between' as const,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border.default,
    backgroundColor: colors.background.secondary,
  },
  selectBarCancel: {
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  selectBarCancelText: {
    fontSize: typography.fontSizes.sm,
    color: colors.text.secondary,
  },
  selectBarCount: {
    fontSize: typography.fontSizes.xs,
    color: colors.text.tertiary,
  },
  selectBarDelete: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: 'rgba(239, 68, 68, 0.1)',
  },
  selectBarDeleteText: {
    fontSize: typography.fontSizes.sm,
    color: '#ef4444',
    fontWeight: '500' as any,
  },
  // Menu overlay
  menuOverlay: {
    position: 'absolute' as const,
    top: 56,
    right: spacing.sm,
    backgroundColor: colors.background.secondary,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border.default,
    paddingVertical: 4,
    minWidth: 180,
    zIndex: 100,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 8,
  },
  menuItem: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  menuItemText: {
    fontSize: typography.fontSizes.sm,
    color: colors.text.primary,
  },
  // Reakcje: mała buźka obok dymka zajmuje odstęp z boku wiadomości (ujemny margines), więc nie zwęża dymka.
  reactButton: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignSelf: 'center' as const,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
    backgroundColor: colors.background.secondary,
  },
  reactButtonTheirs: {
    marginLeft: 6,
    marginRight: -34,
  },
  reactButtonMine: {
    marginRight: 6,
    marginLeft: -34,
  },
  bubbleContainer: {
    position: 'relative' as const,
  },

  bubbleContainerWithReactions: {
    marginBottom: 14,
  },

  reactionsOverlay: {
    position: 'absolute' as const,
    bottom: -20,
    zIndex: 20,
    elevation: 20,
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: 3,
  },

  reactionsOverlayMine: {
    left: -10,
  },

  reactionsOverlayTheirs: {
    right: -10,
  },
  reactionBadge: {
    minWidth: 28,
    height: 28,
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
    backgroundColor: colors.background.secondary,
    borderRadius: 14,
    paddingHorizontal: 6,
    gap: 2,
    borderWidth: 2,
    borderColor: colors.background.tertiary,
    shadowColor: '#000',
    shadowOffset: {
      width: 0,
      height: 2,
    },
    shadowOpacity: 0.5,
    shadowRadius: 4,
    elevation: 10,
  },

  reactionBadgeActive: {
    borderColor: colors.primary.gold,
    backgroundColor: colors.background.secondary,
  },
  reactionBadgeEmoji: {
    fontSize: 14,
    lineHeight: 18,
  },
  previewOverlay: {
    flex:1,
    backgroundColor:'rgba(0,0,0,0.95)',
    justifyContent:'center',
    alignItems:'center',
  },
  
  previewImageFull:{
    width: Dimensions.get('window').width,
    height: Dimensions.get('window').height * 0.8,
  },
  
  previewClose:{
    position:'absolute',
    top:60,
    right:20,
    width:44,
    height:44,
    borderRadius:22,
    backgroundColor:'rgba(255,255,255,0.15)',
    alignItems:'center',
    justifyContent:'center',
  },
});
