import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CalendarPlus, Menu, RotateCcw, X } from 'lucide-react';
import { createInitialStudioState } from './data/seedData';
import type {
  BulkQueueItem,
  HighlightClip,
  ScheduledPost,
  SourceProject,
  StudioAppState,
  WorkspaceTab,
} from './types';
import { deleteClipsFromState } from './utils/clipEngine';
import { evictCachedAudioBuffer } from './utils/audioExtractor';
import { hydrateClipViralMetadata, migrateV1StudioState } from './utils/viralMetadata';
import { Sidebar } from './components/Sidebar';
import { CreateView } from './components/CreateView';

const StudioView = lazy(() =>
  import('./components/StudioView').then((m) => ({ default: m.StudioView }))
);
const BulkUploadView = lazy(() =>
  import('./components/BulkUploadView').then((m) => ({ default: m.BulkUploadView }))
);
const SchedulerView = lazy(() =>
  import('./components/SchedulerView').then((m) => ({ default: m.SchedulerView }))
);
const LibraryView = lazy(() =>
  import('./components/LibraryView').then((m) => ({ default: m.LibraryView }))
);
const ScheduleModal = lazy(() =>
  import('./components/ScheduleModal').then((m) => ({ default: m.ScheduleModal }))
);

function ViewLoadingFallback() {
  return (
    <div className="flex min-h-[360px] items-center justify-center p-8">
      <div className="flex items-center gap-2.5 rounded-xl border border-[#E6E3DD] bg-white px-4 py-2.5 text-xs font-medium text-[#6B6862]">
        <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-[#EA580C] border-t-transparent" />
        <span>Loading workspace…</span>
      </div>
    </div>
  );
}

const STORAGE_KEY = 'cutline_studio_state_v2';
const LEGACY_STORAGE_KEY_V1 = 'cutline_studio_state_v1';

function parseStoredState(raw: string | null): StudioAppState | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<StudioAppState>;
    if (
      Array.isArray(parsed.projects) &&
      Array.isArray(parsed.clips) &&
      Array.isArray(parsed.bulkQueue) &&
      Array.isArray(parsed.scheduledPosts)
    ) {
      return {
        projects: parsed.projects.map((p) => ({ ...p, videoObjectUrl: undefined })),
        clips: parsed.clips.map((c) => ({ ...c, videoObjectUrl: undefined })),
        bulkQueue: parsed.bulkQueue.map((b) => ({
          ...b,
          videoObjectUrl: undefined,
          keyframes: undefined,
        })),
        scheduledPosts: parsed.scheduledPosts,
      };
    }
  } catch {
    return null;
  }
  return null;
}

function loadPersistedState(): StudioAppState {
  const seed = createInitialStudioState();
  const seedClipById = new Map(seed.clips.map((c) => [c.id, c]));

  try {
    const v2 = parseStoredState(window.localStorage.getItem(STORAGE_KEY));
    if (v2) {
      return {
        ...v2,
        clips: v2.clips.map((c) => hydrateClipViralMetadata(c, seedClipById)),
      };
    }

    const v1 = parseStoredState(window.localStorage.getItem(LEGACY_STORAGE_KEY_V1));
    if (v1) {
      return migrateV1StudioState(v1, seed);
    }
  } catch {
    // Fallback to initial studio seed data
  }
  return seed;
}

const BREADCRUMB_MAP: Record<WorkspaceTab, string> = {
  create: 'Workspace / Create',
  studio: 'Workspace / Clip Studio',
  bulk: 'Workspace / Bulk Upload',
  scheduler: 'Workspace / Multi-Platform Scheduler',
  library: 'Workspace / Clip Library',
};

