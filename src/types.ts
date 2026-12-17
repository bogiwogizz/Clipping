export type WorkspaceTab = 'create' | 'studio' | 'bulk' | 'scheduler' | 'library';

export type SourcePlatform = 'youtube' | 'twitch' | 'kick' | 'upload';

export type SocialPlatform = 'youtube' | 'tiktok' | 'instagram' | 'x';

export type EditIntensity = 'Off' | 'Subtle' | 'Bold' | 'Max';

export type EditingStylePreferenceId =
  | 'viral-sprint'
  | 'standard'
  | 'cinematic-doc'
  | 'podcast-clean';

export type AspectRatioMode = '9:16' | '1:1' | '16:9';

export type FramingLayout = 'speaker-track' | 'split-screen' | 'center-crop';

export type CaptionStyleId = string;

export type CaptionEngineId = 'whisper-local' | 'gemini';

export type WhisperModelSize = 'tiny' | 'base' | 'small';

export type CaptionSource =
  | 'audio-transcribed'
  | 'youtube-audio-scanned'
  | 'video-context'
  | 'whisper-local';

export type CaptionAnimationId =
  | 'none'
  | 'bouncy-pop'
  | 'typewriter'
  | 'word-glow'
  | 'slide-up'
  | 'karaoke-sweep'
  | 'punch-zoom'
  | 'blur-reveal';

export type BulkItemStatus = 'queued' | 'analyzing' | 'completed' | 'failed';

export type ScheduleStatus = 'scheduled' | 'published' | 'draft';

export interface SubtitleWord {
  id: string;
  text: string;
  start: number;
  end: number;
}

export type NleTool = 'select' | 'razor' | 'ripple' | 'rate' | 'type';

export interface TimelineSegment {
  id: string;
  label: string;
  startSec: number;
  endSec: number;
  enabled: boolean;
  speed?: number; // 0.5 to 2.0, defaults to 1
}

export interface TimelineMarker {
  id: string;
  timeSec: number;
  label: string;
}

export type SoundEffectPresetId =
  | 'punch'
  | 'whoosh'
  | 'ding'
  | 'pop'
  | 'riser'
  | 'vine-boom';

export interface SoundEffectCue {
  id: string;
  effectId: SoundEffectPresetId;
  label: string;
  timestampSec: number;
  volume: number; // 0 to 100
  wordId?: string;
  wordText?: string;
}

export interface ColorGrade {
  preset: string;
  exposure: number; // -50 to +50
  contrast: number; // -50 to +50
  saturation: number; // -100 to +100
  temperature: number; // -50 to +50
  vignette: number; // 0 to 100
}

export interface MotionTransform {
  positionY: number; // -25 to +25 (%)
  rotation: number; // -45 to +45 (deg)
  opacity: number; // 0 to 100 (%)
  flipHorizontal: boolean;
}

export interface CropRect {
  top: number; // 0 to 45 (%)
  right: number; // 0 to 45 (%)
  bottom: number; // 0 to 45 (%)
  left: number; // 0 to 45 (%)
  zoomToFill?: boolean; // when true, scales and pans the cropped area to fill the frame
}

export type SplitScreenLayout = 'top-facecam-bottom-gameplay';

export type SplitScreenDividerStyle = 'none' | 'thin-dark' | 'glow';

export interface NormalizedCropBox {
  x: number; // 0 to 1
  y: number; // 0 to 1
  width: number; // 0.08 to 1
  height: number; // 0.08 to 1
}

export interface SplitScreenConfig {
  enabled: boolean;
  layout: SplitScreenLayout;
  splitRatio: number; // default 0.50, range 0.30 to 0.65
  dividerStyle: SplitScreenDividerStyle; // default 'none'
  facecamBox: NormalizedCropBox;
  gameplayBox: NormalizedCropBox;
  facecamZoom: number; // default 1.0, range 1.0 to 2.5
  gameplayZoom: number; // default 1.0, range 1.0 to 2.5
}

export interface TextOverlay {
  id: string;
  text: string;
  positionY: number; // 10 to 90 (%)
  color: string;
  fontSize: number; // 14 to 30
  startSec: number;
  endSec: number;
}

