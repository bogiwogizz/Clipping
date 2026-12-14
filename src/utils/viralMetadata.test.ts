import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDefaultClipDescription,
  formatFullSocialPost,
  formatHashtagLine,
  hydrateClipViralMetadata,
  mergeViralTags,
  migrateV1StudioState,
  normalizeHashtags,
} from './viralMetadata';
import type { HighlightClip, StudioAppState } from '../types';

function makeClip(overrides: Partial<HighlightClip> = {}): HighlightClip {
  return {
    id: 'clip-test-1',
    projectId: 'proj-test-1',
    sourceTitle: 'Test Episode',
    title: 'How we doubled retention in 3 seconds',
    hookTitle: 'Fix your first 3 seconds',
    sceneNotes: 'Close-up speaker framing.',
    thumbnailUrl: '/thumb.jpg',
    sourceStartSec: 10,
    sourceEndSec: 45,
    durationSec: 35,
    scores: { hook: 24, engagement: 23, value: 23, shareability: 24 },
    totalScore: 94,
    words: [
      { id: 'w1', text: 'Move', start: 0.2, end: 0.5 },
      { id: 'w2', text: 'your', start: 0.5, end: 0.8 },
      { id: 'w3', text: 'punchline', start: 0.8, end: 1.3 },
      { id: 'w4', text: 'to', start: 1.3, end: 1.5 },
      { id: 'w5', text: 'second', start: 1.5, end: 1.9 },
      { id: 'w6', text: 'zero', start: 1.9, end: 2.3 },
    ],
    segments: [{ id: 's1', label: 'Segment 1', startSec: 0, endSec: 35, enabled: true }],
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
    tags: ['shorts', 'viral'],
    createdAt: '2026-12-01T12:00:00Z',
    ...overrides,
  };
}

describe('viralMetadata helpers', () => {
  it('normalizes, strips hashes/punctuation, deduplicates, and caps hashtags', () => {
    const out = normalizeHashtags(
      ['#Viral', '  shorts ', '#YouTube-Shorts!', 'VIRAL', 'a', 'fyp, reels', '#creator_tips'],
      6
    );
    assert.deepEqual(out, ['viral', 'shorts', 'youtubeshorts', 'fyp', 'reels', 'creator_tips']);
  });

  it('merges primary topic tags with trending fallback tags without duplicates', () => {
    const merged = mergeViralTags(['podcast', 'VIRAL'], ['viral', 'fyp', 'shorts', 'reels'], 5);
    assert.deepEqual(merged, ['podcast', 'viral', 'fyp', 'shorts', 'reels']);
  });

  it('formats hashtag line and full social copy cleanly', () => {
    assert.equal(formatHashtagLine(['#shorts', 'fyp', 'shorts']), '#shorts #fyp');
    const post = formatFullSocialPost('Watch till the end for the 3-second hook formula.', [
      'shorts',
      'viral',
      'fyp',
    ]);
    assert.equal(
      post,
      'Watch till the end for the 3-second hook formula.\n\n#shorts #viral #fyp'
    );
  });

  it('builds a clean default viral description when missing', () => {
    const desc = buildDefaultClipDescription({
      title: 'How we doubled retention',
      hookTitle: 'Fix your first 3 seconds',
      words: [
        { text: 'Most' },
        { text: 'creators' },
        { text: 'lose' },
        { text: 'viewers' },
        { text: 'before' },
        { text: 'second' },
        { text: 'three.' },
      ],
    });
    assert.match(desc, /Fix your first 3 seconds/);
    assert.match(desc, /Most creators lose viewers/);
  });

  it('hydrates missing description and pads sparse tags on legacy clips', () => {
    const hydrated = hydrateClipViralMetadata(makeClip({ description: undefined, tags: ['podcast'] }));
    assert.ok(hydrated.description && hydrated.description.length > 20);
    assert.ok(hydrated.tags.length >= 6);
    assert.equal(hydrated.tags[0], 'podcast');
  });

  it('migrates v1 state to v2 seed while preserving custom user projects and clips', () => {
    const seedClip1 = makeClip({ id: 'clip-1', projectId: 'proj-podcast-01', description: 'Seed desc 1' });
    const seedClip2 = makeClip({ id: 'clip-6', projectId: 'proj-podcast-01', description: 'Seed desc 6' });
    const customClip = makeClip({ id: 'clip-user-99', projectId: 'proj-user-99', description: undefined });

    const v1: StudioAppState = {
      projects: [
        {
          id: 'proj-user-99',
          title: 'My Uploaded Vlog',
          sourcePlatform: 'upload',
          thumbnailUrl: '/u.jpg',
          durationSec: 300,
          createdAt: '2026-12-03T10:00:00Z',
          summary: 'Custom vlog',
          detectedScenes: [],
          clipCount: 1,
        },
        {
          id: 'proj-podcast-01',
          title: 'Old Seed Podcast',
          sourcePlatform: 'youtube',
          thumbnailUrl: '/p.jpg',
          durationSec: 2654,
          createdAt: '2026-12-01T15:20:00Z',
          summary: 'Old seed',
          detectedScenes: [],
          clipCount: 3,
        },
      ],
      clips: [customClip, makeClip({ id: 'clip-1', projectId: 'proj-podcast-01' })],
      bulkQueue: [],
      scheduledPosts: [],
    };

    const v2Seed: StudioAppState = {
      projects: [
        {
          id: 'proj-podcast-01',
          title: 'Updated Seed Podcast',
          sourcePlatform: 'youtube',
          thumbnailUrl: '/p.jpg',
          durationSec: 2654,
          createdAt: '2026-12-01T15:20:00Z',
          summary: 'Updated seed',
          detectedScenes: [],
          clipCount: 5,
        },
      ],
      clips: [seedClip1, seedClip2],
      bulkQueue: [],
      scheduledPosts: [],
    };

    const migrated = migrateV1StudioState(v1, v2Seed);
    assert.equal(migrated.projects.length, 2);
    assert.equal(migrated.projects[0].id, 'proj-user-99');
    assert.equal(migrated.clips.length, 3);
    assert.equal(migrated.clips[0].id, 'clip-user-99');
    assert.ok(migrated.clips[0].description && migrated.clips[0].description.length > 10);
    assert.equal(migrated.clips[2].id, 'clip-6');
  });
});
