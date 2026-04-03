import { Platform } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { spacing } from "./theme";

export const webPreviewChrome = {
  topInset: 62,
  bottomInset: 24,
  statusBarHeight: 56,
  islandWidth: 124,
  islandHeight: 34,
  islandTop: 10,
  horizontalPadding: 18,
} as const;

const WEB_PREVIEW_TOP_INSET = webPreviewChrome.topInset;
const WEB_PREVIEW_BOTTOM_INSET = webPreviewChrome.bottomInset;

export function useAppChromeInsets() {
  const insets = useSafeAreaInsets();
  const topInset = Math.max(insets.top, Platform.OS === "web" ? WEB_PREVIEW_TOP_INSET : 0);
  const bottomInset = Math.max(insets.bottom, Platform.OS === "web" ? WEB_PREVIEW_BOTTOM_INSET : 0);

  return {
    rawInsets: insets,
    topInset,
    bottomInset,
    headerTopPadding: topInset + spacing.md,
    screenTopPadding: topInset + spacing.lg,
    screenBottomPadding: bottomInset + spacing.lg,
    overlayBottomPadding: bottomInset + spacing.lg,
    floatingMenuTopInset: topInset + 48,
    tabBarHeight: 72 + bottomInset,
    tabBarPaddingBottom: bottomInset + spacing.sm,
    tabBarPaddingTop: spacing.sm,
  };
}
