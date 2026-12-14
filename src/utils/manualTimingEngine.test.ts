import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildManualClipsFromRanges,
  formatTimingInput,
  parseBulkTimingLines,
  parseFlexibleTimestamp,
  validateManualTimingRow,
} from './manualTimingEngine';
import type { SourceProject } from '../types';

test('parseFlexibleTimestamp handles seconds, MM:SS, HH:MM:SS, and 1m20s formats cleanly', () => {
  assert.equal(parseFlexibleTimestamp('0:15'), 15);
  assert.equal(parseFlexibleTimestamp('01:25.5'), 85.5);
  assert.equal(parseFlexibleTimestamp('1:02:30'), 3750);
  assert.equal(parseFlexibleTimestamp('45'), 45);
  assert.equal(parseFlexibleTimestamp('1m20s'), 80);
  assert.equal(parseFlexibleTimestamp('1:75'), null);
  assert.equal(parseFlexibleTimestamp('abc'), null);
  assert.equal(parseFlexibleTimestamp(''), null);
});

test('validateManualTimingRow validates ordering, minimum length, and video bounds', () => {
  const ok = validateManualTimingRow(
    { id: 'r1', startInput: '0:10', endInput: '0:42', title: 'Intro hook' },
    0,
    { maxDurationSec: 120 }
  );
  assert.equal(ok.valid, true);
  assert.equal(ok.timing?.startSec, 10);
  assert.equal(ok.timing?.endSec, 42);
  assert.equal(ok.timing?.durationSec, 32);
  assert.equal(ok.timing?.title, 'Intro hook');

  const reversed = validateManualTimingRow(
    { id: 'r2', startInput: '0:50', endInput: '0:20', title: '' },
    1
  );
  assert.equal(reversed.valid, false);
  assert.match(reversed.error ?? '', /after start/i);

  const tooShort = validateManualTimingRow(
    { id: 'r3', startInput: '0:10', endInput: '0:11', title: '' },
    2
  );
  assert.equal(tooShort.valid, false);
  assert.match(tooShort.error ?? '', /at least 2 seconds/i);

  const outOfBounds = validateManualTimingRow(
    { id: 'r4', startInput: '0:10', endInput: '1:40', title: '' },
    3,
    { maxDurationSec: 60 }
  );
  assert.equal(outOfBounds.valid, false);
  assert.match(outOfBounds.error ?? '', /exceeds video length/i);
});

test('parseBulkTimingLines parses multi-line timestamp lists with optional titles', () => {
  const parsed = parseBulkTimingLines(`
    0:15 - 0:45 Opening hook
    1:10-1:55 | Main breakdown
    00:02:10 to 00:02:40 Final takeaway
    not a timing line
  `);
  assert.equal(parsed.length, 3);
  assert.equal(parsed[0].startInput, '0:15');
  assert.equal(parsed[0].endInput, '0:45');
  assert.equal(parsed[0].title, 'Opening hook');
  assert.equal(parsed[1].title, 'Main breakdown');
  assert.equal(parsed[2].startInput, '2:10');
  assert.equal(parsed[2].endInput, '2:40');
});

test('buildManualClipsFromRanges produces editable HighlightClip items with exact source ranges', () => {
  const project: SourceProject = {
    id: 'proj-1',
    title: 'Founder Episode',
    sourcePlatform: 'youtube',
    youtubeVideoId: 'jNQXAC9IVRw',
    thumbnailUrl: 'https://i.ytimg.com/vi/jNQXAC9IVRw/hqdefault.jpg',
    durationSec: 120,
    createdAt: '2026-12-06T00:00:00Z',
    summary: 'Manual clips',
    detectedScenes: [],
    clipCount: 2,
  };

  const clips = buildManualClipsFromRanges({
    project,
    timings: [
      { id: 't1', startSec: 5, endSec: 19, durationSec: 14, title: 'Elephant clip' },
      { id: 't2', startSec: 20, endSec: 45, durationSec: 25, title: 'Second moment' },
    ],
    aspectRatio: '9:16',
    captionStyle: 'bold-pop',
    editIntensity: 'Bold',
    autoCaptionsEnabled: true,
    captionLanguage: 'English',
  });

  assert.equal(clips.length, 2);
  assert.equal(clips[0].sourceStartSec, 5);
  assert.equal(clips[0].sourceEndSec, 19);
  assert.equal(clips[0].durationSec, 14);
  assert.equal(clips[0].youtubeVideoId, 'jNQXAC9IVRw');
  assert.equal(clips[0].segments[0].endSec, 14);
  assert.equal(formatTimingInput(85.5), '1:25.5');
});
