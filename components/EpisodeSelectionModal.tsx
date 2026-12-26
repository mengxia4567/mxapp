import React, { useEffect, useState } from "react";
import { FlatList, Modal, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { X } from "lucide-react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { StyledButton } from "./StyledButton";
import usePlayerStore from "@/stores/playerStore";
import { useResponsiveLayout } from "@/hooks/useResponsiveLayout";

interface EpisodeSelectionModalProps {}

const EPISODE_GROUP_SIZE = 30;

export const EpisodeSelectionModal: React.FC<EpisodeSelectionModalProps> = () => {
  const { showEpisodeModal, episodes, currentEpisodeIndex, playEpisode, setShowEpisodeModal } =
    usePlayerStore();
  const { deviceType, screenWidth, screenHeight } = useResponsiveLayout();
  const insets = useSafeAreaInsets();

  const isMobile = deviceType === "mobile";
  const panelWidth = isMobile ? screenWidth : Math.min(screenWidth, 620);
  const panelMaxHeight = isMobile
    ? Math.min(screenHeight * 0.86, 680)
    : Math.min(screenHeight * 0.9, 760);
  const horizontalPadding = isMobile ? 16 : 20;
  const episodeColumns = isMobile ? 4 : 5;
  const episodeGap = isMobile ? 8 : 10;
  const contentWidth = Math.max(0, panelWidth - horizontalPadding * 2);
  const episodeItemWidth = Math.max(
    0,
    Math.floor((contentWidth - episodeGap * (episodeColumns - 1)) / episodeColumns),
  );

  const groupCount = Math.max(1, Math.ceil(episodes.length / EPISODE_GROUP_SIZE));
  const currentGroup = Math.max(
    0,
    Math.min(groupCount - 1, Math.floor(Math.max(0, currentEpisodeIndex) / EPISODE_GROUP_SIZE)),
  );
  const [selectedEpisodeGroup, setSelectedEpisodeGroup] = useState(currentGroup);

  useEffect(() => {
    if (showEpisodeModal) {
      setSelectedEpisodeGroup(currentGroup);
    } else {
      setSelectedEpisodeGroup((previous) => Math.max(0, Math.min(previous, groupCount - 1)));
    }
  }, [showEpisodeModal, currentGroup, groupCount, episodes.length]);

  const safeSelectedGroup = Math.max(0, Math.min(selectedEpisodeGroup, groupCount - 1));
  const groupStart = safeSelectedGroup * EPISODE_GROUP_SIZE;
  const visibleEpisodes = episodes.slice(groupStart, groupStart + EPISODE_GROUP_SIZE);

  const onSelectEpisode = (index: number) => {
    playEpisode(index);
    setShowEpisodeModal(false);
  };

  const onClose = () => {
    setShowEpisodeModal(false);
  };

  return (
    <Modal visible={showEpisodeModal} transparent animationType="slide" onRequestClose={onClose}>
      <View style={[styles.backdrop, isMobile ? styles.backdropMobile : styles.backdropSide]}>
        <Pressable
          style={() => StyleSheet.absoluteFill}
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel="关闭选集"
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
              <Text style={styles.modalTitle}>选择剧集</Text>
              <Text style={styles.modalSubtitle}>
                {episodes.length > 0 ? `共 ${episodes.length} 集` : "暂无可选剧集"}
              </Text>
            </View>
            <StyledButton
              onPress={onClose}
              accessibilityLabel="关闭选集"
              style={styles.closeButtonOuter}
              buttonStyle={styles.closeButton}
              variant="ghost"
            >
              <X size={22} color="#ffffff" />
            </StyledButton>
          </View>

          {episodes.length > EPISODE_GROUP_SIZE ? (
            <View style={styles.groupContainer}>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.groupList}
              >
                {Array.from({ length: groupCount }, (_, groupIndex) => (
                  <StyledButton
                    key={groupIndex}
                    text={`${groupIndex * EPISODE_GROUP_SIZE + 1}-${Math.min(
                      (groupIndex + 1) * EPISODE_GROUP_SIZE,
                      episodes.length,
                    )}`}
                    onPress={() => setSelectedEpisodeGroup(groupIndex)}
                    isSelected={safeSelectedGroup === groupIndex}
                    accessibilityLabel={`第 ${groupIndex * EPISODE_GROUP_SIZE + 1} 至 ${Math.min(
                      (groupIndex + 1) * EPISODE_GROUP_SIZE,
                      episodes.length,
                    )} 集`}
                    style={styles.groupButtonOuter}
                    buttonStyle={styles.groupButton}
                    textStyle={styles.groupButtonText}
                  />
                ))}
              </ScrollView>
            </View>
          ) : null}

          <FlatList
            key={`episode-columns-${episodeColumns}`}
            style={styles.list}
            data={visibleEpisodes}
            numColumns={episodeColumns}
            columnWrapperStyle={{ gap: episodeGap }}
            contentContainerStyle={styles.episodeList}
            keyExtractor={(item, index) => `${groupStart + index}-${item.url}`}
            ListEmptyComponent={<Text style={styles.emptyText}>暂无可选剧集</Text>}
            renderItem={({ item, index }) => {
              const absoluteIndex = groupStart + index;
              const isCurrentEpisode = currentEpisodeIndex === absoluteIndex;
              return (
                <StyledButton
                  text={item.title || `第 ${absoluteIndex + 1} 集`}
                  onPress={() => onSelectEpisode(absoluteIndex)}
                  isSelected={isCurrentEpisode}
                  hasTVPreferredFocus={isCurrentEpisode}
                  accessibilityLabel={`第 ${absoluteIndex + 1} 集${isCurrentEpisode ? "，当前播放" : ""}`}
                  style={[styles.episodeItem, { width: episodeItemWidth, marginBottom: episodeGap }]}
                  buttonStyle={[styles.episodeButton, isMobile && styles.episodeButtonMobile]}
                  textStyle={[styles.episodeItemText, isMobile && styles.episodeItemTextMobile]}
                />
              );
            }}
          />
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
  groupContainer: {
    marginBottom: 12,
  },
  groupList: {
    gap: 8,
    paddingHorizontal: 2,
  },
  groupButtonOuter: {
    borderRadius: 8,
  },
  groupButton: {
    minHeight: 44,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 8,
  },
  groupButtonText: {
    fontSize: 13,
    fontWeight: "600",
  },
  list: {
    flexGrow: 0,
    flexShrink: 1,
  },
  episodeList: {
    paddingBottom: 4,
  },
  episodeItem: {
    alignItems: "stretch",
  },
  episodeButton: {
    minHeight: 48,
    paddingHorizontal: 4,
    paddingVertical: 8,
    borderRadius: 8,
    justifyContent: "center",
  },
  episodeButtonMobile: {
    minHeight: 56,
    paddingVertical: 13,
  },
  episodeItemText: {
    fontSize: 14,
    fontWeight: "600",
  },
  episodeItemTextMobile: {
    fontSize: 15,
  },
  emptyText: {
    color: "#9aa1a8",
    fontSize: 14,
    textAlign: "center",
    paddingVertical: 24,
  },
});
