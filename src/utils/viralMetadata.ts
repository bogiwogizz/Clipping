import type { HighlightClip, StudioAppState } from '../types';

const DEFAULT_TRENDING_FALLBACK_TAGS = [
  'shorts',
  'viral',
  'fyp',
  'reels',
  'trending',
  'youtubeshorts',
  'tiktok',
  'explorepage',
];

/**
 * Sanitizes and deduplicates social media hashtags (without leading '#').
 */
export function normalizeHashtags(
  input: string[] | string | undefined | null,
  maxCount = 12
): string[] {
  if (!input) return [];
  const rawTokens = Array.isArray(input)
    ? input.flatMap((entry) => String(entry ?? '').split(/[,\n]+/))
    : String(input).split(/[,\s\n]+/);

  const seen = new Set<string>();
  const result: string[] = [];

  for (const raw of rawTokens) {
    // Strip leading hashes, spaces, hyphens, and punctuation to produce clean social tags
    const cleaned = raw
      .trim()
      .replace(/^#+/, '')
      .toLowerCase()
      .replace(/[^a-z0-9_]/g, '');

    if (cleaned.length < 2 || cleaned.length > 36) continue;
    if (seen.has(cleaned)) continue;
    seen.add(cleaned);
    result.push(cleaned);
    if (result.length >= maxCount) break;
  }

  return result;
}

/**
 * Combines primary topic tags with trending broad discovery tags up to maxCount.
 */
export function mergeViralTags(
  primary: string[] | string | undefined,
  fallback: string[] = DEFAULT_TRENDING_FALLBACK_TAGS,
  maxCount = 12
): string[] {
  const combined = [...normalizeHashtags(primary, maxCount), ...normalizeHashtags(fallback, maxCount)];
  return normalizeHashtags(combined, maxCount);
}

/**
 * Renders an array of normalized tags as a ready-to-paste hashtag line.
 */
export function formatHashtagLine(tags: string[]): string {
  const clean = normalizeHashtags(tags, 15);
  return clean.map((t) => `#${t}`).join(' ');
}

/**
 * Formats a complete ready-to-paste social media description + trending hashtags block.
 */
export function formatFullSocialPost(description: string, tags: string[]): string {
  const cleanDesc = description.trim();
  const hashLine = formatHashtagLine(tags);
  if (cleanDesc && hashLine) {
    return `${cleanDesc}\n\n${hashLine}`;
  }
  return cleanDesc || hashLine;
}

/**
 * Deterministic viral-style social post description fallback for manual cuts or legacy clips.
 */
export function buildDefaultClipDescription(input: {
  title: string;
  hookTitle?: string;
  words?: Array<{ text: string }>;
}): string {
  const hook = (input.hookTitle || input.title || 'Watch this until the end').trim();
  const title = (input.title || '').trim();
  const transcriptSnippet = (input.words ?? [])
    .slice(0, 18)
    .map((w) => w.text)
    .join(' ')
    .trim();

  if (transcriptSnippet.length >= 24) {
    const trimmedSnippet = transcriptSnippet.replace(/[.!?,;:\s]+$/, '');
    return `${hook} — "${trimmedSnippet}..." Save this clip for later and drop your take in the comments.`;
  }

  if (title && title.toLowerCase() !== hook.toLowerCase()) {
    return `${hook}. ${title} — watch till the end and share this with someone who needs to hear it today.`;
  }

  return `${hook} — watch until the end, save this clip, and drop your thoughts in the comments.`;
}

/**
 * Hydrates a single clip so description and normalized tags are always present.
 */
export function hydrateClipViralMetadata(
  clip: HighlightClip,
  seedClipById?: Map<string, HighlightClip>
): HighlightClip {
  const seedMatch = seedClipById?.get(clip.id);
  const description =
    (clip.description && clip.description.trim()) ||
    seedMatch?.description ||
    buildDefaultClipDescription({
      title: clip.title,
      hookTitle: clip.hookTitle,
      words: clip.words,
    });

  const normalizedTags = normalizeHashtags(clip.tags, 15);
  const tags =
    normalizedTags.length >= 4
      ? normalizedTags
      : mergeViralTags(
          normalizedTags.length > 0 ? normalizedTags : seedMatch?.tags,
          DEFAULT_TRENDING_FALLBACK_TAGS,
          8
        );

  return {
    ...clip,
    description,
    tags,
  };
}

/**
 * Migrates persisted v1 state into v2 while preserving custom user projects/clips
 * and upgrading default seed projects so all 10 viral clips appear cleanly.
 */
export function migrateV1StudioState(
  v1State: StudioAppState,
  v2Seed: StudioAppState
): StudioAppState {
  const seedProjectIds = new Set(v2Seed.projects.map((p) => p.id));
  const seedClipById = new Map(v2Seed.clips.map((c) => [c.id, c]));

  const customProjects = v1State.projects.filter((p) => !seedProjectIds.has(p.id));
  const customClips = v1State.clips
    .filter((c) => !seedProjectIds.has(c.projectId))
    .map((c) => hydrateClipViralMetadata(c, seedClipById));

  // Preserve custom scheduled posts that don't collide with seed post IDs
  const seedPostIds = new Set(v2Seed.scheduledPosts.map((p) => p.id));
  const customPosts = v1State.scheduledPosts.filter((p) => !seedPostIds.has(p.id));

  // Preserve custom bulk queue items
  const seedBulkIds = new Set(v2Seed.bulkQueue.map((b) => b.id));
  const customBulk = v1State.bulkQueue.filter((b) => !seedBulkIds.has(b.id));

  return {
    projects: [...customProjects, ...v2Seed.projects],
    clips: [...customClips, ...v2Seed.clips],
    bulkQueue: [...customBulk, ...v2Seed.bulkQueue],
    scheduledPosts: [...customPosts, ...v2Seed.scheduledPosts],
  };
}
