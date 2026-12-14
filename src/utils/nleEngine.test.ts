import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildLumetriCssFilter,
  cycleSegmentSpeed,
  DEFAULT_COLOR_GRADE,
  duplicateSegment,
  formatPremiereTimecode,
  razorCutSegments,
  rippleDeleteSegment,
  snapTime,
  trimSegmentEdge,
  trimSegmentsToInOut,
} from './nleEngine';
import type { TimelineSegment } from '../types';

const baseSegments: TimelineSegment[] = [
  { id: 's1', label: 'Clip 1', startSec: 0, endSec: 20, enabled: true },
  { id: 's2', label: 'Clip 2', startSec: 20, endSec: 40, enabled: true },
];

test('razorCutSegments slices segment at playhead and relabels cleanly', () => {
  const cut = razorCutSegments(baseSegments, 10);
  assert.equal(cut.length, 3);
  assert.equal(cut[0].endSec, 10);
  assert.equal(cut[1].startSec, 10);
  assert.equal(cut[1].endSec, 20);
  assert.equal(cut[2].label, 'Clip 3');

  // Too close to edge should not cut
  const ignored = razorCutSegments(baseSegments, 0.3, 1.2);
  assert.equal(ignored.length, 2);
});

test('rippleDeleteSegment deletes segment and closes timeline gap seamlessly', () => {
  const res = rippleDeleteSegment(baseSegments, 's1');
  assert.equal(res.segments.length, 1);
  assert.equal(res.segments[0].id, 's2');
  assert.equal(res.segments[0].startSec, 0);
  assert.equal(res.segments[0].endSec, 20);
  assert.equal(res.totalDurationSec, 20);
});

test('duplicateSegment clones clip inline and shifts downstream segments', () => {
  const res = duplicateSegment(baseSegments, 's1');
  assert.equal(res.segments.length, 3);
  assert.equal(res.segments[1].startSec, 20);
  assert.equal(res.segments[1].endSec, 40);
  assert.equal(res.segments[2].startSec, 40);
  assert.equal(res.segments[2].endSec, 60);
  assert.equal(res.totalDurationSec, 60);
});

test('trimSegmentEdge supports rolling edit and ripple trim', () => {
  const rolling = trimSegmentEdge(baseSegments, 's1', 'end', 15, false);
  assert.equal(rolling.segments[0].endSec, 15);
  assert.equal(rolling.segments[1].startSec, 15);
  assert.equal(rolling.totalDurationSec, 40);

  const ripple = trimSegmentEdge(baseSegments, 's1', 'end', 15, true);
  assert.equal(ripple.segments[0].endSec, 15);
  assert.equal(ripple.segments[1].startSec, 15);
  assert.equal(ripple.segments[1].endSec, 35);
  assert.equal(ripple.totalDurationSec, 35);
});

test('trimSegmentsToInOut crops segments to work area and rebases to 0', () => {
  const res = trimSegmentsToInOut(baseSegments, 5, 30);
  assert.equal(res.segments.length, 2);
  assert.equal(res.segments[0].startSec, 0);
  assert.equal(res.segments[0].endSec, 15);
  assert.equal(res.segments[1].startSec, 15);
  assert.equal(res.segments[1].endSec, 25);
  assert.equal(res.totalDurationSec, 25);
});

test('snapTime, cycleSegmentSpeed, buildLumetriCssFilter, and formatPremiereTimecode work deterministically', () => {
  assert.equal(
    snapTime(12.2, true, [{ id: 'm1', timeSec: 12.4, label: 'Hook' }]),
    12.4
  );
  assert.equal(snapTime(12.2, true, [], 0.5), 12);
  assert.equal(snapTime(12.23, false), 12.23);

  const sped = cycleSegmentSpeed(baseSegments, 's1');
  assert.equal(sped[0].speed, 1.25);

  assert.equal(buildLumetriCssFilter(DEFAULT_COLOR_GRADE), 'none');
  const css = buildLumetriCssFilter({
    preset: 'Cinematic',
    exposure: -10,
    contrast: 20,
    saturation: -100,
    temperature: 15,
    vignette: 30,
  });
  assert.match(css, /brightness\(0\.90\)/);
  assert.match(css, /contrast\(1\.20\)/);
  assert.match(css, /saturate\(0\.00\)/);
  assert.match(css, /sepia\(/);

  assert.equal(formatPremiereTimecode(65.5, 30), '00:01:05:15');
});
