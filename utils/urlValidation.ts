/**
 * 纯 URL 校验（不依赖 React Native 的 URL polyfill，可单测）。
 *
 * 规则：
 * - API 地址必填，且必须以 http:// 或 https:// 开头；
 * - 播放代理地址可选，非空时同样必须是 http/https；
 * - 主机名 / IPv4 / [IPv6] 与端口（1-65535）必须合法；
 * - 规范化时去掉首尾空白和末尾斜杠。
 */

export interface UrlValidationResult {
  valid: boolean;
  /** 有效时为规范化后的地址；无效时为去掉首尾空白后的原输入 */
  normalized: string;
  error: string | null;
}

const SCHEME_PATTERN = /^(https?):\/\//i;
const HOSTNAME_LABEL_PATTERN = /^[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?$/;
const CONTROL_OR_SPACE_PATTERN = /[\s\u0000-\u001f\u007f]/;

function invalid(message: string, trimmed: string): UrlValidationResult {
  return { valid: false, normalized: trimmed, error: message };
}

function isIPv4(host: string): boolean {
  const parts = host.split(".");
  if (parts.length !== 4) return false;

  return parts.every((part) => {
    if (!/^\d{1,3}$/.test(part)) return false;
    const value = Number(part);
    return value >= 0 && value <= 255;
  });
}

function isIPv6Literal(host: string): boolean {
  if (!host.startsWith("[") || !host.endsWith("]")) return false;

  const inner = host.slice(1, -1);
  if (!inner || !/^[0-9a-fA-F:.]+$/.test(inner) || !inner.includes(":")) return false;

  const firstCompression = inner.indexOf("::");
  if (firstCompression !== -1 && firstCompression !== inner.lastIndexOf("::")) {
    return false;
  }

  if (firstCompression === -1) {
    const groups = inner.split(":");
    return groups.length === 8 && groups.every((group) => /^[0-9a-fA-F]{1,4}$/.test(group));
  }

  const [left, right] = inner.split("::");
  const leftGroups = left ? left.split(":") : [];
  const rightGroups = right ? right.split(":") : [];
  const allGroups = [...leftGroups, ...rightGroups];

  return (
    allGroups.every((group) => /^[0-9a-fA-F]{1,4}$/.test(group)) &&
    allGroups.length < 8
  );
}

function isValidHost(host: string): boolean {
  if (!host) return false;
  if (host.startsWith("[") || host.endsWith("]")) {
    return isIPv6Literal(host);
  }
  if (host.length > 253) return false;

  const labels = host.split(".");
  const allNumeric = labels.every((label) => /^\d+$/.test(label));
  if (allNumeric) {
    return isIPv4(host);
  }

  return labels.every((label) => HOSTNAME_LABEL_PATTERN.test(label));
}

function validateHttpUrl(
  raw: string,
  label: string,
  options: { required: boolean; emptyMessage?: string },
): UrlValidationResult {
  const trimmed = (raw ?? "").trim();
  if (!trimmed) {
    if (!options.required) {
      return { valid: true, normalized: "", error: null };
    }
    return invalid(options.emptyMessage ?? `请输入${label}`, trimmed);
  }

  if (CONTROL_OR_SPACE_PATTERN.test(trimmed)) {
    return invalid(`${label}不能包含空格或控制字符`, trimmed);
  }
  if (trimmed.includes("\\")) {
    return invalid(`${label}不能包含反斜杠`, trimmed);
  }

  const schemeMatch = trimmed.match(SCHEME_PATTERN);
  if (!schemeMatch) {
    return invalid(`${label}必须以 http:// 或 https:// 开头`, trimmed);
  }

  const scheme = schemeMatch[1].toLowerCase();
  const afterScheme = trimmed.slice(schemeMatch[0].length);
  const authorityMatch = afterScheme.match(/^([^/?#]*)(.*)$/);
  const authority = authorityMatch ? authorityMatch[1] : "";
  const rest = authorityMatch ? authorityMatch[2] : "";

  if (!authority) {
    return invalid(`${label}缺少主机地址`, trimmed);
  }
  if (authority.includes("@")) {
    return invalid(`${label}不能包含用户名或密码`, trimmed);
  }
  if (rest.includes("?") || rest.includes("#")) {
    return invalid(`${label}不能包含查询参数或 # 片段`, trimmed);
  }

  let host = "";
  let port = "";
  let hasPort = false;

  if (authority.startsWith("[")) {
    const closingIndex = authority.indexOf("]");
    if (closingIndex === -1) {
      return invalid(`${label}的主机地址格式不正确`, trimmed);
    }
    host = authority.slice(0, closingIndex + 1);
    const portPart = authority.slice(closingIndex + 1);
    if (portPart) {
      if (!portPart.startsWith(":")) {
        return invalid(`${label}的主机或端口格式不正确`, trimmed);
      }
      hasPort = true;
      port = portPart.slice(1);
    }
  } else {
    const colonCount = authority.split(":").length - 1;
    if (colonCount > 1) {
      return invalid(`${label}的主机或端口格式不正确`, trimmed);
    }
    if (colonCount === 1) {
      const separatorIndex = authority.indexOf(":");
      host = authority.slice(0, separatorIndex);
      port = authority.slice(separatorIndex + 1);
      hasPort = true;
    } else {
      host = authority;
    }
  }

  if (!host) {
    return invalid(`${label}缺少主机地址`, trimmed);
  }
  if (!isValidHost(host)) {
    return invalid(`${label}的主机地址格式不正确`, trimmed);
  }
  if (hasPort) {
    if (!/^\d+$/.test(port)) {
      return invalid(`${label}的端口号必须是 1-65535 的数字`, trimmed);
    }
    const portNumber = Number(port);
    if (!Number.isInteger(portNumber) || portNumber < 1 || portNumber > 65535) {
      return invalid(`${label}的端口号必须是 1-65535 的数字`, trimmed);
    }
  }

  const normalized = `${scheme}://${host.toLowerCase()}${hasPort ? `:${port}` : ""}${rest}`.replace(
    /\/+$/,
    "",
  );

  return { valid: true, normalized, error: null };
}

/** 校验 API 地址（必填；只接受 http/https；返回去掉末尾斜杠的规范化地址） */
export function validateApiBaseUrl(input: string): UrlValidationResult {
  return validateHttpUrl(input, "API 地址", {
    required: true,
    emptyMessage: "请输入 API 地址",
  });
}

/** 校验点播代理地址（可选；留空合法；非空时必须 http/https） */
export function validateVodProxyUrl(input: string): UrlValidationResult {
  return validateHttpUrl(input, "代理地址", { required: false });
}