export default function App() {
  const [state, setState] = useState<StudioAppState>(() => loadPersistedState());
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('create');
  const [activeClipId, setActiveClipId] = useState<string>(() => state.clips[0]?.id ?? '');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Schedule modal state
  const [scheduleModalOpen, setScheduleModalOpen] = useState(false);
  const [scheduleTargetClipIds, setScheduleTargetClipIds] = useState<string[]>([]);
  const [scheduleInitialDate, setScheduleInitialDate] = useState<string | undefined>(undefined);
  const [editingPost, setEditingPost] = useState<ScheduledPost | null>(null);

  // Undo clip deletion banner state
  const [deletedUndo, setDeletedUndo] = useState<{
    prevState: StudioAppState;
    prevActiveClipId: string;
    label: string;
  } | null>(null);
  const undoTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (undoTimerRef.current) window.clearTimeout(undoTimerRef.current);
    };
  }, []);

  const collectReferencedBlobUrls = (s: StudioAppState | null | undefined): Set<string> => {
    const urls = new Set<string>();
    if (!s) return urls;
    for (const p of s.projects) if (p.videoObjectUrl) urls.add(p.videoObjectUrl);
    for (const c of s.clips) if (c.videoObjectUrl) urls.add(c.videoObjectUrl);
    for (const b of s.bulkQueue) if (b.videoObjectUrl) urls.add(b.videoObjectUrl);
    return urls;
  };

  const revokeOrphanedBlobUrls = useCallback(
    (
      candidates: Array<string | undefined>,
      currentState: StudioAppState,
      undoSnapshot: StudioAppState | null
    ) => {
      const keep = collectReferencedBlobUrls(currentState);
      for (const u of collectReferencedBlobUrls(undoSnapshot)) {
        keep.add(u);
      }
      for (const url of candidates) {
        if (url && url.startsWith('blob:') && !keep.has(url)) {
          evictCachedAudioBuffer(url);
          URL.revokeObjectURL(url);
        }
      }
    },
    []
  );

  const latestStateRef = useRef(state);
  const dirtyPersistRef = useRef(false);

  const flushPersistState = useCallback(() => {
    if (!dirtyPersistRef.current) return;
    dirtyPersistRef.current = false;
    try {
      const current = latestStateRef.current;
      const serializable: StudioAppState = {
        projects: current.projects.map(({ videoObjectUrl: _v, ...rest }) => rest),
        clips: current.clips.map(({ videoObjectUrl: _v, ...rest }) => rest),
        bulkQueue: current.bulkQueue.map(({ videoObjectUrl: _v, keyframes: _k, ...rest }) => rest),
        scheduledPosts: current.scheduledPosts,
      };
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(serializable));
    } catch {
      // Ignore storage quota errors
    }
  }, []);

  useEffect(() => {
    latestStateRef.current = state;
    dirtyPersistRef.current = true;
    const timer = window.setTimeout(() => {
      flushPersistState();
    }, 350);
    return () => {
      window.clearTimeout(timer);
    };
  }, [state, flushPersistState]);

  useEffect(() => {
    window.addEventListener('beforeunload', flushPersistState);
    return () => {
      window.removeEventListener('beforeunload', flushPersistState);
      flushPersistState();
    };
  }, [flushPersistState]);

  const handleProjectCreated = useCallback((project: SourceProject, newClips: HighlightClip[]) => {
    setState((prev) => ({
      ...prev,
      projects: [project, ...prev.projects],
      clips: [...newClips, ...prev.clips],
    }));
    if (newClips[0]) {
      setActiveClipId(newClips[0].id);
      setActiveTab('studio');
    }
  }, []);

  const handleOpenProjectInStudio = useCallback(
    (projectId: string) => {
      const firstClip = latestStateRef.current.clips.find((c) => c.projectId === projectId);
      if (firstClip) {
        setActiveClipId(firstClip.id);
      }
      setActiveTab('studio');
    },
    []
  );

  const handleOpenClipInStudio = useCallback((clipId: string) => {
    setActiveClipId(clipId);
    setActiveTab('studio');
  }, []);

  const handleUpdateClip = useCallback(
    (clipId: string, updater: (clip: HighlightClip) => HighlightClip) => {
      setState((prev) => ({
        ...prev,
        clips: prev.clips.map((c) => (c.id === clipId ? updater(c) : c)),
      }));
    },
    []
  );

  const handleAddClipsToProject = (projectId: string, newClips: HighlightClip[]) => {
    if (newClips.length === 0) return;
    setState((prev) => ({
      ...prev,
      clips: [...newClips, ...prev.clips],
      projects: prev.projects.map((p) =>
        p.id === projectId ? { ...p, clipCount: p.clipCount + newClips.length } : p
      ),
    }));
    setActiveClipId(newClips[0].id);
  };

  const handleDeleteClips = (clipIds: string[]) => {
    if (clipIds.length === 0) return;
    const prevState = state;
    const prevActiveClipId = activeClipId;
    const deletedClip =
      clipIds.length === 1 ? state.clips.find((c) => c.id === clipIds[0]) : null;
    const label =
      clipIds.length === 1 && deletedClip
        ? `Deleted "${deletedClip.title}"`
        : `Deleted ${clipIds.length} clips`;

    const { nextState, nextActiveClipId } = deleteClipsFromState(
      state,
      clipIds,
      activeClipId
    );
    const prevUndoUrls = deletedUndo
      ? [...collectReferencedBlobUrls(deletedUndo.prevState)]
      : [];
    setState(nextState);
    setActiveClipId(nextActiveClipId);

    if (prevUndoUrls.length > 0) {
      revokeOrphanedBlobUrls(prevUndoUrls, nextState, prevState);
    }

    if (undoTimerRef.current) window.clearTimeout(undoTimerRef.current);
    setDeletedUndo({ prevState, prevActiveClipId, label });
    undoTimerRef.current = window.setTimeout(() => {
      const orphaned = [...collectReferencedBlobUrls(prevState)];
      setDeletedUndo(null);
      undoTimerRef.current = null;
      revokeOrphanedBlobUrls(orphaned, latestStateRef.current, null);
    }, 7000);
  };

  const handleUndoDelete = () => {
    if (!deletedUndo) return;
    if (undoTimerRef.current) {
      window.clearTimeout(undoTimerRef.current);
      undoTimerRef.current = null;
    }
    setState(deletedUndo.prevState);
    setActiveClipId(deletedUndo.prevActiveClipId);
    setDeletedUndo(null);
  };

  const handleAddBulkItems = (items: BulkQueueItem[]) => {
    setState((prev) => ({
      ...prev,
      bulkQueue: [...items, ...prev.bulkQueue],
    }));
  };

  const handleUpdateBulkItem = (
    id: string,
    updater: (item: BulkQueueItem) => BulkQueueItem
  ) => {
    setState((prev) => ({
      ...prev,
      bulkQueue: prev.bulkQueue.map((item) => (item.id === id ? updater(item) : item)),
    }));
  };

  const handleRemoveBulkItem = (id: string) => {
    const removed = state.bulkQueue.find((item) => item.id === id);
    const nextState: StudioAppState = {
      ...state,
      bulkQueue: state.bulkQueue.filter((item) => item.id !== id),
    };
    setState(nextState);
    if (removed?.videoObjectUrl) {
      revokeOrphanedBlobUrls(
        [removed.videoObjectUrl],
        nextState,
        deletedUndo?.prevState ?? null
      );
    }
  };

  const handleBatchItemCompleted = (
    queueItemId: string,
    project: SourceProject,
    newClips: HighlightClip[]
  ) => {
    setState((prev) => ({
      ...prev,
      projects: [project, ...prev.projects],
      clips: [...newClips, ...prev.clips],
      bulkQueue: prev.bulkQueue.map((item) =>
        item.id === queueItemId
          ? {
              ...item,
              status: 'completed',
              progress: 100,
              generatedClipIds: newClips.map((c) => c.id),
              errorMessage: undefined,
            }
          : item
      ),
    }));
  };

  const handleOpenScheduleModal = (
    clipId?: string,
    presetDate?: string,
    postToEdit?: ScheduledPost
  ) => {
    setEditingPost(postToEdit ?? null);
    setScheduleTargetClipIds(clipId ? [clipId] : state.clips[0] ? [state.clips[0].id] : []);
    setScheduleInitialDate(presetDate);
    setScheduleModalOpen(true);
  };

  const handleBulkScheduleClips = (clipIds: string[]) => {
    setEditingPost(null);
    setScheduleTargetClipIds(clipIds);
    setScheduleInitialDate('2026-12-04');
    setScheduleModalOpen(true);
  };

  const handleSaveScheduledPosts = (posts: ScheduledPost[], replacePostId?: string) => {
    setState((prev) => {
      if (replacePostId && posts[0]) {
        return {
          ...prev,
          scheduledPosts: prev.scheduledPosts.map((p) =>
            p.id === replacePostId ? posts[0] : p
          ),
        };
      }
      return {
        ...prev,
        scheduledPosts: [...posts, ...prev.scheduledPosts],
      };
    });
    setActiveTab('scheduler');
  };

  const handlePublishNow = (postId: string) => {
    setState((prev) => ({
      ...prev,
      scheduledPosts: prev.scheduledPosts.map((p) =>
        p.id === postId ? { ...p, status: 'published' } : p
      ),
    }));
  };

  const handleDeletePost = (postId: string) => {
    setState((prev) => ({
      ...prev,
      scheduledPosts: prev.scheduledPosts.filter((p) => p.id !== postId),
    }));
  };

  const queuedBulkCount = useMemo(
    () => state.bulkQueue.filter((i) => i.status === 'queued').length,
    [state.bulkQueue]
  );
  const scheduledActiveCount = useMemo(
    () => state.scheduledPosts.filter((p) => p.status === 'scheduled').length,
    [state.scheduledPosts]
  );

  return (
    <div className="min-h-screen flex bg-[#FAF9F7] text-[#141413]">
      <Sidebar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        clipCount={state.clips.length}
        bulkQueuedCount={queuedBulkCount}
        scheduledCount={scheduledActiveCount}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />

      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Bar Contract: Breadcrumb on left, 1 contextual action on right */}
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-4 border-b border-[#E6E3DD] bg-white/95 px-4 sm:px-6 backdrop-blur-xs">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[#E6E3DD] text-[#141413] hover:bg-[#FAF9F7]"
            >
              <Menu className="h-4 w-4" aria-hidden="true" />
            </button>
            <span className="text-xs font-medium text-[#6B6862] truncate">
              {BREADCRUMB_MAP[activeTab]}
            </span>
          </div>

          <button
            type="button"
            onClick={() => handleOpenScheduleModal(activeClipId || state.clips[0]?.id)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#E6E3DD] bg-white px-3.5 py-1.5 text-xs font-medium text-[#141413] hover:bg-[#FAF9F7] transition-colors whitespace-nowrap shrink-0"
          >
            <CalendarPlus className="h-3.5 w-3.5 text-[#EA580C]" aria-hidden="true" />
            <span>Quick schedule</span>
          </button>
        </header>

        <main className="flex-1 min-w-0">
          {activeTab === 'create' && (
            <CreateView
              projects={state.projects}
              onProjectCreated={handleProjectCreated}
              onOpenProjectInStudio={handleOpenProjectInStudio}
              onGoToBulk={() => setActiveTab('bulk')}
            />
          )}

          {activeTab === 'studio' && (
            <Suspense fallback={<ViewLoadingFallback />}>
              <StudioView
                clips={state.clips}
                projects={state.projects}
                activeClipId={activeClipId}
                onSelectClip={setActiveClipId}
                onUpdateClip={handleUpdateClip}
                onAddClips={handleAddClipsToProject}
                onDeleteClip={(id) => handleDeleteClips([id])}
                onOpenScheduleModal={(id) => handleOpenScheduleModal(id)}
                onGoToCreate={() => setActiveTab('create')}
              />
            </Suspense>
          )}

          {activeTab === 'bulk' && (
            <Suspense fallback={<ViewLoadingFallback />}>
              <BulkUploadView
                queue={state.bulkQueue}
                onAddItems={handleAddBulkItems}
                onUpdateItem={handleUpdateBulkItem}
                onRemoveItem={handleRemoveBulkItem}
                onBatchItemCompleted={handleBatchItemCompleted}
                onOpenClipInStudio={handleOpenClipInStudio}
              />
            </Suspense>
          )}

          {activeTab === 'scheduler' && (
            <Suspense fallback={<ViewLoadingFallback />}>
              <SchedulerView
                posts={state.scheduledPosts}
                onOpenScheduleModal={handleOpenScheduleModal}
                onPublishNow={handlePublishNow}
                onDeletePost={handleDeletePost}
              />
            </Suspense>
          )}

          {activeTab === 'library' && (
            <Suspense fallback={<ViewLoadingFallback />}>
              <LibraryView
                clips={state.clips}
                projects={state.projects}
                scheduledPosts={state.scheduledPosts}
                onOpenInStudio={handleOpenClipInStudio}
                onScheduleClips={handleBulkScheduleClips}
                onDeleteClips={handleDeleteClips}
                onGoToScheduler={() => setActiveTab('scheduler')}
              />
            </Suspense>
          )}
        </main>
      </div>

      {deletedUndo && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-5 right-5 z-40 flex items-center gap-3 rounded-xl border border-[#2B2A28] bg-[#141413] px-4 py-2.5 text-xs text-white shadow-[0_12px_32px_rgba(20,20,19,0.22)]"
        >
          <span className="max-w-[260px] truncate">{deletedUndo.label}</span>
          <button
            type="button"
            onClick={handleUndoDelete}
            className="inline-flex items-center gap-1 rounded-md bg-white/15 px-2.5 py-1 font-medium text-white hover:bg-white/25 transition-colors whitespace-nowrap"
          >
            <RotateCcw className="h-3 w-3" aria-hidden="true" />
            <span>Undo</span>
          </button>
          <button
            type="button"
            onClick={() => {
              if (undoTimerRef.current) {
                window.clearTimeout(undoTimerRef.current);
                undoTimerRef.current = null;
              }
              const orphaned = [...collectReferencedBlobUrls(deletedUndo.prevState)];
              setDeletedUndo(null);
              revokeOrphanedBlobUrls(orphaned, latestStateRef.current, null);
            }}
            aria-label="Dismiss delete notice"
            className="text-white/60 hover:text-white transition-colors"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      )}

      {scheduleModalOpen && (
        <Suspense fallback={null}>
          <ScheduleModal
            open={scheduleModalOpen}
            clips={state.clips}
            initialClipIds={scheduleTargetClipIds}
            initialDate={scheduleInitialDate}
            editingPost={editingPost}
            onClose={() => {
              setScheduleModalOpen(false);
              setEditingPost(null);
            }}
            onSavePosts={handleSaveScheduledPosts}
          />
        </Suspense>
      )}
    </div>
  );
}
