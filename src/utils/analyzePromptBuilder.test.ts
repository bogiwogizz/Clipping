import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildAnalyzeVideoPrompt,
  normalizeAnalyzedClips,
} from './analyzePromptBuilder';

describe('analyzePromptBuilder', () => {
  it('builds distinct prompts for audio-or-video vs context-fallback so fallback never refuses with zero clips', () => {
    const audioPrompt = buildAnalyzeVideoPrompt({
      mode: 'audio-or-video',
      clipCount: 3,
      sourceTitle: 'I Tried The LAZIEST Way to Make Money With AI',
      channelName: 'Mark Tilbury',
      canonicalUrl: 'https://www.youtube.com/watch?v=LlhTEttKcwQ',
      durationSec: 900,
      analyzedWindowSec: 150,
      minDurationSec: 25,
      maxDurationSec: 55,
      editIntensity: 'Bold',
      language: 'English',
    });

    const fallbackPrompt = buildAnalyzeVideoPrompt({
      mode: 'context-fallback',
      clipCount: 10,
      sourceTitle: 'I Tried The LAZIEST Way to Make Money With AI',
      channelName: 'Mark Tilbury',
      canonicalUrl: 'https://www.youtube.com/watch?v=LlhTEttKcwQ',
      durationSec: 900,
      analyzedWindowSec: 150,
      minDurationSec: 25,
      maxDurationSec: 55,
      editIntensity: 'Bold',
      language: 'English',
    });

    assert.match(audioPrompt, /Listened Audio Window: 0s to 150s/);
    assert.match(audioPrompt, /NEVER return an empty clips array/);
    assert.doesNotMatch(fallbackPrompt, /Listened Audio Window/);
    assert.match(fallbackPrompt, /Direct audio streaming was unavailable/);
    assert.match(fallbackPrompt, /EXACTLY 10 distinct, non-empty highlight clips/);
    assert.match(fallbackPrompt, /4 to 6 concise timed phrase cues/);
  });

  it('normalizes clips with bounds, viral metadata, and fallback timed words when cues are missing', () => {
    const normalized = normalizeAnalyzedClips(
      [
        {
          title: 'The easiest AI income test',
          hookTitle: 'Can lazy AI actually make money?',
          startSec: 12,
          endSec: 48,
          scores: { hook: 24, engagement: 23, value: 22, shareability: 24 },
          suggestedTags: ['#AI', 'sidehustle', '#Shorts'],
          cues: [],
        },
      ],
      { strictWindowSec: 150 }
    );

    assert.equal(normalized.length, 1);
    assert.equal(normalized[0].startSec, 12);
    assert.equal(normalized[0].endSec, 48);
    assert.ok(normalized[0].words.length >= 4);
    assert.ok(normalized[0].description.length > 20);
    assert.ok(normalized[0].suggestedTags.includes('ai'));
    assert.ok(normalized[0].suggestedTags.includes('shorts'));
    assert.ok(normalized[0].suggestedTags.length >= 8);
  });

  it('returns empty array when model returns zero clips so server knows to trigger fallback retry', () => {
    assert.deepEqual(normalizeAnalyzedClips([], { strictWindowSec: 150 }), []);
    assert.deepEqual(normalizeAnalyzedClips(undefined, { strictWindowSec: 150 }), []);
  });
});
