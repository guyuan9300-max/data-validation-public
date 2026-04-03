import { useEffect, useState } from "react";
import {
  Alert,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { ArrowLeft, RotateCcw, Save } from "lucide-react-native";
import { useAppChromeInsets } from "../lib/app-chrome";
import * as api from "../lib/api";
import { colors, spacing, fontSize, borderRadius, shadow } from "../lib/theme";
import type { SessionUser } from "../lib/types";

interface SettingsAccountProps {
  readonly onClose: () => void;
  readonly user: SessionUser | null;
}

function isValidServerUrl(value: string): boolean {
  return /^https?:\/\/.+/i.test(value.trim());
}

export default function SettingsAccount({ onClose, user }: SettingsAccountProps) {
  const chrome = useAppChromeInsets();
  const [serverUrl, setServerUrl] = useState(api.getBaseUrl());
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setServerUrl(api.getBaseUrl());
  }, []);

  const handleSave = async () => {
    const nextUrl = serverUrl.trim();
    if (!isValidServerUrl(nextUrl)) {
      Alert.alert("地址无效", `请输入完整的服务器地址，例如 ${api.DEFAULT_BASE_URL}`);
      return;
    }
    setSaving(true);
    try {
      await api.setAndSaveBaseUrl(nextUrl);
      Alert.alert("已保存", "服务器地址已更新，新请求会使用新地址。");
    } catch {
      Alert.alert("保存失败", "服务器地址保存失败，请稍后重试。");
    } finally {
      setSaving(false);
    }
  };

  const handleReset = () => {
    setServerUrl(api.DEFAULT_BASE_URL);
  };

  return (
    <SafeAreaView style={styles.container} edges={["left", "right"]}>
      <View style={[styles.header, { paddingTop: chrome.headerTopPadding }]}>
        <TouchableOpacity onPress={onClose} style={styles.backButton}>
          <ArrowLeft size={22} color={colors.text} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>账号设置</Text>
        <View style={styles.headerSpacer} />
      </View>

      <View style={[styles.content, { paddingBottom: chrome.screenBottomPadding }]}>
        <Text style={styles.sectionTitle}>当前账号</Text>
        <View style={[styles.card, shadow.card]}>
          <View style={styles.infoRow}>
            <Text style={styles.infoLabel}>姓名</Text>
            <Text style={styles.infoValue}>{user?.fullName ?? "未登录"}</Text>
          </View>
          <View style={styles.separator} />
          <View style={styles.infoRow}>
            <Text style={styles.infoLabel}>邮箱</Text>
            <Text style={styles.infoValue}>{user?.email ?? "-"}</Text>
          </View>
        </View>

        <Text style={styles.sectionTitle}>服务器</Text>
        <View style={[styles.card, shadow.card]}>
          <Text style={styles.fieldLabel}>API 地址</Text>
          <TextInput
            style={styles.input}
            value={serverUrl}
            onChangeText={setServerUrl}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="url"
            placeholder={api.DEFAULT_BASE_URL}
            placeholderTextColor={colors.textTertiary}
          />
          <Text style={styles.helperText}>
            默认使用云端协作地址，也支持局域网地址或自定义部署地址。
          </Text>

          <View style={styles.actions}>
            <TouchableOpacity style={styles.secondaryButton} onPress={handleReset}>
              <RotateCcw size={16} color={colors.textSecondary} />
              <Text style={styles.secondaryButtonText}>恢复默认</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.primaryButton, saving && styles.primaryButtonDisabled]}
              onPress={handleSave}
              disabled={saving}
            >
              <Save size={16} color={colors.textOnBrand} />
              <Text style={styles.primaryButtonText}>{saving ? "保存中..." : "保存地址"}</Text>
            </TouchableOpacity>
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
  infoRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingVertical: spacing.sm,
    gap: spacing.md,
  },
  infoLabel: {
    fontSize: fontSize.sm,
    color: colors.textSecondary,
  },
  infoValue: {
    flex: 1,
    textAlign: "right",
    fontSize: fontSize.md,
    fontWeight: "600",
    color: colors.text,
  },
  separator: {
    height: 0.5,
    backgroundColor: colors.borderLight,
    marginVertical: spacing.xs,
  },
  fieldLabel: {
    fontSize: fontSize.sm,
    fontWeight: "600",
    color: colors.text,
    marginBottom: spacing.sm,
  },
  input: {
    backgroundColor: colors.surfaceSecondary,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: borderRadius.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    fontSize: fontSize.md,
    color: colors.text,
  },
  helperText: {
    fontSize: fontSize.xs,
    lineHeight: 18,
    color: colors.textTertiary,
    marginTop: spacing.sm,
  },
  actions: {
    flexDirection: "row",
    gap: spacing.sm,
    marginTop: spacing.lg,
  },
  secondaryButton: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.xs,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: borderRadius.md,
    paddingVertical: spacing.md,
    backgroundColor: colors.surface,
  },
  secondaryButtonText: {
    fontSize: fontSize.sm,
    fontWeight: "600",
    color: colors.textSecondary,
  },
  primaryButton: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.xs,
    borderRadius: borderRadius.md,
    paddingVertical: spacing.md,
    backgroundColor: colors.brand,
  },
  primaryButtonDisabled: {
    opacity: 0.6,
  },
  primaryButtonText: {
    fontSize: fontSize.sm,
    fontWeight: "700",
    color: colors.textOnBrand,
  },
});
