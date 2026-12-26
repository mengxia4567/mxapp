import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Keyboard,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  View,
  useTVEventHandler,
} from "react-native";
import type { NativeScrollEvent, NativeSyntheticEvent } from "react-native";
import { useFocusEffect, usePathname, useRouter } from "expo-router";
import { ChevronDown, QrCode, RefreshCw, Search } from "lucide-react-native";
import { ThemedView } from "@/components/ThemedView";
import { ThemedText } from "@/components/ThemedText";
import SearchGroupCard from "@/components/SearchGroupCard";
import { PosterGridSkeleton } from "@/components/LoadingSkeleton";
import { api } from "@/services/api";
import type { SearchResult } from "@/services/api";
import { StyledButton } from "@/components/StyledButton";
import { useRemoteControlStore } from "@/stores/remoteControlStore";
import { RemoteControlModal } from "@/components/RemoteControlModal";
import { useSettingsStore } from "@/stores/settingsStore";
import { Colors } from "@/constants/Colors";
import { getTvGridMetrics, useResponsiveLayout } from "@/hooks/useResponsiveLayout";
import { getCommonResponsiveStyles } from "@/utils/ResponsiveStyles";
import ResponsiveNavigation from "@/components/navigation/ResponsiveNavigation";
import ResponsiveHeader from "@/components/navigation/ResponsiveHeader";
import TvTopBar from "@/components/navigation/TvTopBar";
import { DeviceUtils } from "@/utils/DeviceUtils";
import { useBackToHome } from "@/hooks/useBackToHome";
import Logger from "@/utils/Logger";
import { navigateTopLevel } from "@/utils/topLevelNav";
import { groupSearchResults, MediaGroup } from "@/utils/groupSearchResults";
import {
  applyProbedResolution,
  mergeSearchResults,
  overlayKnownResolutions,
  pruneProbeStateForGroups,
  selectResolutionProbeTargets,
  type ResolutionProbeTarget,
} from "@/utils/searchResolution";
import useDetailStore from "@/stores/detailStore";
import { primeSourcePrefs } from "@/services/sourcePrefs";
import { probeStream } from "@/services/m3u8";

const logger = Logger.withTag("SearchScreen");

const SEARCH_PAGE_SIZE = 24;
const MAX_RESOLUTION_PROBES = 12;
const RESOLUTION_PROBE_CONCURRENCY = 3;

interface ResolutionProbeSession {
  requestId: number;
  signal: AbortSignal;
  queue: ResolutionProbeTarget[];
  active: number;
}

