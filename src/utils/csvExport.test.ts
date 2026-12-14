import test from 'node:test';
import assert from 'node:assert/strict';
import type { HighlightClip, SourceProject } from '../types';
import {
  buildClipsCsv,
  buildClipsCsvFilename,
  CLIP_CSV_HEADERS,
  escapeCsvCell,
} from './csvExport';

const sampleProject: SourceProject = {
  id: 'proj-1',
  title: 'Founder Podcast Ep 48',
  sourcePlatform: 'youtube',
  sourceUrl: 'https://www.youtube.com/watch?v=LlhTEttKcwQ',
  thumbnailUrl: '/thumb.jpg',
  durationSec: 1200,
  createdAt: '2026-12-01T12:00:00Z',
  summary: 'Podcast summary',
  detectedScenes: [],
  clipCount: 1,
};

const sampleClip: HighlightClip = {
  id: 'clip-1',
  projectId: 'proj-1',
  sourceTitle: 'Founder Podcast Ep 48',
  youtubeVideoId: 'LlhTEttKcwQ',
  title: 'Why "Consistency", Beats Luck',
  hookTitle: 'Stop chasing viral spikes',
  sceneNotes: 'Tight frame on host',
  thumbnailUrl: '/clip.jpg',
  sourceStartSec: 65,
  sourceEndSec: 100,
  durationSec: 35,
  scores: { hook: 24, engagement: 23, value: 22, shareability: 25 },
  totalScore: 94,
  words: [
    { id: 'w1', text: 'Consistency', start: 0.2, end: 0.9 },
    { id: 'w2', text: 'wins.', start: 0.95, end: 1.5 },
  ],
  segments: [{ id: 's1', label: 'Segment 1', startSec: 0, endSec: 35, enabled: true }],
  captionStyle: 'bold-pop',
  captionPositionY: 72,
  captionLanguage: 'English',
  showHookBanner: true,
  aspectRatio: '9:16',
  framingLayout: 'speaker-track',
  cropOffsetX: 0,
  zoomLevel: 1.05,
  editIntensity: 'Bold',
  musicVolume: 20,
  voiceBoost: true,
  description: 'Line 1\nLine 2 with, comma',
  tags: ['shorts', '#viral', 'podcast'],
  createdAt: '2026-12-01T15:00:00Z',
};

test('escapeCsvCell handles quotes, commas, newlines, numbers, and formula injection', () => {
  assert.equal(escapeCsvCell('plain text'), 'plain text');
  assert.equal(escapeCsvCell('hello, world'), '"hello, world"');
  assert.equal(escapeCsvCell('say "hi"'), '"say ""hi"""');
  assert.equal(escapeCsvCell('line1\nline2'), '"line1\nline2"');
  assert.equal(escapeCsvCell(94), '94');
  assert.equal(escapeCsvCell(-12.5), '-12.5');
  assert.equal(escapeCsvCell('=CMD("calc")'), '"\'=CMD(""calc"")"');
  assert.equal(escapeCsvCell('+SUM(A1:A2)'), "'+SUM(A1:A2)");
  assert.equal(escapeCsvCell('@evil'), "'@evil");
});

test('buildClipsCsv outputs UTF-8 BOM, headers, and properly formatted tracking columns', () => {
  const csv = buildClipsCsv([sampleClip], [sampleProject]);
  assert.ok(csv.startsWith('\uFEFF'), 'should include UTF-8 BOM for Excel compatibility');

  const withoutBom = csv.slice(1);
  const firstBreak = withoutBom.indexOf('\r\n');
  const headerLine = withoutBom.slice(0, firstBreak);
  assert.equal(headerLine, CLIP_CSV_HEADERS.join(','));

  const body = withoutBom.slice(firstBreak + 2);
  assert.ok(body.includes('"Why ""Consistency"", Beats Luck"'));
  assert.ok(body.includes('https://www.youtube.com/watch?v=LlhTEttKcwQ'));
  assert.ok(body.includes('1:05,1:40,35,0:35,94,24,23,22,25'));
  assert.ok(body.includes('#shorts #viral #podcast'));
  assert.ok(body.includes('Consistency wins.'));
  assert.ok(body.includes('"Line 1\nLine 2 with, comma"'));
});

test('buildClipsCsvFilename builds clean date-stamped filenames for all, filtered, and selected exports', () => {
  const date = new Date(2026, 11, 8); // Dec 8, 2026
  assert.equal(buildClipsCsvFilename({ date }), 'cutline-clips-2026-12-08.csv');
  assert.equal(
    buildClipsCsvFilename({ selectedCount: 3, date }),
    'cutline-clips-selected-3-2026-12-08.csv'
  );
  assert.equal(
    buildClipsCsvFilename({ projectTitle: 'Founder Podcast: Ep #48!', date }),
    'cutline-clips-founder-podcast-ep-48-2026-12-08.csv'
  );
});
