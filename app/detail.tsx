import React, { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Image,
  ImageStyle,
  Pressable,
  ScrollView,
  StyleSheet,
  StyleProp,
  View,
  ViewStyle,
} from "react-native";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { ArrowLeft, Check, Heart, Play, RotateCcw } from "lucide-react-native";
import { ThemedView } from "@/components/ThemedView";
import { ThemedText } from "@/components/ThemedText";
import { StyledButton } from "@/components/StyledButton";
import { DetailSkeleton } from "@/components/LoadingSkeleton";
import useDetailStore, { SearchResultWithResolution } from "@/stores/detailStore";
import { primeVodPathPrefs } from "@/services/vodPath";
import { PlayRecordManager } from "@/services/storage";
import { sourceMetaText } from "@/utils/vodSpeed";
import { findBestResumeRecord, resolveResumePlayback, type ResumePlayback } from "@/utils/playRecords";
import { useResponsiveLayout } from "@/hooks/useResponsiveLayout";
import { api } from "@/services/api";
import { Colors } from "@/constants/Colors";
import ResponsiveNavigation from "@/components/navigation/ResponsiveNavigation";
import ResponsiveHeader from "@/components/navigation/ResponsiveHeader";

const EPISODE_PAGE_SIZE = 50;

const formatPlaybackTime = (milliseconds: number) => {
  const totalSeconds = Math.max(0, Math.floor(milliseconds / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
};

interface ActionButtonProps {
  children: React.ReactNode;
  onPress: () => void;
  style?: StyleProp<ViewStyle>;
  primary?: boolean;
  disabled?: boolean;
  hasTVPreferredFocus?: boolean;
  accessibilityLabel?: string;
}

const ActionButton: React.FC<ActionButtonProps> = ({
  children,
  onPress,
  style,
  primary = false,
  disabled = false,
  hasTVPreferredFocus,
  accessibilityLabel,
}) => {
  const [isFocused, setIsFocused] = useState(false);
  return (
    <Pressable
      focusable={!disabled}
      disabled={disabled}
      onPress={onPress}
      onFocus={() => setIsFocused(true)}
      onBlur={() => setIsFocused(false)}
      hasTVPreferredFocus={hasTVPreferredFocus}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      style={({ pressed }) => [
        styles.actionButton,
        primary ? styles.actionButtonPrimary : styles.actionButtonSecondary,
        isFocused && styles.actionButtonFocused,
        pressed && styles.actionButtonPressed,
        disabled && styles.actionButtonDisabled,
        style,
      ]}
    >
      {children}
    </Pressable>
  );
};

interface SourceRowProps {
  item: SearchResultWithResolution;
  selected: boolean;
  compact?: boolean;
  isTV?: boolean;
  hasTVPreferredFocus?: boolean;
  onPress: (item: SearchResultWithResolution) => void;
}

const SourceRow: React.FC<SourceRowProps> = ({
  item,
  selected,
  compact = false,
  isTV = false,
  hasTVPreferredFocus,
  onPress,
}) => {
  const [isFocused, setIsFocused] = useState(false);
  const episodeCount = Array.isArray(item.episodes) ? item.episodes.length : 0;
  const meta = sourceMetaText(item.resolution, item, episodeCount);

  return (
    <Pressable
      focusable
      onPress={() => onPress(item)}
      onFocus={() => setIsFocused(true)}
      onBlur={() => setIsFocused(false)}
      hasTVPreferredFocus={hasTVPreferredFocus}
      accessibilityRole="button"
      accessibilityState={{ selected }}
      accessibilityLabel={`${item.source_name}，${meta}`}
      style={({ pressed }) => [
        styles.sourceRow,
        compact && styles.sourceRowCompact,
        isTV && styles.sourceRowTV,
        selected && styles.sourceRowSelected,
        isFocused && styles.sourceRowFocused,
        pressed && styles.sourceRowPressed,
      ]}
    >
      <View style={styles.sourceRowInfo}>
        <ThemedText
          style={[styles.sourceName, compact && styles.sourceNameCompact, isTV && styles.sourceNameTV]}
          numberOfLines={1}
        >
          {item.source_name}
        </ThemedText>
        <ThemedText
          style={[styles.sourceMeta, compact && styles.sourceMetaCompact, isTV && styles.sourceMetaTV]}
          numberOfLines={2}
        >
          {meta}
        </ThemedText>
      </View>
      {selected ? (
        <View style={styles.selectedMark}>
          <Check size={compact ? 16 : 18} color={Colors.dark.primary} strokeWidth={3} />
        </View>
      ) : null}
    </Pressable>
  );
};

export default function DetailScreen() {
  const { q, source, id, group } = useLocalSearchParams<{
    q?: string;
    source?: string;
    id?: string;
    group?: string;
  }>();
  const router = useRouter();

  const responsiveConfig = useResponsiveLayout();
  const { deviceType, spacing } = responsiveConfig;
  const isTV = deviceType === "tv";
  const isTablet = deviceType === "tablet";
  const useSplitLayout = isTV || (isTablet && !responsiveConfig.isPortrait);

  const pagePadding = isTV ? Math.max(32, Math.min(96, responsiveConfig.screenWidth * 0.05)) : spacing;
  const posterWidth = isTV
    ? Math.min(292, Math.max(200, responsiveConfig.screenWidth * 0.15))
    : 180;
  const posterHeight = Math.round(posterWidth * 1.4);
  const rightPanelWidth = isTV
    ? responsiveConfig.screenWidth >= 1500
      ? Math.min(640, Math.max(600, responsiveConfig.screenWidth * 0.33))
      : Math.min(420, Math.max(260, responsiveConfig.screenWidth * 0.28))
    : 320;
  const columnGap = isTV ? (responsiveConfig.screenWidth >= 1500 ? 32 : 20) : 16;
  const dynamicStyles = createResponsiveStyles({
    deviceType,
    spacing,
    pagePadding,
    posterWidth,
    posterHeight,
    rightPanelWidth,
    columnGap,
  });

  const {
    detail,
    searchResults,
    loading,
    error,
    allSourcesLoaded,
    init,
    setDetail,
    abort,
    isFavorited,
    toggleFavorite,
  } = useDetailStore();
  const [resumePlayback, setResumePlayback] = useState<ResumePlayback | null>(null);
  const [visibleEpisodeCount, setVisibleEpisodeCount] = useState(EPISODE_PAGE_SIZE);

  useEffect(() => {
    // 聚合搜索页已经把 group 的源放进 detailStore：直接展示，不再重查 /api/search。
    if (group && useDetailStore.getState().activeGroupKey === group) {
      return () => {
        abort();
      };
    }
    if (q) {
      void init(q, source, id);
    }
    return () => {
      abort();
    };
  }, [abort, group, id, init, q, source]);

  useEffect(() => {
    primeVodPathPrefs().catch(() => undefined);
  }, []);

  useEffect(() => {
    setVisibleEpisodeCount(EPISODE_PAGE_SIZE);
  }, [detail?.source, detail?.id]);

  // 只依赖详情标识与集数：后台清晰度回填替换 detail 对象时不重复读取播放记录。
  const detailSource = detail?.source;
  const detailId = detail?.id;
  const detailTitle = detail?.title;
  const detailYear = detail?.year;
  const detailSourceName = detail?.source_name;
  const detailEpisodeCount = detail?.episodes?.length ?? 0;

  useFocusEffect(
    useCallback(() => {
      let cancelled = false;
      if (!detailSource || detailEpisodeCount === 0) {
        setResumePlayback(null);
        return undefined;
      }

      const target = {
        source: detailSource,
        id: detailId,
        title: detailTitle,
        year: detailYear,
        sourceName: detailSourceName,
      };

      PlayRecordManager.getAll()
        .then((records) => {
          if (cancelled) return;
          const match = findBestResumeRecord(records, target);
          setResumePlayback(resolveResumePlayback(match, detailEpisodeCount));
        })
        .catch(() => {
          if (!cancelled) setResumePlayback(null);
        });

      return () => {
        cancelled = true;
      };
    }, [detailId, detailEpisodeCount, detailSource, detailSourceName, detailTitle, detailYear]),
  );

  const handleBack = useCallback(() => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace("/search");
    }
  }, [router]);

  const handleGoSearch = useCallback(() => {
    router.replace("/search");
  }, [router]);

  const handleRetry = useCallback(() => {
    if (q) {
      void init(q, source, id);
    } else {
      handleGoSearch();
    }
  }, [handleGoSearch, id, init, q, source]);

  const handlePlay = (episodeIndex: number, position?: number) => {
    if (!detail || detail.episodes.length === 0) return;
    abort();
    const safeIndex = Math.max(0, Math.min(episodeIndex, detail.episodes.length - 1));
    const safePosition =
      position !== undefined && Number.isFinite(position) ? Math.max(0, Math.round(position)) : undefined;
    router.push({
      pathname: "/play",
      params: {
        q: detail.title,
        source: detail.source,
        id: detail.id.toString(),
        episodeIndex: safeIndex.toString(),
        ...(safePosition !== undefined ? { position: safePosition.toString() } : {}),
      },
    });
  };

  const handlePrimaryPlay = () => {
    if (resumePlayback) {
      handlePlay(resumePlayback.episodeIndex, resumePlayback.position);
    } else {
      handlePlay(0);
    }
  };

  const handleSelectSource = (item: SearchResultWithResolution) => {
    void setDetail(item);
  };

  const handleToggleFavorite = () => {
    void toggleFavorite();
  };

  const renderTvTopBar = () => (
    <View style={dynamicStyles.tvTopBar}>
      <StyledButton variant="ghost" onPress={handleBack} style={dynamicStyles.tvBackButton}>
        <ArrowLeft size={20} color="#ffffff" />
        <ThemedText style={dynamicStyles.tvBackButtonText}>返回</ThemedText>
      </StyledButton>
    </View>
  );

  const renderStatePage = (message: string, actionLabel: string, onAction: () => void) => {
    const stateContent = (
      <ThemedView style={[dynamicStyles.page, dynamicStyles.centerPage]}>
        {isTV ? renderTvTopBar() : null}
        <View style={dynamicStyles.centerContent}>
          <ThemedText style={dynamicStyles.stateTitle}>{message}</ThemedText>
          <StyledButton
            variant="primary"
            onPress={onAction}
            hasTVPreferredFocus={isTV}
            style={dynamicStyles.retryButton}
          >
            <RotateCcw size={18} color="#04130b" />
            <ThemedText style={dynamicStyles.retryButtonText}>{actionLabel}</ThemedText>
          </StyledButton>
        </View>
      </ThemedView>
    );

    if (isTV) {
      return stateContent;
    }
    return (
      <ResponsiveNavigation>
        <ResponsiveHeader title="详情" showBackButton />
        {stateContent}
      </ResponsiveNavigation>
    );
  };

  if (loading) {
    if (isTV) {
      return (
        <ThemedView style={[dynamicStyles.page, dynamicStyles.tvPage]}>
          {renderTvTopBar()}
          <DetailSkeleton />
        </ThemedView>
      );
    }
    return <DetailSkeleton />;
  }

  if (error) {
    return renderStatePage(
      error,
      q ? "重试" : "返回搜索",
      q ? handleRetry : handleGoSearch,
    );
  }

  if (!detail) {
    return renderStatePage(
      "未找到详情信息",
      q ? "重试" : "返回搜索",
      q ? handleRetry : handleGoSearch,
    );
  }

  const typeLabel =
    detail.type_name || detail.class || (detail.episodes.length > 1 ? "剧集" : "");
  const metaChips = [
    detail.year,
    typeLabel,
    detail.episodes.length > 0
      ? detail.episodes.length > 1
        ? `全 ${detail.episodes.length} 集`
        : "1 集"
      : "",
    detail.resolution || "",
  ].filter((value): value is string => Boolean(value));

  const renderMetaChips = () => {
    if (metaChips.length === 0) return null;
    return (
      <View style={dynamicStyles.chipsRow}>
        {metaChips.map((label, index) => (
          <View key={`${label}-${index}`} style={dynamicStyles.chip}>
            <ThemedText style={dynamicStyles.chipText}>{label}</ThemedText>
          </View>
        ))}
      </View>
    );
  };

  const primaryPlayLabel = resumePlayback
    ? `继续播放 第 ${resumePlayback.episodeNumber} 集`
    : "立即播放";

  const renderResumeProgress = () => {
    if (!resumePlayback) return null;
    const progressWidth = `${Math.max(0, Math.min(100, resumePlayback.progress * 100))}%` as `${number}%`;
    return (
      <View style={dynamicStyles.resumeBlock}>
        <ThemedText style={dynamicStyles.resumeText}>
          续播第 {resumePlayback.episodeNumber} 集 · {formatPlaybackTime(resumePlayback.position)}
        </ThemedText>
        <View style={dynamicStyles.resumeTrack}>
          <View style={[dynamicStyles.resumeFill, { width: progressWidth }]} />
        </View>
      </View>
    );
  };

  const renderEpisodes = (compact: boolean) => {
    if (detail.episodes.length === 0) {
      return <ThemedText style={dynamicStyles.mutedText}>暂无剧集</ThemedText>;
    }
    const visibleEpisodes = detail.episodes.slice(0, visibleEpisodeCount);
    const remaining = detail.episodes.length - visibleEpisodes.length;
    return (
      <>
        <View style={dynamicStyles.episodeGrid}>
          {visibleEpisodes.map((_, index) => (
            <StyledButton
              key={index}
              style={compact ? dynamicStyles.episodeButtonMobile : dynamicStyles.episodeButton}
              text={`第 ${index + 1} 集`}
              textStyle={dynamicStyles.episodeButtonText}
              onPress={() => handlePlay(index)}
            />
          ))}
        </View>
        {remaining > 0 ? (
          <StyledButton
            text={`加载更多剧集（还有 ${remaining} 集）`}
            onPress={() =>
              setVisibleEpisodeCount((count) =>
                Math.min(detail.episodes.length, count + EPISODE_PAGE_SIZE),
              )
            }
            style={dynamicStyles.episodeMoreButton}
            textStyle={dynamicStyles.episodeMoreText}
          />
        ) : null}
      </>
    );
  };

  const renderPoster = (style: ViewStyle, fallbackLines: number) => {
    if (detail.poster) {
      return (
        <Image
          source={api.getImageSource(detail.poster)}
          style={style as ImageStyle}
          resizeMode="cover"
        />
      );
    }
    return (
      <View style={[style, dynamicStyles.posterFallback]}>
        <ThemedText style={dynamicStyles.posterFallbackText} numberOfLines={fallbackLines}>
          {detail.title}
        </ThemedText>
      </View>
    );
  };

  const renderSourceList = (compact: boolean) => {
    if (searchResults.length === 0) {
      return <ThemedText style={dynamicStyles.mutedText}>暂无播放源</ThemedText>;
    }
    const selectedIndex = searchResults.findIndex((item) => item.source === detail.source);
    return searchResults.map((item, index) => (
      <SourceRow
        key={`${item.source}-${item.id}-${index}`}
        item={item}
        selected={detail.source === item.source}
        compact={compact}
        isTV={isTV}
        hasTVPreferredFocus={
          isTV && (detail.source === item.source || (selectedIndex < 0 && index === 0))
        }
        onPress={handleSelectSource}
      />
    ));
  };

  const renderSplitLayout = () => (
    <>
      {isTV ? renderTvTopBar() : null}
      <View style={dynamicStyles.splitRow}>
        <View style={dynamicStyles.leftColumn}>
          {renderPoster(dynamicStyles.tvPoster, 4)}
        </View>

        <View style={dynamicStyles.middleColumn}>
          <ScrollView
            style={dynamicStyles.middleScroll}
            contentContainerStyle={dynamicStyles.middleScrollContent}
            showsVerticalScrollIndicator={false}
          >
            <ThemedText style={dynamicStyles.tvTitle} numberOfLines={2}>
              {detail.title}
            </ThemedText>
            {renderMetaChips()}
            <ThemedText style={dynamicStyles.tvDesc}>{detail.desc || "暂无简介"}</ThemedText>
            {renderResumeProgress()}

            <View style={dynamicStyles.actionsRow}>
              <ActionButton
                primary
                onPress={handlePrimaryPlay}
                disabled={detail.episodes.length === 0}
                style={dynamicStyles.playButton}
                accessibilityLabel={primaryPlayLabel}
              >
                <Play size={isTV ? 24 : 20} color="#04130b" fill="#04130b" />
                <ThemedText
                  style={dynamicStyles.playButtonText}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.85}
                >
                  {primaryPlayLabel}
                </ThemedText>
              </ActionButton>
              <ActionButton
                onPress={handleToggleFavorite}
                style={dynamicStyles.favoriteButton}
                accessibilityLabel={isFavorited ? "取消收藏" : "收藏"}
              >
                <Heart
                  size={isTV ? 24 : 20}
                  color={isFavorited ? "#feff5f" : "#d5d8dc"}
                  fill={isFavorited ? "#feff5f" : "transparent"}
                />
              </ActionButton>
            </View>

            <View style={dynamicStyles.episodesSection}>
              <View style={dynamicStyles.sectionHeader}>
                <ThemedText style={dynamicStyles.sectionTitle}>播放列表</ThemedText>
                {detail.episodes.length > 0 ? (
                  <ThemedText style={dynamicStyles.sectionMeta}>
                    共 {detail.episodes.length} 集
                  </ThemedText>
                ) : null}
              </View>
              {renderEpisodes(false)}
            </View>
          </ScrollView>
        </View>

        <View style={dynamicStyles.sourcePanel}>
          <View style={dynamicStyles.sourcePanelHeader}>
            <ThemedText style={dynamicStyles.sourcePanelTitle}>播放源</ThemedText>
            <View style={dynamicStyles.sourceCountRow}>
              {!allSourcesLoaded ? (
                <ActivityIndicator
                  size="small"
                  color={Colors.dark.primary}
                  style={dynamicStyles.sourceLoading}
                />
              ) : null}
              <ThemedText style={dynamicStyles.sectionMeta}>
                {searchResults.length} 个源
              </ThemedText>
            </View>
          </View>
          <ScrollView
            style={dynamicStyles.sourceList}
            contentContainerStyle={dynamicStyles.sourceListContent}
            showsVerticalScrollIndicator={false}
          >
            {renderSourceList(false)}
          </ScrollView>
        </View>
      </View>
    </>
  );

  const renderMobileLayout = () => (
    <ScrollView
      style={dynamicStyles.mobileScroll}
      contentContainerStyle={dynamicStyles.mobileContent}
      showsVerticalScrollIndicator={false}
    >
      <View style={dynamicStyles.mobileHero}>
        {renderPoster(dynamicStyles.mobilePoster, 3)}
        <View style={dynamicStyles.mobileHeroInfo}>
          <ThemedText style={dynamicStyles.mobileTitle} numberOfLines={2}>
            {detail.title}
          </ThemedText>
          {renderMetaChips()}
          <ThemedText style={dynamicStyles.mobileDesc} numberOfLines={4}>
            {detail.desc || "暂无简介"}
          </ThemedText>
        </View>
      </View>

      {renderResumeProgress()}

      <View style={dynamicStyles.actionsRow}>
        <ActionButton
          primary
          onPress={handlePrimaryPlay}
          disabled={detail.episodes.length === 0}
          style={dynamicStyles.playButtonMobile}
          accessibilityLabel={primaryPlayLabel}
        >
          <Play size={18} color="#04130b" fill="#04130b" />
          <ThemedText
            style={dynamicStyles.playButtonText}
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.85}
          >
            {primaryPlayLabel}
          </ThemedText>
        </ActionButton>
        <ActionButton
          onPress={handleToggleFavorite}
          style={dynamicStyles.favoriteButtonMobile}
          accessibilityLabel={isFavorited ? "取消收藏" : "收藏"}
        >
          <Heart
            size={20}
            color={isFavorited ? "#feff5f" : "#d5d8dc"}
            fill={isFavorited ? "#feff5f" : "transparent"}
          />
        </ActionButton>
      </View>

      <View style={dynamicStyles.sectionBlock}>
        <View style={dynamicStyles.sectionHeader}>
          <ThemedText style={dynamicStyles.sectionTitle}>播放源</ThemedText>
          <View style={dynamicStyles.sourceCountRow}>
            {!allSourcesLoaded ? (
              <ActivityIndicator
                size="small"
                color={Colors.dark.primary}
                style={dynamicStyles.sourceLoading}
              />
            ) : null}
            <ThemedText style={dynamicStyles.sectionMeta}>
              {searchResults.length} 个源
            </ThemedText>
          </View>
        </View>
        {renderSourceList(true)}
      </View>

      <View style={dynamicStyles.sectionBlock}>
        <View style={dynamicStyles.sectionHeader}>
          <ThemedText style={dynamicStyles.sectionTitle}>播放列表</ThemedText>
          {detail.episodes.length > 0 ? (
            <ThemedText style={dynamicStyles.sectionMeta}>
              共 {detail.episodes.length} 集
            </ThemedText>
          ) : null}
        </View>
        {renderEpisodes(true)}
      </View>
    </ScrollView>
  );

  const content = (
    <ThemedView style={[dynamicStyles.page, dynamicStyles.tvPage]}>
      {useSplitLayout ? renderSplitLayout() : renderMobileLayout()}
    </ThemedView>
  );

  if (isTV) {
    return content;
  }

  return (
    <ResponsiveNavigation>
      <ResponsiveHeader title={detail.title || "详情"} showBackButton />
      {content}
    </ResponsiveNavigation>
  );
}