export default function SearchScreen() {
  const [keyword, setKeyword] = useState("");
  const [groups, setGroups] = useState<MediaGroup[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastSubmittedTerm, setLastSubmittedTerm] = useState("");
  const [isInputFocused, setIsInputFocused] = useState(false);
  const [isScreenFocused, setIsScreenFocused] = useState(true);
  const [isRefining, setIsRefining] = useState(false);
  const [refineFailed, setRefineFailed] = useState(false);
  const [visibleCount, setVisibleCount] = useState(SEARCH_PAGE_SIZE);
  const [probingResolutionKeys, setProbingResolutionKeys] = useState<Set<string>>(() => new Set());
  const [focusFirstCardTick, setFocusFirstCardTick] = useState(0);
  const [tvPreferredFocusKey, setTvPreferredFocusKey] = useState<string | null>(null);
  const textInputRef = useRef<TextInput>(null);
  const firstCardRef = useRef<View>(null);
  const requestIdRef = useRef(0);
  const lastSubmittedTermRef = useRef("");
  const mountedRef = useRef(true);
  const searchAbortControllerRef = useRef<AbortController | null>(null);
  const probeSessionRef = useRef<ResolutionProbeSession | null>(null);
  const probedGroupKeysRef = useRef<Set<string>>(new Set());
  const resolutionByGroupKeyRef = useRef<Map<string, string>>(new Map());
  const focusedFirstCardForSearchRef = useRef(false);
  const firstGroupKeyRef = useRef<string | null>(null);

  const { showModal: showRemoteModal, lastMessage, targetPage, clearMessage } = useRemoteControlStore();
  const { remoteInputEnabled } = useSettingsStore();
  const router = useRouter();
  const pathname = usePathname();

  // 返回键：回首页，而不是直接退出应用（搜索页是顶层导航栈底）
  useBackToHome();

  useFocusEffect(
    useCallback(() => {
      setIsScreenFocused(true);
      return () => setIsScreenFocused(false);
    }, []),
  );

  const responsiveConfig = useResponsiveLayout();
  const commonStyles = getCommonResponsiveStyles(responsiveConfig);
  const {
    deviceType,
    spacing,
    screenWidth,
  } = responsiveConfig;
  const isTV = deviceType === "tv";
  const isMobile = deviceType === "mobile";
  const isTablet = deviceType === "tablet";
  const minTouchTarget = DeviceUtils.getMinTouchTargetSize();

  const columns = isTV ? 6 : isTablet ? (responsiveConfig.isPortrait ? 3 : 4) : 2;
  const tvGrid = isTV ? getTvGridMetrics(screenWidth) : null;
  const horizontalPadding = tvGrid ? tvGrid.safeMargin : isMobile ? 16 : spacing;
  const columnGap = tvGrid ? tvGrid.columnGap : isMobile ? 12 : spacing;
  const cardWidth = tvGrid
    ? tvGrid.cardWidth
    : Math.max(
        120,
        Math.floor((screenWidth - horizontalPadding * 2 - columnGap * (columns - 1)) / columns),
      );
  const posterHeight = tvGrid ? tvGrid.cardHeight : Math.round(cardWidth * 1.42);
  const rowGap = isTV ? spacing * 1.25 : isMobile ? 16 : spacing;

  useEffect(() => {
    mountedRef.current = true;
    primeSourcePrefs().catch(() => undefined);
    return () => {
      mountedRef.current = false;
      requestIdRef.current += 1;
      searchAbortControllerRef.current?.abort();
      searchAbortControllerRef.current = null;
      probeSessionRef.current = null;
    };
  }, []);

  // TV 进入搜索页直接聚焦输入框，并显式唤起 Android TV 系统键盘。
  useEffect(() => {
    if (!isTV) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const raf = requestAnimationFrame(() => {
      textInputRef.current?.focus();
      timer = setTimeout(() => {
        textInputRef.current?.focus();
      }, 180);
    });
    return () => {
      cancelAnimationFrame(raf);
      if (timer) clearTimeout(timer);
    };
  }, [isTV]);

  const isProbeSessionActive = (session: ResolutionProbeSession) =>
    mountedRef.current &&
    probeSessionRef.current === session &&
    session.requestId === requestIdRef.current &&
    !session.signal.aborted;

  function drainResolutionProbeQueue(session: ResolutionProbeSession) {
    if (!isProbeSessionActive(session)) return;

    while (session.active < RESOLUTION_PROBE_CONCURRENCY && session.queue.length > 0) {
      const target = session.queue.shift();
      if (!target) break;
      session.active += 1;

      void (async () => {
        let resolution: string | null = null;
        try {
          const probe = await probeStream(target.url, session.signal, "proxy", {
            resolutionOnly: true,
          });
          resolution = probe.resolution ?? null;
        } catch (err) {
          if ((err as Error)?.name !== "AbortError") {
            logger.debug(`Resolution probe failed for ${target.key}`, err);
          }
        } finally {
          session.active = Math.max(0, session.active - 1);
        }

        if (!isProbeSessionActive(session)) return;

        const probedResolution = resolution;
        if (probedResolution) {
          resolutionByGroupKeyRef.current.set(target.key, probedResolution);
          setGroups((prev) => applyProbedResolution(prev, target.key, probedResolution));
        }

        setProbingResolutionKeys((prev) => {
          if (!prev.has(target.key)) return prev;
          const next = new Set(prev);
          next.delete(target.key);
          return next;
        });

        drainResolutionProbeQueue(session);
      })();
    }
  }

  function enqueueResolutionProbes(nextGroups: MediaGroup[], session: ResolutionProbeSession) {
    if (!isProbeSessionActive(session)) return;

    const remainingBudget = MAX_RESOLUTION_PROBES - probedGroupKeysRef.current.size;
    if (remainingBudget <= 0) return;

    const targets = selectResolutionProbeTargets(
      nextGroups,
      probedGroupKeysRef.current,
      remainingBudget,
    );
    if (targets.length === 0) return;

    targets.forEach((target) => probedGroupKeysRef.current.add(target.key));
    setProbingResolutionKeys((prev) => {
      const next = new Set(prev);
      targets.forEach((target) => next.add(target.key));
      return next;
    });

    session.queue.push(...targets);
    drainResolutionProbeQueue(session);
  }

  const presentGroups = (
    nextGroups: MediaGroup[],
    session: ResolutionProbeSession,
    phase: "fast" | "full",
  ) => {
    if (phase === "full") {
      const pruned = pruneProbeStateForGroups(
        nextGroups,
        probedGroupKeysRef.current,
        session.queue,
      );
      probedGroupKeysRef.current = pruned.probedKeys;
      session.queue = pruned.queue;
      setProbingResolutionKeys((prev) => {
        const next = new Set<string>();
        prev.forEach((key) => {
          if (pruned.activeKeys.has(key)) next.add(key);
        });
        return next;
      });
    }

    setGroups(nextGroups);
    enqueueResolutionProbes(nextGroups, session);

    if (phase === "fast") {
      setLoading(false);
      setIsRefining(true);
      setRefineFailed(false);
    } else {
      setIsRefining(false);
      setRefineFailed(false);
      setLoading(false);
    }

    const firstKey = nextGroups[0]?.key ?? null;
    const previousFirstKey = firstGroupKeyRef.current;
    firstGroupKeyRef.current = firstKey;

    if (isTV && isScreenFocused && firstKey) {
      const needsInitialFocus = !focusedFirstCardForSearchRef.current;
      const firstKeyChanged =
        phase === "full" && previousFirstKey !== null && previousFirstKey !== firstKey;
      if (needsInitialFocus || firstKeyChanged) {
        focusedFirstCardForSearchRef.current = true;
        setTvPreferredFocusKey(firstKey);
        setFocusFirstCardTick((tick) => tick + 1);
      }
    }
  };

  const handleSearch = async (searchText?: string) => {
    const term = (typeof searchText === "string" ? searchText : keyword).trim();
    const requestId = ++requestIdRef.current;

    searchAbortControllerRef.current?.abort();
    searchAbortControllerRef.current = null;
    probeSessionRef.current = null;
    probedGroupKeysRef.current = new Set();
    resolutionByGroupKeyRef.current = new Map();
    setProbingResolutionKeys(new Set());
    firstGroupKeyRef.current = null;

    if (!term) {
      lastSubmittedTermRef.current = "";
      focusedFirstCardForSearchRef.current = false;
      setLastSubmittedTerm("");
      setLoading(false);
      setIsRefining(false);
      setRefineFailed(false);
      setError(null);
      setGroups([]);
      setVisibleCount(SEARCH_PAGE_SIZE);
      setTvPreferredFocusKey(null);
      Keyboard.dismiss();
      return;
    }

    lastSubmittedTermRef.current = term;
    setLastSubmittedTerm(term);
    Keyboard.dismiss();
    setLoading(true);
    setError(null);
    setIsRefining(false);
    setRefineFailed(false);
    setGroups([]);
    setVisibleCount(SEARCH_PAGE_SIZE);
    focusedFirstCardForSearchRef.current = false;
    setTvPreferredFocusKey(null);

    const controller = new AbortController();
    searchAbortControllerRef.current = controller;
    const probeSession: ResolutionProbeSession = {
      requestId,
      signal: controller.signal,
      queue: [],
      active: 0,
    };
    probeSessionRef.current = probeSession;

    const isCurrent = () => mountedRef.current && requestId === requestIdRef.current;
    let fastResults: SearchResult[] = [];
    let hasFastGroups = false;

    try {
      // Stage 1: show fast grouped results as soon as they arrive.
      try {
        const fastResponse = await api.searchVideos(term, {
          fast: true,
          signal: controller.signal,
        });
        if (!isCurrent()) return;

        fastResults = Array.isArray(fastResponse?.results) ? fastResponse.results : [];
        const fastGroups = overlayKnownResolutions(
          groupSearchResults(fastResults),
          resolutionByGroupKeyRef.current,
        );
        if (fastGroups.length > 0) {
          hasFastGroups = true;
          presentGroups(fastGroups, probeSession, "fast");
        }
      } catch (fastErr) {
        if (!isCurrent()) return;
        logger.debug("Fast search failed, continuing with full search:", fastErr);
      }

      if (!isCurrent()) return;

      // Stage 2: request full aggregation in the background, preserving fast-only results.
      try {
        const fullResponse = await api.searchVideos(term, { signal: controller.signal });
        if (!isCurrent()) return;

        const fullResults = Array.isArray(fullResponse?.results) ? fullResponse.results : [];
        const mergedGroups = overlayKnownResolutions(
          groupSearchResults(mergeSearchResults(fullResults, fastResults)),
          resolutionByGroupKeyRef.current,
        );

        if (mergedGroups.length > 0) {
          presentGroups(mergedGroups, probeSession, "full");
        } else if (hasFastGroups) {
          setIsRefining(false);
          setRefineFailed(false);
          setLoading(false);
        } else {
          setGroups([]);
          setIsRefining(false);
          setRefineFailed(false);
          setError("没有找到相关内容");
          setLoading(false);
        }
      } catch (fullErr) {
        if (!isCurrent()) return;
        logger.info("Search failed:", fullErr);
        setIsRefining(false);
        if (hasFastGroups) {
          setRefineFailed(true);
        } else {
          setError("搜索失败，请稍后重试。");
        }
        setLoading(false);
      }
    } catch (err) {
      if (!isCurrent()) return;
      logger.info("Search failed:", err);
      setIsRefining(false);
      setError("搜索失败，请稍后重试。");
      setLoading(false);
    }
  };

  useEffect(() => {
    if (lastMessage && targetPage === "search") {
      logger.debug("Received remote input:", lastMessage);
      const realMessage = lastMessage.split("_")[0];
      setKeyword(realMessage);
      void handleSearch(realMessage);
      clearMessage();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lastMessage, targetPage]);

  // 新查询首次展示结果时聚焦首卡；后台补清晰度不抢焦点，仅当 full 聚合导致首卡 key 变化时恢复焦点。
  useEffect(() => {
    if (!isTV || !isScreenFocused || focusFirstCardTick === 0) return;

    let timer: ReturnType<typeof setTimeout> | null = null;
    const raf = requestAnimationFrame(() => {
      firstCardRef.current?.focus();
      timer = setTimeout(() => {
        firstCardRef.current?.focus();
        setTvPreferredFocusKey(null);
      }, 120);
    });
    return () => {
      cancelAnimationFrame(raf);
      if (timer) clearTimeout(timer);
    };
  }, [isTV, isScreenFocused, focusFirstCardTick]);

  const visibleGroups = useMemo(
    () => groups.slice(0, visibleCount),
    [groups, visibleCount],
  );

  const rows = useMemo(() => {
    const next: MediaGroup[][] = [];
    for (let i = 0; i < visibleGroups.length; i += columns) {
      next.push(visibleGroups.slice(i, i + columns));
    }
    return next;
  }, [visibleGroups, columns]);

  const hasMoreGroups = visibleCount < groups.length;

  const loadMoreGroups = useCallback(() => {
    setVisibleCount((prev) =>
      prev < groups.length ? Math.min(groups.length, prev + SEARCH_PAGE_SIZE) : prev,
    );
  }, [groups.length]);

  const handleResultsScroll = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      const { layoutMeasurement, contentOffset, contentSize } = event.nativeEvent;
      if (
        contentOffset.y + layoutMeasurement.height >=
        contentSize.height - layoutMeasurement.height * 0.4
      ) {
        loadMoreGroups();
      }
    },
    [loadMoreGroups],
  );

  const aggregatedSourceCount = useMemo(() => {
    const sources = new Set<string>();
    groups.forEach((group) => group.sources.forEach((source) => sources.add(source.source)));
    return sources.size;
  }, [groups]);

  const openGroup = useCallback(
    (group: MediaGroup) => {
      useDetailStore.getState().initFromGroup(group);
      router.push({
        pathname: "/detail",
        params: { q: group.title, group: group.key },
      });
    },
    [router],
  );

  const handleRetry = () => {
    const term = lastSubmittedTermRef.current || keyword;
    if (term) {
      void handleSearch(term);
    }
  };

  useTVEventHandler((event) => {
    if (!isTV || !isScreenFocused || event.eventType !== "select" || !isInputFocused) return;
    if (keyword.trim()) {
      void handleSearch();
    } else {
      textInputRef.current?.focus();
    }
  });

  const handleQrPress = () => {
    if (!remoteInputEnabled) {
      Alert.alert("远程输入未启用", "请先在设置页面中启用远程输入功能", [
        { text: "取消", style: "cancel" },
        { text: "去设置", onPress: () => navigateTopLevel(router, "/settings", pathname) },
      ]);
      return;
    }
    showRemoteModal("search");
  };

  const dynamicStyles = createResponsiveStyles({
    deviceType,
    spacing,
    horizontalPadding,
    isMobile,
    isTV,
    minTouchTarget,
  });

  const inputElement = (
    <TextInput
      ref={textInputRef}
      style={dynamicStyles.input}
      placeholder="搜索电影、剧集..."
      placeholderTextColor="#8b8f95"
      value={keyword}
      onChangeText={setKeyword}
      onSubmitEditing={() => void handleSearch()}
      onFocus={() => setIsInputFocused(true)}
      onBlur={() => setIsInputFocused(false)}
      returnKeyType="search"
      autoCorrect={false}
      autoCapitalize="none"
      autoFocus={isTV}
      focusable
      hasTVPreferredFocus={isTV && !loading && !error && groups.length === 0}
      showSoftInputOnFocus
    />
  );

  const renderResults = () => {
    if (loading) {
      return (
        <View style={dynamicStyles.resultsFlex}>
          <PosterGridSkeleton count={isTV ? 18 : 6} />
        </View>
      );
    }

    if (error) {
      return (
        <View style={[commonStyles.center, dynamicStyles.stateContainer]}>
          <ThemedText style={dynamicStyles.errorText}>{error}</ThemedText>
          {lastSubmittedTerm ? (
            <StyledButton
              variant="primary"
              onPress={handleRetry}
              hasTVPreferredFocus={isTV}
              style={dynamicStyles.retryButton}
            >
              <RefreshCw size={18} color="#04130b" />
              <ThemedText style={dynamicStyles.retryButtonText}>重试</ThemedText>
            </StyledButton>
          ) : null}
        </View>
      );
    }

    if (groups.length === 0) {
      return (
        <View style={[commonStyles.center, dynamicStyles.stateContainer]}>
          <ThemedText style={dynamicStyles.emptyText}>输入关键词开始搜索</ThemedText>
        </View>
      );
    }

    return (
      <ScrollView
        style={dynamicStyles.resultsFlex}
        contentContainerStyle={dynamicStyles.resultsContent}
        showsVerticalScrollIndicator={!isTV}
        keyboardShouldPersistTaps="handled"
        onScroll={handleResultsScroll}
        scrollEventThrottle={100}
      >
        <View style={dynamicStyles.summaryRow}>
          <ThemedText style={dynamicStyles.summaryTitle} numberOfLines={1}>
            “{lastSubmittedTerm || keyword}” · {groups.length} 部影片
          </ThemedText>
          <ThemedText style={dynamicStyles.summaryMeta}>{aggregatedSourceCount} 个源已聚合</ThemedText>
        </View>
        {rows.map((row, rowIndex) => (
          <View key={rowIndex} style={[dynamicStyles.row, { marginBottom: rowGap }]}>
            {row.map((group, itemIndex) => {
              const index = rowIndex * columns + itemIndex;
              const isLastInRow = itemIndex === row.length - 1;
              return (
                <View key={group.key} style={{ marginRight: isLastInRow ? 0 : columnGap }}>
                  <SearchGroupCard
                    ref={index === 0 ? firstCardRef : undefined}
                    group={group}
                    width={cardWidth}
                    posterHeight={posterHeight}
                    isTV={isTV}
                    hasTVPreferredFocus={
                      isTV && isScreenFocused && index === 0 && tvPreferredFocusKey === group.key
                    }
                    resolutionPending={
                      probingResolutionKeys.has(group.key) && !group.resolution
                    }
                    onPress={openGroup}
                  />
                </View>
              );
            })}
          </View>
        ))}
        {isTV && hasMoreGroups ? (
          <View style={dynamicStyles.loadMoreRow}>
            <Pressable
              focusable
              onPress={loadMoreGroups}
              accessibilityRole="button"
              accessibilityLabel="加载更多"
              style={({ focused, pressed }) => [
                dynamicStyles.loadMoreButton,
                focused && dynamicStyles.loadMoreButtonFocused,
                pressed && dynamicStyles.loadMoreButtonPressed,
              ]}
            >
              <ThemedText style={dynamicStyles.loadMoreButtonText}>加载更多</ThemedText>
              <ChevronDown size={24} color="#ffffff" />
            </Pressable>
          </View>
        ) : null}
      </ScrollView>
    );
  };

  const content = (
    <ThemedView style={[commonStyles.container, dynamicStyles.container]}>
      <View style={dynamicStyles.searchContainer}>
        {isTV ? (
          <Pressable
            focusable
            onFocus={() => textInputRef.current?.focus()}
            onPress={() => textInputRef.current?.focus()}
            accessibilityRole="button"
            accessibilityLabel="编辑搜索关键词"
            style={({ focused }) => [
              dynamicStyles.inputContainer,
              dynamicStyles.tvInputContainer,
              (isInputFocused || focused) && dynamicStyles.inputContainerFocused,
            ]}
          >
            <Search
              size={24}
              color={isInputFocused ? Colors.dark.primary : "#8b8f95"}
              style={dynamicStyles.inputIcon}
            />
            {inputElement}
          </Pressable>
        ) : (
          <TouchableOpacity
            activeOpacity={1}
            style={[dynamicStyles.inputContainer, isInputFocused && dynamicStyles.inputContainerFocused]}
            onPress={() => textInputRef.current?.focus()}
          >
            <Search
              size={20}
              color={isInputFocused ? Colors.dark.primary : "#8b8f95"}
              style={dynamicStyles.inputIcon}
            />
            {inputElement}
          </TouchableOpacity>
        )}

        <StyledButton
          style={dynamicStyles.searchButton}
          buttonStyle={dynamicStyles.searchButtonInner}
          onPress={() => void handleSearch()}
          accessibilityLabel="搜索"
        >
          <Search size={isTV ? 26 : 20} color="white" />
        </StyledButton>
        {deviceType !== "mobile" && (
          <StyledButton
            style={dynamicStyles.qrButton}
            buttonStyle={dynamicStyles.qrButtonInner}
            onPress={handleQrPress}
            accessibilityLabel="手机扫码输入"
          >
            <QrCode size={isTV ? 26 : 20} color="white" />
          </StyledButton>
        )}
      </View>

      {isRefining || refineFailed ? (
        <View style={dynamicStyles.refineBanner}>
          {isRefining ? (
            <ActivityIndicator
              size="small"
              color={Colors.dark.primary}
              style={dynamicStyles.refineSpinner}
            />
          ) : null}
          <ThemedText style={dynamicStyles.refineText} numberOfLines={2}>
            {isRefining
              ? `已先显示 ${groups.length} 部影片 · 后台继续聚合`
              : `已先显示 ${groups.length} 部影片 · 完整聚合失败`}
          </ThemedText>
          {refineFailed ? (
            <Pressable
              focusable
              onPress={handleRetry}
              accessibilityRole="button"
              accessibilityLabel="重试完整聚合"
              style={({ focused, pressed }) => [
                dynamicStyles.refineRetryButton,
                focused && dynamicStyles.refineRetryButtonFocused,
                pressed && dynamicStyles.refineRetryButtonPressed,
              ]}
            >
              <ThemedText style={dynamicStyles.refineRetryText}>重试</ThemedText>
            </Pressable>
          ) : null}
        </View>
      ) : null}

      {renderResults()}
      <RemoteControlModal />
    </ThemedView>
  );

  if (deviceType === "tv") {
    return (
      <ThemedView style={dynamicStyles.tvRoot}>
        <TvTopBar />
        {content}
      </ThemedView>
    );
  }

  return (
    <ResponsiveNavigation>
      <ResponsiveHeader title="搜索" showBackButton />
      {content}
    </ResponsiveNavigation>
  );
}

