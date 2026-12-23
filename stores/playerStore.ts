import { create } from "zustand";
import Toast from "react-native-toast-message";
import { AVPlaybackStatus, Video } from "expo-av";
import { RefObject } from "react";
import { PlayRecord, PlayRecordManager, PlayerSettingsManager } from "@/services/storage";
import useDetailStore, { episodesSelectorBySource } from "./detailStore";
import Logger from "@/utils/Logger";
import { api, unwrapVodProxyUrl } from "@/services/api";
import { getVodPathSync, primeVodPathPrefs, setVodPathSync, type VodPath } from "@/services/vodPath";

// 预热链路偏好缓存（播放路径上是同步读取）
primeVodPathPrefs().catch(() => undefined);

const logger = Logger.withTag("PlayerStore");
const MAX_FALLBACK_ATTEMPTS = 5;
const INTRO_SKIP_TOLERANCE_MS = 500;

// 点播链路：按源记忆，**默认代理**（代理=162，客户端到 CDN 常被防盗链/CORS 拦，代理是通用路径）；
// 用户可在播放页手动切直连（切到直连后若失败，会自动回落代理重试一次）。
// 不再自动按测速结果切换 —— 电视上「直连速度好」但实际播放持续缓冲的情况太多。
const toPlayUrl = (ep: string, source: string, mode: VodPath): string => {
  if (mode === "direct") return ep;
  try {
    return api.getVodProxyUrl(ep) || ep;
  } catch {
    return ep;
  }
};

interface Episode {
  url: string;
  title: string;
}

interface PlayerState {
  videoRef: RefObject<Video> | null;
  currentEpisodeIndex: number;
  episodes: Episode[];
  /** 原始播放地址（未套代理），切换线路时用它重新生成 episodes */
  rawEpisodes: string[];
  /** 当前线路（手动选择，按源记忆） */
  vodPath: VodPath;
  status: AVPlaybackStatus | null;
  isLoading: boolean;
  /** 所有播放源都失败：控制层显示「重试」 */
  loadFailed: boolean;
  /** 重试时递增，用作 Video 的 key 强制重新载入 */
  reloadNonce: number;
  showControls: boolean;
  showEpisodeModal: boolean;
  showSourceModal: boolean;
  showSpeedModal: boolean;
  showIntroOutroModal: boolean;
  showNextEpisodeOverlay: boolean;
  isSeeking: boolean;
  seekPosition: number;
  progressPosition: number;
  initialPosition: number;
  playbackRate: number;
  introEndTime?: number;
  outroStartTime?: number;
  autoSkipIntro: boolean;
  autoSkipOutro: boolean;
  setVideoRef: (ref: RefObject<Video>) => void;
  loadVideo: (options: {
    source: string;
    id: string;
    title: string;
    episodeIndex: number;
    position?: number;
  }) => Promise<void>;
  playEpisode: (index: number) => void;
  /** 手动切换直连 / 代理（记住到该源，并原地重载当前集） */
  setVodPath: (mode: VodPath) => void;
  togglePlayPause: () => void;
  seek: (duration: number) => void;
  handlePlaybackStatusUpdate: (newStatus: AVPlaybackStatus) => void;
  setLoading: (loading: boolean) => void;
  setShowControls: (show: boolean) => void;
  setShowEpisodeModal: (show: boolean) => void;
  setShowSourceModal: (show: boolean) => void;
  setShowSpeedModal: (show: boolean) => void;
  setShowIntroOutroModal: (show: boolean) => void;
  setShowNextEpisodeOverlay: (show: boolean) => void;
  setPlaybackRate: (rate: number) => void;
  setIntroEndTime: () => void;
  setOutroStartTime: () => void;
  setIntroEndTimeAt: (positionMs: number | null) => boolean;
  setOutroStartTimeAt: (positionMs: number | null) => boolean;
  setAutoSkipIntro: (enabled: boolean) => void;
  setAutoSkipOutro: (enabled: boolean) => void;
  skipIntro: () => void;
  reset: () => void;
  retry: () => void;
  _seekTimeout?: NodeJS.Timeout;
  _isRecordSaveThrottled: boolean;
  _fallbackAttempts: number;
  _failedPlayUrls: Set<string>;
  _handlingVideoError: boolean;
  _introSkippedKey: string | null;
  // Internal helper
  _savePlayRecord: (updates?: Partial<PlayRecord>, options?: { immediate?: boolean }) => void;
  handleVideoError: (errorType: "ssl" | "network" | "other", failedUrl: string) => Promise<void>;
}

