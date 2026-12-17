import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  ChevronDown,
  ChevronUp,
  Clock,
  FileText,
  Film,
  Link2,
  Loader2,
  Sparkles,
  Upload,
} from 'lucide-react';
import type {
  AspectRatioMode,
  CaptionEngineId,
  CaptionSource,
  CaptionStyleId,
  EditIntensity,
  EditingStylePreferenceId,
  FramingLayout,
  HighlightClip,
  SourceProject,
  SubtitleWord,
  WhisperModelSize,
} from '../types';
import {
  analyzeVideoWithAI,
  detectFacecamLayoutWithAI,
  generateAutoCaptionsWithAI,
  resolveYouTubeUrl,
  type ResolvedYouTubePreview,
} from '../services/aiClient';
import {
  cancelBrowserWhisperTranscription,
  transcribePcmWithBrowserWhisper,
  type BrowserWhisperProgress,
} from '../services/browserWhisperClient';
import {
  detectSourcePlatform,
  extractYouTubeVideoId,
  formatDurationLabel,
  isValidVideoUrl,
  normalizeVideoUrl,
} from '../utils/clipEngine';
import { autoAlignWordsToAudioEnvelope } from '../utils/captionSync';
import {
  evictCachedAudioBuffer,
  extractAudioFromObjectUrl,
  extractAudioTrackBase64,
  extractMonoPcmFromBlob,
  extractMonoPcmFromObjectUrl,
  extractMonoPcmFromUrl,
} from '../utils/audioExtractor';
import { normalizeClipWords } from '../utils/wordSyncEngine';
import { groupCaptionStylesByCategory } from '../utils/captionStyles';
import {
  applyEditingPresetToClip,
  EDITING_STYLE_PRESETS,
  getEditingStylePreset,
  loadPreferredEditingPresetId,
  savePreferredEditingPresetId,
} from '../utils/editingPresets';
import { mapWithConcurrency } from '../utils/perfUtils';
import { extractVideoKeyframes } from '../utils/videoFrameExtractor';
import {
  buildManualClipsFromRanges,
  createEmptyManualTimingDraft,
  validateManualTimingRow,
  type ManualTimingDraft,
  type ValidatedManualTiming,
} from '../utils/manualTimingEngine';
import {
  buildAutomatedSoundEffects,
  loadPreferredAutoSfxEnabled,
  savePreferredAutoSfxEnabled,
} from '../utils/soundEffectsEngine';
import {
  CAPTION_PREF_SYNC_EVENT,
  formatWhisperModelLabel,
  loadPreferredCaptionEngine,
  loadPreferredWhisperModel,
  savePreferredCaptionEngine,
  savePreferredWhisperModel,
  sliceNormalizedWordsForClip,
} from '../utils/whisperCaptions';
import { STUDIO_IMAGES } from '../data/seedData';
import {
  applyDetectedFacecamToConfig,
  type ValidatedFacecamDetection,
} from '../utils/facecamDetector';
import {
  createEnabledSplitScreenConfig,
  getSplitScreenSeamPercent,
} from '../utils/splitScreenEngine';
import { ManualTimingList } from './ManualTimingList';
import { CaptionEngineSelector, WhisperProgressBar } from './CaptionEngineSelector';

const CAPTION_STYLE_GROUPS = groupCaptionStylesByCategory();

interface CreateViewProps {
  projects: SourceProject[];
  onProjectCreated: (project: SourceProject, clips: HighlightClip[]) => void;
  onOpenProjectInStudio: (projectId: string) => void;
  onGoToBulk: () => void;
}

const SAMPLE_PODCAST = {
  url: 'https://www.youtube.com/watch?v=OpANpfEjNw8',
  title: 'How I Make $1.2 Million A Year From This Podcast | E94',
  durationSec: 2140,
  transcript:
    'Most creators think posting three times a day requires a twelve person team. In reality, one forty-five minute conversation recorded with good microphones already contains ten standalone stories. The mistake people make is starting their short clip with throat clearing or context instead of the punchline. When we moved our strongest claim to second zero and added clean word-synced captions, average watch time jumped from nineteen seconds to forty-two seconds across YouTube Shorts and TikTok.',
};

