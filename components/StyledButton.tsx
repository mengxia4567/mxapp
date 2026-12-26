import React, { forwardRef } from "react";
import {
  Animated,
  Pressable,
  StyleSheet,
  StyleProp,
  ViewStyle,
  PressableProps,
  TextStyle,
  View,
  Platform,
} from "react-native";
import { ThemedText } from "./ThemedText";
import { Colors } from "@/constants/Colors";
import { useButtonAnimation } from "@/hooks/useAnimation";
import { useResponsiveLayout } from "@/hooks/useResponsiveLayout";

const colors = Colors.dark;
const SELECTED_BACKGROUND = "#00bb5e";
const SELECTED_TEXT = "#04130b";
const focusShadow: ViewStyle = {
  elevation: 6,
  shadowColor: colors.primary,
  shadowOffset: { width: 0, height: 0 },
  shadowOpacity: 0.9,
  shadowRadius: 12,
};

interface StyledButtonProps extends PressableProps {
  children?: React.ReactNode;
  text?: string;
  variant?: "default" | "primary" | "ghost";
  isSelected?: boolean;
  style?: StyleProp<ViewStyle>;
  buttonStyle?: StyleProp<ViewStyle>;
  textStyle?: StyleProp<TextStyle>;
  focusScale?: number;
}

const variantStyles = {
  default: StyleSheet.create({
    button: {
      backgroundColor: colors.border,
    },
    text: {
      color: colors.text,
    },
    selectedButton: {
      backgroundColor: SELECTED_BACKGROUND,
      borderColor: SELECTED_BACKGROUND,
    },
    focusedButton: {
      backgroundColor: "#1f4934",
      borderColor: colors.primary,
      ...focusShadow,
    },
    focusedText: {
      color: "#ffffff",
    },
    selectedFocusedButton: {
      backgroundColor: SELECTED_BACKGROUND,
      borderColor: "#eafff3",
      ...focusShadow,
    },
    selectedText: {
      color: SELECTED_TEXT,
      fontWeight: "700",
    },
  }),
  primary: StyleSheet.create({
    button: {
      backgroundColor: "transparent",
    },
    text: {
      color: colors.text,
    },
    selectedButton: {
      backgroundColor: SELECTED_BACKGROUND,
      borderColor: SELECTED_BACKGROUND,
    },
    focusedButton: {
      backgroundColor: SELECTED_BACKGROUND,
      borderColor: "#eafff3",
      ...focusShadow,
    },
    focusedText: {
      color: SELECTED_TEXT,
    },
    selectedFocusedButton: {
      backgroundColor: SELECTED_BACKGROUND,
      borderColor: "#eafff3",
      ...focusShadow,
    },
    selectedText: {
      color: SELECTED_TEXT,
      fontWeight: "700",
    },
  }),
  ghost: StyleSheet.create({
    button: {
      backgroundColor: "transparent",
    },
    text: {
      color: colors.text,
    },
    selectedButton: {
      backgroundColor: SELECTED_BACKGROUND,
      borderColor: SELECTED_BACKGROUND,
    },
    focusedButton: {
      backgroundColor: "rgba(0, 187, 94, 0.24)",
      borderColor: colors.primary,
      ...focusShadow,
    },
    focusedText: {
      color: colors.text,
    },
    selectedFocusedButton: {
      backgroundColor: SELECTED_BACKGROUND,
      borderColor: "#eafff3",
      ...focusShadow,
    },
    selectedText: {
      color: SELECTED_TEXT,
      fontWeight: "700",
    },
  }),
};

const styles = StyleSheet.create({
  button: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 8,
    borderWidth: 2,
    borderColor: "transparent",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    alignSelf: "stretch",
    minWidth: 0,
    maxWidth: "100%",
  },
  pressedButton: {
    opacity: 0.82,
    transform: [{ scale: 0.98 }],
  },
  pressedButtonTv: {
    opacity: 0.82,
  },
  disabledButton: {
    opacity: 0.45,
  },
  text: {
    fontSize: 16,
    fontWeight: "500",
    color: colors.text,
  },
  textShrink: {
    flexShrink: 1,
    minWidth: 0,
  },
});

export const StyledButton = forwardRef<View, StyledButtonProps>(
  (
    {
      children,
      text,
      variant = "default",
      isSelected = false,
      style,
      buttonStyle,
      textStyle,
      focusScale = 1.1,
      onFocus,
      onBlur,
      accessibilityRole,
      accessibilityState,
      disabled,
      ...rest
    },
    ref,
  ) => {
    const [isFocused, setIsFocused] = React.useState(false);
    const animationStyle = useButtonAnimation(isFocused, focusScale);
    const deviceType = useResponsiveLayout().deviceType;
    const variantStyle = variantStyles[variant];

    return (
      <Animated.View style={[animationStyle, style]}>
        <Pressable
          android_ripple={
            Platform.isTV || deviceType !== "tv" ? { color: "transparent" } : { color: Colors.dark.link }
          }
          ref={ref}
          {...rest}
          disabled={disabled}
          focusable={rest.focusable ?? !disabled}
          onFocus={(event) => {
            setIsFocused(true);
            onFocus?.(event);
          }}
          onBlur={(event) => {
            setIsFocused(false);
            onBlur?.(event);
          }}
          accessibilityRole={accessibilityRole ?? "button"}
          accessibilityState={{
            ...accessibilityState,
            selected: isSelected || accessibilityState?.selected,
            disabled: Boolean(disabled) || accessibilityState?.disabled,
          }}
          style={({ focused, pressed }) => [
            styles.button,
            variantStyle.button,
            buttonStyle,
            isSelected && variantStyle.selectedButton,
            pressed && (Platform.isTV || deviceType === "tv" ? styles.pressedButtonTv : styles.pressedButton),
            focused && variantStyle.focusedButton,
            focused && isSelected && variantStyle.selectedFocusedButton,
            disabled && styles.disabledButton,
          ]}
        >
          {text ? (
            <ThemedText
              style={[
                styles.text,
                styles.textShrink,
                variantStyle.text,
                isSelected && variantStyle.selectedText,
                isFocused && !isSelected && variantStyle.focusedText,
                textStyle,
              ]}
            >
              {text}
            </ThemedText>
          ) : (
            children
          )}
        </Pressable>
      </Animated.View>
    );
  }
);

StyledButton.displayName = "StyledButton";
