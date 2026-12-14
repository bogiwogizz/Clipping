import type {
  BulkQueueItem,
  HighlightClip,
  ScheduledPost,
  SourceProject,
  StudioAppState,
  SubtitleWord,
} from '../types';
import { computeViralityTotal } from '../utils/clipEngine';
import { buildAutomatedSoundEffects } from '../utils/soundEffectsEngine';

export const STUDIO_IMAGES = {
  podcastHost: '/src/assets/images/clip_podcast_studio_1796281387699.jpg',
  founderInterview: '/src/assets/images/clip_founder_interview_1796281387660.jpg',
  streamDesk: '/src/assets/images/clip_stream_desk_1796281390294.jpg',
  keynoteStage: '/src/assets/images/clip_keynote_stage_1796281388169.jpg',
  podcastWide: '/src/assets/images/source_podcast_wide_1796281390897.jpg',
} as const;

function buildTimedWords(prefix: string, sentence: string, paceSec = 0.36): SubtitleWord[] {
  const tokens = sentence.split(/\s+/).filter(Boolean);
  let cursor = 0.25;
  return tokens.map((token, idx) => {
    const duration = Math.max(0.24, Math.min(0.68, paceSec + (token.length - 4) * 0.025));
    const start = Math.round(cursor * 100) / 100;
    const end = Math.round((cursor + duration) * 100) / 100;
    cursor = end + 0.03;
    return {
      id: `${prefix}-w-${idx + 1}`,
      text: token,
      start,
      end,
    };
  });
}

const seedProjects: SourceProject[] = [
  {
    id: 'proj-podcast-01',
    title: 'How Weekly Consistency Scaled Our Podcast Past 4M Downloads',
    sourcePlatform: 'youtube',
    sourceUrl: 'https://www.youtube.com/watch?v=cutline-ep48',
    thumbnailUrl: STUDIO_IMAGES.podcastWide,
    durationSec: 2654,
    createdAt: '2026-12-01T15:20:00Z',
    summary:
      'Two founders break down retention loops, Monday publishing cadence, viral hook frameworks, and why repeatable cold opens beat viral luck.',
    detectedScenes: [
      {
        id: 'sc-1',
        timestampSec: 184,
        label: 'Host close-up · Cadence thesis',
        visualCue: 'Tight single-speaker frame with strong gesture on "every Monday"',
      },
      {
        id: 'sc-2',
        timestampSec: 692,
        label: 'Guest rebuttal · Viral vanity trap',
        visualCue: 'Camera cut to guest leaning forward during 10M views breakdown',
      },
      {
        id: 'sc-3',
        timestampSec: 1120,
        label: 'Two-shot split · 70% swipe-away rule',
        visualCue: 'Rapid speaker reaction breaking down first-frame viewer drop-off',
      },
      {
        id: 'sc-4',
        timestampSec: 1418,
        label: 'Studio desk · Hook before color grade',
        visualCue: 'Mid-frame framing highlighting fast editing workflow',
      },
      {
        id: 'sc-5',
        timestampSec: 1985,
        label: 'Closing takeaway · Comment loop formula',
        visualCue: 'Direct-to-lens delivery explaining how comment velocity pushes 1M+ views',
      },
    ],
    clipCount: 5,
  },
  {
    id: 'proj-keynote-02',
    title: 'Design Systems & Creator Workflows — Live Studio Keynote',
    sourcePlatform: 'upload',
    fileName: 'creator_workflows_keynote_4k.mp4',
    thumbnailUrl: STUDIO_IMAGES.keynoteStage,
    durationSec: 1840,
    createdAt: '2026-12-02T11:10:00Z',
    summary:
      'Live stage talk and studio Q&A covering batching 10 high-retention clips per recording, audio hooks, and multi-platform growth loops.',
    detectedScenes: [
      {
        id: 'sc-6',
        timestampSec: 215,
        label: 'Stage spotlight · 14 vertical clips',
        visualCue: 'Speaker steps center-stage with crisp warm rim lighting',
      },
      {
        id: 'sc-7',
        timestampSec: 540,
        label: 'Keynote breakdown · Audio beats 4K camera',
        visualCue: 'Wide-to-tight stage punch-in on microphone clarity point',
      },
      {
        id: 'sc-8',
        timestampSec: 940,
        label: 'Desk walkthrough · Batch scheduling',
        visualCue: 'Cutaway to studio desk demonstrating weekly content queue',
      },
      {
        id: 'sc-9',
        timestampSec: 1290,
        label: 'Audience Q&A · Rewatch loop endings',
        visualCue: 'Speaker leans in to explain seamless loop transitions',
      },
      {
        id: 'sc-10',
        timestampSec: 1610,
        label: 'Final slide · 100-clip flywheel',
        visualCue: 'Closing applause and high-energy keynote wrap-up',
      },
    ],
    clipCount: 5,
  },
];

