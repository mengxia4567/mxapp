import type { SearchResult } from "@/services/api";
import { isTrailerTitle, normalizeTitle } from "@/utils/normalizeTitle";

export type MediaType = "movie" | "tv" | "unknown";

export interface SearchResultWithOptionalResolution extends SearchResult {
  resolution?: string | null;
}

export interface MediaGroup {
  /** Stable grouping key: normalized title + year + type + season */
  key: string;
  /** Display title with release decorations removed */
  title: string;
  canonicalTitle: string;
  year: string;
  mediaType: MediaType;
  typeLabel: string;
  season: string | null;
  poster: string;
  /** Maximum episode count across the sources in this group */
  episodes: number;
  /** Distinct sources, ordered by relevance */
  sources: SearchResultWithOptionalResolution[];
  sourceCount: number;
  /** Only set when an API response already contains resolution data */
  resolution?: string | null;
  trailerOnly: boolean;
}

const CN_DECORATION_PATTERN =
  /(?:完整版|加长版|导演剪辑版|未删减版|未删减|蓝光版|蓝光|超清版|超清|高清版|高清|国语版|国语|粤语版|粤语|剧场版|抢先版|枪版|TC版|HD版|4K版|1080P版|1080P|720P版|720P|中文字幕|中字)/gi;
const EN_DECORATION_PATTERN =
  /\b(?:HDTC|HD|TC|4K|FHD|UHD|BD|BluRay|WEB-DL|WEBRip|HDRip|DVDRip)\b/gi;
const TRAILER_MARKER_PATTERN = /(?:预告片|预告|花絮|片段|抢先看|先导片)/gi;
const MOVIE_TYPE_PATTERN = /(?:电影|movie|film|剧场版|院线)/i;
const TV_TYPE_PATTERN =
  /(?:剧集|电视剧|连续剧|短剧|微短剧|动漫|动画|番剧|综艺|纪录|国产剧|港剧|台剧|美剧|韩剧|日剧|泰剧|英剧|tv|series|show|anime)/i;

const CN_DIGITS: Record<string, number> = {
  零: 0,
  〇: 0,
  一: 1,
  二: 2,
  两: 2,
  三: 3,
  四: 4,
  五: 5,
  六: 6,
  七: 7,
  八: 8,
  九: 9,
};

const parseSeasonToken = (raw: string): number | null => {
  if (/^\d+$/.test(raw)) {
    const parsed = Number(raw);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
  }

  let total = 0;
  let current = 0;
  for (const ch of raw) {
    if (ch === "十") {
      total += (current || 1) * 10;
      current = 0;
    } else if (ch === "百") {
      total += (current || 1) * 100;
      current = 0;
    } else if (ch in CN_DIGITS) {
      current = CN_DIGITS[ch];
    }
  }
  total += current;
  return total > 0 ? total : null;
};

const cleanTitleDecorations = (title: string): string => {
  const raw = (title || "").trim();
  if (!raw) return "";

  const cleaned = raw
    .replace(CN_DECORATION_PATTERN, " ")
    .replace(EN_DECORATION_PATTERN, " ")
    .replace(/[（(【\[]\s*[)）】\]]/g, " ")
    .replace(/[（(【\[]\s*$/g, " ")
    .replace(/^\s*[)）】\]]/g, " ")
    .replace(/\s+/g, " ")
    .replace(/^[\s\-–—_·|/]+|[\s\-–—_·|/]+$/g, "")
    .trim();

  return cleaned || raw;
};

