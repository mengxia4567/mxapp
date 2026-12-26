import React from "react";
import { FlatList, Modal, Pressable, StyleSheet, Text, View } from "react-native";
import { X } from "lucide-react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { StyledButton } from "./StyledButton";
import usePlayerStore from "@/stores/playerStore";
import { useResponsiveLayout } from "@/hooks/useResponsiveLayout";

interface SpeedOption {
  rate: number;
  label: string;
}

const SPEED_OPTIONS: SpeedOption[] = [
  { rate: 0.5, label: "0.5x" },
  { rate: 0.75, label: "0.75x" },
  { rate: 1.0, label: "1x" },
  { rate: 1.25, label: "1.25x" },
  { rate: 1.5, label: "1.5x" },
  { rate: 1.75, label: "1.75x" },
  { rate: 2.0, label: "2x" },
];

export const SpeedSelectionModal: React.FC = () => {
  const { showSpeedModal, setShowSpeedModal, playbackRate, setPlaybackRate } = usePlayerStore();
  const { deviceType, screenWidth, screenHeight } = useResponsiveLayout();
  const insets = useSafeAreaInsets();

  const isMobile = deviceType === "mobile";
  const panelWidth = isMobile ? screenWidth : Math.min(screenWidth, 620);
  const panelMaxHeight = isMobile
    ? Math.min(screenHeight * 0.86, 680)
    : Math.min(screenHeight * 0.9, 760);
  const horizontalPadding = isMobile ? 16 : 20;
  const columns = isMobile ? 2 : 3;
  const columnGap = isMobile ? 10 : 12;
  const contentWidth = Math.max(0, panelWidth - horizontalPadding * 2);
  const itemWidth = Math.max(0, Math.floor((contentWidth - columnGap * (columns - 1)) / columns));
  const currentRateLabel =
    SPEED_OPTIONS.find((option) => Math.abs(option.rate - playbackRate) < 0.001)?.label ??
    `${playbackRate}x`;

  const onSelectSpeed = (rate: number) => {
    setPlaybackRate(rate);
    setShowSpeedModal(false);
  };

  const onClose = () => {
    setShowSpeedModal(false);
  };

  return (
    <Modal visible={showSpeedModal} transparent animationType="slide" onRequestClose={onClose}>
      <View style={[styles.backdrop, isMobile ? styles.backdropMobile : styles.backdropSide]}>
        <Pressable
          style={() => StyleSheet.absoluteFill}
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel="关闭倍速选择"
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
              <Text style={styles.modalTitle}>播放速度</Text>
              <Text style={styles.modalSubtitle}>当前 {currentRateLabel}</Text>
            </View>
            <StyledButton
              onPress={onClose}
              accessibilityLabel="关闭倍速选择"
              style={styles.closeButtonOuter}
              buttonStyle={styles.closeButton}
              variant="ghost"
            >
              <X size={22} color="#ffffff" />
            </StyledButton>
          </View>

          <FlatList
            key={`speed-columns-${columns}`}
            style={styles.list}
            data={SPEED_OPTIONS}
            numColumns={columns}
            columnWrapperStyle={{ gap: columnGap }}
            contentContainerStyle={styles.speedList}
            keyExtractor={(item) => `speed-${item.rate}`}
            renderItem={({ item }) => {
              const isCurrentSpeed = Math.abs(playbackRate - item.rate) < 0.001;
              return (
                <StyledButton
                  text={item.label}
                  onPress={() => onSelectSpeed(item.rate)}
                  isSelected={isCurrentSpeed}
                  hasTVPreferredFocus={isCurrentSpeed}
                  accessibilityLabel={`${item.label} 倍速${isCurrentSpeed ? "，当前" : ""}`}
                  style={[styles.speedItem, { width: itemWidth, marginBottom: columnGap }]}
                  buttonStyle={[
                    styles.speedButton,
                    isMobile && styles.speedButtonMobile,
                  ]}
                  textStyle={[styles.speedItemText, isMobile && styles.speedItemTextMobile]}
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
  list: {
    flexGrow: 0,
    flexShrink: 1,
  },
  speedList: {
    paddingBottom: 4,
  },
  speedItem: {
    alignItems: "stretch",
  },
  speedButton: {
    minHeight: 52,
    paddingHorizontal: 10,
    paddingVertical: 12,
    borderRadius: 10,
    justifyContent: "center",
  },
  speedButtonMobile: {
    minHeight: 60,
    paddingVertical: 16,
  },
  speedItemText: {
    fontSize: 16,
    fontWeight: "600",
  },
  speedItemTextMobile: {
    fontSize: 17,
  },
});
