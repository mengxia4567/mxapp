import { create } from "zustand";
import { SearchResult, api } from "@/services/api";
import { probeStream } from "@/services/m3u8";
import { primeVodPathPrefs } from "@/services/vodPath";
import { getSourcePrefsSync, primeSourcePrefs } from "@/services/sourcePrefs";
import { useSettingsStore } from "@/stores/settingsStore";
import { FavoriteManager } from "@/services/storage";
import Logger from "@/utils/Logger";
import { matchSearchResultsByTitle } from "@/utils/normalizeTitle";
import type { MediaGroup } from "@/utils/groupSearchResults";

const logger = Logger.withTag("DetailStore");

// 源偏好用于详情首屏选源，模块加载时就开始预热，避免第一次进详情拿到默认空偏好。
primeSourcePrefs().catch(() => undefined);

export type SearchResultWithResolution = SearchResult & {
  resolution?: string | null;
  /** 当前链路首分片实测速度 KB/s（0 = 未测到） */
  speedKb?: number;
  /** 直连实测速度 KB/s */
  speedDirect?: number;
  /** 经代理实测速度 KB/s */
  speedProxy?: number;
  /** 实测更快的链路（决定播放路径） */
  path?: "direct" | "proxy";
};

export interface SourceSummary {
  source: string;
  source_name: string;
  resolution: string | null | undefined;
  speedKb?: number;
  speedDirect?: number;
  speedProxy?: number;
  path?: "direct" | "proxy";
}

interface DetailState {
  q: string | null;
  /** Set only when detail was opened from an already-aggregated search group */
  activeGroupKey: string | null;
  searchResults: SearchResultWithResolution[];
  sources: SourceSummary[];
  detail: SearchResultWithResolution | null;
  loading: boolean;
  error: string | null;
  allSourcesLoaded: boolean;
  controller: AbortController | null;
  isFavorited: boolean;
  failedSources: Set<string>; // 记录失败的source列表

  init: (q: string, preferredSource?: string, id?: string) => Promise<void>;
  initFromGroup: (group: MediaGroup, preferredSource?: string) => void;
  setDetail: (detail: SearchResultWithResolution) => Promise<void>;
  abort: () => void;
  toggleFavorite: () => Promise<void>;
  markSourceAsFailed: (source: string, reason: string) => void;
  clearFailedSources: () => void;
  getNextAvailableSource: (currentSource: string, episodeIndex: number) => SearchResultWithResolution | null;
}

const resRank = (resolution?: string | null): number => {
  if (!resolution) return 0;
  const match = resolution.match(/(\d{3,4})p/i);
  return match ? parseInt(match[1], 10) : 0;
};

const rankOf = (item: { resolution?: string | null; speedKb?: number }) => [
  resRank(item.resolution),
  item.speedKb ?? 0,
];

const sortSearchResults = (results: SearchResultWithResolution[]): SearchResultWithResolution[] =>
  results.slice().sort((a, b) => {
    const [ar, as_] = rankOf(a);
    const [br, bs] = rankOf(b);
    return br - ar || bs - as_;
  });

const applySourcePreferences = (sorted: SearchResultWithResolution[]) => {
  // 本机偏好：被隐藏的源不进列表（全都隐藏时退回完整列表，避免出现空页）
  const prefs = getSourcePrefsSync();
  const visible = sorted.filter((r) => !prefs.hidden.includes(r.source));
  const list = visible.length ? visible : sorted;
  return {
    searchResults: list,
    sources: list.map<SourceSummary>((r) => ({
      source: r.source,
      source_name: r.source_name,
      resolution: r.resolution,
      speedKb: r.speedKb ?? 0,
      speedDirect: r.speedDirect,
      speedProxy: r.speedProxy,
      path: r.path,
    })),
    preferred: prefs.preferred,
  };
};

