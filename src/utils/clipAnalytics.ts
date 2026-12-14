import type { HighlightClip, ScheduledPost, SocialPlatform } from '../types';

export type AnalyticsTimeframe = '7d' | '14d' | '30d';

export interface PublishedClipAnalytics {
  postId: string;
  clipId: string;
  clipTitle: string;
  clipThumbnail: string;
  clipDurationSec: number;
  platforms: SocialPlatform[];
  publishedDate: string;
  publishedTime: string;
  totalScore: number;
  estimatedReach: number;
  completionRatePct: number;
  shareCount: number;
  avgWatchSec: number;
  reachTrendPct: number;
  dailyCurve: number[];
}

export interface AnalyticsSummary {
  publishedCount: number;
  totalEstimatedReach: number;
  avgCompletionRatePct: number;
  totalShareCount: number;
  topClipTitle: string | null;
}

const TIMEFRAME_MULTIPLIER: Record<AnalyticsTimeframe, number> = {
  '7d': 1,
  '14d': 1.62,
  '30d': 2.48,
};

const PLATFORM_WEIGHT: Record<SocialPlatform, number> = {
  youtube: 1.25,
  tiktok: 1.35,
  instagram: 1.1,
  x: 0.72,
};

export const PLATFORM_DISPLAY_LABEL: Record<SocialPlatform, string> = {
  youtube: 'YouTube Shorts',
  tiktok: 'TikTok',
  instagram: 'Instagram Reels',
  x: 'X',
};

function stableHash(seed: string): number {
  let hash = 2166136261;
  for (let i = 0; i < seed.length; i += 1) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return Math.abs(hash >>> 0);
}

/**
 * Generates deterministic, score-grounded simulated engagement metrics
 * (Estimated Reach, Completion Rate, Share Count) for every published clip.
 */
export function buildPublishedClipAnalytics(
  posts: readonly ScheduledPost[],
  clips: readonly HighlightClip[],
  options?: {
    platformFilter?: SocialPlatform | 'all';
    timeframe?: AnalyticsTimeframe;
  }
): PublishedClipAnalytics[] {
  const platformFilter = options?.platformFilter ?? 'all';
  const timeframe = options?.timeframe ?? '7d';
  const timeframeScale = TIMEFRAME_MULTIPLIER[timeframe];

  const clipMap = new Map<string, HighlightClip>();
  for (const clip of clips) {
    clipMap.set(clip.id, clip);
  }

  const publishedPosts = posts.filter((post) => {
    if (post.status !== 'published') return false;
    if (platformFilter !== 'all' && !post.platforms.includes(platformFilter)) {
      return false;
    }
    return true;
  });

  const rows: PublishedClipAnalytics[] = publishedPosts.map((post) => {
    const clip = clipMap.get(post.clipId);
    const seed = stableHash(`${post.id}:${post.clipId}`);
    const jitter = (seed % 100) / 100; // 0.00 .. 0.99

    const totalScore = clip?.totalScore ?? 86;
    const hookScore = clip?.scores?.hook ?? Math.round(totalScore * 0.25);
    const engagementScore = clip?.scores?.engagement ?? Math.round(totalScore * 0.25);
    const shareabilityScore = clip?.scores?.shareability ?? Math.round(totalScore * 0.25);
    const durationSec = Math.max(8, clip?.durationSec ?? post.clipDurationSec ?? 32);

    const activePlatforms: SocialPlatform[] =
      platformFilter !== 'all' ? [platformFilter] : post.platforms;
    const platformFactor = activePlatforms.reduce(
      (sum, platform) => sum + (PLATFORM_WEIGHT[platform] ?? 1),
      0
    );

    // Base 7-day estimated reach scaled by clip virality score and platform footprint
    const scoreCurve = Math.pow(Math.max(50, totalScore) / 70, 3.1);
    const baseReach = 24_000 * scoreCurve * Math.max(0.75, platformFactor) * (0.86 + jitter * 0.34);
    const estimatedReach = Math.round((baseReach * timeframeScale) / 10) * 10;

    // Completion rate grounded in hook + engagement + shorter clip retention lift
    const lengthAdjustment = durationSec <= 35 ? 3.2 : durationSec <= 45 ? 0.6 : -2.4;
    const rawCompletion =
      46 +
      hookScore * 0.68 +
      engagementScore * 0.48 +
      lengthAdjustment +
      (jitter - 0.5) * 4.5 -
      (timeframe === '30d' ? 1.4 : timeframe === '14d' ? 0.6 : 0);
    const completionRatePct = Math.round(Math.max(38, Math.min(91, rawCompletion)) * 10) / 10;

    const avgWatchSec = Math.round(((durationSec * completionRatePct) / 100) * 10) / 10;

    // Share count grounded in shareability score and reach
    const shareRate = 0.014 + (shareabilityScore / 25) * 0.026 + jitter * 0.008;
    const shareCount = Math.max(12, Math.round(estimatedReach * shareRate));

    // Deterministic 7-point daily momentum curve
    const dailyCurve: number[] = [];
    for (let day = 0; day < 7; day += 1) {
      const wave = Math.sin((day + (seed % 5)) * 0.85) * 0.16;
      const ramp = 0.55 + (day / 6) * 0.55;
      dailyCurve.push(Math.max(15, Math.round((ramp + wave) * 100)));
    }

    const reachTrendPct = Math.round(
      (6 + (totalScore - 80) * 0.9 + jitter * 12) * (timeframe === '30d' ? 1.15 : 1)
    );

    return {
      postId: post.id,
      clipId: post.clipId,
      clipTitle: clip?.title ?? post.clipTitle,
      clipThumbnail: clip?.thumbnailUrl ?? post.clipThumbnail,
      clipDurationSec: durationSec,
      platforms: post.platforms,
      publishedDate: post.scheduledDate,
      publishedTime: post.scheduledTime,
      totalScore,
      estimatedReach,
      completionRatePct,
      shareCount,
      avgWatchSec,
      reachTrendPct,
      dailyCurve,
    };
  });

  rows.sort((a, b) => b.estimatedReach - a.estimatedReach);
  return rows;
}

export function summarizeClipAnalytics(
  rows: readonly PublishedClipAnalytics[]
): AnalyticsSummary {
  if (rows.length === 0) {
    return {
      publishedCount: 0,
      totalEstimatedReach: 0,
      avgCompletionRatePct: 0,
      totalShareCount: 0,
      topClipTitle: null,
    };
  }

  let totalReach = 0;
  let totalCompletion = 0;
  let totalShares = 0;
  let topRow = rows[0];

  for (const row of rows) {
    totalReach += row.estimatedReach;
    totalCompletion += row.completionRatePct;
    totalShares += row.shareCount;
    if (row.estimatedReach > topRow.estimatedReach) {
      topRow = row;
    }
  }

  return {
    publishedCount: rows.length,
    totalEstimatedReach: totalReach,
    avgCompletionRatePct: Math.round((totalCompletion / rows.length) * 10) / 10,
    totalShareCount: totalShares,
    topClipTitle: topRow.clipTitle,
  };
}

export function formatCompactMetric(value: number): string {
  if (!Number.isFinite(value)) return '0';
  const abs = Math.abs(value);
  if (abs >= 1_000_000) {
    return `${(value / 1_000_000).toFixed(2).replace(/\.?0+$/, '')}M`;
  }
  if (abs >= 10_000) {
    return `${(value / 1_000).toFixed(1).replace(/\.0$/, '')}K`;
  }
  return Math.round(value).toLocaleString('en-US');
}
