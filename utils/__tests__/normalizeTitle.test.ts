import type { SearchResult } from "../../services/api";
import {
  matchSearchResultsByTitle,
  normalizeTitle,
  isTrailerTitle,
} from "../normalizeTitle";

const makeResult = (
  source: string,
  title: string,
  episodes = 1,
): SearchResult => ({
  id: 1,
  title,
  poster: "",
  episodes: Array.from({ length: episodes }, (_, i) => `https://e/${i}.m3u8`),
  source,
  source_name: source,
  year: "2024",
});

describe("normalizeTitle / matchSearchResultsByTitle", () => {
  it("归一化去空格和常见标点", () => {
    expect(normalizeTitle("庆余年 第二季")).toBe("庆余年第二季");
    expect(normalizeTitle("庆余年·第二季（2024）")).toBe("庆余年第二季2024");
    expect(normalizeTitle("  Foo - Bar: Baz ")).toBe("foobarbaz");
  });

  it("预告片识别", () => {
    expect(isTrailerTitle("庆余年 第二季[预告片]")).toBe(true);
    expect(isTrailerTitle("庆余年第二季")).toBe(false);
  });

  it("带空格的查询能匹配无空格的 36 集正片，并剔除预告片", () => {
    const results = [
      makeResult("bfzy", "庆余年 第二季[预告片]", 1),
      makeResult("hhzyapi", "庆余年第二季", 36),
      makeResult("subo", "庆余年第二季", 36),
      makeResult("other", "庆余年", 46),
      makeResult("other2", "庆余年之大赵逍遥王", 25),
    ];
    const matched = matchSearchResultsByTitle(results, "庆余年 第二季");
    expect(matched.map((r) => r.source)).toEqual(["hhzyapi", "subo"]);
    expect(matched.every((r) => r.episodes.length === 36)).toBe(true);
  });

  it("没有精确标题时退到包含匹配，并按标题长度差排序", () => {
    const results = [
      makeResult("a", "庆余年 第二季 完整版", 36),
      makeResult("b", "庆余年 第二季", 36),
      makeResult("c", "完全不相关", 20),
    ];
    const matched = matchSearchResultsByTitle(results, "庆余年第二季");
    expect(matched[0].source).toBe("b");
    expect(matched.some((r) => r.source === "c")).toBe(false);
  });

  it("同源多结果只保留最佳一条，并优先 preferredSource", () => {
    const results = [
      makeResult("a", "庆余年第二季", 36),
      makeResult("b", "庆余年第二季", 36),
      makeResult("a", "庆余年第二季 预告片", 1),
    ];
    const matched = matchSearchResultsByTitle(results, "庆余年 第二季", "b");
    expect(matched.map((r) => r.source)).toEqual(["b", "a"]);
  });
});
