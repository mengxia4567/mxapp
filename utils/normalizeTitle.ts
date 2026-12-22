import type { SearchResult } from "@/services/api";

const TRAILER_PATTERN = /(预告|预告片|花絮|片段|抢先看|先导片)/;

/** 去掉空白和常见标点，用于跨源标题比较（如「庆余年 第二季」vs「庆余年第二季」） */
export function normalizeTitle(title: string): string {
  return (title || "")
    .toLowerCase()
    .replace(/[\s\u3000·•・\-–—_.,，。!！?？:：'"“”‘’()（）[\]【】]/g, "");
}

export function isTrailerTitle(title: string): boolean {
  return TRAILER_PATTERN.test(title || "");
}

interface MatchCandidate {
  result: SearchResult;
  score: number;
  episodes: number;
  trailer: boolean;
  exact: boolean;
}

function episodeCount(result: SearchResult): number {
  return Array.isArray(result.episodes) ? result.episodes.length : 0;
}

/**
 * 在 /api/search 的全源结果里挑出目标标题的候选：
 * - 优先归一化后完全相等的标题（有精确结果时不混入别名/续集）
 * - 没有精确结果时才退到包含匹配，并按长度差排序
 * - 每源只保留最佳一条；有非预告片结果时剔除预告/花絮
 * - 指定 preferredSource 时优先该源
 */
export function matchSearchResultsByTitle(
  results: SearchResult[],
  query: string,
  preferredSource?: string,
): SearchResult[] {
  const target = normalizeTitle(query);
  if (!target) return [];

  const bestBySource = new Map<string, MatchCandidate>();
  let hasExact = false;

  const consider = (result: SearchResult, exact: boolean) => {
    const normalized = normalizeTitle(result.title);
    if (!normalized) return;
    if (exact && normalized !== target) return;
    if (!exact && normalized !== target && !normalized.includes(target) && !target.includes(normalized)) {
      return;
    }

    const trailer = isTrailerTitle(result.title);
    const episodes = episodeCount(result);
    let score = exact ? 1000 : 500 - Math.min(450, Math.abs(normalized.length - target.length) * 10);
    if (trailer) score -= 350;
    if (preferredSource && result.source === preferredSource) score += 50;
    score += Math.min(20, episodes);

    const candidate: MatchCandidate = { result, score, episodes, trailer, exact };
    const previous = bestBySource.get(result.source);
    if (
      !previous ||
      candidate.score > previous.score ||
      (candidate.score === previous.score && candidate.episodes > previous.episodes)
    ) {
      bestBySource.set(result.source, candidate);
    }
  };

  for (const result of results) {
    const exact = normalizeTitle(result.title) === target;
    if (exact) hasExact = true;
    consider(result, exact);
  }

  let candidates = Array.from(bestBySource.values()).filter((c) =>
    hasExact ? c.exact : true,
  );
  if (candidates.length === 0) return [];

  const nonTrailer = candidates.filter((c) => !c.trailer);
  if (nonTrailer.length > 0) candidates = nonTrailer;

  return candidates
    .sort(
      (a, b) =>
        b.score - a.score ||
        b.episodes - a.episodes ||
        a.result.title.localeCompare(b.result.title),
    )
    .map((c) => c.result);
}
