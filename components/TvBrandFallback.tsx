/**
 * TvBrandFallback — 电视端照片墙准备 / 无照片回退画面
 *
 * 只显示文字品牌、准备状态与跳过提示，不使用熊猫造型或 splash 图标。
 */
import React, { useEffect, useRef } from "react";
import {
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";

const BG = "#0B0B0C";
const CREAM = "#F4EFE6";

interface Props {
  onSkip?: () => void;
  /** 无照片/未登录兜底时自动进入首页，避免停在启动画面等待用户按键。 */
  onContinue?: () => void;
  statusText?: string;
}

export default function TvBrandFallback({
  onSkip,
  onContinue,
  statusText = "正在准备照片…",
}: Props) {
  const onContinueRef = useRef(onContinue);
  onContinueRef.current = onContinue;
  const shouldContinue = Boolean(onContinue);

  useEffect(() => {
    if (!shouldContinue) return;
    const timer = setTimeout(() => onContinueRef.current?.(), 1300);
    return () => clearTimeout(timer);
  }, [shouldContinue]);

  return (
    <View style={[StyleSheet.absoluteFill, styles.root]}>
      <View style={styles.content} pointerEvents="none">
        <View style={styles.accent} />
        <Text style={styles.wordmark}>福宝观影</Text>
        <Text style={styles.status}>{statusText}</Text>
      </View>
      <Text style={styles.hint}>按确认键跳过</Text>
      {onSkip ? (
        <Pressable
          style={() => [StyleSheet.absoluteFill, styles.skipTarget]}
          onPress={onSkip}
          focusable
          accessibilityRole="button"
          accessibilityLabel="按确认键跳过"
          {...(Platform.isTV ? { hasTVPreferredFocus: true } : {})}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    backgroundColor: BG,
    alignItems: "center",
    justifyContent: "center",
    zIndex: 999,
    elevation: 999,
  },
  content: {
    alignItems: "center",
    justifyContent: "center",
  },
  accent: {
    width: 68,
    height: 4,
    borderRadius: 2,
    backgroundColor: "#00BB5E",
    marginBottom: 28,
  },
  wordmark: {
    color: CREAM,
    fontWeight: "700",
    fontSize: 56,
    textAlign: "center",
  },
  status: {
    marginTop: 22,
    color: CREAM,
    fontSize: 18,
    opacity: 0.55,
    textAlign: "center",
  },
  hint: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 28,
    color: CREAM,
    fontSize: 14,
    opacity: 0.35,
    textAlign: "center",
  },
  skipTarget: {
    zIndex: 2,
  },
});
