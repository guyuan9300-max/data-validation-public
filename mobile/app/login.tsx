import { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useAuth } from "../lib/auth-context";
import { useAndroidExitApp } from "../lib/android-back";
import * as api from "../lib/api";
import { useAppChromeInsets } from "../lib/app-chrome";
import { colors, fontSize, spacing, borderRadius, shadow } from "../lib/theme";

export default function LoginScreen() {
  const chrome = useAppChromeInsets();
  const { signIn } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [serverUrl, setServerUrl] = useState(api.getBaseUrl());
  const [testingServer, setTestingServer] = useState(false);
  const [serverMessage, setServerMessage] = useState<string | null>(null);
  const [showServerConfig, setShowServerConfig] = useState(false);

  useAndroidExitApp(() => {
    if (showServerConfig) {
      setShowServerConfig(false);
      return true;
    }
    return false;
  });

  useEffect(() => {
    (async () => {
      await api.initBaseUrl();
      setServerUrl(api.getBaseUrl());
    })();
  }, []);

  const handleSaveServerUrl = async () => {
    if (!serverUrl.trim()) {
      Alert.alert("提示", "请输入服务地址");
      return;
    }

    try {
      await api.setAndSaveBaseUrl(serverUrl.trim());
      setServerUrl(api.getBaseUrl());
      setServerMessage(`已保存：${api.getBaseUrl()}`);
    } catch {
      Alert.alert("保存失败", "服务地址格式无效");
    }
  };

  const handleTestServer = async () => {
    if (!serverUrl.trim()) {
      Alert.alert("提示", "请输入服务地址");
      return;
    }

    setTestingServer(true);
    try {
      const normalized = serverUrl.trim();
      const health = await api.fetchHealth(normalized);
      await api.setAndSaveBaseUrl(normalized);
      setServerUrl(api.getBaseUrl());
      setServerMessage(`已连通 ${health.service}，任务 ${health.taskCount} 条`);
    } catch (error) {
      setServerMessage(error instanceof Error ? error.message : "服务不可达");
    } finally {
      setTestingServer(false);
    }
  };

  const handleLogin = async () => {
    if (!email.trim() || !password.trim()) {
      Alert.alert("提示", "请输入邮箱和密码");
      return;
    }
    if (!serverUrl.trim()) {
      Alert.alert("提示", "请先确认服务地址");
      return;
    }
    setLoading(true);
    try {
      await api.setAndSaveBaseUrl(serverUrl.trim());
      await signIn(email.trim(), password);
    } catch (error) {
      const message = error instanceof Error ? error.message : "请检查邮箱、密码和服务地址";
      Alert.alert("登录失败", message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <SafeAreaView style={styles.container} edges={["left", "right"]}>
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : "height"}
        style={[styles.inner, { paddingTop: chrome.screenTopPadding }]}
      >
        <ScrollView contentContainerStyle={[styles.scrollContent, { paddingBottom: chrome.screenBottomPadding }]} keyboardShouldPersistTaps="handled">
          {/* Logo area */}
          <View style={styles.logoArea}>
            <View style={styles.logoCircle}>
              <Text style={styles.logoText}>益</Text>
            </View>
            <Text style={styles.brand}>益语智库</Text>
            <Text style={styles.subtitle}>移动工作台</Text>
          </View>

          {/* Login card */}
          <View style={styles.card}>
            <View style={styles.fieldGroup}>
              <Text style={styles.label}>邮箱</Text>
              <TextInput
                style={styles.input}
                value={email}
                onChangeText={setEmail}
                placeholder="your@email.com"
                placeholderTextColor={colors.textTertiary}
                keyboardType="email-address"
                autoCapitalize="none"
                autoCorrect={false}
              />
            </View>

            <View style={styles.fieldGroup}>
              <Text style={styles.label}>密码</Text>
              <TextInput
                style={styles.input}
                value={password}
                onChangeText={setPassword}
                placeholder="输入密码"
                placeholderTextColor={colors.textTertiary}
                secureTextEntry
              />
            </View>

            <TouchableOpacity
              style={styles.serverToggle}
              activeOpacity={0.8}
              onPress={() => setShowServerConfig((value) => !value)}
            >
              <Text style={styles.serverToggleLabel}>服务地址</Text>
              <Text style={styles.serverToggleValue} numberOfLines={1}>{serverUrl}</Text>
            </TouchableOpacity>

            {showServerConfig && (
              <View style={styles.serverCard}>
                <Text style={styles.serverHint}>
                  当前测试默认走公网云端 {api.DEFAULT_BASE_URL}；如需改测局域网，可填写
                  {" "}http://192.168.x.x:47831
                </Text>
                <TextInput
                  style={styles.input}
                  value={serverUrl}
                  onChangeText={setServerUrl}
                  placeholder={api.DEFAULT_BASE_URL}
                  placeholderTextColor={colors.textTertiary}
                  autoCapitalize="none"
                  autoCorrect={false}
                  keyboardType="url"
                />
                <View style={styles.serverActions}>
                  <TouchableOpacity
                    style={[styles.secondaryButton, testingServer && styles.buttonDisabled]}
                    onPress={handleSaveServerUrl}
                    disabled={testingServer}
                    activeOpacity={0.85}
                  >
                    <Text style={styles.secondaryButtonText}>保存地址</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.secondaryButton, styles.secondaryButtonPrimary, testingServer && styles.buttonDisabled]}
                    onPress={handleTestServer}
                    disabled={testingServer}
                    activeOpacity={0.85}
                  >
                    {testingServer ? <ActivityIndicator color={colors.brand} /> : <Text style={styles.secondaryButtonPrimaryText}>测试连接</Text>}
                  </TouchableOpacity>
                </View>
                {serverMessage ? <Text style={styles.serverMessage}>{serverMessage}</Text> : null}
              </View>
            )}

            <TouchableOpacity
              style={[styles.button, loading && styles.buttonDisabled]}
              onPress={handleLogin}
              disabled={loading}
              activeOpacity={0.85}
            >
              {loading ? (
                <ActivityIndicator color={colors.textOnBrand} />
              ) : (
                <Text style={styles.buttonText}>登录</Text>
              )}
            </TouchableOpacity>
          </View>

          <Text style={styles.footer}>益语智库 v1.0.0</Text>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  inner: {
    flex: 1,
    paddingHorizontal: spacing.xl,
  },
  scrollContent: {
    flexGrow: 1,
    justifyContent: "center",
    paddingVertical: spacing.xxxl,
  },
  logoArea: {
    alignItems: "center",
    marginBottom: spacing.xxxl,
  },
  logoCircle: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: colors.brand,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: spacing.lg,
    ...shadow.elevated,
  },
  logoText: {
    fontSize: 32,
    fontWeight: "800",
    color: colors.textOnBrand,
  },
  brand: {
    fontSize: fontSize.title,
    fontWeight: "800",
    color: colors.text,
    letterSpacing: 1,
  },
  subtitle: {
    fontSize: fontSize.md,
    color: colors.textSecondary,
    marginTop: spacing.xs,
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: borderRadius.xl,
    padding: spacing.xl,
    ...shadow.card,
  },
  fieldGroup: {
    marginBottom: spacing.lg,
  },
  label: {
    fontSize: fontSize.sm,
    fontWeight: "600",
    color: colors.textSecondary,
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
  serverToggle: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.borderLight,
    paddingTop: spacing.lg,
    marginTop: spacing.sm,
  },
  serverToggleLabel: {
    fontSize: fontSize.sm,
    fontWeight: "600",
    color: colors.textSecondary,
  },
  serverToggleValue: {
    fontSize: fontSize.sm,
    color: colors.brand,
    marginTop: spacing.xs,
  },
  serverCard: {
    marginTop: spacing.md,
    padding: spacing.md,
    borderRadius: borderRadius.lg,
    backgroundColor: colors.surfaceSecondary,
    borderWidth: 1,
    borderColor: colors.borderLight,
    gap: spacing.md,
  },
  serverHint: {
    fontSize: fontSize.xs,
    lineHeight: 16,
    color: colors.textSecondary,
  },
  serverActions: {
    flexDirection: "row",
    gap: spacing.md,
  },
  secondaryButton: {
    flex: 1,
    borderRadius: borderRadius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: spacing.md,
  },
  secondaryButtonPrimary: {
    borderColor: colors.brand,
    backgroundColor: colors.brandBg,
  },
  secondaryButtonText: {
    fontSize: fontSize.sm,
    fontWeight: "600",
    color: colors.text,
  },
  secondaryButtonPrimaryText: {
    fontSize: fontSize.sm,
    fontWeight: "700",
    color: colors.brand,
  },
  serverMessage: {
    fontSize: fontSize.xs,
    color: colors.textSecondary,
    lineHeight: 16,
  },
  button: {
    backgroundColor: colors.brand,
    borderRadius: borderRadius.md,
    paddingVertical: spacing.md + 2,
    alignItems: "center",
    marginTop: spacing.md,
    ...shadow.elevated,
  },
  buttonDisabled: {
    opacity: 0.6,
  },
  buttonText: {
    color: colors.textOnBrand,
    fontSize: fontSize.lg,
    fontWeight: "700",
  },
  footer: {
    textAlign: "center",
    fontSize: fontSize.xs,
    color: colors.textTertiary,
    marginTop: spacing.xxxl,
  },
});