const createResponsiveStyles = ({
  deviceType,
  spacing,
  horizontalPadding,
  isMobile,
  isTV,
  minTouchTarget,
}: {
  deviceType: string;
  spacing: number;
  horizontalPadding: number;
  isMobile: boolean;
  isTV: boolean;
  minTouchTarget: number;
}) =>
  StyleSheet.create({
    tvRoot: {
      flex: 1,
    },
    container: {
      flex: 1,
      paddingHorizontal: 0,
      paddingTop: isTV ? 40 : 0,
    },
    searchContainer: {
      flexDirection: "row",
      paddingHorizontal: horizontalPadding,
      marginBottom: isTV ? spacing : spacing / 2,
      alignItems: "center",
      paddingTop: isMobile ? spacing / 2 : 0,
    },
    inputContainer: {
      flex: 1,
      height: isTV ? 64 : 50,
      backgroundColor: "#1c1d21",
      borderRadius: 10,
      marginRight: spacing / 2,
      borderWidth: 2,
      borderColor: "transparent",
      flexDirection: "row",
      alignItems: "center",
      paddingHorizontal: isTV ? 16 : 12,
    },
    tvInputContainer: {
      backgroundColor: "#121915",
    },
    inputContainerFocused: {
      borderColor: Colors.dark.primary,
    },
    inputIcon: {
      marginRight: 10,
    },
    input: {
      flex: 1,
      paddingVertical: 0,
      color: "white",
      fontSize: isTV ? 22 : isMobile ? 16 : 18,
    },
    searchButton: {
      width: isTV ? 64 : isMobile ? minTouchTarget : 50,
      height: isTV ? 64 : isMobile ? minTouchTarget : 50,
      justifyContent: "center",
      alignItems: "center",
      borderRadius: 8,
      marginRight: deviceType !== "mobile" ? spacing / 2 : 0,
    },
    searchButtonInner: {
      width: isTV ? 64 : isMobile ? minTouchTarget : 50,
      height: isTV ? 64 : isMobile ? minTouchTarget : 50,
      paddingHorizontal: 0,
      paddingVertical: 0,
    },
    qrButton: {
      width: isTV ? 64 : isMobile ? minTouchTarget : 50,
      height: isTV ? 64 : isMobile ? minTouchTarget : 50,
      justifyContent: "center",
      alignItems: "center",
      borderRadius: 8,
    },
    qrButtonInner: {
      width: isTV ? 64 : isMobile ? minTouchTarget : 50,
      height: isTV ? 64 : isMobile ? minTouchTarget : 50,
      paddingHorizontal: 0,
      paddingVertical: 0,
    },
    refineBanner: {
      flexDirection: "row",
      alignItems: "center",
      marginHorizontal: horizontalPadding,
      marginBottom: isTV ? spacing : spacing / 2,
      paddingHorizontal: isTV ? 16 : 12,
      paddingVertical: isTV ? 10 : 8,
      borderRadius: 8,
      backgroundColor: "#17221c",
      borderWidth: 1,
      borderColor: "rgba(99, 255, 177, 0.2)",
    },
    refineSpinner: {
      marginRight: 10,
    },
    refineText: {
      flex: 1,
      color: "#c8d3cd",
      fontSize: isTV ? 18 : isMobile ? 12 : 14,
      lineHeight: isTV ? 24 : isMobile ? 17 : 19,
    },
    refineRetryButton: {
      marginLeft: 12,
      minHeight: isTV ? minTouchTarget : 36,
      paddingHorizontal: 14,
      borderRadius: 6,
      borderWidth: 2,
      borderColor: "transparent",
      justifyContent: "center",
      alignItems: "center",
      backgroundColor: "rgba(255, 255, 255, 0.08)",
    },
    refineRetryButtonFocused: {
      borderColor: Colors.dark.primary,
      backgroundColor: "#202b25",
    },
    refineRetryButtonPressed: {
      opacity: 0.86,
    },
    refineRetryText: {
      color: "#ffffff",
      fontSize: isTV ? 18 : 13,
      fontWeight: "600",
    },
    resultsFlex: {
      flex: 1,
    },
    resultsContent: {
      paddingHorizontal: horizontalPadding,
      paddingBottom: spacing * 2,
    },
    summaryRow: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      marginBottom: isTV ? spacing * 1.5 : spacing,
    },
    summaryTitle: {
      flex: 1,
      color: "white",
      fontSize: isTV ? 22 : isMobile ? 14 : 16,
      fontWeight: "600",
      marginRight: spacing,
    },
    summaryMeta: {
      color: "#9a9da3",
      fontSize: isTV ? 18 : isMobile ? 12 : 14,
    },
    row: {
      flexDirection: "row",
      alignItems: "flex-start",
    },
    loadMoreRow: {
      alignItems: "center",
      marginTop: spacing / 2,
      marginBottom: spacing,
    },
    loadMoreButton: {
      minWidth: isTV ? 220 : 160,
      minHeight: isTV ? minTouchTarget : 44,
      paddingHorizontal: 20,
      borderRadius: 8,
      borderWidth: 2,
      borderColor: "transparent",
      backgroundColor: "#1c1d21",
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
    },
    loadMoreButtonFocused: {
      borderColor: Colors.dark.primary,
      backgroundColor: "#202b25",
    },
    loadMoreButtonPressed: {
      opacity: 0.86,
    },
    loadMoreButtonText: {
      color: "#ffffff",
      fontSize: isTV ? 18 : 14,
      fontWeight: "600",
      marginRight: 8,
    },
    stateContainer: {
      flex: 1,
      paddingHorizontal: spacing * 2,
      paddingBottom: isTV ? 80 : 40,
    },
    errorText: {
      color: "#ff8a8a",
      fontSize: isMobile ? 14 : 16,
      textAlign: "center",
      marginBottom: spacing,
    },
    emptyText: {
      color: "#9a9da3",
      fontSize: isMobile ? 14 : 16,
      textAlign: "center",
    },
    retryButton: {
      minWidth: 128,
      borderRadius: 8,
      backgroundColor: Colors.dark.primary,
    },
    retryButtonText: {
      color: "#04130b",
      fontSize: 16,
      fontWeight: "700",
      marginLeft: 8,
    },
  });
