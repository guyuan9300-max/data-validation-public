import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useAppChromeInsets } from "../../lib/app-chrome";
import { SimpleMarkdown } from "../../lib/simple-markdown";
import { colors, fontSize, spacing, borderRadius, shadow } from "../../lib/theme";
import { useAndroidBackToTasks } from "../../lib/android-back";
import { ChevronDown, Mic, Send, Copy, Layers, FileText, Clock, CheckCircle2, AlertCircle } from "lucide-react-native";
import { enqueueConsultationKnowledgeRequest, fetchConsultationKnowledgeRequests, fetchTaskBoard, sendConsultationChat } from "../../lib/api";
import type { ConsultationKnowledgeRequestRecord } from "../../lib/api";
import * as cache from "../../lib/cache";
import type { TaskRecord } from "../../lib/types";

// ─── Types ──────────────────────────────────────

interface ChatMessage {
  readonly id: string;
  readonly role: "ai" | "user";
  readonly text: string;
}

interface ContextOption {
  readonly id: string;
  readonly label: string;
  readonly clientName: string;
}

// ─── Constants ──────────────────────────────────

const AI_THINKING_PLACEHOLDER = "正在思考...";

function buildGreeting(clientName: string): string {
  return `你好，我是你的咨询助理。基于你下午要和${clientName}开会，你想了解什么？`;
}

const DEFAULT_QUICK_QUESTIONS: readonly string[] = [
  "查看上次会议共识",
  "这条合作线推进到哪了？",
  "帮我准备会前要点",
  "当前最该推进什么？",
] as const;

let messageIdCounter = 0;
function nextMessageId(): string {
  messageIdCounter += 1;
  return `msg-${messageIdCounter}`;
}

// ─── Component ──────────────────────────────────

