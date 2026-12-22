import React, { useState, useEffect, useCallback, useRef, forwardRef, useMemo } from "react";
import { View, Text, Image, StyleSheet, Pressable, TouchableOpacity, Alert, Animated } from "react-native";
import { useRouter } from "expo-router";
import { Star } from "lucide-react-native";
import { PlayRecordManager } from "@/services/storage";
import { API } from "@/services/api";
import { ThemedText } from "@/components/ThemedText";
import { Colors } from "@/constants/Colors";
import Logger from '@/utils/Logger';
import { useResponsiveLayout } from "@/hooks/useResponsiveLayout";

const logger = Logger.withTag('VideoCardTV');

interface VideoCardProps extends React.ComponentProps<typeof TouchableOpacity> {
  id: string;
  source: string;
  title: string;
  poster: string;
  year?: string;
  rate?: string;
  sourceName?: string;
  progress?: number; // 播放进度，0-1之间的小数
  playTime?: number; // 播放时间 in ms
  episodeIndex?: number; // 剧集索引
  totalEpisodes?: number; // 总集数
  onFocus?: () => void;
  onRecordDeleted?: () => void; // 添加回调属性
  api: API;
}

const VideoCard = forwardRef<View, VideoCardProps>(
  (
    {
      id,
      source,
      title,
      poster,
      year,
      rate,
      sourceName,
      progress,
      episodeIndex,
      onFocus,
      onRecordDeleted,
      api,
      playTime = 0,
    }: VideoCardProps,
    ref
  ) => {
    const router = useRouter();
    const [isFocused, setIsFocused] = useState(false);
    const [fadeAnim] = useState(new Animated.Value(0));

    const longPressTriggered = useRef(false);

    const scale = useRef(new Animated.Value(1)).current;

    const { cardWidth, cardHeight } = useResponsiveLayout();
    const styles = useMemo(
      () => createStyles(cardWidth, cardHeight),
      [cardWidth, cardHeight]
    );

    const handlePress = () => {
      if (longPressTriggered.current) {
        longPressTriggered.current = false;
        return;
      }
      // 如果有播放进度，直接转到播放页面
      if (progress !== undefined && episodeIndex !== undefined) {
        router.push({
          pathname: "/play",
          params: { source, id, episodeIndex: episodeIndex - 1, title, position: playTime * 1000 },
        });
      } else {
        router.push({
          pathname: "/detail",
          params: { source, q: title, ...(source && source !== "douban" && id ? { id } : {}) },
        });
      }
    };

    const handleFocus = useCallback(() => {
      setIsFocused(true);
      Animated.spring(scale, {
        toValue: 1.03,
        damping: 15,
        stiffness: 200,
        useNativeDriver: true,
      }).start();
      onFocus?.();
    }, [scale, onFocus]);

    const handleBlur = useCallback(() => {
      setIsFocused(false);
      Animated.spring(scale, {
        toValue: 1.0,
        useNativeDriver: true,
      }).start();
    }, [scale]);

    useEffect(() => {
      Animated.timing(fadeAnim, {
        toValue: 1,
        duration: 400,
        delay: Math.random() * 200, // 随机延迟创造交错效果
        useNativeDriver: true,
      }).start();
    }, [fadeAnim]);

    const handleLongPress = () => {
      // Only allow long press for items with progress (play records)
      if (progress === undefined) return;

      longPressTriggered.current = true;

      // Show confirmation dialog to delete play record
      Alert.alert("删除观看记录", `确定要删除"${title}"的观看记录吗？`, [
        {
          text: "取消",
          style: "cancel",
        },
        {
          text: "删除",
          style: "destructive",
          onPress: async () => {
            try {
              // Delete from local storage
              await PlayRecordManager.remove(source, id);

              // Call the onRecordDeleted callback
              if (onRecordDeleted) {
                onRecordDeleted();
              }
              // 如果没有回调函数，则使用导航刷新作为备选方案
              else if (router.canGoBack()) {
                router.replace("/");
              }
            } catch (error) {
              logger.info("Failed to delete play record:", error);
              Alert.alert("错误", "删除观看记录失败，请重试");
            }
          },
        },
      ]);
    };

    // 是否是继续观看的视频
    const isContinueWatching = progress !== undefined && progress > 0 && progress < 1;
    const clampedProgress = Math.max(0, Math.min(1, progress || 0));
    const progressPercent = Math.round(clampedProgress * 100);

    const metaParts: string[] = [];
    let topBadge = "";
    if (isContinueWatching) {
      metaParts.push(`已看 ${progressPercent}%`);
      if (episodeIndex !== undefined) {
        topBadge = `第${episodeIndex}集`;
        if (year) metaParts.push(year);
      } else if (year) {
        topBadge = year;
      }
    } else {
      topBadge = year || sourceName || "";
      if (year && sourceName) {
        metaParts.push(sourceName);
      }
    }
    const metaText = metaParts.join(" · ");

    return (
      <Animated.View style={[styles.wrapper, { opacity: fadeAnim }]}>
        <Pressable
          ref={ref}
          android_ripple={{ color: "transparent" }}
          onPress={handlePress}
          onLongPress={handleLongPress}
          onFocus={handleFocus}
          onBlur={handleBlur}
          style={({ pressed }) => [
            styles.pressable,
            {
              zIndex: pressed ? 999 : 1, // 确保按下时有最高优先级
            },
          ]}
          delayLongPress={1000}
        >
          <Animated.View
            style={[styles.posterViewport, { transform: [{ scale }] }]}
          >
            <View style={[styles.card, isFocused && styles.cardFocused]}>
              <Image
                source={api.getImageSource(poster)}
                style={styles.poster}
                resizeMode="cover"
              />

              {/* 进度条 */}
              {isContinueWatching && (
                <View style={styles.progressContainer}>
                  <View
                    style={[
                      styles.progressBar,
                      { width: `${clampedProgress * 100}%` },
                    ]}
                  />
                </View>
              )}

              {topBadge ? (
                <View style={styles.badgeContainer}>
                  <Text style={styles.badgeText} numberOfLines={1}>
                    {topBadge}
                  </Text>
                </View>
              ) : null}
            </View>
            {isFocused && (
              <View pointerEvents="none" style={styles.focusRing} />
            )}
          </Animated.View>
          <View style={styles.infoContainer}>
            <ThemedText style={styles.title} numberOfLines={1}>
              {title}
            </ThemedText>
            <View style={styles.infoRow}>
              <ThemedText
                style={[styles.metaText, isFocused && styles.metaTextFocused]}
                numberOfLines={1}
              >
                {metaText}
              </ThemedText>
              {rate ? (
                <View style={styles.ratingContainer}>
                  <Star size={14} color="#FFD700" fill="#FFD700" />
                  <ThemedText style={styles.ratingText}>{rate}</ThemedText>
                </View>
              ) : null}
            </View>
          </View>
        </Pressable>
      </Animated.View>
    );
  }
);

