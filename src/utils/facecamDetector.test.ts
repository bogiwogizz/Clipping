import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  applyDetectedFacecamToConfig,
  applyHeadroomPadding,
  buildFacecamCacheKey,
  clearFacecamDetectionCache,
  computeBoxOverlapRatio,
  getCachedFacecamDetection,
  MAX_FACECAM_GAMEPLAY_OVERLAP,
  MIN_FACECAM_HEIGHT,
  MIN_FACECAM_WIDTH,
  MIN_GAMEPLAY_HEIGHT,
  MIN_GAMEPLAY_WIDTH,
  sanitizeFacecamDetection,
  setCachedFacecamDetection,
  shiftGameplayBoxAwayFromFacecam,
} from './facecamDetector';
import { DEFAULT_SPLIT_SCREEN_CONFIG } from './splitScreenEngine';

describe('facecamDetector sanitization & geometry', () => {
  it('clamps out-of-range coordinates into [0, 1] and enforces minimum box sizes', () => {
    const result = sanitizeFacecamDetection({
      hasFacecam: true,
      confidence: 0.92,
      facecamStyle: 'boxed',
      corner: 'top-left',
      facecamBox: { x: -0.2, y: -0.1, width: 0.03, height: 0.02 },
      gameplayBox: { x: 0.4, y: 0.1, width: 0.12, height: 0.10 },
      reason: 'Tiny corner facecam',
    });

    assert.equal(result.applicable, true);
    assert.equal(result.status, 'detected');
    assert.ok(result.facecamBox.x >= 0 && result.facecamBox.y >= 0);
    assert.ok(result.facecamBox.width >= MIN_FACECAM_WIDTH);
    assert.ok(result.facecamBox.height >= MIN_FACECAM_HEIGHT);
    assert.ok(result.gameplayBox.width >= MIN_GAMEPLAY_WIDTH);
    assert.ok(result.gameplayBox.height >= MIN_GAMEPLAY_HEIGHT);
    assert.ok(result.facecamBox.x + result.facecamBox.width <= 1.0001);
    assert.ok(result.gameplayBox.x + result.gameplayBox.width <= 1.0001);
  });

  it('adds headroom padding around greenscreen and tight facecam detections', () => {
    const tightBox = { x: 0.72, y: 0.12, width: 0.22, height: 0.30 };
    const padded = applyHeadroomPadding(tightBox, 'greenscreen');

    assert.ok(padded.y < tightBox.y, 'top should expand upward for headroom');
    assert.ok(padded.height > tightBox.height, 'height should grow for greenscreen padding');
    assert.ok(padded.x < tightBox.x, 'left side should pad out slightly');
  });

  it('shifts gameplayBox away from facecamBox when overlap exceeds 25%', () => {
    const facecam = { x: 0.02, y: 0.04, width: 0.28, height: 0.34 };
    const overlappingGameplay = { x: 0.0, y: 0.0, width: 0.55, height: 0.85 };

    assert.ok(
      computeBoxOverlapRatio(overlappingGameplay, facecam) > MAX_FACECAM_GAMEPLAY_OVERLAP
    );

    const shifted = shiftGameplayBoxAwayFromFacecam(overlappingGameplay, facecam);
    assert.ok(
      computeBoxOverlapRatio(shifted, facecam) <= MAX_FACECAM_GAMEPLAY_OVERLAP,
      `Expected overlap <= 0.25, got ${computeBoxOverlapRatio(shifted, facecam)}`
    );
    assert.ok(shifted.width >= MIN_GAMEPLAY_WIDTH);
    assert.ok(shifted.height >= MIN_GAMEPLAY_HEIGHT);
  });

  it('rejects detection when hasFacecam is false or confidence < 0.45 without breaking defaults', () => {
    const noCam = sanitizeFacecamDetection({
      hasFacecam: false,
      confidence: 0.9,
      facecamStyle: 'none',
      corner: 'none',
      facecamBox: { x: 0, y: 0, width: 0.2, height: 0.2 },
      gameplayBox: { x: 0.1, y: 0.1, width: 0.8, height: 0.8 },
      reason: 'Pure gameplay footage',
    });
    assert.equal(noCam.applicable, false);
    assert.equal(noCam.status, 'no-facecam');
    assert.match(noCam.statusMessage, /no webcam/i);

    const lowConf = sanitizeFacecamDetection({
      hasFacecam: true,
      confidence: 0.32,
      facecamStyle: 'boxed',
      corner: 'top-right',
      facecamBox: { x: 0.7, y: 0.04, width: 0.25, height: 0.3 },
      gameplayBox: { x: 0.15, y: 0.05, width: 0.6, height: 0.9 },
      reason: 'Ambiguous HUD corner',
    });
    assert.equal(lowConf.applicable, false);
    assert.equal(lowConf.status, 'low-confidence');
    assert.match(lowConf.statusMessage, /32%/);
  });

  it('notifies cleanly when facecamStyle is fullscreen reaction without gameplay', () => {
    const fullscreen = sanitizeFacecamDetection({
      hasFacecam: true,
      confidence: 0.96,
      facecamStyle: 'fullscreen',
      corner: 'center',
      facecamBox: { x: 0.1, y: 0.05, width: 0.8, height: 0.9 },
      gameplayBox: { x: 0.2, y: 0.1, width: 0.6, height: 0.8 },
      reason: 'Just Chatting full-frame camera',
    });
    assert.equal(fullscreen.applicable, false);
    assert.equal(fullscreen.status, 'fullscreen-reaction');
    assert.match(fullscreen.statusMessage, /full-screen reaction/i);
  });

  it('applies validated detection onto SplitScreenConfig and caches by sourceVideoId', () => {
    clearFacecamDetectionCache();
    const detected = sanitizeFacecamDetection({
      hasFacecam: true,
      confidence: 0.94,
      facecamStyle: 'boxed',
      corner: 'top-left',
      facecamBox: { x: 0.02, y: 0.04, width: 0.24, height: 0.30 },
      gameplayBox: { x: 0.30, y: 0.08, width: 0.66, height: 0.86 },
      reason: 'Clear streamer webcam in top-left corner',
    });

    assert.equal(detected.applicable, true);
    assert.equal(detected.badgeLabel, 'Detected: Top-Left · 94%');

    const updatedConfig = applyDetectedFacecamToConfig(DEFAULT_SPLIT_SCREEN_CONFIG, detected);
    assert.equal(updatedConfig.enabled, true);
    assert.deepEqual(updatedConfig.facecamBox, detected.facecamBox);
    assert.deepEqual(updatedConfig.gameplayBox, detected.gameplayBox);

    const key = buildFacecamCacheKey({ projectId: 'proj-stream-1' });
    assert.equal(key, 'proj:proj-stream-1');
    assert.equal(getCachedFacecamDetection(key), null);

    setCachedFacecamDetection(key, detected);
    const cached = getCachedFacecamDetection(key);
    assert.ok(cached);
    assert.equal(cached?.fromCache, true);
    assert.equal(cached?.badgeLabel, 'Detected: Top-Left · 94%');
  });

  it('auto-normalizes 0-100 and 0-1000 bounding boxes before clamping', () => {
    const pctResult = sanitizeFacecamDetection({
      hasFacecam: true,
      confidence: 0.91,
      facecamStyle: 'boxed',
      corner: 'top-right',
      facecamBox: { x: 72, y: 5, width: 24, height: 28 },
      gameplayBox: { x: 4, y: 4, width: 64, height: 90 },
      reason: '0-100 percentage box format',
    });

    assert.equal(pctResult.applicable, true);
    assert.ok(pctResult.facecamBox.x >= 0.68 && pctResult.facecamBox.x <= 0.74);
    assert.ok(pctResult.facecamBox.width >= 0.22 && pctResult.facecamBox.width <= 0.30);

    const milliResult = sanitizeFacecamDetection({
      hasFacecam: true,
      confidence: 0.89,
      facecamStyle: 'boxed',
      corner: 'bottom-left',
      facecamBox: [640, 20, 940, 280] as unknown as Partial<{
        x: number;
        y: number;
        width: number;
        height: number;
      }>,
      gameplayBox: { x: 300, y: 50, width: 680, height: 880 },
      reason: 'Gemini 0-1000 box_2d format',
    });

    assert.equal(milliResult.applicable, true);
    assert.equal(milliResult.corner, 'bottom-left');
    assert.ok(milliResult.facecamBox.x <= 0.04);
    assert.ok(milliResult.facecamBox.y >= 0.58 && milliResult.facecamBox.y <= 0.66);
    assert.ok(milliResult.gameplayBox.width >= 0.6);
  });

  it('rejects facecamBox covering more than 65% of the frame area', () => {
    const oversized = sanitizeFacecamDetection({
      hasFacecam: true,
      confidence: 0.95,
      facecamStyle: 'boxed',
      corner: 'center',
      facecamBox: { x: 0.05, y: 0.05, width: 0.9, height: 0.85 },
      gameplayBox: { x: 0.1, y: 0.1, width: 0.8, height: 0.8 },
      reason: 'Entire frame labeled as webcam',
    });

    assert.equal(oversized.applicable, false);
    assert.equal(oversized.status, 'fullscreen-reaction');
    assert.match(oversized.statusMessage, /65%/);
  });
});

