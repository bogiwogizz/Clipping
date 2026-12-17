import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AudioWaveform,
  CalendarPlus,
  Check,
  Clock,
  Columns2,
  Copy,
  Cpu,
  Crop,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  FlipHorizontal2,
  Hash,
  Loader2,
  Maximize2,
  Palette,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Search,
  Sliders,
  Sparkles,
  Subtitles,
  Trash2,
  Type as TypeIcon,
  Upload,
  Volume2,
  X,
} from 'lucide-react';
import type {
  AspectRatioMode,
  CaptionEngineId,
  CaptionStyleId,
  ColorGrade,
  CropRect,
  EditIntensity,
  FramingLayout,
  HighlightClip,
  MotionTransform,
  NleTool,
  SoundEffectCue,
  SourceProject,
  SplitScreenConfig,
  SubtitleWord,
  TextOverlay,
  WhisperModelSize,
} from '../types';
import {
  clampTrimRange,
  formatTimecode,
  generateSrtContent,
  updateClipWordText,
} from '../utils/clipEngine';
import {
  applyCaptionSyncOffset,
  autoAlignWordsToAudioEnvelope,
  getSyncedSubtitleWindow,
} from '../utils/captionSync';
import {
  computeCropRender,
  CROP_PRESETS,
  DEFAULT_CROP_RECT,
  formatCropSummary,
  isCropActive,
  normalizeCropRect,
} from '../utils/cropEngine';
import {
  buildLumetriCssFilter,
  cycleSegmentSpeed,
  DEFAULT_COLOR_GRADE,
  DEFAULT_MOTION_TRANSFORM,
  duplicateSegment,
  razorCutSegments,
  rippleDeleteSegment,
  trimSegmentEdge,
  trimSegmentsToInOut,
} from '../utils/nleEngine';
import {
  evictCachedAudioBuffer,
  extractAudioFromObjectUrl,
  extractAudioTrackBase64,
  extractMonoPcmFromBlob,
  extractMonoPcmFromObjectUrl,
  extractMonoPcmFromUrl,
  extractSpeechEnvelopeFromObjectUrl,
} from '../utils/audioExtractor';
import { normalizeClipWords } from '../utils/wordSyncEngine';
import { extractVideoKeyframes } from '../utils/videoFrameExtractor';
import {
  formatFullSocialPost,
  normalizeHashtags,
} from '../utils/viralMetadata';
import {
  generateAutoCaptionsWithAI,
  generateSocialCopyWithAI,
} from '../services/aiClient';
import {
  cancelBrowserWhisperTranscription,
  transcribePcmWithBrowserWhisper,
  type BrowserWhisperProgress,
} from '../services/browserWhisperClient';
import {
  CAPTION_PREF_SYNC_EVENT,
  formatWhisperModelLabel,
  loadPreferredCaptionEngine,
  loadPreferredWhisperModel,
  savePreferredCaptionEngine,
  savePreferredWhisperModel,
} from '../utils/whisperCaptions';
import { CaptionEngineSelector, WhisperProgressBar } from './CaptionEngineSelector';
import { PremiereTimeline } from './PremiereTimeline';
import { WordSyncTimeline } from './WordSyncTimeline';
import { SoundEffectsPanel } from './SoundEffectsPanel';
import { LumetriColorPanel } from './LumetriColorPanel';
import { CropOverlay } from './CropOverlay';
import { SplitScreenPreview } from './SplitScreenPreview';
import {
  SplitScreenCropOverlay,
  SplitScreenInspectorCard,
} from './SplitScreenCropOverlay';
import { StudioSplitQuickBar } from './StudioSplitQuickBar';
import {
  CaptionPreviewOverlay,
  CaptionStyleCardPreview,
} from './CaptionPreviewOverlay';
import {
  createEnabledSplitScreenConfig,
  getSplitScreenSeamPercent,
  isSplitScreenActive,
  resolveClipSplitScreenConfig,
} from '../utils/splitScreenEngine';
import { exportClipToVideo } from '../utils/videoExporter';
import {
  CAPTION_FONT_OPTIONS,
  CAPTION_STYLE_CATEGORIES,
  CAPTION_STYLE_PRESETS,
  filterCaptionStyles,
  getCaptionStyleLabel,
  getCaptionStylePreset,
  type CaptionStyleCategory,
} from '../utils/captionStyles';
import {
  CAPTION_ANIMATION_PRESETS,
  getCaptionAnimationLabel,
  resolveCaptionAnimationId,
} from '../utils/captionAnimations';
import {
  buildAutomatedSoundEffects,
  getSoundEffectPreset,
  getTriggeredSoundEffectCues,
  syncSoundEffectsToWords,
} from '../utils/soundEffectsEngine';
import { playSoundEffect } from '../utils/soundEffectSynth';
import {
  applyEditingPresetToClip,
  EDITING_STYLE_PRESETS,
  savePreferredEditingPresetId,
} from '../utils/editingPresets';

const FullscreenReviewModal = lazy(() =>
  import('./FullscreenReviewModal').then((m) => ({ default: m.FullscreenReviewModal }))
);
const ManualClipModal = lazy(() =>
  import('./ManualClipModal').then((m) => ({ default: m.ManualClipModal }))
);

interface StudioViewProps {
  clips: HighlightClip[];
  projects: SourceProject[];
  activeClipId: string;
  onSelectClip: (clipId: string) => void;
  onUpdateClip: (clipId: string, updater: (clip: HighlightClip) => HighlightClip) => void;
  onAddClips: (projectId: string, newClips: HighlightClip[]) => void;
  onDeleteClip: (clipId: string) => void;
  onOpenScheduleModal: (clipId: string) => void;
  onGoToCreate: () => void;
}

type InspectorTab = 'captions' | 'sfx' | 'motion' | 'color' | 'effects' | 'publish';

