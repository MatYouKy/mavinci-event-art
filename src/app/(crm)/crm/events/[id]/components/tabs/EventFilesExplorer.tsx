'use client';

import { useState, useEffect, useRef } from 'react';
import { supabase } from '@/lib/supabase/browser';
import {
  Folder,
  File,
  Upload,
  FolderPlus,
  Grid3x3,
  List,
  Image as ImageIcon,
  Download,
  Trash2,
  CreditCard as Edit2,
  Copy,
  Move,
  ChevronRight,
  ChevronDown,
  ChevronLeft,
  MoreVertical,
  X,
  FileText,
  ExternalLink,
  Eye,
  Mail,
} from 'lucide-react';
import { useSnackbar } from '@/contexts/SnackbarContext';
import { useDialog } from '@/contexts/DialogContext';
import ResponsiveActionBar, { Action } from '@/components/crm/ResponsiveActionBar';
import StorageFileThumbnail from '@/components/crm/StorageFileThumbnail';
import FullScreenLoader from '@/components/UI/Loader/CustomModalLoader';
import EventMailComposeModal, { type EventMailCompose } from '@/components/crm/events/correspondence/EventMailComposeModal';
import { downloadMailAttachment } from '@/components/crm/email/mailAttachmentFiles';
import { mailAttachmentsProblem } from '@/lib/CRM/messages/mailAttachments';

interface FileItem {
  id: string;
  name: string;
  original_name: string;
  file_path: string;
  file_size: number;
  mime_type: string;
  thumbnail_url?: string;
  uploaded_by: string;
  created_at: string;
}

interface FolderItem {
  id: string;
  name: string;
  path: string;
  parent_folder_id: string | null;
  created_by: string;
  created_at: string;
  children?: FolderItem[];
}

type ViewMode = 'list' | 'grid' | 'thumbnails';
type SortBy = 'name' | 'date' | 'size' | 'type';

interface ContextMenuState {
  isOpen: boolean;
  x: number;
  y: number;
  item: FileItem | FolderItem | null;
  type: 'file' | 'folder' | null;
}

/**
 * Nazwy folderów dokumentacji handlowej (oferty, umowy, faktury, kalkulacje, rozliczenia) — ta sama reguła co
 * private.event_folder_is_formal_name w bazie (migracja 20261105090000). Taki folder dostaje widoczność „formal”
 * i widzą go tylko osoby z obszarem „oferta, umowa i formalności”.
 */
const FORMAL_FOLDER_NAME = /(umow|faktur|ofert|kalkulac|rozlicz|płatno|platno|kosztorys|finans)/;
const isFormalFolderName = (name: string) => FORMAL_FOLDER_NAME.test(name.toLocaleLowerCase('pl-PL'));
const FORMAL_FOLDER_BLOCKED =
  'Ta nazwa jest zarezerwowana dla dokumentacji handlowej (oferty, umowy, faktury, kalkulacje, rozliczenia). Taki folder byłby dla Ciebie niewidoczny — wybierz inną nazwę.';

export default function EventFilesExplorer({
  eventId,
  canViewCommercialDocs = true,
}: {
  eventId: string;
  /** Obszar „oferta, umowa i formalności”: bez niego nie można założyć folderu dokumentacji (byłby niewidoczny). */
  canViewCommercialDocs?: boolean;
}) {
  return (
    <div className="space-y-4">
      <EventFilesExplorerContent key={eventId} eventId={eventId} canViewCommercialDocs={canViewCommercialDocs} />
    </div>
  );
}

