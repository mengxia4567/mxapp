/**
 * 系统把外部链接交给路由之前的改写入口。
 *
 * 音乐模块已下线：历史通知栏卡片（`trackplayer://notification.click`）不再有页面可去，
 * 冷启动回首页，运行中留在当前页。
 */
export function redirectSystemPath({ path, initial }: { path: string; initial: boolean }): string {
  if (path.includes("notification.click")) {
    return initial ? "/" : "";
  }
  return path;
}