export function CreateView({
  projects,
  onProjectCreated,
  onOpenProjectInStudio,
  onGoToBulk,
}: CreateViewProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [sourceUrl, setSourceUrl] = useState('');
  const [sourceTitle, setSourceTitle] = useState('');
  const [transcript, setTranscript] = useState('');
  const [showTranscriptField, setShowTranscriptField] = useState(false);

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [fileDurationSec, setFileDurationSec] = useState<number>(900);
  const [ytPreview, setYtPreview] = useState<ResolvedYouTubePreview | null>(null);
  const [isResolvingUrl, setIsResolvingUrl] = useState(false);

  const [creationMode, setCreationMode] = useState<'auto' | 'manual'>('auto');
  const [manualRows, setManualRows] = useState<ManualTimingDraft[]>(() => [
    createEmptyManualTimingDraft(0, 0, 30),
    createEmptyManualTimingDraft(1, 30, 60),
  ]);
  const [showManualValidation, setShowManualValidation] = useState(false);

  const [editingPresetId, setEditingPresetId] = useState<EditingStylePreferenceId>(() =>
    loadPreferredEditingPresetId()
  );
  const initialPreset = getEditingStylePreset(editingPresetId);
  const [editIntensity, setEditIntensity] = useState<EditIntensity>(initialPreset.editIntensity);
  const [captionStyle, setCaptionStyle] = useState<CaptionStyleId>(initialPreset.captionStyle);
  const [aspectRatio, setAspectRatio] = useState<AspectRatioMode>(initialPreset.aspectRatio);
  const [framingLayout, setFramingLayout] = useState<FramingLayout>(initialPreset.framingLayout);
  const [autoDetectWebcam, setAutoDetectWebcam] = useState<boolean>(true);
  const [clipCount, setClipCount] = useState<number>(10);
  const [autoCaptionsEnabled, setAutoCaptionsEnabled] = useState<boolean>(true);
  const [autoSfxEnabled, setAutoSfxEnabled] = useState<boolean>(() =>
    loadPreferredAutoSfxEnabled()
  );
  const [captionLanguage, setCaptionLanguage] = useState<string>('English');
  const [captionEngine, setCaptionEngine] = useState<CaptionEngineId>(() =>
    loadPreferredCaptionEngine()
  );
  const [whisperModelSize, setWhisperModelSize] = useState<WhisperModelSize>(() =>
    loadPreferredWhisperModel()
  );
  const [whisperProgress, setWhisperProgress] = useState<BrowserWhisperProgress | null>(null);
  const whisperAbortRef = useRef<AbortController | null>(null);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    const syncPrefs = () => {
      setCaptionEngine(loadPreferredCaptionEngine());
      setWhisperModelSize(loadPreferredWhisperModel());
    };
    window.addEventListener(CAPTION_PREF_SYNC_EVENT, syncPrefs);
    return () => {
      isMountedRef.current = false;
      window.removeEventListener(CAPTION_PREF_SYNC_EVENT, syncPrefs);
      if (whisperAbortRef.current) {
        whisperAbortRef.current.abort();
        whisperAbortRef.current = null;
        cancelBrowserWhisperTranscription();
      }
    };
  }, []);

  const handleChangeCaptionEngine = (nextEngine: CaptionEngineId) => {
    setCaptionEngine(nextEngine);
    savePreferredCaptionEngine(nextEngine);
  };

  const handleChangeWhisperModel = (nextModel: WhisperModelSize) => {
    setWhisperModelSize(nextModel);
    savePreferredWhisperModel(nextModel);
  };

  const handleCancelWhisper = () => {
    whisperAbortRef.current?.abort();
    cancelBrowserWhisperTranscription();
    setWhisperProgress(null);
  };

  const handleSelectEditingPreset = (presetId: EditingStylePreferenceId) => {
    const preset = getEditingStylePreset(presetId);
    setEditingPresetId(preset.id);
    setEditIntensity(preset.editIntensity);
    setCaptionStyle(preset.captionStyle);
    setAspectRatio(preset.aspectRatio);
    savePreferredEditingPresetId(preset.id);
  };

  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [analysisStep, setAnalysisStep] = useState<1 | 2 | 3>(1);
  const [progressStage, setProgressStage] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [whisperFallbackAvailable, setWhisperFallbackAvailable] = useState(false);

  // Auto-resolve pasted YouTube links to show the real video thumbnail, title, and channel
  useEffect(() => {
    const trimmed = sourceUrl.trim();
    const videoId = extractYouTubeVideoId(trimmed);
    if (!videoId) {
      setYtPreview(null);
      setIsResolvingUrl(false);
      return;
    }

    let cancelled = false;
    setIsResolvingUrl(true);
    const timer = window.setTimeout(async () => {
      const resolved = await resolveYouTubeUrl(normalizeVideoUrl(trimmed));
      if (!cancelled) {
        setYtPreview(resolved);
        setIsResolvingUrl(false);
      }
    }, 280);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [sourceUrl]);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setSelectedFile(file);
    setSourceUrl('');
    setYtPreview(null);
    setSourceTitle(file.name.replace(/\.[^/.]+$/, '').replace(/[-_]+/g, ' '));
    setErrorMessage(null);
  };

  const handleLoadSample = () => {
    setSelectedFile(null);
    setSourceUrl(SAMPLE_PODCAST.url);
    setSourceTitle(SAMPLE_PODCAST.title);
    setFileDurationSec(SAMPLE_PODCAST.durationSec);
    setTranscript(SAMPLE_PODCAST.transcript);
    setShowTranscriptField(true);
    setErrorMessage(null);
  };

  const runAnalysis = async (engineOverride?: CaptionEngineId) => {
    setErrorMessage(null);
    setWhisperFallbackAvailable(false);

    const effectiveEngine = engineOverride ?? captionEngine;
    const normalizedUrl = normalizeVideoUrl(sourceUrl);
    const trimmedTranscript = transcript.trim();

    if (creationMode === 'manual') {
      setShowManualValidation(true);
      if (!selectedFile && !normalizedUrl) {
        setErrorMessage(
          'Paste a YouTube, Twitch, or Kick link, or upload a video file to extract manual timing clips.'
        );
        return;
      }
      if (!selectedFile && normalizedUrl && !isValidVideoUrl(normalizedUrl)) {
        setErrorMessage('Enter a valid YouTube, Twitch, Kick, or video URL.');
        return;
      }

      // First validate basic timestamp syntax before scanning media
      const preValidated: ValidatedManualTiming[] = [];
      for (let i = 0; i < manualRows.length; i += 1) {
        const check = validateManualTimingRow(manualRows[i], i);
        if (!check.valid || !check.timing) {
          setErrorMessage(`Fix timing #${i + 1}: ${check.error}`);
          return;
        }
        preValidated.push(check.timing);
      }

      setIsAnalyzing(true);
      setAnalysisStep(1);
      let videoObjectUrl: string | undefined;
      try {
        let keyframes: Array<{ timestampSec: number; dataUrl: string }> | undefined;
        let thumbnailUrl: string | undefined = ytPreview?.thumbnailUrl;
        let resolvedDuration = Math.max(
          fileDurationSec,
          ...preValidated.map((t) => Math.ceil(t.endSec))
        );
        let resolvedYt = ytPreview;

        if (selectedFile) {
          setAnalysisStep(1);
          setProgressStage('1/3 Preparing uploaded video & capturing thumbnails...');
          videoObjectUrl = URL.createObjectURL(selectedFile);
          const extracted = await extractVideoKeyframes(selectedFile, Math.min(6, Math.max(3, preValidated.length)));
          resolvedDuration = extracted.durationSec;
          keyframes = extracted.keyframes;
          thumbnailUrl = extracted.thumbnailUrl || undefined;

          // Re-validate against actual uploaded file duration
          for (let i = 0; i < manualRows.length; i += 1) {
            const boundCheck = validateManualTimingRow(manualRows[i], i, {
              maxDurationSec: resolvedDuration,
            });
            if (!boundCheck.valid || !boundCheck.timing) {
              throw new Error(`Timing #${i + 1}: ${boundCheck.error}`);
            }
            preValidated[i] = boundCheck.timing;
          }
        } else if (normalizedUrl && extractYouTubeVideoId(normalizedUrl) && !resolvedYt) {
          setAnalysisStep(1);
          setProgressStage('1/3 Resolving YouTube video metadata...');
          resolvedYt = await resolveYouTubeUrl(normalizedUrl);
          if (resolvedYt) {
            thumbnailUrl = resolvedYt.thumbnailUrl;
          }
        }

        const platform = selectedFile ? 'upload' : detectSourcePlatform(normalizedUrl);
        const projectId = `proj-manual-${Date.now()}`;
        const resolvedTitle =
          sourceTitle.trim() ||
          resolvedYt?.title ||
          (selectedFile
            ? selectedFile.name.replace(/\.[^/.]+$/, '')
            : 'Manual Timing Clip Session');

        const captionsByTimingId: Record<
          string,
          {
            words: SubtitleWord[];
            captionSource: CaptionSource;
            whisperModelUsed?: WhisperModelSize;
          }
        > = {};

        const remoteMediaUrl =
          !videoObjectUrl && normalizedUrl && !extractYouTubeVideoId(normalizedUrl)
            ? normalizedUrl
            : undefined;
        const canListen = Boolean(
          videoObjectUrl || remoteMediaUrl || resolvedYt?.youtubeVideoId
        );

        if (autoCaptionsEnabled && canListen) {
          setAnalysisStep(2);
          if ((videoObjectUrl || remoteMediaUrl) && effectiveEngine === 'whisper-local') {
            const abortCtrl = new AbortController();
            whisperAbortRef.current = abortCtrl;
            let completed = 0;
            const modelLabel = formatWhisperModelLabel(whisperModelSize);
            setProgressStage(
              `2/3 Transcribing locally with ${modelLabel} (0/${preValidated.length} clips)...`
            );
            const sliceErrors: string[] = [];
            for (const item of preValidated) {
              if (abortCtrl.signal.aborted) {
                const abortErr = new Error('Local Whisper transcription cancelled.');
                abortErr.name = 'AbortError';
                throw abortErr;
              }
              try {
                setWhisperProgress({
                  phase: 'extracting-audio',
                  progressPercent: 8,
                  backend: 'wasm',
                  detail: `Extracting 16kHz mono audio slice for "${item.title}"...`,
                });
                const pcmTrack = videoObjectUrl
                  ? await extractMonoPcmFromObjectUrl(videoObjectUrl, {
                      startSec: item.startSec,
                      endSec: item.endSec,
                      maxDurationSec: 120,
                    })
                  : await extractMonoPcmFromUrl(remoteMediaUrl!, {
                      startSec: item.startSec,
                      endSec: item.endSec,
                      maxDurationSec: 120,
                      signal: abortCtrl.signal,
                    });

                const localResult = await transcribePcmWithBrowserWhisper({
                  pcm16k: pcmTrack.pcm16k,
                  durationSec: item.durationSec,
                  modelSize: whisperModelSize,
                  language: captionLanguage,
                  idPrefix: `manual-${item.id}`,
                  signal: abortCtrl.signal,
                  onProgress: (prog) => setWhisperProgress(prog),
                });
                captionsByTimingId[item.id] = {
                  words: normalizeClipWords(localResult.words, item.durationSec),
                  captionSource: 'whisper-local',
                  whisperModelUsed: localResult.modelSize,
                };
              } catch (sliceErr: unknown) {
                if (sliceErr instanceof Error && sliceErr.name === 'AbortError') {
                  throw sliceErr;
                }
                const msg =
                  sliceErr instanceof Error
                    ? sliceErr.message
                    : 'Browser Whisper failed to transcribe this clip slice.';
                sliceErrors.push(`${item.title}: ${msg}`);
              } finally {
                completed += 1;
                setProgressStage(
                  `2/3 Transcribing locally with ${modelLabel} (${completed}/${preValidated.length} clips ready)...`
                );
              }
            }
            setWhisperProgress(null);
            whisperAbortRef.current = null;
            if (sliceErrors.length > 0) {
              throw new Error(
                sliceErrors.length === 1
                  ? sliceErrors[0]
                  : `Browser Whisper failed on ${sliceErrors.length}/${preValidated.length} clips: ${sliceErrors[0]}`
              );
            }
          } else {
            let completed = 0;
            const sliceErrors: string[] = [];
            setProgressStage(
              `2/3 Listening & syncing captions (0/${preValidated.length} timing clips)...`
            );
            await mapWithConcurrency(preValidated, 3, async (item) => {
              try {
                let audioBase64: string | undefined;
                let audioMimeType: string | undefined;
                let speechEnvelope: number[] | undefined;
                let envelopeFrameSec = 0.05;
                if (videoObjectUrl) {
                  const slice = await extractAudioFromObjectUrl(videoObjectUrl, {
                    startSec: item.startSec,
                    endSec: item.endSec,
                    maxDurationSec: 90,
                  });
                  audioBase64 = slice.audioBase64;
                  audioMimeType = slice.audioMimeType;
                  speechEnvelope = slice.speechEnvelope;
                  envelopeFrameSec = slice.envelopeFrameSec;
                }

                if (audioBase64 || resolvedYt?.youtubeVideoId) {
                  const res = await generateAutoCaptionsWithAI({
                    clipId: `manual-${item.id}`,
                    clipTitle: item.title,
                    sourceTitle: resolvedTitle,
                    durationSec: item.durationSec,
                    language: captionLanguage,
                    youtubeVideoId: audioBase64 ? undefined : resolvedYt?.youtubeVideoId,
                    sourceStartSec: item.startSec,
                    sourceEndSec: item.endSec,
                    audioBase64,
                    audioMimeType,
                  });
                  const alignedWords =
                    speechEnvelope && speechEnvelope.length >= 10
                      ? autoAlignWordsToAudioEnvelope(
                          res.words,
                          speechEnvelope,
                          item.durationSec,
                          envelopeFrameSec
                        ).words
                      : res.words;
                  captionsByTimingId[item.id] = {
                    words: normalizeClipWords(alignedWords, item.durationSec),
                    captionSource: res.captionSource,
                  };
                }
              } catch (sliceErr: unknown) {
                const msg =
                  sliceErr instanceof Error
                    ? sliceErr.message
                    : 'Auto-captioning failed for this timing.';
                sliceErrors.push(`${item.title}: ${msg}`);
              } finally {
                completed += 1;
                setProgressStage(
                  `2/3 Listening & syncing captions (${completed}/${preValidated.length} clips ready)...`
                );
              }
            });
            if (sliceErrors.length > 0) {
              throw new Error(
                sliceErrors.length === 1
                  ? sliceErrors[0]
                  : `Auto-captioning failed on ${sliceErrors.length}/${preValidated.length} clips: ${sliceErrors[0]}`
              );
            }
          }
        }

        setAnalysisStep(3);
        setProgressStage('3/3 Building manual timing clips in Studio...');

        const project: SourceProject = {
          id: projectId,
          title: resolvedTitle,
          sourcePlatform: platform,
          sourceUrl: resolvedYt?.canonicalUrl || normalizedUrl || undefined,
          youtubeVideoId: resolvedYt?.youtubeVideoId,
          channelName: resolvedYt?.channelName,
          fileName: selectedFile?.name,
          videoObjectUrl,
          thumbnailUrl: thumbnailUrl || STUDIO_IMAGES.podcastWide,
          durationSec: resolvedDuration,
          createdAt: new Date().toISOString(),
          summary: `Extracted ${preValidated.length} manual timing ${
            preValidated.length === 1 ? 'clip' : 'clips'
          } for editing in Studio.`,
          detectedScenes: preValidated.map((item, idx) => ({
            id: `${projectId}-sc-${idx + 1}`,
            timestampSec: item.startSec,
            label: item.title,
            visualCue: 'User-specified manual timing range.',
          })),
          clipCount: preValidated.length,
        };

        const thumbnailsByTimingId: Record<string, string> = {};
        if (keyframes && keyframes.length > 0) {
          preValidated.forEach((item, idx) => {
            thumbnailsByTimingId[item.id] = keyframes![idx % keyframes!.length].dataUrl;
          });
        }

        let detectedWebcam: ValidatedFacecamDetection | null = null;
        if (framingLayout === 'split-screen' && autoDetectWebcam) {
          setProgressStage('3/3 Scanning source video for streamer webcam...');
          try {
            detectedWebcam = await detectFacecamLayoutWithAI({
              sourceVideoId: projectId,
              projectId,
              youtubeVideoId: resolvedYt?.youtubeVideoId,
              sourceUrl: resolvedYt?.canonicalUrl || normalizedUrl || undefined,
              fileName: selectedFile?.name,
              fileSize: selectedFile?.size,
              videoObjectUrl,
              thumbnailUrl: thumbnailUrl || undefined,
              startSec: preValidated[0]?.startSec ?? 0,
              endSec: preValidated[0]?.endSec ?? 30,
              existingKeyframes: keyframes,
            });
          } catch {
            // Fall back cleanly to default split boxes if Vision fails or has no key
            detectedWebcam = null;
          }
        }

        const isSplitMode = framingLayout === 'split-screen';
        const effectiveAspectRatio: AspectRatioMode = isSplitMode ? '9:16' : aspectRatio;
        const activeSplitConfig = isSplitMode
          ? detectedWebcam?.applicable
            ? applyDetectedFacecamToConfig(
                createEnabledSplitScreenConfig(),
                detectedWebcam
              )
            : createEnabledSplitScreenConfig()
          : undefined;
        const fallbackReason =
          isSplitMode && autoDetectWebcam && !detectedWebcam?.applicable
            ? detectedWebcam?.statusMessage ||
              'Auto-detect could not confirm a webcam corner — click a corner preset or drag Box 1.'
            : undefined;
        const effectiveCaptionStyle: CaptionStyleId =
          isSplitMode && detectedWebcam?.applicable ? 'streamer-seam-pop' : captionStyle;

        const clips = buildManualClipsFromRanges({
          project,
          timings: preValidated,
          aspectRatio: effectiveAspectRatio,
          framingLayout,
          splitScreen: activeSplitConfig,
          captionStyle: effectiveCaptionStyle,
          editIntensity,
          autoCaptionsEnabled,
          autoSfxEnabled,
          captionLanguage,
          captionsByTimingId,
          thumbnailsByTimingId,
        }).map((clip) => ({
          ...applyEditingPresetToClip(clip, editingPresetId),
          captionStyle: effectiveCaptionStyle,
          editIntensity,
          aspectRatio: effectiveAspectRatio,
          framingLayout,
          splitScreen: activeSplitConfig,
          splitScreenFallbackReason: fallbackReason,
          ...(effectiveCaptionStyle === 'streamer-seam-pop'
            ? {
                captionPositionY: getSplitScreenSeamPercent(activeSplitConfig),
                captionWindowSize: 1,
              }
            : {}),
        }));

        if (!isMountedRef.current) {
          if (videoObjectUrl) {
            evictCachedAudioBuffer(videoObjectUrl);
            URL.revokeObjectURL(videoObjectUrl);
          }
          return;
        }
        onProjectCreated(project, clips);
        setSourceUrl('');
        setSourceTitle('');
        setTranscript('');
        setSelectedFile(null);
        setYtPreview(null);
        setShowManualValidation(false);
      } catch (err: unknown) {
        if (videoObjectUrl) {
          evictCachedAudioBuffer(videoObjectUrl);
          URL.revokeObjectURL(videoObjectUrl);
        }
        const isAbort = err instanceof Error && err.name === 'AbortError';
        if (!isAbort && effectiveEngine === 'whisper-local') {
          setWhisperFallbackAvailable(true);
        }
        setErrorMessage(
          err instanceof Error
            ? err.message
            : 'Unable to extract manual timing clips. Please check your timings and try again.'
        );
      } finally {
        whisperAbortRef.current = null;
        setWhisperProgress(null);
        setIsAnalyzing(false);
        setProgressStage('');
      }
      return;
    }

    if (!selectedFile && !normalizedUrl && !trimmedTranscript) {
      setErrorMessage(
        'Paste a YouTube, Twitch, or Kick link, upload a video file, or enter a transcript to detect highlights.'
      );
      return;
    }

    if (!selectedFile && normalizedUrl && !isValidVideoUrl(normalizedUrl)) {
      setErrorMessage('Enter a valid YouTube, Twitch, Kick, or video URL.');
      return;
    }

    setIsAnalyzing(true);
    setAnalysisStep(1);
    let stageTimer: number | null = null;
    let videoObjectUrl: string | undefined;
    try {
      let keyframes: Array<{ timestampSec: number; dataUrl: string }> | undefined;
      let audioBase64: string | undefined;
      let audioMimeType: string | undefined;
      let analyzedWindowSec: number | undefined;
      let thumbnailUrl: string | undefined = ytPreview?.thumbnailUrl;
      let resolvedDuration = fileDurationSec;

      let whisperFullWords: SubtitleWord[] | null = null;
      let whisperTranscriptText: string | undefined;

      if (selectedFile) {
        setAnalysisStep(1);
        setProgressStage('1/3 Scanning video frames for visual scene shifts...');
        videoObjectUrl = URL.createObjectURL(selectedFile);
        const extracted = await extractVideoKeyframes(selectedFile, 4);
        resolvedDuration = extracted.durationSec;
        keyframes = extracted.keyframes;
        thumbnailUrl = extracted.thumbnailUrl || undefined;

        setAnalysisStep(2);
        if (autoCaptionsEnabled && effectiveEngine === 'whisper-local') {
          const modelLabel = formatWhisperModelLabel(whisperModelSize);
          setProgressStage(`2/3 Transcribing audio locally with ${modelLabel}...`);
          setWhisperProgress({
            phase: 'extracting-audio',
            progressPercent: 8,
            backend: 'wasm',
            detail: 'Decoding audio track to 16kHz mono PCM...',
          });
          const pcmTrack = await extractMonoPcmFromBlob(selectedFile, {
            maxDurationSec: 180,
          });
          analyzedWindowSec = pcmTrack.durationSec;
          const abortCtrl = new AbortController();
          whisperAbortRef.current = abortCtrl;
          const localResult = await transcribePcmWithBrowserWhisper({
            pcm16k: pcmTrack.pcm16k,
            durationSec: pcmTrack.durationSec,
            modelSize: whisperModelSize,
            language: captionLanguage,
            idPrefix: `wh-full-${Date.now()}`,
            signal: abortCtrl.signal,
            onProgress: (prog) => setWhisperProgress(prog),
          });
          whisperFullWords = localResult.words;
          whisperTranscriptText = localResult.text;
          setWhisperProgress(null);
          whisperAbortRef.current = null;
        } else {
          setProgressStage('2/3 Listening to the video audio track for spoken words...');
          const extractedAudio = await extractAudioTrackBase64(selectedFile, {
            maxDurationSec: 120,
          });
          audioBase64 = extractedAudio.audioBase64;
          audioMimeType = extractedAudio.audioMimeType;
          analyzedWindowSec = extractedAudio.durationSec;
        }
      } else if (
        autoCaptionsEnabled &&
        effectiveEngine === 'whisper-local' &&
        normalizedUrl &&
        !extractYouTubeVideoId(normalizedUrl)
      ) {
        setAnalysisStep(2);
        const modelLabel = formatWhisperModelLabel(whisperModelSize);
        setProgressStage(`2/3 Extracting remote audio locally for ${modelLabel}...`);
        const abortCtrl = new AbortController();
        whisperAbortRef.current = abortCtrl;
        setWhisperProgress({
          phase: 'extracting-audio',
          progressPercent: 8,
          backend: 'wasm',
          detail: 'Extracting remote audio track via server proxy...',
        });
        const pcmTrack = await extractMonoPcmFromUrl(normalizedUrl, {
          maxDurationSec: 180,
          signal: abortCtrl.signal,
        });
        analyzedWindowSec = pcmTrack.durationSec;
        const localResult = await transcribePcmWithBrowserWhisper({
          pcm16k: pcmTrack.pcm16k,
          durationSec: pcmTrack.durationSec,
          modelSize: whisperModelSize,
          language: captionLanguage,
          idPrefix: `wh-remote-${Date.now()}`,
          signal: abortCtrl.signal,
          onProgress: (prog) => setWhisperProgress(prog),
        });
        whisperFullWords = localResult.words;
        whisperTranscriptText = localResult.text;
        setWhisperProgress(null);
        whisperAbortRef.current = null;
      }

      const platform = selectedFile ? 'upload' : detectSourcePlatform(normalizedUrl);
      if (selectedFile || whisperFullWords) {
        setAnalysisStep(3);
        setProgressStage(
          whisperFullWords
            ? '3/3 Detecting viral highlights & syncing local Whisper captions...'
            : audioBase64
              ? '3/3 Transcribing spoken words & generating word-synced captions...'
              : '3/3 Generating highlights & word-synced captions...'
        );
      } else {
        setAnalysisStep(1);
        setProgressStage('1/3 Scanning video scenes...');
        stageTimer = window.setTimeout(() => {
          setAnalysisStep(2);
          setProgressStage('2/3 Listening to spoken words in the video...');
          stageTimer = window.setTimeout(() => {
            setAnalysisStep(3);
            setProgressStage('3/3 Generating highlights & word-synced captions...');
          }, 2600);
        }, 1600);
      }

      const resolvedTitle =
        sourceTitle.trim() ||
        ytPreview?.title ||
        (selectedFile
          ? selectedFile.name.replace(/\.[^/.]+$/, '')
          : normalizedUrl
            ? ''
            : 'Custom Transcript Clip Session');

      const isSplitMode = framingLayout === 'split-screen';
      const effectiveAspectRatio: AspectRatioMode = isSplitMode ? '9:16' : aspectRatio;
      const baseSplitScreen = isSplitMode ? createEnabledSplitScreenConfig() : undefined;

      const { project, clips } = await analyzeVideoWithAI({
        sourceTitle: resolvedTitle,
        sourcePlatform: platform,
        sourceUrl: normalizedUrl || undefined,
        fileName: selectedFile?.name,
        videoObjectUrl,
        thumbnailUrl,
        durationSec: resolvedDuration,
        analyzedWindowSec,
        transcript: trimmedTranscript || whisperTranscriptText || undefined,
        clipCount,
        minDurationSec: 25,
        maxDurationSec: 55,
        editIntensity,
        captionStyle,
        aspectRatio: effectiveAspectRatio,
        framingLayout,
        splitScreen: baseSplitScreen,
        editingPresetId,
        autoCaptionsEnabled,
        autoSfxEnabled,
        language: captionLanguage,
        keyframes,
        audioBase64,
        audioMimeType,
      });

      // Run Facecam Auto-Detect ONCE per video AFTER clip timestamps are known so YouTube stream
      // scanning targets the actual first clip window instead of intro title screens.
      let detectedWebcam: ValidatedFacecamDetection | null = null;
      if (isSplitMode && autoDetectWebcam && clips.length > 0) {
        setAnalysisStep(3);
        setProgressStage('3/3 Scanning clip video for streamer webcam...');
        try {
          const firstClip = clips[0];
          detectedWebcam = await detectFacecamLayoutWithAI({
            sourceVideoId: project.id,
            projectId: project.id,
            youtubeVideoId:
              project.youtubeVideoId ||
              ytPreview?.youtubeVideoId ||
              (normalizedUrl ? extractYouTubeVideoId(normalizedUrl) || undefined : undefined),
            sourceUrl: project.sourceUrl || normalizedUrl || undefined,
            fileName: selectedFile?.name,
            fileSize: selectedFile?.size,
            videoObjectUrl,
            thumbnailUrl: project.thumbnailUrl || thumbnailUrl,
            startSec: firstClip.sourceStartSec,
            endSec: firstClip.sourceEndSec,
            existingKeyframes: keyframes,
          });
        } catch {
          detectedWebcam = null;
        }
      }

      const resolvedSplitScreen = isSplitMode
        ? detectedWebcam?.applicable
          ? applyDetectedFacecamToConfig(createEnabledSplitScreenConfig(), detectedWebcam)
          : createEnabledSplitScreenConfig()
        : undefined;
      const splitFallbackReason =
        isSplitMode && autoDetectWebcam && !detectedWebcam?.applicable
          ? detectedWebcam?.statusMessage ||
            'Auto-detect could not confirm a webcam corner — click a corner preset or drag Box 1.'
          : undefined;
      const seamPercent = resolvedSplitScreen
        ? getSplitScreenSeamPercent(resolvedSplitScreen)
        : 50;

      const finalClips = clips.map((clip) => {
        const sliced = whisperFullWords
          ? normalizeClipWords(
              sliceNormalizedWordsForClip(
                whisperFullWords,
                clip.sourceStartSec,
                clip.sourceEndSec,
                `${clip.id}-wh`
              ),
              clip.durationSec
            )
          : [];
        const withWhisper =
          sliced.length > 0
            ? {
                ...clip,
                words: sliced,
                captionSource: 'whisper-local' as const,
                whisperModelUsed: whisperModelSize,
                captionSyncOffsetSec: 0,
                soundEffects: buildAutomatedSoundEffects(sliced, clip.durationSec, {
                  intensity: clip.editIntensity,
                  enabled: clip.autoSfxEnabled !== false,
                }),
              }
            : clip;

        if (!isSplitMode) {
          return withWhisper;
        }

        const shouldUseSeamCaptions = Boolean(detectedWebcam?.applicable);
        return {
          ...withWhisper,
          framingLayout: 'split-screen' as const,
          aspectRatio: '9:16' as const,
          splitScreen: resolvedSplitScreen,
          splitScreenFallbackReason: splitFallbackReason,
          ...(shouldUseSeamCaptions || withWhisper.captionStyle === 'streamer-seam-pop'
            ? {
                captionStyle: 'streamer-seam-pop' as const,
                captionPositionY: seamPercent,
                captionWindowSize: 1,
              }
            : {}),
        };
      });

      if (!isMountedRef.current) {
        if (videoObjectUrl) {
          evictCachedAudioBuffer(videoObjectUrl);
          URL.revokeObjectURL(videoObjectUrl);
        }
        return;
      }

      onProjectCreated(project, finalClips);
      setSourceUrl('');
      setSourceTitle('');
      setTranscript('');
      setSelectedFile(null);
      setYtPreview(null);
    } catch (err: unknown) {
      if (videoObjectUrl) {
        evictCachedAudioBuffer(videoObjectUrl);
        URL.revokeObjectURL(videoObjectUrl);
      }
      const isAbort = err instanceof Error && err.name === 'AbortError';
      if (!isAbort && effectiveEngine === 'whisper-local') {
        setWhisperFallbackAvailable(true);
      }
      setErrorMessage(
        err instanceof Error ? err.message : 'Unable to analyze video. Please try again.'
      );
    } finally {
      if (stageTimer) window.clearTimeout(stageTimer);
      whisperAbortRef.current = null;
      setWhisperProgress(null);
      setIsAnalyzing(false);
      setProgressStage('');
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void runAnalysis();
  };

  return (
    <div className="mx-auto max-w-[1040px] px-6 py-10 lg:py-14 space-y-12">
      {/* Hero Ingest Canvas matching SupoClip's clean studio rhythm */}
      <section aria-labelledby="create-heading" className="max-w-[780px] mx-auto">
        <div className="text-center space-y-3 mb-8">
          <h1
            id="create-heading"
            className="text-3xl sm:text-4xl font-bold tracking-tight text-[#141413]"
          >
            Long videos into ready-to-post clips.
          </h1>
          <p className="text-[15px] leading-relaxed text-[#6B6862] max-w-[580px] mx-auto [text-wrap:balance]">
            Paste a YouTube, Twitch, or Kick link, or drop your own recording. Cutline detects up
            to 10 high-retention clips, crops to 9:16, builds word-synced captions, and auto-writes
            viral descriptions with trending social tags.
          </p>
        </div>

        <form
          onSubmit={handleSubmit}
          noValidate
          className="rounded-xl border border-[#E6E3DD] bg-white p-5 sm:p-6 shadow-[0_1px_2px_rgba(20,20,19,0.04)] space-y-5"
        >
          {/* Extraction Mode Switcher: AI Auto Detect vs Manual Timings */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EFECE7] pb-4">
            <div
              role="group"
              aria-label="Clip extraction mode"
              className="inline-flex rounded-lg bg-[#F4F2EE] p-1"
            >
              <button
                type="button"
                aria-pressed={creationMode === 'auto'}
                onClick={() => {
                  setCreationMode('auto');
                  setErrorMessage(null);
                }}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  creationMode === 'auto'
                    ? 'bg-white text-[#141413] shadow-xs'
                    : 'text-[#6B6862] hover:text-[#141413]'
                }`}
              >
                <Sparkles className="h-3.5 w-3.5 text-[#EA580C]" aria-hidden="true" />
                <span>AI Auto Detect</span>
              </button>
              <button
                type="button"
                aria-pressed={creationMode === 'manual'}
                onClick={() => {
                  setCreationMode('manual');
                  setErrorMessage(null);
                }}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  creationMode === 'manual'
                    ? 'bg-white text-[#141413] shadow-xs'
                    : 'text-[#6B6862] hover:text-[#141413]'
                }`}
              >
                <Clock className="h-3.5 w-3.5 text-[#EA580C]" aria-hidden="true" />
                <span>Manual Timings</span>
              </button>
            </div>

            <span className="text-xs text-[#6B6862]">
              {creationMode === 'manual'
                ? 'Choose exact start & end timestamps to cut your own clips'
                : 'Let AI find high-retention highlights automatically'}
            </span>
          </div>

          {/* Prominent Output Layout Selector right above Generate */}
          <div className="rounded-lg border border-[#EFECE7] bg-[#FAF9F7] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold text-[#141413]">Layout:</span>
              <div
                role="group"
                aria-label="Output framing layout"
                className="inline-flex rounded-lg bg-[#EAE6DE] p-0.5"
              >
                <button
                  type="button"
                  aria-pressed={framingLayout !== 'split-screen'}
                  onClick={() => setFramingLayout('speaker-track')}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                    framingLayout !== 'split-screen'
                      ? 'bg-white text-[#141413] shadow-xs'
                      : 'text-[#6B6862] hover:text-[#141413]'
                  }`}
                >
                  Single Frame
                </button>
                <button
                  type="button"
                  data-testid="create-gaming-split-btn"
                  aria-pressed={framingLayout === 'split-screen'}
                  onClick={() => {
                    setFramingLayout('split-screen');
                    setAspectRatio('9:16');
                  }}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                    framingLayout === 'split-screen'
                      ? 'bg-[#141413] text-white shadow-xs'
                      : 'text-[#6B6862] hover:text-[#141413]'
                  }`}
                >
                  Gaming Split (Facecam Top + Gameplay Bottom)
                </button>
              </div>
            </div>

            {framingLayout === 'split-screen' && (
              <label className="inline-flex items-center gap-1.5 cursor-pointer text-xs font-medium text-[#141413]">
                <input
                  type="checkbox"
                  data-testid="create-auto-detect-webcam-checkbox"
                  checked={autoDetectWebcam}
                  onChange={(e) => setAutoDetectWebcam(e.target.checked)}
                  className="h-3.5 w-3.5 accent-[#EA580C] rounded"
                />
                <span>Auto-detect streamer webcam</span>
              </label>
            )}
          </div>

          <div className="space-y-3">
            <label htmlFor="video-url-input" className="sr-only">
              Video link
            </label>
            <div className="flex flex-col sm:flex-row gap-2.5">
              <div className="relative flex-1">
                <Link2
                  className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#8C877F]"
                  aria-hidden="true"
                />
                <input
                  id="video-url-input"
                  type="text"
                  inputMode="url"
                  value={sourceUrl}
                  onChange={(e) => {
                    setSourceUrl(e.target.value);
                    if (selectedFile) setSelectedFile(null);
                    setErrorMessage(null);
                  }}
                  placeholder="Paste a YouTube, Twitch, or Kick VOD link..."
                  disabled={isAnalyzing}
                  className="w-full rounded-lg border border-[#E6E3DD] bg-[#FAF9F7] pl-10 pr-4 py-3 text-sm text-[#141413] placeholder:text-[#9E9A92] focus:border-[#141413] focus:bg-white focus:outline-none transition-colors"
                />
              </div>

              <button
                type="submit"
                disabled={isAnalyzing}
                className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#141413] px-5 py-3 text-sm font-medium text-white hover:bg-[#2B2A28] disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
              >
                {isAnalyzing ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    <span>
                      {creationMode === 'manual' ? 'Extracting clips' : 'Detecting scenes'}
                    </span>
                  </>
                ) : (
                  <>
                    <span>
                      {creationMode === 'manual'
                        ? `Extract ${manualRows.length} timed ${
                            manualRows.length === 1 ? 'clip' : 'clips'
                          }`
                        : 'Generate clips'}
                    </span>
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </>
                )}
              </button>
            </div>

            {(isResolvingUrl || ytPreview) && !selectedFile && (
              <div className="flex items-center gap-3 rounded-lg border border-[#E6E3DD] bg-[#FAF9F7] p-2.5">
                {isResolvingUrl ? (
                  <div className="flex items-center gap-2 px-1.5 py-1 text-xs text-[#6B6862]">
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-[#EA580C]" aria-hidden="true" />
                    <span>Fetching YouTube video details...</span>
                  </div>
                ) : ytPreview ? (
                  <>
                    <img
                      src={ytPreview.thumbnailUrl}
                      alt={ytPreview.title}
                      referrerPolicy="no-referrer"
                      className="h-12 w-20 shrink-0 rounded object-cover bg-[#141413]"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-semibold text-[#141413] truncate">
                        {ytPreview.title}
                      </p>
                      <p className="mt-0.5 text-[11px] text-[#6B6862] truncate">
                        YouTube · {ytPreview.channelName}
                      </p>
                    </div>
                  </>
                ) : null}
              </div>
            )}

            {selectedFile && (
              <div className="flex items-center justify-between rounded-lg border border-[#E6E3DD] bg-[#FAF9F7] px-3.5 py-2.5 text-sm">
                <div className="flex items-center gap-2.5 min-w-0">
                  <Film className="h-4 w-4 shrink-0 text-[#EA580C]" aria-hidden="true" />
                  <span className="truncate font-medium text-[#141413]">
                    {selectedFile.name}
                  </span>
                  <span className="text-xs text-[#6B6862] tabular-nums shrink-0">
                    {(selectedFile.size / (1024 * 1024)).toFixed(1)} MB
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedFile(null)}
                  className="text-xs font-medium text-[#6B6862] hover:text-[#141413] whitespace-nowrap ml-3"
                >
                  Remove
                </button>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="flex flex-wrap items-center gap-2">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="video/mp4,video/webm,video/quicktime,video/*"
                  onChange={handleFileChange}
                  className="hidden"
                  aria-label="Upload local video file"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={isAnalyzing}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#E6E3DD] bg-white px-3 py-1.5 text-xs font-medium text-[#141413] hover:bg-[#FAF9F7] transition-colors whitespace-nowrap"
                >
                  <Upload className="h-3.5 w-3.5 text-[#6B6862]" aria-hidden="true" />
                  <span>Upload video file</span>
                </button>

                <button
                  type="button"
                  onClick={() => setShowTranscriptField((prev) => !prev)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#E6E3DD] bg-white px-3 py-1.5 text-xs font-medium text-[#141413] hover:bg-[#FAF9F7] transition-colors whitespace-nowrap"
                >
                  <FileText className="h-3.5 w-3.5 text-[#6B6862]" aria-hidden="true" />
                  <span>Add transcript</span>
                  {showTranscriptField ? (
                    <ChevronUp className="h-3.5 w-3.5 text-[#8C877F]" aria-hidden="true" />
                  ) : (
                    <ChevronDown className="h-3.5 w-3.5 text-[#8C877F]" aria-hidden="true" />
                  )}
                </button>

                <button
                  type="button"
                  onClick={handleLoadSample}
                  disabled={isAnalyzing}
                  className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium text-[#6B6862] hover:bg-[#F4F2EE] hover:text-[#141413] transition-colors whitespace-nowrap"
                >
                  <span>Load sample episode</span>
                </button>
              </div>

              <button
                type="button"
                onClick={onGoToBulk}
                className="text-xs font-medium text-[#6B6862] hover:text-[#141413] underline underline-offset-4 whitespace-nowrap"
              >
                Uploading multiple videos? Open Bulk Upload
              </button>
            </div>
          </div>

          {creationMode === 'manual' && (
            <div className="border-t border-[#EFECE7] pt-4">
              <ManualTimingList
                rows={manualRows}
                onChange={(next) => {
                  setManualRows(next);
                  setErrorMessage(null);
                }}
                disabled={isAnalyzing}
                showValidationErrors={showManualValidation}
              />
            </div>
          )}

          {showTranscriptField && (
            <div className="space-y-3 border-t border-[#EFECE7] pt-4">
              <div>
                <label
                  htmlFor="source-title-input"
                  className="block text-xs font-medium text-[#6B6862] mb-1.5"
                >
                  Episode or video title
                </label>
                <input
                  id="source-title-input"
                  type="text"
                  value={sourceTitle}
                  onChange={(e) => setSourceTitle(e.target.value)}
                  placeholder="e.g., Founder Podcast Ep. 52 — Scaling Short-Form"
                  className="w-full rounded-lg border border-[#E6E3DD] bg-[#FAF9F7] px-3.5 py-2 text-sm text-[#141413] placeholder:text-[#9E9A92] focus:border-[#141413] focus:bg-white focus:outline-none"
                />
              </div>
              <div>
                <label
                  htmlFor="source-transcript-input"
                  className="block text-xs font-medium text-[#6B6862] mb-1.5"
                >
                  Transcript or talking points (guides AI scene selection & subtitles)
                </label>
                <textarea
                  id="source-transcript-input"
                  rows={4}
                  value={transcript}
                  onChange={(e) => setTranscript(e.target.value)}
                  placeholder="Paste episode transcript or timestamped notes..."
                  className="w-full rounded-lg border border-[#E6E3DD] bg-[#FAF9F7] px-3.5 py-2.5 text-sm text-[#141413] placeholder:text-[#9E9A92] focus:border-[#141413] focus:bg-white focus:outline-none resize-y"
                />
              </div>
            </div>
          )}

          {/* Editing Style Preference Strip */}
          <div className="border-t border-[#EFECE7] pt-4 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-medium text-[#6B6862]">
                Editing style preference
              </span>
              <span className="text-[11px] text-[#8C877F]">
                {getEditingStylePreset(editingPresetId).tagline}
              </span>
            </div>
            <div
              role="radiogroup"
              aria-label="Editing style preference"
              className="grid grid-cols-2 sm:grid-cols-4 gap-2"
            >
              {EDITING_STYLE_PRESETS.map((preset) => {
                const isSelected = editingPresetId === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    role="radio"
                    aria-checked={isSelected}
                    onClick={() => handleSelectEditingPreset(preset.id)}
                    className={`rounded-lg border px-3 py-2 text-left transition-all ${
                      isSelected
                        ? 'border-[#141413] bg-[#141413] text-white shadow-xs'
                        : 'border-[#E6E3DD] bg-[#FAF9F7] text-[#141413] hover:border-[#CFCAC2] hover:bg-white'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1.5">
                      <span className="text-xs font-semibold truncate">{preset.shortLabel}</span>
                      {preset.id === 'viral-sprint' && (
                        <span
                          className={`text-[10px] font-mono uppercase tracking-wider ${
                            isSelected ? 'text-[#39FF14]' : 'text-[#EA580C]'
                          }`}
                        >
                          Saved
                        </span>
                      )}
                    </div>
                    <p
                      className={`mt-0.5 text-[10px] leading-snug truncate ${
                        isSelected ? 'text-white/75' : 'text-[#6B6862]'
                      }`}
                    >
                      {preset.id === 'viral-sprint'
                        ? 'Center neon pop · Max cuts'
                        : preset.id === 'standard'
                          ? 'Bold Pop · Hook banner'
                          : preset.id === 'cinematic-doc'
                            ? 'Editorial · Film vignette'
                            : 'Boxed subs · Warm studio'}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Compact preset configuration strip */}
          <div
            className={`grid grid-cols-1 sm:grid-cols-2 ${
              creationMode === 'auto'
                ? 'lg:grid-cols-[0.95fr_0.95fr_1.4fr_0.85fr]'
                : 'lg:grid-cols-[1fr_1fr_1.4fr]'
            } gap-3 border-t border-[#EFECE7] pt-4`}
          >
            <div>
              <span className="block text-xs font-medium text-[#6B6862] mb-1.5">
                Edit intensity
              </span>
              <div
                role="group"
                aria-label="Edit intensity"
                className="grid grid-cols-4 rounded-lg bg-[#F4F2EE] p-0.5"
              >
                {(['Off', 'Subtle', 'Bold', 'Max'] as EditIntensity[]).map((level) => (
                  <button
                    key={level}
                    type="button"
                    aria-pressed={editIntensity === level}
                    onClick={() => setEditIntensity(level)}
                    className={`rounded-md py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                      editIntensity === level
                        ? 'bg-white text-[#141413] shadow-xs'
                        : 'text-[#6B6862] hover:text-[#141413]'
                    }`}
                  >
                    {level}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label
                htmlFor="preset-caption-style"
                className="block text-xs font-medium text-[#6B6862] mb-1.5"
              >
                Caption style
              </label>
              <select
                id="preset-caption-style"
                value={captionStyle}
                onChange={(e) => setCaptionStyle(e.target.value as CaptionStyleId)}
                className="w-full rounded-lg border border-[#E6E3DD] bg-[#FAF9F7] px-3 py-1.5 text-xs font-medium text-[#141413] focus:border-[#141413] focus:bg-white focus:outline-none h-[32px]"
              >
                {CAPTION_STYLE_GROUPS.map((group) => (
                  <optgroup key={group.category} label={group.category}>
                    {group.presets.map((preset) => (
                      <option key={preset.id} value={preset.id}>
                        {preset.label}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
            </div>

            <div>
              <span className="block text-xs font-medium text-[#6B6862] mb-1.5">
                Aspect ratio
              </span>
              <div className="space-y-1">
                <div
                  role="group"
                  aria-label="Framing ratio"
                  className="grid grid-cols-3 rounded-lg bg-[#F4F2EE] p-0.5"
                >
                  {(['9:16', '1:1', '16:9'] as AspectRatioMode[]).map((ratio) => (
                    <button
                      key={ratio}
                      type="button"
                      aria-pressed={aspectRatio === ratio}
                      onClick={() => {
                        setAspectRatio(ratio);
                        if (ratio !== '9:16' && framingLayout === 'split-screen') {
                          setFramingLayout('speaker-track');
                        }
                      }}
                      className={`rounded-md py-1.5 font-mono text-xs font-medium transition-colors whitespace-nowrap ${
                        aspectRatio === ratio
                          ? 'bg-white text-[#141413] shadow-xs'
                          : 'text-[#6B6862] hover:text-[#141413]'
                      }`}
                    >
                      {ratio}
                    </button>
                  ))}
                </div>
                {framingLayout === 'split-screen' && (
                  <p className="text-[10.5px] font-medium text-[#EA580C]">
                    9:16 vertical split-screen active
                  </p>
                )}
              </div>
            </div>

            {creationMode === 'auto' && (
              <div>
                <label
                  htmlFor="preset-clip-count"
                  className="block text-xs font-medium text-[#6B6862] mb-1.5"
                >
                  Highlights to extract
                </label>
                <select
                  id="preset-clip-count"
                  value={clipCount}
                  onChange={(e) => setClipCount(Number(e.target.value))}
                  className="w-full rounded-lg border border-[#E6E3DD] bg-[#FAF9F7] px-3 py-1.5 text-xs font-medium text-[#141413] focus:border-[#141413] focus:bg-white focus:outline-none h-[32px] tabular-nums"
                >
                  <option value={2}>2 top clips</option>
                  <option value={3}>3 top clips</option>
                  <option value={5}>5 top clips</option>
                  <option value={10}>10 top clips</option>
                </select>
              </div>
            )}
          </div>

          {/* Auto Captions & Auto Sound Effects Strip */}
          <div className="rounded-lg border border-[#EFECE7] bg-[#FAF9F7] px-3.5 py-3 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <label className="inline-flex items-center gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoCaptionsEnabled}
                  onChange={(e) => setAutoCaptionsEnabled(e.target.checked)}
                  className="h-4 w-4 accent-[#EA580C] rounded"
                />
                <span className="text-xs font-medium text-[#141413]">
                  Auto captions
                </span>
                <span className="text-xs text-[#6B6862] hidden sm:inline">
                  Automatically generate word-synced subtitles for every clip
                </span>
              </label>

              <div className="flex flex-wrap items-center gap-3">
                <div className="flex items-center gap-2">
                  <label
                    htmlFor="create-caption-language"
                    className="text-xs text-[#6B6862]"
                  >
                    Language
                  </label>
                  <select
                    id="create-caption-language"
                    value={captionLanguage}
                    disabled={!autoCaptionsEnabled}
                    onChange={(e) => setCaptionLanguage(e.target.value)}
                    className="rounded-md border border-[#E6E3DD] bg-white px-2.5 py-1 text-xs font-medium text-[#141413] focus:border-[#141413] focus:outline-none disabled:opacity-50"
                  >
                    <option value="English">English</option>
                    <option value="Spanish">Spanish</option>
                    <option value="French">French</option>
                    <option value="Portuguese">Portuguese</option>
                    <option value="German">German</option>
                    <option value="Japanese">Japanese</option>
                    <option value="Hindi">Hindi</option>
                  </select>
                </div>
              </div>
            </div>

            {autoCaptionsEnabled && (
              <div className="border-t border-[#EAE6DE] pt-2.5 space-y-2">
                <CaptionEngineSelector
                  engine={captionEngine}
                  modelSize={whisperModelSize}
                  onChangeEngine={handleChangeCaptionEngine}
                  onChangeModelSize={handleChangeWhisperModel}
                  disabled={isAnalyzing}
                  testIdPrefix="create"
                />

                {captionEngine === 'whisper-local' && !selectedFile && Boolean(sourceUrl.trim()) && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-[#E6E3DD] bg-white px-3 py-2 text-[11px] text-[#6B6862]">
                    <span>
                      <strong className="font-medium text-[#B45309]">Local audio note:</strong>{' '}
                      Browser Whisper runs locally ($0) for uploaded files and direct media URLs.
                      YouTube links fall back to Gemini AI unless you upload the video/audio file.
                    </span>
                    <div className="flex items-center gap-3 shrink-0">
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="font-medium text-[#141413] hover:text-[#EA580C] underline-offset-2 hover:underline whitespace-nowrap"
                      >
                        Upload video/audio
                      </button>
                      <button
                        type="button"
                        onClick={() => handleChangeCaptionEngine('gemini')}
                        className="font-medium text-[#6B6862] hover:text-[#141413] underline-offset-2 hover:underline whitespace-nowrap"
                      >
                        Switch to Gemini AI
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#EAE6DE] pt-2">
              <label className="inline-flex items-center gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  data-testid="create-auto-sfx-toggle"
                  checked={autoSfxEnabled}
                  onChange={(e) => {
                    setAutoSfxEnabled(e.target.checked);
                    savePreferredAutoSfxEnabled(e.target.checked);
                  }}
                  className="h-4 w-4 accent-[#EA580C] rounded"
                />
                <span className="text-xs font-medium text-[#141413]">
                  Auto sound effects
                </span>
                <span className="text-xs text-[#6B6862] hidden sm:inline">
                  Automatically sync Punch, Whoosh &amp; Ding cues to key caption moments
                </span>
              </label>
              <span className="font-mono text-[10px] text-[#8C877F]">
                {autoSfxEnabled
                  ? editIntensity === 'Max'
                    ? 'Up to 6 cues / clip'
                    : editIntensity === 'Bold'
                      ? 'Up to 4 cues / clip'
                      : 'Up to 2 cues / clip'
                  : 'Manual only'}
              </span>
            </div>
          </div>

          {isAnalyzing && progressStage && (
            <div
              role="status"
              className="rounded-lg border border-[#E6E3DD] bg-[#FAF9F7] px-4 py-3 space-y-2.5"
            >
              <div className="flex items-center gap-2.5 text-sm text-[#141413]">
                <Loader2 className="h-4 w-4 animate-spin text-[#EA580C] shrink-0" aria-hidden="true" />
                <span className="font-medium">{progressStage}</span>
              </div>
              {whisperProgress && (
                <WhisperProgressBar
                  progress={whisperProgress}
                  onCancel={handleCancelWhisper}
                />
              )}
              <div className="grid grid-cols-3 gap-2 text-[11px]">
                {(
                  [
                    [1, '1. Scan video'],
                    [2, '2. Listen to audio'],
                    [3, '3. Generate captions'],
                  ] as const
                ).map(([stepNum, label]) => (
                  <div
                    key={stepNum}
                    className={`rounded-md border px-2.5 py-1 font-medium transition-colors ${
                      analysisStep === stepNum
                        ? 'border-[#EA580C]/40 bg-white text-[#141413]'
                        : analysisStep > stepNum
                          ? 'border-[#E6E3DD] bg-[#F4F2EE] text-[#141413]'
                          : 'border-transparent text-[#8C877F]'
                    }`}
                  >
                    {label}
                  </div>
                ))}
              </div>
            </div>
          )}

          {errorMessage && (
            <div
              role="alert"
              className="flex flex-wrap items-center justify-between gap-2.5 rounded-lg border border-[#DC2626]/25 bg-[#FEF2F2] px-4 py-3 text-sm text-[#991B1B]"
            >
              <div className="flex items-start gap-2.5 min-w-0 flex-1">
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-[#DC2626]" aria-hidden="true" />
                <span>{errorMessage}</span>
              </div>
              {whisperFallbackAvailable && !isAnalyzing && (
                <button
                  type="button"
                  data-testid="create-fallback-gemini-btn"
                  onClick={() => {
                    handleChangeCaptionEngine('gemini');
                    void runAnalysis('gemini');
                  }}
                  className="shrink-0 rounded-md border border-[#141413]/20 bg-white px-2.5 py-1 text-xs font-medium text-[#141413] hover:bg-[#FAF9F7] transition-colors whitespace-nowrap"
                >
                  Retry with Gemini AI
                </button>
              )}
            </div>
          )}
        </form>

        <p className="mt-3 text-center text-xs text-[#8C877F]">
          Works with YouTube · Twitch · Kick · MP4, MOV & WebM uploads
        </p>
      </section>

      {/* Recent Source Videos */}
      <section aria-labelledby="recent-projects-heading" className="space-y-4">
        <div className="flex items-center justify-between border-b border-[#E6E3DD] pb-3">
          <div>
            <h2
              id="recent-projects-heading"
              className="text-lg font-semibold text-[#141413]"
            >
              Recent source videos
            </h2>
            <p className="text-xs text-[#6B6862]">
              Select any analyzed recording to refine scene cuts, captions, and framing in Studio.
            </p>
          </div>
          <span className="font-mono text-xs tabular-nums text-[#6B6862]">
            {projects.length} {projects.length === 1 ? 'project' : 'projects'}
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {projects.map((project) => (
            <article
              key={project.id}
              className="group flex flex-col overflow-hidden rounded-xl border border-[#E6E3DD] bg-white transition-colors hover:border-[#C9C4BA]"
            >
              <div className="relative aspect-video w-full overflow-hidden bg-[#1D1C1A]">
                <img
                  src={project.thumbnailUrl}
                  alt={project.title}
                  loading="lazy"
                  decoding="async"
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-cover object-[50%_22%] transition-transform duration-300 group-hover:scale-[1.02]"
                />
                <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 via-black/30 to-transparent px-4 py-3 flex items-end justify-between">
                  <span className="text-xs font-medium text-white/90 capitalize">
                    {project.sourcePlatform === 'upload' ? 'Uploaded video' : project.sourcePlatform}
                  </span>
                  <span className="font-mono text-xs font-medium text-white tabular-nums">
                    {formatDurationLabel(project.durationSec)}
                  </span>
                </div>
              </div>

              <div className="flex flex-1 flex-col justify-between p-5 gap-4">
                <div className="space-y-1.5">
                  <h3 className="text-[15px] font-semibold leading-snug text-[#141413]">
                    {project.title}
                  </h3>
                  <p className="text-xs leading-relaxed text-[#6B6862] line-clamp-2">
                    {project.summary}
                  </p>
                </div>

                <div className="flex items-center justify-between border-t border-[#EFECE7] pt-3.5 text-xs">
                  <div className="flex items-center gap-2 text-[#6B6862] tabular-nums">
                    <span>{project.clipCount} clips</span>
                    <span aria-hidden="true">·</span>
                    <span>{project.detectedScenes.length} scenes detected</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => onOpenProjectInStudio(project.id)}
                    className="inline-flex items-center gap-1 font-medium text-[#141413] hover:text-[#EA580C] transition-colors whitespace-nowrap"
                  >
                    <span>Open in Studio</span>
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>
            </article>
          ))}
        </div>
      </section>
    </div>
  );
}
