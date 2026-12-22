import type { SearchResult } from "../../services/api";
import { groupSearchResults } from "../groupSearchResults";

type ResultOverrides = Partial<SearchResult> & {
  source: string;
  title: string;
  resolution?: string | null;
};

const makeEpisodes = (count: number): string[] =>
  Array.from({ length: count }, (_, index) => `https://example.com/${index + 1}.m3u8`);

const makeResult = (overrides: ResultOverrides): SearchResult & { resolution?: string | null } => ({
  id: 1,
  poster: `https://img.example.com/${encodeURIComponent(overrides.title)}.jpg`,
  episodes: makeEpisodes(36),
  source_name: overrides.source,
  year: "2024",
  type_name: "剧集",
  ...overrides,
});

describe("groupSearchResults", () => {
  it("忽略空格和标点差异", () => {
    const groups = groupSearchResults([
      makeResult({ source: "a", title: "三 体" }),
      makeResult({ source: "b", title: "三体" }),
      makeResult({ source: "c", title: "三·体" }),
    ]);

    expect(groups).toHaveLength(1);
    expect(groups[0].sourceCount).toBe(3);
    expect(groups[0].title).toBe("三 体");
  });

  it("去掉常见发布装饰词后聚合到同一媒体", () => {
    const decorations = ["完整版", "高清", "蓝光", "国语", "粤语", "剧场版", "未删减", "HD", "TC"];
    const results = [
      makeResult({ source: "base", title: "庆余年 第二季" }),
      ...decorations.map((decoration, index) =>
        makeResult({
          source: `src-${index}`,
          title: `庆余年 第二季 ${decoration}`,
        }),
      ),
    ];

    const groups = groupSearchResults(results);

    expect(groups).toHaveLength(1);
    expect(groups[0].title).toBe("庆余年 第二季");
    expect(groups[0].sourceCount).toBe(decorations.length + 1);
    expect(groups[0].episodes).toBe(36);
  });

  it("归一化第一季/第二季/庆余年2，并区分不同季", () => {
    const groups = groupSearchResults([
      makeResult({ source: "s1", title: "庆余年", episodes: makeEpisodes(46) }),
      makeResult({ source: "s2", title: "庆余年 第一季", episodes: makeEpisodes(46) }),
      makeResult({ source: "s3", title: "庆余年 第二季", episodes: makeEpisodes(36) }),
      makeResult({ source: "s4", title: "庆余年2", episodes: makeEpisodes(36) }),
    ]);

    expect(groups).toHaveLength(2);
    const season1 = groups.find((group) => group.season === "1");
    const season2 = groups.find((group) => group.season === "2");
    expect(season1?.sources.map((result) => result.source).sort()).toEqual(["s1", "s2"]);
    expect(season2?.sources.map((result) => result.source).sort()).toEqual(["s3", "s4"]);
  });

  it("不同年份不合并", () => {
    const groups = groupSearchResults([
      makeResult({ source: "a", title: "三体", year: "2023" }),
      makeResult({ source: "b", title: "三体", year: "2024" }),
    ]);

    expect(groups).toHaveLength(2);
    expect(groups.map((group) => group.year)).toEqual(["2023", "2024"]);
  });

  it("上/下分篇保持独立", () => {
    const groups = groupSearchResults([
      makeResult({ source: "a", title: "庆余年 第二季 上" }),
      makeResult({ source: "b", title: "庆余年 第二季 下" }),
    ]);

    expect(groups).toHaveLength(2);
    expect(groups.map((group) => group.title)).toEqual(["庆余年 第二季 上", "庆余年 第二季 下"]);
  });

  it("同标题同年份的电影和剧集分组分开", () => {
    const groups = groupSearchResults([
      makeResult({ source: "movie", title: "庆余年", type_name: "电影", episodes: makeEpisodes(1) }),
      makeResult({ source: "tv", title: "庆余年", type_name: "剧集", episodes: makeEpisodes(36) }),
    ]);

    expect(groups).toHaveLength(2);
    expect(groups.find((group) => group.mediaType === "movie")?.sources.map((result) => result.source)).toEqual([
      "movie",
    ]);
    expect(groups.find((group) => group.mediaType === "tv")?.sources.map((result) => result.source)).toEqual([
      "tv",
    ]);
  });

  it("同一媒体有正片时剔除预告片", () => {
    const groups = groupSearchResults([
      makeResult({ source: "trailer", title: "庆余年 第二季 预告片", episodes: makeEpisodes(1) }),
      makeResult({ source: "real", title: "庆余年 第二季", episodes: makeEpisodes(36) }),
    ]);

    expect(groups).toHaveLength(1);
    expect(groups[0].trailerOnly).toBe(false);
    expect(groups[0].sources.map((result) => result.source)).toEqual(["real"]);
  });

  it("没有正片时保留纯预告片分组", () => {
    const groups = groupSearchResults([
      makeResult({ source: "trailer", title: "庆余年 第二季[预告片]", episodes: makeEpisodes(1) }),
    ]);

    expect(groups).toHaveLength(1);
    expect(groups[0].trailerOnly).toBe(true);
    expect(groups[0].sourceCount).toBe(1);
  });

  it("结果中存在任一正片时不展示纯预告片分组", () => {
    const groups = groupSearchResults([
      makeResult({ source: "trailer", title: "流浪地球 第二季[预告片]", episodes: makeEpisodes(1) }),
      makeResult({ source: "real", title: "三体", episodes: makeEpisodes(30) }),
    ]);

    expect(groups.map((group) => group.title)).toEqual(["三体"]);
  });

  it("按正片优先、集数、清晰度排序，并同源去重", () => {
    const groups = groupSearchResults([
      makeResult({ source: "low", title: "三体", episodes: makeEpisodes(12) }),
      makeResult({ source: "high", title: "三体 HD", episodes: makeEpisodes(30) }),
      makeResult({ source: "high", title: "三体 完整版", episodes: makeEpisodes(20) }),
      makeResult({ source: "mid", title: "三体", episodes: makeEpisodes(30) }),
      makeResult({ source: "trailer", title: "三体 预告片", episodes: makeEpisodes(1) }),
    ]);

    expect(groups).toHaveLength(1);
    const group = groups[0];
    expect(group.sourceCount).toBe(3);
    expect(group.episodes).toBe(30);
    expect(group.sources.map((result) => result.source)).toEqual(["high", "mid", "low"]);
    expect(group.sources.find((result) => result.source === "high")?.episodes).toHaveLength(30);
  });

  it("只在数据自带清晰度时生成 resolution，并取最高值", () => {
    const withResolution = groupSearchResults([
      makeResult({ source: "a", title: "三体", resolution: "720p" }),
      makeResult({ source: "b", title: "三体", resolution: "1080p" }),
    ]);
    expect(withResolution[0].resolution).toBe("1080p");

    const withoutResolution = groupSearchResults([makeResult({ source: "a", title: "三体" })]);
    expect(withoutResolution[0].resolution).toBeUndefined();
  });

  it("空结果返回空数组", () => {
    expect(groupSearchResults([])).toEqual([]);
  });
});
