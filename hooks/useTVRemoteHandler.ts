import { useCallback, useEffect, useRef } from "react";
import { HWEvent, useTVEventHandler } from "react-native";
import usePlayerStore from "@/stores/playerStore";

const SEEK_STEP = 20 * 1000;
const CONTROLS_TIMEOUT = 5000;

/**
 * 管理 TV 播放器控件的显示/隐藏、遥控器事件和自动隐藏定时器。
 */
export const useTVRemoteHandler = () => {
  const {
    showControls,
    setShowControls,
    showEpisodeModal,
    showSourceModal,
    showSpeedModal,
    showIntroOutroModal,
    loadFailed,
    togglePlayPause,
    seek,
  } = usePlayerStore();

  const controlsTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const fastForwardIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const hasBlockingOverlay =
    showEpisodeModal || showSourceModal || showSpeedModal || showIntroOutroModal || loadFailed;

  const clearControlsTimer = useCallback(() => {
    if (controlsTimer.current) {
      clearTimeout(controlsTimer.current);
      controlsTimer.current = null;
    }
  }, []);

  const clearLongPress = useCallback(() => {
    if (fastForwardIntervalRef.current) {
      clearInterval(fastForwardIntervalRef.current);
      fastForwardIntervalRef.current = null;
    }
  }, []);

  // 重置或启动隐藏控件的定时器；弹窗/失败态下不启动计时器。
  const resetTimer = useCallback(() => {
    clearControlsTimer();
    if (hasBlockingOverlay) return;

    controlsTimer.current = setTimeout(() => {
      controlsTimer.current = null;
      const state = usePlayerStore.getState();
      if (
        state.showEpisodeModal ||
        state.showSourceModal ||
        state.showSpeedModal ||
        state.showIntroOutroModal ||
        state.loadFailed
      ) {
        return;
      }
      setShowControls(false);
    }, CONTROLS_TIMEOUT);
  }, [clearControlsTimer, hasBlockingOverlay, setShowControls]);

  useEffect(() => {
    if (hasBlockingOverlay) {
      clearControlsTimer();
      clearLongPress();
      return;
    }

    if (showControls) {
      clearLongPress();
      resetTimer();
    } else {
      clearControlsTimer();
    }

    return clearControlsTimer;
  }, [clearControlsTimer, clearLongPress, hasBlockingOverlay, resetTimer, showControls]);

  useEffect(() => {
    return () => {
      clearLongPress();
      clearControlsTimer();
    };
  }, [clearControlsTimer, clearLongPress]);

  const handleTVEvent = useCallback(
    (event: HWEvent) => {
      const isLongPressEvent = event.eventType === "longRight" || event.eventType === "longLeft";
      const isLongPressEnd = isLongPressEvent && event.eventKeyAction !== 0;

      // 长按结束（或弹窗/失败态强制中断）必须先清理 interval，再允许早退。
      if (isLongPressEnd || hasBlockingOverlay) {
        clearLongPress();
      }

      if (hasBlockingOverlay) {
        return;
      }

      if (event.eventType === "blur") {
        clearLongPress();
        return;
      }

      if (event.eventType === "focus") {
        return;
      }

      resetTimer();

      if (showControls) {
        // 控制条已显示时，让焦点在控件上移动；不处理后台快进/快退/播放切换。
        clearLongPress();
        return;
      }

      switch (event.eventType) {
        case "select":
          togglePlayPause();
          setShowControls(true);
          break;
        case "left":
          seek(-SEEK_STEP);
          break;
        case "longLeft":
          if (!fastForwardIntervalRef.current && event.eventKeyAction === 0) {
            fastForwardIntervalRef.current = setInterval(() => {
              seek(-SEEK_STEP);
            }, 200);
          }
          break;
        case "right":
          seek(SEEK_STEP);
          break;
        case "longRight":
          if (!fastForwardIntervalRef.current && event.eventKeyAction === 0) {
            fastForwardIntervalRef.current = setInterval(() => {
              seek(SEEK_STEP);
            }, 200);
          }
          break;
        case "down":
          setShowControls(true);
          break;
      }
    },
    [
      clearLongPress,
      hasBlockingOverlay,
      resetTimer,
      seek,
      setShowControls,
      showControls,
      togglePlayPause,
    ],
  );

  useTVEventHandler(handleTVEvent);

  const onScreenPress = () => {
    if (hasBlockingOverlay) {
      clearControlsTimer();
      return;
    }

    const nextShowControls = !showControls;
    setShowControls(nextShowControls);
    if (nextShowControls) {
      resetTimer();
    } else {
      clearControlsTimer();
    }
  };

  return { onScreenPress };
};