export function StudioView({
  clips,
  projects,
  activeClipId,
  onSelectClip,
  onUpdateClip,
  onAddClips,
  onDeleteClip,
  onOpenScheduleModal,
  onGoToCreate,
}: StudioViewProps) {
  const activeClip = useMemo(
    () => clips.find((c) => c.id === activeClipId) ?? clips[0] ?? null,
    [clips, activeClipId]
  );

  const activeProject = useMemo(
    () => (activeClip ? projects.find((p) => p.id === activeClip.projectId) ?? null : null),
    [projects, activeClip]
  );
  const splitActive = activeClip ? isSplitScreenActive(activeClip) : false;

  const [inspectorTab, setInspectorTab] = useState<InspectorTab>('captions');
  const [isPlaying, setIsPlaying] = useState(false);
  const [playbackRate, setPlaybackRate] = useState<number>(1);
  const [currentTime, setCurrentTime] = useState<number>(0);
  const [ytPlayStartSec, setYtPlayStartSec] = useState<number>(0);
  const [showSafeArea, setShowSafeArea] = useState<boolean>(true);
  const [sortBy, setSortBy] = useState<'score' | 'order'>('score');
  const [editingWordId, setEditingWordId] = useState<string | null>(null);
  const [editingWordValue, setEditingWordValue] = useState<string>('');
  const [exportNotice, setExportNotice] = useState<string | null>(null);
  const [isAutoCaptioning, setIsAutoCaptioning] = useState(false);
  const [captionStage, setCaptionStage] = useState<string | null>(null);
  const [autoCaptionStatus, setAutoCaptionStatus] = useState<string | null>(null);
  const [autoCaptionError, setAutoCaptionError] = useState<string | null>(null);
  const [whisperFallbackReady, setWhisperFallbackReady] = useState(false);
  const [captionEngine, setCaptionEngine] = useState<CaptionEngineId>(() =>
    loadPreferredCaptionEngine()
  );
  const [whisperModelSize, setWhisperModelSize] = useState<WhisperModelSize>(() =>
    loadPreferredWhisperModel()
  );
  const [whisperProgress, setWhisperProgress] = useState<BrowserWhisperProgress | null>(null);
  const whisperAbortRef = useRef<AbortController | null>(null);
  const lastCaptionAudioFileRef = useRef<{ clipId: string; file: File } | null>(null);

  useEffect(() => {
    const syncPrefs = () => {
      setCaptionEngine(loadPreferredCaptionEngine());
      setWhisperModelSize(loadPreferredWhisperModel());
    };
    window.addEventListener(CAPTION_PREF_SYNC_EVENT, syncPrefs);
    return () => window.removeEventListener(CAPTION_PREF_SYNC_EVENT, syncPrefs);
  }, []);

  const handleChangeCaptionEngine = (nextEngine: CaptionEngineId) => {
    setCaptionEngine(nextEngine);
    savePreferredCaptionEngine(nextEngine);
    setAutoCaptionError(null);
  };

  const handleChangeWhisperModel = (nextModel: WhisperModelSize) => {
    setWhisperModelSize(nextModel);
    savePreferredWhisperModel(nextModel);
  };

  const handleCancelWhisper = () => {
    whisperAbortRef.current?.abort();
    cancelBrowserWhisperTranscription();
    setWhisperProgress(null);
    setIsAutoCaptioning(false);
    setCaptionStage(null);
  };

  // Premiere Pro NLE editing state
  const [activeTool, setActiveTool] = useState<NleTool>('select');
  const [selectedSegmentId, setSelectedSegmentId] = useState<string | null>(null);
  const [snapEnabled, setSnapEnabled] = useState<boolean>(true);
  const [undoStack, setUndoStack] = useState<HighlightClip[]>([]);
  const [redoStack, setRedoStack] = useState<HighlightClip[]>([]);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [isCropMode, setIsCropMode] = useState<boolean>(false);
  const [isSplitSetupOpen, setIsSplitSetupOpen] = useState<boolean>(false);
  const [isExportingVideo, setIsExportingVideo] = useState<boolean>(false);
  const [exportVideoProgress, setExportVideoProgress] = useState<number>(0);
  const exportAbortRef = useRef<AbortController | null>(null);
  const [manualModalOpen, setManualModalOpen] = useState<boolean>(false);
  const [tagDraft, setTagDraft] = useState<string>('');
  const [isGeneratingViralCopy, setIsGeneratingViralCopy] = useState<boolean>(false);
  const [viralCopyError, setViralCopyError] = useState<string | null>(null);
  const [copiedViralPost, setCopiedViralPost] = useState<boolean>(false);
  const [captionStyleSearch, setCaptionStyleSearch] = useState<string>('');
  const [captionStyleCategory, setCaptionStyleCategory] = useState<'All' | CaptionStyleCategory>('All');

  const filteredCaptionPresets = useMemo(
    () => filterCaptionStyles(captionStyleSearch, captionStyleCategory),
    [captionStyleSearch, captionStyleCategory]
  );

  const activeCaptionPreset = useMemo(
    () => getCaptionStylePreset(activeClip?.captionStyle),
    [activeClip?.captionStyle]
  );

  const [isSnappingAudio, setIsSnappingAudio] = useState(false);
  const [timelineMode, setTimelineMode] = useState<'sequence' | 'word-sync'>('sequence');
  const [captionAnimPreviewNonce, setCaptionAnimPreviewNonce] = useState(0);
  const [activeSfxFlash, setActiveSfxFlash] = useState<{
    label: string;
    accentHex: string;
    key: number;
  } | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const ytIframeRef = useRef<HTMLIFrameElement | null>(null);
  const mediaUploadRef = useRef<HTMLInputElement | null>(null);
  const timelineDeckRef = useRef<HTMLDivElement | null>(null);
  const prevSfxTimeRef = useRef<number>(0);
  const sfxFlashTimerRef = useRef<number | null>(null);
  const copiedTimerRef = useRef<number | null>(null);
  const ytHandshakeTimerRef = useRef<number | null>(null);
  const shortcutHandlerRef = useRef<(e: KeyboardEvent) => void>(() => {});
  const latestClipRef = useRef<HighlightClip | null>(activeClip);
  latestClipRef.current = activeClip;

  const ytTelemetryRef = useRef<{
    startedAtMs: number;
    lastEventMs: number;
    playerState: number;
    anchorYtTimeSec: number | null;
    anchorPerfMs: number;
    pendingFractionalSeekSec: number | null;
  }>({
    startedAtMs: 0,
    lastEventMs: 0,
    playerState: -1,
    anchorYtTimeSec: null,
    anchorPerfMs: 0,
    pendingFractionalSeekSec: null,
  });

  // Reset playback and NLE history when switching clips
  useEffect(() => {
    setIsPlaying(false);
    setCurrentTime(0);
    setYtPlayStartSec(0);
    setEditingWordId(null);
    setExportNotice(null);
    setIsAutoCaptioning(false);
    setCaptionStage(null);
    setAutoCaptionStatus(null);
    setAutoCaptionError(null);
    setWhisperFallbackReady(false);
    setWhisperProgress(null);
    if (whisperAbortRef.current) {
      whisperAbortRef.current.abort();
      whisperAbortRef.current = null;
      cancelBrowserWhisperTranscription();
    }
    if (ytHandshakeTimerRef.current !== null) {
      window.clearTimeout(ytHandshakeTimerRef.current);
      ytHandshakeTimerRef.current = null;
    }
    setSelectedSegmentId(null);
    setUndoStack([]);
    setRedoStack([]);
    setIsCropMode(false);
    setIsSplitSetupOpen(false);
    if (exportAbortRef.current) {
      exportAbortRef.current.abort();
      exportAbortRef.current = null;
    }
    setTagDraft('');
    setViralCopyError(null);
    setCopiedViralPost(false);
    setActiveSfxFlash(null);
    prevSfxTimeRef.current = 0;
    ytTelemetryRef.current = {
      startedAtMs: 0,
      lastEventMs: 0,
      playerState: -1,
      anchorYtTimeSec: null,
      anchorPerfMs: 0,
      pendingFractionalSeekSec: null,
    };
  }, [activeClip?.id]);

  // Trigger synced Sound Effects during live playback
  useEffect(() => {
    const prevTime = prevSfxTimeRef.current;
    prevSfxTimeRef.current = currentTime;

    if (!isPlaying || !activeClip || activeClip.audioMuted) return;
    const cues = activeClip.soundEffects ?? [];
    if (cues.length === 0) return;

    const triggered = getTriggeredSoundEffectCues(cues, prevTime, currentTime);
    if (triggered.length === 0) return;

    for (const cue of triggered) {
      playSoundEffect(cue.effectId, cue.volume);
    }
    const lastTriggered = triggered[triggered.length - 1];
    const preset = getSoundEffectPreset(lastTriggered.effectId);
    setActiveSfxFlash({
      label: preset.shortLabel,
      accentHex: preset.accentHex,
      key: Date.now(),
    });
    if (sfxFlashTimerRef.current) {
      window.clearTimeout(sfxFlashTimerRef.current);
    }
    sfxFlashTimerRef.current = window.setTimeout(() => {
      setActiveSfxFlash(null);
    }, 520);
  }, [currentTime, isPlaying, activeClip]);

  useEffect(() => {
    return () => {
      if (sfxFlashTimerRef.current) {
        window.clearTimeout(sfxFlashTimerRef.current);
      }
      if (copiedTimerRef.current) {
        window.clearTimeout(copiedTimerRef.current);
      }
      if (ytHandshakeTimerRef.current) {
        window.clearTimeout(ytHandshakeTimerRef.current);
      }
      if (whisperAbortRef.current) {
        whisperAbortRef.current.abort();
        whisperAbortRef.current = null;
        cancelBrowserWhisperTranscription();
      }
      if (exportAbortRef.current) {
        exportAbortRef.current.abort();
        exportAbortRef.current = null;
      }
    };
  }, []);

  // Listen to YouTube IFrame Player API postMessage telemetry for frame-accurate caption sync
  useEffect(() => {
    if (!activeClip?.youtubeVideoId || activeClip.videoObjectUrl || !isPlaying) return;

    const handleYtMessage = (event: MessageEvent) => {
      if (
        event.origin !== 'https://www.youtube.com' &&
        event.origin !== 'https://www.youtube-nocookie.com'
      ) {
        return;
      }
      let data: unknown = event.data;
      if (typeof data === 'string') {
        try {
          data = JSON.parse(data);
        } catch {
          return;
        }
      }
      if (!data || typeof data !== 'object') return;
      const msg = data as {
        event?: string;
        info?: { currentTime?: number; playerState?: number };
      };

      const yt = ytTelemetryRef.current;
      const now = performance.now();

      // If YouTube started on a floored integer second, nudge immediately to exact fractional start once ready
      if (
        (msg.event === 'onReady' || msg.event === 'initialDelivery') &&
        yt.pendingFractionalSeekSec !== null
      ) {
        const exactTarget = yt.pendingFractionalSeekSec;
        yt.pendingFractionalSeekSec = null;
        ytIframeRef.current?.contentWindow?.postMessage(
          JSON.stringify({
            event: 'command',
            func: 'seekTo',
            args: [exactTarget, true],
          }),
          'https://www.youtube.com'
        );
      }

      if (msg.event === 'infoDelivery' && msg.info) {
        if (typeof msg.info.playerState === 'number') {
          yt.playerState = msg.info.playerState;
          yt.lastEventMs = now;
          if (msg.info.playerState === 0) {
            // Loop cleanly back to clip start
            yt.anchorYtTimeSec = activeClip.sourceStartSec;
            yt.anchorPerfMs = now;
            setCurrentTime(0);
            ytIframeRef.current?.contentWindow?.postMessage(
              JSON.stringify({
                event: 'command',
                func: 'seekTo',
                args: [activeClip.sourceStartSec, true],
              }),
              'https://www.youtube.com'
            );
            ytIframeRef.current?.contentWindow?.postMessage(
              JSON.stringify({ event: 'command', func: 'playVideo', args: [] }),
              'https://www.youtube.com'
            );
          }
        }
        if (typeof msg.info.currentTime === 'number' && Number.isFinite(msg.info.currentTime)) {
          const prevAnchor = yt.anchorYtTimeSec;
          // If YouTube time is advancing before an explicit playerState=1 packet arrived, mark as playing
          if (yt.playerState !== 1 && prevAnchor !== null && msg.info.currentTime > prevAnchor + 0.03) {
            yt.playerState = 1;
          }
          yt.anchorYtTimeSec = msg.info.currentTime;
          yt.anchorPerfMs = now;
          yt.lastEventMs = now;

          const relTime = msg.info.currentTime - activeClip.sourceStartSec;
          if (relTime >= activeClip.durationSec) {
            yt.anchorYtTimeSec = activeClip.sourceStartSec;
            yt.anchorPerfMs = now;
            setCurrentTime(0);
            ytIframeRef.current?.contentWindow?.postMessage(
              JSON.stringify({
                event: 'command',
                func: 'seekTo',
                args: [activeClip.sourceStartSec, true],
              }),
              'https://www.youtube.com'
            );
          } else {
            setCurrentTime(Math.max(0, Math.min(activeClip.durationSec, relTime)));
          }
        }
      }
    };

    window.addEventListener('message', handleYtMessage);
    return () => window.removeEventListener('message', handleYtMessage);
  }, [
    activeClip?.id,
    activeClip?.youtubeVideoId,
    activeClip?.videoObjectUrl,
    activeClip?.sourceStartSec,
    activeClip?.durationSec,
    isPlaying,
  ]);

  // Master playback loop: locks directly to HTML5 <video> painted frames (requestVideoFrameCallback)
  // or anchored YouTube player telemetry so captions never drift behind or ahead of spoken audio.
  useEffect(() => {
    if (!isPlaying || !activeClip?.id) return;

    const hasUploadedVideo = Boolean(activeClip.videoObjectUrl);
    const hasYouTubeVideo = Boolean(activeClip.youtubeVideoId && !hasUploadedVideo);

    let rafId = 0;
    let rvfcId = 0;
    let cancelled = false;
    let lastUiCommitMs = 0;
    let lastTickMs = performance.now();
    const UI_COMMIT_INTERVAL_MS = 16;

    const commitVideoFrame = (now: number, vid: HTMLVideoElement) => {
      const clip = latestClipRef.current;
      if (!clip || vid.paused || vid.seeking) return;

      const sourceStart = clip.sourceStartSec;
      const clipDuration = clip.durationSec;
      const segments = clip.segments;
      const hasEnabledSegment = segments.some((s) => s.enabled);

      let rel = vid.currentTime - sourceStart;
      let jumped = false;
      if (rel < -0.08 || rel >= clipDuration) {
        vid.currentTime = sourceStart;
        rel = 0;
        jumped = true;
      } else {
        const seg = segments.find((s) => rel >= s.startSec && rel < s.endSec);
        if (seg && !seg.enabled && hasEnabledSegment) {
          const skipTo = seg.endSec + 0.02;
          if (skipTo >= clipDuration) {
            vid.currentTime = sourceStart;
            rel = 0;
          } else {
            vid.currentTime = sourceStart + skipTo;
            rel = skipTo;
          }
          jumped = true;
        }
        const desiredRate = Math.max(0.25, Math.min(4, playbackRate * (seg?.speed ?? 1)));
        if (Math.abs(vid.playbackRate - desiredRate) > 0.02) {
          vid.playbackRate = desiredRate;
        }
      }
      if (jumped || now - lastUiCommitMs >= UI_COMMIT_INTERVAL_MS) {
        lastUiCommitMs = now;
        setCurrentTime(Math.max(0, Math.min(clipDuration, rel)));
      }
    };

    const vidEl = videoRef.current as
      | (HTMLVideoElement & {
          requestVideoFrameCallback?: (cb: (now: number) => void) => number;
          cancelVideoFrameCallback?: (id: number) => void;
        })
      | null;

    if (hasUploadedVideo && vidEl && typeof vidEl.requestVideoFrameCallback === 'function') {
      const onVideoFrame = (now: number) => {
        if (cancelled) return;
        commitVideoFrame(now, vidEl);
        rvfcId = vidEl.requestVideoFrameCallback!(onVideoFrame);
      };
      rvfcId = vidEl.requestVideoFrameCallback(onVideoFrame);
      return () => {
        cancelled = true;
        vidEl.cancelVideoFrameCallback?.(rvfcId);
      };
    }

    const tick = (now: number) => {
      if (cancelled) return;
      const clip = latestClipRef.current;
      if (!clip) return;

      const clipDuration = clip.durationSec;
      const sourceStart = clip.sourceStartSec;
      const segments = clip.segments;
      const hasEnabledSegment = segments.some((s) => s.enabled);

      if (hasUploadedVideo && videoRef.current) {
        commitVideoFrame(now, videoRef.current);
        lastTickMs = now;
        rafId = requestAnimationFrame(tick);
        return;
      }

      if (now - lastUiCommitMs < UI_COMMIT_INTERVAL_MS) {
        rafId = requestAnimationFrame(tick);
        return;
      }

      const elapsedSec = (now - lastTickMs) / 1000;
      lastTickMs = now;
      lastUiCommitMs = now;

      if (hasYouTubeVideo) {
        const yt = ytTelemetryRef.current;
        if (yt.anchorYtTimeSec !== null) {
          // Anchor directly to YouTube's latest reported timestamp + exact elapsed ms while playing
          const interpolatedYt =
            yt.playerState === 1
              ? yt.anchorYtTimeSec + ((now - yt.anchorPerfMs) / 1000) * playbackRate
              : yt.anchorYtTimeSec;
          const rel = interpolatedYt - sourceStart;
          setCurrentTime(Math.max(0, Math.min(clipDuration, rel)));
        } else if (now - yt.startedAtMs > 1600) {
          // Fallback if YouTube postMessage is blocked in a restricted preview
          setCurrentTime((prev) => {
            const next = prev + elapsedSec * playbackRate;
            return next >= clipDuration ? 0 : next;
          });
        }
        rafId = requestAnimationFrame(tick);
        return;
      }

      // Still-image / storyboard preview playback
      setCurrentTime((prev) => {
        const seg = segments.find((s) => prev >= s.startSec && prev < s.endSec);
        if (seg && !seg.enabled && hasEnabledSegment) {
          const skipTo = seg.endSec + 0.02;
          return skipTo >= clipDuration ? 0 : skipTo;
        }
        const segSpeed = seg?.speed ?? 1;
        const next = prev + elapsedSec * playbackRate * segSpeed;
        return next >= clipDuration ? 0 : next;
      });
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => {
      cancelled = true;
      cancelAnimationFrame(rafId);
    };
  }, [isPlaying, playbackRate, activeClip?.id, activeClip?.videoObjectUrl, activeClip?.youtubeVideoId, isFullscreen, splitActive]);

  // Sync HTML5 video play/pause, audio gain, mute, and initial clip start offset (tightened to 60ms tolerance)
  useEffect(() => {
    const vid = videoRef.current;
    if (!vid || !activeClip?.videoObjectUrl) return;
    vid.muted = Boolean(activeClip.audioMuted);
    const gainDb = activeClip.audioGainDb ?? 0;
    vid.volume = Math.max(0, Math.min(1, Math.pow(10, gainDb / 20) * 0.8));
    vid.playbackRate = Math.max(0.25, Math.min(4, playbackRate));

    const targetVideoTime =
      (Number.isFinite(activeClip.sourceStartSec) ? activeClip.sourceStartSec : 0) +
      (Number.isFinite(currentTime) ? currentTime : 0);
    const syncVideo = () => {
      if (!Number.isFinite(targetVideoTime)) return;
      if (isPlaying) {
        if (vid.paused) {
          if (Math.abs(vid.currentTime - targetVideoTime) > 0.06) {
            try {
              vid.currentTime = targetVideoTime;
            } catch {
              // Ignore seek errors before media is ready
            }
          }
          vid.play().catch(() => {});
        }
      } else {
        if (!vid.paused) {
          vid.pause();
        }
        if (Math.abs(vid.currentTime - targetVideoTime) > 0.06) {
          try {
            vid.currentTime = targetVideoTime;
          } catch {
            // Ignore seek errors before media is ready
          }
        }
      }
    };

    if (vid.readyState >= 1) {
      syncVideo();
      return;
    }

    vid.addEventListener('loadedmetadata', syncVideo, { once: true });
    return () => {
      vid.removeEventListener('loadedmetadata', syncVideo);
    };
  }, [
    isPlaying,
    isFullscreen,
    splitActive,
    playbackRate,
    activeClip?.id,
    activeClip?.videoObjectUrl,
    activeClip?.audioMuted,
    activeClip?.audioGainDb,
    activeClip?.sourceStartSec,
  ]);

  // Global Premiere Pro keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => shortcutHandlerRef.current(e);
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const sortedClips = useMemo(() => {
    const copy = [...clips];
    if (sortBy === 'score') {
      copy.sort((a, b) => b.totalScore - a.totalScore);
    }
    return copy;
  }, [clips, sortBy]);

  if (!activeClip) {
    return (
      <div className="mx-auto max-w-xl px-6 py-24 text-center space-y-4">
        <h1 className="text-2xl font-bold text-[#141413]">No clips in Studio yet</h1>
        <p className="text-sm text-[#6B6862]">
          Paste a long video link or upload a recording to automatically detect scenes and build
          word-synced subtitles.
        </p>
        <button
          type="button"
          onClick={onGoToCreate}
          className="inline-flex items-center gap-2 rounded-lg bg-[#141413] px-4 py-2.5 text-sm font-medium text-white hover:bg-[#2B2A28]"
        >
          <span>Create first clip</span>
        </button>
      </div>
    );
  }

  const captionSyncOffsetSec = activeClip.captionSyncOffsetSec ?? 0;
  const captionWindowSize =
    activeClip.captionWindowSize ?? (activeClip.captionStyle === 'viral-sprint' ? 3 : 4);
  const activeWindow = getSyncedSubtitleWindow(activeClip.words, currentTime, {
    windowSize: captionWindowSize,
    syncOffsetSec: captionSyncOffsetSec,
    isPlaying,
  });
  const colorGrade: ColorGrade = activeClip.colorGrade ?? DEFAULT_COLOR_GRADE;
  const motion: MotionTransform = activeClip.motion ?? DEFAULT_MOTION_TRANSFORM;
  const normalizedCrop: CropRect = normalizeCropRect(activeClip.crop ?? DEFAULT_CROP_RECT);
  const splitConfig = resolveClipSplitScreenConfig(activeClip);
  const textOverlays = activeClip.textOverlays ?? [];
  const resolvedSelectedSegmentId =
    selectedSegmentId && activeClip.segments.some((s) => s.id === selectedSegmentId)
      ? selectedSegmentId
      : activeClip.segments[0]?.id ?? null;

  const seekToTime = (nextTimeSec: number) => {
    const safeTarget = Number.isFinite(nextTimeSec) ? nextTimeSec : 0;
    const safeDuration = Number.isFinite(activeClip.durationSec)
      ? Math.max(0, activeClip.durationSec)
      : 0;
    const safeSourceStart = Number.isFinite(activeClip.sourceStartSec)
      ? Math.max(0, activeClip.sourceStartSec)
      : 0;
    const clamped = Math.max(0, Math.min(safeDuration, safeTarget));
    setCurrentTime(clamped);
    prevSfxTimeRef.current = clamped;
    const absTarget = safeSourceStart + clamped;
    if (activeClip.videoObjectUrl && videoRef.current && Number.isFinite(absTarget)) {
      videoRef.current.currentTime = absTarget;
    } else if (activeClip.youtubeVideoId && isPlaying && Number.isFinite(absTarget)) {
      ytTelemetryRef.current.anchorYtTimeSec = absTarget;
      ytTelemetryRef.current.anchorPerfMs = performance.now();
      ytIframeRef.current?.contentWindow?.postMessage(
        JSON.stringify({
          event: 'command',
          func: 'seekTo',
          args: [absTarget, true],
        }),
        'https://www.youtube.com'
      );
    }
  };

  const pushUndoSnapshot = () => {
    setUndoStack((prev) => [...prev.slice(-29), activeClip]);
    setRedoStack([]);
  };

  const commitClipEdit = (updater: (clip: HighlightClip) => HighlightClip) => {
    pushUndoSnapshot();
    onUpdateClip(activeClip.id, updater);
  };

  const handleSetFullscreen = (next: boolean) => {
    if (isPlaying && activeClip.youtubeVideoId && !activeClip.videoObjectUrl) {
      const exactStart = activeClip.sourceStartSec + currentTime;
      const floored = Math.floor(exactStart);
      ytTelemetryRef.current = {
        startedAtMs: performance.now(),
        lastEventMs: 0,
        playerState: -1,
        anchorYtTimeSec: null,
        anchorPerfMs: 0,
        pendingFractionalSeekSec: exactStart - floored > 0.12 ? exactStart : null,
      };
      setYtPlayStartSec(floored);
    }
    setIsFullscreen(next);
  };

  const handleUndo = () => {
    if (undoStack.length === 0) return;
    const previous = undoStack[undoStack.length - 1];
    setUndoStack((prev) => prev.slice(0, -1));
    setRedoStack((prev) => [...prev, activeClip]);
    onUpdateClip(activeClip.id, () => previous);
    if (currentTime > previous.durationSec) {
      seekToTime(Math.max(0, previous.durationSec - 0.1));
    }
  };

  const handleRedo = () => {
    if (redoStack.length === 0) return;
    const next = redoStack[redoStack.length - 1];
    setRedoStack((prev) => prev.slice(0, -1));
    setUndoStack((prev) => [...prev, activeClip]);
    onUpdateClip(activeClip.id, () => next);
    if (currentTime > next.durationSec) {
      seekToTime(Math.max(0, next.durationSec - 0.1));
    }
  };

  const handleTogglePlay = () => {
    setIsPlaying((prev) => {
      const next = !prev;
      if (next) {
        const exactStart = activeClip.sourceStartSec + currentTime;
        const floored = Math.floor(exactStart);
        ytTelemetryRef.current = {
          startedAtMs: performance.now(),
          lastEventMs: 0,
          playerState: -1,
          anchorYtTimeSec: null,
          anchorPerfMs: 0,
          pendingFractionalSeekSec: exactStart - floored > 0.12 ? exactStart : null,
        };
        setYtPlayStartSec(floored);
      }
      return next;
    });
  };

  const handleCycleSpeed = () => {
    const speeds = [0.75, 1, 1.25, 1.5];
    const nextIdx = (speeds.indexOf(playbackRate) + 1) % speeds.length;
    setPlaybackRate(speeds[nextIdx]);
  };

  const handleRazorCut = (cutTimeSec: number) => {
    const nextSegments = razorCutSegments(activeClip.segments, cutTimeSec, 1);
    if (nextSegments.length === activeClip.segments.length) return;
    commitClipEdit((clip) => ({
      ...clip,
      segments: nextSegments,
    }));
  };

  const handleTrimEdge = (
    segmentId: string,
    edge: 'start' | 'end',
    nextTimeSec: number,
    ripple: boolean
  ) => {
    let clampedDuration = activeClip.durationSec;
    onUpdateClip(activeClip.id, (clip) => {
      const result = trimSegmentEdge(
        clip.segments,
        segmentId,
        edge,
        nextTimeSec,
        ripple,
        1
      );
      clampedDuration = result.totalDurationSec;
      return {
        ...clip,
        segments: result.segments,
        durationSec: result.totalDurationSec,
        sourceEndSec: clip.sourceStartSec + result.totalDurationSec,
        words: normalizeClipWords(clip.words, result.totalDurationSec, {
          dropBeyondDuration: true,
        }),
        soundEffects: (clip.soundEffects ?? []).filter(
          (cue) => cue.timestampSec <= result.totalDurationSec + 0.05
        ),
        textOverlays: (clip.textOverlays ?? [])
          .filter((ov) => ov.startSec < result.totalDurationSec)
          .map((ov) => ({
            ...ov,
            endSec: Math.min(result.totalDurationSec, ov.endSec),
          })),
      };
    });
    if (currentTime > clampedDuration) {
      setCurrentTime(Math.max(0, clampedDuration - 0.1));
    }
  };

  const handleUpdateWordsLive = (nextWords: SubtitleWord[]) => {
    onUpdateClip(activeClip.id, (clip) => ({
      ...clip,
      words: nextWords,
      soundEffects:
        clip.autoSfxEnabled !== false && (clip.soundEffects?.length ?? 0) > 0
          ? syncSoundEffectsToWords(
              clip.soundEffects ?? [],
              nextWords,
              clip.durationSec,
              clip.captionSyncOffsetSec ?? 0
            )
          : clip.soundEffects,
    }));
  };

  const handleCommitWords = (nextWords: SubtitleWord[]) => {
    commitClipEdit((clip) => ({
      ...clip,
      words: nextWords,
      soundEffects:
        clip.autoSfxEnabled !== false && (clip.soundEffects?.length ?? 0) > 0
          ? syncSoundEffectsToWords(
              clip.soundEffects ?? [],
              nextWords,
              clip.durationSec,
              clip.captionSyncOffsetSec ?? 0
            )
          : clip.soundEffects,
    }));
  };

  const handleBakeSyncOffset = () => {
    const offset = activeClip.captionSyncOffsetSec ?? 0;
    if (Math.abs(offset) < 0.01) return;
    commitClipEdit((clip) => {
      const nextWords = applyCaptionSyncOffset(clip.words, offset, clip.durationSec);
      return {
        ...clip,
        words: nextWords,
        captionSyncOffsetSec: 0,
        soundEffects:
          clip.autoSfxEnabled !== false && (clip.soundEffects?.length ?? 0) > 0
            ? syncSoundEffectsToWords(clip.soundEffects ?? [], nextWords, clip.durationSec, 0)
            : clip.soundEffects,
      };
    });
  };

  const handleCommitSoundEffects = (nextCues: SoundEffectCue[]) => {
    commitClipEdit((clip) => ({
      ...clip,
      soundEffects: nextCues,
    }));
  };

  const handleToggleAutoSfx = (enabled: boolean, autoCues?: SoundEffectCue[]) => {
    commitClipEdit((clip) => ({
      ...clip,
      autoSfxEnabled: enabled,
      ...(enabled && autoCues ? { soundEffects: autoCues } : {}),
    }));
  };

  const handleChangeAutoSfxIntensity = (
    intensity: EditIntensity,
    nextCues: SoundEffectCue[]
  ) => {
    commitClipEdit((clip) => ({
      ...clip,
      editIntensity: intensity,
      autoSfxEnabled: true,
      soundEffects: nextCues,
    }));
  };

  const triggerSfxVisualFlash = (label: string, accentHex: string) => {
    setActiveSfxFlash({ label, accentHex, key: Date.now() });
    if (sfxFlashTimerRef.current) {
      window.clearTimeout(sfxFlashTimerRef.current);
    }
    sfxFlashTimerRef.current = window.setTimeout(() => {
      setActiveSfxFlash(null);
    }, 520);
  };

  const handleOpenWordSyncTimeline = () => {
    setTimelineMode('word-sync');
    window.requestAnimationFrame(() => {
      timelineDeckRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
  };

  const handleRippleDeleteSegment = (segmentId: string) => {
    if (activeClip.segments.length <= 1) return;
    const result = rippleDeleteSegment(activeClip.segments, segmentId);
    commitClipEdit((clip) => ({
      ...clip,
      segments: result.segments,
      durationSec: result.totalDurationSec,
      sourceEndSec: clip.sourceStartSec + result.totalDurationSec,
      words: normalizeClipWords(clip.words, result.totalDurationSec, {
        dropBeyondDuration: true,
      }),
      soundEffects: (clip.soundEffects ?? []).filter(
        (cue) => cue.timestampSec <= result.totalDurationSec + 0.05
      ),
      textOverlays: (clip.textOverlays ?? [])
        .filter((ov) => ov.startSec < result.totalDurationSec)
        .map((ov) => ({
          ...ov,
          endSec: Math.min(result.totalDurationSec, ov.endSec),
        })),
    }));
    setSelectedSegmentId(result.segments[0]?.id ?? null);
    if (currentTime > result.totalDurationSec) {
      setCurrentTime(Math.max(0, result.totalDurationSec - 0.1));
    }
  };

  const handleDuplicateSegment = (segmentId: string) => {
    const result = duplicateSegment(activeClip.segments, segmentId);
    commitClipEdit((clip) => ({
      ...clip,
      segments: result.segments,
      durationSec: result.totalDurationSec,
      sourceEndSec: clip.sourceStartSec + result.totalDurationSec,
    }));
    if (result.duplicatedId) {
      setSelectedSegmentId(result.duplicatedId);
    }
  };

  const handleToggleSegment = (segId: string) => {
    commitClipEdit((clip) => ({
      ...clip,
      segments: clip.segments.map((s) =>
        s.id === segId ? { ...s, enabled: !s.enabled } : s
      ),
    }));
  };

  const handleCycleSegmentSpeed = (segId: string) => {
    commitClipEdit((clip) => ({
      ...clip,
      segments: cycleSegmentSpeed(clip.segments, segId),
    }));
  };

  const handleSetInPoint = () => {
    const nextIn = Math.max(0, Math.min(currentTime, activeClip.durationSec - 1));
    onUpdateClip(activeClip.id, (clip) => ({
      ...clip,
      inPointSec: Math.round(nextIn * 10) / 10,
      outPointSec:
        clip.outPointSec !== undefined && clip.outPointSec <= nextIn + 1
          ? clip.durationSec
          : clip.outPointSec ?? clip.durationSec,
    }));
  };

  const handleSetOutPoint = () => {
    const nextOut = Math.max(1, Math.min(currentTime, activeClip.durationSec));
    onUpdateClip(activeClip.id, (clip) => ({
      ...clip,
      inPointSec:
        clip.inPointSec !== undefined && clip.inPointSec >= nextOut - 1
          ? 0
          : clip.inPointSec ?? 0,
      outPointSec: Math.round(nextOut * 10) / 10,
    }));
  };

  const handleClearInOut = () => {
    onUpdateClip(activeClip.id, (clip) => ({
      ...clip,
      inPointSec: undefined,
      outPointSec: undefined,
    }));
  };

  const handleTrimToInOut = () => {
    if (
      activeClip.inPointSec === undefined ||
      activeClip.outPointSec === undefined ||
      activeClip.outPointSec <= activeClip.inPointSec + 1
    ) {
      return;
    }
    const inSec = activeClip.inPointSec;
    const outSec = activeClip.outPointSec;
    const result = trimSegmentsToInOut(activeClip.segments, inSec, outSec);
    commitClipEdit((clip) => ({
      ...clip,
      segments: result.segments,
      durationSec: result.totalDurationSec,
      sourceStartSec: clip.sourceStartSec + inSec,
      sourceEndSec: clip.sourceStartSec + inSec + result.totalDurationSec,
      words: normalizeClipWords(
        clip.words
          .filter((w) => w.end > inSec && w.start < outSec)
          .map((w) => ({
            ...w,
            start: Math.max(0, Math.round((w.start - inSec) * 100) / 100),
            end: Math.min(result.totalDurationSec, Math.round((w.end - inSec) * 100) / 100),
          })),
        result.totalDurationSec,
        { dropBeyondDuration: true }
      ),
      soundEffects: (clip.soundEffects ?? [])
        .filter((cue) => cue.timestampSec >= inSec - 0.05 && cue.timestampSec <= outSec + 0.05)
        .map((cue) => ({
          ...cue,
          timestampSec: Math.max(
            0,
            Math.min(result.totalDurationSec, Math.round((cue.timestampSec - inSec) * 100) / 100)
          ),
        })),
      textOverlays: (clip.textOverlays ?? [])
        .filter((ov) => ov.endSec > inSec && ov.startSec < outSec)
        .map((ov) => ({
          ...ov,
          startSec: Math.max(0, Math.round((ov.startSec - inSec) * 10) / 10),
          endSec: Math.min(result.totalDurationSec, Math.round((ov.endSec - inSec) * 10) / 10),
        })),
      inPointSec: undefined,
      outPointSec: undefined,
    }));
    setCurrentTime(0);
  };

  const handleAddMarker = () => {
    const existing = activeClip.markers ?? [];
    const markerTime = Math.round(currentTime * 10) / 10;
    commitClipEdit((clip) => ({
      ...clip,
      markers: [
        ...existing,
        {
          id: `mk-${Date.now().toString(36)}`,
          timeSec: markerTime,
          label: `Marker ${existing.length + 1}`,
          color: '#EA580C',
        },
      ],
    }));
  };

  const handleRemoveMarker = (markerId: string) => {
    commitClipEdit((clip) => ({
      ...clip,
      markers: (clip.markers ?? []).filter((m) => m.id !== markerId),
    }));
  };

  const handleAddTextOverlay = () => {
    const startSec = Math.round(Math.min(currentTime, Math.max(0, activeClip.durationSec - 1.5)) * 10) / 10;
    const endSec = Math.round(Math.min(activeClip.durationSec, startSec + 4) * 10) / 10;
    const nextOverlay: TextOverlay = {
      id: `txt-${Date.now().toString(36)}`,
      text: 'Key takeaway',
      startSec,
      endSec,
      positionY: 22,
      fontSize: 18,
      color: '#FFFFFF',
    };
    commitClipEdit((clip) => ({
      ...clip,
      textOverlays: [...(clip.textOverlays ?? []), nextOverlay],
    }));
    setInspectorTab('motion');
  };

  const handleUpdateTextOverlay = (
    overlayId: string,
    patch: Partial<TextOverlay>
  ) => {
    onUpdateClip(activeClip.id, (clip) => ({
      ...clip,
      textOverlays: (clip.textOverlays ?? []).map((ov) =>
        ov.id === overlayId ? { ...ov, ...patch } : ov
      ),
    }));
  };

  const handleDeleteTextOverlay = (overlayId: string) => {
    commitClipEdit((clip) => ({
      ...clip,
      textOverlays: (clip.textOverlays ?? []).filter((ov) => ov.id !== overlayId),
    }));
  };

  // Update Premiere Pro keyboard shortcut handler ref with latest closures
  shortcutHandlerRef.current = (e: KeyboardEvent) => {
    if (manualModalOpen) return;
    const target = e.target as HTMLElement | null;
    if (
      target &&
      (target.tagName === 'INPUT' ||
        target.tagName === 'TEXTAREA' ||
        target.tagName === 'SELECT' ||
        target.isContentEditable)
    ) {
      return;
    }

    const key = e.key.toLowerCase();
    const mod = e.metaKey || e.ctrlKey;

    if (mod && key === 'z') {
      e.preventDefault();
      if (e.shiftKey) handleRedo();
      else handleUndo();
      return;
    }
    if (mod && key === 'y') {
      e.preventDefault();
      handleRedo();
      return;
    }
    if (mod && key === 'k') {
      e.preventDefault();
      handleRazorCut(currentTime);
      return;
    }
    if (mod || e.altKey) return;

    if (e.key === 'Escape') {
      if (isFullscreen) {
        e.preventDefault();
        handleSetFullscreen(false);
        return;
      }
      if (isCropMode) {
        e.preventDefault();
        setIsCropMode(false);
        return;
      }
    }
    if (e.code === 'Space') {
      e.preventDefault();
      handleTogglePlay();
    } else if (key === 'f') {
      e.preventDefault();
      handleSetFullscreen(!isFullscreen);
    } else if (key === 'g') {
      e.preventDefault();
      setIsCropMode((prev) => {
        const next = !prev;
        if (next) setInspectorTab('motion');
        return next;
      });
    } else if (key === 'k') {
      setIsPlaying(false);
    } else if (key === 'j') {
      seekToTime(Math.max(0, currentTime - 2));
    } else if (key === 'l') {
      if (!isPlaying) {
        handleTogglePlay();
      } else {
        handleCycleSpeed();
      }
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      seekToTime(Math.max(0, currentTime - (e.shiftKey ? 2 : 0.5)));
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      seekToTime(Math.min(activeClip.durationSec, currentTime + (e.shiftKey ? 2 : 0.5)));
    } else if (key === 'v') {
      setActiveTool('select');
    } else if (key === 'c') {
      setActiveTool('razor');
    } else if (key === 'b') {
      setActiveTool('ripple');
    } else if (key === 'r') {
      setActiveTool('rate');
    } else if (key === 't') {
      setActiveTool('type');
      setInspectorTab('motion');
    } else if (key === 's') {
      setSnapEnabled((prev) => !prev);
    } else if (key === 'm') {
      handleAddMarker();
    } else if (key === 'i') {
      handleSetInPoint();
    } else if (key === 'o') {
      handleSetOutPoint();
    } else if ((e.key === 'Delete' || e.key === 'Backspace') && resolvedSelectedSegmentId) {
      if (activeClip.segments.length > 1) {
        e.preventDefault();
        handleRippleDeleteSegment(resolvedSelectedSegmentId);
      }
    }
  };

  const handleCommitWordEdit = (wordId: string) => {
    if (editingWordValue.trim()) {
      onUpdateClip(activeClip.id, (clip) => ({
        ...clip,
        words: updateClipWordText(clip.words, wordId, editingWordValue),
      }));
    }
    setEditingWordId(null);
  };

  const handleRunAutoCaptions = async (options?: {
    targetLanguage?: string;
    uploadedFile?: File;
    engineOverride?: CaptionEngineId;
  }) => {
    const targetClipId = activeClip.id;
    const lang = options?.targetLanguage || activeClip.captionLanguage || 'English';
    const uploadedFile = options?.uploadedFile;
    if (uploadedFile) {
      lastCaptionAudioFileRef.current = { clipId: targetClipId, file: uploadedFile };
    }
    const effectiveEngine = options?.engineOverride ?? captionEngine;
    setIsAutoCaptioning(true);
    setAutoCaptionError(null);
    setAutoCaptionStatus(null);
    setWhisperFallbackReady(false);
    setWhisperProgress(null);
    let stageTimer: number | null = null;
    let attachedVideoUrl: string | undefined;
    const isStillActiveClip = () => latestClipRef.current?.id === targetClipId;

    try {
      let audioBase64: string | undefined;
      let audioMimeType: string | undefined;
      let speechEnvelope: number[] | undefined;
      let envelopeFrameSec = 0.05;
      let keyframes: Array<{ timestampSec: number; dataUrl: string }> | undefined;
      let attachedThumbUrl: string | undefined;
      let effectiveDurationSec = activeClip.durationSec;
      let effectiveSourceStartSec = activeClip.sourceStartSec;
      let effectiveSourceEndSec = activeClip.sourceEndSec;

      if (effectiveEngine === 'whisper-local') {
        const remoteMediaUrl =
          !uploadedFile &&
          !activeClip.videoObjectUrl &&
          activeProject?.sourceUrl &&
          !activeClip.youtubeVideoId
            ? activeProject.sourceUrl
            : undefined;

        if (!uploadedFile && !activeClip.videoObjectUrl && !remoteMediaUrl) {
          throw new Error(
            'Browser Whisper needs a local video or audio file, or a direct remote media URL. Upload a file below for $0 local captions, or retry with Gemini AI.'
          );
        }

        const modelLabel = formatWhisperModelLabel(whisperModelSize);
        let pcm16k: Float32Array;
        const abortCtrl = new AbortController();
        whisperAbortRef.current = abortCtrl;

        if (uploadedFile) {
          const isVideo = uploadedFile.type.startsWith('video/');
          if (isVideo) {
            setCaptionStage('1/3 Preparing uploaded video...');
            attachedVideoUrl = URL.createObjectURL(uploadedFile);
            const scanned = await extractVideoKeyframes(uploadedFile, 2);
            attachedThumbUrl = scanned.thumbnailUrl || undefined;
          }
          setCaptionStage(`2/3 Decoding local audio for ${modelLabel}...`);
          setWhisperProgress({
            phase: 'extracting-audio',
            progressPercent: 8,
            backend: 'wasm',
            detail: 'Decoding uploaded audio to 16kHz mono PCM...',
          });
          const pcmTrack = await extractMonoPcmFromBlob(uploadedFile, {
            maxDurationSec: 180,
          });
          pcm16k = pcmTrack.pcm16k;
          effectiveDurationSec = Math.max(2, pcmTrack.durationSec);
          effectiveSourceStartSec = 0;
          effectiveSourceEndSec = effectiveDurationSec;
        } else if (activeClip.videoObjectUrl) {
          setCaptionStage(`1/2 Extracting clip audio slice for ${modelLabel}...`);
          setWhisperProgress({
            phase: 'extracting-audio',
            progressPercent: 8,
            backend: 'wasm',
            detail: 'Slicing & resampling clip audio to 16kHz mono PCM...',
          });
          const pcmTrack = await extractMonoPcmFromObjectUrl(activeClip.videoObjectUrl, {
            startSec: activeClip.sourceStartSec,
            endSec: activeClip.sourceEndSec,
            maxDurationSec: 180,
          });
          pcm16k = pcmTrack.pcm16k;
          effectiveDurationSec = Math.max(2, pcmTrack.durationSec);
          effectiveSourceStartSec = pcmTrack.slicedStartSec;
          effectiveSourceEndSec = pcmTrack.slicedEndSec;
        } else {
          setCaptionStage(`1/2 Extracting remote clip audio for ${modelLabel}...`);
          setWhisperProgress({
            phase: 'extracting-audio',
            progressPercent: 8,
            backend: 'wasm',
            detail: 'Extracting remote clip audio to 16kHz mono WAV...',
          });
          const pcmTrack = await extractMonoPcmFromUrl(remoteMediaUrl!, {
            startSec: activeClip.sourceStartSec,
            endSec: activeClip.sourceEndSec,
            maxDurationSec: 180,
            signal: abortCtrl.signal,
          });
          pcm16k = pcmTrack.pcm16k;
          effectiveDurationSec = Math.max(2, pcmTrack.durationSec);
          effectiveSourceStartSec = pcmTrack.slicedStartSec;
          effectiveSourceEndSec = pcmTrack.slicedEndSec;
        }

        setCaptionStage(`Running ${modelLabel} locally in browser...`);

        const localResult = await transcribePcmWithBrowserWhisper({
          pcm16k,
          durationSec: effectiveDurationSec,
          modelSize: whisperModelSize,
          language: lang,
          idPrefix: `${targetClipId}-wh-${Date.now()}`,
          signal: abortCtrl.signal,
          onProgress: (prog) => {
            if (isStillActiveClip()) {
              setWhisperProgress(prog);
            }
          },
        });

        if (!isStillActiveClip()) {
          if (attachedVideoUrl) {
            evictCachedAudioBuffer(attachedVideoUrl);
            URL.revokeObjectURL(attachedVideoUrl);
            attachedVideoUrl = undefined;
          }
          return;
        }

        const finalClipDuration = attachedVideoUrl
          ? effectiveDurationSec
          : activeClip.durationSec;
        const normalizedWords = normalizeClipWords(localResult.words, finalClipDuration);

        onUpdateClip(targetClipId, (clip) => ({
          ...clip,
          words: normalizedWords,
          autoCaptionsEnabled: true,
          captionLanguage: lang,
          captionSource: 'whisper-local',
          whisperModelUsed: localResult.modelSize,
          captionSyncOffsetSec: 0,
          ...(clip.autoSfxEnabled !== false
            ? {
                soundEffects: buildAutomatedSoundEffects(normalizedWords, finalClipDuration, {
                  intensity: clip.editIntensity,
                  enabled: true,
                }),
              }
            : {}),
          ...(attachedVideoUrl
            ? {
                videoObjectUrl: attachedVideoUrl,
                sourceStartSec: 0,
                sourceEndSec: effectiveDurationSec,
                durationSec: effectiveDurationSec,
                segments: [
                  {
                    id: `${clip.id}-seg-1`,
                    label: 'Segment 1',
                    startSec: 0,
                    endSec: effectiveDurationSec,
                    enabled: true,
                  },
                ],
              }
            : {}),
          ...(attachedThumbUrl ? { thumbnailUrl: attachedThumbUrl } : {}),
        }));
        seekToTime(normalizedWords[0]?.start ? normalizedWords[0].start + 0.05 : 0.25);

        setAutoCaptionStatus(
          `${formatWhisperModelLabel(localResult.modelSize)} (${
            localResult.backend === 'webgpu' ? 'WebGPU' : 'WASM'
          }) · ${normalizedWords.length} timed words in ${lang}.`
        );
        return;
      }

      if (uploadedFile) {
        const isVideo = uploadedFile.type.startsWith('video/');
        setCaptionStage('1/3 Scanning video frames...');
        if (isVideo) {
          attachedVideoUrl = URL.createObjectURL(uploadedFile);
          const scanned = await extractVideoKeyframes(uploadedFile, 3);
          keyframes = scanned.keyframes;
          attachedThumbUrl = scanned.thumbnailUrl || undefined;
        }
        setCaptionStage('2/3 Listening to spoken words in audio...');
        const extracted = await extractAudioTrackBase64(uploadedFile, {
          maxDurationSec: 90,
        });
        audioBase64 = extracted.audioBase64;
        audioMimeType = extracted.audioMimeType;
        speechEnvelope = extracted.speechEnvelope;
        envelopeFrameSec = extracted.envelopeFrameSec;
        effectiveDurationSec = Math.max(5, extracted.durationSec);
        effectiveSourceStartSec = 0;
        effectiveSourceEndSec = effectiveDurationSec;
        setCaptionStage('3/3 Transcribing audio & syncing captions...');
      } else if (activeClip.videoObjectUrl) {
        setCaptionStage('1/3 Scanning clip video...');
        setCaptionStage('2/3 Listening to clip audio track...');
        const extracted = await extractAudioFromObjectUrl(activeClip.videoObjectUrl, {
          startSec: activeClip.sourceStartSec,
          endSec: activeClip.sourceEndSec,
          maxDurationSec: 90,
        });
        audioBase64 = extracted.audioBase64;
        audioMimeType = extracted.audioMimeType;
        speechEnvelope = extracted.speechEnvelope;
        envelopeFrameSec = extracted.envelopeFrameSec;
        effectiveDurationSec = Math.max(5, extracted.durationSec);
        effectiveSourceStartSec = extracted.slicedStartSec;
        effectiveSourceEndSec = extracted.slicedEndSec;
        setCaptionStage('3/3 Transcribing spoken words into captions...');
      } else {
        setCaptionStage('1/3 Scanning video scene...');
        stageTimer = window.setTimeout(() => {
          setCaptionStage('2/3 Listening to spoken words in video...');
          stageTimer = window.setTimeout(() => {
            setCaptionStage('3/3 Generating word-synced captions...');
          }, 2200);
        }, 1200);
      }

      const existingTranscript = activeClip.words.map((w) => w.text).join(' ');
      const result = await generateAutoCaptionsWithAI({
        clipId: targetClipId,
        clipTitle: activeClip.title,
        sourceTitle: activeClip.sourceTitle,
        hookTitle: activeClip.hookTitle,
        sceneNotes: activeClip.sceneNotes,
        existingTranscript,
        durationSec: effectiveDurationSec,
        language: lang,
        youtubeVideoId: uploadedFile ? undefined : activeClip.youtubeVideoId,
        sourceStartSec: effectiveSourceStartSec,
        sourceEndSec: effectiveSourceEndSec,
        audioBase64,
        audioMimeType,
        keyframes,
      });

      if (!isStillActiveClip()) {
        if (attachedVideoUrl) {
          evictCachedAudioBuffer(attachedVideoUrl);
          URL.revokeObjectURL(attachedVideoUrl);
          attachedVideoUrl = undefined;
        }
        return;
      }

      // Automatically snap AI word timestamps onto the real decoded PCM audio waveform envelope
      const aligned =
        speechEnvelope && speechEnvelope.length >= 10
          ? autoAlignWordsToAudioEnvelope(
              result.words,
              speechEnvelope,
              effectiveDurationSec,
              envelopeFrameSec
            )
          : { words: result.words, appliedOffsetSec: 0, confidence: 0 };

      const finalClipDuration = attachedVideoUrl
        ? effectiveDurationSec
        : activeClip.durationSec;
      const normalizedAlignedWords = normalizeClipWords(aligned.words, finalClipDuration);

      onUpdateClip(targetClipId, (clip) => ({
        ...clip,
        words: normalizedAlignedWords,
        autoCaptionsEnabled: true,
        captionLanguage: result.language,
        captionSource: result.captionSource,
        whisperModelUsed: undefined,
        captionSyncOffsetSec: 0,
        ...(clip.autoSfxEnabled !== false
          ? {
              soundEffects: buildAutomatedSoundEffects(normalizedAlignedWords, finalClipDuration, {
                intensity: clip.editIntensity,
                enabled: true,
              }),
            }
          : {}),
        ...(attachedVideoUrl
          ? {
              videoObjectUrl: attachedVideoUrl,
              sourceStartSec: 0,
              sourceEndSec: effectiveDurationSec,
              durationSec: effectiveDurationSec,
              segments: [
                {
                  id: `${clip.id}-seg-1`,
                  label: 'Segment 1',
                  startSec: 0,
                  endSec: effectiveDurationSec,
                  enabled: true,
                },
              ],
            }
          : {}),
        ...(attachedThumbUrl ? { thumbnailUrl: attachedThumbUrl } : {}),
      }));
      seekToTime(
        normalizedAlignedWords[0]?.start ? normalizedAlignedWords[0].start + 0.05 : 0.25
      );

      const sourcePrefix =
        result.captionSource === 'audio-transcribed'
          ? 'Listened to video audio'
          : result.captionSource === 'youtube-audio-scanned'
            ? 'Scanned & listened to YouTube clip'
            : 'Generated from clip context';
      const syncNote =
        Math.abs(aligned.appliedOffsetSec) >= 0.08
          ? ` · Auto-aligned ${aligned.appliedOffsetSec > 0 ? '+' : ''}${aligned.appliedOffsetSec.toFixed(2)}s to audio`
          : '';
      setAutoCaptionStatus(
        `${sourcePrefix} · ${normalizedAlignedWords.length} timed words in ${result.language}${syncNote}.`
      );
    } catch (err: unknown) {
      if (attachedVideoUrl) {
        evictCachedAudioBuffer(attachedVideoUrl);
        URL.revokeObjectURL(attachedVideoUrl);
      }
      if (!isStillActiveClip()) {
        return;
      }
      if (err instanceof Error && err.name === 'AbortError') {
        setAutoCaptionStatus('Local Whisper transcription cancelled.');
      } else {
        if (effectiveEngine === 'whisper-local') {
          setWhisperFallbackReady(true);
        }
        setAutoCaptionError(
          err instanceof Error ? err.message : 'Unable to auto-generate captions right now.'
        );
      }
    } finally {
      if (stageTimer) window.clearTimeout(stageTimer);
      whisperAbortRef.current = null;
      if (isStillActiveClip()) {
        setWhisperProgress(null);
        setIsAutoCaptioning(false);
        setCaptionStage(null);
      }
    }
  };

  const handleDownloadSrt = () => {
    const syncedWords = applyCaptionSyncOffset(
      activeClip.words,
      captionSyncOffsetSec,
      activeClip.durationSec
    );
    const srt = generateSrtContent(syncedWords, 4);
    const blob = new Blob([srt], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${activeClip.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40)}.srt`;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    setExportNotice('Downloaded word-synced .SRT subtitle file.');
  };

  const handleExportBrief = () => {
    const syncedWords = applyCaptionSyncOffset(
      activeClip.words,
      captionSyncOffsetSec,
      activeClip.durationSec
    );
    const exportPayload = {
      id: activeClip.id,
      title: activeClip.title,
      hookTitle: activeClip.hookTitle,
      description: activeClip.description ?? '',
      tags: activeClip.tags,
      aspectRatio: activeClip.aspectRatio,
      framingLayout: activeClip.framingLayout,
      editIntensity: activeClip.editIntensity,
      captionStyle: activeClip.captionStyle,
      captionAnimation: resolveCaptionAnimationId(activeClip.captionAnimation),
      captionFontFamily: activeClip.captionFontFamily,
      captionPositionY: activeClip.captionPositionY,
      captionSyncOffsetSec,
      sourceRangeSec: [activeClip.sourceStartSec, activeClip.sourceEndSec],
      segments: activeClip.segments,
      markers: activeClip.markers ?? [],
      textOverlays: activeClip.textOverlays ?? [],
      soundEffects: activeClip.soundEffects ?? [],
      colorGrade,
      motion,
      crop: normalizedCrop,
      audioGainDb: activeClip.audioGainDb ?? 0,
      audioMuted: Boolean(activeClip.audioMuted),
      scores: activeClip.scores,
      totalScore: activeClip.totalScore,
      subtitles: syncedWords,
    };
    const blob = new Blob([JSON.stringify(exportPayload, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${activeClip.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40)}-project.json`;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    setExportNotice('Exported Premiere timeline, viral metadata & subtitle package (.json).');
  };

  const handleToggleGamingSplit = (enabled: boolean) => {
    commitClipEdit((c) => {
      const nextSplit = enabled
        ? createEnabledSplitScreenConfig(c.splitScreen)
        : { ...resolveClipSplitScreenConfig(c), enabled: false };
      return {
        ...c,
        framingLayout: enabled ? 'split-screen' : 'speaker-track',
        aspectRatio: enabled ? '9:16' : c.aspectRatio,
        splitScreen: nextSplit,
        ...(enabled && c.captionStyle === 'streamer-seam-pop'
          ? { captionPositionY: getSplitScreenSeamPercent(nextSplit), captionWindowSize: 1 }
          : {}),
      };
    });
    if (!enabled) {
      setIsSplitSetupOpen(false);
    }
  };

  const handleUpdateSplitScreen = (
    nextSplit: SplitScreenConfig,
    options?: { clearFallback?: boolean; snapSeamCaptions?: boolean }
  ) => {
    onUpdateClip(activeClip.id, (c) => ({
      ...c,
      framingLayout: nextSplit.enabled ? 'split-screen' : 'speaker-track',
      aspectRatio: nextSplit.enabled ? '9:16' : c.aspectRatio,
      splitScreen: nextSplit,
      splitScreenFallbackReason:
        options?.clearFallback !== false ? undefined : c.splitScreenFallbackReason,
      ...(nextSplit.enabled &&
      (options?.snapSeamCaptions || c.captionStyle === 'streamer-seam-pop')
        ? {
            captionStyle: 'streamer-seam-pop',
            captionPositionY: getSplitScreenSeamPercent(nextSplit),
            captionWindowSize: 1,
          }
        : {}),
    }));
  };

  const handleSnapCaptionsToSeam = (seamPercent: number) => {
    commitClipEdit((c) => ({
      ...c,
      autoCaptionsEnabled: true,
      captionStyle: 'streamer-seam-pop',
      captionFontFamily: undefined,
      captionWindowSize: 1,
      captionPositionY: seamPercent,
    }));
  };

  const handleExportVideo = async () => {
    if (isExportingVideo) return;
    const ctrl = new AbortController();
    exportAbortRef.current = ctrl;
    setIsExportingVideo(true);
    setExportVideoProgress(0);
    setExportNotice(null);
    try {
      const result = await exportClipToVideo(activeClip, {
        signal: ctrl.signal,
        onProgress: (pct) => setExportVideoProgress(pct),
      });
      const url = URL.createObjectURL(result.blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${activeClip.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40) || 'cutline-clip'}.${result.fileExtension}`;
      a.style.display = 'none';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.setTimeout(() => URL.revokeObjectURL(url), 1500);
      setExportNotice(`Exported rendered ${activeClip.aspectRatio} video (.${result.fileExtension.toUpperCase()}).`);
    } catch (err: unknown) {
      if (!(err instanceof Error && err.name === 'AbortError')) {
        setExportNotice(
          err instanceof Error ? err.message : 'Unable to export rendered video.'
        );
      }
    } finally {
      exportAbortRef.current = null;
      setIsExportingVideo(false);
      setExportVideoProgress(0);
    }
  };

  const handleGenerateViralMetadata = async () => {
    setIsGeneratingViralCopy(true);
    setViralCopyError(null);
    setExportNotice(null);
    try {
      const transcriptText = activeClip.words.map((w) => w.text).join(' ');
      const result = await generateSocialCopyWithAI({
        clipTitle: activeClip.title,
        sourceTitle: activeClip.sourceTitle,
        hookTitle: activeClip.hookTitle,
        transcriptText,
        platforms: ['youtube', 'tiktok', 'instagram'],
      });
      commitClipEdit((clip) => ({
        ...clip,
        description: result.description,
        tags: result.hashtags,
        viralSources: result.sources,
      }));
      setExportNotice(`Updated viral description & ${result.hashtags.length} trending tags.`);
    } catch (err: unknown) {
      setViralCopyError(
        err instanceof Error
          ? err.message
          : 'Unable to generate viral description and trending tags right now.'
      );
    } finally {
      setIsGeneratingViralCopy(false);
    }
  };

  const handleAddTagsFromDraft = () => {
    if (!tagDraft.trim()) return;
    const merged = normalizeHashtags([...activeClip.tags, tagDraft], 15);
    commitClipEdit((clip) => ({
      ...clip,
      tags: merged,
    }));
    setTagDraft('');
  };

  const handleRemoveTag = (tagToRemove: string) => {
    commitClipEdit((clip) => ({
      ...clip,
      tags: clip.tags.filter((t) => t !== tagToRemove),
    }));
  };

  const handleCopyViralPost = async () => {
    const text = formatFullSocialPost(activeClip.description ?? '', activeClip.tags);
    try {
      await navigator.clipboard.writeText(text);
      setCopiedViralPost(true);
      setExportNotice('Copied viral description and trending hashtags to clipboard.');
      if (copiedTimerRef.current) window.clearTimeout(copiedTimerRef.current);
      copiedTimerRef.current = window.setTimeout(() => setCopiedViralPost(false), 2200);
    } catch {
      setExportNotice('Copy unavailable in this browser context — select and copy from the field above.');
    }
  };

  const handleTrimDurationChange = (nextDuration: number) => {
    const maxBound = Math.max(60, Math.ceil(activeClip.durationSec));
    const clamped = clampTrimRange(0, nextDuration, maxBound, 5);
    onUpdateClip(activeClip.id, (clip) => ({
      ...clip,
      durationSec: clamped.endSec,
      sourceEndSec: clip.sourceStartSec + clamped.endSec,
      words: normalizeClipWords(clip.words, clamped.endSec, {
        dropBeyondDuration: true,
      }),
      soundEffects: (clip.soundEffects ?? []).filter(
        (cue) => cue.timestampSec <= clamped.endSec + 0.05
      ),
      textOverlays: (clip.textOverlays ?? [])
        .filter((ov) => ov.startSec < clamped.endSec)
        .map((ov) => ({
          ...ov,
          endSec: Math.min(clamped.endSec, ov.endSec),
        })),
      segments: [
        {
          id: `${clip.id}-seg-1`,
          label: 'Segment 1',
          startSec: 0,
          endSec: clamped.endSec,
          enabled: true,
        },
      ],
    }));
    if (currentTime > clamped.endSec) {
      setCurrentTime(0);
    }
  };

  // Compute subtle punch-in zoom transform + Premiere Motion & Lumetri filter
  const intensityPunchBoost =
    activeClip.editIntensity === 'Max'
      ? 0.08
      : activeClip.editIntensity === 'Bold'
        ? 0.05
        : activeClip.editIntensity === 'Subtle'
          ? 0.025
          : 0;
  const beatPulse = isPlaying ? Math.sin(currentTime * 1.4) * intensityPunchBoost : 0;
  const computedScale = Math.max(1, activeClip.zoomLevel + Math.max(0, beatPulse));
  const lumetriFilter = buildLumetriCssFilter(colorGrade);
  const mediaTransform = `translateX(${activeClip.cropOffsetX}%) translateY(${motion.positionY}%) scale(${computedScale}) rotate(${motion.rotation}deg) scaleX(${motion.flipHorizontal ? -1 : 1})`;
  const studioCropRender = computeCropRender(normalizedCrop, { editing: isCropMode });
  const studioCropPrefix =
    studioCropRender.zoomScale !== 1 ||
    studioCropRender.translateXPct !== 0 ||
    studioCropRender.translateYPct !== 0
      ? `translate(${studioCropRender.translateXPct}%, ${studioCropRender.translateYPct}%) scale(${studioCropRender.zoomScale}) `
      : '';
  const studioCombinedTransform = `${studioCropPrefix}${mediaTransform}`;
  const activeTextOverlays = textOverlays.filter(
    (ov) => currentTime >= ov.startSec && currentTime <= ov.endSec
  );

  const handleUpdateCropLive = (nextCrop: CropRect) => {
    onUpdateClip(activeClip.id, (c) => ({
      ...c,
      crop: normalizeCropRect(nextCrop),
    }));
  };

  const handleCommitCrop = (nextCrop: CropRect) => {
    commitClipEdit((c) => ({
      ...c,
      crop: normalizeCropRect(nextCrop),
    }));
  };

  const handleResetCrop = () => {
    commitClipEdit((c) => ({
      ...c,
      crop: { ...DEFAULT_CROP_RECT },
    }));
  };

  const handleToggleCropMode = () => {
    setIsCropMode((prev) => {
      const next = !prev;
      if (next) setInspectorTab('motion');
      return next;
    });
  };

  const previewAspectClass =
    activeClip.aspectRatio === '9:16'
      ? 'aspect-[9/16] w-[212px] sm:w-[228px]'
      : activeClip.aspectRatio === '1:1'
        ? 'aspect-square w-[284px] sm:w-[304px]'
        : 'aspect-video w-full max-w-[420px]';

  return (
    <div className="flex flex-col xl:flex-row min-h-[calc(100vh-56px)] xl:h-[calc(100vh-56px)] xl:overflow-hidden bg-[#FAF9F7]">
      {/* Left Rail: Ranked Clips + Virality Breakdown */}
      <aside className="w-full xl:w-[268px] shrink-0 xl:min-h-0 border-b xl:border-b-0 xl:border-r border-[#E6E3DD] bg-white flex flex-col">
        <div className="flex items-center justify-between px-4 py-3 border-b border-[#EFECE7]">
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-semibold text-[#141413]">Clips</h2>
            <span className="font-mono text-xs tabular-nums text-[#8C877F]">
              {clips.length}
            </span>
          </div>
          <div role="group" aria-label="Sort clips" className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setSortBy('score')}
              aria-pressed={sortBy === 'score'}
              className={`rounded px-2 py-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
                sortBy === 'score'
                  ? 'bg-[#F4F2EE] text-[#141413]'
                  : 'text-[#8C877F] hover:text-[#141413]'
              }`}
            >
              Top score
            </button>
            <button
              type="button"
              onClick={() => setSortBy('order')}
              aria-pressed={sortBy === 'order'}
              className={`rounded px-2 py-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
                sortBy === 'order'
                  ? 'bg-[#F4F2EE] text-[#141413]'
                  : 'text-[#8C877F] hover:text-[#141413]'
              }`}
            >
              Timeline
            </button>
          </div>
        </div>

        {activeProject && (
          <div className="px-2.5 pt-2.5 pb-1">
            <button
              type="button"
              onClick={() => setManualModalOpen(true)}
              className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-dashed border-[#C9C4BA] bg-[#FAF9F7] px-3 py-1.5 text-xs font-medium text-[#141413] hover:border-[#141413] hover:bg-white transition-colors whitespace-nowrap"
            >
              <Clock className="h-3.5 w-3.5 text-[#EA580C]" aria-hidden="true" />
              <span>Add manual timing clip</span>
            </button>
          </div>
        )}

        <div className="flex xl:flex-col overflow-x-auto xl:overflow-y-auto gap-1.5 p-2.5 xl:flex-1 xl:min-h-0">
          {sortedClips.map((clip, idx) => {
            const isSelected = clip.id === activeClip.id;
            return (
              <div
                key={clip.id}
                className={`group relative flex items-start rounded-lg transition-colors shrink-0 w-[236px] xl:w-full ${
                  isSelected
                    ? 'bg-[#F4F2EE] ring-1 ring-[#141413]/15'
                    : 'hover:bg-[#FAF9F7]'
                }`}
              >
                <button
                  type="button"
                  onClick={() => onSelectClip(clip.id)}
                  aria-current={isSelected ? 'true' : undefined}
                  className="flex flex-1 min-w-0 items-start gap-2.5 p-2 pr-8 text-left"
                >
                  <img
                    src={clip.thumbnailUrl}
                    alt={clip.title}
                    loading="lazy"
                    decoding="async"
                    referrerPolicy="no-referrer"
                    className="h-12 w-9 shrink-0 rounded object-cover bg-[#1D1C1A]"
                  />
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex items-center justify-between gap-2 text-[11px] text-[#6B6862] tabular-nums">
                      <span className="font-medium text-[#141413]">Clip {idx + 1}</span>
                      <span>
                        <strong className="font-mono text-[#141413]">{clip.totalScore}</strong>/100 ·{' '}
                        {formatTimecode(clip.durationSec)}
                      </span>
                    </div>
                    <p className="text-xs font-medium leading-snug text-[#141413] line-clamp-2">
                      {clip.title}
                    </p>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => onDeleteClip(clip.id)}
                  aria-label={`Delete clip ${clip.title}`}
                  title="Delete clip"
                  className="absolute right-1.5 bottom-1.5 inline-flex h-6 w-6 items-center justify-center rounded-md text-[#8C877F] opacity-75 hover:opacity-100 hover:bg-[#FEF2F2] hover:text-[#B91C1C] transition-colors"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            );
          })}
        </div>

        {/* Active Clip Virality Breakdown */}
        <div className="mt-auto border-t border-[#EFECE7] p-3.5 space-y-2.5">
          <div className="flex items-baseline justify-between">
            <span className="text-xs font-medium text-[#6B6862]">Clip score</span>
            <span className="font-mono text-base font-bold tabular-nums text-[#141413]">
              {activeClip.totalScore}
              <span className="text-xs font-normal text-[#8C877F]">/100</span>
            </span>
          </div>

          <div className="space-y-1.5">
            {(
              [
                ['Hook', activeClip.scores.hook],
                ['Engagement', activeClip.scores.engagement],
                ['Value', activeClip.scores.value],
                ['Shareability', activeClip.scores.shareability],
              ] as const
            ).map(([label, val]) => (
              <div key={label} className="space-y-0.5">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-[#6B6862]">{label}</span>
                  <span className="font-mono font-medium tabular-nums text-[#141413]">
                    {val}/25
                  </span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#EFECE7]">
                  <div
                    className="h-full rounded-full bg-[#141413] transition-[width] duration-200"
                    style={{ width: `${(val / 25) * 100}%` }}
                  />
                </div>
              </div>
            ))}
          </div>

          <p className="text-[11px] leading-snug text-[#6B6862] pt-0.5 line-clamp-2">
            {activeClip.sceneNotes}
          </p>
        </div>
      </aside>

      {/* Center Stage: Preview Player + Timeline */}
      <section className="flex-1 min-w-0 xl:min-h-0 xl:overflow-y-auto flex flex-col justify-between p-4 sm:px-6 sm:py-4 gap-3.5">
        {/* Stage Header */}
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="min-w-[180px] flex-1">
            <p className="text-[11px] text-[#6B6862] truncate tabular-nums">
              {activeClip.sourceTitle}
              {activeClip.youtubeVideoId && (
                <>
                  {' · '}YouTube {formatTimecode(activeClip.sourceStartSec)}–
                  {formatTimecode(activeClip.sourceEndSec)}
                </>
              )}
            </p>
            <h1 className="text-sm sm:text-base font-semibold text-[#141413] truncate">
              {activeClip.title}
            </h1>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-1.5 max-w-full">
            <button
              type="button"
              data-testid="studio-gaming-split-btn"
              onClick={() => handleToggleGamingSplit(!splitActive)}
              aria-pressed={splitActive}
              title="Gaming Split-Screen (Facecam Top + Gameplay Bottom)"
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                splitActive
                  ? 'border-[#141413] bg-[#141413] text-white'
                  : 'border-[#E6E3DD] bg-white text-[#141413] hover:bg-[#F4F2EE]'
              }`}
            >
              <Columns2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Gaming Split</span>
            </button>

            {splitActive && (
              <button
                type="button"
                data-testid="studio-open-split-setup-btn"
                onClick={() => setIsSplitSetupOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#EA580C]/40 bg-[#FFF7ED] px-2.5 py-1.5 text-xs font-medium text-[#9A3412] hover:bg-[#FFEDD5] transition-colors whitespace-nowrap"
              >
                <Sliders className="h-3.5 w-3.5 text-[#EA580C]" aria-hidden="true" />
                <span>Split Setup</span>
              </button>
            )}

            <button
              type="button"
              onClick={handleToggleCropMode}
              aria-pressed={isCropMode}
              title="Interactive crop tool (G)"
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                isCropMode
                  ? 'border-[#EA580C] bg-[#EA580C] text-white'
                  : isCropActive(normalizedCrop)
                    ? 'border-[#141413] bg-[#F4F2EE] text-[#141413]'
                    : 'border-[#E6E3DD] bg-white text-[#141413] hover:bg-[#F4F2EE]'
              }`}
            >
              {isCropMode ? (
                <Check className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <Crop className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>{isCropMode ? 'Done crop' : 'Crop'}</span>
            </button>

            <button
              type="button"
              onClick={() => setShowSafeArea((prev) => !prev)}
              aria-pressed={showSafeArea}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                showSafeArea
                  ? 'border-[#141413] bg-[#141413] text-white'
                  : 'border-[#E6E3DD] bg-white text-[#141413] hover:bg-[#F4F2EE]'
              }`}
            >
              {showSafeArea ? (
                <Eye className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>Safe area</span>
            </button>

            <button
              type="button"
              onClick={() => onOpenScheduleModal(activeClip.id)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#EA580C] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#D24B08] transition-colors whitespace-nowrap"
            >
              <CalendarPlus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Schedule clip</span>
            </button>

            <button
              type="button"
              onClick={() => onDeleteClip(activeClip.id)}
              aria-label="Delete active clip"
              title="Delete clip"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#E6E3DD] bg-white text-[#6B6862] hover:border-[#DC2626]/40 hover:bg-[#FEF2F2] hover:text-[#B91C1C] transition-colors shrink-0"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Interactive Video / Scene Preview Frame */}
        <div className="flex-1 flex flex-col items-center justify-center py-1">
          <div
            data-testid="studio-preview-stage"
            className={`relative overflow-hidden rounded-2xl bg-[#141413] shadow-[0_12px_32px_rgba(20,20,19,0.14)] ring-1 ring-black/10 transition-[width,aspect-ratio] duration-200 ${previewAspectClass}`}
          >
            {/* Video, YouTube Clip Embed, or Studio Frame Layer with Live Crop + Lumetri + Motion */}
            <div
              data-testid="studio-preview-media"
              className="absolute inset-0 h-full w-full"
              style={{
                filter: lumetriFilter,
                opacity: motion.opacity / 100,
                clipPath: studioCropRender.clipPath,
              }}
            >
              {activeClip.videoHidden ? (
                <div className="flex h-full w-full flex-col items-center justify-center bg-[#141413] text-center px-4">
                  <EyeOff className="h-5 w-5 text-[#6B6862] mb-1.5" aria-hidden="true" />
                  <span className="font-mono text-[11px] text-[#8C877F]">
                    Video track V1 hidden
                  </span>
                </div>
              ) : splitActive && !isFullscreen ? (
                <SplitScreenPreview
                  config={splitConfig}
                  aspectRatio={activeClip.aspectRatio}
                  videoObjectUrl={activeClip.videoObjectUrl}
                  youtubeVideoId={activeClip.youtubeVideoId}
                  thumbnailUrl={activeClip.thumbnailUrl}
                  title={activeClip.title}
                  isPlaying={isPlaying}
                  currentTime={currentTime}
                  sourceStartSec={activeClip.sourceStartSec}
                  sourceEndSec={activeClip.sourceEndSec}
                  playbackRate={playbackRate}
                  audioMuted={Boolean(activeClip.audioMuted)}
                  audioGainDb={activeClip.audioGainDb ?? 0}
                  forceMuted={isFullscreen}
                  flipHorizontal={motion.flipHorizontal}
                  ytPlayStartSec={ytPlayStartSec}
                  primaryVideoRef={videoRef}
                  primaryYtIframeRef={ytIframeRef}
                  onPrimaryYtLoad={() => {
                    const sendHandshake = () => {
                      const win = ytIframeRef.current?.contentWindow;
                      if (!win) return;
                      win.postMessage(
                        JSON.stringify({ event: 'listening', id: 1, channel: 'widget' }),
                        'https://www.youtube.com'
                      );
                      win.postMessage(
                        JSON.stringify({
                          event: 'command',
                          func: 'addEventListener',
                          args: ['onStateChange'],
                        }),
                        'https://www.youtube.com'
                      );
                    };
                    sendHandshake();
                    if (ytHandshakeTimerRef.current !== null) {
                      window.clearTimeout(ytHandshakeTimerRef.current);
                    }
                    ytHandshakeTimerRef.current = window.setTimeout(sendHandshake, 450);
                  }}
                  testId="studio-split-screen-preview"
                />
              ) : activeClip.videoObjectUrl && !isFullscreen ? (
                <video
                  ref={videoRef}
                  src={activeClip.videoObjectUrl}
                  playsInline
                  muted={Boolean(activeClip.audioMuted)}
                  className="h-full w-full object-cover"
                  style={{
                    transform: studioCombinedTransform,
                    transition: 'transform 180ms cubic-bezier(0.16, 1, 0.3, 1)',
                  }}
                />
              ) : activeClip.youtubeVideoId && isPlaying && !isFullscreen ? (
                <div className="relative h-full w-full overflow-hidden bg-black">
                  <img
                    src={activeClip.thumbnailUrl}
                    alt={activeClip.title}
                    referrerPolicy="no-referrer"
                    className="absolute inset-0 h-full w-full object-cover"
                    style={{
                      transform: studioCombinedTransform,
                    }}
                  />
                  <iframe
                    ref={ytIframeRef}
                    key={`${activeClip.id}-${ytPlayStartSec}`}
                    title={activeClip.title}
                    onLoad={() => {
                      const sendHandshake = () => {
                        const win = ytIframeRef.current?.contentWindow;
                        if (!win) return;
                        win.postMessage(
                          JSON.stringify({ event: 'listening', id: 1, channel: 'widget' }),
                          'https://www.youtube.com'
                        );
                        win.postMessage(
                          JSON.stringify({
                            event: 'command',
                            func: 'addEventListener',
                            args: ['onStateChange'],
                          }),
                          'https://www.youtube.com'
                        );
                      };
                      sendHandshake();
                      if (ytHandshakeTimerRef.current !== null) {
                        window.clearTimeout(ytHandshakeTimerRef.current);
                      }
                      ytHandshakeTimerRef.current = window.setTimeout(sendHandshake, 450);
                    }}
                    src={`https://www.youtube.com/embed/${activeClip.youtubeVideoId}?start=${ytPlayStartSec}&end=${Math.ceil(
                      activeClip.sourceEndSec
                    )}&autoplay=1&controls=0&modestbranding=1&rel=0&playsinline=1&enablejsapi=1&origin=${encodeURIComponent(
                      window.location.origin
                    )}&mute=${activeClip.audioMuted ? 1 : 0}`}
                    allow="autoplay; encrypted-media; picture-in-picture"
                    className={`pointer-events-none absolute top-1/2 left-1/2 max-w-none border-0 ${
                      activeClip.aspectRatio === '16:9'
                        ? 'h-full w-full'
                        : 'h-full aspect-video'
                    }`}
                    style={{
                      transform: `translate(-50%, -50%) ${studioCombinedTransform}`,
                    }}
                  />
                </div>
              ) : (
                <img
                  src={activeClip.thumbnailUrl}
                  alt={activeClip.title}
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-cover"
                  style={{
                    transform: studioCombinedTransform,
                    transition: 'transform 220ms cubic-bezier(0.16, 1, 0.3, 1)',
                  }}
                />
              )}
            </div>

            {/* Live Lumetri Vignette */}
            {colorGrade.vignette > 0 && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0"
                style={{
                  background: `radial-gradient(circle, transparent 42%, rgba(0,0,0,${(
                    (colorGrade.vignette / 100) *
                    0.85
                  ).toFixed(2)}) 100%)`,
                }}
              />
            )}

            {/* Contrast Scrim for Captions */}
            <div
              className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/75 via-transparent to-black/35"
              aria-hidden="true"
            />

            {/* Opening Hook Banner (first 4 seconds or while paused at 0) */}
            {activeClip.showHookBanner && currentTime <= 4.5 && (
              <div className="pointer-events-none absolute inset-x-4 top-6 flex justify-center">
                <div className="max-w-[92%] rounded-lg bg-white/95 px-3 py-1.5 text-center shadow-sm">
                  <p className="font-[var(--font-display)] text-xs font-bold leading-tight text-[#141413]">
                    {activeClip.hookTitle}
                  </p>
                </div>
              </div>
            )}

            {/* Essential Graphics Custom Text Overlays */}
            {activeTextOverlays.map((ov) => (
              <div
                key={ov.id}
                data-testid="custom-text-overlay"
                className="pointer-events-none absolute inset-x-3 flex justify-center text-center"
                style={{ top: `${ov.positionY}%`, transform: 'translateY(-50%)' }}
              >
                <span
                  className="rounded-md bg-black/55 px-2.5 py-1 font-[var(--font-display)] font-bold leading-tight shadow-sm"
                  style={{
                    color: ov.color,
                    fontSize: `${ov.fontSize}px`,
                  }}
                >
                  {ov.text}
                </span>
              </div>
            ))}

            {/* Word-by-Word Live Captions */}
            {activeClip.autoCaptionsEnabled !== false && activeWindow.words.length > 0 && (
              <CaptionPreviewOverlay
                words={activeWindow.words}
                activeWordId={activeWindow.activeWordId}
                styleId={activeClip.captionStyle}
                animationId={activeClip.captionAnimation}
                animationPreviewNonce={captionAnimPreviewNonce}
                customFontFamily={activeClip.captionFontFamily}
                positionY={activeClip.captionPositionY}
                mode="preview"
                splitScreen={splitConfig}
                isSplitScreen={splitActive}
                testId="live-caption-overlay"
              />
            )}

            {/* Live Sound Effect Trigger Indicator */}
            {activeSfxFlash && (
              <div
                key={activeSfxFlash.key}
                data-testid="live-sfx-flash"
                style={{ backgroundColor: activeSfxFlash.accentHex }}
                className="pointer-events-none absolute top-3 right-3 z-20 inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-white shadow-md animate-pulse"
              >
                <Volume2 className="h-3 w-3" aria-hidden="true" />
                <span>{activeSfxFlash.label}</span>
              </div>
            )}

            {/* Platform Safe-Area Guide */}
            {showSafeArea && activeClip.aspectRatio === '9:16' && !isCropMode && (
              <div
                className="pointer-events-none absolute inset-0 border-[1px] border-dashed border-white/25"
                aria-hidden="true"
              >
                <div className="absolute right-2.5 bottom-20 flex flex-col gap-2.5 opacity-45">
                  <div className="h-6 w-6 rounded-full border border-white/70" />
                  <div className="h-6 w-6 rounded-full border border-white/70" />
                  <div className="h-6 w-6 rounded-full border border-white/70" />
                </div>
                <div className="absolute inset-x-3 bottom-3 h-10 rounded border border-dashed border-white/40 flex items-center justify-center">
                  <span className="font-mono text-[9px] text-white/70">
                    Platform UI safe zone
                  </span>
                </div>
              </div>
            )}

            {/* Interactive Drag-Handle Crop Overlay */}
            {isCropMode && !isFullscreen && (
              <CropOverlay
                crop={normalizedCrop}
                onChange={handleUpdateCropLive}
                onCommit={handleCommitCrop}
              />
            )}
          </div>

          {/* Inline Crop Action Bar while Crop Mode is active */}
          {isCropMode && (
            <div className="mt-2.5 flex flex-wrap items-center justify-center gap-2 rounded-lg border border-[#EA580C]/30 bg-[#FFF7ED] px-3 py-1.5 text-xs">
              <span className="font-mono text-[11px] font-medium text-[#9A3412] tabular-nums">
                Drag handles · {formatCropSummary(normalizedCrop)}
              </span>
              <button
                type="button"
                aria-pressed={Boolean(normalizedCrop.zoomToFill)}
                onClick={() =>
                  handleCommitCrop({
                    ...normalizedCrop,
                    zoomToFill: !normalizedCrop.zoomToFill,
                  })
                }
                className={`rounded px-2 py-0.5 text-[11px] font-medium border transition-colors ${
                  normalizedCrop.zoomToFill
                    ? 'border-[#141413] bg-[#141413] text-white'
                    : 'border-[#E6E3DD] bg-white text-[#141413] hover:bg-[#FAF9F7]'
                }`}
              >
                Zoom to fill
              </button>
              <button
                type="button"
                onClick={handleResetCrop}
                className="rounded px-2 py-0.5 text-[11px] font-medium text-[#6B6862] hover:text-[#141413]"
              >
                Reset
              </button>
              <button
                type="button"
                onClick={() => setIsCropMode(false)}
                className="rounded bg-[#EA580C] px-2.5 py-0.5 text-[11px] font-medium text-white hover:bg-[#D24B08]"
              >
                Done
              </button>
            </div>
          )}

          {/* Gaming Split-Screen Quick Bar (Auto-Detect, 4 Corners, Edit Crop Boxes & YouTube note) */}
          {splitActive && !isFullscreen && (
            <StudioSplitQuickBar
              clip={activeClip}
              project={activeProject}
              config={splitConfig}
              onApplySplitConfig={handleUpdateSplitScreen}
              onOpenCropSetup={() => setIsSplitSetupOpen(true)}
            />
          )}

          {/* Playback Controls Bar */}
          <div className="mt-3 flex items-center gap-3 rounded-xl border border-[#E6E3DD] bg-white px-4 py-2">
            <button
              type="button"
              onClick={handleCycleSpeed}
              aria-label={`Playback speed ${playbackRate}x`}
              className="font-mono text-xs font-medium text-[#6B6862] hover:text-[#141413] w-10 text-left tabular-nums"
            >
              {playbackRate}×
            </button>

            <button
              type="button"
              onClick={() => seekToTime(0)}
              aria-label="Restart clip"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[#6B6862] hover:bg-[#F4F2EE] hover:text-[#141413]"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={handleTogglePlay}
              aria-label={isPlaying ? 'Pause clip preview' : 'Play clip preview'}
              className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-[#141413] text-white hover:bg-[#2B2A28] transition-colors"
            >
              {isPlaying ? (
                <Pause className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Play className="h-4 w-4 translate-x-[1px]" aria-hidden="true" />
              )}
            </button>

            <div className="font-mono text-xs tabular-nums text-[#141413] min-w-[110px] text-right">
              {formatTimecode(currentTime, true)}{' '}
              <span className="text-[#8C877F]">
                / {formatTimecode(activeClip.durationSec, true)}
              </span>
            </div>

            <div className="h-4 w-px bg-[#E6E3DD]" aria-hidden="true" />

            <button
              type="button"
              onClick={() => handleSetFullscreen(true)}
              aria-label="Open fullscreen clip review"
              title="Fullscreen review (F)"
              className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-[#141413] hover:bg-[#F4F2EE] transition-colors whitespace-nowrap"
            >
              <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Fullscreen</span>
            </button>
          </div>
        </div>

        {/* Bottom Timeline Deck: Sequence Timeline | Word-Sync Timeline */}
        <div ref={timelineDeckRef} className="bg-white">
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E6E3DD] bg-[#F7F5F1] px-3 py-1.5">
            <div
              role="tablist"
              aria-label="Timeline mode"
              className="inline-flex items-center rounded-lg border border-[#E6E3DD] bg-white p-0.5"
            >
              <button
                type="button"
                role="tab"
                data-testid="timeline-tab-sequence"
                aria-selected={timelineMode === 'sequence'}
                onClick={() => setTimelineMode('sequence')}
                className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors ${
                  timelineMode === 'sequence'
                    ? 'bg-[#141413] text-white'
                    : 'text-[#6B6862] hover:text-[#141413]'
                }`}
              >
                Sequence Timeline
              </button>
              <button
                type="button"
                role="tab"
                data-testid="timeline-tab-word-sync"
                aria-selected={timelineMode === 'word-sync'}
                onClick={() => setTimelineMode('word-sync')}
                className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors ${
                  timelineMode === 'word-sync'
                    ? 'bg-[#141413] text-white'
                    : 'text-[#6B6862] hover:text-[#141413]'
                }`}
              >
                <AudioWaveform className="h-3 w-3" aria-hidden="true" />
                <span>Word-Sync Timeline</span>
              </button>
            </div>
            <span className="text-[11px] text-[#6B6862] hidden sm:inline">
              {timelineMode === 'word-sync'
                ? 'Drag word blocks or handles to fine-tune highlight timing · Double-click to play'
                : 'Cut, trim, ripple, or switch to Word-Sync to fine-tune caption highlights'}
            </span>
          </div>

          {timelineMode === 'word-sync' ? (
            <WordSyncTimeline
              clip={activeClip}
              currentTime={currentTime}
              activeWordId={activeWindow.activeWordId}
              captionSyncOffsetSec={captionSyncOffsetSec}
              canUndo={undoStack.length > 0}
              canRedo={redoStack.length > 0}
              onSeek={seekToTime}
              onUndo={handleUndo}
              onRedo={handleRedo}
              onWordEditStart={pushUndoSnapshot}
              onUpdateWordsLive={handleUpdateWordsLive}
              onCommitWords={handleCommitWords}
              onBakeSyncOffset={handleBakeSyncOffset}
            />
          ) : (
            <PremiereTimeline
              clip={activeClip}
              currentTime={currentTime}
              activeTool={activeTool}
              selectedSegmentId={resolvedSelectedSegmentId}
              snapEnabled={snapEnabled}
              canUndo={undoStack.length > 0}
              canRedo={redoStack.length > 0}
              onSelectTool={setActiveTool}
              onSelectSegment={setSelectedSegmentId}
              onSeek={seekToTime}
              onToggleSnap={() => setSnapEnabled((prev) => !prev)}
              onUndo={handleUndo}
              onRedo={handleRedo}
              onRazorCut={handleRazorCut}
              onTrimStart={pushUndoSnapshot}
              onTrimEdge={handleTrimEdge}
              onRippleDeleteSegment={handleRippleDeleteSegment}
              onDuplicateSegment={handleDuplicateSegment}
              onToggleSegmentEnabled={handleToggleSegment}
              onCycleSegmentSpeed={handleCycleSegmentSpeed}
              onSetInPoint={handleSetInPoint}
              onSetOutPoint={handleSetOutPoint}
              onClearInOut={handleClearInOut}
              onTrimToInOut={handleTrimToInOut}
              onAddMarker={handleAddMarker}
              onRemoveMarker={handleRemoveMarker}
              onToggleVideoTrack={() =>
                commitClipEdit((c) => ({ ...c, videoHidden: !c.videoHidden }))
              }
              onToggleCaptionTrack={() =>
                commitClipEdit((c) => ({
                  ...c,
                  autoCaptionsEnabled: c.autoCaptionsEnabled === false,
                }))
              }
              onToggleAudioMute={() =>
                commitClipEdit((c) => ({ ...c, audioMuted: !c.audioMuted }))
              }
              onOpenTextTool={() => setInspectorTab('motion')}
            />
          )}
        </div>
      </section>

      {/* Right Inspector: Captions / SFX / Motion / Color / Effects / Export */}
      <aside className="w-full xl:w-[348px] shrink-0 xl:min-h-0 border-t xl:border-t-0 xl:border-l border-[#E6E3DD] bg-white flex flex-col">
        <div
          role="tablist"
          aria-label="Studio inspector tabs"
          className="grid grid-cols-6 border-b border-[#EFECE7] px-1 pt-2 gap-0.5"
        >
          {(
            [
              ['captions', 'Captions', 'Captions', Subtitles],
              ['sfx', 'SFX', 'Sound Effects', Volume2],
              ['motion', 'Motion', 'Motion', Sliders],
              ['color', 'Color', 'Color', Palette],
              ['effects', 'Effects', 'Effects', Sparkles],
              ['publish', 'Export', 'Export', Download],
            ] as const
          ).map(([id, label, ariaLabel, Icon]) => {
            const active = inspectorTab === id;
            const sfxCount = id === 'sfx' ? (activeClip.soundEffects?.length ?? 0) : 0;
            return (
              <button
                key={id}
                role="tab"
                type="button"
                data-testid={`inspector-tab-${id}`}
                aria-label={ariaLabel}
                aria-selected={active}
                title={ariaLabel}
                onClick={() => setInspectorTab(id)}
                className={`relative flex flex-col items-center justify-center gap-1 border-b-2 pb-2 pt-1.5 text-[10.5px] font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'border-[#141413] text-[#141413]'
                    : 'border-transparent text-[#6B6862] hover:text-[#141413]'
                }`}
              >
                <span className="relative">
                  <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  {sfxCount > 0 && (
                    <span className="absolute -top-1.5 -right-2.5 flex h-3.5 min-w-[14px] items-center justify-center rounded-full bg-[#EA580C] px-0.5 font-mono text-[8px] font-bold text-white">
                      {sfxCount}
                    </span>
                  )}
                </span>
                <span>{label}</span>
              </button>
            );
          })}
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-6">
          {inspectorTab === 'sfx' && (
            <SoundEffectsPanel
              clip={activeClip}
              currentTime={currentTime}
              activeWordId={activeWindow.activeWordId}
              captionSyncOffsetSec={captionSyncOffsetSec}
              onSeek={seekToTime}
              onCommitSoundEffects={handleCommitSoundEffects}
              onToggleAutoSfx={handleToggleAutoSfx}
              onChangeAutoSfxIntensity={handleChangeAutoSfxIntensity}
              onTriggerFlash={triggerSfxVisualFlash}
            />
          )}

          {inspectorTab === 'captions' && (
            <>
              {/* Auto Captions Control & Browser Whisper / Gemini Pipeline */}
              <div className="space-y-3 rounded-xl border border-[#E6E3DD] bg-[#FAF9F7] p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h3 className="text-xs font-semibold text-[#141413]">Auto captions</h3>
                    <p className="text-[11px] text-[#6B6862]">
                      {captionEngine === 'whisper-local'
                        ? 'Free local Whisper word-level transcription'
                        : 'Scan video, listen to audio & sync words'}
                    </p>
                  </div>
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      aria-label="Enable auto captions"
                      checked={activeClip.autoCaptionsEnabled !== false}
                      onChange={(e) =>
                        onUpdateClip(activeClip.id, (c) => ({
                          ...c,
                          autoCaptionsEnabled: e.target.checked,
                        }))
                      }
                      className="h-4 w-4 accent-[#EA580C] rounded"
                    />
                    <span className="text-xs font-medium text-[#141413]">
                      {activeClip.autoCaptionsEnabled !== false ? 'On' : 'Off'}
                    </span>
                  </label>
                </div>

                <CaptionEngineSelector
                  engine={captionEngine}
                  modelSize={whisperModelSize}
                  onChangeEngine={handleChangeCaptionEngine}
                  onChangeModelSize={handleChangeWhisperModel}
                  disabled={isAutoCaptioning}
                  compact
                  testIdPrefix="studio"
                />

                <div className="flex items-center gap-2">
                  <select
                    aria-label="Auto caption language"
                    value={activeClip.captionLanguage ?? 'English'}
                    onChange={(e) =>
                      onUpdateClip(activeClip.id, (c) => ({
                        ...c,
                        captionLanguage: e.target.value,
                      }))
                    }
                    className="w-[104px] shrink-0 rounded-lg border border-[#E6E3DD] bg-white px-2.5 py-1.5 text-xs font-medium text-[#141413] focus:border-[#141413] focus:outline-none"
                  >
                    <option value="English">English</option>
                    <option value="Spanish">Spanish</option>
                    <option value="French">French</option>
                    <option value="Portuguese">Portuguese</option>
                    <option value="German">German</option>
                    <option value="Japanese">Japanese</option>
                    <option value="Hindi">Hindi</option>
                  </select>

                  <button
                    type="button"
                    disabled={isAutoCaptioning}
                    data-testid="studio-run-auto-captions"
                    onClick={() => handleRunAutoCaptions()}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#141413] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#2B2A28] disabled:opacity-60 transition-colors whitespace-nowrap"
                  >
                    {isAutoCaptioning ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                        <span>
                          {captionEngine === 'whisper-local' ? 'Transcribing...' : 'Listening...'}
                        </span>
                      </>
                    ) : captionEngine === 'whisper-local' ? (
                      <>
                        <Cpu className="h-3.5 w-3.5 text-[#FB923C]" aria-hidden="true" />
                        <span>Transcribe locally</span>
                      </>
                    ) : (
                      <>
                        <Sparkles className="h-3.5 w-3.5 text-[#FB923C]" aria-hidden="true" />
                        <span>Scan &amp; auto-caption</span>
                      </>
                    )}
                  </button>
                </div>

                {captionEngine === 'whisper-local' &&
                  !activeClip.videoObjectUrl &&
                  Boolean(activeClip.youtubeVideoId || !activeProject?.sourceUrl) && (
                  <div className="rounded-lg border border-[#E6E3DD] bg-white px-2.5 py-2 text-[11px] text-[#6B6862] space-y-1.5">
                    <p>
                      <strong className="font-medium text-[#B45309]">Local audio needed:</strong>{' '}
                      Upload a video or audio file below to run Browser Whisper for $0, or switch
                      to Gemini AI for link-only clips.
                    </p>
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        disabled={isAutoCaptioning}
                        onClick={() => mediaUploadRef.current?.click()}
                        className="font-medium text-[#141413] hover:text-[#EA580C] underline-offset-2 hover:underline"
                      >
                        Upload file
                      </button>
                      <button
                        type="button"
                        disabled={isAutoCaptioning}
                        onClick={() => handleChangeCaptionEngine('gemini')}
                        className="font-medium text-[#6B6862] hover:text-[#141413] underline-offset-2 hover:underline"
                      >
                        Switch to Gemini AI
                      </button>
                    </div>
                  </div>
                )}

                <div className="flex items-center justify-between gap-2 border-t border-[#EAE6DF] pt-2.5">
                  <input
                    ref={mediaUploadRef}
                    type="file"
                    accept="video/*,audio/*"
                    aria-label="Upload video or audio to listen and transcribe"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      e.target.value = '';
                      if (file) {
                        void handleRunAutoCaptions({ uploadedFile: file });
                      }
                    }}
                  />
                  <button
                    type="button"
                    disabled={isAutoCaptioning}
                    onClick={() => mediaUploadRef.current?.click()}
                    className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#141413] hover:text-[#EA580C] disabled:opacity-50 transition-colors"
                  >
                    <Upload className="h-3 w-3" aria-hidden="true" />
                    <span>Upload video/audio to transcribe</span>
                  </button>
                  {activeClip.captionSource === 'whisper-local' && (
                    <span className="text-[10px] font-medium text-[#166534] whitespace-nowrap">
                      {formatWhisperModelLabel(activeClip.whisperModelUsed)} · Local
                    </span>
                  )}
                  {activeClip.captionSource === 'audio-transcribed' && (
                    <span className="text-[10px] font-medium text-[#166534] whitespace-nowrap">
                      Audio heard
                    </span>
                  )}
                  {activeClip.captionSource === 'youtube-audio-scanned' && (
                    <span className="text-[10px] font-medium text-[#166534] whitespace-nowrap">
                      YouTube audio
                    </span>
                  )}
                </div>

                {whisperProgress && (
                  <WhisperProgressBar
                    progress={whisperProgress}
                    onCancel={handleCancelWhisper}
                    compact
                  />
                )}

                {isAutoCaptioning && captionStage && !whisperProgress && (
                  <p role="status" className="text-[11px] font-medium text-[#141413]">
                    {captionStage}
                  </p>
                )}

                {autoCaptionStatus && (
                  <p role="status" className="text-[11px] font-medium text-[#166534]">
                    {autoCaptionStatus}
                  </p>
                )}

                {autoCaptionError && (
                  <div
                    role="alert"
                    className="space-y-1.5 rounded-md border border-[#DC2626]/20 bg-[#FEF2F2] px-2.5 py-2 text-[11px] text-[#991B1B]"
                  >
                    <div className="flex items-start gap-1.5">
                      <AlertCircle className="h-3.5 w-3.5 shrink-0 mt-0.5 text-[#DC2626]" aria-hidden="true" />
                      <span>{autoCaptionError}</span>
                    </div>
                    {(whisperFallbackReady || captionEngine === 'whisper-local') &&
                      !isAutoCaptioning && (
                        <button
                          type="button"
                          data-testid="studio-fallback-gemini-btn"
                          onClick={() => {
                            handleChangeCaptionEngine('gemini');
                            const cachedFile =
                              lastCaptionAudioFileRef.current?.clipId === activeClip.id
                                ? lastCaptionAudioFileRef.current.file
                                : undefined;
                            void handleRunAutoCaptions({
                              engineOverride: 'gemini',
                              uploadedFile: cachedFile,
                            });
                          }}
                          className="inline-flex items-center gap-1 rounded border border-[#141413]/20 bg-white px-2 py-1 text-[10px] font-medium text-[#141413] hover:bg-[#FAF9F7] transition-colors"
                        >
                          <Sparkles className="h-3 w-3 text-[#EA580C]" aria-hidden="true" />
                          <span>Retry with Gemini AI</span>
                        </button>
                      )}
                  </div>
                )}
              </div>

              {/* 1-Click Editing Style Preference Selector */}
              <div className="space-y-2 rounded-lg border border-[#E6E3DD] bg-[#FAF9F7] p-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-xs font-semibold text-[#141413]">Editing style preset</h3>
                  <span className="text-[10px] font-medium text-[#6B6862]">
                    1-click look + pacing
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  {EDITING_STYLE_PRESETS.map((preset) => {
                    const isActive =
                      activeClip.editingPresetId === preset.id ||
                      (!activeClip.editingPresetId &&
                        preset.id === 'viral-sprint' &&
                        activeClip.captionStyle === 'viral-sprint');
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => {
                          savePreferredEditingPresetId(preset.id);
                          commitClipEdit((clip) => applyEditingPresetToClip(clip, preset.id));
                          setExportNotice(`Applied ${preset.label} editing preset.`);
                        }}
                        className={`rounded-md border px-2.5 py-1.5 text-left transition-colors ${
                          isActive
                            ? 'border-[#141413] bg-[#141413] text-white'
                            : 'border-[#E6E3DD] bg-white text-[#141413] hover:border-[#CFCAC2]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span className="text-[11px] font-semibold truncate">
                            {preset.shortLabel}
                          </span>
                          {preset.id === 'viral-sprint' && (
                            <span
                              className={`text-[9px] font-mono uppercase ${
                                isActive ? 'text-[#39FF14]' : 'text-[#EA580C]'
                              }`}
                            >
                              IRL
                            </span>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-xs font-semibold text-[#141413]">Caption style</h3>
                  <span className="text-[11px] tabular-nums text-[#6B6862]">
                    {filteredCaptionPresets.length} of {CAPTION_STYLE_PRESETS.length} ·{' '}
                    {CAPTION_FONT_OPTIONS.length} fonts
                  </span>
                </div>

                {/* Search Styles & Fonts */}
                <div className="relative">
                  <Search
                    className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#9B978E]"
                    aria-hidden="true"
                  />
                  <input
                    id="caption-style-search"
                    type="search"
                    value={captionStyleSearch}
                    onChange={(e) => setCaptionStyleSearch(e.target.value)}
                    placeholder="Search styles or fonts (Anton, Luxe, Beast...)"
                    aria-label="Search caption styles or fonts"
                    className="w-full rounded-lg border border-[#E6E3DD] bg-[#FAF9F7] py-1.5 pl-8 pr-7 text-xs text-[#141413] placeholder:text-[#9B978E] focus:border-[#141413] focus:bg-white focus:outline-none"
                  />
                  {captionStyleSearch && (
                    <button
                      type="button"
                      onClick={() => setCaptionStyleSearch('')}
                      aria-label="Clear style search"
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-[#9B978E] hover:text-[#141413]"
                    >
                      <X className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  )}
                </div>

                {/* Category Filter Bar */}
                <div
                  role="tablist"
                  aria-label="Caption style categories"
                  className="flex items-center gap-1 overflow-x-auto pb-1"
                >
                  {CAPTION_STYLE_CATEGORIES.map((cat) => {
                    const isActiveCat = captionStyleCategory === cat;
                    return (
                      <button
                        key={cat}
                        type="button"
                        role="tab"
                        aria-selected={isActiveCat}
                        onClick={() => setCaptionStyleCategory(cat)}
                        className={`rounded-md px-2 py-1 text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors ${
                          isActiveCat
                            ? 'bg-[#141413] text-white'
                            : 'bg-[#F4F2EE] text-[#6B6862] hover:bg-[#EAE7E0] hover:text-[#141413]'
                        }`}
                      >
                        {cat}
                      </button>
                    );
                  })}
                </div>

                {/* Scrollable Live Style Gallery */}
                {filteredCaptionPresets.length === 0 ? (
                  <div className="rounded-lg border border-[#E6E3DD] bg-[#FAF9F7] p-4 text-center">
                    <p className="text-xs font-medium text-[#141413]">No matching caption styles</p>
                    <button
                      type="button"
                      onClick={() => {
                        setCaptionStyleSearch('');
                        setCaptionStyleCategory('All');
                      }}
                      className="mt-2 text-[11px] font-medium text-[#EA580C] hover:underline"
                    >
                      Reset filters
                    </button>
                  </div>
                ) : (
                  <div
                    data-testid="caption-style-gallery"
                    className="grid max-h-[296px] grid-cols-2 gap-2 overflow-y-auto pr-1"
                  >
                    {filteredCaptionPresets.map((preset) => {
                      const selected = activeClip.captionStyle === preset.id;
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          data-testid={`caption-style-card-${preset.id}`}
                          aria-pressed={selected}
                          onClick={() =>
                            onUpdateClip(activeClip.id, (c) => ({
                              ...c,
                              captionStyle: preset.id,
                              captionFontFamily: undefined,
                              ...(preset.id === 'streamer-seam-pop'
                                ? {
                                    captionWindowSize: 1,
                                    captionPositionY: splitActive
                                      ? getSplitScreenSeamPercent(splitConfig)
                                      : 50,
                                  }
                                : {}),
                            }))
                          }
                          className={`rounded-lg border p-1.5 text-left transition-colors ${
                            selected
                              ? 'border-[#141413] bg-[#FAF9F7] ring-1 ring-[#141413]'
                              : 'border-[#E6E3DD] bg-white hover:border-[#C9C4BA]'
                          }`}
                        >
                          <CaptionStyleCardPreview preset={preset} />
                          <span className="mt-1.5 block truncate px-0.5 text-[11px] font-semibold text-[#141413]">
                            {preset.label}
                          </span>
                          <span className="block truncate px-0.5 text-[10px] text-[#6B6862]">
                            {preset.description}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}

                {/* Font Family Override Picker */}
                <div className="pt-1">
                  <div className="flex items-center justify-between mb-1">
                    <label
                      htmlFor="caption-font-select"
                      className="text-xs font-medium text-[#141413]"
                    >
                      Caption font
                    </label>
                    {activeClip.captionFontFamily && (
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateClip(activeClip.id, (c) => ({
                            ...c,
                            captionFontFamily: undefined,
                          }))
                        }
                        className="text-[11px] font-medium text-[#EA580C] hover:underline"
                      >
                        Use style default
                      </button>
                    )}
                  </div>
                  <select
                    id="caption-font-select"
                    value={activeClip.captionFontFamily ?? ''}
                    onChange={(e) => {
                      const nextFont = e.target.value || undefined;
                      onUpdateClip(activeClip.id, (c) => ({
                        ...c,
                        captionFontFamily: nextFont,
                      }));
                    }}
                    className="w-full rounded-lg border border-[#E6E3DD] bg-[#FAF9F7] px-2.5 py-1.5 text-xs font-medium text-[#141413] focus:border-[#141413] focus:bg-white focus:outline-none"
                  >
                    <option value="">
                      Style default ({activeCaptionPreset.base.fontFamily})
                    </option>
                    {CAPTION_FONT_OPTIONS.map((font) => (
                      <option key={font.id} value={font.id}>
                        {font.label} · {font.category}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Caption Animation Preset Selector */}
                <div className="pt-2.5 border-t border-[#EFECE7] space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-xs font-semibold text-[#141413]">
                      Caption animation
                    </h3>
                    <button
                      type="button"
                      data-testid="replay-caption-animation-btn"
                      onClick={() => setCaptionAnimPreviewNonce((n) => n + 1)}
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-[#EA580C] hover:underline"
                    >
                      <Play className="h-2.5 w-2.5 fill-current" aria-hidden="true" />
                      <span>Preview</span>
                    </button>
                  </div>
                  <div
                    role="group"
                    aria-label="Caption animation presets"
                    data-testid="caption-animation-selector"
                    className="grid grid-cols-2 gap-1.5"
                  >
                    {CAPTION_ANIMATION_PRESETS.map((anim) => {
                      const activeAnimId = resolveCaptionAnimationId(activeClip.captionAnimation);
                      const isSelected = activeAnimId === anim.id;
                      return (
                        <button
                          key={anim.id}
                          type="button"
                          data-testid={`caption-anim-btn-${anim.id}`}
                          data-anim-selected={isSelected ? 'true' : 'false'}
                          aria-pressed={isSelected}
                          title={anim.description}
                          onClick={() => {
                            commitClipEdit((c) => ({
                              ...c,
                              captionAnimation: anim.id,
                            }));
                            setCaptionAnimPreviewNonce((n) => n + 1);
                          }}
                          className={`group rounded-lg border p-1.5 text-left transition-colors ${
                            isSelected
                              ? 'border-[#141413] bg-[#FAF9F7] ring-1 ring-[#141413]'
                              : 'border-[#E6E3DD] bg-white hover:border-[#C9C4BA]'
                          }`}
                        >
                          <div className="flex h-7 w-full items-center justify-center overflow-hidden rounded bg-[#18181B] px-1.5">
                            <span
                              className={`text-[10px] font-bold tracking-wide uppercase ${
                                isSelected ? 'text-[#FB923C]' : 'text-white/90'
                              } ${anim.cardDemoClass}`}
                            >
                              {anim.id === 'none'
                                ? 'Static'
                                : anim.id === 'typewriter'
                                  ? 'Type_'
                                  : anim.id === 'bouncy-pop'
                                    ? 'Pop!'
                                    : anim.id === 'word-glow'
                                      ? 'Glow'
                                      : anim.id === 'slide-up'
                                        ? 'Slide'
                                        : anim.id === 'karaoke-sweep'
                                          ? 'Lift'
                                          : anim.id === 'punch-zoom'
                                            ? 'Zoom'
                                            : 'Focus'}
                            </span>
                          </div>
                          <div className="mt-1 flex items-center justify-between gap-1 px-0.5">
                            <span className="truncate text-[11px] font-semibold text-[#141413]">
                              {anim.label}
                            </span>
                            <span className="shrink-0 text-[9px] font-medium text-[#8C877F]">
                              {anim.shortTag}
                            </span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              <div className="space-y-3 border-t border-[#EFECE7] pt-4">
                {splitActive && (
                  <button
                    type="button"
                    data-testid="captions-snap-seam-btn"
                    onClick={() =>
                      handleSnapCaptionsToSeam(getSplitScreenSeamPercent(splitConfig))
                    }
                    className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-[#EA580C]/40 bg-[#FFF7ED] px-3 py-1.5 text-[11px] font-semibold text-[#9A3412] hover:bg-[#FFEDD5] transition-colors"
                  >
                    <Sparkles className="h-3.5 w-3.5 text-[#EA580C]" aria-hidden="true" />
                    <span>
                      Snap captions to {getSplitScreenSeamPercent(splitConfig)}% seam (Streamer Seam
                      Pop)
                    </span>
                  </button>
                )}
                <div className="flex items-center justify-between">
                  <label
                    htmlFor="caption-position-slider"
                    className="text-xs font-medium text-[#141413]"
                  >
                    Vertical position
                  </label>
                  <span className="font-mono text-xs tabular-nums text-[#6B6862]">
                    {activeClip.captionPositionY}%
                  </span>
                </div>
                <input
                  id="caption-position-slider"
                  type="range"
                  min={42}
                  max={84}
                  value={activeClip.captionPositionY}
                  onChange={(e) =>
                    onUpdateClip(activeClip.id, (c) => ({
                      ...c,
                      captionPositionY: Number(e.target.value),
                    }))
                  }
                  className="w-full accent-[#141413]"
                />

                {/* Caption Timing Sync Offset Control */}
                <div className="space-y-1.5 pt-1 border-t border-[#EFECE7]">
                  <div className="flex items-center justify-between pt-2">
                    <label
                      htmlFor="caption-sync-offset-slider"
                      className="text-xs font-medium text-[#141413]"
                    >
                      Timing sync offset
                    </label>
                    <span className="font-mono text-xs tabular-nums text-[#6B6862]">
                      {captionSyncOffsetSec > 0
                        ? `+${captionSyncOffsetSec.toFixed(1)}s`
                        : `${captionSyncOffsetSec.toFixed(1)}s`}
                    </span>
                  </div>
                  <input
                    id="caption-sync-offset-slider"
                    aria-label="Caption timing sync offset"
                    type="range"
                    min={-3}
                    max={3}
                    step={0.1}
                    value={captionSyncOffsetSec}
                    onChange={(e) =>
                      onUpdateClip(activeClip.id, (c) => ({
                        ...c,
                        captionSyncOffsetSec: Number(e.target.value),
                      }))
                    }
                    className="w-full accent-[#EA580C]"
                  />
                  <div className="flex flex-wrap items-center justify-between gap-1 text-[10px]">
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateClip(activeClip.id, (c) => ({
                          ...c,
                          captionSyncOffsetSec: Math.max(
                            -3,
                            Math.round(((c.captionSyncOffsetSec ?? 0) - 0.2) * 10) / 10
                          ),
                        }))
                      }
                      className="rounded border border-[#E6E3DD] bg-white px-2 py-0.5 font-mono text-[#141413] hover:bg-[#FAF9F7]"
                    >
                      -0.2s earlier
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateClip(activeClip.id, (c) => ({
                          ...c,
                          captionSyncOffsetSec: 0,
                        }))
                      }
                      className="text-[#6B6862] hover:text-[#141413] px-1"
                    >
                      Reset
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateClip(activeClip.id, (c) => ({
                          ...c,
                          captionSyncOffsetSec: Math.min(
                            3,
                            Math.round(((c.captionSyncOffsetSec ?? 0) + 0.2) * 10) / 10
                          ),
                        }))
                      }
                      className="rounded border border-[#E6E3DD] bg-white px-2 py-0.5 font-mono text-[#141413] hover:bg-[#FAF9F7]"
                    >
                      +0.2s later
                    </button>
                  </div>
                  {activeClip.videoObjectUrl && activeClip.words.length > 0 && (
                    <button
                      type="button"
                      disabled={isSnappingAudio}
                      onClick={async () => {
                        if (!activeClip.videoObjectUrl) return;
                        setIsSnappingAudio(true);
                        setAutoCaptionError(null);
                        try {
                          const env = await extractSpeechEnvelopeFromObjectUrl(
                            activeClip.videoObjectUrl,
                            {
                              startSec: activeClip.sourceStartSec,
                              endSec: activeClip.sourceEndSec,
                            }
                          );
                          if (!env || env.envelope.length < 10) {
                            setAutoCaptionStatus(
                              'Could not detect speech peaks in this clip audio track.'
                            );
                            return;
                          }
                          const aligned = autoAlignWordsToAudioEnvelope(
                            activeClip.words,
                            env.envelope,
                            activeClip.durationSec,
                            env.frameDurationSec
                          );
                          if (Math.abs(aligned.appliedOffsetSec) < 0.08) {
                            setAutoCaptionStatus(
                              'Captions are already tightly locked to the spoken audio waveform.'
                            );
                          } else {
                            commitClipEdit((c) => ({
                              ...c,
                              words: aligned.words,
                              captionSyncOffsetSec: 0,
                              soundEffects:
                                c.autoSfxEnabled !== false && (c.soundEffects?.length ?? 0) > 0
                                  ? syncSoundEffectsToWords(
                                      c.soundEffects ?? [],
                                      aligned.words,
                                      c.durationSec,
                                      0
                                    )
                                  : c.soundEffects,
                            }));
                            setAutoCaptionStatus(
                              `Snapped captions ${
                                aligned.appliedOffsetSec > 0 ? '+' : ''
                              }${aligned.appliedOffsetSec.toFixed(2)}s to match spoken audio.`
                            );
                          }
                        } catch (snapErr: unknown) {
                          setAutoCaptionError(
                            snapErr instanceof Error
                              ? snapErr.message
                              : 'Unable to align captions to clip audio.'
                          );
                        } finally {
                          setIsSnappingAudio(false);
                        }
                      }}
                      className="mt-1 inline-flex w-full items-center justify-center gap-1.5 rounded-md border border-[#E6E3DD] bg-[#FAF9F7] px-2.5 py-1.5 text-[11px] font-medium text-[#141413] hover:bg-white disabled:opacity-60 transition-colors"
                    >
                      {isSnappingAudio ? (
                        <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                      ) : (
                        <Sparkles className="h-3 w-3 text-[#EA580C]" aria-hidden="true" />
                      )}
                      <span>
                        {isSnappingAudio ? 'Aligning to audio...' : 'Snap captions to audio'}
                      </span>
                    </button>
                  )}
                  <button
                    type="button"
                    data-testid="open-word-sync-timeline-btn"
                    onClick={handleOpenWordSyncTimeline}
                    className="mt-1 inline-flex w-full items-center justify-center gap-1.5 rounded-md border border-[#141413]/15 bg-white px-2.5 py-1.5 text-[11px] font-medium text-[#141413] hover:border-[#141413] hover:bg-[#FAF9F7] transition-colors"
                  >
                    <AudioWaveform className="h-3 w-3 text-[#EA580C]" aria-hidden="true" />
                    <span>Fine-tune in Word-Sync Timeline</span>
                  </button>
                </div>

                <label className="flex items-center justify-between pt-1 cursor-pointer">
                  <span className="text-xs font-medium text-[#141413]">
                    Show opening hook title
                  </span>
                  <input
                    type="checkbox"
                    checked={activeClip.showHookBanner}
                    onChange={(e) =>
                      onUpdateClip(activeClip.id, (c) => ({
                        ...c,
                        showHookBanner: e.target.checked,
                      }))
                    }
                    className="h-4 w-4 accent-[#141413] rounded"
                  />
                </label>
              </div>

              {/* Word-Synced Interactive Transcript Editor */}
              <div className="space-y-2.5 border-t border-[#EFECE7] pt-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-semibold text-[#141413]">
                    Word-synced transcript
                  </h3>
                  <span className="text-[11px] text-[#6B6862]">Click word to edit</span>
                </div>

                <div className="rounded-lg border border-[#E6E3DD] bg-[#FAF9F7] p-3 leading-relaxed">
                  <div className="flex flex-wrap gap-1">
                    {activeClip.words.map((word) => {
                      const isCurrent = word.id === activeWindow.activeWordId;
                      if (editingWordId === word.id) {
                        return (
                          <input
                            key={word.id}
                            type="text"
                            autoFocus
                            aria-label={`Edit subtitle word ${word.text}`}
                            value={editingWordValue}
                            onChange={(e) => setEditingWordValue(e.target.value)}
                            onBlur={() => handleCommitWordEdit(word.id)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') handleCommitWordEdit(word.id);
                              if (e.key === 'Escape') setEditingWordId(null);
                            }}
                            className="w-24 rounded border border-[#EA580C] bg-white px-1.5 py-0.5 text-xs font-medium text-[#141413] focus:outline-none"
                          />
                        );
                      }
                      return (
                        <button
                          key={word.id}
                          type="button"
                          onClick={() => {
                            seekToTime(word.start + 0.05);
                            setEditingWordId(word.id);
                            setEditingWordValue(word.text);
                          }}
                          title={`Jump to ${formatTimecode(word.start, true)} or edit`}
                          className={`rounded px-1.5 py-0.5 text-xs transition-colors ${
                            isCurrent
                              ? 'bg-[#EA580C] font-semibold text-white'
                              : 'text-[#141413] hover:bg-[#E6E3DD]/70'
                          }`}
                        >
                          {word.text}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            </>
          )}

          {inspectorTab === 'motion' && (
            <>
              <div className="space-y-2.5">
                <h3 className="text-xs font-semibold text-[#141413]">Aspect ratio</h3>
                <div className="grid grid-cols-3 gap-2">
                  {(['9:16', '1:1', '16:9'] as AspectRatioMode[]).map((ratio) => (
                    <button
                      key={ratio}
                      type="button"
                      aria-pressed={activeClip.aspectRatio === ratio}
                      onClick={() =>
                        commitClipEdit((c) => ({ ...c, aspectRatio: ratio }))
                      }
                      className={`rounded-lg border py-2 font-mono text-xs font-medium transition-colors ${
                        activeClip.aspectRatio === ratio
                          ? 'border-[#141413] bg-[#141413] text-white'
                          : 'border-[#E6E3DD] bg-white text-[#141413] hover:bg-[#FAF9F7]'
                      }`}
                    >
                      {ratio}
                    </button>
                  ))}
                </div>
              </div>

              {/* Premiere-Style Crop Tool Controls */}
              <div className="space-y-3 border-t border-[#EFECE7] pt-4">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h3 className="text-xs font-semibold text-[#141413]">Crop frame</h3>
                    <p className="font-mono text-[11px] tabular-nums text-[#6B6862]">
                      {formatCropSummary(normalizedCrop)}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {isCropActive(normalizedCrop) && (
                      <button
                        type="button"
                        onClick={handleResetCrop}
                        className="inline-flex items-center gap-1 text-[11px] font-medium text-[#6B6862] hover:text-[#141413]"
                      >
                        <RotateCcw className="h-3 w-3" aria-hidden="true" />
                        <span>Reset</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setIsCropMode((prev) => !prev)}
                      aria-pressed={isCropMode}
                      className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] font-medium transition-colors whitespace-nowrap ${
                        isCropMode
                          ? 'bg-[#EA580C] text-white hover:bg-[#D24B08]'
                          : 'bg-[#141413] text-white hover:bg-[#2B2A28]'
                      }`}
                    >
                      <Crop className="h-3 w-3" aria-hidden="true" />
                      <span>{isCropMode ? 'Done cropping' : 'Crop on preview'}</span>
                    </button>
                  </div>
                </div>

                {/* Quick Crop Presets */}
                <div className="grid grid-cols-2 gap-1.5">
                  {CROP_PRESETS.map((preset) => {
                    const isSelected =
                      normalizedCrop.top === preset.crop.top &&
                      normalizedCrop.right === preset.crop.right &&
                      normalizedCrop.bottom === preset.crop.bottom &&
                      normalizedCrop.left === preset.crop.left &&
                      Boolean(normalizedCrop.zoomToFill) === Boolean(preset.crop.zoomToFill);
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        aria-pressed={isSelected}
                        onClick={() => handleCommitCrop({ ...preset.crop })}
                        className={`rounded-lg border px-2.5 py-1.5 text-[11px] font-medium transition-colors ${
                          isSelected
                            ? 'border-[#141413] bg-[#FAF9F7] text-[#141413]'
                            : 'border-[#E6E3DD] bg-white text-[#6B6862] hover:border-[#C9C4BA] hover:text-[#141413]'
                        }`}
                      >
                        {preset.label}
                      </button>
                    );
                  })}
                </div>

                {/* Precision Edge Sliders */}
                <div className="grid grid-cols-2 gap-x-3 gap-y-2.5 pt-1">
                  {(
                    [
                      ['top', 'Top'],
                      ['bottom', 'Bottom'],
                      ['left', 'Left'],
                      ['right', 'Right'],
                    ] as const
                  ).map(([edge, label]) => (
                    <div key={edge}>
                      <div className="flex items-center justify-between mb-0.5">
                        <label
                          htmlFor={`crop-edge-${edge}`}
                          className="text-[11px] font-medium text-[#141413]"
                        >
                          {label}
                        </label>
                        <span className="font-mono text-[10px] tabular-nums text-[#6B6862]">
                          {Math.round(normalizedCrop[edge])}%
                        </span>
                      </div>
                      <input
                        id={`crop-edge-${edge}`}
                        aria-label={`Crop ${label.toLowerCase()} edge`}
                        type="range"
                        min={0}
                        max={45}
                        step={1}
                        value={normalizedCrop[edge]}
                        onChange={(e) =>
                          handleUpdateCropLive({
                            ...normalizedCrop,
                            [edge]: Number(e.target.value),
                          })
                        }
                        className="w-full accent-[#EA580C]"
                      />
                    </div>
                  ))}
                </div>

                <label className="flex items-center justify-between pt-1 cursor-pointer">
                  <span className="text-xs font-medium text-[#141413]">
                    Zoom cropped area to fill frame
                  </span>
                  <input
                    type="checkbox"
                    checked={Boolean(normalizedCrop.zoomToFill)}
                    onChange={(e) =>
                      handleCommitCrop({
                        ...normalizedCrop,
                        zoomToFill: e.target.checked,
                      })
                    }
                    className="h-4 w-4 accent-[#EA580C] rounded"
                  />
                </label>
              </div>

              <div className="space-y-2.5 border-t border-[#EFECE7] pt-4">
                <SplitScreenInspectorCard
                  config={splitConfig}
                  isSplitEnabled={splitActive}
                  onToggleSplit={handleToggleGamingSplit}
                  onChange={handleUpdateSplitScreen}
                  onOpenSetup={() => setIsSplitSetupOpen(true)}
                  onSnapCaptionsToSeam={handleSnapCaptionsToSeam}
                />
              </div>

              <div className="space-y-2.5 border-t border-[#EFECE7] pt-4">
                <h3 className="text-xs font-semibold text-[#141413]">Auto-reframe layout</h3>
                <div className="space-y-1.5">
                  {(
                    [
                      ['speaker-track', 'Speaker tracking', 'Follows active face across cuts'],
                      [
                        'split-screen',
                        'Gaming Split-Screen',
                        'Facecam on top + gameplay on bottom',
                      ],
                      ['center-crop', 'Static center crop', 'Locks frame to center stage'],
                    ] as Array<[FramingLayout, string, string]>
                  ).map(([layoutId, title, desc]) => (
                    <button
                      key={layoutId}
                      type="button"
                      aria-pressed={activeClip.framingLayout === layoutId}
                      onClick={() => {
                        if (layoutId === 'split-screen') {
                          handleToggleGamingSplit(true);
                        } else {
                          commitClipEdit((c) => ({
                            ...c,
                            framingLayout: layoutId,
                            splitScreen: c.splitScreen
                              ? { ...c.splitScreen, enabled: false }
                              : undefined,
                          }));
                        }
                      }}
                      className={`w-full rounded-lg border px-3 py-2 text-left transition-colors ${
                        activeClip.framingLayout === layoutId
                          ? 'border-[#141413] bg-[#FAF9F7]'
                          : 'border-[#E6E3DD] bg-white hover:border-[#C9C4BA]'
                      }`}
                    >
                      <span className="block text-xs font-semibold text-[#141413]">{title}</span>
                      <span className="block text-[11px] text-[#6B6862]">{desc}</span>
                    </button>
                  ))}
                </div>
              </div>

              {/* Effect Controls: Motion & Transform */}
              <div className="space-y-3.5 border-t border-[#EFECE7] pt-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-semibold text-[#141413]">
                    Effect controls · Motion
                  </h3>
                  <button
                    type="button"
                    onClick={() =>
                      commitClipEdit((c) => ({
                        ...c,
                        cropOffsetX: 0,
                        zoomLevel: 1.06,
                        motion: { ...DEFAULT_MOTION_TRANSFORM },
                      }))
                    }
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-[#6B6862] hover:text-[#141413]"
                  >
                    <RotateCcw className="h-3 w-3" aria-hidden="true" />
                    <span>Reset</span>
                  </button>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label htmlFor="crop-offset-x" className="text-xs font-medium text-[#141413]">
                      Position X
                    </label>
                    <span className="font-mono text-[11px] tabular-nums text-[#6B6862]">
                      {activeClip.cropOffsetX}%
                    </span>
                  </div>
                  <input
                    id="crop-offset-x"
                    type="range"
                    min={-20}
                    max={20}
                    value={activeClip.cropOffsetX}
                    onChange={(e) =>
                      onUpdateClip(activeClip.id, (c) => ({
                        ...c,
                        cropOffsetX: Number(e.target.value),
                      }))
                    }
                    className="w-full accent-[#141413]"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label htmlFor="motion-pos-y" className="text-xs font-medium text-[#141413]">
                      Position Y
                    </label>
                    <span className="font-mono text-[11px] tabular-nums text-[#6B6862]">
                      {motion.positionY}%
                    </span>
                  </div>
                  <input
                    id="motion-pos-y"
                    type="range"
                    min={-20}
                    max={20}
                    value={motion.positionY}
                    onChange={(e) =>
                      onUpdateClip(activeClip.id, (c) => ({
                        ...c,
                        motion: { ...motion, positionY: Number(e.target.value) },
                      }))
                    }
                    className="w-full accent-[#141413]"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label htmlFor="zoom-level-slider" className="text-xs font-medium text-[#141413]">
                      Scale
                    </label>
                    <span className="font-mono text-[11px] tabular-nums text-[#6B6862]">
                      {Math.round(activeClip.zoomLevel * 100)}%
                    </span>
                  </div>
                  <input
                    id="zoom-level-slider"
                    type="range"
                    min={1}
                    max={1.5}
                    step={0.01}
                    value={activeClip.zoomLevel}
                    onChange={(e) =>
                      onUpdateClip(activeClip.id, (c) => ({
                        ...c,
                        zoomLevel: Number(e.target.value),
                      }))
                    }
                    className="w-full accent-[#141413]"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label htmlFor="motion-rotation" className="text-xs font-medium text-[#141413]">
                      Rotation
                    </label>
                    <span className="font-mono text-[11px] tabular-nums text-[#6B6862]">
                      {motion.rotation}°
                    </span>
                  </div>
                  <input
                    id="motion-rotation"
                    type="range"
                    min={-45}
                    max={45}
                    value={motion.rotation}
                    onChange={(e) =>
                      onUpdateClip(activeClip.id, (c) => ({
                        ...c,
                        motion: { ...motion, rotation: Number(e.target.value) },
                      }))
                    }
                    className="w-full accent-[#141413]"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label htmlFor="motion-opacity" className="text-xs font-medium text-[#141413]">
                      Opacity
                    </label>
                    <span className="font-mono text-[11px] tabular-nums text-[#6B6862]">
                      {motion.opacity}%
                    </span>
                  </div>
                  <input
                    id="motion-opacity"
                    type="range"
                    min={0}
                    max={100}
                    value={motion.opacity}
                    onChange={(e) =>
                      onUpdateClip(activeClip.id, (c) => ({
                        ...c,
                        motion: { ...motion, opacity: Number(e.target.value) },
                      }))
                    }
                    className="w-full accent-[#141413]"
                  />
                </div>

                <button
                  type="button"
                  aria-pressed={motion.flipHorizontal}
                  onClick={() =>
                    commitClipEdit((c) => ({
                      ...c,
                      motion: { ...motion, flipHorizontal: !motion.flipHorizontal },
                    }))
                  }
                  className={`flex w-full items-center justify-center gap-2 rounded-lg border px-3 py-2 text-xs font-medium transition-colors ${
                    motion.flipHorizontal
                      ? 'border-[#141413] bg-[#141413] text-white'
                      : 'border-[#E6E3DD] bg-white text-[#141413] hover:bg-[#FAF9F7]'
                  }`}
                >
                  <FlipHorizontal2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Flip horizontal</span>
                </button>
              </div>

              {/* Essential Graphics: Custom Text Overlays */}
              <div className="space-y-3 border-t border-[#EFECE7] pt-4">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h3 className="text-xs font-semibold text-[#141413]">
                      Essential graphics
                    </h3>
                    <p className="text-[11px] text-[#6B6862]">
                      Timed titles &amp; lower-third callouts
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleAddTextOverlay}
                    className="inline-flex items-center gap-1 rounded-lg bg-[#141413] px-2.5 py-1.5 text-[11px] font-medium text-white hover:bg-[#2B2A28] transition-colors whitespace-nowrap"
                  >
                    <Plus className="h-3 w-3" aria-hidden="true" />
                    <span>Add title overlay</span>
                  </button>
                </div>

                {textOverlays.length === 0 ? (
                  <p className="rounded-lg border border-dashed border-[#E6E3DD] bg-[#FAF9F7] px-3 py-2.5 text-[11px] text-[#6B6862]">
                    Press <strong className="font-mono text-[#141413]">T</strong> or add a title
                    overlay at the current playhead.
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {textOverlays.map((ov, idx) => (
                      <div
                        key={ov.id}
                        className="rounded-lg border border-[#E6E3DD] bg-[#FAF9F7] p-2.5 space-y-2"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#141413]">
                            <TypeIcon className="h-3 w-3 text-[#EA580C]" aria-hidden="true" />
                            <span>Title {idx + 1}</span>
                          </span>
                          <button
                            type="button"
                            onClick={() => handleDeleteTextOverlay(ov.id)}
                            aria-label={`Delete title overlay ${idx + 1}`}
                            className="p-1 text-[#8C877F] hover:text-[#B91C1C]"
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        </div>

                        <input
                          type="text"
                          aria-label={`Title overlay ${idx + 1} text`}
                          value={ov.text}
                          onChange={(e) =>
                            handleUpdateTextOverlay(ov.id, { text: e.target.value })
                          }
                          className="w-full rounded-md border border-[#E6E3DD] bg-white px-2.5 py-1.5 text-xs text-[#141413] focus:border-[#141413] focus:outline-none"
                        />

                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1">
                            {['#FFFFFF', '#FDE047', '#EA580C', '#38BDF8', '#141413'].map(
                              (swatch) => (
                                <button
                                  key={swatch}
                                  type="button"
                                  aria-label={`Set title color ${swatch}`}
                                  onClick={() =>
                                    handleUpdateTextOverlay(ov.id, { color: swatch })
                                  }
                                  style={{ backgroundColor: swatch }}
                                  className={`h-4 w-4 rounded-full border ${
                                    ov.color === swatch
                                      ? 'ring-2 ring-[#141413] ring-offset-1 border-white'
                                      : 'border-[#D8D4CC]'
                                  }`}
                                />
                              )
                            )}
                          </div>
                          <span className="font-mono text-[10px] tabular-nums text-[#6B6862]">
                            {formatTimecode(ov.startSec)}–{formatTimecode(ov.endSec)}
                          </span>
                        </div>

                        <div className="grid grid-cols-2 gap-2">
                          <label className="text-[10px] text-[#6B6862]">
                            Y Pos ({ov.positionY}%)
                            <input
                              type="range"
                              min={12}
                              max={85}
                              value={ov.positionY}
                              onChange={(e) =>
                                handleUpdateTextOverlay(ov.id, {
                                  positionY: Number(e.target.value),
                                })
                              }
                              className="mt-0.5 w-full accent-[#141413]"
                            />
                          </label>
                          <label className="text-[10px] text-[#6B6862]">
                            Size ({ov.fontSize}px)
                            <input
                              type="range"
                              min={12}
                              max={28}
                              value={ov.fontSize}
                              onChange={(e) =>
                                handleUpdateTextOverlay(ov.id, {
                                  fontSize: Number(e.target.value),
                                })
                              }
                              className="mt-0.5 w-full accent-[#141413]"
                            />
                          </label>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}

          {inspectorTab === 'color' && (
            <LumetriColorPanel
              grade={colorGrade}
              onChange={(nextGrade) =>
                onUpdateClip(activeClip.id, (c) => ({
                  ...c,
                  colorGrade: nextGrade,
                }))
              }
            />
          )}

          {inspectorTab === 'effects' && (
            <>
              <div className="space-y-2.5">
                <h3 className="text-xs font-semibold text-[#141413]">Dynamic edit intensity</h3>
                <p className="text-xs text-[#6B6862]">
                  Controls automated punch-in zooms, pacing cuts, and emphasis energy.
                </p>
                <div className="grid grid-cols-4 rounded-lg bg-[#F4F2EE] p-1">
                  {(['Off', 'Subtle', 'Bold', 'Max'] as EditIntensity[]).map((level) => (
                    <button
                      key={level}
                      type="button"
                      aria-pressed={activeClip.editIntensity === level}
                      onClick={() =>
                        commitClipEdit((c) => ({ ...c, editIntensity: level }))
                      }
                      className={`rounded-md py-1.5 text-xs font-medium transition-colors ${
                        activeClip.editIntensity === level
                          ? 'bg-white text-[#141413] shadow-xs'
                          : 'text-[#6B6862] hover:text-[#141413]'
                      }`}
                    >
                      {level}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-4 border-t border-[#EFECE7] pt-4">
                <h3 className="text-xs font-semibold text-[#141413]">Audio track mixer (A1)</h3>

                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label
                      htmlFor="audio-gain-db"
                      className="text-xs font-medium text-[#141413]"
                    >
                      Master audio gain
                    </label>
                    <span className="font-mono text-xs tabular-nums text-[#6B6862]">
                      {(activeClip.audioGainDb ?? 0) > 0
                        ? `+${activeClip.audioGainDb} dB`
                        : `${activeClip.audioGainDb ?? 0} dB`}
                    </span>
                  </div>
                  <input
                    id="audio-gain-db"
                    type="range"
                    min={-12}
                    max={12}
                    value={activeClip.audioGainDb ?? 0}
                    onChange={(e) =>
                      onUpdateClip(activeClip.id, (c) => ({
                        ...c,
                        audioGainDb: Number(e.target.value),
                      }))
                    }
                    className="w-full accent-[#0F766E]"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label
                      htmlFor="music-bed-volume"
                      className="flex items-center gap-1.5 text-xs font-medium text-[#141413]"
                    >
                      <Volume2 className="h-3.5 w-3.5 text-[#6B6862]" aria-hidden="true" />
                      <span>Background music bed</span>
                    </label>
                    <span className="font-mono text-xs tabular-nums text-[#6B6862]">
                      {activeClip.musicVolume}%
                    </span>
                  </div>
                  <input
                    id="music-bed-volume"
                    type="range"
                    min={0}
                    max={100}
                    value={activeClip.musicVolume}
                    onChange={(e) =>
                      onUpdateClip(activeClip.id, (c) => ({
                        ...c,
                        musicVolume: Number(e.target.value),
                      }))
                    }
                    className="w-full accent-[#141413]"
                  />
                </div>

                <label className="flex items-center justify-between cursor-pointer pt-1">
                  <span className="text-xs font-medium text-[#141413]">
                    Mute A1 dialogue track
                  </span>
                  <input
                    type="checkbox"
                    checked={Boolean(activeClip.audioMuted)}
                    onChange={(e) =>
                      commitClipEdit((c) => ({
                        ...c,
                        audioMuted: e.target.checked,
                      }))
                    }
                    className="h-4 w-4 accent-[#141413] rounded"
                  />
                </label>

                <label className="flex items-center justify-between cursor-pointer pt-1">
                  <span className="text-xs font-medium text-[#141413]">
                    Studio voice clarity &amp; de-noise
                  </span>
                  <input
                    type="checkbox"
                    checked={activeClip.voiceBoost}
                    onChange={(e) =>
                      commitClipEdit((c) => ({
                        ...c,
                        voiceBoost: e.target.checked,
                      }))
                    }
                    className="h-4 w-4 accent-[#141413] rounded"
                  />
                </label>
              </div>

              <div className="space-y-4 border-t border-[#EFECE7] pt-4">
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label
                      htmlFor="clip-duration-trim"
                      className="text-xs font-medium text-[#141413]"
                    >
                      Clip duration trim
                    </label>
                    <span className="font-mono text-xs tabular-nums text-[#6B6862]">
                      {formatTimecode(activeClip.durationSec)}
                    </span>
                  </div>
                  <input
                    id="clip-duration-trim"
                    type="range"
                    min={5}
                    max={Math.max(60, Math.ceil(activeClip.durationSec))}
                    value={activeClip.durationSec}
                    onPointerDown={pushUndoSnapshot}
                    onChange={(e) => handleTrimDurationChange(Number(e.target.value))}
                    className="w-full accent-[#141413]"
                  />
                </div>
              </div>

              <div className="space-y-2 border-t border-[#EFECE7] pt-4">
                <label htmlFor="hook-title-edit" className="block text-xs font-medium text-[#141413]">
                  Opening hook headline
                </label>
                <input
                  id="hook-title-edit"
                  type="text"
                  value={activeClip.hookTitle}
                  onChange={(e) =>
                    onUpdateClip(activeClip.id, (c) => ({ ...c, hookTitle: e.target.value }))
                  }
                  className="w-full rounded-lg border border-[#E6E3DD] bg-[#FAF9F7] px-3 py-2 text-xs text-[#141413] focus:border-[#141413] focus:bg-white focus:outline-none"
                />
              </div>
            </>
          )}

          {inspectorTab === 'publish' && (
            <div className="space-y-4">
              {/* Viral Description & Trending Social Media Tags */}
              <div className="rounded-lg border border-[#E6E3DD] bg-[#FAF9F7] p-3.5 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="text-xs font-semibold text-[#141413]">
                      Viral description &amp; trending tags
                    </h3>
                    <p className="text-[11px] text-[#6B6862]">
                      Auto-crafted for YouTube Shorts, TikTok &amp; Reels discovery
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={isGeneratingViralCopy}
                    onClick={handleGenerateViralMetadata}
                    className="inline-flex items-center gap-1 rounded-md bg-[#EA580C] px-2.5 py-1.5 text-[11px] font-medium text-white hover:bg-[#D24B08] disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
                  >
                    {isGeneratingViralCopy ? (
                      <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                    ) : (
                      <Sparkles className="h-3 w-3" aria-hidden="true" />
                    )}
                    <span>{isGeneratingViralCopy ? 'Generating…' : 'Auto viral'}</span>
                  </button>
                </div>

                <div>
                  <label
                    htmlFor="studio-viral-description"
                    className="block text-[11px] font-medium text-[#141413] mb-1"
                  >
                    Post description
                  </label>
                  <textarea
                    id="studio-viral-description"
                    rows={4}
                    value={activeClip.description ?? ''}
                    onChange={(e) =>
                      onUpdateClip(activeClip.id, (c) => ({
                        ...c,
                        description: e.target.value,
                      }))
                    }
                    placeholder="Scroll-stopping hook + takeaway + comment CTA..."
                    className="w-full rounded-lg border border-[#E6E3DD] bg-white px-2.5 py-2 text-xs leading-relaxed text-[#141413] placeholder:text-[#9E9A92] focus:border-[#141413] focus:outline-none resize-y"
                  />
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <label
                      htmlFor="studio-add-tag-input"
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-[#141413]"
                    >
                      <Hash className="h-3 w-3 text-[#EA580C]" aria-hidden="true" />
                      <span>Trending hashtags ({activeClip.tags.length})</span>
                    </label>
                    <button
                      type="button"
                      onClick={handleCopyViralPost}
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-[#141413] hover:text-[#EA580C] transition-colors"
                    >
                      {copiedViralPost ? (
                        <>
                          <Check className="h-3 w-3 text-[#16A34A]" aria-hidden="true" />
                          <span className="text-[#16A34A]">Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="h-3 w-3" aria-hidden="true" />
                          <span>Copy all</span>
                        </>
                      )}
                    </button>
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    {activeClip.tags.map((tag) => (
                      <span
                        key={tag}
                        className="inline-flex items-center gap-1 rounded-md border border-[#E6E3DD] bg-white px-2 py-0.5 font-mono text-[11px] text-[#141413]"
                      >
                        <span>#{tag}</span>
                        <button
                          type="button"
                          onClick={() => handleRemoveTag(tag)}
                          aria-label={`Remove hashtag ${tag}`}
                          className="text-[#8C877F] hover:text-[#B91C1C]"
                        >
                          <X className="h-2.5 w-2.5" aria-hidden="true" />
                        </button>
                      </span>
                    ))}
                  </div>

                  <div className="flex items-center gap-1.5">
                    <input
                      id="studio-add-tag-input"
                      type="text"
                      value={tagDraft}
                      onChange={(e) => setTagDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleAddTagsFromDraft();
                        }
                      }}
                      placeholder="Add trending tag (e.g. viral, fyp)..."
                      className="flex-1 min-w-0 rounded-md border border-[#E6E3DD] bg-white px-2.5 py-1.5 text-xs text-[#141413] placeholder:text-[#9E9A92] focus:border-[#141413] focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={handleAddTagsFromDraft}
                      className="rounded-md border border-[#E6E3DD] bg-white px-2.5 py-1.5 text-xs font-medium text-[#141413] hover:bg-[#F4F2EE] whitespace-nowrap"
                    >
                      Add
                    </button>
                  </div>
                </div>

                {activeClip.viralSources && activeClip.viralSources.length > 0 && (
                  <div className="border-t border-[#E6E3DD] pt-2 space-y-1">
                    <p className="text-[10px] font-medium text-[#6B6862]">Trend sources</p>
                    <div className="flex flex-col gap-1">
                      {activeClip.viralSources.slice(0, 3).map((src) => (
                        <a
                          key={src.uri}
                          href={src.uri}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-[11px] text-[#6B6862] hover:text-[#EA580C] truncate"
                        >
                          <ExternalLink className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
                          <span className="truncate">{src.title}</span>
                        </a>
                      ))}
                    </div>
                  </div>
                )}

                {viralCopyError && (
                  <p role="alert" className="text-[11px] font-medium text-[#B91C1C]">
                    {viralCopyError}
                  </p>
                )}
              </div>

              <div className="space-y-1 border-t border-[#EFECE7] pt-3">
                <h3 className="text-xs font-semibold text-[#141413]">
                  Export &amp; publish specs
                </h3>
                <p className="text-[11px] leading-relaxed text-[#6B6862]">
                  Clean {activeClip.aspectRatio} H.264 presets with word-synced captions, ready for
                  Shorts, Reels, and TikTok.
                </p>
              </div>

              <div className="rounded-lg border border-[#E6E3DD] bg-[#FAF9F7] p-3 space-y-1.5 text-xs">
                <div className="flex justify-between">
                  <span className="text-[#6B6862]">Resolution</span>
                  <span className="font-mono font-medium text-[#141413]">
                    {activeClip.aspectRatio === '9:16'
                      ? '1080 × 1920'
                      : activeClip.aspectRatio === '1:1'
                        ? '1080 × 1080'
                        : '1920 × 1080'}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#6B6862]">Duration</span>
                  <span className="font-mono font-medium tabular-nums text-[#141413]">
                    {formatTimecode(activeClip.durationSec)}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-[#6B6862]">Captions</span>
                  <span className="truncate font-medium text-[#141413]">
                    {getCaptionStyleLabel(activeClip.captionStyle)}
                    {resolveCaptionAnimationId(activeClip.captionAnimation) !== 'none'
                      ? ` · ${getCaptionAnimationLabel(activeClip.captionAnimation)}`
                      : ''}
                    {activeClip.captionFontFamily ? ` · ${activeClip.captionFontFamily}` : ''} ({activeClip.words.length} words)
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#6B6862]">Crop</span>
                  <span className="font-mono font-medium tabular-nums text-[#141413]">
                    {formatCropSummary(normalizedCrop)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#6B6862]">Sound effects</span>
                  <span className="font-mono font-medium tabular-nums text-[#141413]">
                    {(activeClip.soundEffects?.length ?? 0) === 0
                      ? 'None'
                      : `${activeClip.soundEffects?.length} ${
                          activeClip.soundEffects?.length === 1 ? 'cue' : 'cues'
                        }`}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#6B6862]">Watermark</span>
                  <span className="font-medium text-[#16A34A]">None</span>
                </div>
              </div>

              {splitActive && activeClip.youtubeVideoId && !activeClip.videoObjectUrl && (
                <p
                  data-testid="export-youtube-split-note"
                  className="rounded-lg border border-[#E6E3DD] bg-[#FAF9F7] px-3 py-2 text-[11px] leading-relaxed text-[#4B4945]"
                >
                  YouTube link active (live split-screen preview). To export a rendered MP4 file or
                  use free local Browser Whisper, attach the downloaded MP4 file.
                </p>
              )}

              <div className="space-y-2 pt-0.5">
                <button
                  type="button"
                  onClick={() => onOpenScheduleModal(activeClip.id)}
                  className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#141413] px-4 py-2.5 text-xs font-medium text-white hover:bg-[#2B2A28] transition-colors"
                >
                  <CalendarPlus className="h-4 w-4" aria-hidden="true" />
                  <span>Schedule to YouTube, TikTok &amp; Reels</span>
                </button>

                <button
                  type="button"
                  data-testid="export-rendered-video-btn"
                  disabled={isExportingVideo}
                  onClick={() => void handleExportVideo()}
                  className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#EA580C] px-4 py-2.5 text-xs font-medium text-white hover:bg-[#D24B08] disabled:opacity-60 transition-colors"
                >
                  {isExportingVideo ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                      <span>Rendering {activeClip.aspectRatio} video ({exportVideoProgress}%)…</span>
                    </>
                  ) : (
                    <>
                      <Download className="h-4 w-4" aria-hidden="true" />
                      <span>
                        Export {activeClip.aspectRatio}{' '}
                        {splitActive ? 'Split-Screen ' : ''}Video (.WebM / .MP4)
                      </span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={handleDownloadSrt}
                  className="flex w-full items-center justify-center gap-2 rounded-lg border border-[#E6E3DD] bg-white px-4 py-2 text-xs font-medium text-[#141413] hover:bg-[#FAF9F7] transition-colors"
                >
                  <Download className="h-4 w-4 text-[#6B6862]" aria-hidden="true" />
                  <span>Download .SRT subtitles</span>
                </button>

                <button
                  type="button"
                  onClick={handleExportBrief}
                  className="flex w-full items-center justify-center gap-2 rounded-lg border border-[#E6E3DD] bg-white px-4 py-2 text-xs font-medium text-[#141413] hover:bg-[#FAF9F7] transition-colors"
                >
                  <Download className="h-4 w-4 text-[#6B6862]" aria-hidden="true" />
                  <span>Export timeline &amp; viral pack (.JSON)</span>
                </button>
              </div>

              {exportNotice && (
                <p role="status" className="text-xs font-medium text-[#16A34A]">
                  {exportNotice}
                </p>
              )}
            </div>
          )}
        </div>
      </aside>

      {isFullscreen && (
        <Suspense fallback={null}>
          <FullscreenReviewModal
            clip={activeClip}
            project={activeProject}
            currentTime={currentTime}
            isPlaying={isPlaying}
            playbackRate={playbackRate}
            showSafeArea={showSafeArea}
            isCropMode={isCropMode}
            ytPlayStartSec={ytPlayStartSec}
            captionSyncOffsetSec={captionSyncOffsetSec}
            animationPreviewNonce={captionAnimPreviewNonce}
            activeWindow={activeWindow}
            colorGrade={colorGrade}
            motion={motion}
            lumetriFilter={lumetriFilter}
            mediaTransform={mediaTransform}
            activeTextOverlays={activeTextOverlays}
            videoRef={videoRef}
            ytIframeRef={ytIframeRef}
            onClose={() => handleSetFullscreen(false)}
            onTogglePlay={handleTogglePlay}
            onSeek={seekToTime}
            onCycleSpeed={handleCycleSpeed}
            onToggleSafeArea={() => setShowSafeArea((prev) => !prev)}
            onToggleCropMode={() => setIsCropMode((prev) => !prev)}
            onToggleMute={() =>
              commitClipEdit((c) => ({ ...c, audioMuted: !c.audioMuted }))
            }
            onNudgeCaptionOffset={(deltaSec) =>
              onUpdateClip(activeClip.id, (c) => ({
                ...c,
                captionSyncOffsetSec: Math.max(
                  -3,
                  Math.min(3, Math.round(((c.captionSyncOffsetSec ?? 0) + deltaSec) * 10) / 10)
                ),
              }))
            }
            onResetCaptionOffset={() =>
              onUpdateClip(activeClip.id, (c) => ({
                ...c,
                captionSyncOffsetSec: 0,
              }))
            }
            onChangeCrop={handleUpdateCropLive}
            onCommitCrop={handleCommitCrop}
            onResetCrop={handleResetCrop}
          />
        </Suspense>
      )}

      {manualModalOpen && activeProject && (
        <Suspense fallback={null}>
          <ManualClipModal
            open={manualModalOpen}
            project={activeProject}
            defaultAspectRatio={activeClip.aspectRatio}
            defaultCaptionStyle={activeClip.captionStyle}
            defaultEditIntensity={activeClip.editIntensity}
            defaultLanguage={activeClip.captionLanguage ?? 'English'}
            onClose={() => setManualModalOpen(false)}
            onClipsAdded={(newClips) => {
              onAddClips(activeProject.id, newClips);
              setSortBy('order');
            }}
          />
        </Suspense>
      )}

      {isSplitSetupOpen && !isFullscreen && (
        <SplitScreenCropOverlay
          config={splitConfig}
          aspectRatio={activeClip.aspectRatio}
          projectId={activeClip.projectId}
          youtubeVideoId={activeClip.youtubeVideoId}
          sourceUrl={activeProject?.sourceUrl}
          videoObjectUrl={activeClip.videoObjectUrl}
          thumbnailUrl={activeClip.thumbnailUrl}
          title={activeClip.title}
          currentTime={currentTime}
          sourceStartSec={activeClip.sourceStartSec}
          sourceEndSec={activeClip.sourceEndSec}
          siblingClipCount={clips.filter((c) => c.projectId === activeClip.projectId).length}
          captionWords={activeWindow.words}
          activeWordId={activeWindow.activeWordId}
          captionStyle={activeClip.captionStyle}
          captionAnimation={activeClip.captionAnimation}
          captionFontFamily={activeClip.captionFontFamily}
          captionPositionY={activeClip.captionPositionY}
          onChange={handleUpdateSplitScreen}
          onSnapCaptionsToSeam={handleSnapCaptionsToSeam}
          onApplyToAllProjectClips={(nextSplit) => {
            const normalized = createEnabledSplitScreenConfig(nextSplit);
            clips
              .filter((c) => c.projectId === activeClip.projectId)
              .forEach((c) => {
                onUpdateClip(c.id, (prev) => ({
                  ...prev,
                  aspectRatio: '9:16',
                  framingLayout: 'split-screen',
                  splitScreen: normalized,
                }));
              });
          }}
          onClose={() => setIsSplitSetupOpen(false)}
        />
      )}
    </div>
  );
}