const score1 = { hook: 24, engagement: 24, value: 23, shareability: 24 };
const score2 = { hook: 24, engagement: 23, value: 24, shareability: 22 };
const score3 = { hook: 23, engagement: 23, value: 22, shareability: 24 };
const score4 = { hook: 24, engagement: 22, value: 23, shareability: 23 };
const score5 = { hook: 23, engagement: 22, value: 23, shareability: 22 };
const score6 = { hook: 22, engagement: 23, value: 22, shareability: 23 };
const score7 = { hook: 23, engagement: 21, value: 23, shareability: 22 };
const score8 = { hook: 22, engagement: 22, value: 22, shareability: 22 };
const score9 = { hook: 22, engagement: 21, value: 22, shareability: 22 };
const score10 = { hook: 21, engagement: 22, value: 22, shareability: 21 };

const seedClips: HighlightClip[] = [
  {
    id: 'clip-1',
    projectId: 'proj-podcast-01',
    sourceTitle: seedProjects[0].title,
    title: 'Publishing every Monday grew listeners 10x',
    hookTitle: 'Why Monday drops beat viral spikes',
    description:
      'Chasing one lucky viral post almost burned us out—switching to one unbreakable Monday habit 10x’d our audience. Save this if you are building a channel this year, and comment what day you post.',
    sceneNotes:
      'Auto-tracked primary host close-up. Punch-in zoom triggered at 0:04.2 on delivery peak.',
    thumbnailUrl: STUDIO_IMAGES.podcastHost,
    sourceStartSec: 184,
    sourceEndSec: 226,
    durationSec: 42,
    scores: score1,
    totalScore: computeViralityTotal(score1),
    words: buildTimedWords(
      'c1',
      'Publishing every single Monday grew our listeners ten times faster than chasing one lucky viral clip because people build their commute around a habit they can trust.'
    ),
    segments: [
      { id: 'c1-seg-1', label: 'Segment 1', startSec: 0, endSec: 24.5, enabled: true },
      { id: 'c1-seg-2', label: 'Segment 2', startSec: 24.5, endSec: 42, enabled: true },
    ],
    captionStyle: 'bold-pop',
    captionPositionY: 72,
    showHookBanner: true,
    aspectRatio: '9:16',
    framingLayout: 'speaker-track',
    cropOffsetX: 0,
    zoomLevel: 1.06,
    editIntensity: 'Bold',
    musicVolume: 22,
    voiceBoost: true,
    tags: [
      'shorts',
      'viral',
      'fyp',
      'reels',
      'podcastclips',
      'creatortips',
      'contentcreator',
      'consistency',
      'youtubeshorts',
      'trending',
    ],
    createdAt: '2026-12-01T15:24:00Z',
  },
  {
    id: 'clip-2',
    projectId: 'proj-podcast-01',
    sourceTitle: seedProjects[0].title,
    title: '10 million views each, yet nobody remembered our name',
    hookTitle: 'The hidden trap of viral reach',
    description:
      'We hit 10M views twice in 30 days and still gained almost zero buyers—here is the 1 opening-hook shift that fixed brand recall overnight. Share this with a founder who chases vanity views.',
    sceneNotes:
      'Scene cut detected on guest reaction. Centered speaker framing with clean headroom.',
    thumbnailUrl: STUDIO_IMAGES.founderInterview,
    sourceStartSec: 692,
    sourceEndSec: 730,
    durationSec: 38,
    scores: score2,
    totalScore: computeViralityTotal(score2),
    words: buildTimedWords(
      'c2',
      'We hit ten million views twice in one month and still nobody remembered our product name until we anchored every opening hook to one clear story.'
    ),
    segments: [
      { id: 'c2-seg-1', label: 'Segment 1', startSec: 0, endSec: 38, enabled: true },
    ],
    captionStyle: 'clean',
    captionPositionY: 74,
    showHookBanner: true,
    aspectRatio: '9:16',
    framingLayout: 'speaker-track',
    cropOffsetX: 4,
    zoomLevel: 1.0,
    editIntensity: 'Subtle',
    musicVolume: 15,
    voiceBoost: true,
    tags: [
      'viral',
      'shorts',
      'fyp',
      'reels',
      'personalbranding',
      'storytelling',
      'founders',
      'marketingtips',
      'socialmediagrowth',
      'trending',
    ],
    createdAt: '2026-12-01T15:25:00Z',
  },
  {
    id: 'clip-3',
    projectId: 'proj-podcast-01',
    sourceTitle: seedProjects[0].title,
    title: 'The 2-second visual reset that stops 70% of viewers swiping away',
    hookTitle: 'Why 70% swipe past your clip',
    description:
      'Most creators lose 70% of viewers before sentence two even finishes. Add this 2-second pattern interrupt at the start of every Short and watch your retention graph flatten out—bookmark this for your next edit.',
    sceneNotes:
      'Two-shot reaction cut with brisk pacing and high-contrast dynamic subtitles.',
    thumbnailUrl: STUDIO_IMAGES.podcastWide,
    sourceStartSec: 1120,
    sourceEndSec: 1156,
    durationSec: 36,
    scores: score3,
    totalScore: computeViralityTotal(score3),
    words: buildTimedWords(
      'c3b',
      'Seventy percent of viewers decide whether to swipe away in the first two seconds, so your frame needs motion, a clear visual contrast, and the boldest claim immediately.'
    ),
    segments: [
      { id: 'c3b-seg-1', label: 'Segment 1', startSec: 0, endSec: 36, enabled: true },
    ],
    captionStyle: 'bold-pop',
    captionPositionY: 71,
    showHookBanner: true,
    aspectRatio: '9:16',
    framingLayout: 'speaker-track',
    cropOffsetX: -2,
    zoomLevel: 1.08,
    editIntensity: 'Max',
    musicVolume: 24,
    voiceBoost: true,
    tags: [
      'fyp',
      'viral',
      'shorts',
      'reels',
      'hooks',
      'retention',
      'algorithm',
      'tiktokgrowth',
      'videoediting',
      'trending',
    ],
    createdAt: '2026-12-01T15:25:30Z',
  },
  {
    id: 'clip-4',
    projectId: 'proj-keynote-02',
    sourceTitle: seedProjects[1].title,
    title: 'Why one 40-minute talk should fuel two weeks of Shorts',
    hookTitle: 'One keynote, fourteen vertical clips',
    description:
      'Stop filming from scratch every single morning. One 40-minute recording already holds 10–14 viral standalone stories if you cut on complete thoughts instead of random timers—save this blueprint.',
    sceneNotes:
      'Stage keynote speaker-tracking keeps subject centered across horizontal stage movement.',
    thumbnailUrl: STUDIO_IMAGES.keynoteStage,
    sourceStartSec: 215,
    sourceEndSec: 262,
    durationSec: 47,
    scores: score4,
    totalScore: computeViralityTotal(score4),
    words: buildTimedWords(
      'c4',
      'One forty minute talk already holds fourteen sharp standalone lessons if you cut on complete thoughts instead of arbitrary thirty second timers.'
    ),
    segments: [
      { id: 'c4-seg-1', label: 'Segment 1', startSec: 0, endSec: 47, enabled: true },
    ],
    captionStyle: 'editorial',
    captionPositionY: 75,
    showHookBanner: true,
    aspectRatio: '9:16',
    framingLayout: 'speaker-track',
    cropOffsetX: 0,
    zoomLevel: 1.12,
    editIntensity: 'Max',
    musicVolume: 28,
    voiceBoost: true,
    tags: [
      'shorts',
      'viral',
      'reels',
      'fyp',
      'contentrepurposing',
      'creatorworkflow',
      'keynote',
      'youtubeshorts',
      'shortformcontent',
      'trending',
    ],
    createdAt: '2026-12-02T11:18:00Z',
  },
  {
    id: 'clip-5',
    projectId: 'proj-podcast-01',
    sourceTitle: seedProjects[0].title,
    title: 'Stop editing for three hours before testing the hook',
    hookTitle: 'Test your first 3 seconds first',
    description:
      'Nobody cares about your 3-hour color grade if the opening line puts them to sleep. Test the hook first, earn the pause, then polish—drop a 🔥 if you have ever over-edited a flop.',
    sceneNotes:
      'Mid-frame studio desk framing with clear eye-line alignment and crisp dynamic captions.',
    thumbnailUrl: STUDIO_IMAGES.streamDesk,
    sourceStartSec: 1418,
    sourceEndSec: 1451,
    durationSec: 33,
    scores: score5,
    totalScore: computeViralityTotal(score5),
    words: buildTimedWords(
      'c5a',
      'Stop spending three hours polishing color grades before you even test whether the first three seconds make a stranger pause their thumb.'
    ),
    segments: [
      { id: 'c5a-seg-1', label: 'Segment 1', startSec: 0, endSec: 18, enabled: true },
      { id: 'c5a-seg-2', label: 'Segment 2', startSec: 18, endSec: 33, enabled: true },
    ],
    captionStyle: 'podcast',
    captionPositionY: 70,
    showHookBanner: false,
    aspectRatio: '9:16',
    framingLayout: 'center-crop',
    cropOffsetX: 0,
    zoomLevel: 1.08,
    editIntensity: 'Bold',
    musicVolume: 20,
    voiceBoost: true,
    tags: [
      'videoediting',
      'shorts',
      'viral',
      'fyp',
      'reels',
      'hooks',
      'editingtips',
      'shortform',
      'creatoreconomy',
      'trending',
    ],
    createdAt: '2026-12-01T15:26:00Z',
  },
  {
    id: 'clip-6',
    projectId: 'proj-podcast-01',
    sourceTitle: seedProjects[0].title,
    title: 'The comment-velocity trick that pushes clips past 1 million views',
    hookTitle: 'How comment loops trigger 1M+ views',
    description:
      'Views alone do not break a clip out of the 10k jail—debate in the comments does. Leave one honest open question at the final second and watch the algorithm keep re-pushing your clip.',
    sceneNotes:
      'Direct-to-camera delivery with clean vocal clarity and strong final beat.',
    thumbnailUrl: STUDIO_IMAGES.podcastHost,
    sourceStartSec: 1985,
    sourceEndSec: 2024,
    durationSec: 39,
    scores: score6,
    totalScore: computeViralityTotal(score6),
    words: buildTimedWords(
      'c6',
      'Watch time gets you into the feed, but comment velocity is what launches a clip past one million views because people keep rewatching while they type their reply.'
    ),
    segments: [
      { id: 'c6-seg-1', label: 'Segment 1', startSec: 0, endSec: 39, enabled: true },
    ],
    captionStyle: 'bold-pop',
    captionPositionY: 72,
    showHookBanner: true,
    aspectRatio: '9:16',
    framingLayout: 'speaker-track',
    cropOffsetX: 0,
    zoomLevel: 1.05,
    editIntensity: 'Bold',
    musicVolume: 20,
    voiceBoost: true,
    tags: [
      'viral',
      'fyp',
      'shorts',
      'reels',
      'algorithmhacks',
      '1millionviews',
      'socialmediatips',
      'tiktoktips',
      'youtubealgorithm',
      'trending',
    ],
    createdAt: '2026-12-01T15:28:00Z',
  },
  {
    id: 'clip-7',
    projectId: 'proj-keynote-02',
    sourceTitle: seedProjects[1].title,
    title: 'Crisp studio audio beats a $6,000 cinema camera every time',
    hookTitle: 'Viewers forgive video, never bad audio',
    description:
      'Viewers will watch a phone video for 60 seconds, but echoey audio makes them swipe in half a second. Fix your mic distance before upgrading your lens—save this creator checklist.',
    sceneNotes:
      'Stage punch-in close-up highlighting keynote speaker microphone technique.',
    thumbnailUrl: STUDIO_IMAGES.keynoteStage,
    sourceStartSec: 540,
    sourceEndSec: 575,
    durationSec: 35,
    scores: score7,
    totalScore: computeViralityTotal(score7),
    words: buildTimedWords(
      'c7',
      'Viewers will forgive shaky smartphone footage in a heartbeat, yet they will instantly swipe away from a six thousand dollar camera if the room echo ruins your voice.'
    ),
    segments: [
      { id: 'c7-seg-1', label: 'Segment 1', startSec: 0, endSec: 35, enabled: true },
    ],
    captionStyle: 'clean',
    captionPositionY: 73,
    showHookBanner: true,
    aspectRatio: '9:16',
    framingLayout: 'speaker-track',
    cropOffsetX: 2,
    zoomLevel: 1.07,
    editIntensity: 'Subtle',
    musicVolume: 14,
    voiceBoost: true,
    tags: [
      'shorts',
      'reels',
      'fyp',
      'viral',
      'audiotips',
      'filmmaking',
      'podcastsetup',
      'creatorgear',
      'videoproduction',
      'trending',
    ],
    createdAt: '2026-12-02T11:20:00Z',
  },
  {
    id: 'clip-8',
    projectId: 'proj-keynote-02',
    sourceTitle: seedProjects[1].title,
    title: 'Batch your captions once, schedule everywhere in 5 minutes',
    hookTitle: 'The 5-minute multi-platform publish loop',
    description:
      'Posting manually across Shorts, Reels, and TikTok steals hours every week. Batch your top 10 clips on Sunday night and auto-schedule the entire week before Monday coffee—comment "SYSTEM" for the workflow.',
    sceneNotes:
      'Clean studio desk cutaway with balanced audio leveling and subtle zoom punch-ins.',
    thumbnailUrl: STUDIO_IMAGES.streamDesk,
    sourceStartSec: 940,
    sourceEndSec: 974,
    durationSec: 34,
    scores: score8,
    totalScore: computeViralityTotal(score8),
    words: buildTimedWords(
      'c8',
      'Batch your long form uploads on Sunday night, review the top ranked moments in one studio, and queue Shorts, Reels, and TikTok before Monday morning.'
    ),
    segments: [
      { id: 'c8-seg-1', label: 'Segment 1', startSec: 0, endSec: 34, enabled: true },
    ],
    captionStyle: 'bold-pop',
    captionPositionY: 72,
    showHookBanner: false,
    aspectRatio: '9:16',
    framingLayout: 'speaker-track',
    cropOffsetX: 0,
    zoomLevel: 1.04,
    editIntensity: 'Subtle',
    musicVolume: 18,
    voiceBoost: true,
    tags: [
      'shorts',
      'tiktok',
      'reels',
      'viral',
      'fyp',
      'contentbatching',
      'productivity',
      'youtubeshorts',
      'creatorworkflow',
      'trending',
    ],
    createdAt: '2026-12-02T11:22:00Z',
  },
  {
    id: 'clip-9',
    projectId: 'proj-keynote-02',
    sourceTitle: seedProjects[1].title,
    title: 'Loop the last sentence into the opening hook for 130% watch time',
    hookTitle: 'The seamless rewatch loop secret',
    description:
      'Want over 100% average view duration? Cut the outro breath and connect your last phrase directly back into the opening line so viewers replay twice before realizing—try this on your next Short.',
    sceneNotes:
      'Q&A stage close-up with tight cut at sentence tail to demonstrate seamless loop.',
    thumbnailUrl: STUDIO_IMAGES.founderInterview,
    sourceStartSec: 1290,
    sourceEndSec: 1321,
    durationSec: 31,
    scores: score9,
    totalScore: computeViralityTotal(score9),
    words: buildTimedWords(
      'c9',
      'Never end a short clip by saying thanks for watching—cut the final breath so your last sentence flows straight back into the opening hook for effortless replays.'
    ),
    segments: [
      { id: 'c9-seg-1', label: 'Segment 1', startSec: 0, endSec: 31, enabled: true },
    ],
    captionStyle: 'podcast',
    captionPositionY: 71,
    showHookBanner: true,
    aspectRatio: '9:16',
    framingLayout: 'speaker-track',
    cropOffsetX: -3,
    zoomLevel: 1.06,
    editIntensity: 'Bold',
    musicVolume: 19,
    voiceBoost: true,
    tags: [
      'viral',
      'shorts',
      'fyp',
      'reels',
      'watchtime',
      'videoloop',
      'editinghacks',
      'tiktoktips',
      'viralshorts',
      'trending',
    ],
    createdAt: '2026-12-02T11:25:00Z',
  },
  {
    id: 'clip-10',
    projectId: 'proj-keynote-02',
    sourceTitle: seedProjects[1].title,
    title: 'Why your first 100 clips teach more than any growth course',
    hookTitle: 'Ship 100 clips before judging results',
    description:
      'Every creator who breaks past 1M views has 80 quiet experiments behind them. Ship 100 clips, study which hooks hold past second 5, and double down on winners—save this reminder for tough weeks.',
    sceneNotes:
      'Closing keynote wide-to-tight zoom with warm studio lighting and clean caption cadence.',
    thumbnailUrl: STUDIO_IMAGES.podcastWide,
    sourceStartSec: 1610,
    sourceEndSec: 1648,
    durationSec: 38,
    scores: score10,
    totalScore: computeViralityTotal(score10),
    words: buildTimedWords(
      'c10',
      'Your first one hundred vertical clips will teach you more about audience psychology, pacing, and hooks than any ten thousand dollar marketing course ever could.'
    ),
    segments: [
      { id: 'c10-seg-1', label: 'Segment 1', startSec: 0, endSec: 38, enabled: true },
    ],
    captionStyle: 'editorial',
    captionPositionY: 74,
    showHookBanner: true,
    aspectRatio: '9:16',
    framingLayout: 'center-crop',
    cropOffsetX: 0,
    zoomLevel: 1.05,
    editIntensity: 'Bold',
    musicVolume: 21,
    voiceBoost: true,
    tags: [
      'shorts',
      'viral',
      'fyp',
      'reels',
      'motivation',
      'creatormindset',
      'growonyoutube',
      'entrepreneurship',
      'shortformvideo',
      'trending',
    ],
    createdAt: '2026-12-02T11:28:00Z',
  },
];

