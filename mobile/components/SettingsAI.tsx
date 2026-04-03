import { useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Switch,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { ArrowLeft, ChevronRight, AlignJustify, FileText, Volume2 } from "lucide-react-native";
import { useAppChromeInsets } from "../lib/app-chrome";
import { colors, spacing, fontSize, borderRadius, shadow } from "../lib/theme";

interface SettingsAIProps {
  readonly onClose: () => void;
}

type SummaryTemplate = "concise" | "detailed";

export default function SettingsAI({ onClose }: SettingsAIProps) {
  const chrome = useAppChromeInsets();
  const [summaryTemplate, setSummaryTemplate] =
    useState<SummaryTemplate>("concise");
  const [saveHighQuality, setSaveHighQuality] = useState(false);

  return (
    <SafeAreaView style={styles.container} edges={["left", "right"]}>
      <View style={[styles.header, { paddingTop: chrome.headerTopPadding }]}>
        <TouchableOpacity onPress={onClose} style={styles.backButton}>
          <ArrowLeft size={22} color={colors.text} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>AI 助手与录音</Text>
        <View style={styles.headerSpacer} />
      </View>

      <View style={[styles.content, { paddingBottom: chrome.screenBottomPadding }]}>
        {/* Section: AI 总结偏好 */}
        <Text style={styles.sectionTitle}>AI 总结偏好</Text>
        <View style={[styles.card, shadow.card]}>
          <Text style={styles.cardLabel}>会议录音总结模板</Text>

          <TouchableOpacity
            style={[
              styles.radioCard,
              summaryTemplate === "concise" && styles.radioCardSelected,
            ]}
            onPress={() => setSummaryTemplate("concise")}
          >
            <View style={styles.radioRow}>
              <View style={{ marginRight: spacing.md }}><AlignJustify size={18} color={colors.textSecondary} /></View>
              <View style={styles.radioTextContainer}>
                <Text style={styles.radioTitle}>简练行动项 (推荐)</Text>
                <Text style={styles.radioSubtitle}>
                  核心结论 + 下一步待办
                </Text>
              </View>
              <View
                style={[
                  styles.radioDot,
                  summaryTemplate === "concise" && styles.radioDotSelected,
                ]}
              >
                {summaryTemplate === "concise" && (
                  <View style={styles.radioDotInner} />
                )}
              </View>
            </View>
          </TouchableOpacity>

          <TouchableOpacity
            style={[
              styles.radioCard,
              summaryTemplate === "detailed" && styles.radioCardSelected,
            ]}
            onPress={() => setSummaryTemplate("detailed")}
          >
            <View style={styles.radioRow}>
              <View style={{ marginRight: spacing.md }}><FileText size={18} color={colors.textSecondary} /></View>
              <View style={styles.radioTextContainer}>
                <Text style={styles.radioTitle}>详细会议纪要</Text>
                <Text style={styles.radioSubtitle}>
                  发言人区分 + 完整上下文
                </Text>
              </View>
              <View
                style={[
                  styles.radioDot,
                  summaryTemplate === "detailed" && styles.radioDotSelected,
                ]}
              >
                {summaryTemplate === "detailed" && (
                  <View style={styles.radioDotInner} />
                )}
              </View>
            </View>
          </TouchableOpacity>
        </View>

        {/* Section: 语音与转写 */}
        <Text style={styles.sectionTitle}>语音与转写</Text>
        <View style={[styles.card, shadow.card]}>
          <TouchableOpacity style={styles.row}>
            <View style={styles.rowLeft}>
              <View style={{ marginRight: spacing.md }}><Volume2 size={18} color={colors.textSecondary} /></View>
              <View style={styles.rowTextContainer}>
                <Text style={styles.rowTitle}>转写语言</Text>
              </View>
            </View>
            <View style={styles.rowRight}>
              <Text style={styles.rowValue}>中英混合 (自动检测)</Text>
              <ChevronRight size={22} color={colors.textTertiary} />
            </View>
          </TouchableOpacity>

          <View style={styles.separator} />

          <View style={styles.row}>
            <View style={styles.rowTextContainer}>
              <Text style={styles.rowTitle}>录音保存高清原文件</Text>
              <Text style={styles.rowSubtitle}>关闭可节省云端空间</Text>
            </View>
            <Switch
              value={saveHighQuality}
              onValueChange={setSaveHighQuality}
              trackColor={{ false: colors.border, true: colors.brandLight }}
              thumbColor={colors.surface}
            />
          </View>

          <View style={styles.separator} />

          <TouchableOpacity style={styles.row}>
            <View style={styles.rowTextContainer}>
              <Text style={styles.rowTitle}>默认归档位置</Text>
              <Text style={styles.rowSubtitle}>
                未关联客户时，存入草稿箱
              </Text>
            </View>
            <ChevronRight size={22} color={colors.textTertiary} />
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
  cardLabel: {
    fontSize: fontSize.md,
    fontWeight: "600",
    color: colors.text,
    marginBottom: spacing.md,
  },
  radioCard: {
    borderWidth: 1.5,
    borderColor: colors.border,
    borderRadius: borderRadius.md,
    padding: spacing.md,
    marginBottom: spacing.sm,
  },
  radioCardSelected: {
    borderColor: colors.brand,
    backgroundColor: colors.brandBg,
  },
  radioRow: {
    flexDirection: "row",
    alignItems: "center",
  },
  radioIcon: {
    fontSize: 18,
    marginRight: spacing.md,
  },
  radioTextContainer: {
    flex: 1,
  },
  radioTitle: {
    fontSize: fontSize.md,
    fontWeight: "600",
    color: colors.text,
  },
  radioSubtitle: {
    fontSize: fontSize.sm,
    color: colors.textSecondary,
    marginTop: 2,
  },
  radioDot: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 2,
    borderColor: colors.border,
    alignItems: "center",
    justifyContent: "center",
  },
  radioDotSelected: {
    borderColor: colors.brand,
  },
  radioDotInner: {
    width: 12,
    height: 12,
    borderRadius: 6,
    backgroundColor: colors.brand,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: spacing.sm,
  },
  rowLeft: {
    flexDirection: "row",
    alignItems: "center",
    flex: 1,
  },
  rowIcon: {
    fontSize: 18,
    marginRight: spacing.md,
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
    fontSize: fontSize.sm,
    color: colors.textSecondary,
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
