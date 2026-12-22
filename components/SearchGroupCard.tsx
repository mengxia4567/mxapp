import React, { forwardRef, useCallback, useState } from "react";
import { Image, Pressable, StyleSheet, Text, View } from "react-native";
import { api } from "@/services/api";
import { Colors } from "@/constants/Colors";
import type { MediaGroup } from "@/utils/groupSearchResults";

interface SearchGroupCardProps {
  group: MediaGroup;
  width: number;
  posterHeight: number;
  isTV?: boolean;
  hasTVPreferredFocus?: boolean;
  resolutionPending?: boolean;
  onPress: (group: MediaGroup) => void;
  onFocus?: () => void;
}

const SearchGroupCard = forwardRef<View, SearchGroupCardProps>(
  (
    {
      group,
      width,
      posterHeight,
      isTV = false,
      hasTVPreferredFocus,
      resolutionPending = false,
      onPress,
      onFocus,
    },
    ref,
  ) => {
    const [isFocused, setIsFocused] = useState(false);

    const handleFocus = useCallback(() => {
      setIsFocused(true);
      onFocus?.();
    }, [onFocus]);

    const handleBlur = useCallback(() => {
      setIsFocused(false);
    }, []);

    const metaText = [group.year, group.typeLabel].filter(Boolean).join(" · ") || "未知";
    const resolutionLabel = group.resolution || (resolutionPending ? "清晰度检测中" : "");

    return (
      <View style={{ width }}>
        <Pressable
          ref={ref}
          focusable
          hasTVPreferredFocus={hasTVPreferredFocus}
          onPress={() => onPress(group)}
          onFocus={handleFocus}
          onBlur={handleBlur}
          accessibilityRole="button"
          accessibilityLabel={`${group.title}，${group.sourceCount} 个源${
            resolutionLabel ? `，${resolutionLabel}` : ""
          }`}
          style={({ pressed }) => [
            styles.pressable,
            { width },
            isTV && isFocused && styles.pressableFocused,
            pressed && styles.pressablePressed,
          ]}
        >
          <View
            style={[
              styles.posterFrame,
              { width, height: posterHeight },
              isFocused && styles.posterFrameFocused,
            ]}
          >
            {group.poster ? (
              <Image source={api.getImageSource(group.poster)} style={styles.poster} resizeMode="cover" />
            ) : (
              <View style={styles.posterFallback}>
                <Text style={styles.posterFallbackText} numberOfLines={3}>
                  {group.title}
                </Text>
              </View>
            )}

            <View style={styles.badgesRow} pointerEvents="none">
              <View style={styles.sourceBadge}>
                <Text style={[styles.sourceBadgeText, isTV && styles.sourceBadgeTextTV]}>
                  {group.sourceCount} 个源
                </Text>
              </View>
              {group.resolution ? (
                <View style={styles.resolutionBadge}>
                  <Text style={[styles.resolutionBadgeText, isTV && styles.resolutionBadgeTextTV]}>
                    {group.resolution}
                  </Text>
                </View>
              ) : resolutionPending ? (
                <View style={[styles.resolutionBadge, styles.resolutionPendingBadge]}>
                  <Text
                    style={[
                      styles.resolutionBadgeText,
                      styles.resolutionPendingBadgeText,
                      isTV && styles.resolutionBadgeTextTV,
                    ]}
                  >
                    检测中
                  </Text>
                </View>
              ) : null}
            </View>

            <View style={styles.episodeScrim} pointerEvents="none">
              <Text style={[styles.episodeText, isTV && styles.episodeTextTV]}>
                {group.episodes > 0 ? `全 ${group.episodes} 集` : "集数未知"}
              </Text>
            </View>
          </View>

          <Text style={[styles.title, isTV && styles.titleTV]} numberOfLines={2}>
            {group.title}
          </Text>
          <Text style={[styles.meta, isTV && styles.metaTV]} numberOfLines={1}>
            {metaText}
          </Text>
        </Pressable>
      </View>
    );
  },
);

SearchGroupCard.displayName = "SearchGroupCard";

const styles = StyleSheet.create({
  pressable: {
    zIndex: 1,
  },
  pressableFocused: {
    zIndex: 3,
    transform: [{ scale: 1.03 }],
  },
  pressablePressed: {
    opacity: 0.86,
  },
  posterFrame: {
    borderRadius: 8,
    backgroundColor: "#1c1d21",
    borderWidth: 3,
    borderColor: "transparent",
    overflow: "hidden",
  },
  posterFrameFocused: {
    borderColor: "#F2FFF8",
    shadowColor: Colors.dark.primary,
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.65,
    shadowRadius: 12,
    elevation: 10,
  },
  poster: {
    width: "100%",
    height: "100%",
  },
  posterFallback: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    padding: 12,
  },
  posterFallbackText: {
    color: "#777",
    fontSize: 13,
    textAlign: "center",
  },
  badgesRow: {
    position: "absolute",
    top: 6,
    left: 6,
    right: 6,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
  },
  sourceBadge: {
    backgroundColor: Colors.dark.primary,
    borderRadius: 4,
    paddingHorizontal: 6,
    paddingVertical: 3,
  },
  sourceBadgeText: {
    color: "#04130b",
    fontSize: 12,
    fontWeight: "700",
  },
  sourceBadgeTextTV: {
    fontSize: 14,
  },
  resolutionBadge: {
    backgroundColor: "rgba(0, 0, 0, 0.72)",
    borderRadius: 4,
    paddingHorizontal: 6,
    paddingVertical: 3,
  },
  resolutionPendingBadge: {
    backgroundColor: "rgba(0, 0, 0, 0.48)",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.2)",
  },
  resolutionBadgeText: {
    color: "#ffffff",
    fontSize: 12,
    fontWeight: "600",
  },
  resolutionPendingBadgeText: {
    color: "#c8d3cd",
  },
  resolutionBadgeTextTV: {
    fontSize: 14,
  },
  episodeScrim: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: "rgba(0, 0, 0, 0.58)",
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  episodeText: {
    color: "#ffffff",
    fontSize: 12,
    fontWeight: "600",
  },
  episodeTextTV: {
    fontSize: 14,
  },
  title: {
    color: "#ffffff",
    fontSize: 15,
    lineHeight: 20,
    fontWeight: "700",
    marginTop: 8,
    minHeight: 40,
  },
  titleTV: {
    fontSize: 20,
    lineHeight: 26,
    minHeight: 52,
  },
  meta: {
    color: "#9a9da3",
    fontSize: 12,
    marginTop: 4,
  },
  metaTV: {
    fontSize: 15,
    lineHeight: 21,
  },
});

export default SearchGroupCard;
