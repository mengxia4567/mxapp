/**
 * PhotoWallSplash — 开机动画「照片墙」v4（登录态决策 + 设备分档）
 *
 * 启动决策：
 *   设置里已配置服务器地址 + 已登录（有登录令牌）
 *     → 拉取服务器照片集（带令牌，超时 7s，增量下载）→ 播放照片墙
 *   否则（未配置 / 未登录 / 拉不到且无缓存）→ 回退熊猫动画（PandaSplash）
 *
 * 防白屏：
 *   - native splash 保持到本组件首帧渲染后（_layout 不再提前 hide，见部署脚本）
 *   - 本组件所有阶段（BootFrame / TvPhotoWallScene / GridZoomScene / PandaSplash）均为全屏黑底
 *
 * 设备分档：
 *   - 电视 / 大屏：干净的 6×3 / 3×6 照片墙（18 格），短促错峰淡入
 *   - 手机：4×6 / 6×4；平板：6×8 / 8×6，使用 GridZoomScene 网格 + 定时放大
 *   - 跳过提示按平台显示（TV「按确认键跳过」/ 触屏「轻触跳过」）
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Image,
  ImageSourcePropType,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from "react-native";
import Animated, {
  Easing,
  interpolate,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withSequence,
  withTiming,
} from "react-native-reanimated";
import * as SplashScreen from "expo-splash-screen";
import { resolveWall } from "@/services/wallPhotos";
import PandaSplash from "@/components/PandaSplash";
import TvBrandFallback from "@/components/TvBrandFallback";
import TvPhotoWallScene from "@/components/TvPhotoWallScene";
import {
  assignPhotoIndices,
  computeZoomRect,
  gridForDevice,
  pickZoomTargets,
} from "./PhotoWallGrid";

/* ================= 常量 ================= */
/** 手机 / 平板网格边距与间距（电视端见 PhotoWallGrid 的按屏宽公式） */
const PAD = 6;
const GAP = 4;
const BG = "#0B0B0C";
const CREAM = "#F4EFE6";
const CORAL = "#FF6B4A";

const EASE_OUT = Easing.bezier(0.19, 1.03, 0.3, 1);

/** 跳过提示：TV 遥控器 vs 触屏（手机/平板） */
const SKIP_HINT = Platform.isTV ? "按确认键跳过" : "轻触跳过";

/** 熊猫回退原因（小字提示，便于电视端定位问题） */
const REASON_TEXT: Record<string, string> = {
  "not-configured": "照片墙未启用：未配置服务器地址",
  "not-logged-in": "照片墙未启用：未登录",
  "auth-401": "照片墙未启用：登录已过期（认证失败）",
  timeout: "照片墙未启用：获取超时 / 网络异常",
  empty: "照片墙未启用：服务器暂无照片",
  "fetch-failed": "照片墙未启用：获取照片失败",
};

/* ================= 手机/平板：网格 + 定时放大某张（B1） ================= */
/** 一次放大的节奏（毫秒）：飞入 → 停留 → 收回 */
const ZOOM_IN_MS = 480;
const ZOOM_HOLD_MS = 1250;
const ZOOM_OUT_MS = 380;
const ZOOM_TOTAL_MS = ZOOM_IN_MS + ZOOM_HOLD_MS + ZOOM_OUT_MS;
const ZOOM_COUNT = 2;
/** 网格铺满后第一张放大的起点 / 两张之间的间隔 */
const ZOOM_START_MS = 1500;
const ZOOM_GAP_MS = 350;

type Rect = { x: number; y: number; w: number; h: number };

interface ZoomPlan {
  /** 被放大的格子下标 */
  tile: number;
  /** 本次放大开始时间（相对场景起点） */
  at: number;
  large: ImageSourcePropType;
}