const createResponsiveStyles = ({
  deviceType,
  spacing,
  pagePadding,
  posterWidth,
  posterHeight,
  rightPanelWidth,
  columnGap,
}: {
  deviceType: string;
  spacing: number;
  pagePadding: number;
  posterWidth: number;
  posterHeight: number;
  rightPanelWidth: number;
  columnGap: number;
}) => {
  const isTV = deviceType === "tv";
  const isMobile = deviceType === "mobile";
  const isTablet = deviceType === "tablet";

  return StyleSheet.create({
    page: {
      flex: 1,
      paddingHorizontal: 0,
      backgroundColor: "#0B0B0C",
    },
    tvPage: {
      paddingTop: 0,
    },
    centerPage: {
      flex: 1,
    },
    centerContent: {
      flex: 1,
      justifyContent: "center",
      alignItems: "center",
      paddingHorizontal: spacing * 2,
      paddingBottom: isTV ? 60 : 32,
    },
    stateTitle: {
      color: "#e6e8ea",
      fontSize: isMobile ? 16 : 20,
      fontWeight: "600",
      textAlign: "center",
      marginBottom: spacing * 2,
    },
    retryButton: {
      minWidth: 132,
      borderRadius: 8,
      backgroundColor: Colors.dark.primary,
    },
    retryButtonText: {
      color: "#04130b",
      fontSize: 16,
      fontWeight: "700",
      marginLeft: 8,
    },
    tvTopBar: {
      paddingHorizontal: pagePadding,
      paddingTop: 24,
      paddingBottom: 8,
      flexDirection: "row",
      alignItems: "center",
    },
    tvBackButton: {
      alignSelf: "flex-start",
      minHeight: 44,
      paddingHorizontal: 14,
      paddingVertical: 8,
      borderRadius: 8,
      backgroundColor: "#151916",
      borderWidth: 1,
      borderColor: "#2a312d",
    },
    tvBackButtonText: {
      color: "#ffffff",
      fontSize: 16,
      fontWeight: "600",
      marginLeft: 8,
    },
    splitRow: {
      flex: 1,
      flexDirection: "row",
      alignItems: "stretch",
      paddingHorizontal: pagePadding,
      paddingBottom: pagePadding / 2,
    },
    leftColumn: {
      width: posterWidth,
      marginRight: columnGap,
    },
    tvPoster: {
      width: posterWidth,
      height: posterHeight,
      borderRadius: 8,
      backgroundColor: "#15181b",
    },
    posterFallback: {
      justifyContent: "center",
      alignItems: "center",
      padding: 12,
    },
    posterFallbackText: {
      color: "#7f858b",
      fontSize: 14,
      textAlign: "center",
    },
    middleColumn: {
      flex: 1,
      minWidth: 0,
      marginRight: columnGap,
    },
    middleScroll: {
      flex: 1,
    },
    middleScrollContent: {
      paddingBottom: spacing * 2,
    },
    tvTitle: {
      color: "#ffffff",
      fontSize: isTV ? 46 : 28,
      lineHeight: isTV ? 56 : 36,
      fontWeight: "700",
      marginBottom: 12,
    },
    chipsRow: {
      flexDirection: "row",
      flexWrap: "wrap",
      marginBottom: 8,
    },
    chip: {
      backgroundColor: "#1c1f22",
      borderRadius: 6,
      paddingHorizontal: 10,
      paddingVertical: 4,
      marginRight: 8,
      marginBottom: 6,
    },
    chipText: {
      color: "#d4d8dc",
      fontSize: isMobile ? 12 : isTV ? 14 : 13,
      fontWeight: "500",
    },
    tvDesc: {
      color: "#b7bdc3",
      fontSize: isTV ? 20 : 14,
      lineHeight: isTV ? 30 : 22,
      marginBottom: 20,
    },
    resumeBlock: {
      marginBottom: 14,
    },
    resumeText: {
      color: "#d4d8dc",
      fontSize: isMobile ? 13 : isTV ? 16 : 14,
      fontWeight: "600",
      marginBottom: 8,
    },
    resumeTrack: {
      height: 6,
      borderRadius: 3,
      backgroundColor: "#2a2f33",
      overflow: "hidden",
    },
    resumeFill: {
      height: 6,
      borderRadius: 3,
      backgroundColor: Colors.dark.primary,
    },
    actionsRow: {
      flexDirection: "row",
      alignItems: "center",
      marginBottom: 20,
    },
    playButton: {
      minWidth: isTV ? 220 : 150,
      minHeight: isTV ? 60 : 50,
      paddingHorizontal: isTV ? 28 : 18,
      marginRight: 12,
    },
    playButtonMobile: {
      flex: 1,
      minHeight: 50,
      paddingHorizontal: 18,
      marginRight: 12,
    },
    playButtonText: {
      color: "#04130b",
      fontSize: isMobile ? 16 : 18,
      fontWeight: "700",
      marginLeft: 8,
      flexShrink: 1,
    },
    favoriteButton: {
      width: isTV ? 60 : 50,
      height: isTV ? 60 : 50,
    },
    favoriteButtonMobile: {
      width: 50,
      height: 50,
    },
    episodesSection: {
      marginTop: 4,
    },
    sectionBlock: {
      marginTop: spacing * 1.5,
    },
    sectionHeader: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      marginBottom: 10,
    },
    sectionTitle: {
      color: "#ffffff",
      fontSize: isTV ? 22 : isTablet ? 18 : 17,
      fontWeight: "700",
    },
    sectionMeta: {
      color: "#8f959c",
      fontSize: isTV ? 14 : 12,
    },
    sourceCountRow: {
      flexDirection: "row",
      alignItems: "center",
    },
    sourceLoading: {
      marginRight: 8,
    },
    episodeGrid: {
      flexDirection: "row",
      flexWrap: "wrap",
    },
    episodeButton: {
      marginRight: 8,
      marginBottom: 8,
      minWidth: isTV ? 92 : 78,
      minHeight: isTV ? 46 : 38,
      paddingHorizontal: 12,
      paddingVertical: 6,
      borderRadius: 8,
    },
    episodeButtonMobile: {
      marginRight: 8,
      marginBottom: 8,
      minWidth: 78,
      minHeight: 40,
      paddingHorizontal: 12,
      paddingVertical: 6,
      borderRadius: 8,
    },
    episodeButtonText: {
      color: "#ffffff",
      fontSize: isMobile ? 13 : 14,
    },
    episodeMoreButton: {
      alignSelf: "flex-start",
      minHeight: isTV ? 48 : 40,
      paddingHorizontal: 16,
      paddingVertical: 8,
      marginTop: 4,
      marginBottom: 8,
      borderRadius: 8,
      backgroundColor: "#1c1d21",
    },
    episodeMoreText: {
      color: "#ffffff",
      fontSize: isMobile ? 13 : 14,
      fontWeight: "600",
    },
    sourcePanel: {
      width: rightPanelWidth,
      backgroundColor: "#111416",
      borderRadius: 8,
      borderWidth: 1,
      borderColor: "#22272b",
      padding: isTV ? 20 : 14,
      overflow: "hidden",
      flexShrink: 0,
    },
    sourcePanelHeader: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      marginBottom: 14,
    },
    sourcePanelTitle: {
      color: "#ffffff",
      fontSize: isTV ? 26 : 18,
      fontWeight: "700",
    },
    sourceList: {
      flex: 1,
    },
    sourceListContent: {
      paddingBottom: 4,
    },
    mutedText: {
      color: "#8f959c",
      fontSize: 13,
    },
    mobileScroll: {
      flex: 1,
    },
    mobileContent: {
      paddingHorizontal: spacing,
      paddingTop: spacing,
      paddingBottom: spacing * 3,
    },
    mobileHero: {
      flexDirection: "row",
      alignItems: "flex-start",
      marginBottom: spacing * 1.5,
    },
    mobilePoster: {
      width: 112,
      height: 168,
      borderRadius: 8,
      backgroundColor: "#15181b",
      flexShrink: 0,
    },
    mobileHeroInfo: {
      flex: 1,
      minWidth: 0,
      marginLeft: 12,
    },
    mobileTitle: {
      color: "#ffffff",
      fontSize: 22,
      lineHeight: 28,
      fontWeight: "700",
      marginBottom: 8,
    },
    mobileDesc: {
      color: "#b7bdc3",
      fontSize: 13,
      lineHeight: 19,
    },
  });
};

