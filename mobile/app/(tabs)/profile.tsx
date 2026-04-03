import { useEffect, useState, useCallback } from "react";
import {
  ActivityIndicator,
  View,
  Text,
  TextInput,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  Alert,
  Modal,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useAuth } from "../../lib/auth-context";
import { useAndroidBackToTasks } from "../../lib/android-back";
import { useAppChromeInsets } from "../../lib/app-chrome";
import { colors, spacing, fontSize, borderRadius, shadow } from "../../lib/theme";
import { Camera, Edit2, Search, Cloud, Smartphone, MessageSquare, Bell, LogOut, CheckSquare, CalendarDays, Bot, ChevronRight } from "lucide-react-native";
import { fetchHealth, updateMe } from "../../lib/api";
import SettingsTasks from "../../components/SettingsTasks";
import SettingsCalendar from "../../components/SettingsCalendar";
import SettingsAI from "../../components/SettingsAI";
import SettingsAccount from "../../components/SettingsAccount";

type SettingsView = "account" | "tasks" | "calendar" | "ai" | null;

function getInitials(name: string): string {
  if (name.length <= 2) return name;
  return name.slice(-2);
}

interface SettingsRowProps {
  readonly iconBg: string;
  readonly icon: React.ReactNode;
  readonly title: string;
  readonly subtitle: string;
  readonly onPress: () => void;
  readonly rightText?: string;
}

function SettingsRow({
  iconBg,
  icon,
  title,
  subtitle,
  onPress,
  rightText,
}: SettingsRowProps) {
  return (
    <TouchableOpacity style={styles.settingsRow} onPress={onPress}>
      <View style={[styles.settingsIconBg, { backgroundColor: iconBg }]}>
        {icon}
      </View>
      <View style={styles.settingsTextContainer}>
        <Text style={styles.settingsTitle}>{title}</Text>
        <Text style={styles.settingsSubtitle} numberOfLines={1}>
          {subtitle}
        </Text>
      </View>
      {rightText ? (
        <Text style={styles.settingsRightText} numberOfLines={1}>
          {rightText}
        </Text>
      ) : (
        <ChevronRight size={22} color={colors.textTertiary} />
      )}
    </TouchableOpacity>
  );
}

