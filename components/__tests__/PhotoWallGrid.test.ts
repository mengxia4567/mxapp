/**
 * 照片墙网格分档、间距、TV 布局 + 定时放大纯函数测试
 *
 * 背景：电视端改为干净的 6×3 / 3×6（18 格）照片墙；手机保持 4×6、平板保持 6×8；
 * 「定时放大某张」需要按图片真实比例算目标矩形，并只挑有大图的格子。
 */
import * as fs from "fs";
import * as path from "path";
import {
  assignPhotoIndices,
  buildTvWallLayout,
  computeZoomRect,
  gridForDevice,
  gridSpacingForDevice,
  pickZoomTargets,
  TV_REVEAL_MS,
  TvWallLayout,
} from "../PhotoWallGrid";

describe("gridForDevice 网格分档", () => {
  it("电视横屏 6×3、竖屏 3×6，均为 18 格", () => {
    expect(gridForDevice("tv", false)).toEqual({ cols: 6, rows: 3 });
    expect(gridForDevice("tv", true)).toEqual({ cols: 3, rows: 6 });
    expect(gridForDevice("tv", false).cols * gridForDevice("tv", false).rows).toBe(18);
    expect(gridForDevice("tv", true).cols * gridForDevice("tv", true).rows).toBe(18);
  });

  it("平板：竖屏 6×8，横屏 8×6", () => {
    expect(gridForDevice("tablet", true)).toEqual({ cols: 6, rows: 8 });
    expect(gridForDevice("tablet", false)).toEqual({ cols: 8, rows: 6 });
  });

  it("手机：竖屏 4×6，横屏 6×4", () => {
    expect(gridForDevice("mobile", true)).toEqual({ cols: 4, rows: 6 });
    expect(gridForDevice("mobile", false)).toEqual({ cols: 6, rows: 4 });
  });

  it("手机格子数不超过 24（相对旧的 6×10=60 约 2.5 倍单格面积）", () => {
    for (const portrait of [true, false]) {
      const g = gridForDevice("mobile", portrait);
      expect(g.cols * g.rows).toBe(24);
    }
  });

  it("各档位下格子近似方形（宽高比 0.5~2）", () => {
    const screens: [number, number, "tv" | "tablet" | "mobile", boolean][] = [
      [1920, 1080, "tv", false],
      [1080, 1920, "tv", true],
      [1024, 768, "tablet", false],
      [800, 1280, "tablet", true],
      [390, 844, "mobile", true],
      [844, 390, "mobile", false],
    ];
    for (const [w, h, device, portrait] of screens) {
      const { cols, rows } = gridForDevice(device, portrait);
      const ratio = w / cols / (h / rows);
      expect(ratio).toBeGreaterThan(0.5);
      expect(ratio).toBeLessThan(2);
    }
  });
});

describe("gridSpacingForDevice 网格边距与间距", () => {
  it("电视以 1920 宽为基准：PAD=72、GAP=16", () => {
    expect(gridSpacingForDevice("tv", 1920)).toEqual({ pad: 72, gap: 16 });
  });

  it("电视随 dp 宽度等比缩小并保底", () => {
    const w1280 = gridSpacingForDevice("tv", 1280);
    expect(w1280.pad).toBeCloseTo(48);
    expect(w1280.gap).toBeCloseTo(10.6667, 3);

    const w960 = gridSpacingForDevice("tv", 960);
    expect(w960.pad).toBeCloseTo(36);
    expect(w960.gap).toBeCloseTo(8);

    const w480 = gridSpacingForDevice("tv", 480);
    expect(w480.pad).toBe(24);
    expect(w480.gap).toBe(6);
  });

  it("手机 / 平板保持既有 PAD=6、GAP=4", () => {
    expect(gridSpacingForDevice("mobile", 390)).toEqual({ pad: 6, gap: 4 });
    expect(gridSpacingForDevice("tablet", 1024)).toEqual({ pad: 6, gap: 4 });
  });
});

function expectVisibleGrid(layout: TvWallLayout, width: number, height: number) {
  expect(layout.tiles).toHaveLength(18);
  expect(new Set(layout.tiles.map((t) => `${t.col},${t.row}`)).size).toBe(18);

  for (const tile of layout.tiles) {
    expect(tile.w).toBeGreaterThan(0);
    expect(tile.h).toBeGreaterThan(0);
    expect(tile.x).toBeGreaterThanOrEqual(layout.pad - 1e-6);
    expect(tile.y).toBeGreaterThanOrEqual(layout.pad - 1e-6);
    expect(tile.x + tile.w).toBeLessThanOrEqual(width - layout.pad + 1e-6);
    expect(tile.y + tile.h).toBeLessThanOrEqual(height - layout.pad + 1e-6);
    expect(tile).not.toHaveProperty("morph");
    expect(tile).not.toHaveProperty("wink");
    expect(tile).not.toHaveProperty("mask");
  }

  for (let i = 0; i < layout.tiles.length; i++) {
    for (let j = i + 1; j < layout.tiles.length; j++) {
      const a = layout.tiles[i];
      const b = layout.tiles[j];
      const separated =
        a.x + a.w <= b.x + 1e-6 ||
        b.x + b.w <= a.x + 1e-6 ||
        a.y + a.h <= b.y + 1e-6 ||
        b.y + b.h <= a.y + 1e-6;
      expect(separated).toBe(true);
    }
  }
}

