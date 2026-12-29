import { ChangeEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  onAuthStateChanged,
  signOut,
  type User,
} from 'firebase/auth';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Cloud,
  Database,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  Film,
  LayoutDashboard,
  Loader2,
  LogOut,
  Menu,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  ShieldCheck,
  Trash2,
  Upload,
  UserCheck,
  X,
} from 'lucide-react';
import {
  exportVideosAsJson,
  parseImportedVideosJson,
} from './lib/portfolioStorage';
import { auth, authPersistenceReady } from './lib/firebase';
import {
  APPROVED_ADMIN_EMAILS,
  checkIsAuthorizedAdmin,
  createVideoInFirestore,
  deleteVideoInFirestore,
  importVideosSafelyToFirestore,
  reorderVideosInFirestore,
  subscribeAdminVideos,
  toggleVideoStatusInFirestore,
  updateVideoInFirestore,
} from './lib/firestorePortfolio';
import { formatShortDate, getVideoPlatformLabel } from './lib/videoUtils';
import {
  DEFAULT_PORTFOLIO_VIDEOS,
  PORTFOLIO_STORAGE_KEY,
  PortfolioVideo,
  VideoFormData,
} from './types/video';
import { AdminAccessGate } from './components/AdminAccessGate';
import { ConfirmDialog } from './components/ConfirmDialog';
import { VideoFormModal } from './components/VideoFormModal';
import { VideoOrderList } from './components/VideoOrderList';
import { VideoThumbnail } from './components/VideoThumbnail';

type AdminSection = 'overview' | 'videos' | 'order' | 'data' | 'account';
type StatusFilter = 'all' | 'visible' | 'hidden';
type AuthGateState = 'loading' | 'unauthenticated' | 'unverified' | 'unauthorized' | 'authorized';

const NAV_ITEMS: { id: AdminSection; label: string; icon: typeof LayoutDashboard }[] = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'videos', label: 'Videos', icon: Film },
  { id: 'order', label: 'Order', icon: ArrowUpDown },
  { id: 'data', label: 'Backup', icon: Database },
  { id: 'account', label: 'Account', icon: UserCheck },
];

function readLegacyLocalVideos(): PortfolioVideo[] {
  try {
    const raw = window.localStorage.getItem(PORTFOLIO_STORAGE_KEY);
    if (!raw) return [];
    const parsed = parseImportedVideosJson(raw);
    return parsed;
  } catch {
    return [];
  }
}

