import React, { useEffect, useRef, useCallback, memo, useMemo, useState } from "react";
import { StyleSheet, TouchableOpacity, BackHandler, AppState, AppStateStatus, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Video, VideoFullscreenUpdate } from "expo-av";
import { lockForFullscreen, unlockAfterFullscreen } from "@/utils/fullscreenOrientation";
import type { NaturalSize } from "@/utils/fullscreenPolicy";
import { useKeepAwake } from "expo-keep-awake";
import { ThemedView } from "@/components/ThemedView";
import { ThemedText } from "@/components/ThemedText";
import { StyledButton } from "@/components/StyledButton";
import { PlayerControls } from "@/components/PlayerControls";
import { EpisodeSelectionModal } from "@/components/EpisodeSelectionModal";
import { SourceSelectionModal } from "@/components/SourceSelectionModal";
import { SpeedSelectionModal } from "@/components/SpeedSelectionModal";
import IntroOutroModal from "@/components/IntroOutroModal";
import { SeekingBar } from "@/components/SeekingBar";
import MobileVodControls from "@/components/MobileVodControls";
import { useImmersiveFullscreen } from "@/hooks/useImmersiveFullscreen";
import { useVideoFit } from "@/hooks/useVideoFit";
import { useVideoSession } from "@/hooks/useVideoSession";
import VideoLoadingAnimation from "@/components/VideoLoadingAnimation";
import useDetailStore from "@/stores/detailStore";
import { useTVRemoteHandler } from "@/hooks/useTVRemoteHandler";
import Toast from "react-native-toast-message";
import usePlayerStore, { selectCurrentEpisode } from "@/stores/playerStore";
import { useResponsiveLayout } from "@/hooks/useResponsiveLayout";
import { useVideoHandlers } from "@/hooks/useVideoHandlers";
import { useSettingsStore } from "@/stores/settingsStore";

// 优化的加载动画组件
const LoadingContainer = memo(
  ({ style, currentEpisode }: { style: any; currentEpisode: { url: string; title: string } | undefined }) => {
    return (
      <View style={style}>
        <VideoLoadingAnimation showProgressBar />
      </View>
    );
  }
);

LoadingContainer.displayName = "LoadingContainer";

// 移到组件外部避免重复创建
const createResponsiveStyles = (deviceType: string) => {
  const isMobile = deviceType === "mobile";
  const isTablet = deviceType === "tablet";

  return StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: "black",
      // 移动端和平板端可能需要状态栏处理
      ...(isMobile || isTablet ? { paddingTop: 0 } : {}),
    },
    videoContainer: {
      ...StyleSheet.absoluteFillObject,
      // 为触摸设备添加更多的交互区域
      ...(isMobile || isTablet ? { zIndex: 1 } : {}),
    },
    videoPlayer: {
      ...StyleSheet.absoluteFillObject,
    },
    loadingContainer: {
      ...StyleSheet.absoluteFillObject,
      backgroundColor: "rgba(0, 0, 0, 0.8)",
      justifyContent: "center",
      alignItems: "center",
      zIndex: 10,
    },
    failOverlay: {
      ...StyleSheet.absoluteFillObject,
      backgroundColor: "rgba(0, 0, 0, 0.84)",
      justifyContent: "center",
      alignItems: "center",
      paddingHorizontal: 32,
      zIndex: 20,
    },
    failTitle: {
      color: "#ffffff",
      fontSize: 22,
      fontWeight: "700",
      marginBottom: 10,
    },
    failDesc: {
      color: "#b9bbc1",
      fontSize: 15,
      textAlign: "center",
      marginBottom: 20,
    },
    failActions: {
      flexDirection: "row",
      gap: 16,
    },
    failRetryButton: {
      minWidth: 120,
      minHeight: 46,
      backgroundColor: "#00bb5e",
    },
    failRetryText: {
      color: "#04130b",
      fontWeight: "700",
    },
    failSourceButton: {
      minWidth: 120,
      minHeight: 46,
      backgroundColor: "#242a2f",
    },
    failSourceText: {
      color: "#ffffff",
      fontWeight: "600",
    },
  });
};

