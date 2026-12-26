import React from "react";
import { StyleSheet, Text, View } from "react-native";
import {
  ArrowDownToDot,
  ArrowUpFromDot,
  Gauge,
  List,
  Maximize,
  Minimize,
  Pause,
  Play,
  SkipForward,
  Tv,
  Wifi,
} from "lucide-react-native";
import { MediaButton } from "@/components/MediaButton";
import usePlayerStore from "@/stores/playerStore";
import useDetailStore from "@/stores/detailStore";
import { useSources } from "@/stores/sourceStore";
import { useResponsiveLayout } from "@/hooks/useResponsiveLayout";

interface PlayerControlsProps {
  showControls: boolean;
  setShowControls: (show: boolean) => void;
  /** TV 原生全屏切换 */
  onToggleFullscreen?: () => void;
  /** TV 原生全屏当前状态 */
  isFullscreen?: boolean;
}

const formatTime = (milliseconds: number) => {
  if (!Number.isFinite(milliseconds) || milliseconds <= 0) return "00:00";
  const totalSeconds = Math.floor(milliseconds / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  if (hours > 0) {
    return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
  }
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
};

const getMetrics = (screenWidth: number) => {
  const isLargeTv = screenWidth >= 1440;
  return isLargeTv
    ? {
        overlayPadding: 36,
        titleSize: 26,
        metaSize: 16,
        timeSize: 18,
        iconSize: 30,
        labelSize: 14,
        badgeSize: 12,
        controlGap: 12,
        controlMaxWidth: 184,
        progressHeight: 10,
        buttonPaddingVertical: 12,
      }
    : {
        overlayPadding: 20,
        titleSize: 18,
        metaSize: 13,
        timeSize: 13,
        iconSize: 22,
        labelSize: 11,
        badgeSize: 10,
        controlGap: 6,
        controlMaxWidth: 112,
        progressHeight: 8,
        buttonPaddingVertical: 8,
      };
};

export const PlayerControls: React.FC<PlayerControlsProps> = ({
  showControls,
  setShowControls,
  onToggleFullscreen,
  isFullscreen = false,
}) => {
  const {
    currentEpisodeIndex,
    episodes,
    status,
    isSeeking,
    seekPosition,
    progressPosition,
    playbackRate,
    togglePlayPause,
    playEpisode,
    setShowEpisodeModal,
    setShowSourceModal,
    setShowSpeedModal,
    setIntroEndTime,
    setOutroStartTime,
    introEndTime,
    outroStartTime,
    vodPath,
    setVodPath,
  } = usePlayerStore();

  const { detail } = useDetailStore();
  const resources = useSources();
  const { screenWidth } = useResponsiveLayout();
  const metrics = getMetrics(screenWidth);
  const controlCount = onToggleFullscreen ? 9 : 8;
  const controlsWidth = Math.max(0, screenWidth - metrics.overlayPadding * 2);
  const controlItemWidth = Math.max(
    0,
    Math.floor((controlsWidth - metrics.controlGap * (controlCount - 1)) / controlCount),
  );

  const isLoaded = Boolean(status?.isLoaded);
  const isPlaying = Boolean(status?.isLoaded && status.isPlaying);
  const currentEpisode = episodes[currentEpisodeIndex];
  const currentEpisodeTitle = currentEpisode?.title;
  const currentSource = resources.find((resource) => resource.source === detail?.source);
  const currentSourceName =
    currentSource?.source_name || detail?.source_name || detail?.source || "未知源";
  const currentResolution = detail?.resolution || currentSource?.resolution;
  const episodeCount = episodes.length || 0;
  const currentEpisodeNumber =
    episodeCount > 0 ? Math.min(episodeCount, Math.max(1, currentEpisodeIndex + 1)) : 0;
  const hasNextEpisode = currentEpisodeIndex < episodeCount - 1;

  const rawProgress = isSeeking ? seekPosition : progressPosition;
  const progress = Number.isFinite(rawProgress) ? Math.max(0, Math.min(1, rawProgress)) : 0;
  const positionMillis = status?.isLoaded ? status.positionMillis || 0 : 0;
  const durationMillis = status?.isLoaded ? status.durationMillis || 0 : 0;

  const titleLine = currentEpisodeTitle
    ? `${detail?.title || "正在播放"} - ${currentEpisodeTitle}`
    : detail?.title || "正在播放";
  const metaParts = [
    `源：${currentSourceName}`,
    `清晰度：${currentResolution || "未知"}`,
    episodeCount > 0 ? `第 ${currentEpisodeNumber}/${episodeCount} 集` : "暂无剧集",
    `线路：${vodPath === "proxy" ? "代理" : "直连"}`,
  ];

  const runAction = (action: () => void) => () => {
    setShowControls(true);
    action();
  };

  const onPlayNextEpisode = () => {
    if (hasNextEpisode) {
      playEpisode(currentEpisodeIndex + 1);
    }
  };

  const PlayPauseIcon = isPlaying ? Pause : Play;
  const FullscreenIcon = isFullscreen ? Minimize : Maximize;

  return (
    <View style={[styles.controlsOverlay, { padding: metrics.overlayPadding }]}>
      <View style={styles.topControls}>
        <View style={styles.titleBlock}>
          <Text
            style={[styles.controlTitle, { fontSize: metrics.titleSize }]}
            numberOfLines={1}
          >
            {titleLine}
          </Text>
          <Text
            style={[styles.controlMeta, { fontSize: metrics.metaSize }]}
            numberOfLines={1}
          >
            {metaParts.join(" · ")}
          </Text>
        </View>
      </View>

      <View style={styles.bottomControlsContainer}>
        <View
          style={[
            styles.progressBarContainer,
            { height: metrics.progressHeight },
          ]}
        >
          <View
            style={[
              styles.progressBarBackground,
              {
                height: metrics.progressHeight,
                borderRadius: metrics.progressHeight / 2,
              },
            ]}
          />
          <View
            style={[
              styles.progressBarFilled,
              {
                width: `${progress * 100}%`,
                height: metrics.progressHeight,
                borderRadius: metrics.progressHeight / 2,
              },
            ]}
          />
        </View>

        <View style={styles.timeRow}>
          <Text style={[styles.timeText, { fontSize: metrics.timeSize }]}>
            {formatTime(positionMillis)}
          </Text>
          <Text style={[styles.timeDivider, { fontSize: metrics.timeSize }]}>/</Text>
          <Text style={[styles.timeText, { fontSize: metrics.timeSize }]}>
            {formatTime(durationMillis)}
          </Text>
        </View>

        <View style={[styles.bottomControls, { gap: metrics.controlGap }]}>
          <MediaButton
            icon={ArrowDownToDot}
            label="片头"
            badge={introEndTime ? formatTime(introEndTime) : "未设置"}
            iconSize={metrics.iconSize}
            labelSize={metrics.labelSize}
            badgeSize={metrics.badgeSize}
            buttonStyle={{ paddingVertical: metrics.buttonPaddingVertical }}
            isSelected={Boolean(introEndTime)}
            accessibilityLabel={
              introEndTime
                ? `片头结束 ${formatTime(introEndTime)}，按下清除`
                : "设置片头结束"
            }
            onPress={runAction(setIntroEndTime)}
            style={[styles.controlItem, { width: controlItemWidth, maxWidth: controlItemWidth }]}
          />

          <MediaButton
            icon={PlayPauseIcon}
            label={isPlaying ? "暂停" : "播放"}
            badge={isLoaded ? (isPlaying ? "播放中" : "已暂停") : "加载中"}
            iconSize={metrics.iconSize}
            labelSize={metrics.labelSize}
            badgeSize={metrics.badgeSize}
            buttonStyle={{ paddingVertical: metrics.buttonPaddingVertical }}
            isSelected={isPlaying}
            hasTVPreferredFocus={showControls}
            accessibilityLabel={isPlaying ? "暂停" : "播放"}
            onPress={runAction(togglePlayPause)}
            style={[styles.controlItem, { width: controlItemWidth, maxWidth: controlItemWidth }]}
          />

          <MediaButton
            icon={SkipForward}
            label="下一集"
            badge={hasNextEpisode ? `第 ${currentEpisodeIndex + 2} 集` : "已是末集"}
            iconSize={metrics.iconSize}
            labelSize={metrics.labelSize}
            badgeSize={metrics.badgeSize}
            buttonStyle={{ paddingVertical: metrics.buttonPaddingVertical }}
            disabled={!hasNextEpisode}
            accessibilityLabel={
              hasNextEpisode ? `播放下一集，第 ${currentEpisodeIndex + 2} 集` : "已是最后一集"
            }
            onPress={runAction(onPlayNextEpisode)}
            style={[styles.controlItem, { width: controlItemWidth, maxWidth: controlItemWidth }]}
          />

          <MediaButton
            icon={ArrowUpFromDot}
            label="片尾"
            badge={outroStartTime ? formatTime(outroStartTime) : "未设置"}
            iconSize={metrics.iconSize}
            labelSize={metrics.labelSize}
            badgeSize={metrics.badgeSize}
            buttonStyle={{ paddingVertical: metrics.buttonPaddingVertical }}
            isSelected={Boolean(outroStartTime)}
            accessibilityLabel={
              outroStartTime
                ? `片尾开始 ${formatTime(outroStartTime)}，按下清除`
                : "设置片尾开始"
            }
            onPress={runAction(setOutroStartTime)}
            style={[styles.controlItem, { width: controlItemWidth, maxWidth: controlItemWidth }]}
          />

          <MediaButton
            icon={List}
            label="选集"
            badge={episodeCount > 0 ? `${currentEpisodeNumber}/${episodeCount}` : "暂无"}
            iconSize={metrics.iconSize}
            labelSize={metrics.labelSize}
            badgeSize={metrics.badgeSize}
            buttonStyle={{ paddingVertical: metrics.buttonPaddingVertical }}
            accessibilityLabel={
              episodeCount > 0
                ? `选择剧集，当前第 ${currentEpisodeNumber} 集，共 ${episodeCount} 集`
                : "选择剧集"
            }
            onPress={runAction(() => setShowEpisodeModal(true))}
            style={[styles.controlItem, { width: controlItemWidth, maxWidth: controlItemWidth }]}
          />

          <MediaButton
            icon={Gauge}
            label="倍速"
            badge={`${playbackRate}x`}
            iconSize={metrics.iconSize}
            labelSize={metrics.labelSize}
            badgeSize={metrics.badgeSize}
            buttonStyle={{ paddingVertical: metrics.buttonPaddingVertical }}
            isSelected={Math.abs(playbackRate - 1) > 0.001}
            accessibilityLabel={`播放速度 ${playbackRate}x`}
            onPress={runAction(() => setShowSpeedModal(true))}
            style={[styles.controlItem, { width: controlItemWidth, maxWidth: controlItemWidth }]}
          />

          <MediaButton
            icon={Tv}
            label="换源"
            badge={currentResolution || "清晰度"}
            iconSize={metrics.iconSize}
            labelSize={metrics.labelSize}
            badgeSize={metrics.badgeSize}
            buttonStyle={{ paddingVertical: metrics.buttonPaddingVertical }}
            accessibilityLabel={`选择播放源，当前 ${currentSourceName}，${currentResolution || "清晰度未知"}`}
            onPress={runAction(() => setShowSourceModal(true))}
            style={[styles.controlItem, { width: controlItemWidth, maxWidth: controlItemWidth }]}
          />

          {/* 线路：直连 / 代理（手动切换，按源记住） */}
          <MediaButton
            icon={Wifi}
            label="线路"
            badge={vodPath === "proxy" ? "代理" : "直连"}
            iconSize={metrics.iconSize}
            labelSize={metrics.labelSize}
            badgeSize={metrics.badgeSize}
            buttonStyle={{ paddingVertical: metrics.buttonPaddingVertical }}
            isSelected={vodPath === "direct"}
            accessibilityLabel={`播放线路，当前${vodPath === "proxy" ? "代理" : "直连"}，按下切换`}
            onPress={runAction(() => setVodPath(vodPath === "proxy" ? "direct" : "proxy"))}
            style={[styles.controlItem, { width: controlItemWidth, maxWidth: controlItemWidth }]}
          />

          {onToggleFullscreen ? (
            <MediaButton
              icon={FullscreenIcon}
              label={isFullscreen ? "退出全屏" : "全屏"}
              badge={isFullscreen ? "已开启" : "进入"}
              iconSize={metrics.iconSize}
              labelSize={metrics.labelSize}
              badgeSize={metrics.badgeSize}
              buttonStyle={{ paddingVertical: metrics.buttonPaddingVertical }}
              isSelected={isFullscreen}
              accessibilityLabel={isFullscreen ? "退出全屏" : "全屏"}
              onPress={runAction(onToggleFullscreen)}
              style={[styles.controlItem, { width: controlItemWidth, maxWidth: controlItemWidth }]}
            />
          ) : null}
        </View>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  controlsOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: "rgba(0, 0, 0, 0.46)",
    justifyContent: "space-between",
  },
  topControls: {
    flexDirection: "row",
    justifyContent: "center",
    alignItems: "center",
  },
  titleBlock: {
    flex: 1,
    minWidth: 0,
    alignItems: "stretch",
  },
  controlTitle: {
    width: "100%",
    color: "#ffffff",
    fontWeight: "700",
    textAlign: "center",
  },
  controlMeta: {
    width: "100%",
    color: "#d4dbe1",
    fontWeight: "500",
    textAlign: "center",
    marginTop: 4,
  },
  bottomControlsContainer: {
    width: "100%",
    alignItems: "center",
  },
  bottomControls: {
    width: "100%",
    flexDirection: "row",
    justifyContent: "center",
    alignItems: "stretch",
    flexWrap: "nowrap",
    marginTop: 8,
  },
  controlItem: {
    flexGrow: 0,
    flexShrink: 0,
    minWidth: 0,
  },
  progressBarContainer: {
    width: "100%",
    position: "relative",
  },
  progressBarBackground: {
    position: "absolute",
    left: 0,
    right: 0,
    backgroundColor: "rgba(255, 255, 255, 0.3)",
  },
  progressBarFilled: {
    position: "absolute",
    left: 0,
    backgroundColor: "#00bb5e",
  },
  timeRow: {
    flexDirection: "row",
    justifyContent: "center",
    alignItems: "center",
    gap: 6,
    marginTop: 6,
  },
  timeText: {
    color: "#ffffff",
    fontWeight: "600",
    fontVariant: ["tabular-nums"],
  },
  timeDivider: {
    color: "rgba(255, 255, 255, 0.65)",
  },
});