export default function App() {
  const [authState, setAuthState] = useState<AuthGateState>('loading');
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [section, setSection] = useState<AdminSection>('overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [videos, setVideos] = useState<PortfolioVideo[]>([]);
  const [videosLoading, setVideosLoading] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [categoryFilter, setCategoryFilter] = useState('all');

  const [modalOpen, setModalOpen] = useState(false);
  const [editingVideo, setEditingVideo] = useState<PortfolioVideo | null>(null);
  const [videoToDelete, setVideoToDelete] = useState<PortfolioVideo | null>(null);
  const [confirmSeedOpen, setConfirmSeedOpen] = useState(false);
  const [migrating, setMigrating] = useState(false);

  const [legacyCount, setLegacyCount] = useState<number>(() => readLegacyLocalVideos().length);

  const [toast, setToast] = useState<{ message: string; tone: 'info' | 'error' } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  function showToast(message: string, tone: 'info' | 'error' = 'info') {
    setToast({ message, tone });
  }

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 3600);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const evaluateUser = useCallback(async (user: User | null) => {
    if (!user) {
      setCurrentUser(null);
      setAuthState('unauthenticated');
      return;
    }
    setCurrentUser(user);
    if (!user.emailVerified) {
      setAuthState('unverified');
      return;
    }
    const allowed = await checkIsAuthorizedAdmin(user);
    setAuthState(allowed ? 'authorized' : 'unauthorized');
  }, []);

  // Subscribe to persistent Firebase Auth session across browser restarts.
  useEffect(() => {
    let active = true;
    let unsubscribe = () => {};

    void authPersistenceReady.then(() => {
      if (!active) return;
      unsubscribe = onAuthStateChanged(auth, (user) => {
        if (!active) return;
        void evaluateUser(user);
      });
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, [evaluateUser]);

  // Subscribe to real-time Cloud Firestore portfolio videos once authorized.
  useEffect(() => {
    if (authState !== 'authorized' || !currentUser) return;
    setVideosLoading(true);
    setLegacyCount(readLegacyLocalVideos().length);

    const unsubscribe = subscribeAdminVideos(
      (nextList) => {
        setVideos(nextList);
        setVideosLoading(false);
      },
      (err) => {
        setVideosLoading(false);
        showToast(err.message || 'Could not sync portfolio from Firestore.', 'error');
      }
    );

    return () => unsubscribe();
  }, [authState, currentUser?.uid]);

  const totalCount = videos.length;
  const activeCount = useMemo(
    () => videos.filter((v) => v.status === 'visible').length,
    [videos]
  );
  const hiddenCount = totalCount - activeCount;

  const availableCategories = useMemo(() => {
    const unique = new Set<string>();
    videos.forEach((v) => {
      if (v.category.trim()) unique.add(v.category.trim());
    });
    return Array.from(unique).sort((a, b) => a.localeCompare(b));
  }, [videos]);

  const filteredVideos = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return videos.filter((video) => {
      if (statusFilter !== 'all' && video.status !== statusFilter) return false;
      if (categoryFilter !== 'all' && video.category !== categoryFilter) return false;
      if (!q) return true;
      return (
        video.title.toLowerCase().includes(q) ||
        video.category.toLowerCase().includes(q) ||
        video.description.toLowerCase().includes(q) ||
        video.videoUrl.toLowerCase().includes(q)
      );
    });
  }, [videos, searchQuery, statusFilter, categoryFilter]);

  function openAddModal() {
    setEditingVideo(null);
    setModalOpen(true);
    setMobileMenuOpen(false);
  }

  function openEditModal(video: PortfolioVideo) {
    setEditingVideo(video);
    setModalOpen(true);
  }

  async function handleSaveVideo(data: VideoFormData) {
    if (!currentUser) return;
    try {
      if (editingVideo) {
        await updateVideoInFirestore(editingVideo.id, data, currentUser.uid);
        showToast(`Updated "${data.title}" — live on all devices.`);
      } else {
        const nextOrder = videos.length > 0 ? Math.max(...videos.map((v) => v.order)) + 1 : 0;
        await createVideoInFirestore(data, nextOrder, currentUser.uid);
        showToast(`Added "${data.title}" — live on all devices.`);
      }
      setModalOpen(false);
      setEditingVideo(null);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not save video.', 'error');
      throw err;
    }
  }

  async function handleConfirmDelete() {
    if (!videoToDelete) return;
    const target = videoToDelete;
    setVideoToDelete(null);
    try {
      await deleteVideoInFirestore(target.id);
      showToast(`Deleted "${target.title}" from all devices.`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not delete video.', 'error');
    }
  }

  async function handleToggleStatus(id: string) {
    if (!currentUser) return;
    const target = videos.find((v) => v.id === id);
    if (!target) return;
    try {
      await toggleVideoStatusInFirestore(target, currentUser.uid);
      showToast(
        target.status === 'visible'
          ? `"${target.title}" is now hidden from the public portfolio.`
          : `"${target.title}" is now visible on the public portfolio.`
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not update visibility.', 'error');
    }
  }

  async function handleMove(id: string, direction: 'up' | 'down') {
    if (!currentUser) return;
    const ordered = [...videos].sort((a, b) => a.order - b.order);
    const index = ordered.findIndex((v) => v.id === id);
    if (index === -1) return;
    const target = direction === 'up' ? index - 1 : index + 1;
    if (target < 0 || target >= ordered.length) return;
    const copy = [...ordered];
    const [moved] = copy.splice(index, 1);
    copy.splice(target, 0, moved);
    try {
      await reorderVideosInFirestore(copy, currentUser.uid);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not reorder videos.', 'error');
    }
  }

  async function handleReorderById(sourceId: string, targetId: string) {
    if (!currentUser || sourceId === targetId) return;
    const ordered = [...videos].sort((a, b) => a.order - b.order);
    const fromIdx = ordered.findIndex((v) => v.id === sourceId);
    const toIdx = ordered.findIndex((v) => v.id === targetId);
    if (fromIdx === -1 || toIdx === -1) return;
    const copy = [...ordered];
    const [moved] = copy.splice(fromIdx, 1);
    copy.splice(toIdx, 0, moved);
    try {
      await reorderVideosInFirestore(copy, currentUser.uid);
      showToast('Updated portfolio display order on all devices.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not reorder videos.', 'error');
    }
  }

  async function handleMigrateLocalStorage() {
    if (!currentUser) return;
    const legacy = readLegacyLocalVideos();
    if (legacy.length === 0) {
      showToast('No saved LocalStorage videos found in this browser.', 'error');
      return;
    }
    setMigrating(true);
    try {
      const { added, skipped } = await importVideosSafelyToFirestore(legacy, currentUser.uid);
      showToast(
        added > 0
          ? `Migrated ${added} new video${added === 1 ? '' : 's'} to Firestore${skipped > 0 ? ` (${skipped} already existed)` : ''}.`
          : `All ${skipped} LocalStorage videos are already in Firestore.`
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Migration failed.', 'error');
    } finally {
      setMigrating(false);
    }
  }

  async function handleSeedMissingOriginals() {
    if (!currentUser) return;
    setConfirmSeedOpen(false);
    setMigrating(true);
    try {
      const { added, skipped } = await importVideosSafelyToFirestore(
        DEFAULT_PORTFOLIO_VIDEOS,
        currentUser.uid
      );
      showToast(
        added > 0
          ? `Added ${added} original RaviEditCo video${added === 1 ? '' : 's'} to Firestore${skipped > 0 ? ` (${skipped} already existed)` : ''}.`
          : `All ${skipped} original videos are already in Firestore.`
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not add original videos.', 'error');
    } finally {
      setMigrating(false);
    }
  }

  async function handleImportFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file || !currentUser) return;

    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const content = typeof reader.result === 'string' ? reader.result : '';
        const imported = parseImportedVideosJson(content);
        const { added, skipped } = await importVideosSafelyToFirestore(imported, currentUser.uid);
        showToast(
          added > 0
            ? `Imported ${added} new video${added === 1 ? '' : 's'}${skipped > 0 ? ` (${skipped} duplicates skipped)` : ''}.`
            : `No new videos added (${skipped} already in Firestore).`
        );
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Invalid JSON backup file.', 'error');
      } finally {
        if (fileInputRef.current) fileInputRef.current.value = '';
      }
    };
    reader.readAsText(file);
  }

  async function handleSignOut() {
    await signOut(auth);
  }

  function navigate(target: AdminSection) {
    setSection(target);
    setMobileMenuOpen(false);
  }

  if (authState === 'loading') {
    return (
      <div className="min-h-screen bg-[#06070A] text-[#F4F6FA] flex items-center justify-center">
        <div className="flex items-center gap-3 text-sm text-[#8B95A7]">
          <Loader2 className="w-4 h-4 animate-spin text-[#2F7BFF]" />
          <span>Checking Firebase session...</span>
        </div>
      </div>
    );
  }

  if (authState !== 'authorized') {
    return (
      <AdminAccessGate
        authState={authState}
        user={currentUser}
        onRefreshAccess={() => evaluateUser(auth.currentUser)}
      />
    );
  }

  const sectionTitleMap: Record<AdminSection, string> = {
    overview: 'Overview',
    videos: 'Videos',
    order: 'Order',
    data: 'Backup',
    account: 'Account',
  };

  const sidebarContent = (
    <div className="flex flex-col h-full">
      {/* Brand */}
      <div className="h-[60px] px-5 flex items-center justify-between border-b border-[#1E2636] shrink-0">
        <a
          href="/admin"
          onClick={(e) => {
            e.preventDefault();
            navigate('overview');
          }}
          className="text-base font-bold tracking-tight text-white whitespace-nowrap shrink-0"
          style={{ fontFamily: 'var(--font-display)' }}
        >
          RAVI<span className="text-[#2F7BFF]">EDITCO</span>
        </a>
        <button
          type="button"
          onClick={() => setMobileMenuOpen(false)}
          aria-label="Close navigation"
          className="lg:hidden w-9 h-9 flex items-center justify-center rounded-lg text-[#8B95A7] hover:text-white cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Navigation */}
      <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto" aria-label="Admin navigation">
        {NAV_ITEMS.map(({ id, label, icon: Icon }) => {
          const active = section === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => navigate(id)}
              className={`w-full h-11 px-3 rounded-lg text-sm font-medium flex items-center gap-3 transition-colors whitespace-nowrap cursor-pointer ${
                active
                  ? 'bg-[#2F7BFF]/14 text-white'
                  : 'text-[#8B95A7] hover:text-white hover:bg-[#121722]'
              }`}
            >
              <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-[#2F7BFF]' : 'text-[#5C6678]'}`} />
              <span>{label}</span>
              {id === 'videos' && (
                <span className="ml-auto text-xs font-mono tabular-nums text-[#8B95A7]">
                  {totalCount}
                </span>
              )}
            </button>
          );
        })}

        <div className="pt-3 mt-3 border-t border-[#1E2636]">
          <button
            type="button"
            onClick={openAddModal}
            className="w-full h-11 px-3 rounded-lg text-sm font-medium flex items-center gap-3 text-[#2F7BFF] hover:bg-[#2F7BFF]/10 transition-colors whitespace-nowrap cursor-pointer"
          >
            <Plus className="w-4 h-4 shrink-0" />
            <span>Add Video</span>
          </button>
        </div>
      </nav>

      {/* Bottom utilities */}
      <div className="px-3 py-4 border-t border-[#1E2636] space-y-1 shrink-0">
        <a
          href="/"
          target="_blank"
          rel="noopener noreferrer"
          className="w-full h-10 px-3 rounded-lg text-xs font-medium text-[#8B95A7] hover:text-white hover:bg-[#121722] flex items-center gap-2.5 transition-colors whitespace-nowrap"
        >
          <ExternalLink className="w-3.5 h-3.5 shrink-0" />
          <span>View Public Portfolio</span>
        </a>
        <button
          type="button"
          onClick={() => void handleSignOut()}
          className="w-full h-10 px-3 rounded-lg text-xs font-medium text-[#8B95A7] hover:text-white hover:bg-[#121722] flex items-center gap-2.5 transition-colors whitespace-nowrap cursor-pointer"
        >
          <LogOut className="w-3.5 h-3.5 shrink-0" />
          <span>Sign Out</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#06070A] text-[#F4F6FA] flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-[250px] shrink-0 bg-[#0D1017] border-r border-[#1E2636] sticky top-0 h-screen">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer Sidebar */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-40 lg:hidden flex animate-fade-in">
          <div
            className="fixed inset-0 bg-black/70"
            onClick={() => setMobileMenuOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative z-10 w-[264px] max-w-[82vw] bg-[#0D1017] border-r border-[#1E2636] h-full">
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Bar */}
        <header className="sticky top-0 z-30 h-[60px] bg-[#06070A]/90 backdrop-blur border-b border-[#1E2636] px-4 sm:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden w-10 h-10 -ml-1.5 flex items-center justify-center rounded-lg text-[#8B95A7] hover:text-white hover:bg-[#121722] transition-colors shrink-0 cursor-pointer"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="text-[#8B95A7] hidden sm:inline">Admin</span>
              <span className="text-[#5C6678] hidden sm:inline">/</span>
              <span
                className="font-semibold text-white truncate"
                style={{ fontFamily: 'var(--font-display)' }}
              >
                {sectionTitleMap[section]}
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={openAddModal}
            className="h-10 px-4 rounded-lg bg-[#2F7BFF] hover:bg-[#4A8FFF] text-white text-sm font-semibold flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Add Video</span>
          </button>
        </header>

        {/* Workspace Canvas */}
        <main className="flex-1 px-4 sm:px-6 lg:px-8 py-6 max-w-[1280px] w-full mx-auto space-y-6 animate-panel-enter">
          {/* OVERVIEW */}
          {section === 'overview' && (
            <>
              <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
                <div>
                  <h1
                    className="text-2xl font-bold tracking-tight text-white"
                    style={{ fontFamily: 'var(--font-display)' }}
                  >
                    Portfolio Overview
                  </h1>
                  <p className="mt-1 text-sm text-[#8B95A7]">
                    Manage which edits appear on RaviEditCo. Synced in real time via Cloud Firestore.
                  </p>
                  {!videosLoading && videos.length === 0 && (
                    <div className="mt-3 flex flex-wrap items-center gap-2.5">
                      {legacyCount > 0 && (
                        <button
                          type="button"
                          disabled={migrating}
                          onClick={() => void handleMigrateLocalStorage()}
                          className="h-9 px-3.5 rounded-lg bg-[#2F7BFF] hover:bg-[#4A8FFF] disabled:opacity-60 text-xs font-semibold text-white inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <Cloud className="w-3.5 h-3.5" />
                          Migrate {legacyCount} LocalStorage Video{legacyCount === 1 ? '' : 's'}
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={migrating}
                        onClick={() => setConfirmSeedOpen(true)}
                        className="h-9 px-3.5 rounded-lg border border-[#1E2636] hover:bg-[#121722] disabled:opacity-60 text-xs font-medium text-[#D6DCE8] inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        Add Original 8 Videos
                      </button>
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => navigate('videos')}
                  className="self-start sm:self-auto text-sm font-medium text-[#2F7BFF] hover:text-[#4A8FFF] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Manage all videos →
                </button>
              </div>

              {/* Metrics Strip */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="bg-[#0D1017] border border-[#1E2636] rounded-xl p-5">
                  <p className="text-xs font-medium text-[#8B95A7]">Total Portfolio Videos</p>
                  <p className="mt-3 text-3xl font-semibold text-white font-mono tabular-nums">
                    {totalCount}
                  </p>
                  <p className="mt-1 text-xs text-[#5C6678]">Synced in Cloud Firestore</p>
                </div>

                <div className="bg-[#0D1017] border border-[#1E2636] rounded-xl p-5">
                  <p className="text-xs font-medium text-[#8B95A7]">Active Videos</p>
                  <p className="mt-3 text-3xl font-semibold text-white font-mono tabular-nums">
                    {activeCount}
                  </p>
                  <p className="mt-1 text-xs text-emerald-400">Visible on public portfolio</p>
                </div>

                <div className="bg-[#0D1017] border border-[#1E2636] rounded-xl p-5">
                  <p className="text-xs font-medium text-[#8B95A7]">Hidden Videos</p>
                  <p className="mt-3 text-3xl font-semibold text-white font-mono tabular-nums">
                    {hiddenCount}
                  </p>
                  <p className="mt-1 text-xs text-[#8B95A7]">Excluded from public view</p>
                </div>
              </div>

              {/* Recent / Ordered Quick Management Table */}
              <div className="bg-[#0D1017] border border-[#1E2636] rounded-xl overflow-hidden">
                <div className="px-5 py-4 border-b border-[#1E2636] flex items-center justify-between gap-4">
                  <h2
                    className="text-sm font-semibold text-white"
                    style={{ fontFamily: 'var(--font-display)' }}
                  >
                    Portfolio Videos
                  </h2>
                  <button
                    type="button"
                    onClick={() => navigate('order')}
                    className="text-xs font-medium text-[#8B95A7] hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Change order
                  </button>
                </div>

                {videos.length === 0 ? (
                  <div className="px-5 py-14 text-center">
                    <p className="text-sm text-[#8B95A7]">No portfolio videos found.</p>
                    <button
                      type="button"
                      onClick={openAddModal}
                      className="mt-4 h-10 px-4 rounded-lg bg-[#2F7BFF] hover:bg-[#4A8FFF] text-sm font-semibold text-white transition-colors cursor-pointer"
                    >
                      Add First Video
                    </button>
                  </div>
                ) : (
                  <>
                    {/* Desktop table */}
                    <div className="hidden md:block overflow-x-auto">
                      <table className="w-full text-left border-collapse">
                        <thead>
                          <tr className="border-b border-[#1E2636] text-xs text-[#8B95A7] font-medium">
                            <th className="py-3 pl-5 pr-3 w-12">#</th>
                            <th className="py-3 px-3">Video</th>
                            <th className="py-3 px-3">Category</th>
                            <th className="py-3 px-3">Status</th>
                            <th className="py-3 px-3">Updated</th>
                            <th className="py-3 pl-3 pr-5 text-right">Actions</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#1E2636] text-sm">
                          {videos.slice(0, 8).map((video, index) => (
                            <tr key={video.id} className="hover:bg-[#121722]/60 transition-colors">
                              <td className="py-3 pl-5 pr-3 font-mono tabular-nums text-xs text-[#8B95A7]">
                                {String(index + 1).padStart(2, '0')}
                              </td>
                              <td className="py-3 px-3">
                                <div className="flex items-center gap-3 min-w-0">
                                  <VideoThumbnail
                                    title={video.title}
                                    videoUrl={video.videoUrl}
                                    thumbnailUrl={video.thumbnailUrl}
                                    className="w-16 h-10"
                                  />
                                  <div className="min-w-0">
                                    <p className="font-medium text-white truncate max-w-[240px]">
                                      {video.title}
                                    </p>
                                    <p className="text-xs text-[#8B95A7] truncate max-w-[240px]">
                                      {video.description || getVideoPlatformLabel(video.videoUrl)}
                                    </p>
                                  </div>
                                </div>
                              </td>
                              <td className="py-3 px-3 text-xs text-[#D6DCE8] whitespace-nowrap">
                                {video.category}
                              </td>
                              <td className="py-3 px-3 whitespace-nowrap">
                                <span
                                  className={`inline-flex items-center gap-1.5 text-xs font-medium ${
                                    video.status === 'visible'
                                      ? 'text-emerald-400'
                                      : 'text-[#8B95A7]'
                                  }`}
                                >
                                  {video.status === 'visible' ? (
                                    <>
                                      <Eye className="w-3.5 h-3.5" />
                                      Visible
                                    </>
                                  ) : (
                                    <>
                                      <EyeOff className="w-3.5 h-3.5" />
                                      Hidden
                                    </>
                                  )}
                                </span>
                              </td>
                              <td className="py-3 px-3 text-xs font-mono tabular-nums text-[#8B95A7] whitespace-nowrap">
                                {formatShortDate(video.updatedAt)}
                              </td>
                              <td className="py-3 pl-3 pr-5 text-right whitespace-nowrap">
                                <div className="inline-flex items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() => handleToggleStatus(video.id)}
                                    title={
                                      video.status === 'visible'
                                        ? 'Hide from portfolio'
                                        : 'Show in portfolio'
                                    }
                                    aria-label={
                                      video.status === 'visible'
                                        ? `Hide ${video.title}`
                                        : `Show ${video.title}`
                                    }
                                    className="w-8 h-8 inline-flex items-center justify-center rounded-lg text-[#8B95A7] hover:text-white hover:bg-[#1A2130] transition-colors cursor-pointer"
                                  >
                                    {video.status === 'visible' ? (
                                      <EyeOff className="w-4 h-4" />
                                    ) : (
                                      <Eye className="w-4 h-4" />
                                    )}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => openEditModal(video)}
                                    title="Edit video"
                                    aria-label={`Edit ${video.title}`}
                                    className="w-8 h-8 inline-flex items-center justify-center rounded-lg text-[#8B95A7] hover:text-white hover:bg-[#1A2130] transition-colors cursor-pointer"
                                  >
                                    <Pencil className="w-4 h-4" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setVideoToDelete(video)}
                                    title="Delete video"
                                    aria-label={`Delete ${video.title}`}
                                    className="w-8 h-8 inline-flex items-center justify-center rounded-lg text-[#8B95A7] hover:text-red-400 hover:bg-red-500/10 transition-colors cursor-pointer"
                                  >
                                    <Trash2 className="w-4 h-4" />
                                  </button>
                                </div>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>

                    {/* Mobile cards */}
                    <div className="md:hidden divide-y divide-[#1E2636]">
                      {videos.slice(0, 6).map((video) => (
                        <div key={video.id} className="p-4 flex items-center gap-3">
                          <VideoThumbnail
                            title={video.title}
                            videoUrl={video.videoUrl}
                            thumbnailUrl={video.thumbnailUrl}
                            className="w-16 h-11"
                          />
                          <div className="min-w-0 flex-1">
                            <p className="text-sm font-medium text-white truncate">{video.title}</p>
                            <p className="text-xs text-[#8B95A7] mt-0.5 truncate">
                              {video.category} ·{' '}
                              {video.status === 'visible' ? 'Visible' : 'Hidden'}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => openEditModal(video)}
                            aria-label={`Edit ${video.title}`}
                            className="w-10 h-10 flex items-center justify-center rounded-lg border border-[#1E2636] text-[#8B95A7] hover:text-white cursor-pointer shrink-0"
                          >
                            <Pencil className="w-4 h-4" />
                          </button>
                        </div>
                      ))}
                    </div>
                  </>
                )}
              </div>
            </>
          )}

          {/* MANAGE VIDEOS */}
          {section === 'videos' && (
            <>
              <div>
                <h1
                  className="text-2xl font-bold tracking-tight text-white"
                  style={{ fontFamily: 'var(--font-display)' }}
                >
                  Manage Videos
                </h1>
                <p className="mt-1 text-sm text-[#8B95A7]">
                  Add, edit, hide, show, reorder, or delete videos displayed on your portfolio.
                </p>
              </div>

              {/* Filters Toolbar */}
              <div className="flex flex-col md:flex-row gap-3">
                <div className="relative flex-1">
                  <Search className="w-4 h-4 text-[#5C6678] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search title, category, description, or URL..."
                    className="w-full h-11 pl-10 pr-4 rounded-lg bg-[#0D1017] border border-[#1E2636] text-sm text-white placeholder:text-[#5C6678] focus:border-[#2F7BFF] focus:outline-none transition-colors"
                  />
                </div>

                <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
                  <div className="flex items-center p-1 rounded-lg bg-[#0D1017] border border-[#1E2636] h-11">
                    {(['all', 'visible', 'hidden'] as StatusFilter[]).map((key) => {
                      const active = statusFilter === key;
                      return (
                        <button
                          key={key}
                          type="button"
                          onClick={() => setStatusFilter(key)}
                          className={`px-3 h-full rounded-md text-xs font-medium capitalize transition-colors whitespace-nowrap cursor-pointer ${
                            active
                              ? 'bg-[#2F7BFF] text-white'
                              : 'text-[#8B95A7] hover:text-white'
                          }`}
                        >
                          {key}
                        </button>
                      );
                    })}
                  </div>

                  <select
                    aria-label="Filter by category"
                    value={categoryFilter}
                    onChange={(e) => setCategoryFilter(e.target.value)}
                    className="h-11 px-3 rounded-lg bg-[#0D1017] border border-[#1E2636] text-xs font-medium text-[#D6DCE8] focus:border-[#2F7BFF] focus:outline-none cursor-pointer"
                  >
                    <option value="all">All Categories</option>
                    {availableCategories.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Videos List */}
              <div className="bg-[#0D1017] border border-[#1E2636] rounded-xl overflow-hidden">
                {filteredVideos.length === 0 ? (
                  <div className="px-5 py-14 text-center space-y-3">
                    <p className="text-sm text-[#8B95A7]">
                      {videos.length === 0
                        ? 'Your portfolio list is empty.'
                        : 'No videos match your current search or filter.'}
                    </p>
                    {videos.length === 0 ? (
                      <button
                        type="button"
                        onClick={openAddModal}
                        className="h-10 px-4 rounded-lg bg-[#2F7BFF] hover:bg-[#4A8FFF] text-sm font-semibold text-white cursor-pointer"
                      >
                        Add Video
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setSearchQuery('');
                          setStatusFilter('all');
                          setCategoryFilter('all');
                        }}
                        className="text-xs font-medium text-[#2F7BFF] hover:underline cursor-pointer"
                      >
                        Clear filters
                      </button>
                    )}
                  </div>
                ) : (
                  <>
                    {/* Desktop Table */}
                    <div className="hidden md:block overflow-x-auto">
                      <table className="w-full text-left border-collapse">
                        <thead>
                          <tr className="border-b border-[#1E2636] text-xs text-[#8B95A7] font-medium">
                            <th className="py-3 pl-5 pr-3 w-14">Order</th>
                            <th className="py-3 px-3">Video</th>
                            <th className="py-3 px-3">Category</th>
                            <th className="py-3 px-3">Source</th>
                            <th className="py-3 px-3">Status</th>
                            <th className="py-3 pl-3 pr-5 text-right">Actions</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#1E2636] text-sm">
                          {filteredVideos.map((video) => {
                            const globalIdx = videos.findIndex((v) => v.id === video.id);
                            return (
                              <tr key={video.id} className="hover:bg-[#121722]/60 transition-colors">
                                <td className="py-3 pl-5 pr-3 font-mono tabular-nums text-xs text-[#8B95A7] whitespace-nowrap">
                                  {String(globalIdx + 1).padStart(2, '0')}
                                </td>
                                <td className="py-3 px-3">
                                  <div className="flex items-center gap-3 min-w-0">
                                    <VideoThumbnail
                                      title={video.title}
                                      videoUrl={video.videoUrl}
                                      thumbnailUrl={video.thumbnailUrl}
                                      className="w-20 h-12"
                                    />
                                    <div className="min-w-0">
                                      <p className="font-medium text-white truncate max-w-[260px]">
                                        {video.title}
                                      </p>
                                      <p className="text-xs text-[#8B95A7] truncate max-w-[260px] mt-0.5">
                                        {video.description || 'No description'}
                                      </p>
                                    </div>
                                  </div>
                                </td>
                                <td className="py-3 px-3 text-xs text-[#D6DCE8] whitespace-nowrap">
                                  {video.category}
                                </td>
                                <td className="py-3 px-3 text-xs text-[#8B95A7] whitespace-nowrap">
                                  <a
                                    href={video.videoUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1 hover:text-[#2F7BFF] transition-colors"
                                  >
                                    {getVideoPlatformLabel(video.videoUrl)}
                                    <ExternalLink className="w-3 h-3" />
                                  </a>
                                </td>
                                <td className="py-3 px-3 whitespace-nowrap">
                                  <button
                                    type="button"
                                    onClick={() => handleToggleStatus(video.id)}
                                    className={`inline-flex items-center gap-1.5 text-xs font-medium cursor-pointer transition-colors ${
                                      video.status === 'visible'
                                        ? 'text-emerald-400 hover:text-emerald-300'
                                        : 'text-[#8B95A7] hover:text-white'
                                    }`}
                                  >
                                    {video.status === 'visible' ? (
                                      <>
                                        <Eye className="w-3.5 h-3.5" />
                                        Visible
                                      </>
                                    ) : (
                                      <>
                                        <EyeOff className="w-3.5 h-3.5" />
                                        Hidden
                                      </>
                                    )}
                                  </button>
                                </td>
                                <td className="py-3 pl-3 pr-5 text-right whitespace-nowrap">
                                  <div className="inline-flex items-center gap-1">
                                    <button
                                      type="button"
                                      disabled={globalIdx === 0}
                                      onClick={() => handleMove(video.id, 'up')}
                                      aria-label={`Move ${video.title} up`}
                                      className="w-8 h-8 inline-flex items-center justify-center rounded-lg text-[#8B95A7] hover:text-white hover:bg-[#1A2130] disabled:opacity-25 disabled:cursor-not-allowed transition-colors cursor-pointer"
                                    >
                                      <ArrowUp className="w-3.5 h-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      disabled={globalIdx === videos.length - 1}
                                      onClick={() => handleMove(video.id, 'down')}
                                      aria-label={`Move ${video.title} down`}
                                      className="w-8 h-8 inline-flex items-center justify-center rounded-lg text-[#8B95A7] hover:text-white hover:bg-[#1A2130] disabled:opacity-25 disabled:cursor-not-allowed transition-colors cursor-pointer"
                                    >
                                      <ArrowDown className="w-3.5 h-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => openEditModal(video)}
                                      aria-label={`Edit ${video.title}`}
                                      className="w-8 h-8 inline-flex items-center justify-center rounded-lg text-[#8B95A7] hover:text-white hover:bg-[#1A2130] transition-colors cursor-pointer"
                                    >
                                      <Pencil className="w-3.5 h-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setVideoToDelete(video)}
                                      aria-label={`Delete ${video.title}`}
                                      className="w-8 h-8 inline-flex items-center justify-center rounded-lg text-[#8B95A7] hover:text-red-400 hover:bg-red-500/10 transition-colors cursor-pointer"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  </div>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>

                    {/* Mobile Stacked Cards (Android-friendly touch targets >= 40-44px) */}
                    <div className="md:hidden divide-y divide-[#1E2636]">
                      {filteredVideos.map((video) => {
                        const globalIdx = videos.findIndex((v) => v.id === video.id);
                        return (
                          <div key={video.id} className="p-4 space-y-3">
                            <div className="flex items-start gap-3">
                              <VideoThumbnail
                                title={video.title}
                                videoUrl={video.videoUrl}
                                thumbnailUrl={video.thumbnailUrl}
                                className="w-20 h-14"
                              />
                              <div className="min-w-0 flex-1">
                                <p className="text-sm font-medium text-white truncate">
                                  {video.title}
                                </p>
                                <p className="text-xs text-[#8B95A7] mt-0.5">
                                  {String(globalIdx + 1).padStart(2, '0')} · {video.category} ·{' '}
                                  <span
                                    className={
                                      video.status === 'visible'
                                        ? 'text-emerald-400'
                                        : 'text-[#8B95A7]'
                                    }
                                  >
                                    {video.status === 'visible' ? 'Visible' : 'Hidden'}
                                  </span>
                                </p>
                                {video.description && (
                                  <p className="text-xs text-[#5C6678] mt-1 line-clamp-2">
                                    {video.description}
                                  </p>
                                )}
                              </div>
                            </div>

                            <div className="grid grid-cols-5 gap-2">
                              <button
                                type="button"
                                onClick={() => handleToggleStatus(video.id)}
                                className="col-span-2 h-10 rounded-lg border border-[#1E2636] text-xs font-medium text-[#D6DCE8] hover:bg-[#121722] flex items-center justify-center gap-1.5 cursor-pointer"
                              >
                                {video.status === 'visible' ? (
                                  <>
                                    <EyeOff className="w-3.5 h-3.5" />
                                    Hide
                                  </>
                                ) : (
                                  <>
                                    <Eye className="w-3.5 h-3.5" />
                                    Show
                                  </>
                                )}
                              </button>
                              <button
                                type="button"
                                onClick={() => handleMove(video.id, 'up')}
                                disabled={globalIdx === 0}
                                aria-label={`Move ${video.title} up`}
                                className="h-10 rounded-lg border border-[#1E2636] text-[#8B95A7] disabled:opacity-30 flex items-center justify-center cursor-pointer"
                              >
                                <ArrowUp className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => openEditModal(video)}
                                aria-label={`Edit ${video.title}`}
                                className="h-10 rounded-lg border border-[#1E2636] text-[#8B95A7] hover:text-white flex items-center justify-center cursor-pointer"
                              >
                                <Pencil className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setVideoToDelete(video)}
                                aria-label={`Delete ${video.title}`}
                                className="h-10 rounded-lg border border-[#1E2636] text-[#8B95A7] hover:text-red-400 flex items-center justify-center cursor-pointer"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </>
                )}
              </div>
            </>
          )}

          {/* ORDER & PREVIEW */}
          {section === 'order' && (
            <>
              <div>
                <h1
                  className="text-2xl font-bold tracking-tight text-white"
                  style={{ fontFamily: 'var(--font-display)' }}
                >
                  Order & Preview
                </h1>
                <p className="mt-1 text-sm text-[#8B95A7]">
                  Arrange the exact sequence of videos on the public RaviEditCo portfolio.
                </p>
              </div>
              <VideoOrderList
                videos={videos}
                onMove={handleMove}
                onReorderById={handleReorderById}
                onToggleStatus={handleToggleStatus}
              />
            </>
          )}

          {/* BACKUP */}
          {section === 'data' && (
            <>
              <div>
                <h1
                  className="text-2xl font-bold tracking-tight text-white"
                  style={{ fontFamily: 'var(--font-display)' }}
                >
                  Backup &amp; Migration
                </h1>
                <p className="mt-1 text-sm text-[#8B95A7]">
                  Export Cloud Firestore videos or safely import backups without duplicating or
                  overwriting existing records.
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="bg-[#0D1017] border border-[#1E2636] rounded-xl p-5 flex flex-col justify-between gap-5">
                  <div>
                    <h2
                      className="text-sm font-semibold text-white"
                      style={{ fontFamily: 'var(--font-display)' }}
                    >
                      JSON Backup
                    </h2>
                    <p className="mt-1.5 text-xs text-[#8B95A7] leading-relaxed">
                      Download a snapshot of your live Firestore portfolio catalog, or import a
                      backup JSON file. Duplicate IDs and video URLs are skipped automatically.
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => {
                        exportVideosAsJson(videos);
                        showToast('Downloaded JSON backup file.');
                      }}
                      className="h-10 px-4 rounded-lg bg-[#2F7BFF] hover:bg-[#4A8FFF] text-xs font-semibold text-white inline-flex items-center gap-2 transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Export JSON
                    </button>

                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="h-10 px-4 rounded-lg border border-[#1E2636] hover:bg-[#121722] text-xs font-medium text-[#D6DCE8] inline-flex items-center gap-2 transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      Import JSON
                    </button>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="application/json,.json"
                      onChange={handleImportFile}
                      className="hidden"
                    />
                  </div>
                </div>

                <div className="bg-[#0D1017] border border-[#1E2636] rounded-xl p-5 flex flex-col justify-between gap-5">
                  <div>
                    <h2
                      className="text-sm font-semibold text-white"
                      style={{ fontFamily: 'var(--font-display)' }}
                    >
                      Original Catalog &amp; Migration
                    </h2>
                    <p className="mt-1.5 text-xs text-[#8B95A7] leading-relaxed">
                      Safely add any missing original portfolio videos into Firestore without
                      deleting or overwriting existing items.
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5">
                    {legacyCount > 0 && (
                      <button
                        type="button"
                        disabled={migrating}
                        onClick={() => void handleMigrateLocalStorage()}
                        className="h-10 px-4 rounded-lg bg-[#2F7BFF] hover:bg-[#4A8FFF] disabled:opacity-60 text-xs font-semibold text-white inline-flex items-center gap-2 transition-colors whitespace-nowrap cursor-pointer"
                      >
                        <Cloud className="w-3.5 h-3.5" />
                        Migrate Local ({legacyCount})
                      </button>
                    )}

                    <button
                      type="button"
                      disabled={migrating}
                      onClick={() => setConfirmSeedOpen(true)}
                      className="h-10 px-4 rounded-lg border border-[#1E2636] hover:bg-[#121722] disabled:opacity-60 text-xs font-medium text-[#D6DCE8] inline-flex items-center gap-2 transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      Add Missing Originals
                    </button>
                  </div>
                </div>
              </div>

              <div className="bg-[#0D1017] border border-[#1E2636] rounded-xl p-5 space-y-2">
                <h2
                  className="text-sm font-semibold text-white flex items-center gap-2"
                  style={{ fontFamily: 'var(--font-display)' }}
                >
                  <ShieldCheck className="w-4 h-4 text-[#2F7BFF]" />
                  Live Cloud Sync Status
                </h2>
                <ul className="text-xs text-[#8B95A7] leading-relaxed space-y-1.5 list-disc pl-4">
                  <li>
                    Published videos (<span className="font-mono text-[#D6DCE8]">status: visible</span>)
                    appear automatically on the public portfolio for all visitors with no login or
                    redeploy needed.
                  </li>
                  <li>
                    Hidden videos are readable only by approved admin Google accounts and never
                    exposed publicly.
                  </li>
                  <li>
                    Legacy browser data (<span className="font-mono text-[#D6DCE8]">{PORTFOLIO_STORAGE_KEY}</span>)
                    is never overwritten or deleted.
                  </li>
                </ul>
              </div>
            </>
          )}

          {/* ACCOUNT */}
          {section === 'account' && (
            <>
              <div>
                <h1
                  className="text-2xl font-bold tracking-tight text-white"
                  style={{ fontFamily: 'var(--font-display)' }}
                >
                  Admin Account
                </h1>
                <p className="mt-1 text-sm text-[#8B95A7]">
                  Your persistent Google Sign-In session and approved admin access list.
                </p>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
                <div className="bg-[#0D1017] border border-[#1E2636] rounded-xl p-5 space-y-4">
                  <div>
                    <h2
                      className="text-sm font-semibold text-white"
                      style={{ fontFamily: 'var(--font-display)' }}
                    >
                      Signed-In Session
                    </h2>
                    <p className="mt-1.5 text-xs text-[#8B95A7] leading-relaxed">
                      Signed in with verified Google account{' '}
                      <span className="text-white font-medium">{currentUser?.email}</span>. Your
                      session persists across browser restarts on mobile and desktop.
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => void handleSignOut()}
                    className="h-10 px-4 rounded-lg border border-[#1E2636] hover:bg-[#121722] text-xs font-medium text-[#D6DCE8] inline-flex items-center gap-2 transition-colors cursor-pointer"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    Sign Out
                  </button>
                </div>

                <div className="bg-[#0D1017] border border-[#1E2636] rounded-xl p-5 space-y-3">
                  <h2
                    className="text-sm font-semibold text-white flex items-center gap-2"
                    style={{ fontFamily: 'var(--font-display)' }}
                  >
                    <ShieldCheck className="w-4 h-4 text-[#2F7BFF]" />
                    Approved Admin Accounts
                  </h2>
                  <p className="text-xs text-[#8B95A7] leading-relaxed">
                    Enforced server-side by Firestore and Storage security rules. Only these two
                    verified Google accounts can manage portfolio videos:
                  </p>
                  <div className="space-y-2 pt-1">
                    {APPROVED_ADMIN_EMAILS.map((email) => (
                      <div
                        key={email}
                        className="flex items-center justify-between gap-2 text-xs bg-[#06070A] border border-[#1E2636] rounded-lg px-3 py-2.5"
                      >
                        <span className="font-mono text-[#D6DCE8] truncate">{email}</span>
                        <span className="text-[11px] text-emerald-400 shrink-0">Admin</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </>
          )}
        </main>
      </div>

      {/* Add / Edit Modal */}
      <VideoFormModal
        open={modalOpen}
        editingVideo={editingVideo}
        onClose={() => {
          setModalOpen(false);
          setEditingVideo(null);
        }}
        onSubmit={handleSaveVideo}
      />

      {/* Delete Confirmation */}
      <ConfirmDialog
        open={Boolean(videoToDelete)}
        title="Delete Video"
        description={
          videoToDelete
            ? `Remove "${videoToDelete.title}" from Cloud Firestore? It will immediately disappear from the public website on all devices.`
            : ''
        }
        confirmLabel="Delete Video"
        destructive
        onConfirm={() => void handleConfirmDelete()}
        onCancel={() => setVideoToDelete(null)}
      />

      {/* Safe Seed Confirmation */}
      <ConfirmDialog
        open={confirmSeedOpen}
        title="Add Missing Original Videos"
        description="Add any of the 8 original RaviEditCo videos that are not already in Cloud Firestore. Existing videos will never be overwritten or deleted."
        confirmLabel="Add Missing Originals"
        onConfirm={() => void handleSeedMissingOriginals()}
        onCancel={() => setConfirmSeedOpen(false)}
      />

      {/* Toast Notification */}
      {toast && (
        <div
          role="status"
          className={`fixed bottom-5 right-5 z-50 max-w-[340px] rounded-lg px-4 py-3 text-xs font-medium border animate-panel-enter ${
            toast.tone === 'error'
              ? 'bg-[#1D1014] border-red-500/40 text-red-200'
              : 'bg-[#0D1017] border-[#2F7BFF]/40 text-white'
          }`}
        >
          {toast.message}
        </div>
      )}
    </div>
  );
}