const seedBulkQueue: BulkQueueItem[] = [
  {
    id: 'bulk-1',
    title: 'Ep 49 — Bootstrapping a Media Company with 3 People',
    sourcePlatform: 'youtube',
    sourceUrl: 'https://www.youtube.com/watch?v=media-boot-49',
    durationSec: 3120,
    targetClips: 10,
    minLengthSec: 25,
    maxLengthSec: 55,
    editIntensity: 'Bold',
    captionStyle: 'bold-pop',
    status: 'queued',
    progress: 0,
    generatedClipIds: [],
    addedAt: '2026-12-03T18:10:00Z',
    transcriptHint:
      'Discussion on running lean video production, repurposing one weekly podcast into 10 viral vertical clips, and pricing sponsorships cleanly.',
  },
  {
    id: 'bulk-2',
    title: 'Live Q&A VOD — How We Structure High-Retention Openers',
    sourcePlatform: 'twitch',
    sourceUrl: 'https://www.twitch.tv/videos/229841021',
    durationSec: 4680,
    targetClips: 10,
    minLengthSec: 20,
    maxLengthSec: 45,
    editIntensity: 'Max',
    captionStyle: 'podcast',
    status: 'queued',
    progress: 0,
    generatedClipIds: [],
    addedAt: '2026-12-03T18:14:00Z',
    transcriptHint:
      'Live creator stream answering chat questions about audio clarity, 9:16 camera framing, viral tags, and posting cadence across TikTok and Shorts.',
  },
  {
    id: 'bulk-3',
    title: 'How Weekly Consistency Scaled Our Podcast Past 4M Downloads',
    sourcePlatform: 'youtube',
    sourceUrl: 'https://www.youtube.com/watch?v=cutline-ep48',
    durationSec: 2654,
    targetClips: 5,
    minLengthSec: 25,
    maxLengthSec: 55,
    editIntensity: 'Bold',
    captionStyle: 'bold-pop',
    status: 'completed',
    progress: 100,
    generatedClipIds: ['clip-1', 'clip-2', 'clip-3', 'clip-5', 'clip-6'],
    addedAt: '2026-12-01T15:20:00Z',
  },
];