function EventFilesExplorerContent({
  eventId,
  canViewCommercialDocs,
}: {
  eventId: string;
  canViewCommercialDocs: boolean;
}) {
  const { showSnackbar } = useSnackbar();
  const { showConfirm } = useDialog();
  const [folders, setFolders] = useState<FolderItem[]>([]);
  const [files, setFiles] = useState<FileItem[]>([]);
  const [currentFolder, setCurrentFolder] = useState<string | null>(null);
  const [breadcrumbs, setBreadcrumbs] = useState<FolderItem[]>([]);
  const [viewMode, setViewMode] = useState<ViewMode>('list');
  const [sortBy, setSortBy] = useState<SortBy>('name');
  const [selectedItems, setSelectedItems] = useState<Set<string>>(new Set());
  const [contextMenu, setContextMenu] = useState<ContextMenuState>({
    isOpen: false,
    x: 0,
    y: 0,
    item: null,
    type: null,
  });
  const [showNewFolderModal, setShowNewFolderModal] = useState(false);
  const [showRenameModal, setShowRenameModal] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [renameValue, setRenameValue] = useState('');
  const [renameItem, setRenameItem] = useState<{ id: string; type: 'file' | 'folder' } | null>(
    null,
  );
  const [dragOver, setDragOver] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [previewFile, setPreviewFile] = useState<FileItem | null>(null);
  const [fileUrl, setFileUrl] = useState<string>('');
  const [bulkMenuOpen, setBulkMenuOpen] = useState(false);
  const bulkMenuRef = useRef<HTMLDivElement | null>(null);
  // „Wyślij e-mailem”: zaznaczone pliki pobrane do przeglądarki i dołączone do nowej wiadomości o evencie.
  const [mailCompose, setMailCompose] = useState<EventMailCompose | null>(null);
  const [preparingMail, setPreparingMail] = useState<{ done: number; total: number } | null>(null);
  const [isMobile, setIsMobile] = useState(false);

  const [clipboard, setClipboard] = useState<{
    mode: 'copy' | 'cut';
    type: 'file' | 'folder';
    ids: string[];
  } | null>(null);

  useEffect(() => {
    fetchFolders();
    fetchFiles();
  }, [eventId, currentFolder]);

  useEffect(() => {
    const checkMobile = () => {
      setIsMobile(window.innerWidth < 768);
    };

    checkMobile();
    window.addEventListener('resize', checkMobile);

    return () => window.removeEventListener('resize', checkMobile);
  }, []);

  useEffect(() => {
    const handleClickOutside = () => {
      setContextMenu({ isOpen: false, x: 0, y: 0, item: null, type: null });
    };

    if (contextMenu.isOpen) {
      document.addEventListener('click', handleClickOutside);
      return () => document.removeEventListener('click', handleClickOutside);
    }
  }, [contextMenu.isOpen]);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (!bulkMenuRef.current) return;
      if (!bulkMenuRef.current.contains(e.target as Node)) setBulkMenuOpen(false);
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  useEffect(() => {
    if (selectedItems.size === 0) setBulkMenuOpen(false);
  }, [selectedItems.size]);

  const lastClickedRef = useRef<string | null>(null);

  const toggleSelect = (id: string, opts?: { forceMulti?: boolean; event?: React.MouseEvent }) => {
    setSelectedItems((prev) => {
      const next = new Set(prev);

      const e = opts?.event;
      const multi = opts?.forceMulti || !!(e && (e.ctrlKey || e.metaKey));

      if (!multi) next.clear();

      if (next.has(id)) next.delete(id);
      else next.add(id);

      lastClickedRef.current = id;
      return next;
    });
  };

  const fetchFolders = async () => {
    const { data, error } = await supabase
      .from('event_folders')
      .select('*')
      .eq('event_id', eventId)
      .order('name');

    if (!error && data) {
      setFolders(buildFolderTree(data));
      updateBreadcrumbs(data);
    }
  };

  const fetchFiles = async () => {
    const query = supabase.from('event_files').select('*').eq('event_id', eventId);

    if (currentFolder) {
      query.eq('folder_id', currentFolder);
    } else {
      query.is('folder_id', null);
    }

    const { data, error } = await query.order('name');

    if (!error && data) {
      setFiles(data);
    }
  };

  const buildFolderTree = (flatFolders: any[]): FolderItem[] => {
    const folderMap = new Map<string, FolderItem>();
    const rootFolders: FolderItem[] = [];

    flatFolders.forEach((folder) => {
      folderMap.set(folder.id, { ...folder, children: [] });
    });

    folderMap.forEach((folder) => {
      if (folder.parent_folder_id === null) {
        rootFolders.push(folder);
      } else {
        const parent = folderMap.get(folder.parent_folder_id);
        if (parent) {
          parent.children = parent.children || [];
          parent.children.push(folder);
        }
      }
    });

    return rootFolders;
  };

  const updateBreadcrumbs = (allFolders: any[]) => {
    if (!currentFolder) {
      setBreadcrumbs([]);
      return;
    }

    const crumbs: FolderItem[] = [];
    let folderId: string | null = currentFolder;

    while (folderId) {
      const folder = allFolders.find((f) => f.id === folderId);
      if (folder) {
        crumbs.unshift(folder);
        folderId = folder.parent_folder_id;
      } else {
        break;
      }
    }

    setBreadcrumbs(crumbs);
  };

  const handleBulkDelete = async () => {
    if (selectedItems.size === 0) return;

    const confirmed = await showConfirm(`Usunąć ${selectedItems.size} elementów?`);
    if (!confirmed) return;

    const ids = Array.from(selectedItems);

    // w tym MVP: kasujemy tylko pliki (foldery zbiorczo to osobny temat: rekurencja)
    const toDeleteFiles = files.filter((f) => ids.includes(f.id));

    // Usunięte pliki trafiają do kosza na 30 dni (`event_file_trash`, wyzwalacz w bazie) — obiekt w magazynie zostaje
    // do przywrócenia, sprząta go serwer (`src/lib/native/finderFiles.ts` → `purge`).
    const { error } = await supabase
      .from('event_files')
      .delete()
      .in(
        'id',
        toDeleteFiles.map((f) => f.id),
      );
    showSnackbar('Pliki zostały usunięte', 'success');
    if (error) {
      console.error(error);
      showSnackbar('Błąd podczas usuwania', 'error');
      return;
    }

    setSelectedItems(new Set());
    fetchFiles();
  };

  /**
   * „Wyślij e-mailem”: zaznaczone pliki (foldery pomijane) pobrane jak „Z plików eventu” w oknie wysyłki i dołączone do nowej
   * wiadomości o evencie — w oknie można dołożyć kolejne pliki; wysłana wiadomość trafia do Korespondencji eventu.
   */
  const handleSendByEmail = async (ids: string[]) => {
    if (preparingMail) return;
    const chosen = files.filter((file) => ids.includes(file.id));
    if (!chosen.length) {
      showSnackbar('Zaznacz pliki do wysłania (foldery nie są dołączane).', 'warning');
      return;
    }
    const problem = mailAttachmentsProblem(chosen.length, chosen.reduce((total, file) => total + (file.file_size || 0), 0));
    if (problem) {
      showSnackbar(problem, 'error');
      return;
    }
    setPreparingMail({ done: 0, total: chosen.length });
    try {
      const attachments: globalThis.File[] = [];
      for (const [index, file] of chosen.entries()) {
        attachments.push(await downloadMailAttachment(`event-file:${file.id}`));
        setPreparingMail({ done: index + 1, total: chosen.length });
      }
      setMailCompose({ mode: 'new', attachments });
    } catch (failure) {
      showSnackbar(failure instanceof Error ? failure.message : 'Nie udało się pobrać plików do wiadomości.', 'error');
    } finally {
      setPreparingMail(null);
    }
  };

  const handleBulkCopy = () => {
    const ids = Array.from(selectedItems);
    const fileIds = files.filter((f) => ids.includes(f.id)).map((f) => f.id);
    if (!fileIds.length) return;

    setClipboard({ mode: 'copy', type: 'file', ids: fileIds });
    showSnackbar('Pliki zostały skopiowane', 'success');
  };

  const handleBulkCut = () => {
    const ids = Array.from(selectedItems);
    const fileIds = files.filter((f) => ids.includes(f.id)).map((f) => f.id);
    if (!fileIds.length) return;

    setClipboard({ mode: 'cut', type: 'file', ids: fileIds });
    showSnackbar('Pliki zostały wycięte', 'success');
  };

  const handlePaste = async () => {
    if (!clipboard) return;

    if (clipboard.type === 'file') {
      const selected = files.filter((f) => clipboard.ids.includes(f.id));
      if (!selected.length) return;

      for (const f of selected) {
        if (clipboard.mode === 'copy') {
          // 1) skopiuj w storage do nowej ścieżki
          const ext = f.original_name.split('.').pop();
          const newPath = `${eventId}/${Date.now()}_${Math.random().toString(36).slice(2)}.${ext}`;

          const { error: copyErr } = await supabase.storage
            .from('event-files')
            .copy(f.file_path, newPath);

          if (copyErr) {
            console.error(copyErr);
            continue;
          }

          // 2) dodaj rekord w DB
          await supabase.from('event_files').insert([
            {
              event_id: eventId,
              folder_id: currentFolder,
              name: f.name,
              original_name: f.original_name,
              file_path: newPath,
              file_size: f.file_size,
              mime_type: f.mime_type,
              thumbnail_url: f.thumbnail_url ?? null,
              uploaded_by: f.uploaded_by,
            },
          ]);
        }

        if (clipboard.mode === 'cut') {
          // “cut” jako przeniesienie do folderu: update folder_id
          await supabase.from('event_files').update({ folder_id: currentFolder }).eq('id', f.id);
        }
      }
    }

    if (clipboard.mode === 'cut') setClipboard(null);
    setSelectedItems(new Set());
    fetchFiles();
    showSnackbar('Pliki zostały wklejone', 'success');
  };

  const handleCreateFolder = async () => {
    if (!newFolderName.trim()) return;
    if (!canViewCommercialDocs && isFormalFolderName(newFolderName.trim())) {
      showSnackbar(FORMAL_FOLDER_BLOCKED, 'error');
      return;
    }

    const {
      data: { session },
    } = await supabase.auth.getSession();
    if (!session?.user?.id) return;

    const { error } = await supabase.from('event_folders').insert([
      {
        event_id: eventId,
        parent_folder_id: currentFolder,
        name: newFolderName.trim(),
        created_by: session.user.id,
      },
    ]);

    if (!error) {
      setShowNewFolderModal(false);
      setNewFolderName('');
      fetchFolders();
      showSnackbar('Folder został utworzony', 'success');
    } else {
      showSnackbar('Błąd podczas tworzenia folderu', 'error');
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const uploadedFiles = e.target.files;
    if (!uploadedFiles || uploadedFiles.length === 0) return;

    setUploading(true);
    const {
      data: { session },
    } = await supabase.auth.getSession();

    if (!session?.user?.id) {
      showSnackbar('Błąd podczas dodawania plików', 'error');
      setUploading(false);
      return;
    }

    let successCount = 0;

    for (const file of Array.from(uploadedFiles)) {
      const fileExt = file.name.split('.').pop();
      const fileName = `${eventId}/${Date.now()}_${Math.random().toString(36).substring(7)}.${fileExt}`;

      const { error: uploadError } = await supabase.storage
        .from('event-files')
        .upload(fileName, file);

      if (uploadError) {
        console.error('Upload error:', uploadError);
        showSnackbar(`Błąd uploadu: ${file.name}`, 'error');
        continue;
      }

      const {
        data: { publicUrl },
      } = supabase.storage.from('event-files').getPublicUrl(fileName);

      const { error: insertError } = await supabase.from('event_files').insert([
        {
          event_id: eventId,
          folder_id: currentFolder,
          name: file.name,
          original_name: file.name,
          file_path: fileName,
          file_size: file.size,
          mime_type: file.type,
          thumbnail_url: file.type.startsWith('image/') ? publicUrl : null,
          uploaded_by: session.user.id,
        },
      ]);

      if (insertError) {
        console.error('Insert error:', insertError);
        await supabase.storage.from('event-files').remove([fileName]);
        showSnackbar(`Błąd zapisu: ${file.name}`, 'error');
        continue;
      }

      successCount++;
    }

    if (successCount > 0) {
      showSnackbar(
        successCount === 1 ? 'Plik został dodany' : `Dodano ${successCount} plików`,
        'success',
      );
    }

    setUploading(false);
    fetchFiles();
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handleRename = async () => {
    if (!renameItem || !renameValue.trim()) return;

    if (renameItem.type === 'folder' && !canViewCommercialDocs && isFormalFolderName(renameValue.trim())) {
      showSnackbar(FORMAL_FOLDER_BLOCKED, 'error');
      return;
    }

    if (renameItem.type === 'folder') {
      const { error } = await supabase
        .from('event_folders')
        .update({ name: renameValue.trim() })
        .eq('id', renameItem.id);

      if (!error) {
        fetchFolders();
        showSnackbar('Nazwa folderu została zmieniona', 'success');
      }
    } else {
      const { error } = await supabase
        .from('event_files')
        .update({ name: renameValue.trim() })
        .eq('id', renameItem.id);

      if (!error) {
        fetchFiles();
        showSnackbar('Nazwa pliku została zmieniona', 'success');
      }
    }

    setShowRenameModal(false);
    setRenameValue('');
    setRenameItem(null);
  };

  const handleDelete = async (id: string, type: 'file' | 'folder') => {
    const confirmed = await showConfirm(
      `Czy na pewno chcesz usunąć ten ${type === 'folder' ? 'folder' : 'plik'}?`,
    );
    if (!confirmed) return;

    showSnackbar(`${type === 'folder' ? 'Folder' : 'Plik'} został usunięty`, 'success');

    if (type === 'folder') {
      const { error } = await supabase.from('event_folders').delete().eq('id', id);

      if (!error) {
        fetchFolders();
        showSnackbar('Folder został usunięty', 'success');
      } else {
        showSnackbar('Błąd podczas usuwania folderu', 'error');
      }
    } else {
      const file = files.find((f) => f.id === id);
      if (file) {
        // Do kosza na 30 dni — obiekt w magazynie zostaje (jak przy usuwaniu zaznaczonych).
        const { error } = await supabase.from('event_files').delete().eq('id', id);

        if (!error) {
          fetchFiles();
          showSnackbar('Plik został usunięty', 'success');
        } else {
          showSnackbar('Błąd podczas usuwania pliku', 'error');
        }
      }
    }
  };

  const handlePreview = async (file: FileItem) => {
    // Dla obrazków pokazujemy modal z podglądem
    if (file.mime_type.startsWith('image/')) {
      const {
        data: { publicUrl },
      } = supabase.storage.from('event-files').getPublicUrl(file.file_path);
      setFileUrl(publicUrl);
      setPreviewFile(file);
      return;
    }

    // Dla PDF i innych - otwórz w wewnętrznym podglądzie
    const { data, error } = await supabase.storage
      .from('event-files')
      .createSignedUrl(file.file_path, 3600);

    if (data?.signedUrl) {
      setFileUrl(data.signedUrl);
      setPreviewFile(file);
    } else {
      console.error('Error creating signed URL:', error);
      const {
        data: { publicUrl },
      } = supabase.storage.from('event-files').getPublicUrl(file.file_path);
      setFileUrl(publicUrl);
      setPreviewFile(file);
    }
  };

  const handleDownload = async (file: FileItem) => {
    const { data } = await supabase.storage.from('event-files').download(file.file_path);

    if (data) {
      const url = URL.createObjectURL(data);
      const a = document.createElement('a');
      a.href = url;
      a.download = file.original_name;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      showSnackbar('Plik został pobrany', 'success');
    } else {
      showSnackbar('Błąd podczas pobierania pliku', 'error');
    }
  };

  const handleContextMenu = (
    e: React.MouseEvent,
    item: FileItem | FolderItem,
    type: 'file' | 'folder',
  ) => {
    e.preventDefault();
    setContextMenu({
      isOpen: true,
      x: e.clientX,
      y: e.clientY,
      item,
      type,
    });
  };

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);

    const droppedFiles = Array.from(e.dataTransfer.files);
    if (droppedFiles.length === 0) return;

    setUploading(true);
    const {
      data: { session },
    } = await supabase.auth.getSession();
    if (!session?.user?.id) {
      setUploading(false);
      showSnackbar('Błąd podczas dodawania plików', 'error');
      return;
    }

    let successCount = 0;

    for (const file of droppedFiles) {
      const fileExt = file.name.split('.').pop();
      const fileName = `${eventId}/${Date.now()}_${Math.random().toString(36).substring(7)}.${fileExt}`;

      const { error: uploadError } = await supabase.storage
        .from('event-files')
        .upload(fileName, file);

      if (uploadError) {
        console.error('Upload error:', uploadError);
        showSnackbar(`Błąd uploadu: ${file.name}`, 'error');
        continue;
      }

      const {
        data: { publicUrl },
      } = supabase.storage.from('event-files').getPublicUrl(fileName);

      const { error: insertError } = await supabase.from('event_files').insert([
        {
          event_id: eventId,
          folder_id: currentFolder,
          name: file.name,
          original_name: file.name,
          file_path: fileName,
          file_size: file.size,
          mime_type: file.type,
          thumbnail_url: file.type.startsWith('image/') ? publicUrl : null,
          uploaded_by: session.user.id,
        },
      ]);

      if (insertError) {
        console.error('Insert error:', insertError);
        await supabase.storage.from('event-files').remove([fileName]);
        showSnackbar(`Błąd zapisu: ${file.name}`, 'error');
        continue;
      }

      successCount++;
    }

    setUploading(false);
    fetchFiles();
    if (successCount > 0) {
      showSnackbar(
        successCount === 1 ? 'Plik został dodany' : `Dodano ${successCount} plików`,
        'success',
      );
    }
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const formatFileSize = (bytes: number) => {
    if (bytes === 0) return '0 B';
    const k = 1024;
    const sizes = ['B', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return Math.round((bytes / Math.pow(k, i)) * 100) / 100 + ' ' + sizes[i];
  };

  const sortedFiles = [...files].sort((a, b) => {
    switch (sortBy) {
      case 'name':
        return a.name.localeCompare(b.name);
      case 'date':
        return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
      case 'size':
        return b.file_size - a.file_size;
      case 'type':
        return a.mime_type.localeCompare(b.mime_type);
      default:
        return 0;
    }
  });

  const renderFolderTree = (foldersList: FolderItem[], level = 0) => {
    return foldersList.map((folder) => (
      <div key={folder.id} style={{ marginLeft: `${level * 16}px` }}>
        <div
          className={`flex cursor-pointer items-center gap-2 rounded-lg px-3 py-2 transition-colors hover:bg-[#d3bb73]/10 ${
            currentFolder === folder.id ? 'bg-[#d3bb73]/20' : ''
          }`}
          onClick={() => setCurrentFolder(folder.id)}
          onContextMenu={(e) => handleContextMenu(e, folder, 'folder')}
        >
          {folder.children && folder.children.length > 0 ? (
            <ChevronDown className="h-4 w-4 text-[#e5e4e2]/60" />
          ) : (
            <ChevronRight className="h-4 w-4 text-[#e5e4e2]/60" />
          )}
          <Folder className="h-4 w-4 text-[#d3bb73]" />
          <span className="text-sm text-[#e5e4e2]">{folder.name}</span>
        </div>
        {folder.children &&
          folder.children.length > 0 &&
          renderFolderTree(folder.children, level + 1)}
      </div>
    ));
  };

  const getFlatFolderList = (
    foldersList: FolderItem[],
    parentId: string | null = null,
  ): FolderItem[] => {
    return foldersList
      .filter((f) => f.parent_folder_id === parentId)
      .flatMap((folder) => [folder, ...getFlatFolderList(foldersList, folder.id)]);
  };

  const allFlatFolders = getFlatFolderList(
    folders.flatMap(function flatten(f): FolderItem[] {
      return [f, ...(f.children || []).flatMap(flatten)];
    }),
  );

  const currentFolderSubfolders = allFlatFolders.filter(
    (f) => f.parent_folder_id === currentFolder,
  );

  const mobileActions: Action[] = [
    {
      label: 'Nowy folder',
      icon: <FolderPlus className="h-4 w-4" />,
      onClick: () => setShowNewFolderModal(true),
      variant: 'default',
    },
    {
      label: 'Upload plików',
      icon: <Upload className="h-4 w-4" />,
      onClick: () => fileInputRef.current?.click(),
      variant: 'primary',
    },
    ...(selectedItems.size > 0
      ? [
          {
            label: 'Wyślij e-mailem',
            icon: <Mail className="h-4 w-4" />,
            onClick: () => void handleSendByEmail(Array.from(selectedItems)),
            variant: 'default' as const,
          },
          {
            label: 'Kopiuj',
            icon: <Copy className="h-4 w-4" />,
            onClick: handleBulkCopy,
            variant: 'default' as const,
          },
          {
            label: 'Wytnij',
            icon: <Move className="h-4 w-4" />,
            onClick: handleBulkCut,
            variant: 'default' as const,
          },
          {
            label: 'Usuń',
            icon: <Trash2 className="h-4 w-4" />,
            onClick: handleBulkDelete,
            variant: 'danger' as const,
          },
        ]
      : []),
    ...(clipboard
      ? [
          {
            label: 'Wklej',
            icon: <Copy className="h-4 w-4" />,
            onClick: handlePaste,
            variant: 'primary' as const,
          },
        ]
      : []),
  ];

  const mailLayer = (
    <>
      <FullScreenLoader
        show={preparingMail !== null}
        title="Przygotowywanie załączników"
        description={preparingMail ? `Pobieranie plików ${Math.min(preparingMail.done + 1, preparingMail.total)} z ${preparingMail.total}…` : ''}
      />
      {mailCompose && <EventMailComposeModal eventId={eventId} compose={mailCompose} onClose={() => setMailCompose(null)} />}
    </>
  );

  if (isMobile) {
    return (
      <div className="flex h-[600px] flex-col overflow-hidden rounded-xl border border-[#d3bb73]/10 bg-[#1c1f33]">
        {mailLayer}
        <div className="flex-shrink-0 border-b border-[#d3bb73]/10 p-3">
          <div className="mb-2 flex items-center justify-between">
            {currentFolder ? (
              <button
                onClick={() => {
                  const parent = allFlatFolders.find((f) => f.id === currentFolder);
                  setCurrentFolder(parent?.parent_folder_id || null);
                }}
                className="flex items-center gap-2 text-sm text-[#d3bb73] hover:underline"
              >
                <ChevronLeft className="h-4 w-4" />
                Wstecz
              </button>
            ) : (
              <h3 className="text-sm font-medium text-[#e5e4e2]">Pliki</h3>
            )}

            <ResponsiveActionBar actions={mobileActions} />
          </div>

          <div className="flex items-center gap-2 overflow-x-auto">
            <button
              onClick={() => setCurrentFolder(null)}
              className="whitespace-nowrap text-xs text-[#d3bb73] hover:underline"
            >
              Główny
            </button>
            {breadcrumbs.map((crumb, idx) => (
              <div key={crumb.id} className="flex items-center gap-2">
                <ChevronRight className="h-3 w-3 text-[#e5e4e2]/40" />
                <button
                  onClick={() => setCurrentFolder(crumb.id)}
                  className="whitespace-nowrap text-xs text-[#d3bb73] hover:underline"
                >
                  {crumb.name}
                </button>
              </div>
            ))}
          </div>
        </div>

        <div
          className="flex-1 overflow-y-auto p-3"
          onDrop={handleDrop}
          onDragOver={(e) => {
            e.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
        >
          {dragOver && (
            <div className="absolute inset-0 z-10 flex items-center justify-center rounded-lg border-2 border-dashed border-[#d3bb73] bg-[#d3bb73]/10">
              <div className="text-center">
                <Upload className="mx-auto mb-2 h-12 w-12 text-[#d3bb73]" />
                <p className="text-[#e5e4e2]">Upuść pliki tutaj</p>
              </div>
            </div>
          )}

          {currentFolderSubfolders.length === 0 && sortedFiles.length === 0 ? (
            <div className="py-12 text-center">
              <File className="mx-auto mb-4 h-12 w-12 text-[#e5e4e2]/20" />
              <p className="text-sm text-[#e5e4e2]/60">Brak plików</p>
              <p className="mt-1 text-xs text-[#e5e4e2]/40">Przeciągnij pliki lub kliknij Upload</p>
            </div>
          ) : (
            <div className="space-y-1">
              {currentFolderSubfolders.map((folder) => (
                <button
                  key={folder.id}
                  onClick={() => setCurrentFolder(folder.id)}
                  className="flex w-full items-center gap-3 rounded-lg bg-[#0f1119] p-3 transition-colors hover:bg-[#0f1119]/50"
                >
                  <Folder className="h-5 w-5 flex-shrink-0 text-[#d3bb73]" />
                  <span className="flex-1 truncate text-left text-sm text-[#e5e4e2]">
                    {folder.name}
                  </span>
                  <ChevronRight className="h-4 w-4 text-[#e5e4e2]/40" />
                </button>
              ))}

              {sortedFiles.map((file) => (
                <div
                  key={file.id}
                  className={`flex items-center gap-3 rounded-lg p-3 ${
                    selectedItems.has(file.id)
                      ? 'border border-[#d3bb73]/30 bg-[#d3bb73]/15'
                      : 'bg-[#0f1119] hover:bg-[#0f1119]/50'
                  }`}
                  onClick={(e) => toggleSelect(file.id, { event: e })}
                >
                  <div className="flex-shrink-0" onClick={(e) => e.stopPropagation()}>
                    <input
                      type="checkbox"
                      checked={selectedItems.has(file.id)}
                      onChange={() => toggleSelect(file.id, { forceMulti: true })}
                      className="h-4 w-4 accent-[#d3bb73]"
                    />
                  </div>
                  <StorageFileThumbnail
                    storagePath={file.file_path}
                    mimeType={file.mime_type}
                    fileName={file.original_name || file.name}
                    alt={file.name}
                    className="h-11 w-11 rounded-md border border-[#d3bb73]/10"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm text-[#e5e4e2]">{file.name}</p>
                    <p className="text-xs text-[#e5e4e2]/40">{formatFileSize(file.file_size)}</p>
                  </div>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      handlePreview(file);
                    }}
                    className="flex-shrink-0 rounded p-1 text-[#d3bb73] hover:bg-[#d3bb73]/10"
                  >
                    <Eye className="h-4 w-4" />
                  </button>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      handleContextMenu(e, file, 'file');
                    }}
                    className="flex-shrink-0 rounded p-1 text-[#e5e4e2]/60 hover:bg-[#d3bb73]/10"
                  >
                    <MoreVertical className="h-4 w-4" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        <input
          ref={fileInputRef}
          type="file"
          multiple
          onChange={handleFileUpload}
          className="hidden"
        />
      </div>
    );
  }

  return (
    <div className="flex h-[600px] overflow-hidden rounded-xl border border-[#d3bb73]/10 bg-[#1c1f33]">
      {mailLayer}
      <div className="w-64 overflow-y-auto border-r border-[#d3bb73]/10 p-4">
        <div className="mb-4 flex items-center justify-between">
          <h3 className="text-sm font-medium text-[#e5e4e2]">Foldery</h3>
          <button
            onClick={() => setShowNewFolderModal(true)}
            className="rounded p-1 text-[#d3bb73] transition-colors hover:bg-[#d3bb73]/10"
          >
            <FolderPlus className="h-4 w-4" />
          </button>
        </div>

        <div
          className={`mb-2 flex cursor-pointer items-center gap-2 rounded-lg px-3 py-2 transition-colors hover:bg-[#d3bb73]/10 ${
            currentFolder === null ? 'bg-[#d3bb73]/20' : ''
          }`}
          onClick={() => setCurrentFolder(null)}
        >
          <Folder className="h-4 w-4 text-[#d3bb73]" />
          <span className="text-sm text-[#e5e4e2]">Główny folder</span>
        </div>

        {renderFolderTree(folders)}
      </div>

      <div className="flex flex-1 flex-col">
        <div className="flex items-center justify-between border-b border-[#d3bb73]/10 p-4">
          <div className="flex items-center gap-2">
            <button
              onClick={() => setCurrentFolder(null)}
              className="text-sm text-[#d3bb73] hover:underline"
            >
              Główny
            </button>
            {breadcrumbs.map((crumb, idx) => (
              <div key={crumb.id} className="flex items-center gap-2">
                <ChevronRight className="h-4 w-4 text-[#e5e4e2]/40" />
                <button
                  onClick={() => setCurrentFolder(crumb.id)}
                  className="text-sm text-[#d3bb73] hover:underline"
                >
                  {crumb.name}
                </button>
              </div>
            ))}
          </div>

          <div className="flex items-center gap-2">
            {selectedItems.size > 0 && (
              <div className="relative mr-2 flex items-center gap-2" ref={bulkMenuRef}>
                <button
                  type="button"
                  onClick={() => void handleSendByEmail(Array.from(selectedItems))}
                  disabled={preparingMail !== null}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#d3bb73]/20 px-3 py-1.5 text-sm text-[#d3bb73] hover:bg-[#d3bb73]/10 disabled:opacity-50"
                  title="Wyślij zaznaczone pliki e-mailem — w oknie wiadomości możesz dołożyć kolejne pliki"
                >
                  <Mail className="h-4 w-4" />
                  Wyślij e-mailem
                </button>
                <span className="text-xs text-[#e5e4e2]/60">{selectedItems.size}</span>

                <button
                  type="button"
                  onClick={() => setBulkMenuOpen((v) => !v)}
                  className="rounded-lg border border-[#d3bb73]/20 p-2 text-[#e5e4e2]/80 hover:bg-[#d3bb73]/10"
                  title="Akcje"
                >
                  <MoreVertical className="h-4 w-4" />
                </button>

                {bulkMenuOpen && (
                  <div className="absolute right-0 top-[calc(100%+8px)] z-50 w-48 overflow-hidden rounded-xl border border-[#d3bb73]/20 bg-[#0f1119] shadow-xl">
                    <button
                      onClick={() => {
                        handleBulkCopy();
                        setBulkMenuOpen(false);
                      }}
                      className="flex w-full items-center gap-2 px-4 py-2 text-left text-sm text-[#e5e4e2] hover:bg-[#d3bb73]/10"
                    >
                      <Copy className="h-4 w-4 text-[#d3bb73]" />
                      Kopiuj
                    </button>

                    <button
                      onClick={() => {
                        handleBulkCut();
                        setBulkMenuOpen(false);
                      }}
                      className="flex w-full items-center gap-2 px-4 py-2 text-left text-sm text-[#e5e4e2] hover:bg-[#d3bb73]/10"
                    >
                      <Move className="h-4 w-4 text-[#d3bb73]" />
                      Wytnij
                    </button>

                    <div className="h-px bg-[#d3bb73]/10" />

                    <button
                      onClick={() => {
                        handleBulkDelete();
                        setBulkMenuOpen(false);
                      }}
                      className="flex w-full items-center gap-2 px-4 py-2 text-left text-sm text-red-300 hover:bg-red-500/10"
                    >
                      <Trash2 className="h-4 w-4" />
                      Usuń
                    </button>
                  </div>
                )}
                {clipboard && (
                  <>
                    <div className="h-px bg-[#d3bb73]/10" />
                    <button
                      onClick={() => {
                        handlePaste();
                        setBulkMenuOpen(false);
                      }}
                      className="flex w-full items-center gap-2 bg-[#d3bb73] px-4 py-2 text-left text-sm text-[#1c1f33] hover:bg-[#d3bb73]/90"
                    >
                      Wklej
                    </button>
                  </>
                )}
              </div>
            )}

            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as SortBy)}
              className="rounded-lg border border-[#d3bb73]/20 bg-[#0f1119] px-3 py-1 text-sm text-[#e5e4e2] focus:border-[#d3bb73] focus:outline-none"
            >
              <option value="name">Nazwa</option>
              <option value="date">Data</option>
              <option value="size">Rozmiar</option>
              <option value="type">Typ</option>
            </select>

            <div className="flex items-center gap-1 rounded-lg border border-[#d3bb73]/20 p-1">
              <button
                onClick={() => setViewMode('list')}
                className={`rounded p-1 transition-colors ${
                  viewMode === 'list'
                    ? 'bg-[#d3bb73]/20 text-[#d3bb73]'
                    : 'text-[#e5e4e2]/60 hover:bg-[#d3bb73]/10'
                }`}
              >
                <List className="h-4 w-4" />
              </button>
              <button
                onClick={() => setViewMode('grid')}
                className={`rounded p-1 transition-colors ${
                  viewMode === 'grid'
                    ? 'bg-[#d3bb73]/20 text-[#d3bb73]'
                    : 'text-[#e5e4e2]/60 hover:bg-[#d3bb73]/10'
                }`}
              >
                <Grid3x3 className="h-4 w-4" />
              </button>
              <button
                onClick={() => setViewMode('thumbnails')}
                className={`rounded p-1 transition-colors ${
                  viewMode === 'thumbnails'
                    ? 'bg-[#d3bb73]/20 text-[#d3bb73]'
                    : 'text-[#e5e4e2]/60 hover:bg-[#d3bb73]/10'
                }`}
              >
                <ImageIcon className="h-4 w-4" />
              </button>
            </div>

            <button
              onClick={() => fileInputRef.current?.click()}
              disabled={uploading}
              className="flex items-center gap-2 rounded-lg bg-[#d3bb73] px-4 py-2 text-sm font-medium text-[#1c1f33] transition-colors hover:bg-[#d3bb73]/90 disabled:opacity-50"
            >
              <Upload className="h-4 w-4" />
              {uploading ? 'Uploading...' : 'Upload'}
            </button>
            <input
              ref={fileInputRef}
              type="file"
              multiple
              onChange={handleFileUpload}
              className="hidden"
            />
          </div>
        </div>

        <div
          className="flex-1 overflow-y-auto p-4"
          onDrop={handleDrop}
          onDragOver={(e) => {
            e.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
        >
          {dragOver && (
            <div className="absolute inset-0 z-10 flex items-center justify-center rounded-lg border-2 border-dashed border-[#d3bb73] bg-[#d3bb73]/10">
              <div className="text-center">
                <Upload className="mx-auto mb-2 h-12 w-12 text-[#d3bb73]" />
                <p className="text-[#e5e4e2]">Upuść pliki tutaj</p>
              </div>
            </div>
          )}

          {sortedFiles.length === 0 ? (
            <div className="py-12 text-center">
              <File className="mx-auto mb-4 h-12 w-12 text-[#e5e4e2]/20" />
              <p className="text-[#e5e4e2]/60">Brak plików w tym folderze</p>
              <p className="mt-2 text-sm text-[#e5e4e2]/40">
                Przeciągnij i upuść pliki lub kliknij Upload
              </p>
            </div>
          ) : viewMode === 'list' ? (
            <div className="space-y-1" onClick={() => setSelectedItems(new Set())}>
              {sortedFiles.map((file) => (
                <div
                  key={file.id}
                  className={`group flex cursor-pointer items-center gap-3 rounded-lg p-3 ${selectedItems.has(file.id) ? 'border border-[#d3bb73]/30 bg-[#d3bb73]/15' : 'hover:bg-[#d3bb73]/5'} `}
                  onClick={(e) => toggleSelect(file.id, { event: e })}
                  onDoubleClick={() => handlePreview(file)} // ✅ podgląd na double click
                  onContextMenu={(e) => handleContextMenu(e, file, 'file')}
                >
                  <div
                    className={`transition-opacity ${
                      selectedItems.has(file.id)
                        ? 'opacity-100'
                        : 'opacity-0 group-hover:opacity-100'
                    }`}
                    onClick={(e) => e.stopPropagation()}
                  >
                    <input
                      type="checkbox"
                      checked={selectedItems.has(file.id)}
                      onChange={() => toggleSelect(file.id, { forceMulti: true })}
                      className="h-4 w-4 accent-[#d3bb73]"
                    />
                  </div>
                  <StorageFileThumbnail
                    storagePath={file.file_path}
                    mimeType={file.mime_type}
                    fileName={file.original_name || file.name}
                    alt={file.name}
                    className="h-10 w-10 rounded-md border border-[#d3bb73]/10"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm text-[#e5e4e2]">{file.name}</p>
                    <p className="text-xs text-[#e5e4e2]/40">
                      {formatFileSize(file.file_size)} •{' '}
                      {new Date(file.created_at).toLocaleDateString('pl-PL')}
                    </p>
                  </div>
                  <div className="flex items-center gap-1 opacity-0 transition-opacity group-hover:opacity-100">
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        handlePreview(file);
                      }}
                      className="rounded p-1 text-[#d3bb73] hover:bg-[#d3bb73]/10"
                      title="Podgląd"
                    >
                      <Eye className="h-4 w-4" />
                    </button>
                    <button
                      onClick={() => handleDownload(file)}
                      className="rounded p-1 text-[#d3bb73] hover:bg-[#d3bb73]/10"
                      title="Pobierz"
                    >
                      <Download className="h-4 w-4" />
                    </button>
                    <button
                      onClick={() => {
                        setRenameItem({ id: file.id, type: 'file' });
                        setRenameValue(file.name);
                        setShowRenameModal(true);
                      }}
                      className="rounded p-1 text-[#d3bb73] hover:bg-[#d3bb73]/10"
                    >
                      <Edit2 className="h-4 w-4" />
                    </button>
                    <button
                      onClick={() => handleDelete(file.id, 'file')}
                      className="rounded p-1 text-red-400 hover:bg-red-400/10"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          ) : viewMode === 'grid' ? (
            <div className="grid grid-cols-4 gap-4">
              {sortedFiles.map((file) => (
                <div
                  key={file.id}
                  className="group cursor-pointer rounded-lg border border-[#d3bb73]/10 bg-[#0f1119] p-4 hover:border-[#d3bb73]/30"
                  onContextMenu={(e) => handleContextMenu(e, file, 'file')}
                  onClick={() => handlePreview(file)}
                >
                  <StorageFileThumbnail
                    storagePath={file.file_path}
                    mimeType={file.mime_type}
                    fileName={file.original_name || file.name}
                    alt={file.name}
                    className="mb-3 h-24 w-full rounded-md border border-[#d3bb73]/10"
                  />
                  <p className="mb-1 truncate text-sm text-[#e5e4e2]">{file.name}</p>
                  <p className="text-xs text-[#e5e4e2]/40">{formatFileSize(file.file_size)}</p>
                </div>
              ))}
            </div>
          ) : (
            <div className="grid grid-cols-5 gap-4">
              {sortedFiles.map((file) => (
                <div
                  key={file.id}
                  className="group cursor-pointer overflow-hidden rounded-lg border border-[#d3bb73]/10 bg-[#0f1119] hover:border-[#d3bb73]/30"
                  onContextMenu={(e) => handleContextMenu(e, file, 'file')}
                  onClick={() => handlePreview(file)}
                >
                  <StorageFileThumbnail
                    storagePath={file.file_path}
                    mimeType={file.mime_type}
                    fileName={file.original_name || file.name}
                    alt={file.name}
                    className="h-32 w-full"
                  />
                  <div className="p-2">
                    <p className="truncate text-xs text-[#e5e4e2]">{file.name}</p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {contextMenu.isOpen && (
        <div
          className="fixed z-50 rounded-lg border border-[#d3bb73]/20 bg-[#0f1119] py-2 shadow-lg"
          style={{ top: contextMenu.y, left: contextMenu.x }}
        >
          {contextMenu.type === 'file' && contextMenu.item && (
            <>
              <button
                onClick={() => {
                  handlePreview(contextMenu.item as FileItem);
                  setContextMenu({ ...contextMenu, isOpen: false });
                }}
                className="flex w-full items-center gap-2 px-4 py-2 text-sm text-[#e5e4e2] hover:bg-[#d3bb73]/10"
              >
                <Eye className="h-4 w-4" />
                Podgląd
              </button>
              <button
                onClick={() => {
                  handleDownload(contextMenu.item as FileItem);
                  setContextMenu({ ...contextMenu, isOpen: false });
                }}
                className="flex w-full items-center gap-2 px-4 py-2 text-sm text-[#e5e4e2] hover:bg-[#d3bb73]/10"
              >
                <Download className="h-4 w-4" />
                Pobierz
              </button>
              <button
                onClick={() => {
                  const item = contextMenu.item as FileItem;
                  setContextMenu({ ...contextMenu, isOpen: false });
                  void handleSendByEmail(selectedItems.has(item.id) ? Array.from(selectedItems) : [item.id]);
                }}
                className="flex w-full items-center gap-2 px-4 py-2 text-sm text-[#e5e4e2] hover:bg-[#d3bb73]/10"
              >
                <Mail className="h-4 w-4" />
                Wyślij e-mailem
              </button>
              <button
                onClick={() => {
                  setRenameItem({ id: contextMenu.item!.id, type: 'file' });
                  setRenameValue((contextMenu.item as FileItem).name);
                  setShowRenameModal(true);
                  setContextMenu({ ...contextMenu, isOpen: false });
                }}
                className="flex w-full items-center gap-2 px-4 py-2 text-sm text-[#e5e4e2] hover:bg-[#d3bb73]/10"
              >
                <Edit2 className="h-4 w-4" />
                Zmień nazwę
              </button>
              <button
                onClick={() => {
                  handleDelete(contextMenu.item!.id, 'file');
                  setContextMenu({ ...contextMenu, isOpen: false });
                }}
                className="flex w-full items-center gap-2 px-4 py-2 text-sm text-red-400 hover:bg-red-400/10"
              >
                <Trash2 className="h-4 w-4" />
                Usuń
              </button>
            </>
          )}
          {contextMenu.type === 'folder' && contextMenu.item && (
            <>
              <button
                onClick={() => {
                  setRenameItem({ id: contextMenu.item!.id, type: 'folder' });
                  setRenameValue((contextMenu.item as FolderItem).name);
                  setShowRenameModal(true);
                  setContextMenu({ ...contextMenu, isOpen: false });
                }}
                className="flex w-full items-center gap-2 px-4 py-2 text-sm text-[#e5e4e2] hover:bg-[#d3bb73]/10"
              >
                <Edit2 className="h-4 w-4" />
                Zmień nazwę
              </button>
              <button
                onClick={() => {
                  handleDelete(contextMenu.item!.id, 'folder');
                  setContextMenu({ ...contextMenu, isOpen: false });
                }}
                className="flex w-full items-center gap-2 px-4 py-2 text-sm text-red-400 hover:bg-red-400/10"
              >
                <Trash2 className="h-4 w-4" />
                Usuń
              </button>
            </>
          )}
        </div>
      )}

      {showNewFolderModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50">
          <div className="w-full max-w-md rounded-xl border border-[#d3bb73]/20 bg-[#0f1119] p-6">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-lg font-light text-[#e5e4e2]">Nowy folder</h3>
              <button
                onClick={() => {
                  setShowNewFolderModal(false);
                  setNewFolderName('');
                }}
                className="text-[#e5e4e2]/60 hover:text-[#e5e4e2]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <input
              type="text"
              value={newFolderName}
              onChange={(e) => setNewFolderName(e.target.value)}
              placeholder="Nazwa folderu"
              className="mb-4 w-full rounded-lg border border-[#d3bb73]/20 bg-[#1c1f33] px-4 py-2 text-[#e5e4e2] focus:border-[#d3bb73] focus:outline-none"
              onKeyDown={(e) => e.key === 'Enter' && handleCreateFolder()}
            />
            <div className="flex justify-end gap-2">
              <button
                onClick={() => {
                  setShowNewFolderModal(false);
                  setNewFolderName('');
                }}
                className="px-4 py-2 text-[#e5e4e2]/60 hover:text-[#e5e4e2]"
              >
                Anuluj
              </button>
              <button
                onClick={handleCreateFolder}
                className="rounded-lg bg-[#d3bb73] px-4 py-2 text-[#1c1f33] hover:bg-[#d3bb73]/90"
              >
                Utwórz
              </button>
            </div>
          </div>
        </div>
      )}

      {showRenameModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50">
          <div className="w-full max-w-md rounded-xl border border-[#d3bb73]/20 bg-[#0f1119] p-6">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-lg font-light text-[#e5e4e2]">Zmień nazwę</h3>
              <button
                onClick={() => {
                  setShowRenameModal(false);
                  setRenameValue('');
                  setRenameItem(null);
                }}
                className="text-[#e5e4e2]/60 hover:text-[#e5e4e2]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <input
              type="text"
              value={renameValue}
              onChange={(e) => setRenameValue(e.target.value)}
              placeholder="Nowa nazwa"
              className="mb-4 w-full rounded-lg border border-[#d3bb73]/20 bg-[#1c1f33] px-4 py-2 text-[#e5e4e2] focus:border-[#d3bb73] focus:outline-none"
              onKeyDown={(e) => e.key === 'Enter' && handleRename()}
            />
            <div className="flex justify-end gap-2">
              <button
                onClick={() => {
                  setShowRenameModal(false);
                  setRenameValue('');
                  setRenameItem(null);
                }}
                className="px-4 py-2 text-[#e5e4e2]/60 hover:text-[#e5e4e2]"
              >
                Anuluj
              </button>
              <button
                onClick={handleRename}
                className="rounded-lg bg-[#d3bb73] px-4 py-2 text-[#1c1f33] hover:bg-[#d3bb73]/90"
              >
                Zapisz
              </button>
            </div>
          </div>
        </div>
      )}

      {previewFile && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/90 p-4">
          <div className="flex max-h-[90vh] w-full max-w-6xl flex-col overflow-hidden rounded-xl border border-[#d3bb73]/20 bg-[#0f1119]">
            <div className="flex items-center justify-between border-b border-[#d3bb73]/10 p-4">
              <div className="min-w-0 flex-1">
                <h3 className="truncate text-lg font-light text-[#e5e4e2]">{previewFile.name}</h3>
                <p className="text-sm text-[#e5e4e2]/60">
                  {formatFileSize(previewFile.file_size)} •{' '}
                  {new Date(previewFile.created_at).toLocaleDateString('pl-PL')}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <a
                  href={fileUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="rounded p-2 text-[#d3bb73] transition-colors hover:bg-[#d3bb73]/10"
                  title="Otwórz w nowej karcie"
                >
                  <ExternalLink className="h-5 w-5" />
                </a>
                <button
                  onClick={() => handleDownload(previewFile)}
                  className="rounded p-2 text-[#d3bb73] transition-colors hover:bg-[#d3bb73]/10"
                  title="Pobierz"
                >
                  <Download className="h-5 w-5" />
                </button>
                <button
                  onClick={() => {
                    setPreviewFile(null);
                    setFileUrl('');
                  }}
                  className="rounded p-2 text-[#e5e4e2]/60 transition-colors hover:bg-[#e5e4e2]/10 hover:text-[#e5e4e2]"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
            </div>

            <div className="flex flex-1 items-center justify-center overflow-auto bg-[#1c1f33] p-4">
              {previewFile.mime_type?.startsWith('image/') ? (
                <img
                  src={fileUrl}
                  alt={previewFile.name}
                  className="max-h-full max-w-full object-contain"
                  style={{ maxHeight: '80vh' }}
                />
              ) : previewFile.mime_type === 'application/pdf' || previewFile.name?.endsWith('.pdf') ? (
                <iframe
                  src={fileUrl}
                  title={previewFile.name}
                  className="h-full w-full rounded"
                  style={{ minHeight: '75vh' }}
                />
              ) : previewFile.mime_type?.startsWith('video/') ? (
                <video
                  src={fileUrl}
                  controls
                  className="max-h-full max-w-full"
                  style={{ maxHeight: '80vh' }}
                />
              ) : (
                <div className="flex flex-col items-center gap-4 text-center">
                  <FileText className="h-16 w-16 text-[#e5e4e2]/30" />
                  <p className="text-[#e5e4e2]/60">Podgląd tego typu pliku nie jest dostępny.</p>
                  <a
                    href={fileUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="rounded-lg bg-[#d3bb73] px-4 py-2 text-sm font-medium text-black transition-colors hover:bg-[#e5c97a]"
                  >
                    Otwórz w nowej karcie
                  </a>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