export default function ConsultScreen() {
  const chrome = useAppChromeInsets();
  const [tasks, setTasks] = useState<readonly TaskRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [contextOptions, setContextOptions] = useState<readonly ContextOption[]>([]);
  const [selectedContext, setSelectedContext] = useState<ContextOption | null>(null);
  const [showContextPicker, setShowContextPicker] = useState(false);

  const [messages, setMessages] = useState<readonly ChatMessage[]>([]);
  const [inputText, setInputText] = useState("");
  const [headerHeight, setHeaderHeight] = useState(0);
  const [pendingKnowledgeActionKey, setPendingKnowledgeActionKey] = useState<string | null>(null);
  const [knowledgeRequests, setKnowledgeRequests] = useState<readonly ConsultationKnowledgeRequestRecord[]>([]);
  const [showKnowledgePanel, setShowKnowledgePanel] = useState(false);

  const [keyboardVisible, setKeyboardVisible] = useState(false);
  const flatListRef = useRef<FlatList<ChatMessage>>(null);

  // Track keyboard visibility to adjust input bar padding
  useEffect(() => {
    const showEvent = Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow";
    const hideEvent = Platform.OS === "ios" ? "keyboardWillHide" : "keyboardDidHide";
    const showSub = Keyboard.addListener(showEvent, () => setKeyboardVisible(true));
    const hideSub = Keyboard.addListener(hideEvent, () => setKeyboardVisible(false));
    return () => { showSub.remove(); hideSub.remove(); };
  }, []);

  useAndroidBackToTasks(
    useCallback(() => {
      if (showContextPicker) {
        setShowContextPicker(false);
        return true;
      }
      return false;
    }, [showContextPicker]),
  );

  // Fetch tasks and extract contexts (cache-first)
  useEffect(() => {
    let cancelled = false;
    const contextInitializedRef = { current: false };

    const applyBoard = (board: { tasks: typeof tasks }) => {
      if (cancelled) return;
      setTasks(board.tasks);

      // Extract unique client contexts from tasks
      const clientMap = new Map<string, ContextOption>();
      for (const t of board.tasks) {
        if (t.clientId && t.clientName && !clientMap.has(t.clientId)) {
          clientMap.set(t.clientId, {
            id: t.clientId,
            label: `今日任务 · ${t.clientName}`,
            clientName: t.clientName,
          });
        }
      }

      const options = Array.from(clientMap.values());

      if (options.length === 0) {
        options.push({
          id: "default",
          label: "今日任务 · 通用",
          clientName: "客户",
        });
      }

      setContextOptions(options);
      // Only set initial context/greeting once (from first data, cached or network)
      if (!contextInitializedRef.current) {
        contextInitializedRef.current = true;
        const firstOption = options[0];
        setSelectedContext(firstOption);
        setMessages([
          {
            id: nextMessageId(),
            role: "ai",
            text: buildGreeting(firstOption.clientName),
          },
        ]);
      }
    };

    cache.loadWithCache(cache.KEYS.taskBoard, fetchTaskBoard, applyBoard)
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : "加载失败");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    // Also fetch knowledge request status
    cache.loadWithCache(
      cache.KEYS.consultKnowledgeRequests,
      fetchConsultationKnowledgeRequests,
      (requests) => { if (!cancelled) setKnowledgeRequests(requests); },
    ).catch(() => {});

    return () => { cancelled = true; };
  }, []);

  const refreshKnowledgeRequests = useCallback(() => {
    fetchConsultationKnowledgeRequests()
      .then((requests) => setKnowledgeRequests(requests))
      .catch(() => {});
  }, []);

  // Handle context change
  const handleContextChange = useCallback((option: ContextOption) => {
    setSelectedContext(option);
    setShowContextPicker(false);
    setMessages([
      {
        id: nextMessageId(),
        role: "ai",
        text: buildGreeting(option.clientName),
      },
    ]);
  }, []);

  const [aiLoading, setAiLoading] = useState(false);

  // Build task context string for AI
  const taskContextSummary = useMemo(() => {
    if (tasks.length === 0) return undefined;
    const todayTasks = tasks.slice(0, 5).map((t) => t.title).join("、");
    return `今日任务：${todayTasks}`;
  }, [tasks]);

  // Send message with real AI
  const handleSend = useCallback(
    (text: string) => {
      const trimmed = text.trim();
      if (!trimmed || aiLoading) return;

      const userMsg: ChatMessage = {
        id: nextMessageId(),
        role: "user",
        text: trimmed,
      };
      const placeholderId = nextMessageId();
      const placeholderMsg: ChatMessage = {
        id: placeholderId,
        role: "ai",
        text: AI_THINKING_PLACEHOLDER,
      };

      setMessages((prev) => [...prev, userMsg, placeholderMsg]);
      setInputText("");
      setAiLoading(true);

      setTimeout(() => {
        flatListRef.current?.scrollToEnd({ animated: true });
      }, 100);

      sendConsultationChat({
        message: trimmed,
        clientId: selectedContext && selectedContext.id !== "default" ? selectedContext.id : null,
        clientName: selectedContext?.clientName ?? null,
        eventLineId: null,
        taskContext: taskContextSummary ?? null,
      })
        .then((response) => {
          setMessages((prev) =>
            prev.map((msg) =>
              msg.id === placeholderId
                ? { ...msg, text: response.reply }
                : msg,
            ),
          );
        })
        .catch((err: unknown) => {
          const errorText =
            err instanceof Error ? err.message : "AI 回复失败，请稍后重试";
          setMessages((prev) =>
            prev.map((msg) =>
              msg.id === placeholderId
                ? { ...msg, text: `[错误] ${errorText}` }
                : msg,
            ),
          );
        })
        .finally(() => {
          setAiLoading(false);
          setTimeout(() => {
            flatListRef.current?.scrollToEnd({ animated: true });
          }, 100);
        });
    },
    [aiLoading, selectedContext, taskContextSummary],
  );

  const handleQuickQuestion = useCallback(
    (question: string) => {
      handleSend(question);
    },
    [handleSend],
  );

  const handleSubmit = useCallback(() => {
    handleSend(inputText);
  }, [handleSend, inputText]);

  const findPromptForAnswer = useCallback(
    (messageId: string) => {
      const targetIndex = messages.findIndex((item) => item.id === messageId);
      if (targetIndex <= 0) return "";
      for (let index = targetIndex - 1; index >= 0; index -= 1) {
        const candidate = messages[index];
        if (candidate?.role === "user") {
          return candidate.text.trim();
        }
      }
      return "";
    },
    [messages],
  );

  const handleKnowledgeAction = useCallback(
    async (message: ChatMessage, target: "vector_memory" | "document_archive") => {
      if (message.role !== "ai") return;
      const actionKey = `${message.id}:${target}`;
      setPendingKnowledgeActionKey(actionKey);
      try {
        await enqueueConsultationKnowledgeRequest({
          target,
          question: findPromptForAnswer(message.id),
          answer: message.text,
          clientId: selectedContext && selectedContext.id !== "default" ? selectedContext.id : null,
          clientName: selectedContext?.clientName ?? null,
        });
        Alert.alert(
          "已发送到云端",
          target === "vector_memory"
            ? "这条答案已登记到向量沉淀队列，桌面端会继续做本地知识入库。"
            : "这条答案已登记到文档沉淀队列，桌面端会继续生成正式文档。",
        );
        refreshKnowledgeRequests();
      } catch (error) {
        const messageText = error instanceof Error ? error.message : "沉淀请求发送失败";
        Alert.alert("发送失败", messageText);
      } finally {
        setPendingKnowledgeActionKey((current) => (current === actionKey ? null : current));
      }
    },
    [findPromptForAnswer, selectedContext, refreshKnowledgeRequests],
  );

  // ─── Render ─────────────────────────────────────

  if (loading) {
    return (
      <SafeAreaView style={[styles.centered, { paddingTop: chrome.screenTopPadding, paddingBottom: chrome.screenBottomPadding }]} edges={["left", "right"]}>
        <ActivityIndicator size="large" color={colors.brand} />
        <Text style={styles.loadingText}>加载中...</Text>
      </SafeAreaView>
    );
  }

  if (error) {
    return (
      <SafeAreaView style={[styles.centered, { paddingTop: chrome.screenTopPadding, paddingBottom: chrome.screenBottomPadding }]} edges={["left", "right"]}>
        <Text style={styles.errorText}>{error}</Text>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container} edges={["left", "right"]}>
      <KeyboardAvoidingView
        style={styles.flex1}
        behavior={Platform.OS === "ios" ? "padding" : "height"}
        keyboardVerticalOffset={Platform.OS === "ios" ? 0 : 0}
      >
        {/* Header */}
        <View
          style={[styles.header, { paddingTop: chrome.headerTopPadding }]}
          onLayout={(event) => setHeaderHeight(event.nativeEvent.layout.height)}
        >
          <Text style={styles.headerTitle}>咨询助手</Text>
          <View style={styles.contextRow}>
            <Text style={styles.contextLabel}>当前上下文：</Text>
            <TouchableOpacity
              style={styles.contextChip}
              onPress={() => setShowContextPicker((current) => !current)}
              activeOpacity={0.7}
            >
              <Text style={styles.contextChipText} numberOfLines={1}>
                {selectedContext?.label ?? "选择上下文"}
              </Text>
              <ChevronDown size={12} color={colors.brand} />
            </TouchableOpacity>
          </View>
        </View>

        {/* Chat area */}
        <FlatList
          ref={flatListRef}
          data={messages}
          keyExtractor={(item) => item.id}
          style={styles.chatList}
          contentContainerStyle={styles.chatContent}
          renderItem={({ item }) => (
            <View
              style={[
                styles.messageBubble,
                item.role === "ai" ? styles.aiBubble : styles.userBubble,
              ]}
            >
              {item.text === AI_THINKING_PLACEHOLDER ? (
                <View style={styles.thinkingRow}>
                  <ActivityIndicator size="small" color={colors.brand} />
                  <Text style={[styles.messageText, { marginLeft: 8, color: colors.textSecondary }]}>
                    {AI_THINKING_PLACEHOLDER}
                  </Text>
                </View>
              ) : item.role === "user" ? (
                <Text style={[styles.messageText, styles.userMessageText]}>
                  {item.text}
                </Text>
              ) : (
                <SimpleMarkdown text={item.text} baseStyle={styles.messageText} />
              )}
              {item.role === "ai" && item.text !== AI_THINKING_PLACEHOLDER && !item.text.startsWith("[错误]") && (
                <View style={styles.actionIcons}>
                  <TouchableOpacity style={styles.actionIcon}>
                    <Copy size={14} color={colors.textSecondary} />
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.actionIcon}
                    onPress={() => {
                      void handleKnowledgeAction(item, "vector_memory");
                    }}
                    disabled={pendingKnowledgeActionKey === `${item.id}:vector_memory`}
                  >
                    {pendingKnowledgeActionKey === `${item.id}:vector_memory` ? (
                      <ActivityIndicator size="small" color={colors.brand} />
                    ) : (
                      <Layers size={14} color={colors.textSecondary} />
                    )}
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.actionIcon}
                    onPress={() => {
                      void handleKnowledgeAction(item, "document_archive");
                    }}
                    disabled={pendingKnowledgeActionKey === `${item.id}:document_archive`}
                  >
                    {pendingKnowledgeActionKey === `${item.id}:document_archive` ? (
                      <ActivityIndicator size="small" color={colors.brand} />
                    ) : (
                      <FileText size={14} color={colors.textSecondary} />
                    )}
                  </TouchableOpacity>
                </View>
              )}
            </View>
          )}
          ListFooterComponent={
            messages.length <= 1 ? (
              <View style={styles.quickQuestions}>
                {DEFAULT_QUICK_QUESTIONS.map((q) => (
                  <TouchableOpacity
                    key={q}
                    style={styles.quickChip}
                    onPress={() => handleQuickQuestion(q)}
                    activeOpacity={0.7}
                  >
                    <Text style={styles.quickChipText}>{q}</Text>
                  </TouchableOpacity>
                ))}
              </View>
            ) : null
          }
          onContentSizeChange={() => {
            flatListRef.current?.scrollToEnd({ animated: true });
          }}
        />

        {/* Knowledge request status panel */}
        {knowledgeRequests.length > 0 && (
          <TouchableOpacity
            style={styles.knowledgeStatusBar}
            onPress={() => setShowKnowledgePanel((v) => !v)}
            activeOpacity={0.7}
          >
            <Layers size={14} color={colors.brand} />
            <Text style={styles.knowledgeStatusText}>
              知识沉淀 {knowledgeRequests.filter((r) => r.status === "pending" || r.status === "processing").length} 处理中
              {" / "}
              {knowledgeRequests.filter((r) => r.status === "completed").length} 已完成
            </Text>
            <ChevronDown size={12} color={colors.textSecondary} style={showKnowledgePanel ? { transform: [{ rotate: "180deg" }] } : undefined} />
          </TouchableOpacity>
        )}
        {showKnowledgePanel && knowledgeRequests.length > 0 && (
          <View style={styles.knowledgePanel}>
            {knowledgeRequests.slice(0, 8).map((req) => (
              <View key={req.id} style={styles.knowledgeRow}>
                {req.status === "completed" ? (
                  <CheckCircle2 size={12} color="#10B981" />
                ) : req.status === "failed" ? (
                  <AlertCircle size={12} color={colors.error} />
                ) : (
                  <Clock size={12} color={colors.brand} />
                )}
                <Text style={styles.knowledgeTarget}>
                  {req.target === "vector_memory" ? "向量" : "文档"}
                </Text>
                <Text style={styles.knowledgeQuestion} numberOfLines={1}>
                  {req.question || req.answer?.slice(0, 30) || "—"}
                </Text>
                <Text style={styles.knowledgeStatusLabel}>
                  {req.status === "pending" ? "待处理" : req.status === "processing" ? "处理中" : req.status === "completed" ? "已完成" : "失败"}
                </Text>
              </View>
            ))}
          </View>
        )}

        {/* Input bar */}
        <View style={[styles.inputBar, { paddingBottom: keyboardVisible ? spacing.sm : chrome.tabBarHeight + spacing.xs }]}>
          <TouchableOpacity style={styles.micButton}>
            <Mic size={18} color={colors.textSecondary} />
          </TouchableOpacity>
          <TextInput
            style={styles.textInput}
            placeholder="输入问题或长按录音..."
            placeholderTextColor={colors.textTertiary}
            value={inputText}
            onChangeText={setInputText}
            onSubmitEditing={handleSubmit}
            returnKeyType="send"
            multiline={false}
          />
          <TouchableOpacity
            style={[
              styles.sendButton,
              (!inputText.trim() || aiLoading) && styles.sendButtonDisabled,
            ]}
            onPress={handleSubmit}
            disabled={!inputText.trim() || aiLoading}
            activeOpacity={0.7}
          >
            {aiLoading ? (
              <ActivityIndicator size="small" color={colors.textOnBrand} />
            ) : (
              <Send size={20} color={colors.textOnBrand} />
            )}
          </TouchableOpacity>
        </View>
      </KeyboardAvoidingView>

      {showContextPicker ? (
        <View style={styles.contextPickerOverlay}>
          <TouchableOpacity
            style={styles.contextPickerBackdrop}
            activeOpacity={1}
            onPress={() => setShowContextPicker(false)}
          />
          <View
            style={[
              styles.contextPickerCard,
              { top: Math.max(headerHeight - spacing.xs, spacing.xxxl) },
            ]}
          >
            <Text style={styles.contextPickerTitle}>选择上下文</Text>
            <View style={styles.contextPickerList}>
              {contextOptions.map((item) => (
                <TouchableOpacity
                  key={item.id}
                  style={[
                    styles.contextOptionRow,
                    selectedContext?.id === item.id &&
                      styles.contextOptionSelected,
                  ]}
                  onPress={() => handleContextChange(item)}
                  activeOpacity={0.7}
                >
                  <View style={styles.contextOptionCopy}>
                    <Text
                      style={[
                        styles.contextOptionText,
                        selectedContext?.id === item.id &&
                          styles.contextOptionTextSelected,
                      ]}
                    >
                      {item.label}
                    </Text>
                    <Text style={styles.contextOptionMeta}>{item.clientName}</Text>
                  </View>
                </TouchableOpacity>
              ))}
            </View>
          </View>
        </View>
      ) : null}
    </SafeAreaView>
  );
}