const seedScheduledPosts: ScheduledPost[] = [
  {
    id: 'post-1',
    clipId: 'clip-1',
    clipTitle: 'Publishing every Monday grew listeners 10x',
    clipThumbnail: STUDIO_IMAGES.podcastHost,
    clipDurationSec: 42,
    platforms: ['youtube', 'tiktok'],
    scheduledDate: '2026-12-04',
    scheduledTime: '18:00',
    caption:
      'Chasing one lucky viral post almost burned us out—switching to one unbreakable Monday habit 10x’d our audience. Save this if you are building a channel this year!',
    hashtags: ['shorts', 'viral', 'fyp', 'podcastclips', 'creatortips', 'consistency'],
    status: 'scheduled',
    createdAt: '2026-12-02T16:00:00Z',
  },
  {
    id: 'post-2',
    clipId: 'clip-2',
    clipTitle: '10 million views each, yet nobody remembered our name',
    clipThumbnail: STUDIO_IMAGES.founderInterview,
    clipDurationSec: 38,
    platforms: ['tiktok', 'instagram'],
    scheduledDate: '2026-12-05',
    scheduledTime: '12:30',
    caption:
      'We hit 10M views twice in 30 days and still gained almost zero buyers—here is the 1 opening-hook shift that fixed brand recall overnight.',
    hashtags: ['viral', 'reels', 'fyp', 'personalbranding', 'storytelling', 'founders'],
    status: 'scheduled',
    createdAt: '2026-12-02T16:10:00Z',
  },
  {
    id: 'post-3',
    clipId: 'clip-4',
    clipTitle: 'Why one 40-minute talk should fuel two weeks of Shorts',
    clipThumbnail: STUDIO_IMAGES.keynoteStage,
    clipDurationSec: 47,
    platforms: ['youtube', 'instagram', 'x'],
    scheduledDate: '2026-12-06',
    scheduledTime: '15:00',
    caption:
      'Stop filming from scratch every single morning. One 40-minute recording already holds 10–14 viral standalone stories if you cut on complete thoughts.',
    hashtags: ['shorts', 'viral', 'contentrepurposing', 'creatorworkflow', 'trending'],
    status: 'scheduled',
    createdAt: '2026-12-02T16:25:00Z',
  },
  {
    id: 'post-4',
    clipId: 'clip-5',
    clipTitle: 'Stop editing for three hours before testing the hook',
    clipThumbnail: STUDIO_IMAGES.streamDesk,
    clipDurationSec: 33,
    platforms: ['youtube', 'tiktok'],
    scheduledDate: '2026-12-02',
    scheduledTime: '17:00',
    caption:
      'Nobody cares about your 3-hour color grade if the opening line puts them to sleep. Test the hook first, earn the pause, then polish.',
    hashtags: ['videoediting', 'shorts', 'viral', 'hooks', 'editingtips'],
    status: 'published',
    createdAt: '2026-12-01T18:00:00Z',
  },
  {
    id: 'post-5',
    clipId: 'clip-8',
    clipTitle: 'Batch your captions once, schedule everywhere in 5 minutes',
    clipThumbnail: STUDIO_IMAGES.streamDesk,
    clipDurationSec: 34,
    platforms: ['tiktok', 'instagram'],
    scheduledDate: '2026-12-07',
    scheduledTime: '11:00',
    caption:
      'Batch your top 10 clips on Sunday night and auto-schedule Shorts, Reels, and TikTok for the entire week before Monday coffee.',
    hashtags: ['shorts', 'tiktok', 'reels', 'contentbatching', 'productivity'],
    status: 'draft',
    createdAt: '2026-12-03T09:15:00Z',
  },
  {
    id: 'post-6',
    clipId: 'clip-1',
    clipTitle: 'Publishing every Monday grew listeners 10x',
    clipThumbnail: STUDIO_IMAGES.podcastHost,
    clipDurationSec: 42,
    platforms: ['youtube', 'tiktok', 'instagram'],
    scheduledDate: '2026-11-29',
    scheduledTime: '09:00',
    caption:
      'Chasing one lucky viral post almost burned us out—switching to one unbreakable Monday habit scaled our show past 4M downloads.',
    hashtags: ['shorts', 'viral', 'fyp', 'podcastclips', 'consistency'],
    status: 'published',
    createdAt: '2026-11-29T09:00:00Z',
  },
  {
    id: 'post-7',
    clipId: 'clip-3',
    clipTitle: 'The 2-second visual reset that stops 70% of viewers swiping away',
    clipThumbnail: STUDIO_IMAGES.podcastWide,
    clipDurationSec: 36,
    platforms: ['instagram', 'x'],
    scheduledDate: '2026-12-01',
    scheduledTime: '13:30',
    caption:
      'Most creators lose 70% of viewers before sentence two finishes. Add this 2-second visual reset and watch average watch time climb.',
    hashtags: ['reels', 'viral', 'retention', 'creatorgrowth', 'shorts'],
    status: 'published',
    createdAt: '2026-12-01T13:30:00Z',
  },
];

export function createInitialStudioState(): StudioAppState {
  return {
    projects: seedProjects,
    clips: seedClips.map((clip) => ({
      ...clip,
      autoSfxEnabled: true,
      soundEffects:
        clip.soundEffects && clip.soundEffects.length > 0
          ? clip.soundEffects
          : buildAutomatedSoundEffects(clip.words, clip.durationSec, {
              intensity: clip.editIntensity,
              enabled: true,
            }),
    })),
    bulkQueue: seedBulkQueue,
    scheduledPosts: seedScheduledPosts,
  };
}
