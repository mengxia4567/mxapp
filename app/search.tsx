import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Alert,
  Keyboard,
  ScrollView,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { usePathname, useRouter } from "expo-router";
import { QrCode, RefreshCw, Search } from "lucide-react-native";
import { ThemedView } from "@/components/ThemedView";
import { ThemedText } from "@/components/ThemedText";
import SearchGroupCard from "@/components/SearchGroupCard";
import { PosterGridSkeleton } from "@/components/LoadingSkeleton";
import { api } from "@/services/api";
import { StyledButton } from "@/components/StyledButton";
import { useRemoteControlStore } from "@/stores/remoteControlStore";
import { RemoteControlModal } from "@/components/RemoteControlModal";
import { useSettingsStore } from "@/stores/settingsStore";
import { Colors } from "@/constants/Colors";
import { getTvGridMetrics, useResponsiveLayout } from "@/hooks/useResponsiveLayout";
import { getCommonResponsiveStyles } from "@/utils/ResponsiveStyles";
import ResponsiveNavigation from "@/components/navigation/ResponsiveNavigation";
import ResponsiveHeader from "@/components/navigation/ResponsiveHeader";
import { DeviceUtils } from "@/utils/DeviceUtils";
import { useBackToHome } from "@/hooks/useBackToHome";
import Logger from "@/utils/Logger";
import { navigateTopLevel } from "@/utils/topLevelNav";
import { groupSearchResults, MediaGroup } from "@/utils/groupSearchResults";
import useDetailStore from "@/stores/detailStore";
import { primeSourcePrefs } from "@/services/sourcePrefs";

const logger = Logger.withTag("SearchScreen");

export default function SearchScreen() {
  const [keyword, setKeyword] = useState("");
  const [groups, setGroups] = useState<MediaGroup[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastSubmittedTerm, setLastSubmittedTerm] = useState("");
  const [isInputFocused, setIsInputFocused] = useState(false);
  const textInputRef = useRef<TextInput>(null);
  const firstCardRef = useRef<View>(null);
  const requestIdRef = useRef(0);
  const lastSubmittedTermRef = useRef("");
  const mountedRef = useRef(true);

  const { showModal: showRemoteModal, lastMessage, targetPage, clearMessage } = useRemoteControlStore();
  const { remoteInputEnabled } = useSettingsStore();
  const router = useRouter();
  const pathname = usePathname();

  // 返回键：回首页，而不是直接退出应用（搜索页是顶层导航栈底）
  useBackToHome();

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

  const handleSearch = async (searchText?: string) => {
    const term = (typeof searchText === "string" ? searchText : keyword).trim();
    if (!term) {
      requestIdRef.current += 1;
      lastSubmittedTermRef.current = "";
      setLastSubmittedTerm("");
      setLoading(false);
      setError(null);
      setGroups([]);
      Keyboard.dismiss();
      return;
    }

    lastSubmittedTermRef.current = term;
    setLastSubmittedTerm(term);
    const requestId = ++requestIdRef.current;
    Keyboard.dismiss();
    setLoading(true);
    setError(null);
    setGroups([]);

    try {
      const response = await api.searchVideos(term);
      if (!mountedRef.current || requestId !== requestIdRef.current) return;
      const nextGroups = groupSearchResults(response.results || []);
      if (nextGroups.length > 0) {
        setGroups(nextGroups);
      } else {
        setError("没有找到相关内容");
      }
    } catch (err) {
      if (!mountedRef.current || requestId !== requestIdRef.current) return;
      setError("搜索失败，请稍后重试。");
      logger.info("Search failed:", err);
    } finally {
      if (mountedRef.current && requestId === requestIdRef.current) {
        setLoading(false);
      }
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

  // 结果到达后把 TV 焦点落到第一张聚合卡片上。
  useEffect(() => {
    if (!isTV || groups.length === 0) return;

    let timer: ReturnType<typeof setTimeout> | null = null;
    const raf = requestAnimationFrame(() => {
      firstCardRef.current?.focus();
      timer = setTimeout(() => {
        firstCardRef.current?.focus();
      }, 120);
    });
    return () => {
      cancelAnimationFrame(raf);
      if (timer) clearTimeout(timer);
    };
  }, [isTV, groups]);

  const rows = useMemo(() => {
    const next: MediaGroup[][] = [];
    for (let i = 0; i < groups.length; i += columns) {
      next.push(groups.slice(i, i + columns));
    }
    return next;
  }, [groups, columns]);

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
                    hasTVPreferredFocus={isTV && index === 0}
                    onPress={openGroup}
                  />
                </View>
              );
            })}
          </View>
        ))}
      </ScrollView>
    );
  };

  const content = (
    <ThemedView style={[commonStyles.container, dynamicStyles.container]}>
      <View style={dynamicStyles.searchContainer}>
        {isTV ? (
          <View
            style={[
              dynamicStyles.inputContainer,
              dynamicStyles.tvInputContainer,
              isInputFocused && dynamicStyles.inputContainerFocused,
            ]}
          >
            <Search
              size={24}
              color={isInputFocused ? Colors.dark.primary : "#8b8f95"}
              style={dynamicStyles.inputIcon}
            />
            {inputElement}
          </View>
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
          onPress={() => void handleSearch()}
          accessibilityLabel="搜索"
        >
          <Search size={isTV ? 26 : 20} color="white" />
        </StyledButton>
        {deviceType !== "mobile" && (
          <StyledButton style={dynamicStyles.qrButton} onPress={handleQrPress} accessibilityLabel="手机扫码输入">
            <QrCode size={isTV ? 26 : 20} color="white" />
          </StyledButton>
        )}
      </View>

      {renderResults()}
      <RemoteControlModal />
    </ThemedView>
  );

  if (deviceType === "tv") {
    return content;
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
    qrButton: {
      width: isTV ? 64 : isMobile ? minTouchTarget : 50,
      height: isTV ? 64 : isMobile ? minTouchTarget : 50,
      justifyContent: "center",
      alignItems: "center",
      borderRadius: 8,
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
