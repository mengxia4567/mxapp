import type { PlayRecord } from "@/services/storage";
import {
  findBestResumeRecord,
  getPlayRecordProgress,
  normalizePlayRecordSourceFamily,
  resolveResumePlayback,
} from "@/utils/playRecords";

const makeRecord = (overrides: Partial<PlayRecord> = {}): PlayRecord => ({
  title: "庆余年 第二季",
  source_name: "非凡影视",
  cover: "poster.jpg",
  index: 3,
  total_episodes: 36,
  play_time: 125,
  total_time: 1000,
  save_time: 100,
  year: "2019",
  ...overrides,
});

describe("findBestResumeRecord", () => {
  it("优先返回 source + id 精确匹配的记录", () => {
    const records = {
      "srcA+42": makeRecord({ title: "别的片名", save_time: 50 }),
      "srcB+42": makeRecord({ title: "庆余年 第二季", save_time: 500 }),
    };

    const match = findBestResumeRecord(records, {
      source: "srcA",
      id: "42",
      title: "庆余年 第二季",
      year: "2019",
      sourceName: "非凡影视",
    });

    expect(match?.exact).toBe(true);
    expect(match?.source).toBe("srcA");
    expect(match?.record.title).toBe("别的片名");
  });

  it("按归一化标题和年份匹配，并优先同源家族", () => {
    const records = {
      "srcA+1": makeRecord({ title: "庆余年第二季", year: "2019", source_name: "量子资源", save_time: 900 }),
      "srcB+2": makeRecord({ title: "庆余年 第二季", year: "2019年", source_name: "非凡影视", save_time: 100 }),
    };

    const match = findBestResumeRecord(records, {
      source: "newSource",
      id: "99",
      title: "庆余年 第二季",
      year: "2019",
      sourceName: "影视|非凡[直连]",
    });

    expect(match?.source).toBe("srcB");
    expect(match?.record.save_time).toBe(100);
  });

  it("同源家族内取 save_time 最新的一条", () => {
    const records = {
      "srcA+1": makeRecord({ source_name: "非凡影视", save_time: 100 }),
      "srcB+2": makeRecord({ source_name: "非凡资源", save_time: 800 }),
    };

    const match = findBestResumeRecord(records, {
      source: "missing",
      id: "0",
      title: "庆余年第二季",
      year: "2019",
      sourceName: "非凡",
    });

    expect(match?.source).toBe("srcB");
  });

  it("年份不一致时不跨源匹配", () => {
    const records = {
      "srcA+1": makeRecord({ title: "三体", year: "2023", source_name: "非同源" }),
    };

    const match = findBestResumeRecord(records, {
      source: "srcB",
      id: "2",
      title: "三体",
      year: "2024",
      sourceName: "另一个源",
    });

    expect(match).toBeNull();
  });

  it("缺年份时允许同源家族镜像匹配", () => {
    const records = {
      "srcA+1": makeRecord({ title: "无名电影", year: "", source_name: "非凡影视", save_time: 200 }),
    };

    const match = findBestResumeRecord(records, {
      source: "srcB",
      id: "2",
      title: "无名电影",
      year: "2024",
      sourceName: "非凡",
    });

    expect(match?.source).toBe("srcA");
  });

  it("id 含 + 时只有第一段是 source", () => {
    const records = {
      "srcA+abc+def": makeRecord({ title: "片名" }),
    };

    const match = findBestResumeRecord(records, {
      source: "srcA",
      id: "abc+def",
      title: "片名",
    });

    expect(match?.source).toBe("srcA");
    expect(match?.id).toBe("abc+def");
  });
});

describe("resolveResumePlayback", () => {
  it("将 1-based 集数转成 0-based 并按集数上限钳制", () => {
    const match = findBestResumeRecord(
      { "srcA+1": makeRecord({ index: 8, play_time: 125, total_time: 500 }) },
      { source: "srcA", id: "1", title: "庆余年 第二季" },
    );

    const resolved = resolveResumePlayback(match, 4);

    expect(resolved).toEqual({
      episodeIndex: 3,
      episodeNumber: 4,
      position: 125000,
      progress: 0.25,
    });
  });

  it("非法进度和缺记录的安全回退", () => {
    expect(resolveResumePlayback(null, 10)).toBeNull();
    expect(resolveResumePlayback(null, 0)).toBeNull();
    expect(getPlayRecordProgress(makeRecord({ total_time: 0 }))).toBe(0);
    expect(normalizePlayRecordSourceFamily("非凡影视")).toBe("非凡");
  });

  it("已接近播完（progress >= 0.97）且有下一集时返回下一集 0 秒", () => {
    const match = findBestResumeRecord(
      { "srcA+1": makeRecord({ index: 2, play_time: 975, total_time: 1000 }) },
      { source: "srcA", id: "1", title: "庆余年 第二季" },
    );

    expect(resolveResumePlayback(match, 4)).toEqual({
      episodeIndex: 2,
      episodeNumber: 3,
      position: 0,
      progress: 0,
    });
  });

  it("progress 恰好 0.97 也进入下一集，低于阈值仍停在当前进度", () => {
    const atThreshold = findBestResumeRecord(
      { "srcA+1": makeRecord({ index: 2, play_time: 970, total_time: 1000 }) },
      { source: "srcA", id: "1", title: "庆余年 第二季" },
    );
    const belowThreshold = findBestResumeRecord(
      { "srcA+2": makeRecord({ index: 2, play_time: 960, total_time: 1000 }) },
      { source: "srcA", id: "2", title: "庆余年 第二季" },
    );

    expect(resolveResumePlayback(atThreshold, 4)).toMatchObject({
      episodeIndex: 2,
      episodeNumber: 3,
      position: 0,
    });
    expect(resolveResumePlayback(belowThreshold, 4)).toEqual({
      episodeIndex: 1,
      episodeNumber: 2,
      position: 960000,
      progress: 0.96,
    });
  });

  it("已接近播完但已是最后一集时返回 null（详情显示立即播放）", () => {
    const lastEpisode = findBestResumeRecord(
      { "srcA+1": makeRecord({ index: 4, play_time: 990, total_time: 1000 }) },
      { source: "srcA", id: "1", title: "庆余年 第二季" },
    );
    const beyondLast = findBestResumeRecord(
      { "srcA+2": makeRecord({ index: 9, play_time: 1000, total_time: 1000 }) },
      { source: "srcA", id: "2", title: "庆余年 第二季" },
    );

    expect(resolveResumePlayback(lastEpisode, 4)).toBeNull();
    expect(resolveResumePlayback(beyondLast, 4)).toBeNull();
  });
});
