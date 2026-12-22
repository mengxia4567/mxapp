import type { SearchResult } from "@/services/api";
import type { MediaGroup } from "@/utils/groupSearchResults";

export interface ResolutionProbeTarget {
  key: string;
  url: string;
}

const resultKey = (result: SearchResult): string =>
  `${String(result.source ?? "")}\u0000${String(result.id ?? "")}`;

/**
 * Merge the authoritative full result set with optimistic fast results.
 * Results are deduped by source + id; full entries win, while fast-only entries
 * are appended so a narrower or incomplete full response never drops them.
 */
export function mergeSearchResults(
  fullResults: SearchResult[] | null | undefined,
  fastResults: SearchResult[] | null | undefined,
): SearchResult[] {
  const merged: SearchResult[] = [];
  const seen = new Set<string>();

  const append = (results: SearchResult[] | null | undefined) => {
    if (!Array.isArray(results)) return;
    for (const result of results) {
      if (!result) continue;
      const key = resultKey(result);
      if (seen.has(key)) continue;
      seen.add(key);
      merged.push(result);
    }
  };

  append(fullResults);
  append(fastResults);
  return merged;
}

/** Return the first playable episode URL from a group's sources, if present. */
export function getGroupProbeUrl(group: MediaGroup): string | null {
  for (const source of group.sources) {
    if (!Array.isArray(source.episodes)) continue;
    const firstEpisode = source.episodes[0];
    if (typeof firstEpisode === "string" && firstEpisode.trim()) {
      return firstEpisode;
    }
  }
  return null;
}

/**
 * Pick up to `limit` eligible groups that still need a resolution probe.
 * Groups already probed in this search or already carrying a resolution are skipped.
 */
export function selectResolutionProbeTargets(
  groups: MediaGroup[],
  probedKeys: ReadonlySet<string>,
  limit: number,
): ResolutionProbeTarget[] {
  if (limit <= 0) return [];
  const targets: ResolutionProbeTarget[] = [];

  for (const group of groups) {
    if (targets.length >= limit) break;
    if (group.resolution || probedKeys.has(group.key)) continue;
    const url = getGroupProbeUrl(group);
    if (!url) continue;
    targets.push({ key: group.key, url });
  }

  return targets;
}

/** Re-apply real probe results that finished before a regroup replaced the list. */
export function overlayKnownResolutions(
  groups: MediaGroup[],
  knownResolutions: ReadonlyMap<string, string>,
): MediaGroup[] {
  if (knownResolutions.size === 0) return groups;
  return groups.map((group) => {
    if (group.resolution) return group;
    const known = knownResolutions.get(group.key);
    return known ? { ...group, resolution: known } : group;
  });
}

/** Apply a real probed resolution without overwriting data already supplied by the API. */
export function applyProbedResolution(
  groups: MediaGroup[],
  groupKey: string,
  resolution: string,
): MediaGroup[] {
  return groups.map((group) =>
    group.key === groupKey && !group.resolution ? { ...group, resolution } : group,
  );
}
