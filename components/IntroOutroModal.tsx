import React from "react";
import {
  Modal,
  StyleSheet,
  Switch,
  Text,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { StyledButton } from "./StyledButton";
import usePlayerStore from "@/stores/playerStore";

const formatTime = (milliseconds?: number) => {
  if (milliseconds == null || !Number.isFinite(milliseconds) || milliseconds < 0) return "00:00";
  const totalSeconds = Math.floor(milliseconds / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
};

export default function IntroOutroModal() {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const {
    showIntroOutroModal,
    setShowIntroOutroModal,
    status,
    introEndTime,
    outroStartTime,
    autoSkipIntro,
    autoSkipOutro,
    setIntroEndTimeAt,
    setOutroStartTimeAt,
    setAutoSkipIntro,
    setAutoSkipOutro,
  } = usePlayerStore();

  const loaded = !!status?.isLoaded;
  const duration = loaded ? status.durationMillis || 0 : 0;
  const position = loaded ? status.positionMillis || 0 : 0;
  const canSetPosition = loaded && duration > 0 && position > 0 && position < duration;
  const outroStartPosition =
    outroStartTime != null && duration > 0 ? Math.max(0, duration - outroStartTime) : undefined;

  const onClose = () => {
    setShowIntroOutroModal(false);
  };

  return (
    <Modal
      visible={showIntroOutroModal}
      transparent
      animationType="slide"
      onRequestClose={onClose}
    >
      <View style={styles.backdrop}>
        <TouchableOpacity
          style={StyleSheet.absoluteFill}
          activeOpacity={1}
          onPress={onClose}
          accessibilityLabel="关闭片头片尾设置"
        />
        <View
          style={[
            styles.sheet,
            {
              width: Math.min(width, 520),
              paddingBottom: Math.max(insets.bottom, 16),
            },
          ]}
        >
          <View style={styles.header}>
            <Text style={styles.title}>片头片尾</Text>
            <Text style={styles.positionText}>
              {duration > 0
                ? `当前位置 ${formatTime(position)} / ${formatTime(duration)}`
                : `当前位置 ${formatTime(position)}`}
            </Text>
          </View>

          <View style={styles.settingBlock}>
            <View style={styles.settingHeader}>
              <Text style={styles.settingLabel}>片头结束</Text>
              <Text style={styles.settingValue}>
                {introEndTime != null ? formatTime(introEndTime) : "未设置"}
              </Text>
            </View>
            <View style={styles.actionRow}>
              <StyledButton
                text="以当前位置为片头结束"
                onPress={() => {
                  setIntroEndTimeAt(position);
                }}
                disabled={!canSetPosition}
                style={[styles.primaryAction, !canSetPosition && styles.disabled]}
                textStyle={styles.actionText}
              />
              <StyledButton
                text="清除"
                onPress={() => {
                  setIntroEndTimeAt(null);
                }}
                disabled={introEndTime == null}
                style={[styles.clearAction, introEndTime == null && styles.disabled]}
                textStyle={styles.actionText}
              />
            </View>
          </View>

          <View style={styles.settingBlock}>
            <View style={styles.settingHeader}>
              <Text style={styles.settingLabel}>片尾开始</Text>
              <Text style={styles.settingValue}>
                {outroStartTime != null
                  ? formatTime(outroStartPosition ?? outroStartTime)
                  : "未设置"}
              </Text>
            </View>
            <View style={styles.actionRow}>
              <StyledButton
                text="以当前位置为片尾开始"
                onPress={() => {
                  setOutroStartTimeAt(position);
                }}
                disabled={!canSetPosition}
                style={[styles.primaryAction, !canSetPosition && styles.disabled]}
                textStyle={styles.actionText}
              />
              <StyledButton
                text="清除"
                onPress={() => {
                  setOutroStartTimeAt(null);
                }}
                disabled={outroStartTime == null}
                style={[styles.clearAction, outroStartTime == null && styles.disabled]}
                textStyle={styles.actionText}
              />
            </View>
          </View>

          <View style={styles.switchRow}>
            <Text style={styles.switchLabel}>自动跳过片头</Text>
            <Switch
              value={autoSkipIntro}
              onValueChange={setAutoSkipIntro}
              trackColor={{ false: "#3a3f44", true: "#1d7a4b" }}
              thumbColor={autoSkipIntro ? "#ffffff" : "#d5d8dc"}
              ios_backgroundColor="#3a3f44"
              accessibilityLabel="自动跳过片头"
            />
          </View>

          <View style={styles.switchRow}>
            <Text style={styles.switchLabel}>自动跳过片尾</Text>
            <Switch
              value={autoSkipOutro}
              onValueChange={setAutoSkipOutro}
              trackColor={{ false: "#3a3f44", true: "#1d7a4b" }}
              thumbColor={autoSkipOutro ? "#ffffff" : "#d5d8dc"}
              ios_backgroundColor="#3a3f44"
              accessibilityLabel="自动跳过片尾"
            />
          </View>

          <StyledButton
            text="完成"
            onPress={onClose}
            style={styles.doneButton}
            textStyle={styles.doneText}
          />
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: "flex-end",
    alignItems: "center",
    backgroundColor: "rgba(0, 0, 0, 0.55)",
  },
  sheet: {
    maxHeight: "85%",
    backgroundColor: "#15191c",
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    paddingHorizontal: 18,
    paddingTop: 18,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 18,
  },
  title: {
    color: "#ffffff",
    fontSize: 18,
    fontWeight: "700",
  },
  positionText: {
    color: "#9aa1a8",
    fontSize: 12,
  },
  settingBlock: {
    marginBottom: 16,
  },
  settingHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 8,
  },
  settingLabel: {
    color: "#e8eaed",
    fontSize: 14,
    fontWeight: "600",
  },
  settingValue: {
    color: "#00bb5e",
    fontSize: 14,
    fontWeight: "700",
  },
  actionRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  primaryAction: {
    flex: 1,
    minHeight: 40,
    backgroundColor: "#242a2f",
  },
  clearAction: {
    minWidth: 68,
    minHeight: 40,
    backgroundColor: "#242a2f",
  },
  disabled: {
    opacity: 0.4,
  },
  actionText: {
    fontSize: 13,
  },
  switchRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: "#2c3339",
  },
  switchLabel: {
    color: "#e8eaed",
    fontSize: 14,
    fontWeight: "500",
  },
  doneButton: {
    marginTop: 14,
    minHeight: 46,
    backgroundColor: "#00bb5e",
  },
  doneText: {
    color: "#04130b",
    fontSize: 15,
    fontWeight: "700",
  },
});
