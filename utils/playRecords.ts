import type { PlayRecord } from "@/services/storage";
import { normalizeTitle } from "@/utils/normalizeTitle";

const PLAY_RECORD_YEAR_PATTERN = /(?:19|20)\d{2}/;
const SOURCE_FAMILY_SUFFIX = /(资源站|资源|影视|短剧|点播|影院|采集|高清|网|站)+$/;
const NEAR_FINISHED_PROGRESS = 0.97;

export interface ResumeRecordTarget {
  source?: string | null;
  id?: string | number | null;
  title?: string | null;
  year?: string | null;
  sourceName?: string | null;
}

export interface ResumeRecordMatch {
  key: string;
  source: string;
  id: string;
  record: PlayRecord;
  exact: boolean;
}

export interface ResumePlayback {
  episodeIndex: number;
  episodeNumber: number;
  position: number;
  progress: number;
}

export function parsePlayRecordKey(key: string): { source: string; id: string } {
  const plusIndex = key.indexOf("+");
  if (plusIndex < 0) return { source: key, id: "" };
  return { source: key.slice(0, plusIndex), id: key.slice(plusIndex + 1) };
}

export function normalizePlayRecordYear(year?: string | number | null): string {
  const raw = String(year ?? "").trim();
  if (!raw) return "";
  const match = raw.match(PLAY_RECORD_YEAR_PATTERN);
  return match ? match[0] : "";
}

export function normalizePlayRecordSourceFamily(
  sourceName?: string | null,
  sourceKey?: string | null,
): string {
  const raw = String(sourceName || sourceKey || "")
    .trim()
    .toLowerCase();
  const compact = raw.replace(/[^\u4e00-\u9fffA-Za-z0-9]/g, "");
  const stripped = compact.replace(SOURCE_FAMILY_SUFFIX, "");
  return stripped || String(sourceKey ?? "").trim().toLowerCase();
}

export function samePlayRecordSourceFamily(a: string, b: string): boolean {
  if (!a || !b) return false;
  if (a === b) return true;
  return a.length >= 2 && b.length >= 2 && (a.includes(b) || b.includes(a));
}

export function getPlayRecordProgress(record: PlayRecord): number {
  const total = Number(record.total_time);
  const played = Number(record.play_time);
  if (!Number.isFinite(total) || total <= 0 || !Number.isFinite(played)) return 0;
  return Math.max(0, Math.min(1, played / total));
}

/**
 * Pick the best resume record without mutating storage:
 * 1. exact source + id
 * 2. normalized title + compatible year
 * 3. prefer the same source family, then the latest save_time
 */
export function findBestResumeRecord(
  records: Record<string, PlayRecord> | null | undefined,
  target: ResumeRecordTarget,
): ResumeRecordMatch | null {
  if (!records) return null;

  const targetSource = String(target.source ?? "").trim();
  const targetId = target.id == null ? "" : String(target.id).trim();

  if (targetSource && targetId) {
    const exactKey = `${targetSource}+${targetId}`;
    const exactRecord = records[exactKey];
    if (exactRecord) {
      return {
        key: exactKey,
        source: targetSource,
        id: targetId,
        record: exactRecord,
        exact: true,
      };
    }
  }

  const targetTitle = normalizeTitle(target.title || "");
  if (!targetTitle) return null;

  const targetYear = normalizePlayRecordYear(target.year);
  const targetFamily = normalizePlayRecordSourceFamily(target.sourceName, targetSource);

  const candidates: (ResumeRecordMatch & { sameFamily: boolean; saveTime: number })[] = [];

  for (const [key, record] of Object.entries(records)) {
    if (!record || normalizeTitle(record.title || "") !== targetTitle) continue;

    const { source, id } = parsePlayRecordKey(key);
    const recordYear = normalizePlayRecordYear(record.year);
    const recordFamily = normalizePlayRecordSourceFamily(record.source_name, source);
    const sameFamily = samePlayRecordSourceFamily(targetFamily, recordFamily);

    if (targetYear && recordYear && targetYear !== recordYear) continue;
    // A missing year can only be bridged inside the same source family.
    if ((!targetYear || !recordYear) && !sameFamily) continue;

    candidates.push({
      key,
      source,
      id,
      record,
      exact: false,
      sameFamily,
      saveTime: Number.isFinite(Number(record.save_time)) ? Number(record.save_time) : 0,
    });
  }

  if (candidates.length === 0) return null;

  candidates.sort((a, b) => Number(b.sameFamily) - Number(a.sameFamily) || b.saveTime - a.saveTime);

  const best = candidates[0];
  return {
    key: best.key,
    source: best.source,
    id: best.id,
    record: best.record,
    exact: false,
  };
}

/** Convert a 1-based App record index into a clamped 0-based episode and millisecond position. */
export function resolveResumePlayback(
  match: ResumeRecordMatch | null,
  episodeCount: number,
): ResumePlayback | null {
  if (!match || !Number.isFinite(episodeCount) || episodeCount <= 0) return null;

  const rawIndex = Number(match.record.index);
  const requestedIndex = Number.isFinite(rawIndex) ? Math.floor(rawIndex) - 1 : 0;
  const episodeIndex = Math.max(0, Math.min(requestedIndex, episodeCount - 1));
  const playedSeconds = Number(match.record.play_time);
  const safeSeconds = Number.isFinite(playedSeconds) ? Math.max(0, playedSeconds) : 0;
  const progress = getPlayRecordProgress(match.record);

  // 快播完时不要把用户送回片尾：有下一集直接播下一集开头，否则让详情回到「立即播放」。
  if (progress >= NEAR_FINISHED_PROGRESS) {
    if (episodeIndex >= episodeCount - 1) return null;
    const nextIndex = episodeIndex + 1;
    return {
      episodeIndex: nextIndex,
      episodeNumber: nextIndex + 1,
      position: 0,
      progress: 0,
    };
  }

  return {
    episodeIndex,
    episodeNumber: episodeIndex + 1,
    position: Math.round(safeSeconds * 1000),
    progress,
  };
}
