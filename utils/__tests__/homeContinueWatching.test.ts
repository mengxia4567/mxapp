import type { PlayRecord } from "@/services/api";
import {
  buildContinueWatchingItems,
  normalizePlayRecordSourceFamily,
  normalizePlayRecordYear,
} from "@/stores/homeStore";

jest.mock("@/services/api", () => ({
  api: {},
  getStoredAuthToken: jest.fn(),
}));

jest.mock("@/services/storage", () => ({
  PlayRecordManager: {
    getAll: jest.fn(),
    remove: jest.fn(),
  },
}));

jest.mock("@/stores/authStore", () => ({
  __esModule: true,
  default: { getState: jest.fn() },
}));

jest.mock("@/stores/settingsStore", () => ({
  useSettingsStore: { getState: jest.fn(() => ({ apiBaseUrl: "" })) },
}));

const makeRecord = (overrides: Partial<PlayRecord> = {}): PlayRecord => ({
  title: "庆余年 第二季",
  source_name: "非凡影视",
  cover: "poster.jpg",
  index: 1,
  total_episodes: 36,
  play_time: 100,
  total_time: 1000,
  save_time: 100,
  year: "2019",
  ...overrides,
});

describe("normalizePlayRecordYear / normalizePlayRecordSourceFamily", () => {
  it("年份提取 4 位年份，无法识别时按缺失处理", () => {
    expect(normalizePlayRecordYear("2019")).toBe("2019");
    expect(normalizePlayRecordYear("2019年")).toBe("2019");
    expect(normalizePlayRecordYear("未知")).toBe("");
    expect(normalizePlayRecordYear(undefined)).toBe("");
  });

  it("源名归一后同源镜像可识别", () => {
    expect(normalizePlayRecordSourceFamily("非凡影视")).toBe("非凡");
    expect(normalizePlayRecordSourceFamily("量子资源")).toBe("量子");
    expect(normalizePlayRecordSourceFamily("", "ffzy5")).toBe("ffzy5");
  });
});

describe("buildContinueWatchingItems", () => {
  it("归一化标题 + 年份相同只保留最近一条进度", () => {
    const source = buildContinueWatchingItems({
      "srcA+1": makeRecord({
        title: "庆余年 第二季",
        year: "2019",
        save_time: 100,
        play_time: 100,
        source_name: "源A",
      }),
      "srcB+2": makeRecord({
        title: "庆余年第二季",
        year: "2019年",
        save_time: 200,
        play_time: 500,
        source_name: "源B",
      }),
    });

    expect(source).toHaveLength(1);
    expect(source[0].source).toBe("srcB");
    expect(source[0].id).toBe("2");
    expect(source[0].play_time).toBe(500);
    expect(source[0].lastPlayed).toBe(200);
  });

  it("同标题不同年份保留两条，并按最近播放排序", () => {
    const source = buildContinueWatchingItems({
      "srcA+1": makeRecord({ title: "三体", year: "2023", save_time: 100 }),
      "srcB+2": makeRecord({ title: "三体", year: "2024", save_time: 200 }),
    });

    expect(source.map((item) => item.year)).toEqual(["2024", "2023"]);
  });

  it("缺年份时同源家族镜像合并，不同源家族不合并", () => {
    const sameFamily = buildContinueWatchingItems({
      "srcA+1": makeRecord({
        title: "无名电影",
        year: "",
        source_name: "非凡影视",
        save_time: 100,
      }),
      "srcB+2": makeRecord({
        title: "无名电影",
        year: "",
        source_name: "影视|非凡[直连]",
        save_time: 200,
      }),
    });
    expect(sameFamily).toHaveLength(1);
    expect(sameFamily[0].source).toBe("srcB");

    const differentFamilies = buildContinueWatchingItems({
      "srcA+1": makeRecord({
        title: "无名电影",
        year: "",
        source_name: "非凡影视",
        save_time: 100,
      }),
      "srcB+2": makeRecord({
        title: "无名电影",
        year: "",
        source_name: "量子资源",
        save_time: 200,
      }),
    });
    expect(differentFamilies).toHaveLength(2);
  });

  it("一边有年份一边缺年份时，同源家族算同一条", () => {
    const source = buildContinueWatchingItems({
      "srcA+1": makeRecord({
        title: "流浪地球2",
        year: "2023",
        source_name: "非凡影视",
        save_time: 100,
      }),
      "srcB+2": makeRecord({
        title: "流浪地球2",
        year: "",
        source_name: "非凡",
        save_time: 200,
      }),
    });

    expect(source).toHaveLength(1);
    expect(source[0].source).toBe("srcB");
  });

  it("id 含 + 时能正确还原 source/id，且进度除零保护", () => {
    const source = buildContinueWatchingItems({
      "src+abc+def": makeRecord({
        title: "片名",
        year: "2024",
        total_time: 0,
        play_time: 50,
      }),
    });

    expect(source).toHaveLength(1);
    expect(source[0].source).toBe("src");
    expect(source[0].id).toBe("abc+def");
    expect(source[0].progress).toBe(0);
  });
});
