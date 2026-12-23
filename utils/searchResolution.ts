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
 * Fast entries keep their original order as a stable prefix so the first card
 * does not jump when the full response arrives. Entries with the same
 * source + id are updated in place with the full payload, and full-only
 * entries are appended at the end.
 */
export function mergeSearchResults(
  fullResults: SearchResult[] | null | undefined,
  fastResults: SearchResult[] | null | undefined,
): SearchResult[] {
  const fullByKey = new Map<string, SearchResult>();
  if (Array.isArray(fullResults)) {
    for (const result of fullResults) {
      if (!result) continue;
      const key = resultKey(result);
      if (!fullByKey.has(key)) {
        fullByKey.set(key, result);
      }
    }
  }

  const merged: SearchResult[] = [];
  const seen = new Set<string>();

  if (Array.isArray(fastResults)) {
    for (const result of fastResults) {
      if (!result) continue;
      const key = resultKey(result);
      if (seen.has(key)) continue;
      seen.add(key);
      merged.push(fullByKey.get(key) ?? result);
    }
  }

  if (Array.isArray(fullResults)) {
    for (const result of fullResults) {
      if (!result) continue;
      const key = resultKey(result);
      if (seen.has(key)) continue;
      seen.add(key);
      merged.push(result);
    }
  }

  return merged;
}

/**
 * Drop probe bookkeeping for groups that disappeared after regrouping so the
 * resolution probe budget is spent on the current result set.
 */
export function pruneProbeStateForGroups(
  groups: MediaGroup[],
  probedKeys: ReadonlySet<string>,
  queue: readonly ResolutionProbeTarget[],
): { activeKeys: Set<string>; probedKeys: Set<string>; queue: ResolutionProbeTarget[] } {
  const activeKeys = new Set(groups.map((group) => group.key));
  return {
    activeKeys,
    probedKeys: new Set(Array.from(probedKeys).filter((key) => activeKeys.has(key))),
    queue: queue.filter((target) => activeKeys.has(target.key)),
  };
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
