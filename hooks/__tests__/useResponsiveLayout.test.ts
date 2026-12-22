import { Platform } from "react-native";
import {
  getLayoutConfig,
  getTvGridMetrics,
  resolveDeviceType,
  TV_GRID_COLUMNS,
} from "../useResponsiveLayout";

jest.mock("react-native", () => ({
  Dimensions: {
    get: jest.fn(() => ({ width: 960, height: 540 })),
    addEventListener: jest.fn(() => ({ remove: jest.fn() })),
  },
  Platform: { isTV: false },
}));

const setTV = (isTV: boolean) => {
  (Platform as { isTV: boolean }).isTV = isTV;
};

describe("TV 网格尺寸", () => {
  it("1920 宽：6 列、5% 安全边距 96、列间距 28、卡片约 264×397（2:3）", () => {
    const metrics = getTvGridMetrics(1920);

    expect(metrics.columns).toBe(6);
    expect(metrics.safeMargin).toBeCloseTo(96);
    expect(metrics.columnGap).toBeCloseTo(28);
    expect(metrics.cardWidth).toBeCloseTo(264.6667, 3);
    expect(metrics.cardHeight).toBeCloseTo(397, 3);
    expect(metrics.cardWidth / metrics.cardHeight).toBeCloseTo(2 / 3, 5);

    const usedWidth =
      metrics.safeMargin * 2 +
      metrics.columns * metrics.cardWidth +
      (metrics.columns - 1) * metrics.columnGap;
    expect(usedWidth).toBeCloseTo(1920, 5);
  });

  it("960dp 宽（1080p TV @2x）等比缩放并铺满内容区", () => {
    const metrics = getTvGridMetrics(960);

    expect(metrics.columns).toBe(TV_GRID_COLUMNS);
    expect(metrics.safeMargin).toBeCloseTo(48);
    expect(metrics.columnGap).toBeCloseTo(14);
    expect(metrics.cardWidth).toBeCloseTo(132.3333, 3);
    expect(metrics.cardHeight).toBeCloseTo(198.5, 3);

    const usedWidth =
      metrics.safeMargin * 2 +
      metrics.columns * metrics.cardWidth +
      (metrics.columns - 1) * metrics.columnGap;
    expect(usedWidth).toBeCloseTo(960, 5);
  });
});

describe("getLayoutConfig", () => {
  it("TV 使用 6 列新网格，手机和平板公式保持不变", () => {
    const tv = getLayoutConfig("tv", 960, 540, false);
    expect(tv.columns).toBe(6);
    expect(tv.cardWidth).toBeCloseTo(132.3333, 3);
    expect(tv.cardHeight).toBeCloseTo(198.5, 3);
    expect(tv.spacing).toBe(16);

    const mobile = getLayoutConfig("mobile", 375, 812, true);
    expect(mobile.columns).toBe(3);
    expect(mobile.cardWidth).toBeCloseTo(((375 - 8) / 3) * 0.85, 5);
    expect(mobile.cardHeight).toBeCloseTo(mobile.cardWidth * 1.2, 5);
    expect(mobile.spacing).toBe(8);

    const tablet = getLayoutConfig("tablet", 1024, 768, false);
    expect(tablet.columns).toBe(4);
    expect(tablet.cardWidth).toBeCloseTo(((1024 - 12) / 4) * 0.85, 5);
    expect(tablet.cardHeight).toBeCloseTo(tablet.cardWidth * 1.4, 5);
    expect(tablet.spacing).toBe(12);
  });
});

describe("resolveDeviceType", () => {
  afterEach(() => setTV(false));

  it("系统 TV 标志优先", () => {
    setTV(true);
    expect(resolveDeviceType(960, 540)).toBe("tv");
  });

  it("非 TV 按短边 600dp 区分平板与手机", () => {
    setTV(false);
    expect(resolveDeviceType(768, 1024)).toBe("tablet");
    expect(resolveDeviceType(375, 812)).toBe("mobile");
  });
});
