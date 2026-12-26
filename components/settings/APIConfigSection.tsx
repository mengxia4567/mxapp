import React, { useState, useRef, useImperativeHandle, forwardRef, useEffect } from "react";
import { View, TextInput, StyleSheet, Animated, Platform, Pressable, ActivityIndicator } from "react-native";
import { useTVEventHandler } from "react-native";
import { ThemedText } from "@/components/ThemedText";
import { SettingsSection } from "./SettingsSection";
import { useSettingsStore } from "@/stores/settingsStore";
import { useRemoteControlStore } from "@/stores/remoteControlStore";
import { useButtonAnimation } from "@/hooks/useAnimation";
import { Colors } from "@/constants/Colors";
import { useResponsiveLayout } from "@/hooks/useResponsiveLayout";
import { validateApiBaseUrl } from "@/utils/urlValidation";

const CONNECTION_TEST_TIMEOUT_MS = 8000;

type ConnectionTestState =
  | { status: "idle" }
  | { status: "testing" }
  | { status: "success"; message: string }
  | { status: "error"; message: string };

function readNonEmptyString(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function buildConnectionSuccessMessage(payload: unknown): string {
  const config =
    payload && typeof payload === "object" ? (payload as Record<string, unknown>) : {};
  const name = readNonEmptyString(config.SiteName) || readNonEmptyString(config.name);
  const rawVersion = readNonEmptyString(config.Version) || readNonEmptyString(config.version);
  const version = rawVersion ? (/^v/i.test(rawVersion) ? rawVersion : `v${rawVersion}`) : "";
  const details = [name, version].filter(Boolean).join(" · ");

  return details ? `连接成功：${details}` : "连接成功";
}

interface APIConfigSectionProps {
  onChanged: () => void;
  onFocus?: () => void;
  onBlur?: () => void;
  onPress?: () => void;
  hideDescription?: boolean;
}

export interface APIConfigSectionRef {
  setInputValue: (value: string) => void;
}

export const APIConfigSection = forwardRef<APIConfigSectionRef, APIConfigSectionProps>(
  ({ onChanged, onFocus, onBlur, onPress, hideDescription = false }, ref) => {
    const { apiBaseUrl, setApiBaseUrl, remoteInputEnabled } = useSettingsStore();
    const { serverUrl } = useRemoteControlStore();
    const [isInputFocused, setIsInputFocused] = useState(false);
    const [isSectionFocused, setIsSectionFocused] = useState(false);
    const [isTestFocused, setIsTestFocused] = useState(false);
    const [connectionState, setConnectionState] = useState<ConnectionTestState>({
      status: "idle",
    });
    const inputRef = useRef<TextInput>(null);
    const testRequestIdRef = useRef(0);
    const testControllerRef = useRef<AbortController | null>(null);
    const inputAnimationStyle = useButtonAnimation(isSectionFocused, 1.01);
    const deviceType = useResponsiveLayout().deviceType;
    const validation = validateApiBaseUrl(apiBaseUrl);
    const trimmedInput = apiBaseUrl.trim();
    const hasInput = trimmedInput.length > 0;
    const isTesting = connectionState.status === "testing";

    useEffect(() => {
      // 输入地址变化后，旧的测试结果不再对应当前地址
      testRequestIdRef.current += 1;
      testControllerRef.current?.abort();
      testControllerRef.current = null;
      setConnectionState((prev) => (prev.status === "idle" ? prev : { status: "idle" }));
    }, [apiBaseUrl]);

    useEffect(() => {
      return () => {
        testRequestIdRef.current += 1;
        testControllerRef.current?.abort();
      };
    }, []);

    const handleUrlChange = (url: string) => {
      setApiBaseUrl(url);
      onChanged();
    };

    useImperativeHandle(ref, () => ({
      setInputValue: (value: string) => {
        setApiBaseUrl(value);
        onChanged();
      },
    }));

    const handleSectionFocus = () => {
      setIsSectionFocused(true);
      onFocus?.();
    };

    const handleSectionBlur = () => {
      setIsSectionFocused(false);
      onBlur?.();
    };

    // TV遥控器事件处理
    const handleTVEvent = React.useCallback(
      (event: any) => {
        if (isSectionFocused && !isTestFocused && event.eventType === "select") {
          inputRef.current?.focus();
        }
      },
      [isSectionFocused, isTestFocused]
    );

    const handlePress = () => {
      inputRef.current?.focus();
      onPress?.();
    }

    useTVEventHandler(handleTVEvent);

    const handleTestConnection = async () => {
      if (isTesting) return;

      const currentValidation = validateApiBaseUrl(apiBaseUrl);
      if (!currentValidation.valid) {
        setConnectionState({
          status: "error",
          message: currentValidation.error ?? "API 地址无效，请先修正",
        });
        return;
      }

      const requestId = testRequestIdRef.current + 1;
      testRequestIdRef.current = requestId;
      testControllerRef.current?.abort();
      const controller = new AbortController();
      testControllerRef.current = controller;
      const timeoutId = setTimeout(() => controller.abort(), CONNECTION_TEST_TIMEOUT_MS);

      setConnectionState({ status: "testing" });

      try {
        const response = await fetch(`${currentValidation.normalized}/api/server-config`, {
          method: "GET",
          headers: { Accept: "application/json" },
          signal: controller.signal,
        });

        if (!response.ok) {
          let message = `连接失败：服务器返回 HTTP ${response.status}`;
          if (response.status === 404) {
            message = "连接失败：未找到 /api/server-config（HTTP 404），请检查服务器地址";
          } else if (response.status === 401 || response.status === 403) {
            message = `连接失败：服务器拒绝访问（HTTP ${response.status}）`;
          }
          if (testRequestIdRef.current === requestId) {
            setConnectionState({ status: "error", message });
          }
          return;
        }

        let payload: unknown;
        try {
          payload = await response.json();
        } catch {
          if (testRequestIdRef.current === requestId) {
            setConnectionState({
              status: "error",
              message: "连接失败：服务器返回内容不是有效的 JSON",
            });
          }
          return;
        }

        if (testRequestIdRef.current === requestId) {
          setConnectionState({
            status: "success",
            message: buildConnectionSuccessMessage(payload),
          });
        }
      } catch (error) {
        if (testRequestIdRef.current !== requestId) return;

        const errorName = error instanceof Error ? error.name : "";
        const errorMessage = error instanceof Error ? error.message : "";
        const isTimeout =
          controller.signal.aborted ||
          errorName === "AbortError" ||
          errorMessage.toLowerCase().includes("timeout");
        const isNetworkError =
          errorMessage.includes("Network") ||
          errorMessage.includes("Failed to fetch") ||
          errorMessage.includes("fetch failed");

        let message = "连接失败：无法连接到服务器，请检查地址是否正确";
        if (isTimeout) {
          message = "连接失败：请求超时，请检查网络或服务器地址";
        } else if (isNetworkError) {
          message = "连接失败：网络连接失败，请检查网络或服务器地址";
        }
        setConnectionState({ status: "error", message });
      } finally {
        clearTimeout(timeoutId);
        if (testControllerRef.current === controller) {
          testControllerRef.current = null;
        }
      }
    };

    const [selection, setSelection] = useState<{ start: number; end: number }>({
      start: 0,
      end: 0,
    });
    // 当用户手动移动光标或选中文本时，同步到 state（可选）
    const onSelectionChange = ({
      nativeEvent: { selection },
    }: any) => {
      setSelection(selection);
    };

    return (
      <SettingsSection focusable onFocus={handleSectionFocus} onBlur={handleSectionBlur}
        {...Platform.isTV || deviceType === 'tv' ? undefined : { onPress: handlePress }}
      >
        <View style={styles.inputContainer}>
          <View style={styles.titleContainer}>
            <ThemedText style={styles.sectionTitle}>API 地址</ThemedText>
            {!hideDescription && remoteInputEnabled && serverUrl && (
              <ThemedText style={styles.subtitle}>用手机访问 {serverUrl}，可远程输入</ThemedText>
            )}
          </View>
          <Animated.View style={inputAnimationStyle}>
            <TextInput
              ref={inputRef}
              style={[
                styles.input,
                isInputFocused && styles.inputFocused,
                hasInput && !validation.valid && styles.inputInvalid,
              ]}
              value={apiBaseUrl}
              onChangeText={handleUrlChange}
              placeholder="http:// 或 https:// 开头的服务器地址"
              placeholderTextColor="#888"
              autoCapitalize="none"
              autoCorrect={false}
              onFocus={() => {
                setIsInputFocused(true);
                // 将光标移动到文本末尾
                const end = apiBaseUrl.length;
                setSelection({ start: end, end: end });
                // 有时需要延迟一下，让系统先完成 focus 再设置 selection
                //（在 Android 上更可靠）
                setTimeout(() => {
                  // 对于受控的 selection 已经生效，这里仅作保险
                  inputRef.current?.setNativeProps({ selection: { start: end, end: end } });
                }, 0);
              }}
              selection={selection}
              onSelectionChange={onSelectionChange} // 可选

              onBlur={() => setIsInputFocused(false)}
            />
          </Animated.View>
          {validation.valid ? (
            <ThemedText style={styles.validationSuccess}>
              {validation.normalized !== trimmedInput
                ? "地址格式有效（保存时去除多余空白与末尾斜杠）"
                : "地址格式有效"}
            </ThemedText>
          ) : (
            <ThemedText style={styles.validationError}>{validation.error}</ThemedText>
          )}
          <View style={styles.testRow}>
            <Pressable
              focusable
              accessibilityRole="button"
              accessibilityLabel="测试连接"
              accessibilityState={{ disabled: isTesting, busy: isTesting }}
              onFocus={() => setIsTestFocused(true)}
              onBlur={() => setIsTestFocused(false)}
              onPress={handleTestConnection}
              style={({ focused }) => [
                styles.testButton,
                (isTestFocused || focused) && styles.testButtonFocused,
                isTesting && styles.testButtonDisabled,
              ]}
            >
              {isTesting && (
                <ActivityIndicator size="small" color="#ffffff" style={styles.testSpinner} />
              )}
              <ThemedText style={styles.testButtonText}>
                {isTesting ? "测试中..." : "测试连接"}
              </ThemedText>
            </Pressable>
          </View>
          {connectionState.status === "success" && (
            <ThemedText style={styles.connectionSuccess}>{connectionState.message}</ThemedText>
          )}
          {connectionState.status === "error" && (
            <ThemedText style={styles.connectionError}>{connectionState.message}</ThemedText>
          )}
        </View>
      </SettingsSection>
    );
  }
);

APIConfigSection.displayName = "APIConfigSection";

const styles = StyleSheet.create({
  titleContainer: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 8,
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: "bold",
    marginRight: 12,
  },
  subtitle: {
    fontSize: 12,
    color: "#888",
    fontStyle: "italic",
  },
  inputContainer: {
    marginBottom: 12,
  },
  label: {
    fontSize: 16,
    marginBottom: 8,
    color: "#ccc",
  },
  input: {
    height: 50,
    borderWidth: 2,
    borderRadius: 8,
    paddingHorizontal: 15,
    fontSize: 16,
    backgroundColor: "#3a3a3c",
    color: "white",
    borderColor: "transparent",
  },
  inputFocused: {
    borderColor: Colors.dark.primary,
    shadowColor: Colors.dark.primary,
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.8,
    shadowRadius: 10,
    elevation: 5,
  },
  inputInvalid: {
    borderColor: "#ff6b6b",
  },
  validationError: {
    fontSize: 12,
    color: "#ff6b6b",
    marginTop: 6,
  },
  validationSuccess: {
    fontSize: 12,
    color: Colors.dark.primary,
    marginTop: 6,
  },
  testRow: {
    flexDirection: "row",
    alignItems: "center",
    marginTop: 12,
  },
  testButton: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    minHeight: 40,
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 8,
    borderWidth: 2,
    borderColor: "#3a3a3c",
    backgroundColor: "#2a2a2c",
  },
  testButtonFocused: {
    borderColor: Colors.dark.primary,
    backgroundColor: "#007AFF10",
  },
  testButtonDisabled: {
    opacity: 0.6,
  },
  testSpinner: {
    marginRight: 8,
  },
  testButtonText: {
    fontSize: 14,
    fontWeight: "600",
  },
  connectionSuccess: {
    fontSize: 13,
    color: Colors.dark.primary,
    marginTop: 8,
  },
  connectionError: {
    fontSize: 13,
    color: "#ff6b6b",
    marginTop: 8,
  },
});
