import { Redirect } from "expo-router";

/** 音乐后端已于 2026-12-17 下线，旧入口统一回首页。 */
export default function MusicScreen() {
  return <Redirect href="/" />;
}