VideoCard.displayName = "VideoCard";

export default VideoCard;

const createStyles = (cardWidth: number, cardHeight: number) =>
  StyleSheet.create({
    wrapper: {
      width: cardWidth,
    },
    pressable: {
      width: cardWidth,
      alignSelf: "flex-start",
    },
    posterViewport: {
      width: cardWidth,
      height: cardHeight,
      borderRadius: 8,
    },
    card: {
      width: cardWidth,
      height: cardHeight,
      borderRadius: 8,
      backgroundColor: "#222",
      borderWidth: 2,
      borderColor: "transparent",
      overflow: "hidden",
    },
    cardFocused: {
      borderColor: "#FFFFFF",
    },
    focusRing: {
      position: "absolute",
      top: -4,
      left: -4,
      right: -4,
      bottom: -4,
      borderRadius: 12,
      borderWidth: 2,
      borderColor: Colors.dark.primary,
    },
    poster: {
      width: "100%",
      height: "100%",
    },
    badgeContainer: {
      position: "absolute",
      top: 8,
      right: 8,
      maxWidth: "65%",
      backgroundColor: "rgba(0, 0, 0, 0.78)",
      borderRadius: 4,
      paddingHorizontal: 6,
      paddingVertical: 3,
    },
    badgeText: {
      color: "white",
      fontSize: 13,
      fontWeight: "600",
    },
    progressContainer: {
      position: "absolute",
      bottom: 0,
      left: 0,
      right: 0,
      height: 4,
      backgroundColor: "rgba(0, 0, 0, 0.6)",
    },
    progressBar: {
      height: 4,
      backgroundColor: Colors.dark.primary,
    },
    infoContainer: {
      width: cardWidth,
      marginTop: 8,
      alignItems: "stretch",
    },
    title: {
      color: "#FFFFFF",
      fontSize: 22,
      lineHeight: 28,
      fontWeight: "600",
    },
    infoRow: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      minHeight: 22,
      marginTop: 4,
    },
    metaText: {
      flexShrink: 1,
      color: "#A1A1A6",
      fontSize: 16,
      lineHeight: 22,
    },
    metaTextFocused: {
      color: "#FFFFFF",
    },
    ratingContainer: {
      flexDirection: "row",
      alignItems: "center",
      marginLeft: 8,
    },
    ratingText: {
      color: "#FFD700",
      fontSize: 16,
      fontWeight: "600",
      marginLeft: 4,
    },
  });