/** 背景补清晰度：只解析播放列表，不再下载分片测速；并发 4 路，避免 20+ 源同时抢带宽。 */
const probeResolutions = async (
  results: SearchResultWithResolution[],
  signal: AbortSignal,
): Promise<SearchResultWithResolution[]> => {
  if (results.length === 0) return [];
  const enriched: SearchResultWithResolution[] = new Array(results.length);
  let probeIndex = 0;
  const probeWorker = async () => {
    while (probeIndex < results.length && !signal.aborted) {
      const i = probeIndex++;
      const searchResult = results[i];
      let resolution: string | null = searchResult.resolution ?? null;
      try {
        if (!resolution && searchResult.episodes && searchResult.episodes.length > 0) {
          const probe = await probeStream(searchResult.episodes[0], signal, "proxy", {
            resolutionOnly: true,
          });
          resolution = probe.resolution;
        }
      } catch (e) {
        if ((e as Error).name !== "AbortError") {
          logger.info(`Failed to probe ${searchResult.source_name}`, e);
        }
      }
      enriched[i] = { ...searchResult, resolution: resolution ?? null };
    }
  };
  await Promise.all(Array.from({ length: Math.min(4, results.length) }, () => probeWorker()));
  return enriched;
};

const useDetailStore = create<DetailState>((set, get) => ({
  q: null,
  activeGroupKey: null,
  searchResults: [],
  sources: [],
  detail: null,
  loading: true,
  error: null,
  allSourcesLoaded: false,
  controller: null,
  isFavorited: false,
  failedSources: new Set(),

  init: async (q, preferredSource, id) => {
    const { controller: oldController } = get();
    if (oldController) {
      oldController.abort();
    }
    const newController = new AbortController();
    const signal = newController.signal;

    set({
      q,
      activeGroupKey: null,
      loading: true,
      searchResults: [],
      detail: null,
      error: null,
      allSourcesLoaded: false,
      controller: newController,
    });

    const { videoSource } = useSettingsStore.getState();
    primeVodPathPrefs().catch(() => undefined);
    primeSourcePrefs().catch(() => undefined);

    /** 把一批结果并入 store（含排序）：测速结果只是「附加信息」，不影响先出结果 */
    const applyResults = (
      state: { searchResults: SearchResultWithResolution[]; detail: SearchResultWithResolution | null },
      incoming: SearchResultWithResolution[],
      merge: boolean,
    ) => {
      const existing = new Set(state.searchResults.map((r) => r.source));
      const fresh = incoming.filter((r) => !existing.has(r.source));
      const sorted = sortSearchResults(merge ? [...state.searchResults, ...fresh] : incoming);
      const applied = applySourcePreferences(sorted);
      const currentDetail = state.detail;
      const matchingCurrent = currentDetail
        ? applied.searchResults.find((r) => r.source === currentDetail.source)
        : undefined;
      const preferred = applied.preferred
        ? applied.searchResults.find((r) => r.source === applied.preferred)
        : undefined;
      return {
        searchResults: applied.searchResults,
        sources: applied.sources,
        detail: matchingCurrent ?? preferred ?? applied.searchResults[0] ?? (merge ? currentDetail : null),
      };
    };

    const processAndSetResults = async (results: SearchResult[], merge = false) => {
      // 1) 先把结果放出来（不等测速）——搜索体验优先：列表立刻可见、可点播，
      //    清晰度与速度随后补上（几十个源逐个测速要好几秒，之前会一直卡在加载页）。
      set((state) => applyResults(state, results as SearchResultWithResolution[], merge));

      // 2) 后台补清晰度（只做展示）
      const enriched = await probeResolutions(results as SearchResultWithResolution[], signal);

      if (signal.aborted) return;

      // 3) 把测速结果合并回去（按 source 覆盖对应行），并重排一次
      set((state) => {
        const bySource = new Map(enriched.map((r) => [r.source, r]));
        const merged = state.searchResults.map((r) => bySource.get(r.source) ?? r);
        // 本轮新增但 store 里还没有的（极端情况）也补上
        for (const r of enriched) {
          if (!merged.some((x) => x.source === r.source)) merged.push(r);
        }
        return applyResults({ ...state, searchResults: merged }, merged, false);
      });
    };

    try {
      const preferred =
        preferredSource && preferredSource !== "douban" ? preferredSource : undefined;
      const canUsePreferredFastPath = !!(preferred && id);

      const applyMatched = async (matched: SearchResult[], merge = false): Promise<boolean> => {
        if (matched.length === 0) return false;
        const filtered = videoSource.enabledAll
          ? matched
          : matched.filter((r) => videoSource.sources[r.source]);
        if (filtered.length === 0) {
          logger.error(`[ERROR] All matched sources are disabled in settings for "${q}"`);
          set({
            error: "没有可用的视频源，请检查设置或联系管理员",
            loading: false,
          });
          return false;
        }
        await processAndSetResults(filtered, merge);
        set({ loading: false });
        return true;
      };

      if (canUsePreferredFastPath) {
        // 快路径：优先查用户点击的那个源（/api/search/one）；失败再用全源搜索 + 标题归一化兜底。
        let preferredResult: SearchResult[] = [];
        let preferredSearchError: any = null;

        try {
          const response = await api.searchVideo(q, preferred!, signal);
          preferredResult = response.results || [];
        } catch (error) {
          preferredSearchError = error;
          logger.error(`[ERROR] API searchVideo (preferred) FAILED - source: ${preferred}, error:`, error);
        }

        if (signal.aborted) return;

        if (preferredResult.length > 0) {
          logger.info(
            `[SUCCESS] Preferred source "${preferred}" found ${preferredResult.length} results for "${q}"`,
          );
          const matchedPreferred = matchSearchResultsByTitle(preferredResult, q, preferred);
          await applyMatched(matchedPreferred.length > 0 ? matchedPreferred : preferredResult, false);
        } else {
          if (preferredSearchError) {
            logger.warn(
              `[FALLBACK] Preferred source "${preferred}" failed with error, trying all sources immediately`,
            );
          } else {
            logger.warn(
              `[FALLBACK] Preferred source "${preferred}" returned 0 results for "${q}", trying all sources immediately`,
            );
          }

          try {
            const { results: allResults } = await api.searchVideos(q, { matchTitle: q });
            if (signal.aborted) return;
            const matched = matchSearchResultsByTitle(allResults, q, preferred);
            logger.info(`[FALLBACK] Normalized matches: ${matched.length} for "${q}"`);
            if (matched.length > 0) {
              await applyMatched(matched, false);
            } else {
              logger.error(`[ERROR] FALLBACK search found no matching results for "${q}"`);
              set({
                error: `未找到 "${q}" 的播放源，请检查标题或稍后重试`,
                loading: false,
              });
            }
          } catch (fallbackError) {
            logger.error(`[ERROR] FALLBACK search FAILED:`, fallbackError);
            set({
              error: `搜索失败：${fallbackError instanceof Error ? fallbackError.message : "网络错误，请稍后重试"}`,
              loading: false,
            });
          }
        }

        // 后台补齐其它源（不阻塞首屏）；同样走归一化标题匹配。
        if (preferredResult.length > 0) {
          try {
            const { results: allResults } = await api.searchVideos(q, { matchTitle: q });
            if (signal.aborted) return;
            const matched = matchSearchResultsByTitle(allResults, q, preferred);
            if (matched.length > 0) {
              await applyMatched(matched, true);
            }
          } catch (backgroundError) {
            logger.warn(`[WARN] Background search failed, but preferred source already succeeded:`, backgroundError);
          }
        }
      } else {
        // 首页/豆瓣/无源上下文：一次全源搜索 + 归一化标题匹配（不再对 22 个源逐个 /api/search/one）。
        try {
          const { results: allResults } = await api.searchVideos(q, { matchTitle: q });
          if (signal.aborted) return;
          const matched = matchSearchResultsByTitle(allResults, q, preferredSource);
          logger.info(`[SEARCH] Normalized matches: ${matched.length} for "${q}"`);
          if (matched.length > 0) {
            await applyMatched(matched, false);
          } else {
            set({
              error: `未找到 "${q}" 的播放源，请尝试其他关键词或稍后重试`,
              loading: false,
            });
          }
        } catch (searchError) {
          logger.error(`[ERROR] All-source search failed:`, searchError);
          set({
            error: `搜索失败：${searchError instanceof Error ? searchError.message : "网络错误，请稍后重试"}`,
            loading: false,
          });
        }
      }

      const finalState = get();

      // 最终检查：如果所有搜索都完成但仍然没有结果
      if (finalState.searchResults.length === 0 && !finalState.error) {
        logger.error(`[ERROR] All search attempts completed but no results found for "${q}"`);
        set({ error: `未找到 "${q}" 的播放源，请检查标题拼写或稍后重试` });
      } else if (finalState.searchResults.length > 0) {
        logger.info(
          `[SUCCESS] DetailStore.init completed successfully with ${finalState.searchResults.length} sources`,
        );
      }

      if (finalState.detail) {
        const { source, id } = finalState.detail;
        logger.info(`[INFO] Checking favorite status for source: ${source}, id: ${id}`);
        try {
          const isFavorited = await FavoriteManager.isFavorited(source, id.toString());
          set({ isFavorited });
          logger.info(`[INFO] Favorite status: ${isFavorited}`);
        } catch (favoriteError) {
          logger.warn(`[WARN] Failed to check favorite status:`, favoriteError);
        }
      } else {
        logger.warn(`[WARN] No detail found after all search attempts for "${q}"`);
      }
    } catch (e) {
      if ((e as Error).name !== "AbortError") {
        logger.error(`[ERROR] DetailStore.init caught unexpected error:`, e);
        const errorMessage = e instanceof Error ? e.message : "获取数据失败";
        set({ error: `搜索失败：${errorMessage}` });
      } else {
        logger.info(`[INFO] DetailStore.init aborted by user`);
      }
    } finally {
      if (!signal.aborted) {
        set({ loading: false, allSourcesLoaded: true });
        logger.info(`[INFO] DetailStore.init cleanup completed`);
      }
    }
  },

  initFromGroup: (group, preferredSource) => {
    const { controller: oldController } = get();
    oldController?.abort();
    const newController = new AbortController();
    const signal = newController.signal;

    primeVodPathPrefs().catch(() => undefined);
    primeSourcePrefs().catch(() => undefined);

    const { videoSource } = useSettingsStore.getState();
    const allSources = (group.sources || []).map((item) => ({ ...item })) as SearchResultWithResolution[];
    const enabledSources = videoSource.enabledAll
      ? allSources
      : allSources.filter((r) => videoSource.sources[r.source]);

    if (enabledSources.length === 0) {
      set({
        q: group.title,
        activeGroupKey: group.key,
        loading: false,
        searchResults: [],
        sources: [],
        detail: null,
        error: "没有可用的视频源，请检查设置或联系管理员",
        allSourcesLoaded: true,
        controller: newController,
        isFavorited: false,
        failedSources: new Set(),
      });
      return;
    }

    const sorted = sortSearchResults(enabledSources);
    const applied = applySourcePreferences(sorted);
    const preferredKey = applied.preferred || preferredSource;
    const preferred = preferredKey
      ? applied.searchResults.find((r) => r.source === preferredKey)
      : undefined;
    const initialDetail = preferred ?? applied.searchResults[0] ?? null;

    // 点击聚合卡片时数据已经在内存里：立即出详情，不重新请求 /api/search。
    set({
      q: group.title,
      activeGroupKey: group.key,
      loading: false,
      searchResults: applied.searchResults,
      sources: applied.sources,
      detail: initialDetail,
      error: initialDetail ? null : "没有可用的播放源",
      allSourcesLoaded: false,
      controller: newController,
      isFavorited: false,
      failedSources: new Set(),
    });

    if (!initialDetail) {
      set({ allSourcesLoaded: true });
      return;
    }

    void (async () => {
      const enrichment = probeResolutions(applied.searchResults, signal).catch((error) => {
        if (!signal.aborted) {
          logger.warn("Failed to enrich group resolutions:", error);
        }
        return null;
      });

      try {
        const isFavorited = await FavoriteManager.isFavorited(initialDetail.source, initialDetail.id.toString());
        if (!signal.aborted) {
          const currentDetail = get().detail;
          if (currentDetail?.source === initialDetail.source && currentDetail.id === initialDetail.id) {
            set({ isFavorited });
          }
        }
      } catch (favoriteError) {
        logger.warn("Failed to check favorite status for group detail:", favoriteError);
      }

      const enriched = await enrichment;
      if (signal.aborted) return;
      if (!enriched) {
        set({ allSourcesLoaded: true });
        return;
      }

      set((state) => {
        const bySource = new Map(enriched.map((r) => [r.source, r]));
        const merged = state.searchResults.map((r) => bySource.get(r.source) ?? r);
        for (const r of enriched) {
          if (!merged.some((x) => x.source === r.source)) merged.push(r);
        }
        const next = applySourcePreferences(sortSearchResults(merged));
        const currentDetail = state.detail;
        const nextDetail =
          (currentDetail && next.searchResults.find((r) => r.source === currentDetail.source)) ||
          next.searchResults[0] ||
          null;
        return {
          searchResults: next.searchResults,
          sources: next.sources,
          detail: nextDetail,
          allSourcesLoaded: true,
        };
      });
    })();
  },

  setDetail: async (detail) => {
    set({ detail });
    const { source, id } = detail;
    const isFavorited = await FavoriteManager.isFavorited(source, id.toString());
    const current = get().detail;
    if (current?.source === source && current.id === id) {
      set({ isFavorited });
    }
  },

  abort: () => {
    get().controller?.abort();
  },

  toggleFavorite: async () => {
    const { detail } = get();
    if (!detail) return;

    const { source, id, title, poster, source_name, episodes, year } = detail;
    const favoriteItem = {
      cover: poster,
      title,
      poster,
      source_name,
      total_episodes: episodes.length,
      search_title: get().q!,
      year: year || "",
    };

    const newIsFavorited = await FavoriteManager.toggle(source, id.toString(), favoriteItem);
    set({ isFavorited: newIsFavorited });
  },

  markSourceAsFailed: (source: string, reason: string) => {
    const { failedSources } = get();
    const newFailedSources = new Set(failedSources);
    newFailedSources.add(source);

    logger.warn(`[SOURCE_FAILED] Marking source "${source}" as failed due to: ${reason}`);
    logger.info(`[SOURCE_FAILED] Total failed sources: ${newFailedSources.size}`);

    set({ failedSources: newFailedSources });
  },

  clearFailedSources: () => set({ failedSources: new Set() }),

  getNextAvailableSource: (currentSource: string, episodeIndex: number) => {
    const { searchResults, failedSources } = get();

    logger.info(`[SOURCE_SELECTION] Looking for alternative to "${currentSource}" for episode ${episodeIndex + 1}`);
    logger.info(`[SOURCE_SELECTION] Failed sources: [${Array.from(failedSources).join(", ")}]`);

    // 过滤掉当前source和已失败的sources
    const availableSources = searchResults.filter(
      (result) =>
        result.source !== currentSource &&
        !failedSources.has(result.source) &&
        result.episodes &&
        result.episodes.length > episodeIndex,
    );

    logger.info(`[SOURCE_SELECTION] Available sources: ${availableSources.length}`);
    availableSources.forEach((source) => {
      logger.info(
        `[SOURCE_SELECTION] - ${source.source} (${source.source_name}): ${source.episodes?.length || 0} episodes`,
      );
    });

    if (availableSources.length === 0) {
      logger.error(`[SOURCE_SELECTION] No available sources for episode ${episodeIndex + 1}`);
      return null;
    }

    // 优先选择有高分辨率的source
    const sortedSources = availableSources.sort((a, b) => {
      const aResolution = a.resolution || "";
      const bResolution = b.resolution || "";

      // 优先级: 1080p > 720p > 其他 > 无分辨率
      const resolutionPriority = (res: string) => {
        if (res.includes("1080")) return 4;
        if (res.includes("720")) return 3;
        if (res.includes("480")) return 2;
        if (res.includes("360")) return 1;
        return 0;
      };

      return resolutionPriority(bResolution) - resolutionPriority(aResolution);
    });

    const selectedSource = sortedSources[0];
    logger.info(
      `[SOURCE_SELECTION] Selected fallback source: ${selectedSource.source} (${selectedSource.source_name}) with resolution: ${selectedSource.resolution || "unknown"}`,
    );

    return selectedSource;
  },
}));

export const sourcesSelector = (state: DetailState) => state.sources;
export default useDetailStore;
export const episodesSelectorBySource = (source: string) => (state: DetailState) =>
  state.searchResults.find((r) => r.source === source)?.episodes || [];