export default function PlayScreen() {
  const videoRef = useRef<Video>(null);
  const router = useRouter();
  useKeepAwake();
  const [isNativeFullscreen, setIsNativeFullscreen] = useState(false);
  // 手机/平板：应用内沉浸式全屏（锁方向 + 隐藏系统栏）；TV 沿用原生全屏
  const {
    isFullscreen: isImmersiveFullscreen,
    exit: exitImmersiveFullscreen,
    toggle: toggleImmersiveFullscreen,
    setNaturalSize: setImmersiveNaturalSize,
    naturalSize: immersiveNaturalSize,
  } = useImmersiveFullscreen();
  const resizeMode = useVideoFit(immersiveNaturalSize, isImmersiveFullscreen);
  /** 视频真实尺寸：全屏时按比例决定横/竖 */
  const naturalSizeRef = useRef<NaturalSize | null>(null);
  const wasTvModalOpenRef = useRef(false);

  /** 点播全屏（expo-av 原生全屏；Android/iOS 均支持） */
  const toggleFullscreen = useCallback(async () => {
    try {
      if (isNativeFullscreen) {
        await videoRef.current?.dismissFullscreenPlayer();
      } else {
        await lockForFullscreen(naturalSizeRef.current);
        await videoRef.current?.presentFullscreenPlayer();
      }
    } catch {
      // 不支持时恢复方向并静默忽略
      void unlockAfterFullscreen();
    }
  }, [isNativeFullscreen]);

  // 响应式布局配置
  const { deviceType } = useResponsiveLayout();

  const {
    episodeIndex: episodeIndexStr,
    position: positionStr,
    source: sourceStr,
    id: videoId,
    title: videoTitle,
  } = useLocalSearchParams<{
    episodeIndex: string;
    position?: string;
    source?: string;
    id?: string;
    title?: string;
  }>();
  const episodeIndex = parseInt(episodeIndexStr || "0", 10);
  const position = positionStr ? parseInt(positionStr, 10) : undefined;

  const { detail } = useDetailStore();
  const source = sourceStr || detail?.source;
  const id = videoId || detail?.id.toString();
  const title = videoTitle || detail?.title;
  const {
    isLoading,
    loadFailed,
    showControls,
    showEpisodeModal,
    showSourceModal,
    showSpeedModal,
    showIntroOutroModal,
    // showNextEpisodeOverlay,
    initialPosition,
    introEndTime,
    autoSkipIntro,
    playbackRate,
    setVideoRef,
    handlePlaybackStatusUpdate,
    setShowControls,
    setShowEpisodeModal,
    setShowSourceModal,
    setShowSpeedModal,
    setShowIntroOutroModal,
    // setShowNextEpisodeOverlay,
    reset,
    retry,
    loadVideo,
  } = usePlayerStore();
  const currentEpisode = usePlayerStore(selectCurrentEpisode);

  // 使用Video事件处理hook
  const { videoProps } = useVideoHandlers({
    videoRef,
    currentEpisode,
    initialPosition,
    introEndTime,
    autoSkipIntro,
    playbackRate,
    handlePlaybackStatusUpdate,
    deviceType,
    detail: detail || undefined,
  });

  // 通知栏 / 锁屏媒体卡片（手机、平板）：状态同步给系统，按钮转回播放动作
  const status = usePlayerStore((s) => s.status);
  const reloadNonce = usePlayerStore((s) => s.reloadNonce);
  const episodes = usePlayerStore((s) => s.episodes);
  const currentEpisodeIndex = usePlayerStore((s) => s.currentEpisodeIndex);
  const loadedStatus = status && status.isLoaded ? status : null;
  useVideoSession({
    enabled: !!currentEpisode?.url,
    title: detail?.title ?? title ?? "",
    subtitle: episodes[currentEpisodeIndex]?.title ?? "",
    artwork: detail?.poster ?? null,
    canSkip: episodes.length > 1,
    isLive: false,
    playing: !!loadedStatus?.isPlaying,
    positionMs: loadedStatus?.positionMillis ?? 0,
    durationMs: loadedStatus?.durationMillis ?? 0,
    rate: playbackRate,
    onPlay: () => void videoRef.current?.playAsync(),
    onPause: () => void videoRef.current?.pauseAsync(),
    onNext: () => {
      if (currentEpisodeIndex < episodes.length - 1) void usePlayerStore.getState().playEpisode(currentEpisodeIndex + 1);
    },
    onPrev: () => {
      if (currentEpisodeIndex > 0) void usePlayerStore.getState().playEpisode(currentEpisodeIndex - 1);
    },
    onSeek: (ms) => void videoRef.current?.setPositionAsync(ms),
  });

  // TV遥控器处理 - 总是调用hook，但根据设备类型决定是否使用结果
  const tvRemoteHandler = useTVRemoteHandler();

  // 优化的动态样式 - 使用useMemo避免重复计算
  const dynamicStyles = useMemo(() => createResponsiveStyles(deviceType), [deviceType]);

  const hasOpenPlaybackModal =
    showEpisodeModal || showSourceModal || showSpeedModal || showIntroOutroModal;

  // 退出播放页时清理原生全屏并恢复方向，避免停留在全屏状态。
  useEffect(() => {
    return () => {
      let dismissPromise: Promise<unknown> | undefined;
      try {
        // 清理时必须读取卸载瞬间最新的 Video ref，而不是挂载时的值。
        // eslint-disable-next-line react-hooks/exhaustive-deps
        dismissPromise = videoRef.current?.dismissFullscreenPlayer();
      } catch {
        // 页面已卸载时忽略原生全屏清理失败
      }
      if (dismissPromise) {
        void dismissPromise
          .catch(() => undefined)
          .finally(() => {
            void unlockAfterFullscreen();
          });
      } else {
        void unlockAfterFullscreen();
      }
    };
  }, []);

  // TV 上弹窗打开时收起控制条；弹窗关闭后恢复控制条与首选焦点。
  useEffect(() => {
    if (deviceType !== "tv") return;

    if (hasOpenPlaybackModal) {
      wasTvModalOpenRef.current = true;
      if (showControls) {
        setShowControls(false);
      }
      return;
    }

    if (wasTvModalOpenRef.current) {
      wasTvModalOpenRef.current = false;
      if (!loadFailed) {
        setShowControls(true);
      }
    }
  }, [deviceType, hasOpenPlaybackModal, loadFailed, setShowControls, showControls]);

  useEffect(() => {
    if (deviceType === "tv" && loadFailed) {
      setShowControls(false);
    }
  }, [deviceType, loadFailed, setShowControls]);

  useEffect(() => {

    setVideoRef(videoRef);
    if (source && id && title) {
      loadVideo({ source, id, episodeIndex, position, title });
    } else {
    }

    return () => {
      reset(); // Reset state when component unmounts
    };
  }, [episodeIndex, source, position, setVideoRef, reset, loadVideo, id, title]);

  // 优化的屏幕点击处理
  const onScreenPress = useCallback(() => {
    if (deviceType === "tv") {
      tvRemoteHandler.onScreenPress();
    } else {
      setShowControls(!showControls);
    }
  }, [deviceType, tvRemoteHandler, setShowControls, showControls]);

  useEffect(() => {
    const handleAppStateChange = (nextAppState: AppStateStatus) => {
      if (
        (nextAppState === "background" || nextAppState === "inactive") &&
        !useSettingsStore.getState().backgroundPlaybackEnabled
      ) {
        void videoRef.current?.pauseAsync();
      }
    };

    const subscription = AppState.addEventListener("change", handleAppStateChange);

    return () => {
      subscription.remove();
    };
  }, []);

  useEffect(() => {
    const backAction = () => {
      if (deviceType === "tv" && isNativeFullscreen) {
        const dismissPromise = videoRef.current?.dismissFullscreenPlayer();
        if (dismissPromise) {
          void dismissPromise.catch(() => undefined);
        }
        return true;
      }
      if (isImmersiveFullscreen) {
        void exitImmersiveFullscreen();
        return true;
      }
      if (showEpisodeModal) {
        setShowEpisodeModal(false);
        return true;
      }
      if (showSourceModal) {
        setShowSourceModal(false);
        return true;
      }
      if (showSpeedModal) {
        setShowSpeedModal(false);
        return true;
      }
      if (showIntroOutroModal) {
        setShowIntroOutroModal(false);
        return true;
      }
      if (showControls) {
        setShowControls(false);
        return true;
      }
      router.back();
      return true;
    };

    const backHandler = BackHandler.addEventListener("hardwareBackPress", backAction);

    return () => backHandler.remove();
  }, [
    deviceType,
    exitImmersiveFullscreen,
    isImmersiveFullscreen,
    isNativeFullscreen,
    router,
    setShowControls,
    setShowEpisodeModal,
    setShowIntroOutroModal,
    setShowSourceModal,
    setShowSpeedModal,
    showControls,
    showEpisodeModal,
    showIntroOutroModal,
    showSourceModal,
    showSpeedModal,
  ]);

  useEffect(() => {
    let timeoutId: NodeJS.Timeout | null = null;

    if (isLoading) {
      timeoutId = setTimeout(() => {
        const state = usePlayerStore.getState();
        if (!state.isLoading) return;

        const episode = selectCurrentEpisode(state);
        if (!episode?.url) {
          usePlayerStore.setState({ isLoading: false });
          Toast.show({ type: "error", text1: "播放超时，请重试" });
          return;
        }

        Toast.show({
          type: "info",
          text1: "当前线路无响应，正在重试或切换播放源",
        });
        void state.handleVideoError("network", episode.url);
      }, 60000); // 1 minute
    }

    return () => {
      if (timeoutId) {
        clearTimeout(timeoutId);
      }
    };
  }, [isLoading, reloadNonce, currentEpisode?.url]);

  if (!detail) {
    return <VideoLoadingAnimation showProgressBar />;
  }

  return (
    <ThemedView focusable style={dynamicStyles.container}>
      <TouchableOpacity
        activeOpacity={1}
        style={dynamicStyles.videoContainer}
        onPress={onScreenPress}
        disabled={deviceType !== "tv"} // 手机/平板的点击由 MobileVodControls 自己处理
      >
        {/* 条件渲染Video组件：只有在有有效URL时才渲染 */}
        {currentEpisode?.url ? (
          <Video
            key={reloadNonce}
            ref={videoRef}
            style={dynamicStyles.videoPlayer}
            onReadyForDisplay={(e) => {
              const ns = e?.naturalSize;
              if (ns && ns.width > 0 && ns.height > 0) {
                naturalSizeRef.current = { width: ns.width, height: ns.height };
                setImmersiveNaturalSize({ width: ns.width, height: ns.height });
              }
            }}
            onFullscreenUpdate={(e) => {
              if (e.fullscreenUpdate === VideoFullscreenUpdate.PLAYER_DID_PRESENT) {
                setIsNativeFullscreen(true);
              } else if (e.fullscreenUpdate === VideoFullscreenUpdate.PLAYER_DID_DISMISS) {
                setIsNativeFullscreen(false);
                void unlockAfterFullscreen();
              }
            }}
            {...videoProps}
            resizeMode={resizeMode}
          />
        ) : (
          <LoadingContainer style={dynamicStyles.loadingContainer} currentEpisode={currentEpisode} />
        )}

        {showControls && deviceType === "tv" && (
          <PlayerControls
            showControls={showControls}
            setShowControls={setShowControls}
            onToggleFullscreen={() => void toggleFullscreen()}
            isFullscreen={isNativeFullscreen}
          />
        )}

        <SeekingBar />

        {/* 只在Video组件存在且正在加载时显示加载动画覆盖层 */}
        {currentEpisode?.url && isLoading && (
          <View style={dynamicStyles.loadingContainer}>
            <VideoLoadingAnimation showProgressBar />
          </View>
        )}

        {deviceType !== "tv" && currentEpisode?.url ? (
          <MobileVodControls
            isFullscreen={isImmersiveFullscreen}
            onToggleFullscreen={toggleImmersiveFullscreen}
            onBack={() =>
              isImmersiveFullscreen ? void exitImmersiveFullscreen() : router.back()
            }
          />
        ) : null}

        {/* <NextEpisodeOverlay visible={showNextEpisodeOverlay} onCancel={() => setShowNextEpisodeOverlay(false)} /> */}
      </TouchableOpacity>

      {deviceType === "tv" && loadFailed ? (
        <View style={dynamicStyles.failOverlay}>
          <ThemedText style={dynamicStyles.failTitle}>播放失败</ThemedText>
          <ThemedText style={dynamicStyles.failDesc}>
            所有播放源都不可用，可以重试或手动换源
          </ThemedText>
          <View style={dynamicStyles.failActions}>
            <StyledButton
              variant="ghost"
              text="重试"
              onPress={retry}
              hasTVPreferredFocus
              style={dynamicStyles.failRetryButton}
              textStyle={dynamicStyles.failRetryText}
            />
            <StyledButton
              variant="ghost"
              text="换源"
              onPress={() => setShowSourceModal(true)}
              style={dynamicStyles.failSourceButton}
              textStyle={dynamicStyles.failSourceText}
            />
          </View>
        </View>
      ) : null}

      <EpisodeSelectionModal />
      <SourceSelectionModal />
      <SpeedSelectionModal />
      <IntroOutroModal />
    </ThemedView>
  );
}
