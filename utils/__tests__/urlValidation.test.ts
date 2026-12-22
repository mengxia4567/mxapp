import { validateApiBaseUrl, validateVodProxyUrl } from "../urlValidation";

describe("validateApiBaseUrl", () => {
  it("接受 http/https 地址并去掉末尾斜杠和首尾空白", () => {
    expect(validateApiBaseUrl("http://example.com")).toEqual({
      valid: true,
      normalized: "http://example.com",
      error: null,
    });
    expect(validateApiBaseUrl("  HTTPS://Example.COM:8443/api///  ")).toEqual({
      valid: true,
      normalized: "https://example.com:8443/api",
      error: null,
    });
    expect(validateApiBaseUrl("https://api.example.com/v1/")).toEqual({
      valid: true,
      normalized: "https://api.example.com/v1",
      error: null,
    });
  });

  it("接受 IPv4、localhost 和 IPv6 主机", () => {
    expect(validateApiBaseUrl("http://192.168.1.10:8080/")).toEqual({
      valid: true,
      normalized: "http://192.168.1.10:8080",
      error: null,
    });
    expect(validateApiBaseUrl("http://localhost:3000")).toEqual({
      valid: true,
      normalized: "http://localhost:3000",
      error: null,
    });
    expect(validateApiBaseUrl("http://[::1]:8080/")).toEqual({
      valid: true,
      normalized: "http://[::1]:8080",
      error: null,
    });
  });

  it("要求 API 地址非空且必须以 http:// 或 https:// 开头", () => {
    expect(validateApiBaseUrl("")).toMatchObject({
      valid: false,
      error: "请输入 API 地址",
    });
    expect(validateApiBaseUrl("   ")).toMatchObject({
      valid: false,
      error: "请输入 API 地址",
    });
    expect(validateApiBaseUrl("example.com")).toMatchObject({
      valid: false,
    });
    expect(validateApiBaseUrl("example.com").error).toContain("http:// 或 https://");
    expect(validateApiBaseUrl("ftp://example.com")).toMatchObject({
      valid: false,
    });
  });

  it("拒绝缺少主机、非法主机名和非法端口", () => {
    expect(validateApiBaseUrl("http://")).toMatchObject({ valid: false });
    expect(validateApiBaseUrl("http:///api")).toMatchObject({ valid: false });
    expect(validateApiBaseUrl("http://:8080")).toMatchObject({ valid: false });
    expect(validateApiBaseUrl("http://example..com")).toMatchObject({ valid: false });
    expect(validateApiBaseUrl("http://-bad.com")).toMatchObject({ valid: false });
    expect(validateApiBaseUrl("http://bad_.com")).toMatchObject({ valid: false });
    expect(validateApiBaseUrl("http://999.999.999.999")).toMatchObject({ valid: false });

    const portError = "端口号必须是 1-65535 的数字";
    expect(validateApiBaseUrl("http://example.com:")).toMatchObject({ valid: false });
    expect(validateApiBaseUrl("http://example.com:").error).toContain(portError);
    expect(validateApiBaseUrl("http://example.com:abc").error).toContain(portError);
    expect(validateApiBaseUrl("http://example.com:0").error).toContain(portError);
    expect(validateApiBaseUrl("http://example.com:65536").error).toContain(portError);
    expect(validateApiBaseUrl("http://example.com:80:90")).toMatchObject({ valid: false });
  });

  it("拒绝空格、查询参数、片段和用户信息", () => {
    expect(validateApiBaseUrl("https://foo bar.com")).toMatchObject({ valid: false });
    expect(validateApiBaseUrl("https://example.com/api?x=1")).toMatchObject({ valid: false });
    expect(validateApiBaseUrl("https://example.com/#hash")).toMatchObject({ valid: false });
    expect(validateApiBaseUrl("https://user:pass@example.com")).toMatchObject({ valid: false });
    expect(validateApiBaseUrl("https://example.com\\api")).toMatchObject({ valid: false });
  });
});

describe("validateVodProxyUrl", () => {
  it("允许留空（可选）", () => {
    expect(validateVodProxyUrl("")).toEqual({
      valid: true,
      normalized: "",
      error: null,
    });
    expect(validateVodProxyUrl("   ")).toEqual({
      valid: true,
      normalized: "",
      error: null,
    });
  });

  it("非空时接受 http/https 并去掉末尾斜杠", () => {
    expect(validateVodProxyUrl("https://proxy.example.com/")).toEqual({
      valid: true,
      normalized: "https://proxy.example.com",
      error: null,
    });
    expect(validateVodProxyUrl("http://10.0.0.2:8888/path/")).toEqual({
      valid: true,
      normalized: "http://10.0.0.2:8888/path",
      error: null,
    });
  });

  it("非空时必须含协议且主机/端口合法", () => {
    expect(validateVodProxyUrl("proxy.example.com")).toMatchObject({
      valid: false,
    });
    expect(validateVodProxyUrl("ftp://proxy.example.com")).toMatchObject({
      valid: false,
    });
    expect(validateVodProxyUrl("http://")).toMatchObject({ valid: false });
    expect(validateVodProxyUrl("http://proxy.example.com:99999")).toMatchObject({
      valid: false,
    });
    expect(validateVodProxyUrl("http://bad host")).toMatchObject({ valid: false });
  });
});