const styles = StyleSheet.create({
  actionButton: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 8,
    borderWidth: 2,
    borderColor: "transparent",
  },
  actionButtonPrimary: {
    backgroundColor: Colors.dark.primary,
  },
  actionButtonSecondary: {
    backgroundColor: "#1c1d21",
    borderColor: "#2a2d31",
  },
  actionButtonFocused: {
    borderColor: "#ffffff",
    shadowColor: Colors.dark.primary,
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.7,
    shadowRadius: 12,
    elevation: 8,
  },
  actionButtonPressed: {
    opacity: 0.85,
  },
  actionButtonDisabled: {
    opacity: 0.45,
  },
  sourceRow: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#171a1c",
    borderRadius: 8,
    borderWidth: 2,
    borderColor: "transparent",
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 8,
  },
  sourceRowCompact: {
    paddingVertical: 8,
    marginBottom: 6,
  },
  sourceRowTV: {
    paddingVertical: 14,
    marginBottom: 10,
  },
  sourceRowSelected: {
    backgroundColor: "rgba(0, 187, 94, 0.14)",
    borderColor: "rgba(0, 187, 94, 0.75)",
  },
  sourceRowFocused: {
    backgroundColor: "rgba(0, 187, 94, 0.2)",
    borderColor: Colors.dark.primary,
    shadowColor: Colors.dark.primary,
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.55,
    shadowRadius: 10,
    elevation: 7,
  },
  sourceRowPressed: {
    opacity: 0.86,
  },
  sourceRowInfo: {
    flex: 1,
    minWidth: 0,
  },
  sourceName: {
    color: "#f2f4f5",
    fontSize: 16,
    fontWeight: "600",
  },
  sourceNameCompact: {
    fontSize: 14,
  },
  sourceNameTV: {
    fontSize: 19,
  },
  sourceMeta: {
    color: "#9a9da3",
    fontSize: 13,
    marginTop: 3,
  },
  sourceMetaCompact: {
    fontSize: 12,
  },
  sourceMetaTV: {
    fontSize: 14,
    marginTop: 4,
  },
  selectedMark: {
    marginLeft: 10,
    width: 26,
    alignItems: "center",
  },
});