export default function ProfileScreen() {
  const { user, signOut } = useAuth();
  const chrome = useAppChromeInsets();
  const [activeSettings, setActiveSettings] = useState<SettingsView>(null);
  const [lastSyncTime, setLastSyncTime] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [showEditProfile, setShowEditProfile] = useState(false);
  const [editName, setEditName] = useState("");
  const [editRole, setEditRole] = useState("");
  const [saving, setSaving] = useState(false);

  const doSync = useCallback(async () => {
    setSyncing(true);
    try {
      await fetchHealth();
      const now = new Date();
      setLastSyncTime(`${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`);
    } catch {
      setLastSyncTime("同步失败");
    } finally {
      setSyncing(false);
    }
  }, []);

  useEffect(() => {
    void doSync();
  }, [doSync]);

  useAndroidBackToTasks(
    useCallback(() => {
      if (activeSettings) {
        setActiveSettings(null);
        return true;
      }
      return false;
    }, [activeSettings]),
  );

  const handleLogout = useCallback(() => {
    Alert.alert("退出登录", "确定要退出当前账号吗？", [
      { text: "取消", style: "cancel" },
      {
        text: "退出",
        style: "destructive",
        onPress: () => signOut(),
      },
    ]);
  }, [signOut]);

  const closeSettings = useCallback(() => setActiveSettings(null), []);

  const openEditProfile = useCallback(() => {
    setEditName(user?.fullName ?? "");
    setEditRole("高级咨询顾问");
    setShowEditProfile(true);
  }, [user?.fullName]);

  const handleSaveProfile = useCallback(async () => {
    const trimmedName = editName.trim();
    if (!trimmedName) {
      Alert.alert("提示", "名称不能为空");
      return;
    }
    setSaving(true);
    try {
      await updateMe({ fullName: trimmedName });
      // Refresh user data in auth context
      Alert.alert("已保存", "名称已更新，重新登录后生效。");
      setShowEditProfile(false);
    } catch (err: unknown) {
      Alert.alert("保存失败", err instanceof Error ? err.message : "请检查网络");
    } finally {
      setSaving(false);
    }
  }, [editName]);

  const displayName = user?.fullName ?? "用户";
  const displayEmail = user?.email ?? "";
  const initials = getInitials(displayName);

  return (
    <>
      <SafeAreaView style={styles.container} edges={["left", "right"]}>
        <ScrollView
          contentContainerStyle={{ paddingTop: chrome.screenTopPadding, paddingBottom: chrome.screenBottomPadding + spacing.xl }}
          showsVerticalScrollIndicator={false}
        >
          {/* Profile card */}
          <View style={[styles.profileCard, shadow.card]}>
            <View style={styles.profileRow}>
              <View style={styles.avatarContainer}>
                <View style={styles.avatar}>
                  <Text style={styles.avatarText}>{initials}</Text>
                </View>
                <TouchableOpacity style={styles.cameraOverlay} onPress={openEditProfile}>
                  <Camera size={12} color={colors.textSecondary} />
                </TouchableOpacity>
              </View>
              <View style={styles.profileInfo}>
                <View style={styles.nameRow}>
                  <Text style={styles.profileName}>{displayName}</Text>
                  <TouchableOpacity style={styles.editButton} onPress={openEditProfile}>
                    <Edit2 size={16} color={colors.textSecondary} />
                  </TouchableOpacity>
                </View>
                <Text style={styles.profileTitle}>高级咨询顾问</Text>
              </View>
              <TouchableOpacity style={styles.searchButton}>
                <Search size={18} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>
          </View>

          {/* Cloud sync card */}
          <View style={styles.syncCard}>
            <View style={styles.syncLeft}>
              <Cloud size={22} color={colors.brand} />
              <View>
                <Text style={styles.syncText}>
                  {lastSyncTime === "同步失败" ? "云端连接失败" : "数据已同步至云端"}
                </Text>
                <Text style={styles.syncTime}>
                  {lastSyncTime ? `上次同步 ${lastSyncTime}` : "未同步"}
                </Text>
              </View>
            </View>
            <TouchableOpacity style={styles.syncButton} onPress={() => { void doSync(); }} disabled={syncing}>
              {syncing ? (
                <ActivityIndicator size="small" color={colors.brand} />
              ) : (
                <Text style={styles.syncButtonText}>立即同步</Text>
              )}
            </TouchableOpacity>
          </View>

          {/* Settings section 1: 业务模块偏好 */}
          <Text style={styles.sectionLabel}>业务模块偏好</Text>
          <View style={[styles.settingsCard, shadow.card]}>
            <SettingsRow
              iconBg={colors.accentBg2}
              icon={<CheckSquare size={18} color={colors.accent} />}
              title="任务与工作台"
              subtitle="复盘提醒、任务默认优先级"
              onPress={() => setActiveSettings("tasks")}
            />
            <View style={styles.separator} />
            <SettingsRow
              iconBg={colors.brandBg2}
              icon={<CalendarDays size={18} color={colors.brand} />}
              title="日历与日程"
              subtitle="工作时段设置"
              onPress={() => setActiveSettings("calendar")}
            />
            <View style={styles.separator} />
            <SettingsRow
              iconBg="rgba(16,185,129,0.14)"
              icon={<Bot size={18} color="#10B981" />}
              title="AI 助手与录音"
              subtitle="转写偏好、总结模板、默认归档"
              onPress={() => setActiveSettings("ai")}
            />
          </View>

          {/* Settings section 2: 账号与系统 */}
          <Text style={styles.sectionLabel}>账号与系统</Text>
          <View style={[styles.settingsCard, shadow.card]}>
            <SettingsRow
              iconBg={colors.surfaceSecondary}
              icon={<Smartphone size={18} color={colors.textSecondary} />}
              title="账号设置"
              subtitle=""
              onPress={() => setActiveSettings("account")}
              rightText={displayEmail}
            />
            <View style={styles.separator} />
            <SettingsRow
              iconBg={colors.surfaceSecondary}
              icon={<MessageSquare size={18} color={colors.textSecondary} />}
              title="飞书绑定"
              subtitle=""
              onPress={() => {}}
              rightText="未绑定"
            />
            <View style={styles.separator} />
            <SettingsRow
              iconBg={colors.surfaceSecondary}
              icon={<Bell size={18} color={colors.textSecondary} />}
              title="系统通知权限"
              subtitle=""
              onPress={() => {}}
            />
          </View>

          {/* Logout */}
          <TouchableOpacity style={styles.logoutButton} onPress={handleLogout}>
            <Text style={styles.logoutText}>退出登录</Text>
          </TouchableOpacity>
          <Text style={styles.versionText}>益语智库 v1.0.4</Text>
        </ScrollView>
      </SafeAreaView>

      {/* Settings sub-page modals */}
      <Modal
        visible={activeSettings === "account"}
        animationType="slide"
        presentationStyle="fullScreen"
        onRequestClose={closeSettings}
      >
        <SettingsAccount onClose={closeSettings} user={user} />
      </Modal>
      <Modal
        visible={activeSettings === "tasks"}
        animationType="slide"
        presentationStyle="fullScreen"
        onRequestClose={closeSettings}
      >
        <SettingsTasks onClose={closeSettings} />
      </Modal>
      <Modal
        visible={activeSettings === "calendar"}
        animationType="slide"
        presentationStyle="fullScreen"
        onRequestClose={closeSettings}
      >
        <SettingsCalendar onClose={closeSettings} />
      </Modal>
      <Modal
        visible={activeSettings === "ai"}
        animationType="slide"
        presentationStyle="fullScreen"
        onRequestClose={closeSettings}
      >
        <SettingsAI onClose={closeSettings} />
      </Modal>

      {/* Edit profile modal */}
      <Modal
        visible={showEditProfile}
        transparent
        animationType="fade"
        onRequestClose={() => setShowEditProfile(false)}
      >
        <View style={styles.editOverlay}>
          <View style={styles.editCard}>
            <Text style={styles.editTitle}>编辑个人信息</Text>

            <Text style={styles.editLabel}>名称</Text>
            <TextInput
              style={styles.editInput}
              value={editName}
              onChangeText={setEditName}
              placeholder="输入你的名称"
              placeholderTextColor={colors.textTertiary}
              autoFocus
            />

            <Text style={styles.editLabel}>职位</Text>
            <TextInput
              style={styles.editInput}
              value={editRole}
              onChangeText={setEditRole}
              placeholder="输入你的职位"
              placeholderTextColor={colors.textTertiary}
            />

            <View style={styles.editActions}>
              <TouchableOpacity
                style={styles.editCancelButton}
                onPress={() => setShowEditProfile(false)}
              >
                <Text style={styles.editCancelText}>取消</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.editSaveButton, saving && { opacity: 0.6 }]}
                onPress={handleSaveProfile}
                disabled={saving}
              >
                {saving ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Text style={styles.editSaveText}>保存</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
    paddingHorizontal: spacing.lg,
  },
  // Profile card
  profileCard: {
    backgroundColor: colors.surface,
    borderRadius: borderRadius.lg,
    padding: spacing.xl,
  },
  profileRow: {
    flexDirection: "row",
    alignItems: "center",
  },
  avatarContainer: {
    position: "relative",
    marginRight: spacing.lg,
  },
  avatar: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: colors.brand,
    alignItems: "center",
    justifyContent: "center",
  },
  avatarText: {
    fontSize: fontSize.xxl,
    fontWeight: "700",
    color: colors.textOnBrand,
  },
  cameraOverlay: {
    position: "absolute",
    bottom: -2,
    right: -2,
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: colors.surface,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1.5,
    borderColor: colors.borderLight,
  },
  cameraIcon: {
    fontSize: 12,
  },
  profileInfo: {
    flex: 1,
  },
  nameRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
  },
  profileName: {
    fontSize: fontSize.xl,
    fontWeight: "700",
    color: colors.text,
  },
  editButton: {
    padding: spacing.xs,
  },
  editIcon: {
    fontSize: 16,
    color: colors.textSecondary,
  },
  profileTitle: {
    fontSize: fontSize.md,
    color: colors.textSecondary,
    marginTop: 2,
  },
  searchButton: {
    width: 40,
    height: 40,
    alignItems: "center",
    justifyContent: "center",
  },
  searchIcon: {
    fontSize: 18,
  },

  // Sync card
  syncCard: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: "#EFF6FF",
    borderWidth: 1,
    borderColor: "#DBEAFE",
    borderRadius: borderRadius.lg,
    padding: spacing.lg,
    marginTop: spacing.md,
  },
  syncLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
  },
  syncCloudIcon: {
    fontSize: 22,
  },
  syncText: {
    fontSize: fontSize.md,
    fontWeight: "600",
    color: colors.text,
  },
  syncTime: {
    fontSize: fontSize.sm,
    color: colors.textSecondary,
    marginTop: 1,
  },
  syncButton: {
    backgroundColor: colors.surface,
    borderRadius: borderRadius.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  syncButtonText: {
    fontSize: fontSize.sm,
    fontWeight: "600",
    color: colors.brand,
  },

  // Section label
  sectionLabel: {
    fontSize: fontSize.sm,
    fontWeight: "600",
    color: colors.textSecondary,
    marginTop: spacing.xl,
    marginBottom: spacing.sm,
    marginLeft: spacing.xs,
  },

  // Settings card
  settingsCard: {
    backgroundColor: colors.surface,
    borderRadius: borderRadius.lg,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
  },
  settingsRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: spacing.md,
  },
  settingsIconBg: {
    width: 36,
    height: 36,
    borderRadius: borderRadius.sm,
    alignItems: "center",
    justifyContent: "center",
    marginRight: spacing.md,
  },
  settingsIcon: {
    fontSize: 18,
  },
  settingsTextContainer: {
    flex: 1,
  },
  settingsTitle: {
    fontSize: fontSize.md,
    fontWeight: "600",
    color: colors.text,
  },
  settingsSubtitle: {
    fontSize: fontSize.sm,
    color: colors.textSecondary,
    marginTop: 1,
  },
  settingsRightText: {
    fontSize: fontSize.sm,
    color: colors.textSecondary,
    maxWidth: 140,
    textAlign: "right",
  },
  chevron: {
    fontSize: 22,
    color: colors.textTertiary,
  },
  separator: {
    height: 0.5,
    backgroundColor: colors.borderLight,
    marginLeft: 52,
  },

  // Logout
  logoutButton: {
    backgroundColor: colors.surface,
    borderRadius: borderRadius.lg,
    paddingVertical: spacing.lg,
    alignItems: "center",
    marginTop: spacing.xxl,
    borderWidth: 1,
    borderColor: "rgba(239,68,68,0.2)",
  },
  logoutText: {
    fontSize: fontSize.lg,
    fontWeight: "600",
    color: colors.error,
  },
  versionText: {
    textAlign: "center",
    fontSize: fontSize.sm,
    color: colors.textTertiary,
    marginTop: spacing.md,
    marginBottom: spacing.lg,
  },

  // Edit profile modal
  editOverlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.4)",
    justifyContent: "center",
    alignItems: "center",
    padding: spacing.xl,
  },
  editCard: {
    backgroundColor: colors.surface,
    borderRadius: borderRadius.lg,
    padding: spacing.xl,
    width: "100%",
    maxWidth: 360,
    ...shadow.elevated,
  },
  editTitle: {
    fontSize: fontSize.lg,
    fontWeight: "700",
    color: colors.text,
    marginBottom: spacing.xl,
    textAlign: "center",
  },
  editLabel: {
    fontSize: fontSize.sm,
    fontWeight: "600",
    color: colors.textSecondary,
    marginBottom: spacing.xs,
    marginTop: spacing.md,
  },
  editInput: {
    backgroundColor: colors.surfaceSecondary,
    borderRadius: borderRadius.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: 12,
    fontSize: fontSize.md,
    color: colors.text,
    borderWidth: 1,
    borderColor: colors.border,
  },
  editActions: {
    flexDirection: "row",
    justifyContent: "flex-end",
    gap: spacing.md,
    marginTop: spacing.xl,
  },
  editCancelButton: {
    paddingHorizontal: spacing.xl,
    paddingVertical: 10,
    borderRadius: borderRadius.md,
    backgroundColor: colors.surfaceSecondary,
  },
  editCancelText: {
    fontSize: fontSize.md,
    fontWeight: "600",
    color: colors.textSecondary,
  },
  editSaveButton: {
    paddingHorizontal: spacing.xl,
    paddingVertical: 10,
    borderRadius: borderRadius.md,
    backgroundColor: colors.brand,
    minWidth: 72,
    alignItems: "center",
  },
  editSaveText: {
    fontSize: fontSize.md,
    fontWeight: "600",
    color: colors.textOnBrand,
  },
});
