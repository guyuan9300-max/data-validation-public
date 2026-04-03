import { useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Switch,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { ArrowLeft, ChevronRight } from "lucide-react-native";
import { useAppChromeInsets } from "../lib/app-chrome";
import { colors, spacing, fontSize, borderRadius, shadow } from "../lib/theme";

interface SettingsCalendarProps {
  readonly onClose: () => void;
}

export default function SettingsCalendar({ onClose }: SettingsCalendarProps) {
  const chrome = useAppChromeInsets();
  const [hideNonWorkHours, setHideNonWorkHours] = useState(true);

  return (
    <SafeAreaView style={styles.container} edges={["left", "right"]}>
      <View style={[styles.header, { paddingTop: chrome.headerTopPadding }]}>
        <TouchableOpacity onPress={onClose} style={styles.backButton}>
          <ArrowLeft size={22} color={colors.text} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>日历与日程</Text>
        <View style={styles.headerSpacer} />
      </View>

      <View style={[styles.content, { paddingBottom: chrome.screenBottomPadding }]}>
        <Text style={styles.sectionTitle}>视图设置</Text>
        <View style={[styles.card, shadow.card]}>
          <View style={styles.row}>
            <View style={styles.rowTextContainer}>
              <Text style={styles.rowTitle}>隐藏非工作时段</Text>
              <Text style={styles.rowSubtitle}>工作时间 09:00 - 18:00</Text>
            </View>
            <Switch
              value={hideNonWorkHours}
              onValueChange={setHideNonWorkHours}
              trackColor={{ false: colors.border, true: colors.brandLight }}
              thumbColor={colors.surface}
            />
          </View>

          <View style={styles.separator} />

          <TouchableOpacity style={styles.row}>
            <View style={styles.rowTextContainer}>
              <Text style={styles.rowTitle}>每周起始日</Text>
            </View>
            <View style={styles.rowRight}>
              <Text style={styles.rowValue}>星期一</Text>
              <ChevronRight size={22} color={colors.textTertiary} />
            </View>
          </TouchableOpacity>
        </View>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    backgroundColor: colors.surface,
    borderBottomWidth: 0.5,
    borderBottomColor: colors.borderLight,
  },
  backButton: {
    width: 36,
    height: 36,
    alignItems: "center",
    justifyContent: "center",
  },
  backIcon: {
    fontSize: 22,
    color: colors.text,
  },
  headerTitle: {
    flex: 1,
    textAlign: "center",
    fontSize: fontSize.lg,
    fontWeight: "700",
    color: colors.text,
  },
  headerSpacer: {
    width: 36,
  },
  content: {
    flex: 1,
    padding: spacing.lg,
  },
  sectionTitle: {
    fontSize: fontSize.sm,
    fontWeight: "600",
    color: colors.textSecondary,
    marginBottom: spacing.sm,
    marginTop: spacing.lg,
    marginLeft: spacing.xs,
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: borderRadius.lg,
    padding: spacing.lg,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: spacing.sm,
  },
  rowTextContainer: {
    flex: 1,
    marginRight: spacing.md,
  },
  rowTitle: {
    fontSize: fontSize.md,
    fontWeight: "600",
    color: colors.text,
  },
  rowSubtitle: {
    fontSize: fontSize.sm,
    color: colors.textSecondary,
    marginTop: 2,
  },
  rowRight: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.xs,
  },
  rowValue: {
    fontSize: fontSize.md,
    color: colors.brand,
    fontWeight: "500",
  },
  chevron: {
    fontSize: 22,
    color: colors.textTertiary,
  },
  separator: {
    height: 0.5,
    backgroundColor: colors.borderLight,
    marginVertical: spacing.xs,
  },
});