const usePlayerStore = create<PlayerState>((set, get) => ({
  videoRef: null,
  episodes: [],
  rawEpisodes: [],
  vodPath: "proxy",
  currentEpisodeIndex: -1,
  status: null,
  isLoading: true,
  loadFailed: false,
  reloadNonce: 0,
  showControls: false,
  showEpisodeModal: false,
  showSourceModal: false,
  showSpeedModal: false,
  showIntroOutroModal: false,
  showNextEpisodeOverlay: false,
  isSeeking: false,
  seekPosition: 0,
  progressPosition: 0,
  initialPosition: 0,
  playbackRate: 1.0,
  introEndTime: undefined,
  outroStartTime: undefined,
  autoSkipIntro: true,
  autoSkipOutro: true,
  _seekTimeout: undefined,
  _isRecordSaveThrottled: false,
  _fallbackAttempts: 0,
  _failedPlayUrls: new Set(),
  _handlingVideoError: false,
  _introSkippedKey: null,

  setVideoRef: (ref) => set({ videoRef: ref }),

  loadVideo: async ({ source, id, episodeIndex, position, title }) => {
    const detailState = useDetailStore.getState();
    let detail = detailState.detail;
    const detailMatchesVideo =
      !!detail &&
      detail.source === source &&
      String(detail.id) === String(id) &&
      detail.title === title;
    let episodes = episodesSelectorBySource(
      detailMatchesVideo ? detail!.source : source,
    )(detailState);

    logger.info(
      detailMatchesVideo
        ? `[INFO] Using matching detail source "${source}" to get episodes`
        : `[INFO] Detail does not match requested video (source: ${source}, id: ${id}); using provided source`,
    );

    set({
      isLoading: true,
      loadFailed: false,
      _fallbackAttempts: 0,
      _failedPlayUrls: new Set(),
      _handlingVideoError: false,
      _introSkippedKey: null,
    });

    const needsDetailInit =
      !detail ||
      detail.source !== source ||
      String(detail.id) !== String(id) ||
      detail.title !== title ||
      !episodes ||
      episodes.length === 0;

    if (needsDetailInit) {
      await useDetailStore.getState().init(title, source, id);

      detail = useDetailStore.getState().detail;

      if (!detail) {
        logger.error(`[ERROR] Detail not found after initialization for "${title}" (source: ${source}, id: ${id})`);

        // 检查DetailStore的错误状态
        const detailStoreState = useDetailStore.getState();
        if (detailStoreState.error) {
          logger.error(`[ERROR] DetailStore error: ${detailStoreState.error}`);
          set({
            isLoading: false,
            // 可以选择在这里设置一个错误状态，但playerStore可能没有error字段
          });
        } else {
          logger.error(`[ERROR] DetailStore init completed but no detail found and no error reported`);
          set({ isLoading: false });
        }
        return;
      }

      // 使用DetailStore找到的实际source来获取episodes，而不是原始的preferredSource
      logger.info(`[INFO] Using actual source "${detail.source}" instead of preferred source "${source}"`);
      episodes = episodesSelectorBySource(detail.source)(useDetailStore.getState());

      if (!episodes || episodes.length === 0) {
        logger.error(`[ERROR] No episodes found for "${title}" from source "${detail.source}" (${detail.source_name})`);

        // 尝试从searchResults中直接获取episodes
        const detailStoreState = useDetailStore.getState();
        logger.info(
          `[INFO] Available sources in searchResults: ${detailStoreState.searchResults.map((r) => `${r.source}(${r.episodes?.length || 0} episodes)`).join(", ")}`,
        );

        // 如果当前source没有episodes，尝试使用第一个有episodes的source
        const sourceWithEpisodes = detailStoreState.searchResults.find((r) => r.episodes && r.episodes.length > 0);
        if (sourceWithEpisodes) {
          logger.info(
            `[FALLBACK] Using alternative source "${sourceWithEpisodes.source}" with ${sourceWithEpisodes.episodes.length} episodes`,
          );
          episodes = sourceWithEpisodes.episodes;
          // 更新detail为有episodes的source
          detail = sourceWithEpisodes;
        } else {
          logger.error(`[ERROR] No source with episodes found in searchResults`);
          set({ isLoading: false });
          return;
        }
      }

      logger.info(`[SUCCESS] Detail and episodes loaded - source: ${detail.source_name}, episodes: ${episodes.length}`);
    }

    // 最终验证：确保我们有有效的detail和episodes数据
    if (!detail) {
      logger.error(`[ERROR] Final check failed: detail is null`);
      set({ isLoading: false });
      return;
    }

    if (!episodes || episodes.length === 0) {
      logger.error(
        `[ERROR] Final check failed: no episodes available for source "${detail.source}" (${detail.source_name})`,
      );
      set({ isLoading: false });
      return;
    }

    logger.info(`[SUCCESS] Final validation passed - detail: ${detail.source_name}, episodes: ${episodes.length}`);

    try {
      const playRecord = await PlayRecordManager.get(detail!.source, detail!.id.toString());

      const playerSettings = await PlayerSettingsManager.get(detail!.source, detail!.id.toString());

      const savedPlaybackRate = playerSettings?.playbackRate || 1.0;
      const introEndTime = playRecord?.introEndTime ?? playerSettings?.introEndTime;
      const outroStartTime = playRecord?.outroStartTime ?? playerSettings?.outroStartTime;
      const autoSkipIntro = playRecord?.autoSkipIntro ?? playerSettings?.autoSkipIntro ?? true;
      const autoSkipOutro = playRecord?.autoSkipOutro ?? playerSettings?.autoSkipOutro ?? true;

      const path = getVodPathSync(detail!.source);
      const mappedEpisodes = episodes.map((ep, index) => ({
        url: toPlayUrl(ep, detail!.source, path),
        title: `第 ${index + 1} 集`,
      }));
      const requestedIndex = Number.isFinite(episodeIndex) ? Math.floor(episodeIndex) : 0;
      const safeEpisodeIndex = Math.max(0, Math.min(requestedIndex, episodes.length - 1));
      const safeInitialPosition = Number.isFinite(position) ? Math.max(0, position as number) : 0;

      set({
        isLoading: false,
        currentEpisodeIndex: safeEpisodeIndex,
        initialPosition: safeInitialPosition,
        playbackRate: savedPlaybackRate,
        episodes: mappedEpisodes,
        rawEpisodes: episodes,
        vodPath: path,
        introEndTime,
        outroStartTime,
        autoSkipIntro,
        autoSkipOutro,
        loadFailed: false,
      });
    } catch (error) {
      logger.debug("Failed to load play record", error);
      set({ isLoading: false });
    }
  },

  playEpisode: async (index) => {
    const { episodes, videoRef } = get();
    if (index >= 0 && index < episodes.length) {
      set({
        currentEpisodeIndex: index,
        showNextEpisodeOverlay: false,
        initialPosition: 0,
        progressPosition: 0,
        seekPosition: 0,
        loadFailed: false,
        _fallbackAttempts: 0,
        _failedPlayUrls: new Set(),
        _handlingVideoError: false,
        _introSkippedKey: null,
      });
      try {
        await videoRef?.current?.replayAsync();
      } catch (error) {
        logger.debug("Failed to replay video:", error);
        Toast.show({ type: "error", text1: "播放失败" });
      }
    }
  },

  setVodPath: (mode) => {
    const { rawEpisodes, status, reloadNonce, vodPath } = get();
    if (!rawEpisodes.length || mode === vodPath) return;
    const source = useDetailStore.getState().detail?.source ?? "";
    // 保留当前进度：status.positionMillis 是毫秒（progressPosition 是比例，不能直接用）
    const resumeMs = status?.isLoaded ? status.positionMillis || 0 : get().initialPosition || 0;
    setVodPathSync(source, mode);
    set({
      vodPath: mode,
      episodes: rawEpisodes.map((ep, index) => ({
        url: toPlayUrl(ep, source, mode),
        title: `第 ${index + 1} 集`,
      })),
      initialPosition: resumeMs,
      isLoading: true,
      loadFailed: false,
      reloadNonce: reloadNonce + 1,
      _fallbackAttempts: 0,
      _failedPlayUrls: new Set(),
      _handlingVideoError: false,
      _introSkippedKey: null,
    });
    Toast.show({
      type: "success",
      text1: mode === "proxy" ? "已切到代理线路" : "已切到直连线路",
    });
  },

  togglePlayPause: async () => {
    const { status, videoRef } = get();
    if (status?.isLoaded) {
      try {
        if (status.isPlaying) {
          await videoRef?.current?.pauseAsync();
        } else {
          await videoRef?.current?.playAsync();
        }
      } catch (error) {
        logger.debug("Failed to toggle play/pause:", error);
        Toast.show({ type: "error", text1: "操作失败" });
      }
    }
  },

  seek: async (duration) => {
    const { status, videoRef } = get();
    if (!status?.isLoaded || !status.durationMillis) return;

    const newPosition = Math.max(0, Math.min(status.positionMillis + duration, status.durationMillis));
    try {
      await videoRef?.current?.setPositionAsync(newPosition);
    } catch (error) {
      logger.debug("Failed to seek video:", error);
      Toast.show({ type: "error", text1: "快进/快退失败" });
    }

    set({
      isSeeking: true,
      seekPosition: newPosition / status.durationMillis,
    });

    if (get()._seekTimeout) {
      clearTimeout(get()._seekTimeout);
    }
    const timeoutId = setTimeout(() => set({ isSeeking: false }), 1000);
    set({ _seekTimeout: timeoutId });
  },

  setIntroEndTime: () => {
    const { status, introEndTime: existingIntroEndTime } = get();
    const detail = useDetailStore.getState().detail;
    if (!status?.isLoaded || !detail) return;

    if (existingIntroEndTime) {
      // Clear the time
      set({ introEndTime: undefined, _introSkippedKey: null });
      get()._savePlayRecord({ introEndTime: undefined }, { immediate: true });
      Toast.show({
        type: "info",
        text1: "已清除片头时间",
      });
    } else {
      // Set the time
      const newIntroEndTime = status.positionMillis;
      set({ introEndTime: newIntroEndTime, _introSkippedKey: null });
      get()._savePlayRecord({ introEndTime: newIntroEndTime }, { immediate: true });
      Toast.show({
        type: "success",
        text1: "设置成功",
        text2: "片头时间已记录。",
      });
    }
  },

  setOutroStartTime: () => {
    const { status, outroStartTime: existingOutroStartTime } = get();
    const detail = useDetailStore.getState().detail;
    if (!status?.isLoaded || !detail) return;

    if (existingOutroStartTime) {
      // Clear the time
      set({ outroStartTime: undefined });
      get()._savePlayRecord({ outroStartTime: undefined }, { immediate: true });
      Toast.show({
        type: "info",
        text1: "已清除片尾时间",
      });
    } else {
      // Set the time
      if (!status.durationMillis) return;
      const newOutroStartTime = status.durationMillis - status.positionMillis;
      set({ outroStartTime: newOutroStartTime });
      get()._savePlayRecord({ outroStartTime: newOutroStartTime }, { immediate: true });
      Toast.show({
        type: "success",
        text1: "设置成功",
        text2: "片尾时间已记录。",
      });
    }
  },

  setIntroEndTimeAt: (positionMs) => {
    const detail = useDetailStore.getState().detail;
    if (!detail) return false;

    if (positionMs === null) {
      set({ introEndTime: undefined, _introSkippedKey: null });
      void PlayerSettingsManager.save(detail.source, detail.id.toString(), { introEndTime: undefined });
      Toast.show({ type: "info", text1: "已清除片头时间" });
      return true;
    }

    const { status } = get();
    if (!status?.isLoaded || !Number.isFinite(positionMs)) return false;

    const duration = status.durationMillis || 0;
    const nextIntroEndTime = Math.max(0, Math.floor(positionMs));
    if (nextIntroEndTime <= 0 || (duration > 0 && nextIntroEndTime >= duration)) {
      Toast.show({ type: "error", text1: "当前位置不能设为片头结束" });
      return false;
    }

    set({ introEndTime: nextIntroEndTime, _introSkippedKey: null });
    void PlayerSettingsManager.save(detail.source, detail.id.toString(), { introEndTime: nextIntroEndTime });
    Toast.show({ type: "success", text1: "已设置片头结束" });
    return true;
  },

  setOutroStartTimeAt: (positionMs) => {
    const detail = useDetailStore.getState().detail;
    if (!detail) return false;

    if (positionMs === null) {
      set({ outroStartTime: undefined });
      void PlayerSettingsManager.save(detail.source, detail.id.toString(), { outroStartTime: undefined });
      Toast.show({ type: "info", text1: "已清除片尾时间" });
      return true;
    }

    const { status, introEndTime } = get();
    const duration = status?.isLoaded ? status.durationMillis || 0 : 0;
    if (!status?.isLoaded || !duration || !Number.isFinite(positionMs)) return false;

    const nextOutroPosition = Math.max(0, Math.floor(positionMs));
    if (nextOutroPosition <= 0 || nextOutroPosition >= duration) {
      Toast.show({ type: "error", text1: "当前位置不能设为片尾开始" });
      return false;
    }
    if (introEndTime && nextOutroPosition <= introEndTime) {
      Toast.show({ type: "error", text1: "片尾开始需晚于片头结束" });
      return false;
    }

    const nextOutroStartTime = Math.max(0, duration - nextOutroPosition);
    set({ outroStartTime: nextOutroStartTime });
    void PlayerSettingsManager.save(detail.source, detail.id.toString(), { outroStartTime: nextOutroStartTime });
    Toast.show({ type: "success", text1: "已设置片尾开始" });
    return true;
  },

  setAutoSkipIntro: (enabled) => {
    set({ autoSkipIntro: enabled, ...(enabled ? { _introSkippedKey: null } : {}) });
    const detail = useDetailStore.getState().detail;
    if (detail) {
      void PlayerSettingsManager.save(detail.source, detail.id.toString(), { autoSkipIntro: enabled });
    }
  },

  setAutoSkipOutro: (enabled) => {
    set({ autoSkipOutro: enabled });
    const detail = useDetailStore.getState().detail;
    if (detail) {
      void PlayerSettingsManager.save(detail.source, detail.id.toString(), { autoSkipOutro: enabled });
    }
  },

  skipIntro: () => {
    const { introEndTime, videoRef, currentEpisodeIndex } = get();
    if (!introEndTime) return;
    const skipKey = `${currentEpisodeIndex}:${introEndTime}`;
    const seekPromise = videoRef?.current?.setPositionAsync(introEndTime);
    if (!seekPromise) return;
    void seekPromise
      .then(() => {
        const latest = get();
        if (
          latest.currentEpisodeIndex === currentEpisodeIndex &&
          latest.introEndTime === introEndTime
        ) {
          set({ _introSkippedKey: skipKey });
        }
      })
      .catch((error) => {
        logger.debug("Failed to skip intro:", error);
      });
  },

  _savePlayRecord: (updates = {}, options = {}) => {
    const { immediate = false } = options;
    if (!immediate) {
      if (get()._isRecordSaveThrottled) {
        return;
      }
      set({ _isRecordSaveThrottled: true });
      setTimeout(() => {
        set({ _isRecordSaveThrottled: false });
      }, 10000); // 10 seconds
    }

    const { detail } = useDetailStore.getState();
    const {
      currentEpisodeIndex,
      episodes,
      status,
      introEndTime,
      outroStartTime,
      autoSkipIntro,
      autoSkipOutro,
    } = get();
    if (detail && status?.isLoaded) {
      const existingRecord = {
        introEndTime,
        outroStartTime,
        autoSkipIntro,
        autoSkipOutro,
      };
      PlayRecordManager.save(detail.source, detail.id.toString(), {
        title: detail.title,
        cover: detail.poster || "",
        index: currentEpisodeIndex + 1,
        total_episodes: episodes.length,
        play_time: Math.floor(status.positionMillis / 1000),
        total_time: status.durationMillis ? Math.floor(status.durationMillis / 1000) : 0,
        source_name: detail.source_name,
        year: detail.year || "",
        ...existingRecord,
        ...updates,
      });
    }
  },

  handlePlaybackStatusUpdate: (newStatus) => {
    if (!newStatus.isLoaded) {
      if (newStatus.error) {
        logger.debug(`Playback Error: ${newStatus.error}`);
      }
      set({ status: newStatus });
      return;
    }

    const {
      currentEpisodeIndex,
      episodes,
      introEndTime,
      outroStartTime,
      autoSkipIntro,
      autoSkipOutro,
      playEpisode,
      videoRef,
      _introSkippedKey,
    } = get();
    const detail = useDetailStore.getState().detail;
    const progressPosition = newStatus.durationMillis ? newStatus.positionMillis / newStatus.durationMillis : 0;
    const safeIntroEndTime = introEndTime && introEndTime > 0 ? introEndTime : undefined;

    if (
      autoSkipIntro &&
      safeIntroEndTime &&
      newStatus.positionMillis + INTRO_SKIP_TOLERANCE_MS < safeIntroEndTime
    ) {
      const skipKey = `${currentEpisodeIndex}:${safeIntroEndTime}`;
      if (_introSkippedKey !== skipKey && videoRef?.current) {
        set({ status: newStatus, progressPosition });
        void videoRef.current
          .setPositionAsync(safeIntroEndTime)
          .then(() => {
            const latest = get();
            if (
              latest.currentEpisodeIndex === currentEpisodeIndex &&
              latest.introEndTime === safeIntroEndTime &&
              latest.autoSkipIntro
            ) {
              set({ _introSkippedKey: skipKey });
            }
          })
          .catch((error) => {
            logger.debug("Failed to auto-skip intro:", error);
          });
        return;
      }
    }

    if (
      autoSkipOutro &&
      outroStartTime &&
      newStatus.durationMillis &&
      newStatus.positionMillis >= newStatus.durationMillis - outroStartTime
    ) {
      if (currentEpisodeIndex < episodes.length - 1) {
        playEpisode(currentEpisodeIndex + 1);
        return; // Stop further processing for this update
      }
    }

    if (detail && newStatus.durationMillis) {
      get()._savePlayRecord();

      const isNearEnd = newStatus.positionMillis / newStatus.durationMillis > 0.95;
      const willAutoAdvanceOutro = Boolean(autoSkipOutro && outroStartTime);
      if (isNearEnd && currentEpisodeIndex < episodes.length - 1 && !willAutoAdvanceOutro) {
        set({ showNextEpisodeOverlay: true });
      } else {
        set({ showNextEpisodeOverlay: false });
      }
    }

    if (newStatus.didJustFinish) {
      if (currentEpisodeIndex < episodes.length - 1) {
        playEpisode(currentEpisodeIndex + 1);
      }
    }

    set({ status: newStatus, progressPosition });
  },

  setLoading: (loading) => set({ isLoading: loading }),
  setShowControls: (show) => set({ showControls: show }),
  setShowEpisodeModal: (show) => set({ showEpisodeModal: show }),
  setShowSourceModal: (show) => set({ showSourceModal: show }),
  setShowSpeedModal: (show) => set({ showSpeedModal: show }),
  setShowIntroOutroModal: (show) => set({ showIntroOutroModal: show }),
  setShowNextEpisodeOverlay: (show) => set({ showNextEpisodeOverlay: show }),

  setPlaybackRate: async (rate) => {
    const { videoRef } = get();
    const detail = useDetailStore.getState().detail;

    try {
      await videoRef?.current?.setRateAsync(rate, true);
      set({ playbackRate: rate });

      // Save the playback rate preference
      if (detail) {
        await PlayerSettingsManager.save(detail.source, detail.id.toString(), { playbackRate: rate });
      }
    } catch (error) {
      logger.debug("Failed to set playback rate:", error);
    }
  },

  reset: () => {
    set({
      episodes: [],
      rawEpisodes: [],
      vodPath: "proxy",
      currentEpisodeIndex: 0,
      status: null,
      isLoading: true,
      loadFailed: false,
      showControls: false,
      showEpisodeModal: false,
      showSourceModal: false,
      showSpeedModal: false,
      showIntroOutroModal: false,
      showNextEpisodeOverlay: false,
      initialPosition: 0,
      playbackRate: 1.0,
      introEndTime: undefined,
      outroStartTime: undefined,
      autoSkipIntro: true,
      autoSkipOutro: true,
      _fallbackAttempts: 0,
      _failedPlayUrls: new Set(),
      _handlingVideoError: false,
      _introSkippedKey: null,
    });
  },

  retry: () => {
    // 清掉失败标记后原地重新载入当前集（回到最优源重新尝试）
    const { status, initialPosition, reloadNonce } = get();
    const resumeMs = status?.isLoaded ? status.positionMillis || 0 : initialPosition || 0;
    useDetailStore.getState().clearFailedSources();
    set({
      loadFailed: false,
      isLoading: true,
      initialPosition: resumeMs,
      reloadNonce: reloadNonce + 1,
      _fallbackAttempts: 0,
      _failedPlayUrls: new Set(),
      _handlingVideoError: false,
      _introSkippedKey: null,
    });
  },

  handleVideoError: async (errorType: "ssl" | "network" | "other", failedUrl: string) => {
    const initial = get();
    if (initial._handlingVideoError) return;
    set({ _handlingVideoError: true });

    try {
      logger.error(`[VIDEO_ERROR] Handling ${errorType} error for URL: ${failedUrl}`);

      const st = get();
      const curIdx = st.currentEpisodeIndex;
      const requestIdx = curIdx >= 0 ? curIdx : 0;
      const curEp = st.episodes[curIdx];

      if (curEp?.url && failedUrl && curEp.url !== failedUrl) {
        logger.debug(`[VIDEO_ERROR] Ignoring stale error for inactive URL: ${failedUrl}`);
        return;
      }

      const statusMatchesEpisode = !st.status?.isLoaded || !st.status.uri || st.status.uri === curEp?.url;
      const resumeMs =
        st.status?.isLoaded && statusMatchesEpisode ? st.status.positionMillis || 0 : st.initialPosition || 0;
      const failedUrls = new Set(st._failedPlayUrls);
      failedUrls.add(failedUrl);

      // 直连失败先改走代理重试一次，并把当前进度带过去。
      if (curEp && st.vodPath === "direct" && !unwrapVodProxyUrl(failedUrl)) {
        const src = useDetailStore.getState().detail?.source || "";
        const proxied = src ? toPlayUrl(curEp.url, src, "proxy") : curEp.url;
        if (proxied && proxied !== curEp.url && !failedUrls.has(proxied)) {
          logger.warn("[VIDEO_ERROR] Direct URL failed, retrying via proxy");
          setVodPathSync(src, "proxy");
          set({
            isLoading: true,
            vodPath: "proxy",
            episodes: st.episodes.map((e, i) => (i === curIdx ? { ...e, url: proxied } : e)),
            initialPosition: resumeMs,
            loadFailed: false,
            reloadNonce: st.reloadNonce + 1,
            _failedPlayUrls: failedUrls,
            _introSkippedKey: null,
          });
          Toast.show({
            type: "info",
            text1: "直连线路无响应",
            text2: "正在改用代理线路重试",
          });
          return;
        }
      }

      // 代理失败时改回原始地址原地重试一次；同一地址不会再次重试，避免循环。
      const originalPlayUrl = unwrapVodProxyUrl(failedUrl);
      if (originalPlayUrl && curEp && !failedUrls.has(originalPlayUrl)) {
        logger.warn("[VIDEO_ERROR] Proxied URL failed, retrying original URL");
        set({
          isLoading: true,
          vodPath: "direct",
          episodes: st.episodes.map((e, i) => (i === curIdx ? { ...e, url: originalPlayUrl } : e)),
          initialPosition: resumeMs,
          loadFailed: false,
          reloadNonce: st.reloadNonce + 1,
          _failedPlayUrls: failedUrls,
          _introSkippedKey: null,
        });
        Toast.show({
          type: "info",
          text1: "代理线路无响应",
          text2: "正在改用直连线路重试",
        });
        return;
      }

      const { detail } = useDetailStore.getState();
      if (!detail) {
        logger.error(`[VIDEO_ERROR] Cannot fallback - no detail available`);
        set({ isLoading: false, loadFailed: true, initialPosition: resumeMs });
        return;
      }

      // 标记当前 source 为失败；同源不会被重复选中。
      const currentSource = detail.source;
      const errorReason = `${errorType} error: ${failedUrl.substring(0, 100)}...`;
      useDetailStore.getState().markSourceAsFailed(currentSource, errorReason);

      if (st._fallbackAttempts >= MAX_FALLBACK_ATTEMPTS) {
        logger.error(`[VIDEO_ERROR] Reached max fallback attempts (${MAX_FALLBACK_ATTEMPTS})`);
        Toast.show({
          type: "error",
          text1: "播放失败",
          text2: "已尝试多个播放源，请稍后重试",
        });
        set({ isLoading: false, loadFailed: true, initialPosition: resumeMs });
        return;
      }

      const fallbackSource = useDetailStore
        .getState()
        .getNextAvailableSource(currentSource, requestIdx);

      if (!fallbackSource) {
        logger.error(`[VIDEO_ERROR] No fallback sources available for episode ${requestIdx + 1}`);
        Toast.show({
          type: "error",
          text1: "播放失败",
          text2: "所有播放源都不可用，请稍后重试",
        });
        set({ isLoading: false, loadFailed: true, initialPosition: resumeMs });
        return;
      }

      const newEpisodes = fallbackSource.episodes || [];
      if (newEpisodes.length === 0) {
        logger.error(`[VIDEO_ERROR] Fallback source "${fallbackSource.source}" has no episodes`);
        useDetailStore.getState().markSourceAsFailed(fallbackSource.source, "no episodes");
        set({ isLoading: false, loadFailed: true, initialPosition: resumeMs });
        return;
      }

      logger.info(
        `[VIDEO_ERROR] Switching to fallback source: ${fallbackSource.source} (${fallbackSource.source_name})`,
      );

      // setDetail updates detail synchronously before its favorite refresh; don't block fallback on network.
      void useDetailStore
        .getState()
        .setDetail(fallbackSource)
        .catch((error) => {
          logger.warn("[VIDEO_ERROR] Failed to refresh favorite state after fallback:", error);
        });

      const safeEpisodeIndex = Math.max(0, Math.min(requestIdx, newEpisodes.length - 1));
      const path = getVodPathSync(fallbackSource.source);
      const mappedEpisodes = newEpisodes.map((ep, index) => ({
        url: toPlayUrl(ep, fallbackSource.source, path),
        title: `第 ${index + 1} 集`,
      }));

      set({
        episodes: mappedEpisodes,
        rawEpisodes: newEpisodes,
        vodPath: path,
        currentEpisodeIndex: safeEpisodeIndex,
        initialPosition: resumeMs,
        isLoading: true,
        loadFailed: false,
        reloadNonce: get().reloadNonce + 1,
        _fallbackAttempts: st._fallbackAttempts + 1,
        _failedPlayUrls: new Set(),
        _introSkippedKey: null,
        showNextEpisodeOverlay: false,
      });

      logger.info(
        `[VIDEO_ERROR] New episode URL: ${newEpisodes[safeEpisodeIndex].substring(0, 100)}...`,
      );

      Toast.show({
        type: "success",
        text1: "已自动切换播放源",
        text2:
          safeEpisodeIndex !== requestIdx
            ? `正在使用 ${fallbackSource.source_name} · 第 ${safeEpisodeIndex + 1} 集`
            : `正在使用 ${fallbackSource.source_name}`,
      });
    } catch (error) {
      logger.error(`[VIDEO_ERROR] Failed to switch fallback source:`, error);
      set({ isLoading: false, loadFailed: true });
    } finally {
      set({ _handlingVideoError: false });
    }
  },
}));

export default usePlayerStore;

export const selectCurrentEpisode = (state: PlayerState) => {
  // 增强数据安全性检查
  if (
    state.episodes &&
    Array.isArray(state.episodes) &&
    state.episodes.length > 0 &&
    state.currentEpisodeIndex >= 0 &&
    state.currentEpisodeIndex < state.episodes.length
  ) {
    const episode = state.episodes[state.currentEpisodeIndex];
    // 确保episode有有效的URL
    if (episode && episode.url && episode.url.trim() !== "") {
      return episode;
    } else {
      // 仅在调试模式下打印
      if (__DEV__) {
      }
    }
  } else {
    // 仅在调试模式下打印
    if (__DEV__) {
    }
  }
  return undefined;
};
