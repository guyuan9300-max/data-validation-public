import { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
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
import { fetchTaskSettings, updateTaskSettings } from "../lib/api";
import * as cache from "../lib/cache";

interface SettingsTasksProps {
  readonly onClose: () => void;
}

type PriorityLevel = "high" | "normal" | "low";

const PRIORITY_OPTIONS: ReadonlyArray<{ key: PriorityLevel; label: string }> = [
  { key: "high", label: "高优" },
  { key: "normal", label: "中等" },
  { key: "low", label: "低" },
];

export default function SettingsTasks({ onClose }: SettingsTasksProps) {
  const chrome = useAppChromeInsets();
  const [dailyReviewEnabled, setDailyReviewEnabled] = useState(true);
  const [defaultPriority, setDefaultPriority] = useState<PriorityLevel>("normal");
  const [settingsLoading, setSettingsLoading] = useState(true);
  const initialLoadDone = useRef(false);

  // Fetch settings (cache-first, then network refresh)
  useEffect(() => {
    cache.loadWithCache(cache.KEYS.taskSettings, fetchTaskSettings, (settings) => {
      if (settings.defaultPriority && ["high", "normal", "low"].includes(settings.defaultPriority)) {
        setDefaultPriority(settings.defaultPriority as PriorityLevel);
      }
    })
      .catch(() => {
        // Use defaults if fetch fails
      })
      .finally(() => {
        setSettingsLoading(false);
        initialLoadDone.current = true;
      });
  }, []);

  // Persist changes to cloud when settings change
  useEffect(() => {
    if (!initialLoadDone.current) return;
    void updateTaskSettings({ defaultPriority }).catch(() => {
      // Silently fail — settings will be retried next time
    });
  }, [defaultPriority]);

  return (
    <SafeAreaView style={styles.container} edges={["left", "right"]}>
      <View style={[styles.header, { paddingTop: chrome.headerTopPadding }]}>
        <TouchableOpacity onPress={onClose} style={styles.backButton}>
          <ArrowLeft size={22} color={colors.text} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>任务与工作台</Text>
        <View style={styles.headerSpacer} />
      </View>

      <View style={[styles.content, { paddingBottom: chrome.screenBottomPadding }]}>
        {settingsLoading && (
          <ActivityIndicator size="small" color={colors.brand} style={{ marginVertical: spacing.md }} />
        )}
        {/* Section: 工作流设定 */}
        <Text style={styles.sectionTitle}>工作流设定</Text>
        <View style={[styles.card, shadow.card]}>
          <View style={styles.row}>
            <View style={styles.rowTextContainer}>
              <Text style={styles.rowTitle}>每日复盘提醒</Text>
              <Text style={styles.rowSubtitle}>每天 18:00 发送通知</Text>
            </View>
            <Switch
              value={dailyReviewEnabled}
              onValueChange={setDailyReviewEnabled}
              trackColor={{ false: colors.border, true: colors.brandLight }}
              thumbColor={colors.surface}
            />
          </View>

          <View style={styles.separator} />

          <TouchableOpacity style={styles.row}>
            <View style={styles.rowTextContainer}>
              <Text style={styles.rowTitle}>已复盘任务归档</Text>
              <Text style={styles.rowSubtitle}>次日自动从列表中隐藏</Text>
            </View>
            <ChevronRight size={22} color={colors.textTertiary} />
          </TouchableOpacity>
        </View>

        {/* Section: 快速新建默认值 */}
        <Text style={styles.sectionTitle}>快速新建默认值</Text>
        <View style={[styles.card, shadow.card]}>
          <Text style={styles.rowTitle}>默认优先级</Text>
          <View style={styles.segmentContainer}>
            {PRIORITY_OPTIONS.map((option) => {
              const isSelected = defaultPriority === option.key;
              return (
                <TouchableOpacity
                  key={option.key}
                  style={[
                    styles.segmentOption,
                    isSelected && styles.segmentOptionSelected,
                  ]}
                  onPress={() => setDefaultPriority(option.key)}
                >
                  <Text
                    style={[
                      styles.segmentText,
                      isSelected && styles.segmentTextSelected,
                    ]}
                  >
                    {option.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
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
  chevron: {
    fontSize: 22,
    color: colors.textTertiary,
  },
  separator: {
    height: 0.5,
    backgroundColor: colors.borderLight,
    marginVertical: spacing.xs,
  },
  segmentContainer: {
    flexDirection: "row",
    backgroundColor: colors.surfaceSecondary,
    borderRadius: borderRadius.md,
    padding: 3,
    marginTop: spacing.md,
  },
  segmentOption: {
    flex: 1,
    paddingVertical: spacing.sm,
    alignItems: "center",
    borderRadius: borderRadius.sm,
  },
  segmentOptionSelected: {
    backgroundColor: colors.surface,
    shadowColor: "#0F172A",
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.08,
    shadowRadius: 2,
    elevation: 1,
  },
  segmentText: {
    fontSize: fontSize.md,
    color: colors.textSecondary,
    fontWeight: "500",
  },
  segmentTextSelected: {
    color: colors.text,
    fontWeight: "600",
  },
});
