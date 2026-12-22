import React, { useCallback } from "react";
import { StyleSheet, Switch, View } from "react-native";
import { ThemedText } from "@/components/ThemedText";
import { Colors } from "@/constants/Colors";
import { useSettingsStore } from "@/stores/settingsStore";
import { SettingsSection } from "./SettingsSection";

interface PlaybackSectionProps {
  onChanged: () => void;
  onFocus?: () => void;
  onBlur?: () => void;
}

export const PlaybackSection: React.FC<PlaybackSectionProps> = ({
  onChanged,
  onFocus,
  onBlur,
}) => {
  const { backgroundPlaybackEnabled, setBackgroundPlaybackEnabled } = useSettingsStore();
  const enabled = Boolean(backgroundPlaybackEnabled);

  const handleToggle = useCallback(() => {
    setBackgroundPlaybackEnabled(!enabled);
    onChanged();
  }, [enabled, onChanged, setBackgroundPlaybackEnabled]);

  return (
    <SettingsSection focusable onFocus={onFocus} onBlur={onBlur} onPress={handleToggle}>
      <View style={styles.settingItem}>
        <View style={styles.settingInfo}>
          <ThemedText style={styles.settingName}>后台播放声音</ThemedText>
          <ThemedText style={styles.settingDescription}>
            切到桌面或熄屏后继续播放音频，通知栏可控制
          </ThemedText>
        </View>
        <Switch
          value={enabled}
          onValueChange={() => {}}
          trackColor={{ false: "#767577", true: Colors.dark.primary }}
          thumbColor={enabled ? "#ffffff" : "#f4f3f4"}
          pointerEvents="none"
          focusable={false}
          accessibilityRole="switch"
          accessibilityState={{ checked: enabled }}
        />
      </View>
    </SettingsSection>
  );
};

PlaybackSection.displayName = "PlaybackSection";

const styles = StyleSheet.create({
  settingItem: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  settingInfo: {
    flex: 1,
    marginRight: 16,
  },
  settingName: {
    fontSize: 16,
    fontWeight: "bold",
    marginBottom: 4,
  },
  settingDescription: {
    fontSize: 13,
    color: "#9aa0a6",
    lineHeight: 19,
  },
});