const stripTrailerMarkers = (title: string): string =>
  title
    .replace(TRAILER_MARKER_PATTERN, " ")
    .replace(/[（(【\[]\s*[)）】\]]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

const classifyMediaType = (rawTypeLabel: string): MediaType => {
  if (!rawTypeLabel) return "unknown";
  if (MOVIE_TYPE_PATTERN.test(rawTypeLabel)) return "movie";
  if (TV_TYPE_PATTERN.test(rawTypeLabel)) return "tv";
  return "unknown";
};

const extractTitleAndSeason = (
  cleanTitle: string,
  allowCompactSuffix: boolean,
): { baseTitle: string; season: string | null; hasSeasonMarker: boolean } => {
  let title = cleanTitle;
  let explicitSeason: number | null = null;
  const seasonPatterns = [
    /第\s*([0-9零〇一二两三四五六七八九十百]+)\s*季/g,
    /\bseason\s*(\d{1,2})\b/gi,
    /\bS(\d{1,2})\b/g,
  ];

  for (const pattern of seasonPatterns) {
    title = title.replace(pattern, (_match, token: string) => {
      const parsed = parseSeasonToken(token);
      if (parsed != null && explicitSeason == null) {
        explicitSeason = parsed;
      }
      return " ";
    });
  }

  title = title.replace(/\s+/g, " ").trim();
  if (explicitSeason != null) {
    return { baseTitle: title, season: String(explicitSeason), hasSeasonMarker: true };
  }

  if (allowCompactSuffix) {
    const compact = title.match(/^(.*?[^\d\s])\s*(\d{1,2})$/);
    if (compact) {
      const parsed = parseSeasonToken(compact[2]);
      if (parsed != null) {
        return {
          baseTitle: compact[1].trim(),
          season: String(parsed),
          hasSeasonMarker: true,
        };
      }
    }
  }

  return { baseTitle: title, season: null, hasSeasonMarker: false };
};

const resolutionRank = (resolution?: string | null): number => {
  if (!resolution) return 0;
  const match = resolution.match(/(\d{3,4})p/i);
  return match ? parseInt(match[1], 10) : 0;
};

const yearKey = (year?: string | null): string => String(year ?? "").trim().replace(/年$/, "");

interface ParsedEntry {
  result: SearchResultWithOptionalResolution;
  index: number;
  key: string;
  canonicalTitle: string;
  year: string;
  mediaType: MediaType;
  typeLabel: string;
  season: string | null;
  cleanedTitle: string;
  episodes: number;
  trailer: boolean;
  hasSeasonMarker: boolean;
  resolution?: string | null;
}

const parseEntry = (result: SearchResultWithOptionalResolution, index: number): ParsedEntry | null => {
  const rawTypeLabel = (result.type_name || result.class || "").trim();
  const explicitType = classifyMediaType(rawTypeLabel);
  const cleanedTitle = cleanTitleDecorations(result.title);
  if (!cleanedTitle) return null;

  const groupingTitle = stripTrailerMarkers(cleanedTitle);
  const { baseTitle, season, hasSeasonMarker } = extractTitleAndSeason(
    groupingTitle,
    explicitType !== "movie",
  );
  const canonicalTitle = normalizeTitle(baseTitle);
  if (!canonicalTitle) return null;

  const episodes = Array.isArray(result.episodes) ? result.episodes.length : 0;
  const mediaType: MediaType =
    explicitType !== "unknown"
      ? explicitType
      : episodes > 1 || hasSeasonMarker
        ? "tv"
        : "movie";
  const resolvedSeason = season ?? (mediaType === "tv" ? "1" : null);
  const year = yearKey(result.year);

  return {
    result,
    index,
    key: `${canonicalTitle}|${year}|${mediaType}|${resolvedSeason ?? ""}`,
    canonicalTitle,
    year,
    mediaType,
    typeLabel: rawTypeLabel,
    season: resolvedSeason,
    cleanedTitle,
    episodes,
    trailer: isTrailerTitle(result.title),
    hasSeasonMarker,
    resolution: result.resolution ?? undefined,
  };
};

const compareCandidate = (a: ParsedEntry, b: ParsedEntry): number =>
  Number(a.trailer) - Number(b.trailer) ||
  b.episodes - a.episodes ||
  resolutionRank(b.resolution) - resolutionRank(a.resolution) ||
  Number(b.hasSeasonMarker) - Number(a.hasSeasonMarker) ||
  a.index - b.index;

const compareSourceForDisplay = (a: ParsedEntry, b: ParsedEntry): number =>
  Number(a.trailer) - Number(b.trailer) ||
  b.episodes - a.episodes ||
  resolutionRank(b.resolution) - resolutionRank(a.resolution) ||
  a.index - b.index;

const fallbackTypeLabel = (mediaType: MediaType): string => {
  if (mediaType === "movie") return "电影";
  if (mediaType === "tv") return "剧集";
  return "";
};

const buildGroup = (
  entries: ParsedEntry[],
  groupKey?: string,
  yearOverride?: string,
): MediaGroup | null => {
  if (entries.length === 0) return null;

  // One source may return multiple variants of the same title; keep its best entry.
  const bestBySource = new Map<string, ParsedEntry>();
  for (const entry of entries) {
    const previous = bestBySource.get(entry.result.source);
    if (!previous || compareCandidate(entry, previous) < 0) {
      bestBySource.set(entry.result.source, entry);
    }
  }

  let candidates = Array.from(bestBySource.values());
  const realEntries = candidates.filter((entry) => !entry.trailer);
  const trailerOnly = realEntries.length === 0;
  if (!trailerOnly) {
    candidates = realEntries;
  }
  candidates.sort(compareSourceForDisplay);

  const representative = candidates.slice().sort(compareCandidate)[0];
  const episodes = candidates.reduce((max, entry) => Math.max(max, entry.episodes), 0);
  const resolution = candidates.reduce<string | null>((best, entry) => {
    if (!entry.resolution) return best;
    if (!best || resolutionRank(entry.resolution) > resolutionRank(best)) return entry.resolution;
    return best;
  }, null);

  const sources = candidates.map((entry) => entry.result);
  return {
    key: groupKey ?? representative.key,
    title: representative.cleanedTitle,
    canonicalTitle: representative.canonicalTitle,
    year: yearOverride ?? representative.year,
    mediaType: representative.mediaType,
    typeLabel: representative.typeLabel || fallbackTypeLabel(representative.mediaType),
    season: representative.season,
    poster: representative.result.poster || sources.find((source) => source.poster)?.poster || "",
    episodes,
    sources,
    sourceCount: sources.length,
    resolution: resolution ?? undefined,
    trailerOnly,
  };
};

interface GroupBucket {
  key: string;
  titleKey: string;
  year: string;
  firstIndex: number;
  entries: ParsedEntry[];
}

const titleGroupKeyOf = (entry: ParsedEntry): string =>
  `${entry.canonicalTitle}|${entry.mediaType}|${entry.season ?? ""}`;

const effectiveEntries = (entries: ParsedEntry[]): ParsedEntry[] => {
  const real = entries.filter((entry) => !entry.trailer);
  return real.length > 0 ? real : entries;
};

const comparePrimaryYearBucket = (a: GroupBucket, b: GroupBucket): number => {
  const aEntries = effectiveEntries(a.entries);
  const bEntries = effectiveEntries(b.entries);
  const sourceDiff =
    new Set(bEntries.map((entry) => entry.result.source)).size -
    new Set(aEntries.map((entry) => entry.result.source)).size;
  if (sourceDiff !== 0) return sourceDiff;
  const episodeDiff =
    bEntries.reduce((max, entry) => Math.max(max, entry.episodes), 0) -
    aEntries.reduce((max, entry) => Math.max(max, entry.episodes), 0);
  if (episodeDiff !== 0) return episodeDiff;
  return a.firstIndex - b.firstIndex;
};

/**
 * Aggregate raw /api/search results into one card per media.
 *
 * Grouping dimensions: canonical normalized title + year + media type + season.
 * - Release decorations are stripped, while 上/下 parts stay in the canonical title.
 * - 第一季 / 第二季 / 庆余年2 become season keys; first-season titles without an
 *   explicit season merge with 第一季.
 * - Entries missing a year join the primary known-year group of the same title,
 *   type and season (most sources, then most episodes); if every entry lacks a
 *   year, a single unknown-year group is kept.
 * - Trailer items are removed whenever the same media has a real title. If no real
 *   title exists at all, trailer-only groups are kept so searches still return data.
 */
export function groupSearchResults(results: SearchResult[]): MediaGroup[] {
  if (!Array.isArray(results) || results.length === 0) return [];

  const grouped = new Map<string, GroupBucket>();
  results.forEach((result, index) => {
    const parsed = parseEntry(result as SearchResultWithOptionalResolution, index);
    if (!parsed) return;
    const existing = grouped.get(parsed.key);
    if (existing) {
      existing.entries.push(parsed);
    } else {
      grouped.set(parsed.key, {
        key: parsed.key,
        titleKey: titleGroupKeyOf(parsed),
        year: parsed.year,
        firstIndex: index,
        entries: [parsed],
      });
    }
  });

  const knownByTitleKey = new Map<string, GroupBucket[]>();
  const unknownBuckets: GroupBucket[] = [];
  grouped.forEach((bucket) => {
    if (bucket.year) {
      const list = knownByTitleKey.get(bucket.titleKey);
      if (list) list.push(bucket);
      else knownByTitleKey.set(bucket.titleKey, [bucket]);
    } else {
      unknownBuckets.push(bucket);
    }
  });

  const removedKeys = new Set<string>();
  unknownBuckets.forEach((unknown) => {
    const knownBuckets = knownByTitleKey.get(unknown.titleKey);
    if (!knownBuckets || knownBuckets.length === 0) return;
    const primary = knownBuckets.slice().sort(comparePrimaryYearBucket)[0];
    primary.entries.push(...unknown.entries);
    primary.firstIndex = Math.min(primary.firstIndex, unknown.firstIndex);
    removedKeys.add(unknown.key);
  });

  const groups = Array.from(grouped.values())
    .filter((bucket) => !removedKeys.has(bucket.key))
    .sort((a, b) => a.firstIndex - b.firstIndex)
    .map((bucket) => buildGroup(bucket.entries, bucket.key, bucket.year))
    .filter((group): group is MediaGroup => group !== null);

  const hasRealTitle = groups.some((group) => !group.trailerOnly);
  return hasRealTitle ? groups.filter((group) => !group.trailerOnly) : groups;
}