/** 单个小格：按网格波浪淡入 */
const GridTile = React.memo(function GridTile({
  rect,
  source,
  delay,
  hidden,
}: {
  rect: Rect;
  source: ImageSourcePropType;
  delay: number;
  /** 正在被放大的那一格：原位隐藏，避免和飞出的大图重影 */
  hidden: boolean;
}) {
  const t = useSharedValue(0);
  useEffect(() => {
    t.value = withDelay(delay, withTiming(1, { duration: 520, easing: EASE_OUT }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const style = useAnimatedStyle(() => ({
    opacity: hidden ? 0 : t.value,
    transform: [{ scale: interpolate(t.value, [0, 1], [0.86, 1]) }],
  }));
  return (
    <Animated.View
      style={[
        styles.tile,
        {
          left: rect.x,
          top: rect.y,
          width: rect.w,
          height: rect.h,
          borderRadius: Math.max(8, rect.w * 0.08),
        },
        style,
      ]}
    >
      <Image source={source} style={styles.fill} resizeMode="cover" fadeDuration={0} />
    </Animated.View>
  );
});

/** 放大层：从被选格子的位置/尺寸飞到屏幕中央按原比例的大图，停留后收回 */
const ZoomLayer = React.memo(function ZoomLayer({
  from,
  to,
  source,
  onEnd,
}: {
  from: Rect;
  to: Rect;
  source: ImageSourcePropType;
  onEnd: () => void;
}) {
  const p = useSharedValue(0);
  useEffect(() => {
    p.value = withSequence(
      withTiming(1, { duration: ZOOM_IN_MS, easing: EASE_OUT }),
      withDelay(
        ZOOM_HOLD_MS,
        withTiming(0, { duration: ZOOM_OUT_MS, easing: Easing.inOut(Easing.quad) }, (f) => {
          if (f) runOnJS(onEnd)();
        })
      )
    );
    // 单次挂载播放一轮
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const style = useAnimatedStyle(() => {
    const v = p.value;
    return {
      left: interpolate(v, [0, 1], [from.x, to.x]),
      top: interpolate(v, [0, 1], [from.y, to.y]),
      width: interpolate(v, [0, 1], [from.w, to.w]),
      height: interpolate(v, [0, 1], [from.h, to.h]),
      opacity: interpolate(v, [0, 0.08, 1], [0, 1, 1]),
      borderRadius: interpolate(v, [0, 1], [Math.max(8, from.w * 0.08), 18]),
    };
  });
  return (
    <Animated.View pointerEvents="none" style={[styles.zoom, style]}>
      <Image source={source} style={styles.fill} resizeMode="cover" fadeDuration={0} />
    </Animated.View>
  );
});

function GridZoomScene({
  sources,
  larges,
  onDone,
  deviceType,
}: {
  sources: ImageSourcePropType[];
  larges: (ImageSourcePropType | null)[];
  onDone: () => void;
  deviceType: "tablet" | "mobile";
}) {
  const { width, height } = useWindowDimensions();
  const portrait = height > width;
  const { cols, rows } = gridForDevice(deviceType, portrait);
  const n = cols * rows;
  const doneRef = useRef(false);
  const fade = useSharedValue(0);
  const wp = useSharedValue(0);

  const finish = useCallback(() => {
    if (doneRef.current) return;
    doneRef.current = true;
    onDone();
  }, [onDone]);

  const layout = useMemo(() => {
    const tileW = (width - PAD * 2 - GAP * (cols - 1)) / cols;
    const tileH = (height - PAD * 2 - GAP * (rows - 1)) / rows;
    const photoOf = assignPhotoIndices(sources.length, n);
    const tiles = Array.from({ length: n }, (_, i) => {
      const c = i % cols;
      const r = (i / cols) | 0;
      return {
        rect: {
          x: PAD + c * (tileW + GAP),
          y: PAD + r * (tileH + GAP),
          w: tileW,
          h: tileH,
        },
        photo: photoOf[i],
        delay: 40 + (c + r) * 70 + Math.random() * 90,
      };
    });
    // 只从有大图的格子里选（没有大图就不放大，避免放大缩略图发糊）
    const picks = pickZoomTargets(
      photoOf,
      photoOf.map((pi) => larges[pi] != null),
      ZOOM_COUNT
    );
    const plans: ZoomPlan[] = picks.map((tile, k) => ({
      tile,
      at: ZOOM_START_MS + k * (ZOOM_TOTAL_MS + ZOOM_GAP_MS),
      large: larges[tiles[tile].photo] as ImageSourcePropType,
    }));
    return { tiles, plans };
  }, [width, height, cols, rows, n, sources, larges]);

  // 取大图真实宽高 → 按原比例放大（取到之前用方形兜底）
  const [sizes, setSizes] = useState<Record<number, { w: number; h: number }>>({});
  useEffect(() => {
    let alive = true;
    layout.plans.forEach((pl) => {
      const uri = (pl.large as { uri?: string }).uri;
      if (!uri) return;
      Image.getSize(
        uri,
        (iw, ih) => {
          if (alive) setSizes((m) => ({ ...m, [pl.tile]: { w: iw, h: ih } }));
        },
        () => undefined
      );
    });
    return () => {
      alive = false;
    };
  }, [layout]);

  // 时间线：依次放大 → 词标 → 淡出结束。current：-1 未开始 / k 第 k 次放大中 / -2 放大间隙
  const [current, setCurrent] = useState(-1);
  useEffect(() => {
    const plans = layout.plans;
    const timers: ReturnType<typeof setTimeout>[] = [];
    plans.forEach((pl, k) => timers.push(setTimeout(() => setCurrent(k), pl.at)));
    const lastEnd = plans.length > 0 ? plans[plans.length - 1].at + ZOOM_TOTAL_MS : ZOOM_START_MS;
    const wmAt = lastEnd + 120;
    timers.push(
      setTimeout(() => {
        wp.value = withTiming(1, { duration: 520, easing: EASE_OUT });
      }, wmAt)
    );
    timers.push(
      setTimeout(() => {
        fade.value = withTiming(1, { duration: 420, easing: Easing.in(Easing.quad) }, (f) => {
          if (f) runOnJS(finish)();
        });
      }, wmAt + 1500)
    );
    timers.push(setTimeout(finish, 15000)); // 兜底：绝不卡死入口
    return () => timers.forEach(clearTimeout);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const skip = useCallback(() => {
    if (doneRef.current) return;
    wp.value = withTiming(1, { duration: 140 });
    fade.value = withTiming(1, { duration: 220, easing: Easing.in(Easing.quad) }, (f) => {
      if (f) runOnJS(finish)();
    });
  }, [fade, finish, wp]);

  const wallStyle = useAnimatedStyle(() => ({ opacity: interpolate(fade.value, [0, 1], [1, 0]) }));
  const wmSize = Math.max(26, width * (portrait ? 0.08 : 0.05));
  const wmStyle = useAnimatedStyle(() => ({
    opacity: wp.value,
    transform: [{ translateY: interpolate(wp.value, [0, 1], [14, 0]) }],
  }));
  const hintStyle = useAnimatedStyle(() => ({
    opacity: interpolate(fade.value, [0, 0.6, 1], [0.35, 0.35, 0]),
  }));

  const activePlan = current >= 0 && current < layout.plans.length ? layout.plans[current] : null;
  const activeFrom = activePlan ? layout.tiles[activePlan.tile].rect : null;
  const activeTo = activePlan
    ? computeZoomRect(
        width,
        height,
        sizes[activePlan.tile]?.w ?? 1,
        sizes[activePlan.tile]?.h ?? 1
      )
    : null;

  return (
    <Animated.View style={[StyleSheet.absoluteFill, styles.root]}>
      <Animated.View style={[StyleSheet.absoluteFill, wallStyle]} pointerEvents="none">
        {layout.tiles.map((t, i) => (
          <GridTile
            key={i}
            rect={t.rect}
            source={sources[t.photo]}
            delay={t.delay}
            hidden={activePlan?.tile === i}
          />
        ))}
        {activePlan && activeFrom && activeTo ? (
          <ZoomLayer
            key={current}
            from={activeFrom}
            to={activeTo}
            source={activePlan.large}
            onEnd={() => setCurrent(-2)}
          />
        ) : null}
      </Animated.View>
      <Animated.Text
        style={[styles.gridWordmark, { fontSize: wmSize, letterSpacing: wmSize * 0.14 }, wmStyle]}
      >
        福宝观影
        <Text style={styles.dot}> ·</Text>
      </Animated.Text>
      <Animated.Text style={[styles.hint, hintStyle]}>{SKIP_HINT}</Animated.Text>
      <Pressable style={StyleSheet.absoluteFill} onPress={skip} focusable />
    </Animated.View>
  );
}

/* ================= 等待帧（黑底静态，与 native splash 视觉连续） ================= */
function BootFrame({ onSkip }: { onSkip?: () => void }) {
  const { width } = useWindowDimensions();
  const logoSize = Math.max(140, Math.min(220, width * 0.52));
  return (
    <View style={[StyleSheet.absoluteFill, styles.root, styles.boot]}>
      <Image
        source={require("../assets/images/splash-logo.png")}
        style={[styles.bootLogo, { width: logoSize, height: logoSize }]}
        resizeMode="contain"
      />
      <Text style={styles.bootText}>正在准备照片…</Text>
      <Text style={styles.bootHint}>{SKIP_HINT}</Text>
      {onSkip ? (
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={onSkip}
          focusable
          {...(Platform.isTV ? { hasTVPreferredFocus: true } : {})}
        />
      ) : null}
    </View>
  );
}

/* ================= 决策层 ================= */
type Boot =
  | { kind: "loading" }
  | { kind: "panda"; reason?: string }
  | {
      kind: "wall";
      sources: ImageSourcePropType[];
      larges: (ImageSourcePropType | null)[];
    };

export default function PhotoWallSplash({ onDone }: { onDone: () => void }) {
  // 档位按屏幕最短边判定（与 hooks/useResponsiveLayout 的断点同口径，避免启动期依赖 store）
  const { width, height } = useWindowDimensions();
  const deviceType = useMemo<"tv" | "tablet" | "mobile">(() => {
    if (Platform.isTV) return "tv";
    const shortest = Math.min(width, height);
    if (shortest >= 1024) return "tv";
    if (shortest >= 768) return "tablet";
    return "mobile";
  }, [width, height]);
  const [boot, setBoot] = useState<Boot>({ kind: "loading" });
  const skippedRef = useRef(false);

  // 等待帧可跳过：按确认键直接进入应用
  const skipAll = useCallback(() => {
    if (skippedRef.current) return;
    skippedRef.current = true;
    onDone();
  }, [onDone]);

  // 首帧渲染完成后隐藏 native splash（避免窗口露白）
  useEffect(() => {
    SplashScreen.hideAsync().catch(() => {});
  }, []);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const res = await resolveWall();
        if (!alive || skippedRef.current) return;
        if (res.kind === "wall") {
          setBoot({ kind: "wall", sources: res.sources, larges: res.larges });
        } else {
          setBoot({ kind: "panda", reason: res.reason });
        }
      } catch {
        if (alive) setBoot({ kind: "panda", reason: "fetch-failed" });
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  if (boot.kind === "loading") {
    if (deviceType === "tv") return <TvBrandFallback onSkip={skipAll} />;
    return <BootFrame onSkip={skipAll} />;
  }
  if (boot.kind === "panda") {
    if (deviceType === "tv") {
      return (
        <TvBrandFallback
          onSkip={skipAll}
          onContinue={skipAll}
          statusText="照片暂不可用，即将进入首页…"
        />
      );
    }
    return (
      <PandaSplash
        onDone={onDone}
        debugText={boot.reason ? REASON_TEXT[boot.reason] : undefined}
      />
    );
  }
  // 手机/平板：疏网格 + 定时放大某张；电视：干净的 18 格照片墙
  if (deviceType !== "tv") {
    return (
      <GridZoomScene
        sources={boot.sources}
        larges={boot.larges}
        onDone={onDone}
        deviceType={deviceType}
      />
    );
  }
  return <TvPhotoWallScene sources={boot.sources} onDone={onDone} />;
}

/* ================= 样式 ================= */
const styles = StyleSheet.create({
  root: {
    backgroundColor: BG,
    zIndex: 999,
    elevation: 999,
  },
  boot: {
    alignItems: "center",
    justifyContent: "center",
  },
  bootLogo: {
    width: 220,
    height: 220,
    opacity: 0.9,
  },
  bootText: {
    marginTop: 26,
    color: CREAM,
    fontSize: 16,
    letterSpacing: 4,
    opacity: 0.35,
  },
  bootHint: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 24,
    textAlign: "center",
    color: CREAM,
    fontSize: 14,
    letterSpacing: 3,
    opacity: 0.28,
  },
  tile: {
    position: "absolute",
    overflow: "hidden",
    backgroundColor: "#17181C",
  },
  fill: {
    ...StyleSheet.absoluteFillObject,
  },
  zoom: {
    position: "absolute",
    overflow: "hidden",
    backgroundColor: "#17181C",
    borderWidth: 1,
    borderColor: "rgba(244,239,230,0.18)",
    zIndex: 5,
  },
  gridWordmark: {
    position: "absolute",
    left: 0,
    right: 0,
    top: "46%",
    textAlign: "center",
    color: CREAM,
    fontWeight: "600",
    textShadowColor: "rgba(0,0,0,0.65)",
    textShadowRadius: 14,
    opacity: 0,
  },
  dot: {
    color: CORAL,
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
