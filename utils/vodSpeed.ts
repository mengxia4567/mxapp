/**
 * 点播源的展示文案：清晰度 + 集数。
 *
 * 不再展示「直连/代理速度」：那是单次采样，电视上经常出现「显示直连很快、播放却一直缓冲」
 * 的误判；线路改由播放页手动切换（见 services/vodPath.ts）。
 */

/** 单行摘要：清晰度 · N 集 · 用直连/代理
 *
 * 只展示「链路决策结果」，不展示瞬时 KB/s —— 单次采样在电视上常出现
 * 「显示很快、播放却一直缓冲」的误判（2026-10-17 起去掉数字）。
 */
export const sourceMetaText = (
  resolution: string | null | undefined,
  item?: { path?: "direct" | "proxy" } | null,
  episodes?: number,
): string => {
  const parts = [resolution || "清晰度未知"];
  if (episodes && episodes > 1) parts.push(`${episodes} 集`);
  if (item?.path === "direct") parts.push("用直连");
  else if (item?.path === "proxy") parts.push("用代理");
  return parts.join(" · ");
};