export interface ViralityBreakdown {
  hook: number; // 0-25
  engagement: number; // 0-25
  value: number; // 0-25
  shareability: number; // 0-25
}

export interface DetectedScene {
  id: string;
  timestampSec: number;
  label: string;
  visualCue: string;
}

export interface SourceProject {
  id: string;
  title: string;
  sourcePlatform: SourcePlatform;
  sourceUrl?: string;
  youtubeVideoId?: string;
  channelName?: string;
  fileName?: string;
  videoObjectUrl?: string;
  thumbnailUrl: string;
  durationSec: number;
  createdAt: string;
  summary: string;
  detectedScenes: DetectedScene[];
  clipCount: number;
}

export interface HighlightClip {
  id: string;
  projectId: string;
  sourceTitle: string;
  youtubeVideoId?: string;
  title: string;
  hookTitle: string;
  sceneNotes: string;
  thumbnailUrl: string;
  videoObjectUrl?: string;
  sourceStartSec: number;
  sourceEndSec: number;
  durationSec: number;
  scores: ViralityBreakdown;
  totalScore: number;
  words: SubtitleWord[];
  segments: TimelineSegment[];
  captionStyle: CaptionStyleId;
  captionAnimation?: CaptionAnimationId;
  captionFontFamily?: string;
  captionPositionY: number; // percentage from top (42-84)
  captionWindowSize?: number; // words shown per caption chunk (default 4; Viral Sprint uses 3)
  captionSyncOffsetSec?: number; // -3.0 to +3.0 seconds fine sync nudge
  autoCaptionsEnabled?: boolean;
  captionLanguage?: string;
  captionSource?: CaptionSource;
  whisperModelUsed?: WhisperModelSize;
  editingPresetId?: EditingStylePreferenceId;
  showHookBanner: boolean;
  aspectRatio: AspectRatioMode;
  framingLayout: FramingLayout;
  cropOffsetX: number; // -30 to +30
  zoomLevel: number; // 1.0 to 1.45
  editIntensity: EditIntensity;
  musicVolume: number; // 0-100
  voiceBoost: boolean;
  audioGainDb?: number; // -12 to +12
  audioMuted?: boolean;
  videoHidden?: boolean;
  colorGrade?: ColorGrade;
  motion?: MotionTransform;
  crop?: CropRect;
  splitScreen?: SplitScreenConfig;
  splitScreenFallbackReason?: string;
  markers?: TimelineMarker[];
  textOverlays?: TextOverlay[];
  soundEffects?: SoundEffectCue[];
  autoSfxEnabled?: boolean;
  inPointSec?: number;
  outPointSec?: number;
  description?: string;
  tags: string[];
  viralSources?: Array<{ title: string; uri: string }>;
  createdAt: string;
}

export interface BulkQueueItem {
  id: string;
  title: string;
  sourcePlatform: SourcePlatform;
  sourceUrl?: string;
  fileName?: string;
  fileSizeBytes?: number;
  videoObjectUrl?: string;
  durationSec: number;
  targetClips: number;
  minLengthSec: number;
  maxLengthSec: number;
  editIntensity: EditIntensity;
  captionStyle: CaptionStyleId;
  status: BulkItemStatus;
  progress: number;
  generatedClipIds: string[];
  errorMessage?: string;
  addedAt: string;
  transcriptHint?: string;
  keyframes?: Array<{ timestampSec: number; dataUrl: string }>;
}

export interface ScheduledPost {
  id: string;
  clipId: string;
  clipTitle: string;
  clipThumbnail: string;
  clipDurationSec: number;
  platforms: SocialPlatform[];
  scheduledDate: string; // YYYY-MM-DD
  scheduledTime: string; // HH:mm
  caption: string;
  hashtags: string[];
  status: ScheduleStatus;
  createdAt: string;
}

export interface StudioAppState {
  projects: SourceProject[];
  clips: HighlightClip[];
  bulkQueue: BulkQueueItem[];
  scheduledPosts: ScheduledPost[];
}