// ─── Styles ─────────────────────────────────────

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  flex1: {
    flex: 1,
  },
  centered: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.background,
  },
  loadingText: {
    marginTop: spacing.md,
    color: colors.textSecondary,
    fontSize: fontSize.md,
  },
  errorText: {
    color: colors.error,
    fontSize: fontSize.md,
  },

  // Header
  header: {
    backgroundColor: colors.surface,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    paddingBottom: spacing.md,
    borderBottomWidth: 0.5,
    borderBottomColor: colors.borderLight,
  },
  headerTitle: {
    fontSize: fontSize.xxl,
    fontWeight: "700",
    color: colors.text,
    marginBottom: spacing.sm,
  },
  contextRow: {
    flexDirection: "row",
    alignItems: "center",
  },
  contextLabel: {
    fontSize: fontSize.sm,
    color: colors.textSecondary,
  },
  contextChip: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: colors.brandBg,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    borderRadius: borderRadius.full,
    maxWidth: 240,
  },
  contextChipText: {
    fontSize: fontSize.sm,
    color: colors.brand,
    fontWeight: "600",
    flexShrink: 1,
  },
  chevron: {
    fontSize: 8,
    color: colors.brand,
    marginLeft: spacing.xs,
  },

  // Chat
  chatList: {
    flex: 1,
  },
  chatContent: {
    padding: spacing.lg,
    paddingBottom: spacing.xl,
  },
  messageBubble: {
    maxWidth: "85%",
    marginBottom: spacing.md,
    padding: spacing.lg,
    borderRadius: borderRadius.lg,
  },
  aiBubble: {
    alignSelf: "flex-start",
    backgroundColor: colors.surfaceSecondary,
    borderBottomLeftRadius: borderRadius.sm,
  },
  userBubble: {
    alignSelf: "flex-end",
    backgroundColor: colors.brand,
    borderBottomRightRadius: borderRadius.sm,
  },
  messageText: {
    fontSize: fontSize.md,
    color: colors.text,
    lineHeight: 22,
  },
  userMessageText: {
    color: colors.textOnBrand,
  },
  thinkingRow: {
    flexDirection: "row",
    alignItems: "center",
  },
  actionIcons: {
    flexDirection: "row",
    marginTop: spacing.sm,
    gap: spacing.md,
  },
  actionIcon: {
    width: 28,
    height: 28,
    borderRadius: borderRadius.sm,
    backgroundColor: colors.surface,
    alignItems: "center",
    justifyContent: "center",
  },
  actionIconText: {
    fontSize: 14,
  },

  // Quick questions
  quickQuestions: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.sm,
    marginTop: spacing.md,
  },
  quickChip: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: borderRadius.full,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
  },
  quickChipText: {
    fontSize: fontSize.sm,
    color: colors.brand,
    fontWeight: "500",
  },

  // Knowledge status
  knowledgeStatusBar: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    backgroundColor: colors.brandBg,
    gap: spacing.sm,
  },
  knowledgeStatusText: {
    flex: 1,
    fontSize: fontSize.xs,
    color: colors.brand,
    fontWeight: "600",
  },
  knowledgePanel: {
    backgroundColor: colors.surface,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.borderLight,
    maxHeight: 200,
  },
  knowledgeRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingVertical: 4,
  },
  knowledgeTarget: {
    fontSize: fontSize.xs,
    fontWeight: "700",
    color: colors.textSecondary,
    width: 28,
  },
  knowledgeQuestion: {
    flex: 1,
    fontSize: fontSize.xs,
    color: colors.text,
  },
  knowledgeStatusLabel: {
    fontSize: fontSize.xs,
    color: colors.textTertiary,
  },

  // Input bar
  inputBar: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: colors.surface,
    paddingHorizontal: spacing.md,
    paddingTop: spacing.sm,
    paddingBottom: spacing.sm,
    borderTopWidth: 0.5,
    borderTopColor: colors.borderLight,
    gap: spacing.sm,
  },
  micButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.surfaceSecondary,
    alignItems: "center",
    justifyContent: "center",
  },
  micIcon: {
    fontSize: 18,
  },
  textInput: {
    flex: 1,
    height: 40,
    backgroundColor: colors.surfaceSecondary,
    borderRadius: borderRadius.full,
    paddingHorizontal: spacing.lg,
    fontSize: fontSize.md,
    color: colors.text,
  },
  sendButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.brand,
    alignItems: "center",
    justifyContent: "center",
  },
  sendButtonDisabled: {
    backgroundColor: colors.surfaceSecondary,
  },
  sendIcon: {
    fontSize: 20,
    color: colors.textOnBrand,
    fontWeight: "700",
  },

  // Context picker
  contextPickerOverlay: {
    ...StyleSheet.absoluteFillObject,
    zIndex: 20,
  },
  contextPickerBackdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: "rgba(8, 15, 40, 0.16)",
  },
  contextPickerCard: {
    position: "absolute",
    right: spacing.lg,
    width: 272,
    backgroundColor: colors.surface,
    borderRadius: 24,
    padding: spacing.sm,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderLight,
    ...shadow.softCard,
  },
  contextPickerTitle: {
    fontSize: fontSize.xs,
    fontWeight: "600",
    color: colors.textSecondary,
    letterSpacing: 0.2,
    paddingHorizontal: spacing.md,
    paddingTop: spacing.sm,
    paddingBottom: spacing.xs,
  },
  contextPickerList: {
    gap: spacing.xs,
  },
  contextOptionRow: {
    borderRadius: 18,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md,
  },
  contextOptionSelected: {
    backgroundColor: colors.brandBg,
  },
  contextOptionCopy: {
    gap: 2,
  },
  contextOptionText: {
    fontSize: fontSize.sm,
    color: colors.text,
    fontWeight: "600",
  },
  contextOptionTextSelected: {
    color: colors.brand,
  },
  contextOptionMeta: {
    fontSize: fontSize.xs,
    color: colors.textTertiary,
  },
});
