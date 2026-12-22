import Logger from "@/utils/Logger";
import { SettingsManager } from "@/services/storage";
import { api, getStoredAuthToken } from "@/services/api";
import { parseM3U, Channel } from "@/services/m3u";

const logger = Logger.withTag("M3UFetch");
const M3U_FETCH_TIMEOUT_MS = 10000;
const M3U_TIMEOUT_ERROR_NAME = "M3uTimeoutError";

interface TimedFetchResult {
  response: Response;
  readText: () => Promise<string>;
  cleanup: () => void;
}

function createTimeoutError(): Error {
  const timeoutError = new Error(
    `直播源请求超时（${M3U_FETCH_TIMEOUT_MS / 1000} 秒），请检查网络或订阅地址`,
  );
  timeoutError.name = M3U_TIMEOUT_ERROR_NAME;
  return timeoutError;
}

async function fetchWithTimeout(
  url: string,
  headers: Record<string, string>,
): Promise<TimedFetchResult> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), M3U_FETCH_TIMEOUT_MS);
  try {
    const response = await fetch(url, { headers, signal: controller.signal });
    return {
      response,
      readText: async () => {
        try {
          return await response.text();
        } catch (error) {
          if (controller.signal.aborted) {
            throw createTimeoutError();
          }
          throw error;
        }
      },
      cleanup: () => clearTimeout(timeout),
    };
  } catch (error) {
    clearTimeout(timeout);
    if (controller.signal.aborted) {
      throw createTimeoutError();
    }
    throw error;
  }
}

/** 取 URL 的 origin（协议+主机+端口），解析失败返回空串 */
function originOf(u: string): string {
  const m = (u || "").trim().match(/^(https?:\/\/[^/?#]+)/i);
  return m ? m[1].toLowerCase() : "";
}

/**
 * 直播源清单已不再公开（服务端校验登录令牌）。
 * 仅当直播源地址与「播放代理 / 服务器地址」同源时才附带令牌，
 * 避免用户填了第三方订阅地址时把登录令牌发给别人。
 */
export async function buildAuthHeaders(m3uUrl: string): Promise<Record<string, string>> {
  try {
    const s = await SettingsManager.get();
    const target = originOf(m3uUrl);
    const trusted = [s?.vodProxyUrl, s?.apiBaseUrl].map((x) => originOf(x || "")).filter(Boolean);
    if (!target || !trusted.includes(target)) return {};
    const token = await getStoredAuthToken();
    return token ? { Authorization: `Token ${token}` } : {};
  } catch {
    return {};
  }
}

function httpErrorMessage(response: Response): string {
  if (response.status === 401) {
    return "直播源认证失败（HTTP 401），请检查登录状态后重试";
  }
  if (response.status === 403) {
    return "无权访问直播源（HTTP 403），请检查账号权限或订阅地址";
  }
  if (response.status === 404) {
    return "直播源不存在（HTTP 404），请检查订阅地址";
  }
  if (response.status >= 500) {
    return `直播源服务暂时不可用（HTTP ${response.status}），请稍后重试`;
  }
  const statusText = response.statusText ? ` ${response.statusText}` : "";
  return `直播源请求失败（HTTP ${response.status}${statusText}）`;
}

export const fetchAndParseM3u = async (m3uUrl: string): Promise<Channel[]> => {
  const url = (m3uUrl || "").trim();
  if (!url) {
    throw new Error("未配置直播源，请前往设置填写直播源地址");
  }
  if (!/^https?:\/\//i.test(url)) {
    throw new Error("直播源地址无效，请填写以 http:// 或 https:// 开头的订阅地址");
  }

  let timed: TimedFetchResult;
  try {
    timed = await fetchWithTimeout(url, await buildAuthHeaders(url));
  } catch (error) {
    logger.warn("Failed to fetch M3U:", error);
    if (error instanceof Error && error.name === M3U_TIMEOUT_ERROR_NAME) {
      throw error;
    }
    throw new Error("无法连接直播源，请检查网络连接和订阅地址");
  }

  if (timed.response.status === 401) {
    // 令牌过期：走统一会话自愈（续期 / 静默重登），成功后重试一次
    timed.cleanup();
    const recovered = await api.triggerAuthRecovery().catch(() => false);
    if (!recovered) {
      throw new Error("直播源认证失败（HTTP 401），请检查登录状态后重试");
    }
    try {
      timed = await fetchWithTimeout(url, await buildAuthHeaders(url));
    } catch (error) {
      logger.warn("Failed to retry M3U fetch:", error);
      if (error instanceof Error && error.name === M3U_TIMEOUT_ERROR_NAME) {
        throw error;
      }
      throw new Error("无法连接直播源，请检查网络连接和订阅地址");
    }
  }

  let m3uText: string;
  try {
    if (!timed.response.ok) {
      logger.warn(
        `Failed to fetch M3U: HTTP ${timed.response.status} ${timed.response.statusText}`,
      );
      throw new Error(httpErrorMessage(timed.response));
    }
    try {
      m3uText = await timed.readText();
    } catch (error) {
      logger.warn("Failed to read M3U response:", error);
      if (error instanceof Error && error.name === M3U_TIMEOUT_ERROR_NAME) {
        throw error;
      }
      throw new Error("读取直播源内容失败，请稍后重试");
    }
  } finally {
    timed.cleanup();
  }

  if (!m3uText.trim()) {
    throw new Error("直播源内容为空，请检查订阅地址");
  }

  try {
    const channels = parseM3U(m3uText);
    if (channels.length === 0) {
      throw new Error("NO_CHANNELS");
    }
    return channels;
  } catch (error) {
    logger.warn("Failed to parse M3U:", error);
    throw new Error("直播源解析失败：未找到可播放频道，请检查订阅地址格式");
  }
};
