import test from 'node:test';
import assert from 'node:assert/strict';
import { mapWithConcurrency, safeParseJsonObject, TtlLruCache } from './perfUtils';

test('TtlLruCache evicts least-recently-used entry and expires TTL', async () => {
  const cache = new TtlLruCache<string>({ maxEntries: 2, defaultTtlMs: 200 });
  cache.set('a', 'alpha');
  cache.set('b', 'beta');
  // Touch 'a' so 'b' becomes LRU
  assert.equal(cache.get('a'), 'alpha');
  cache.set('c', 'gamma');
  assert.equal(cache.get('b'), undefined);
  assert.equal(cache.get('a'), 'alpha');
  assert.equal(cache.get('c'), 'gamma');

  cache.set('short', 'temp', 25);
  await new Promise((r) => setTimeout(r, 40));
  assert.equal(cache.get('short'), undefined);
});

test('mapWithConcurrency preserves order and caps concurrent workers', async () => {
  let active = 0;
  let maxActive = 0;
  const items = [1, 2, 3, 4, 5, 6];

  const out = await mapWithConcurrency(items, 2, async (n) => {
    active += 1;
    maxActive = Math.max(maxActive, active);
    await new Promise((r) => setTimeout(r, (7 - n) * 5));
    active -= 1;
    return n * 10;
  });

  assert.deepEqual(out, [10, 20, 30, 40, 50, 60]);
  assert.ok(maxActive <= 2, `expected <= 2 concurrent workers, got ${maxActive}`);
});

test('safeParseJsonObject parses clean JSON, fenced JSON, and JSON wrapped in prose', () => {
  assert.deepEqual(safeParseJsonObject<{ ok: boolean }>('{"ok":true}'), { ok: true });
  assert.deepEqual(
    safeParseJsonObject<{ cues: string[] }>('```json\n{"cues":["a","b"]}\n```'),
    { cues: ['a', 'b'] }
  );
  assert.deepEqual(
    safeParseJsonObject<{ count: number }>('Here is the result:\n{"count": 3}\nDone!'),
    { count: 3 }
  );
  assert.throws(() => safeParseJsonObject('[1,2,3]'));
  assert.throws(() => safeParseJsonObject('not json at all'));
});
