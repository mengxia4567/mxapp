/**
 * TvPhotoWallScene — 电视 / 大屏开机照片墙
 *
 * 固定渲染 6×3（横屏）或 3×6（竖屏）共 18 张照片，短促错峰淡入并轻微缩放，
 * 停留后整体淡出。电视端不再参与拼图或任何明暗角色。
 */
import React, { useCallback, useEffect, useMemo, useRef } from "react";
import {
  Image,
  ImageSourcePropType,
  Platform,
  Pressable,
  StyleSheet,
  useWindowDimensions,
} from "react-native";
import Animated, {
  Easing,
  interpolate,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withTiming,
} from "react-native-reanimated";
import {
  assignPhotoIndices,
  buildTvWallLayout,
  TV_REVEAL_MS,
  TvWallTile,
} from "./PhotoWallGrid";

const BG = "#0B0B0C";
const CREAM = "#F4EFE6";
const EASE_OUT = Easing.out(Easing.cubic);
const SKIP_HINT = Platform.isTV ? "按确认键跳过" : "轻触跳过";
const HOLD_MS = 1500;
const FADE_OUT_MS = 360;
const SKIP_FADE_MS = 220;
const GUARD_MS = 15000;

interface TvTileProps {
  tile: TvWallTile;
  source: ImageSourcePropType;
}

const TvTile = React.memo(function TvTile({ tile, source }: TvTileProps) {
  const reveal = useSharedValue(0);

  useEffect(() => {
    reveal.value = 0;
    reveal.value = withDelay(
      tile.revealDelay,
      withTiming(1, { duration: TV_REVEAL_MS, easing: EASE_OUT })
    );
  }, [reveal, tile.revealDelay]);

  const style = useAnimatedStyle(() => ({
    opacity: reveal.value,
    transform: [{ scale: interpolate(reveal.value, [0, 1], [0.96, 1]) }],
  }));

  return (
    <Animated.View
      style={[
        styles.tile,
        {
          left: tile.x,
          top: tile.y,
          width: tile.w,
          height: tile.h,
          borderRadius: Math.max(8, tile.w * 0.045),
        },
        style,
      ]}
    >
      <Image source={source} style={styles.fill} resizeMode="cover" fadeDuration={0} />
    </Animated.View>
  );
});

export default function TvPhotoWallScene({
  sources,
  onDone,
}: {
  sources: ImageSourcePropType[];
  onDone: () => void;
}) {
  const { width, height } = useWindowDimensions();
  const layout = useMemo(() => buildTvWallLayout(width, height), [width, height]);
  const photos = useMemo(
    () => assignPhotoIndices(sources.length, layout.tiles.length),
    [sources.length, layout.tiles.length]
  );
  const fade = useSharedValue(0);
  const onDoneRef = useRef(onDone);
  const doneRef = useRef(false);

  useEffect(() => {
    onDoneRef.current = onDone;
  }, [onDone]);

  const finish = useCallback(() => {
    if (doneRef.current) return;
    doneRef.current = true;
    onDoneRef.current();
  }, []);

  useEffect(() => {
    fade.value = 0;
    const lastDelay = layout.tiles.reduce((max, tile) => Math.max(max, tile.revealDelay), 0);
    const exitAt = lastDelay + TV_REVEAL_MS + HOLD_MS;
    const exitTimer = setTimeout(() => {
      fade.value = withTiming(
        1,
        { duration: FADE_OUT_MS, easing: Easing.in(Easing.quad) },
        (finished) => {
          if (finished) runOnJS(finish)();
        }
      );
    }, exitAt);
    const guardTimer = setTimeout(finish, GUARD_MS);
    return () => {
      clearTimeout(exitTimer);
      clearTimeout(guardTimer);
    };
  }, [fade, finish, layout]);

  const skip = useCallback(() => {
    if (doneRef.current) return;
    fade.value = withTiming(
      1,
      { duration: SKIP_FADE_MS, easing: Easing.in(Easing.quad) },
      (finished) => {
        if (finished) runOnJS(finish)();
      }
    );
  }, [fade, finish]);

  const wallStyle = useAnimatedStyle(() => ({
    opacity: interpolate(fade.value, [0, 1], [1, 0]),
    transform: [{ scale: interpolate(fade.value, [0, 0.55, 1], [1, 1, 1.008]) }],
  }));
  const hintStyle = useAnimatedStyle(() => ({
    opacity: interpolate(fade.value, [0, 0.6, 1], [0.35, 0.35, 0]),
  }));

  if (sources.length === 0 || layout.tiles.length === 0) return null;

  return (
    <Animated.View style={[StyleSheet.absoluteFill, styles.root]}>
      <Animated.View style={[StyleSheet.absoluteFill, wallStyle]} pointerEvents="none">
        {layout.tiles.map((tile, i) => (
          <TvTile
            key={`${layout.width}x${layout.height}:${tile.col}:${tile.row}`}
            tile={tile}
            source={sources[photos[i]]}
          />
        ))}
      </Animated.View>
      <Animated.Text style={[styles.hint, hintStyle]}>{SKIP_HINT}</Animated.Text>
      <Pressable
        style={() => StyleSheet.absoluteFill}
        onPress={skip}
        focusable
        {...(Platform.isTV ? { hasTVPreferredFocus: true } : {})}
      />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  root: {
    backgroundColor: BG,
    zIndex: 999,
    elevation: 999,
  },
  tile: {
    position: "absolute",
    overflow: "hidden",
    backgroundColor: "#17181C",
  },
  fill: {
    ...StyleSheet.absoluteFillObject,
  },
  hint: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 24,
    textAlign: "center",
    color: CREAM,
    fontSize: 14,
    letterSpacing: 3,
    opacity: 0,
  },
});
