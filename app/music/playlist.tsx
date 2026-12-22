import { Redirect } from "expo-router";

/** 音乐后端已下线，旧歌单/榜单直达链接统一回首页。 */
export default function MusicPlaylistScreen() {
  return <Redirect href="/" />;
}
