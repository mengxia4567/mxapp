import React from "react";
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { Check, X } from "lucide-react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { StyledButton } from "./StyledButton";
import useDetailStore from "@/stores/detailStore";
import usePlayerStore from "@/stores/playerStore";
import { useResponsiveLayout } from "@/hooks/useResponsiveLayout";
import Logger from "@/utils/Logger";
import Toast from "react-native-toast-message";

const logger = Logger.withTag("SourceSelectionModal");

export const SourceSelectionModal: React.FC = () => {
  const {
    showSourceModal,
    setShowSourceModal,
    loadVideo,
    currentEpisodeIndex,
    status,
    vodPath,
  } = usePlayerStore();
  const { searchResults, detail, setDetail } = useDetailStore();
  const { deviceType, screenWidth, screenHeight } = useResponsiveLayout();
  const insets = useSafeAreaInsets();

  const isMobile = deviceType === "mobile";
  const isTV = deviceType === "tv";
  const panelWidth = isMobile ? screenWidth : Math.min(screenWidth, isTV ? 720 : 620);
  const panelMaxHeight = isMobile
    ? Math.min(screenHeight * 0.86, 680)
    : Math.min(screenHeight * 0.9, 760);
  const horizontalPadding = isMobile ? 16 : 20;
  const sheetHorizontalBorder = isMobile ? 2 : 1;
  const itemWidth = Math.max(
    0,
    panelWidth - horizontalPadding * 2 - sheetHorizontalBorder,
  );
  const listMaxHeight = Math.max(180, panelMaxHeight - 96);

  const onSelectSource = (index: number) => {
    const newDetail = searchResults[index];
    if (!newDetail) return;
    logger.debug("onSelectSource", index, newDetail.source, detail?.source);
    if (newDetail.source !== detail?.source) {
      const episodeCount = Array.isArray(newDetail.episodes) ? newDetail.episodes.length : 0;
      if (episodeCount === 0) {
        Toast.show({
          type: "error",
          text1: "无法切换播放源",
          text2: "该播放源暂无可用剧集",
        });
        setShowSourceModal(false);
        return;
      }

      const requestedIndex = currentEpisodeIndex >= 0 ? currentEpisodeIndex : 0;
      const clampedIndex = Math.min(requestedIndex, episodeCount - 1);
      if (currentEpisodeIndex >= 0 && clampedIndex !== currentEpisodeIndex) {
        Toast.show({
          type: "info",
          text1: "已切换播放源",
          text2: `新源共 ${episodeCount} 集，已从第 ${currentEpisodeIndex + 1} 集切到第 ${clampedIndex + 1} 集`,
        });
      }

      setDetail(newDetail);

      const currentPosition = status?.isLoaded ? status.positionMillis : undefined;
      loadVideo({
        source: newDetail.source,
        id: newDetail.id.toString(),
        episodeIndex: clampedIndex,
        title: newDetail.title,
        position: currentPosition,
      });
    }
    setShowSourceModal(false);
  };

  const onClose = () => {
    setShowSourceModal(false);
  };

  return (
    <Modal visible={showSourceModal} transparent animationType="slide" onRequestClose={onClose}>
      <View style={[styles.backdrop, isMobile ? styles.backdropMobile : styles.backdropSide]}>
        <Pressable
          style={() => StyleSheet.absoluteFill}
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel="关闭换源"
        />

        <View
          style={[
            styles.sheet,
            isMobile ? styles.sheetMobile : styles.sheetSide,
            {
              width: panelWidth,
              maxHeight: panelMaxHeight,
              paddingHorizontal: horizontalPadding,
              paddingBottom: isMobile ? Math.max(insets.bottom, 16) : 20,
            },
          ]}
        >
          <View style={styles.header}>
            <View style={styles.headerText}>
              <Text style={styles.modalTitle}>选择播放源</Text>
              <Text style={styles.modalSubtitle} numberOfLines={1}>
                {detail
                  ? `当前：${detail.source_name} · ${vodPath === "proxy" ? "代理" : "直连"}`
                  : `共 ${searchResults.length} 个播放源`}
              </Text>
            </View>
            <StyledButton
              onPress={onClose}
              accessibilityLabel="关闭换源"
              style={styles.closeButtonOuter}
              buttonStyle={styles.closeButton}
              variant="ghost"
            >
              <X size={22} color="#ffffff" />
            </StyledButton>
          </View>

          <ScrollView
            style={[styles.list, { maxHeight: listMaxHeight }]}
            contentContainerStyle={styles.sourceList}
            showsVerticalScrollIndicator={!isTV}
          >
            {searchResults.length === 0 ? (
              <Text style={styles.emptyText}>暂无可选播放源</Text>
            ) : (
              searchResults.map((item, index) => {
                const isCurrentSource = detail?.source === item.source;
                const episodeCount = Array.isArray(item.episodes) ? item.episodes.length : 0;
                const path = isCurrentSource ? vodPath : item.path;
                const pathLabel =
                  path === "direct" ? "直连" : path === "proxy" ? "代理" : "自动线路";
                const meta = [
                  item.resolution || "清晰度未知",
                  episodeCount > 0 ? `${episodeCount} 集` : "暂无剧集",
                  pathLabel,
                ].join(" · ");

                return (
                  <StyledButton
                    key={`source-${item.source}-${index}`}
                    onPress={() => onSelectSource(index)}
                    isSelected={isCurrentSource}
                    hasTVPreferredFocus={isCurrentSource}
                    focusScale={1}
                    accessibilityLabel={`${item.source_name}，${meta}${isCurrentSource ? "，当前播放源" : ""}`}
                    style={[styles.sourceItem, { width: itemWidth }]}
                    buttonStyle={[
                      styles.sourceButton,
                      isMobile && styles.sourceButtonMobile,
                    ]}
                  >
                    <View style={styles.sourceItemInner}>
                      <View style={styles.sourceHeader}>
                        <Text
                          style={[
                            styles.sourceName,
                            isMobile && styles.sourceNameMobile,
                            isTV && styles.sourceNameTV,
                            isCurrentSource && styles.selectedText,
                          ]}
                          numberOfLines={1}
                        >
                          {item.source_name}
                        </Text>
                        {isCurrentSource ? (
                          <View style={styles.currentBadge}>
                            <Check size={14} color="#04130b" strokeWidth={3} />
                            <Text style={styles.currentBadgeText}>当前</Text>
                          </View>
                        ) : null}
                      </View>
                      <Text
                        style={[styles.sourceMeta, isCurrentSource && styles.selectedMetaText]}
                        numberOfLines={2}
                      >
                        {meta}
                      </Text>
                    </View>
                  </StyledButton>
                );
              })
            )}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: "rgba(0, 0, 0, 0.58)",
  },
  backdropMobile: {
    justifyContent: "flex-end",
  },
  backdropSide: {
    justifyContent: "center",
    alignItems: "flex-end",
  },
  sheet: {
    backgroundColor: "#15191c",
    borderColor: "#2b3338",
    borderWidth: 1,
    paddingTop: 16,
    overflow: "hidden",
  },
  sheetMobile: {
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    borderBottomWidth: 0,
  },
  sheetSide: {
    borderTopLeftRadius: 16,
    borderBottomLeftRadius: 16,
    borderRightWidth: 0,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 14,
  },
  headerText: {
    flex: 1,
    minWidth: 0,
  },
  modalTitle: {
    color: "#ffffff",
    fontSize: 19,
    fontWeight: "700",
  },
  modalSubtitle: {
    color: "#aab2ba",
    fontSize: 12,
    marginTop: 3,
  },
  closeButtonOuter: {
    width: 44,
    height: 44,
    marginLeft: 12,
  },
  closeButton: {
    width: 44,
    height: 44,
    minWidth: 44,
    minHeight: 44,
    paddingHorizontal: 0,
    paddingVertical: 0,
    borderRadius: 12,
  },
  list: {
    flexGrow: 0,
    flexShrink: 1,
  },
  sourceList: {
    paddingBottom: 4,
  },
  sourceItem: {
    alignSelf: "stretch",
    marginBottom: 10,
  },
  sourceButton: {
    width: "100%",
    minHeight: 62,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 10,
    alignItems: "stretch",
    justifyContent: "center",
  },
  sourceButtonMobile: {
    minHeight: 64,
  },
  sourceItemInner: {
    width: "100%",
    minWidth: 0,
  },
  sourceHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    minWidth: 0,
  },
  sourceName: {
    flex: 1,
    minWidth: 0,
    color: "#ffffff",
    fontSize: 15,
    fontWeight: "600",
  },
  sourceNameMobile: {
    fontSize: 16,
  },
  sourceNameTV: {
    fontSize: 18,
  },
  sourceMeta: {
    color: "#b8c0c8",
    fontSize: 13,
    lineHeight: 18,
    marginTop: 5,
  },
  selectedText: {
    color: "#04130b",
  },
  selectedMetaText: {
    color: "#0b2b1b",
  },
  currentBadge: {
    flexDirection: "row",
    alignItems: "center",
    flexShrink: 0,
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    backgroundColor: "rgba(4, 19, 11, 0.16)",
  },
  currentBadgeText: {
    color: "#04130b",
    fontSize: 12,
    fontWeight: "700",
  },
  emptyText: {
    color: "#9aa1a8",
    fontSize: 14,
    textAlign: "center",
    paddingVertical: 24,
  },
});
