/**
 * 照片墙网格分档、间距与「定时放大」纯函数（无原生依赖 —— 与 PandaMask.ts 同样独立成文件的原因：
 * PhotoWallSplash 组件链依赖 async-storage / file-system，纯逻辑拆出来才可单测）。
 *
 * 背景：
 *  - v1.8.5：此前网格只看屏幕方向，手机横屏被套用电视的 16 列，单格被压到约 20pt → 「全是小框框」。
 *  - v1.8.9（B1）：手机/平板再降一档（格子更大更疏），且不再拼熊猫（屏幕小、拼不出可辨识图案），
 *    改为「网格 + 定时放大某张」。
 *  - v1.9.0：电视端改为干净的 6×3 / 3×6 照片墙（18 格），1920 宽基准 PAD=72 / GAP=16，
 *    随 dp 宽度等比缩小；电视路径不再使用熊猫遮罩或拼图模式。
 */

export type SplashDeviceType = 'tv' | 'tablet' | 'mobile';

/**
 * 按设备 + 朝向决定网格密度（格子数越少，单格越大、观感越清爽）。
 *  - 手机：4×6（竖）/ 6×4（横）
 *  - 平板：6×8（竖）/ 8×6（横）
 *  - 电视：3×6（竖）/ 6×3（横），固定 18 格
 * cols×rows 均以「列×行」计，朝向跟随屏幕以保持格子近似方形。
 */
export function gridForDevice(
  deviceType: SplashDeviceType,
  portrait: boolean
): { cols: number; rows: number } {
  if (deviceType === 'mobile') return portrait ? { cols: 4, rows: 6 } : { cols: 6, rows: 4 };
  if (deviceType === 'tablet') return portrait ? { cols: 6, rows: 8 } : { cols: 8, rows: 6 };
  return portrait ? { cols: 3, rows: 6 } : { cols: 6, rows: 3 };
}

export interface GridSpacing {
  pad: number;
  gap: number;
}

const TV_DESIGN_WIDTH = 1920;
const TV_PAD_RATIO = 72 / TV_DESIGN_WIDTH; // 0.0375
const TV_GAP_RATIO = 16 / TV_DESIGN_WIDTH; // 约 0.0083
const TV_MIN_PAD = 24;
const TV_MIN_GAP = 6;

/**
 * 网格边距 / 间距：
 *  - 电视：以 1920×1080 为基准 PAD=72、GAP=16，按 dp 宽度等比缩小并保底。
 *  - 手机 / 平板：保持既有 PAD=6、GAP=4。
 */
export function gridSpacingForDevice(
  deviceType: SplashDeviceType,
  width: number
): GridSpacing {
  if (deviceType !== 'tv') return { pad: 6, gap: 4 };
  return {
    pad: Math.max(TV_MIN_PAD, width * TV_PAD_RATIO),
    gap: Math.max(TV_MIN_GAP, width * TV_GAP_RATIO),
  };
}

/** TV 照片墙短促错峰淡入：首格延迟、每格错峰、单格动画时长（毫秒） */
export const TV_FIRST_DELAY_MS = 30;
export const TV_STAGGER_MS = 32;
export const TV_REVEAL_MS = 380;

export interface TvWallTile {
  col: number;
  row: number;
  x: number;
  y: number;
  w: number;
  h: number;
  revealDelay: number;
}

export interface TvWallLayout {
  width: number;
  height: number;
  cols: number;
  rows: number;
  pad: number;
  gap: number;
  tileW: number;
  tileH: number;
  tiles: TvWallTile[];
}

/**
 * 生成电视端干净的 6×3 / 3×6 照片墙布局（固定 18 格）。
 * 每个格子都直接落在同一网格内，无遮罩、明暗角色或拼图状态。
 */
export function buildTvWallLayout(width: number, height: number): TvWallLayout {
  const portrait = height > width;
  const { cols, rows } = gridForDevice('tv', portrait);
  const { pad, gap } = gridSpacingForDevice('tv', width);
  const tileW = Math.max(0, (width - pad * 2 - gap * (cols - 1)) / cols);
  const tileH = Math.max(0, (height - pad * 2 - gap * (rows - 1)) / rows);
  const tiles: TvWallTile[] = [];

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      tiles.push({
        col: c,
        row: r,
        x: pad + c * (tileW + gap),
        y: pad + r * (tileH + gap),
        w: tileW,
        h: tileH,
        revealDelay: TV_FIRST_DELAY_MS + (r * cols + c) * TV_STAGGER_MS,
      });
    }
  }

  return { width, height, cols, rows, pad, gap, tileW, tileH, tiles };
}

/** Fisher–Yates 洗牌，rand 可注入便于单测 */
export function shuffleIndices(n: number, rand: () => number = Math.random): number[] {
  const a = Array.from({ length: n }, (_, i) => i);
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** 循环填充照片序号到目标格数：每轮重洗，跨轮避免相邻重复 */
export function assignPhotoIndices(
  photoCount: number,
  n: number,
  rand: () => number = Math.random
): number[] {
  const out: number[] = [];
  if (photoCount <= 0) return out;
  let pool: number[] = [];
  while (out.length < n) {
    if (pool.length === 0) pool = shuffleIndices(photoCount, rand);
    if (out.length > 0 && pool[0] === out[out.length - 1] && pool.length > 1) {
      [pool[0], pool[1]] = [pool[1], pool[0]];
    }
    out.push(pool.shift() as number);
  }
  return out;
}

export interface ZoomRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * 计算「放大」后的目标矩形：按图片真实宽高比，在屏幕可用区域内等比居中放到最大。
 *  - maxWRatio / maxHRatio：占屏幕宽/高的上限（留出边距，避免贴边）
 *  - 图片尺寸未知（<=0）时按方形处理
 */
export function computeZoomRect(
  screenW: number,
  screenH: number,
  imgW: number,
  imgH: number,
  maxWRatio = 0.9,
  maxHRatio = 0.72
): ZoomRect {
  const aspect = imgW > 0 && imgH > 0 ? imgW / imgH : 1;
  const maxW = screenW * maxWRatio;
  const maxH = screenH * maxHRatio;
  let w = maxW;
  let h = w / aspect;
  if (h > maxH) {
    h = maxH;
    w = h * aspect;
  }
  return { x: (screenW - w) / 2, y: (screenH - h) / 2, w, h };
}

/**
 * 选出要「放大」的格子下标：
 *  - 只在有大图的格子里选（没有大图就放大缩略图会糊，宁可不放大）
 *  - 尽量选不同的照片（photoOf[i] = 第 i 格对应的照片序号），避免连放同一张
 *  - count 张；候选不足时返回实际能选出的数量（可能为 0）
 *  - rand 可注入，便于单测
 */
export function pickZoomTargets(
  photoOf: number[],
  hasLarge: boolean[],
  count: number,
  rand: () => number = Math.random
): number[] {
  const cand: number[] = [];
  for (let i = 0; i < photoOf.length; i++) if (hasLarge[i]) cand.push(i);
  // Fisher–Yates 洗牌
  for (let i = cand.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [cand[i], cand[j]] = [cand[j], cand[i]];
  }
  const picked: number[] = [];
  const usedPhotos = new Set<number>();
  for (const i of cand) {
    if (picked.length >= count) break;
    if (usedPhotos.has(photoOf[i])) continue;
    usedPhotos.add(photoOf[i]);
    picked.push(i);
  }
  // 不同照片不够时，用剩余格子补足（保证数量）
  for (const i of cand) {
    if (picked.length >= count) break;
    if (!picked.includes(i)) picked.push(i);
  }
  return picked;
}
