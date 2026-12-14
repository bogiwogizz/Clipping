import type { HighlightClip, SourceProject } from '../types';
import { formatTimecode } from './clipEngine';

export const CLIP_CSV_HEADERS = [
  'Clip ID',
  'Clip Title',
  'Hook Title',
  'Source Video',
  'Source Platform',
  'Source URL',
  'Source Start',
  'Source End',
  'Duration (s)',
  'Duration',
  'Virality Score',
  'Hook Score',
  'Engagement Score',
  'Value Score',
  'Shareability Score',
  'Aspect Ratio',
  'Edit Intensity',
  'Caption Language',
  'Caption Style',
  'Word Count',
  'Description',
  'Hashtags',
  'Transcript',
  'Created At',
] as const;

const FORMULA_PREFIX_RE = /^[=+\-@\t\r]/;
const NUMERIC_STRING_RE = /^-?\d+(?:\.\d+)?$/;

/**
 * Escapes a single CSV cell per RFC 4180 and neutralizes spreadsheet formula injection
 * when untrusted string values start with formula trigger characters.
 */
export function escapeCsvCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') {
    return Number.isFinite(value) ? String(value) : '';
  }

  let str = String(value);
  if (FORMULA_PREFIX_RE.test(str) && !NUMERIC_STRING_RE.test(str)) {
    str = `'${str}`;
  }

  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * Converts a list of generated HighlightClips into a UTF-8 BOM RFC 4180 CSV string
 * ready for Excel, Google Sheets, Notion, or Airtable external tracking.
 */
export function buildClipsCsv(
  clips: readonly HighlightClip[],
  projects: readonly SourceProject[] = []
): string {
  const projectMap = new Map<string, SourceProject>();
  for (const project of projects) {
    projectMap.set(project.id, project);
  }

  const lines: string[] = [CLIP_CSV_HEADERS.map(escapeCsvCell).join(',')];

  for (const clip of clips) {
    const project = projectMap.get(clip.projectId);
    const sourceUrl =
      project?.sourceUrl ||
      (clip.youtubeVideoId ? `https://www.youtube.com/watch?v=${clip.youtubeVideoId}` : '');
    const sourcePlatform =
      project?.sourcePlatform || (clip.youtubeVideoId ? 'youtube' : 'upload');
    const hashtags = (clip.tags ?? [])
      .map((tag) => tag.trim().replace(/^#+/, ''))
      .filter(Boolean)
      .map((tag) => `#${tag}`)
      .join(' ');
    const transcript = (clip.words ?? [])
      .map((word) => word.text.trim())
      .filter(Boolean)
      .join(' ');

    const row: Array<string | number> = [
      clip.id,
      clip.title,
      clip.hookTitle || '',
      clip.sourceTitle || project?.title || '',
      sourcePlatform,
      sourceUrl,
      formatTimecode(clip.sourceStartSec),
      formatTimecode(clip.sourceEndSec),
      Math.round(clip.durationSec * 100) / 100,
      formatTimecode(clip.durationSec),
      clip.totalScore,
      clip.scores?.hook ?? '',
      clip.scores?.engagement ?? '',
      clip.scores?.value ?? '',
      clip.scores?.shareability ?? '',
      clip.aspectRatio,
      clip.editIntensity,
      clip.captionLanguage || 'English',
      clip.captionStyle,
      clip.words?.length ?? 0,
      clip.description || '',
      hashtags,
      transcript,
      clip.createdAt,
    ];

    lines.push(row.map(escapeCsvCell).join(','));
  }

  return `\uFEFF${lines.join('\r\n')}`;
}

/**
 * Generates a clean, filesystem-safe CSV filename reflecting active filters or selection.
 */
export function buildClipsCsvFilename(options?: {
  selectedCount?: number;
  projectTitle?: string;
  date?: Date;
}): string {
  const now = options?.date ?? new Date();
  const stamp = [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, '0'),
    String(now.getDate()).padStart(2, '0'),
  ].join('-');

  if (options?.selectedCount && options.selectedCount > 0) {
    return `cutline-clips-selected-${options.selectedCount}-${stamp}.csv`;
  }

  if (options?.projectTitle && options.projectTitle.trim()) {
    const slug = options.projectTitle
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 36);
    if (slug) {
      return `cutline-clips-${slug}-${stamp}.csv`;
    }
  }

  return `cutline-clips-${stamp}.csv`;
}

/**
 * Triggers a browser download for a generated CSV string.
 */
export function downloadCsvFile(csvContent: string, filename: string): void {
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
