import React, { ComponentProps } from "react";
import { StyleSheet, Text, View } from "react-native";
import type { LucideIcon } from "lucide-react-native";
import { StyledButton } from "./StyledButton";

type StyledButtonProps = ComponentProps<typeof StyledButton>;

export interface MediaButtonProps
  extends Omit<StyledButtonProps, "children" | "text" | "variant"> {
  icon: LucideIcon;
  label: string;
  badge?: string;
  iconSize?: number;
  labelSize?: number;
  badgeSize?: number;
}

export const MediaButton: React.FC<MediaButtonProps> = ({
  icon: Icon,
  label,
  badge,
  iconSize = 22,
  labelSize = 11,
  badgeSize = 10,
  isSelected = false,
  disabled,
  accessibilityLabel,
  accessibilityState,
  buttonStyle,
  ...props
}) => {
  const iconColor = isSelected ? "#04130b" : disabled ? "#737a80" : "#ffffff";

  return (
    <StyledButton
      {...props}
      variant="ghost"
      isSelected={isSelected}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? `${label}${badge ? `，${badge}` : ""}`}
      accessibilityState={{
        ...accessibilityState,
        selected: isSelected || accessibilityState?.selected,
        disabled: Boolean(disabled) || accessibilityState?.disabled,
      }}
      buttonStyle={[styles.mediaButton, buttonStyle]}
    >
      <View style={styles.content}>
        <View style={[styles.iconSlot, { height: iconSize + 2 }]}>
          <Icon color={iconColor} size={iconSize} strokeWidth={2.2} />
        </View>
        <Text
          style={[
            styles.label,
            { fontSize: labelSize, lineHeight: Math.round(labelSize * 1.3) },
            disabled && styles.disabledText,
            isSelected && styles.selectedText,
          ]}
          numberOfLines={1}
          adjustsFontSizeToFit
          minimumFontScale={0.75}
        >
          {label}
        </Text>
        <Text
          style={[
            styles.badge,
            { fontSize: badgeSize, lineHeight: Math.round(badgeSize * 1.3) },
            disabled && styles.disabledText,
            isSelected && styles.selectedText,
          ]}
          numberOfLines={1}
          adjustsFontSizeToFit
          minimumFontScale={0.75}
        >
          {badge ?? " "}
        </Text>
      </View>
    </StyledButton>
  );
};

const styles = StyleSheet.create({
  mediaButton: {
    width: "100%",
    paddingHorizontal: 4,
    paddingVertical: 8,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  content: {
    width: "100%",
    alignItems: "center",
    justifyContent: "center",
  },
  iconSlot: {
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 3,
  },
  label: {
    color: "#ffffff",
    fontWeight: "600",
    textAlign: "center",
  },
  badge: {
    color: "#d7dde3",
    fontWeight: "600",
    textAlign: "center",
    marginTop: 1,
  },
  selectedText: {
    color: "#04130b",
    fontWeight: "700",
  },
  disabledText: {
    color: "#737a80",
  },
});
