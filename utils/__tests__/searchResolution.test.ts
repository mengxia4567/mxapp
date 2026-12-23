import type { SearchResult } from "../../services/api";
import { groupSearchResults, type MediaGroup } from "../groupSearchResults";
import {
  applyProbedResolution,
  getGroupProbeUrl,
  mergeSearchResults,
  overlayKnownResolutions,
  pruneProbeStateForGroups,
  selectResolutionProbeTargets,
} from "../searchResolution";

const makeEpisodes = (count: number): string[] =>
  Array.from({ length: count }, (_, index) => `https://example.com/${index + 1}.m3u8`);

const makeResult = (overrides: Partial<SearchResult> & { source: string; id: number }): SearchResult => ({
  title: "Dune",
  poster: "https://img.example.com/dune.jpg",
  episodes: makeEpisodes(3),
  source_name: overrides.source,
  year: "2024",
  ...overrides,
});

const makeGroup = (key: string, overrides: Partial<MediaGroup> = {}): MediaGroup => ({
  key,
  title: `Group ${key}`,
  canonicalTitle: `group ${key}`,
  year: "2024",
  mediaType: "tv",
  typeLabel: "TV",
  season: "1",
  poster: "",
  episodes: 1,
  sources: [
    makeResult({
      source: "src",
      id: 1,
      episodes: [`https://example.com/${key}.m3u8`],
    }),
  ],
  sourceCount: 1,
  trailerOnly: false,
  ...overrides,
});

describe("searchResolution", () => {
  it("keeps fast order as a stable prefix while full updates matching entries and appends new ones", () => {
    const full = [
      makeResult({ source: "b", id: 2, title: "Dune" }),
      makeResult({ source: "a", id: 1, title: "Dune (full)" }),
      makeResult({ source: "d", id: 4, title: "Dune (full-only)" }),
    ];
    const fast = [
      makeResult({ source: "c", id: 3, title: "Dune" }),
      makeResult({ source: "a", id: 1, title: "Dune (fast)" }),
      makeResult({ source: "c", id: 3, title: "Dune duplicate" }),
    ];

    const merged = mergeSearchResults(full, fast);

    expect(merged.map((result) => `${result.source}-${result.id}-${result.title}`)).toEqual([
      "c-3-Dune",
      "a-1-Dune (full)",
      "b-2-Dune",
      "d-4-Dune (full-only)",
    ]);
  });

  it("keeps fast entries when full is empty and appends full-only entries when fast is empty", () => {
    const fast = [makeResult({ source: "fast", id: 1, title: "Dune" })];
    const full = [makeResult({ source: "full", id: 2, title: "Dune" })];

    expect(mergeSearchResults([], fast).map((result) => result.source)).toEqual(["fast"]);
    expect(mergeSearchResults(full, []).map((result) => result.source)).toEqual(["full"]);
  });

  it("regroups merged raw results and keeps fast-only sources", () => {
    const full = [
      makeResult({ source: "full", id: 2, title: "Dune", episodes: makeEpisodes(10) }),
    ];
    const fast = [
      makeResult({ source: "fast", id: 1, title: "Dune", episodes: makeEpisodes(3) }),
    ];

    const groups = groupSearchResults(mergeSearchResults(full, fast));

    expect(groups).toHaveLength(1);
    expect(groups[0].episodes).toBe(10);
    expect(groups[0].sources.map((source) => `${source.source}-${source.id}`).sort()).toEqual([
      "fast-1",
      "full-2",
    ]);
  });

  it("finds the first source with an episode URL", () => {
    const group = makeGroup("playable", {
      sources: [
        makeResult({ source: "empty", id: 1, episodes: [] }),
        makeResult({
          source: "ready",
          id: 2,
          episodes: ["https://example.com/ready-1.m3u8"],
        }),
      ],
    });

    expect(getGroupProbeUrl(group)).toBe("https://example.com/ready-1.m3u8");
  });

  it("selects at most the requested number of eligible, unprobed groups in order", () => {
    const groups = [
      makeGroup("resolved", { resolution: "1080p" }),
      makeGroup("empty", { episodes: 0, sources: [makeResult({ source: "empty", id: 1, episodes: [] })] }),
      makeGroup("already"),
      ...Array.from({ length: 14 }, (_, index) => makeGroup(`g-${index}`)),
    ];

    const targets = selectResolutionProbeTargets(groups, new Set(["already"]), 12);

    expect(targets).toHaveLength(12);
    expect(targets[0]).toEqual({ key: "g-0", url: "https://example.com/g-0.m3u8" });
    expect(targets[11].key).toBe("g-11");
    expect(targets.some((target) => ["resolved", "empty", "already"].includes(target.key))).toBe(false);
  });

  it("overlays known real resolutions without overwriting API-provided resolution", () => {
    const groups = [makeGroup("a"), makeGroup("b", { resolution: "720p" })];
    const known = new Map([
      ["a", "1080p"],
      ["b", "1080p"],
    ]);

    const overlaid = overlayKnownResolutions(groups, known);

    expect(overlaid[0].resolution).toBe("1080p");
    expect(overlaid[1].resolution).toBe("720p");
  });

  it("applies a probed resolution only when the group has none yet", () => {
    const groups = [makeGroup("a"), makeGroup("b", { resolution: "720p" })];

    const updated = applyProbedResolution(groups, "a", "1080p");
    const unchanged = applyProbedResolution(updated, "b", "1080p");

    expect(unchanged.find((group) => group.key === "a")?.resolution).toBe("1080p");
    expect(unchanged.find((group) => group.key === "b")?.resolution).toBe("720p");
  });

  it("prunes probe bookkeeping for groups that disappeared after full regrouping", () => {
    const groups = [makeGroup("a"), makeGroup("b")];
    const probed = new Set(["a", "stale"]);
    const queue = [
      { key: "a", url: "https://example.com/a.m3u8" },
      { key: "stale", url: "https://example.com/stale.m3u8" },
      { key: "b", url: "https://example.com/b.m3u8" },
    ];

    const pruned = pruneProbeStateForGroups(groups, probed, queue);

    expect(Array.from(pruned.activeKeys).sort()).toEqual(["a", "b"]);
    expect(Array.from(pruned.probedKeys)).toEqual(["a"]);
    expect(pruned.queue.map((target) => target.key)).toEqual(["a", "b"]);
  });
});
