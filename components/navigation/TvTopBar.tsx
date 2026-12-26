import React, { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { usePathname, useRouter } from "expo-router";
import type { LucideIcon } from "lucide-react-native";
import {
  Film,
  Heart,
  Home,
  Mic,
  Radio,
  Search,
  Settings,
  Sparkles,
  Tv,
} from "lucide-react-native";
import { useResponsiveLayout } from "@/hooks/useResponsiveLayout";
import { navigateTopLevel, type TopLevelRoute } from "@/utils/topLevelNav";
import { Colors } from "@/constants/Colors";
import useHomeStore from "@/stores/homeStore";

interface NavItem {
  label: string;
  route: TopLevelRoute;
  icon: LucideIcon;
  categoryTitle?: string;
}

const NAV_ITEMS: NavItem[] = [
  { label: "搜索", route: "/search", icon: Search },
  { label: "首页", route: "/", icon: Home },
  { label: "电影", route: "/", icon: Film, categoryTitle: "电影" },
  { label: "剧集", route: "/", icon: Tv, categoryTitle: "电视剧" },
  { label: "动漫", route: "/", icon: Sparkles, categoryTitle: "动漫" },
  { label: "综艺", route: "/", icon: Mic, categoryTitle: "综艺" },
  { label: "直播", route: "/live", icon: Radio },
  { label: "收藏", route: "/favorites", icon: Heart },
  { label: "设置", route: "/settings", icon: Settings },
];

/** 窄屏（<760dp）折叠分类入口，仅保留一级导航并等宽铺开，避免溢出。 */
const NARROW_NAV_ITEMS: NavItem[] = [
  { label: "首页", route: "/", icon: Home },
  { label: "搜索", route: "/search", icon: Search },
  { label: "直播", route: "/live", icon: Radio },
  { label: "收藏", route: "/favorites", icon: Heart },
  { label: "设置", route: "/settings", icon: Settings },
];

const CATEGORY_TITLES = NAV_ITEMS.map((item) => item.categoryTitle).filter(
  (title): title is string => Boolean(title),
);

function TvNavItem({
  item,
  active,
  onPress,
  compact,
  narrow,
}: {
  item: NavItem;
  active: boolean;
  onPress: () => void;
  compact: boolean;
  narrow: boolean;
}) {
  const [focused, setFocused] = useState(false);
  const Icon = item.icon;

  return (
    <Pressable
      focusable
      onPress={onPress}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      accessibilityLabel={item.label}
      style={({ focused: isPressableFocused }) => [
        narrow ? styles.navItemNarrow : compact ? styles.navItemCompact : styles.navItem,
        active && styles.navItemActive,
        (focused || isPressableFocused) && styles.navItemFocused,
      ]}
    >
      <View
        pointerEvents="none"
        style={[styles.navItemContent, compact && styles.navItemContentCompact]}
      >
        <Icon
          size={compact ? 16 : 22}
          color={active || focused ? "#FFFFFF" : "#A6B2AC"}
          strokeWidth={active ? 2.4 : 1.9}
        />
        <Text
          style={[
            styles.navLabel,
            compact && styles.navLabelCompact,
            narrow && styles.navLabelNarrow,
            (active || focused) && styles.navLabelActive,
          ]}
          numberOfLines={1}
        >
          {item.label}
        </Text>
      </View>
    </Pressable>
  );
}

/**
 * 电视端统一顶部导航。
 * 只在 TV 设备渲染；手机 / 平板继续使用原有导航。
 */
export default function TvTopBar() {
  const router = useRouter();
  const pathname = usePathname();
  const { deviceType, screenWidth } = useResponsiveLayout();
  const categories = useHomeStore((state) => state.categories);
  const selectedCategory = useHomeStore((state) => state.selectedCategory);
  const selectCategory = useHomeStore((state) => state.selectCategory);

  if (deviceType !== "tv") return null;

  const compact = screenWidth < 1400;
  const narrow = screenWidth < 760;
  const navItems = narrow ? NARROW_NAV_ITEMS : NAV_ITEMS;
  const safeMargin = Math.max(32, Math.round(screenWidth * 0.05));
  const paddingHorizontal = narrow
    ? Math.max(16, Math.round(screenWidth * 0.03))
    : compact
      ? Math.max(24, safeMargin)
      : safeMargin;
  const isCategoryActive = (item: NavItem) => {
    if (pathname !== "/") return false;
    if (item.categoryTitle) return selectedCategory?.title === item.categoryTitle;
    if (item.route === "/") return !CATEGORY_TITLES.includes(selectedCategory?.title || "");
    return false;
  };
  const isItemActive = (item: NavItem) => {
    if (item.categoryTitle) return isCategoryActive(item);
    if (item.route === "/") return isCategoryActive(item);
    return pathname === item.route || pathname.startsWith(`${item.route}/`);
  };

  const handleNavPress = (item: NavItem) => {
    if (item.categoryTitle) {
      const target = categories.find((category) => category.title === item.categoryTitle);
      if (target) selectCategory(target);
      navigateTopLevel(router, "/", pathname);
      return;
    }
    navigateTopLevel(router, item.route, pathname);
  };

  return (
    <View
      style={[
        styles.container,
        compact && styles.containerCompact,
        narrow && styles.containerNarrow,
        { paddingHorizontal },
      ]}
    >
      <View style={[styles.brand, compact && styles.brandCompact, narrow && styles.brandNarrow]}>
        <View style={[styles.brandMark, compact && styles.brandMarkCompact]} />
        <Text
          style={[
            styles.brandText,
            compact && styles.brandTextCompact,
            narrow && styles.brandTextNarrow,
          ]}
          numberOfLines={1}
        >
          福宝观影
        </Text>
      </View>
      <View style={[styles.nav, compact && styles.navCompact, narrow && styles.navNarrow]}>
        {navItems.map((item) => (
          <TvNavItem
            key={`${item.label}-${item.route}`}
            item={item}
            active={narrow && item.route === "/" ? pathname === "/" : isItemActive(item)}
            compact={compact}
            narrow={narrow}
            onPress={() => handleNavPress(item)}
          />
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    height: 78,
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#0B0F0D",
    borderBottomWidth: 1,
    borderBottomColor: "rgba(255,255,255,0.07)",
  },
  containerCompact: {
    height: 64,
  },
  containerNarrow: {
    height: 56,
  },
  brand: {
    minWidth: 210,
    flexDirection: "row",
    alignItems: "center",
  },
  brandCompact: {
    minWidth: 110,
  },
  brandNarrow: {
    minWidth: 96,
  },
  brandMark: {
    width: 12,
    height: 12,
    borderRadius: 6,
    backgroundColor: Colors.dark.primary,
    marginRight: 12,
    shadowColor: Colors.dark.primary,
    shadowOpacity: 0.6,
    shadowRadius: 8,
  },
  brandMarkCompact: {
    width: 10,
    height: 10,
    borderRadius: 5,
    marginRight: 8,
  },
  brandText: {
    color: "#FFFFFF",
    fontSize: 24,
    fontWeight: "700",
  },
  brandTextCompact: {
    fontSize: 18,
  },
  brandTextNarrow: {
    fontSize: 16,
  },
  nav: {
    flex: 1,
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    marginLeft: 14,
  },
  navCompact: {
    gap: 2,
    marginLeft: 8,
    flexShrink: 1,
  },
  navItemContent: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    minWidth: 0,
    maxWidth: "100%",
  },
  navItemContentCompact: {
    gap: 3,
  },
  navNarrow: {
    flex: 1,
    gap: 2,
    marginLeft: 8,
  },
  navItem: {
    height: 46,
    paddingHorizontal: 17,
    borderRadius: 8,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderWidth: 2,
    borderColor: "transparent",
  },
  navItemCompact: {
    height: 40,
    paddingHorizontal: 6,
    borderRadius: 8,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 3,
    borderWidth: 2,
    borderColor: "transparent",
    flexShrink: 1,
    minWidth: 0,
  },
  navItemNarrow: {
    flex: 1,
    minWidth: 0,
    height: 40,
    paddingHorizontal: 4,
    borderRadius: 8,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 3,
    borderWidth: 2,
    borderColor: "transparent",
  },
  navItemActive: {
    backgroundColor: "#17221C",
    borderBottomColor: Colors.dark.primary,
  },
  navItemFocused: {
    borderColor: "#FFFFFF",
    backgroundColor: "#202B25",
  },
  navLabel: {
    color: "#A6B2AC",
    fontSize: 19,
    fontWeight: "600",
  },
  navLabelCompact: {
    fontSize: 14,
  },
  navLabelNarrow: {
    fontSize: 13,
  },
  navLabelActive: {
    color: "#FFFFFF",
  },
});