describe("buildTvWallLayout 电视 18 格干净照片墙", () => {
  it("1920×1080 横屏：6×3 共 18 格全部可见且互不重叠", () => {
    const layout = buildTvWallLayout(1920, 1080);
    expect(layout.cols).toBe(6);
    expect(layout.rows).toBe(3);
    expect(layout.pad).toBe(72);
    expect(layout.gap).toBe(16);
    expectVisibleGrid(layout, 1920, 1080);
  });

  it("1080×1920 竖屏：3×6 共 18 格全部可见且互不重叠", () => {
    const layout = buildTvWallLayout(1080, 1920);
    expect(layout.cols).toBe(3);
    expect(layout.rows).toBe(6);
    expectVisibleGrid(layout, 1080, 1920);
  });

  it("18 格短促错峰淡入，不与拼图状态耦合", () => {
    const layout = buildTvWallLayout(1920, 1080);
    const delays = layout.tiles.map((t) => t.revealDelay);
    expect(new Set(delays).size).toBe(18);
    expect(Math.min(...delays)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...delays) - Math.min(...delays)).toBeLessThanOrEqual(600);
    expect(Math.max(...delays) + TV_REVEAL_MS).toBeLessThan(1100);
    expect(layout).not.toHaveProperty("mask");
  });

  it("照片序号循环填满 18 格", () => {
    const indices = assignPhotoIndices(5, 18, () => 0.37);
    expect(indices).toHaveLength(18);
    for (const i of indices) {
      expect(i).toBeGreaterThanOrEqual(0);
      expect(i).toBeLessThan(5);
    }
  });

  it("电视场景源码不引用熊猫遮罩或明暗/眨眼重建字段", () => {
    for (const file of ["PhotoWallSplash.tsx", "TvPhotoWallScene.tsx"]) {
      const source = fs.readFileSync(path.join(__dirname, "..", file), "utf8");
      expect(source).not.toMatch(/PandaMask|computePandaMask|\bmorph\b|\bwink\b/);
    }
  });
});

describe("computeZoomRect 放大目标矩形", () => {
  it("横图：以宽度为约束，居中", () => {
    const r = computeZoomRect(400, 800, 1080, 810); // 4:3
    expect(r.w).toBeCloseTo(360); // 400*0.9
    expect(r.h).toBeCloseTo(270);
    expect(r.x).toBeCloseTo(20);
    expect(r.y).toBeCloseTo((800 - 270) / 2);
  });

  it("竖图（窄屏）：宽度先到上限，仍受宽度约束", () => {
    const r = computeZoomRect(400, 800, 810, 1080); // 3:4；宽 360 → 高 480 < 576
    expect(r.w).toBeCloseTo(360);
    expect(r.h).toBeCloseTo(480);
  });

  it("竖图（矮屏）：高度先到上限，改受高度约束", () => {
    const r = computeZoomRect(844, 390, 810, 1080); // 横屏手机；高上限 390*0.72=280.8
    expect(r.h).toBeCloseTo(280.8);
    expect(r.w).toBeCloseTo(280.8 * 0.75);
    expect(r.x + r.w).toBeLessThanOrEqual(844);
  });

  it("结果始终完整落在屏幕内且保持原比例", () => {
    const cases: [number, number, number, number][] = [
      [390, 844, 1080, 810],
      [390, 844, 810, 1080],
      [844, 390, 1080, 810],
      [844, 390, 810, 1080],
      [1280, 800, 810, 1080],
    ];
    for (const [sw, sh, iw, ih] of cases) {
      const r = computeZoomRect(sw, sh, iw, ih);
      expect(r.x).toBeGreaterThanOrEqual(0);
      expect(r.y).toBeGreaterThanOrEqual(0);
      expect(r.x + r.w).toBeLessThanOrEqual(sw + 1e-6);
      expect(r.y + r.h).toBeLessThanOrEqual(sh + 1e-6);
      expect(r.w / r.h).toBeCloseTo(iw / ih, 5);
    }
  });

  it("图片尺寸未知时按方形处理", () => {
    const r = computeZoomRect(400, 800, 0, 0);
    expect(r.w).toBeCloseTo(r.h);
  });
});

describe("pickZoomTargets 选择放大的格子", () => {
  // 6 格，照片序号 0,1,2,0,1,2
  const photoOf = [0, 1, 2, 0, 1, 2];

  it("只从有大图的格子里选", () => {
    const hasLarge = [false, true, false, false, true, false]; // 仅照片 1 有大图（两格）
    const picked = pickZoomTargets(photoOf, hasLarge, 2, () => 0.3);
    expect(picked.length).toBe(2);
    for (const i of picked) expect(hasLarge[i]).toBe(true);
  });

  it("优先挑不同照片", () => {
    const hasLarge = [true, true, true, true, true, true];
    for (let seed = 0; seed < 20; seed++) {
      let s = seed + 1;
      const rand = () => ((s = (s * 9301 + 49297) % 233280) / 233280);
      const picked = pickZoomTargets(photoOf, hasLarge, 2, rand);
      expect(picked.length).toBe(2);
      expect(photoOf[picked[0]]).not.toBe(photoOf[picked[1]]);
    }
  });

  it("不同照片不够时用同照片的其它格子补足数量", () => {
    const hasLarge = [false, true, false, false, true, false]; // 只有照片 1
    const picked = pickZoomTargets(photoOf, hasLarge, 2, () => 0.5);
    expect(picked.sort()).toEqual([1, 4]);
  });

  it("没有任何大图时返回空（宁可不放大，也不放大糊图）", () => {
    expect(pickZoomTargets(photoOf, [false, false, false, false, false, false], 2)).toEqual([]);
  });

  it("不会选出重复格子，数量不超过 count", () => {
    const picked = pickZoomTargets(photoOf, [true, true, true, true, true, true], 4);
    expect(new Set(picked).size).toBe(picked.length);
    expect(picked.length).toBeLessThanOrEqual(4);
  });
});
