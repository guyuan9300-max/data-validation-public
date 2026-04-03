import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Animated,
  AppState,
  NativeSyntheticEvent,
  NativeTouchEvent,
  Modal,
  PanResponder,
  Platform,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useLocalSearchParams } from "expo-router";
import { useFocusEffect } from "@react-navigation/native";
import * as Haptics from "expo-haptics";
import * as api from "../../lib/api";
import * as cache from "../../lib/cache";
import { useAndroidExitApp } from "../../lib/android-back";
import { useAppChromeInsets } from "../../lib/app-chrome";
import { useAuth } from "../../lib/auth-context";
import type { SmartTaskDraft, TaskBoardResponse, TaskRecord } from "../../lib/types";
import { borderRadius, colors, shadow } from "../../lib/theme";
import { ChevronRight, ChevronDown, Inbox } from "lucide-react-native";
import TaskDetail from "../../components/TaskDetail";
import CreateTask from "../../components/CreateTask";
import RecordNote from "../../components/RecordNote";
import SmartInputSheet from "../../components/SmartInputSheet";
import TaskReviewComposer from "../../components/TaskReviewComposer";
import {
  flushQueuedSmartInputDrafts,
} from "../../lib/smart-input-queue";

// ─── Constants ─────────────────────────────────

type FilterKey = "today" | "collab_inbox" | "unreviewed" | "all";

const FILTERS: { key: FilterKey; label: string }[] = [
  { key: "today", label: "今日任务" },
  { key: "collab_inbox", label: "协作收件箱" },
  { key: "unreviewed", label: "未复盘" },
  { key: "all", label: "全部任务" },
];

const SWIPE_ACTION_WIDTH = 92;
const SWIPE_OPEN_THRESHOLD = 28;
const DRAG_DOT_SIZE = 52;
const DRAG_DOT_FINGER_OFFSET_Y = 60;
const DRAG_CANCEL_DISTANCE = 8;

type SwipeActionDirection = "edit" | "delete" | null;

// ─── Helpers ───────────────────────────────────

function formatDate(): string {
  const d = new Date();
  const weekdays = ["星期日", "星期一", "星期二", "星期三", "星期四", "星期五", "星期六"];
  return `${d.getMonth() + 1}月${d.getDate()}日 · ${weekdays[d.getDay()]}`;
}

function formatDateKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function parseDueDateForDisplay(dueDate: string): Date | null {
  if (dueDate.includes("T")) {
    const dateTime = new Date(dueDate);
    return Number.isNaN(dateTime.getTime()) ? null : dateTime;
  }

  const match = dueDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return null;

  const [, year, month, day] = match;
  const dateOnly = new Date(Number(year), Number(month) - 1, Number(day));
  return Number.isNaN(dateOnly.getTime()) ? null : dateOnly;
}

function formatTimeLabel(dueDate: string): string {
  const d = parseDueDateForDisplay(dueDate);
  if (Number.isNaN(d.getTime())) return "";

  const todayKey = formatDateKey(new Date());
  const taskDateKey = formatDateKey(d);
  if (taskDateKey === todayKey && dueDate.includes("T")) {
    return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  }
  if (taskDateKey === todayKey) return "今天";

  const currentYear = new Date().getFullYear();
  if (d.getFullYear() === currentYear) {
    return `${d.getMonth() + 1}月${d.getDate()}日`;
  }
  return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function resolveSwipeOffset(direction: SwipeActionDirection): number {
  if (direction === "edit") return SWIPE_ACTION_WIDTH;
  if (direction === "delete") return -SWIPE_ACTION_WIDTH;
  return 0;
}

function isCollabInboxTask(task: TaskRecord): boolean {
  return task.viewerInboxStatus === "pending";
}

function buildTaskMeta(task: TaskRecord): string {
  if (isCollabInboxTask(task)) {
    const assigner =
      task.ownerName ||
      task.collaborators?.find((item) => item.isOwner)?.fullName ||
      null;
    const base = assigner ? `协作待确认 · ${assigner}` : "协作待确认";
    if (task.clientName) return `${base} · 客户：${task.clientName}`;
    if (task.eventLineName) return `${base} · ${task.eventLineName}`;
    if (task.listName) return `${base} · ${task.listName}`;
    return base;
  }
  return (
    task.description ||
    (task.clientName ? `客户：${task.clientName}` : task.eventLineName ? task.eventLineName : task.listName)
  );
}

function hasScheduledDate(task: TaskRecord): boolean {
  return Boolean(task.dueDate && task.dueDate.trim().length > 0);
}

// ─── ScheduledCardWithDrag ─────────────────────
// Lightweight wrapper that adds long-press → drag-to-calendar on scheduled cards.

interface ScheduledCardWithDragProps {
  task: TaskRecord;
  isDone: boolean;
  onPress: () => void;
  onDragStart?: (task: TaskRecord, pageX: number, pageY: number) => void;
  onDragMove?: (pageX: number, pageY: number) => void;
  onDragEnd?: () => void;
}

function ScheduledCardWithDrag({
  task,
  isDone,
  onPress,
  onDragStart,
  onDragMove,
  onDragEnd,
}: ScheduledCardWithDragProps) {
  const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dragActivatedRef = useRef(false);
  const touchStartRef = useRef({ x: 0, y: 0 });
  const lastTouchRef = useRef({ x: 0, y: 0 });

  const clearLongPressTimer = useCallback(() => {
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  }, []);

  const handleTouchStart = useCallback((event: NativeSyntheticEvent<NativeTouchEvent>) => {
    const touch = event.nativeEvent.touches[0];
    if (!touch) return;
    touchStartRef.current = { x: touch.pageX, y: touch.pageY };
    lastTouchRef.current = { x: touch.pageX, y: touch.pageY };
    dragActivatedRef.current = false;
    clearLongPressTimer();
    longPressTimerRef.current = setTimeout(() => {
      dragActivatedRef.current = true;
      onDragStart?.(task, lastTouchRef.current.x, lastTouchRef.current.y);
    }, 260);
  }, [clearLongPressTimer, onDragStart, task]);

  const handleTouchMove = useCallback((event: NativeSyntheticEvent<NativeTouchEvent>) => {
    const touch = event.nativeEvent.touches[0];
    if (!touch) return;
    lastTouchRef.current = { x: touch.pageX, y: touch.pageY };
    if (dragActivatedRef.current) {
      onDragMove?.(touch.pageX, touch.pageY);
      return;
    }
    const dx = touch.pageX - touchStartRef.current.x;
    const dy = touch.pageY - touchStartRef.current.y;
    if (Math.abs(dx) > DRAG_CANCEL_DISTANCE || Math.abs(dy) > DRAG_CANCEL_DISTANCE) {
      clearLongPressTimer();
    }
  }, [clearLongPressTimer, onDragMove]);

  const handleTouchEnd = useCallback(() => {
    clearLongPressTimer();
    if (dragActivatedRef.current) {
      dragActivatedRef.current = false;
      onDragEnd?.();
    }
  }, [clearLongPressTimer, onDragEnd]);

  const handleTouchCancel = useCallback(() => {
    clearLongPressTimer();
  }, [clearLongPressTimer]);

  return (
    <View
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      onTouchCancel={handleTouchCancel}
    >
      <TouchableOpacity
        style={s.scheduledCard}
        activeOpacity={0.78}
        onPress={() => { if (!dragActivatedRef.current) onPress(); }}
      >
        <View style={[s.scheduledDot, { backgroundColor: isDone ? "#10B981" : "#8B5CF6" }]} />
        <View style={s.scheduledCardBody}>
          <Text style={[s.scheduledCardTitle, isDone && s.scheduledCardTitleDone]} numberOfLines={1}>
            {task.title}
          </Text>
          {task.clientName && (
            <Text style={s.scheduledCardMeta} numberOfLines={1}>{task.clientName}</Text>
          )}
        </View>
        {task.dueDate && (
          <Text style={s.scheduledCardTime}>{formatTimeLabel(task.dueDate)}</Text>
        )}
        <ChevronRight size={16} strokeWidth={1.6} color="#CDD3DD" />
      </TouchableOpacity>
    </View>
  );
}

// ─── SwipeInboxCard ────────────────────────────

interface SwipeInboxCardProps {
  task: TaskRecord;
  isDone: boolean;
  openDirection: SwipeActionDirection;
  onOpenDirectionChange: (direction: SwipeActionDirection) => void;
  onPress: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onDragStart?: (task: TaskRecord, pageX: number, pageY: number) => void;
  onDragMove?: (pageX: number, pageY: number) => void;
  onDragEnd?: () => void;
}

function SwipeInboxCard({
  task,
  isDone,
  openDirection,
  onOpenDirectionChange,
  onPress,
  onEdit,
  onDelete,
  onDragStart,
  onDragMove,
  onDragEnd,
}: SwipeInboxCardProps) {
  const translateX = useRef(new Animated.Value(resolveSwipeOffset(openDirection))).current;
  const gestureStartOffsetRef = useRef(resolveSwipeOffset(openDirection));
  const isCollabInbox = isCollabInboxTask(task);
  const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dragActivatedRef = useRef(false);
  const touchStartRef = useRef({ x: 0, y: 0 });
  const lastTouchRef = useRef({ x: 0, y: 0 });

  const clearLongPressTimer = useCallback(() => {
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    Animated.spring(translateX, {
      toValue: resolveSwipeOffset(openDirection),
      useNativeDriver: true,
      speed: 24,
      bounciness: 4,
    }).start();
  }, [openDirection, translateX]);

  const swipeResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => false,
        onStartShouldSetPanResponderCapture: () => false,
        onMoveShouldSetPanResponder: (_, gestureState) =>
          !dragActivatedRef.current &&
          Math.abs(gestureState.dx) > Math.abs(gestureState.dy) + 6 && Math.abs(gestureState.dx) > 12,
        onPanResponderGrant: () => {
          clearLongPressTimer();
          gestureStartOffsetRef.current = resolveSwipeOffset(openDirection);
        },
        onPanResponderMove: (_, gestureState) => {
          if (dragActivatedRef.current) return;
          translateX.setValue(
            clamp(gestureStartOffsetRef.current + gestureState.dx, -SWIPE_ACTION_WIDTH, SWIPE_ACTION_WIDTH),
          );
        },
        onPanResponderRelease: (_, gestureState) => {
          if (dragActivatedRef.current) {
            return;
          }
          const nextOffset = clamp(
            gestureStartOffsetRef.current + gestureState.dx,
            -SWIPE_ACTION_WIDTH,
            SWIPE_ACTION_WIDTH,
          );
          if (nextOffset <= -SWIPE_OPEN_THRESHOLD) {
            onOpenDirectionChange("delete");
            void Haptics.selectionAsync();
            return;
          }
          if (nextOffset >= SWIPE_OPEN_THRESHOLD) {
            onOpenDirectionChange("edit");
            void Haptics.selectionAsync();
            return;
          }
          onOpenDirectionChange(null);
        },
        onPanResponderTerminate: () => {
          clearLongPressTimer();
          onOpenDirectionChange(null);
        },
      }),
    [clearLongPressTimer, onOpenDirectionChange, openDirection, translateX],
  );

  const swipeOpen = openDirection !== null;

  const handleTouchStart = useCallback((event: NativeSyntheticEvent<NativeTouchEvent>) => {
    if (swipeOpen) return;
    const touch = event.nativeEvent.touches[0];
    if (!touch) return;
    touchStartRef.current = { x: touch.pageX, y: touch.pageY };
    lastTouchRef.current = { x: touch.pageX, y: touch.pageY };
    dragActivatedRef.current = false;
    clearLongPressTimer();
    longPressTimerRef.current = setTimeout(() => {
      dragActivatedRef.current = true;
      onDragStart?.(task, lastTouchRef.current.x, lastTouchRef.current.y);
    }, 260);
  }, [clearLongPressTimer, onDragStart, swipeOpen, task]);

  const handleTouchMove = useCallback((event: NativeSyntheticEvent<NativeTouchEvent>) => {
    const touch = event.nativeEvent.touches[0];
    if (!touch) return;
    lastTouchRef.current = { x: touch.pageX, y: touch.pageY };
    if (dragActivatedRef.current) {
      onDragMove?.(touch.pageX, touch.pageY);
      return;
    }
    const dx = touch.pageX - touchStartRef.current.x;
    const dy = touch.pageY - touchStartRef.current.y;
    if (Math.abs(dx) > DRAG_CANCEL_DISTANCE || Math.abs(dy) > DRAG_CANCEL_DISTANCE) {
      clearLongPressTimer();
    }
  }, [clearLongPressTimer, onDragMove]);

  const handleTouchEnd = useCallback(() => {
    clearLongPressTimer();
    if (dragActivatedRef.current) {
      dragActivatedRef.current = false;
      onDragEnd?.();
    }
  }, [clearLongPressTimer, onDragEnd]);

  const handleTouchCancel = useCallback(() => {
    clearLongPressTimer();
    // Do not end an active drag on responder cancellation.
    // The parent scroll view / modal transition may transiently cancel the
    // original touch target before the user actually lifts the finger.
  }, [clearLongPressTimer]);

  return (
    <View style={s.swipeCardShell}>
      <View style={s.swipeActionsLayer} pointerEvents="box-none">
        <Animated.View
          style={[
            s.swipeAction,
            s.swipeActionEdit,
            {
              opacity: translateX.interpolate({
                inputRange: [0, SWIPE_ACTION_WIDTH],
                outputRange: [0, 1],
                extrapolate: "clamp",
              }),
            },
          ]}
          pointerEvents={openDirection === "edit" ? "auto" : "none"}
        >
          <TouchableOpacity style={StyleSheet.absoluteFill} activeOpacity={0.82} onPress={onEdit}>
            <View style={[s.swipeAction, s.swipeActionEdit, { position: "relative", width: "100%", height: "100%" }]}>
              <Text style={s.swipeActionText}>编辑</Text>
            </View>
          </TouchableOpacity>
        </Animated.View>
        <Animated.View
          style={[
            s.swipeAction,
            s.swipeActionDelete,
            {
              opacity: translateX.interpolate({
                inputRange: [-SWIPE_ACTION_WIDTH, 0],
                outputRange: [1, 0],
                extrapolate: "clamp",
              }),
            },
          ]}
          pointerEvents={openDirection === "delete" ? "auto" : "none"}
        >
          <TouchableOpacity style={StyleSheet.absoluteFill} activeOpacity={0.82} onPress={onDelete}>
            <View style={[s.swipeAction, s.swipeActionDelete, { position: "relative", width: "100%", height: "100%" }]}>
              <Text style={s.swipeActionText}>删除</Text>
            </View>
          </TouchableOpacity>
        </Animated.View>
      </View>
      <Animated.View
        style={[s.swipeCardWrap, { transform: [{ translateX }] }]}
        {...swipeResponder.panHandlers}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onTouchCancel={handleTouchCancel}
      >
        <TouchableOpacity
          style={s.inboxCard}
          activeOpacity={swipeOpen ? 1 : 0.72}
          onPress={() => {
            if (swipeOpen) {
              onOpenDirectionChange(null);
              return;
            }
            onPress();
          }}
        >
          <View style={[s.inboxDot, { backgroundColor: isDone ? "#10B981" : isCollabInbox ? "#7C3AED" : task.priority === "high" ? "#F97316" : "#2563EB" }]} />
          <View style={s.inboxCardBody}>
            <View style={s.inboxCardTitleRow}>
              <Text style={[s.inboxCardTitle, isDone && s.inboxCardTitleDone]} numberOfLines={2}>
                {task.title}
              </Text>
              {isCollabInbox ? (
                <View style={s.inboxStatusBadge}>
                  <Text style={s.inboxStatusBadgeText}>待确认</Text>
                </View>
              ) : null}
            </View>
            <Text style={s.inboxCardMeta} numberOfLines={2}>
              {buildTaskMeta(task)}
            </Text>
          </View>
          <ChevronRight size={18} strokeWidth={1.9} color="#CDD3DD" />
        </TouchableOpacity>
      </Animated.View>
    </View>
  );
}

// ─── Main Component ────────────────────────────

export default function TasksScreen() {
  const { user } = useAuth();
  const chrome = useAppChromeInsets();
  const params = useLocalSearchParams<{ modal?: string; trigger?: string }>();
  const [board, setBoard] = useState<TaskBoardResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [filter, setFilter] = useState<FilterKey>("today");
  const [selectedTask, setSelectedTask] = useState<TaskRecord | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [showSmartInput, setShowSmartInput] = useState(false);
  const [showRecord, setShowRecord] = useState(false);
  const [recordTaskContext, setRecordTaskContext] = useState<TaskRecord | null>(null);
  const [reviewTaskContext, setReviewTaskContext] = useState<TaskRecord | null>(null);
  const [editingTask, setEditingTask] = useState<TaskRecord | null>(null);
  const [smartDraft, setSmartDraft] = useState<SmartTaskDraft | null>(null);
  const [createPreset, setCreatePreset] = useState<{ dueDate?: string; dueTime?: string }>({});
  const [smartInputPreset, setSmartInputPreset] = useState<{ dueDate?: string; dueTime?: string }>({});
  const [showFilterMenu, setShowFilterMenu] = useState(false);
  const [openSwipeTaskId, setOpenSwipeTaskId] = useState<string | null>(null);
  const [openSwipeDirection, setOpenSwipeDirection] = useState<SwipeActionDirection>(null);

  // ─── Drag-to-calendar state (declarations only — callbacks below) ──
  const [dragTask, setDragTask] = useState<TaskRecord | null>(null);
  const [dragCalendarMonth, setDragCalendarMonth] = useState(() => { const d = new Date(); return { year: d.getFullYear(), month: d.getMonth() }; });
  const [dragHoveredDate, setDragHoveredDate] = useState<string | null>(null);
  const dragDateRefs = useRef<Map<string, View>>(new Map());
  const dragDateLayouts = useRef<Map<string, { x: number; y: number; w: number; h: number }>>(new Map());
  const dragTranslate = useRef(new Animated.ValueXY({ x: 0, y: 0 })).current;
  const dragOpacity = useRef(new Animated.Value(0)).current;
  const dragScale = useRef(new Animated.Value(0.72)).current;

  const handledModalTriggerRef = useRef<string | null>(null);
  const smartInputRecoveryInFlightRef = useRef(false);
  const appStateRef = useRef(AppState.currentState);

  // ─── Data loading ────────────────────────────

  const loadData = useCallback(async (forceNetwork = false) => {
    try {
      await cache.loadWithCache(
        cache.KEYS.taskBoard,
        api.fetchTaskBoard,
        setBoard,
        { forceNetwork },
      );
    } catch (e) { console.warn(e); }
  }, []);

  useEffect(() => { (async () => { await loadData(); setLoading(false); })(); }, [loadData]);

  useFocusEffect(
    useCallback(() => {
      if (loading) return undefined;
      void loadData(true);
      return undefined;
    }, [loadData, loading]),
  );

  const recoverQueuedSmartInput = useCallback(async (silent: boolean = true) => {
    if (loading || showSmartInput || showRecord || showCreate || smartInputRecoveryInFlightRef.current) {
      return false;
    }
    smartInputRecoveryInFlightRef.current = true;
    try {
      const recovered = await flushQueuedSmartInputDrafts(1);
      const recoveredDraft = recovered[0];
      if (!recoveredDraft) return false;
      if (!silent) {
        Alert.alert("已恢复暂存语音", "网络恢复后，已自动把上次智能输入补传并生成草稿。");
      }
      setEditingTask(null);
      setSmartDraft(recoveredDraft.draft);
      setCreatePreset({
        dueDate: recoveredDraft.draft.dueDate ?? undefined,
        dueTime: recoveredDraft.draft.dueTime ?? undefined,
      });
      setShowCreate(true);
      return true;
    } catch {
      return false;
    } finally {
      smartInputRecoveryInFlightRef.current = false;
    }
  }, [loading, showCreate, showRecord, showSmartInput]);

  useEffect(() => { void recoverQueuedSmartInput(true); }, [recoverQueuedSmartInput]);

  useEffect(() => {
    const interval = setInterval(() => { void recoverQueuedSmartInput(true); }, 15000);
    const subscription = AppState.addEventListener("change", (nextState) => {
      const wasInactive = appStateRef.current !== "active";
      appStateRef.current = nextState;
      if (nextState === "active" && wasInactive) {
        void recoverQueuedSmartInput(true);
      }
    });
    return () => { clearInterval(interval); subscription.remove(); };
  }, [recoverQueuedSmartInput]);

  // Web preview debug callbacks
  useEffect(() => {
    if (Platform.OS === "web") {
      (window as any).__yiyu_debug_create = () => { setSmartDraft(null); setCreatePreset({}); setShowCreate(true); };
      (window as any).__yiyu_debug_smart = () => { setShowSmartInput(true); };
      (window as any).__yiyu_debug_record = () => { setRecordTaskContext(null); setShowRecord(true); };
    }
  }, []);

  // Handle modal trigger from SuperFAB
  useEffect(() => {
    if (!params.trigger || handledModalTriggerRef.current === params.trigger) return;
    handledModalTriggerRef.current = params.trigger;
    if (params.modal === "create") {
      setSmartDraft(null); setCreatePreset({}); setRecordTaskContext(null);
      setShowSmartInput(false); setShowRecord(false); setShowCreate(true);
    } else if (params.modal === "smart") {
      setShowCreate(false); setShowRecord(false); setRecordTaskContext(null);
      setSmartInputPreset({}); setSmartDraft(null); setShowSmartInput(true);
    } else if (params.modal === "record") {
      setShowCreate(false); setShowSmartInput(false);
      setRecordTaskContext(null); setShowRecord(true);
    }
  }, [params.modal, params.trigger]);

  // ─── Android back ────────────────────────────

  useAndroidExitApp(
    useCallback(() => {
      if (showFilterMenu) { setShowFilterMenu(false); return true; }
      if (showSmartInput) { setShowSmartInput(false); setSmartInputPreset({}); return true; }
      if (showRecord) { setShowRecord(false); setRecordTaskContext(null); return true; }
      if (reviewTaskContext) { setReviewTaskContext(null); return true; }
      if (showCreate) { setShowCreate(false); return true; }
      if (selectedTask) { setSelectedTask(null); return true; }
      return false;
    }, [reviewTaskContext, selectedTask, showCreate, showFilterMenu, showRecord, showSmartInput]),
  );

  // ─── Handlers ────────────────────────────────

  const onRefresh = useCallback(async () => {
    setRefreshing(true); await loadData(true); setRefreshing(false);
  }, [loadData]);

  const closeSwipeActions = useCallback(() => {
    setOpenSwipeTaskId(null);
    setOpenSwipeDirection(null);
  }, []);

  // ─── Drag-to-calendar callbacks ────────────
  const measureDragDates = useCallback(() => {
    dragDateRefs.current.forEach((view, key) => {
      view.measureInWindow((x, y, w, h) => {
        dragDateLayouts.current.set(key, { x, y, w, h });
      });
    });
  }, []);

  const findDragHoveredDate = useCallback((px: number, py: number): string | null => {
    for (const [key, layout] of dragDateLayouts.current) {
      if (px >= layout.x && px <= layout.x + layout.w && py >= layout.y && py <= layout.y + layout.h) {
        return key;
      }
    }
    return null;
  }, []);

  const resolveDragDotFrame = useCallback((pageX: number, pageY: number) => {
    const x = pageX - DRAG_DOT_SIZE / 2;
    const y = pageY - DRAG_DOT_SIZE / 2 - DRAG_DOT_FINGER_OFFSET_Y;
    return {
      x,
      y,
      hoverX: x + DRAG_DOT_SIZE / 2,
      hoverY: y + DRAG_DOT_SIZE / 2,
    };
  }, []);

  const handleDragStart = useCallback((task: TaskRecord, pageX: number, pageY: number) => {
    closeSwipeActions();
    setDragTask(task);
    const now = new Date();
    setDragCalendarMonth({ year: now.getFullYear(), month: now.getMonth() });
    setDragHoveredDate(null);
    dragDateLayouts.current.clear();
    const { x, y } = resolveDragDotFrame(pageX, pageY);
    dragTranslate.setValue({ x, y });
    dragOpacity.setValue(0);
    dragScale.setValue(0.72);
    Animated.parallel([
      Animated.timing(dragOpacity, { toValue: 1, duration: 90, useNativeDriver: true }),
      Animated.spring(dragScale, { toValue: 1, useNativeDriver: true, speed: 28, bounciness: 6 }),
    ]).start();
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    setTimeout(measureDragDates, 200);
  }, [closeSwipeActions, dragOpacity, dragScale, dragTranslate, measureDragDates, resolveDragDotFrame]);

  const handleDragMove = useCallback((pageX: number, pageY: number) => {
    const { x, y, hoverX, hoverY } = resolveDragDotFrame(pageX, pageY);
    dragTranslate.setValue({ x, y });
    const hovered = findDragHoveredDate(hoverX, hoverY);
    if (hovered !== dragHoveredDate) {
      setDragHoveredDate(hovered);
      if (hovered) void Haptics.selectionAsync();
    }
  }, [dragHoveredDate, dragTranslate, findDragHoveredDate, resolveDragDotFrame]);

  const handleDragEnd = useCallback(async () => {
    const task = dragTask;
    const targetDate = dragHoveredDate;
    const cleanup = () => {
      setDragTask(null);
      setDragHoveredDate(null);
    };

    if (!task || !targetDate) {
      Animated.parallel([
        Animated.timing(dragOpacity, { toValue: 0, duration: 110, useNativeDriver: true }),
        Animated.timing(dragScale, { toValue: 0.78, duration: 110, useNativeDriver: true }),
      ]).start(cleanup);
      return;
    }

    setBoard((prev) => prev ? { ...prev, tasks: prev.tasks.map((t) => t.id === task.id ? { ...t, dueDate: targetDate } : t) } : prev);
    Animated.parallel([
      Animated.timing(dragOpacity, { toValue: 0, duration: 110, useNativeDriver: true }),
      Animated.timing(dragScale, { toValue: 0.86, duration: 110, useNativeDriver: true }),
    ]).start(cleanup);
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    try {
      await api.updateTask(task.id, { dueDate: targetDate });
    } catch {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      await loadData();
    }
  }, [dragOpacity, dragScale, dragTask, dragHoveredDate, loadData]);

  const dragPanResponder = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => !!dragTask,
    onMoveShouldSetPanResponder: () => !!dragTask,
    onMoveShouldSetPanResponderCapture: () => !!dragTask,
    onPanResponderTerminationRequest: () => false,
    onPanResponderMove: (evt) => {
      if (!dragTask) return;
      const { pageX, pageY } = evt.nativeEvent;
      handleDragMove(pageX, pageY);
    },
    onPanResponderRelease: () => { void handleDragEnd(); },
    onPanResponderTerminate: () => { setDragTask(null); setDragHoveredDate(null); },
  }), [dragTask, handleDragEnd, handleDragMove]);

  const handleEditInboxTask = useCallback((task: TaskRecord) => {
    closeSwipeActions();
    setEditingTask(task);
    setCreatePreset({});
    setShowCreate(true);
  }, [closeSwipeActions]);

  const applySmartDraft = useCallback((draft: SmartTaskDraft) => {
    const mergedDraft: SmartTaskDraft = {
      ...draft,
      dueDate: draft.dueDate ?? smartInputPreset.dueDate ?? null,
      dueTime: draft.dueTime ?? smartInputPreset.dueTime ?? null,
    };
    setShowSmartInput(false);
    setSmartInputPreset({});
    setEditingTask(null);
    setSmartDraft(mergedDraft);
    setCreatePreset({
      dueDate: mergedDraft.dueDate ?? undefined,
      dueTime: mergedDraft.dueTime ?? undefined,
    });
    setShowCreate(true);
  }, [smartInputPreset.dueDate, smartInputPreset.dueTime]);

  const handleDeleteInboxTask = useCallback((task: TaskRecord) => {
    closeSwipeActions();
    Alert.alert("删除任务", `确认删除「${task.title}」吗？`, [
      { text: "取消", style: "cancel" },
      {
        text: "删除",
        style: "destructive",
        onPress: async () => {
          setBoard((prev) => prev ? { ...prev, tasks: prev.tasks.filter((item) => item.id !== task.id) } : prev);
          try {
            await api.deleteTask(task.id);
            void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
          } catch {
            await loadData();
            Alert.alert("删除失败", "请检查网络后重试。");
          }
        },
      },
    ]);
  }, [closeSwipeActions, loadData]);

  // ─── Computed ────────────────────────────────

  const tasks = board?.tasks ?? [];
  const todayKey = formatDateKey(new Date());

  const filteredTasks = useMemo(() => {
    if (filter === "collab_inbox") return tasks.filter(isCollabInboxTask);
    if (filter === "today") return tasks.filter((t) => !t.dueDate || t.dueDate.startsWith(todayKey));
    if (filter === "unreviewed") return tasks.filter((t) => t.progressStatus !== "done");
    // "all" - this week
    const now = new Date();
    const dow = now.getDay() === 0 ? 7 : now.getDay();
    const mon = new Date(now); mon.setDate(now.getDate() - dow + 1); mon.setHours(0, 0, 0, 0);
    const sun = new Date(mon); sun.setDate(mon.getDate() + 6); sun.setHours(23, 59, 59);
    const monStr = mon.toISOString().slice(0, 10);
    const sunStr = sun.toISOString().slice(0, 10);
    return tasks.filter((t) => {
      if (!t.dueDate) return true;
      const d = t.dueDate.slice(0, 10);
      return d >= monStr && d <= sunStr;
    });
  }, [tasks, filter, todayKey]);

  const collabInboxTasks = useMemo(
    () => filteredTasks.filter(isCollabInboxTask),
    [filteredTasks],
  );

  // Pending scheduling = unscheduled tasks excluding collaboration inbox tasks
  const pendingScheduleTasks = useMemo(() => {
    if (filter === "collab_inbox") return [];
    if (filter === "today") {
      return tasks.filter(
        (t) => t.progressStatus !== "done" && !isCollabInboxTask(t) && !hasScheduledDate(t),
      );
    }
    return filteredTasks.filter((t) => !isCollabInboxTask(t) && !hasScheduledDate(t));
  }, [filter, filteredTasks, tasks]);

  // Scheduled tasks (for today or filtered)
  const scheduledTasks = useMemo(() => {
    if (filter === "collab_inbox") return [];
    if (filter === "today") {
      return tasks.filter(
        (t) => !isCollabInboxTask(t) && t.dueDate?.startsWith(todayKey),
      );
    }
    return filteredTasks.filter((t) => !isCollabInboxTask(t) && hasScheduledDate(t));
  }, [filter, filteredTasks, tasks, todayKey]);

  // ─── Render ──────────────────────────────────

  if (loading) return <View style={s.center}><ActivityIndicator size="large" color={colors.brand} /></View>;

  const filterLabel = FILTERS.find((f) => f.key === filter)?.label ?? "今日任务";

  return (
    <SafeAreaView style={s.container} edges={["left", "right"]}>
      <ScrollView
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.brand} />}
        contentContainerStyle={{ paddingBottom: chrome.tabBarHeight + 34 }}
        stickyHeaderIndices={[0]}
        onScrollBeginDrag={closeSwipeActions}
        scrollEnabled={!dragTask}
      >
        {/* Header */}
        <View style={[s.header, { paddingTop: chrome.headerTopPadding }]}>
          <View style={s.headerRow}>
            <Text style={s.date}>{formatDate()}</Text>
            <TouchableOpacity style={s.filterDropdown} onPress={() => setShowFilterMenu(true)}>
              <Text style={s.filterDropdownText}>{filterLabel}</Text>
              <ChevronDown size={16} strokeWidth={2} color={colors.brand} />
            </TouchableOpacity>
          </View>
        </View>

        {/* 协作收件箱 */}
        {collabInboxTasks.length > 0 && (
          <View style={s.inboxSection}>
            <View style={s.inboxHeader}>
              <Inbox size={16} strokeWidth={1.9} color={colors.textSecondary} />
              <Text style={s.inboxTitle}>协作收件箱 ({collabInboxTasks.length})</Text>
            </View>
            <Text style={s.sectionHint}>别人派给你的待确认任务，先确认再进入自己的推进节奏。</Text>
            {collabInboxTasks.map((task) => {
              const isDone = task.progressStatus === "done";
              return (
                <SwipeInboxCard
                  key={task.id}
                  task={task}
                  isDone={isDone}
                  openDirection={openSwipeTaskId === task.id ? openSwipeDirection : null}
                  onOpenDirectionChange={(direction) => {
                    if (direction) {
                      setOpenSwipeTaskId(task.id);
                      setOpenSwipeDirection(direction);
                      return;
                    }
                    if (openSwipeTaskId === task.id) {
                      closeSwipeActions();
                    }
                  }}
                  onPress={() => {
                    closeSwipeActions();
                    setSelectedTask(task);
                  }}
                  onEdit={() => handleEditInboxTask(task)}
                  onDelete={() => handleDeleteInboxTask(task)}
                  onDragStart={handleDragStart}
                  onDragMove={handleDragMove}
                  onDragEnd={() => { void handleDragEnd(); }}
                />
              );
            })}
          </View>
        )}

        {/* 待安排任务 */}
        {pendingScheduleTasks.length > 0 && (
          <View style={s.inboxSection}>
            <View style={s.inboxHeader}>
              <Inbox size={16} strokeWidth={1.9} color={colors.textSecondary} />
              <Text style={s.inboxTitle}>待安排任务 ({pendingScheduleTasks.length})</Text>
            </View>
            <Text style={s.sectionHint}>这些任务还没排到具体日期或时间，可长按直接拖入日历。</Text>
            {pendingScheduleTasks.map((task) => {
              const isDone = task.progressStatus === "done";
              return (
                <SwipeInboxCard
                  key={task.id}
                  task={task}
                  isDone={isDone}
                  openDirection={openSwipeTaskId === task.id ? openSwipeDirection : null}
                  onOpenDirectionChange={(direction) => {
                    if (direction) {
                      setOpenSwipeTaskId(task.id);
                      setOpenSwipeDirection(direction);
                      return;
                    }
                    if (openSwipeTaskId === task.id) {
                      closeSwipeActions();
                    }
                  }}
                  onPress={() => {
                    closeSwipeActions();
                    setSelectedTask(task);
                  }}
                  onEdit={() => handleEditInboxTask(task)}
                  onDelete={() => handleDeleteInboxTask(task)}
                  onDragStart={handleDragStart}
                  onDragMove={handleDragMove}
                  onDragEnd={() => { void handleDragEnd(); }}
                />
              );
            })}
          </View>
        )}

        {/* 今日安排 (Scheduled tasks) */}
        {scheduledTasks.length > 0 && (
          <View style={s.scheduledSection}>
            <Text style={s.scheduledTitle}>
              {filter === "today" ? "今日安排" : "已安排任务"} ({scheduledTasks.length})
            </Text>
            {scheduledTasks.map((task) => {
              const isDone = task.progressStatus === "done";
              return (
                <ScheduledCardWithDrag
                  key={task.id}
                  task={task}
                  isDone={isDone}
                  onPress={() => { closeSwipeActions(); setSelectedTask(task); }}
                  onDragStart={handleDragStart}
                  onDragMove={handleDragMove}
                  onDragEnd={() => { void handleDragEnd(); }}
                />
              );
            })}
          </View>
        )}

        {/* Empty state */}
        {collabInboxTasks.length === 0 && pendingScheduleTasks.length === 0 && scheduledTasks.length === 0 && (
          <View style={s.empty}>
            <Inbox size={48} color={colors.textTertiary} />
            <Text style={s.emptyText}>{filter === "collab_inbox" ? "暂无协作收件箱任务" : "暂无任务"}</Text>
          </View>
        )}
      </ScrollView>

      {/* Filter dropdown menu */}
      <Modal visible={showFilterMenu} transparent animationType="fade" onRequestClose={() => setShowFilterMenu(false)}>
        <TouchableOpacity style={[s.menuOverlay, { paddingTop: chrome.floatingMenuTopInset }]} activeOpacity={1} onPress={() => setShowFilterMenu(false)}>
          <View style={s.menuCard}>
            {FILTERS.map((f) => (
              <TouchableOpacity
                key={f.key}
                style={[s.menuItem, filter === f.key && s.menuItemActive]}
                onPress={() => { setFilter(f.key); setShowFilterMenu(false); }}
              >
                <Text style={[s.menuItemText, filter === f.key && s.menuItemTextActive]}>{f.label}</Text>
              </TouchableOpacity>
            ))}
          </View>
        </TouchableOpacity>
      </Modal>

      {/* ─── Modals ─── */}
      {selectedTask && (
        <TaskDetail
          task={selectedTask}
          onClose={() => setSelectedTask(null)}
          onStartReview={(task) => { setReviewTaskContext(task); setSelectedTask(null); }}
          onRecord={() => { setRecordTaskContext(selectedTask); setSelectedTask(null); setShowRecord(true); }}
          onUpdate={(taskId, updates) => {
            void api.updateTask(taskId, updates as any).then(() => loadData(true));
          }}
        />
      )}
      {showCreate && (
        <CreateTask
          task={editingTask}
          draft={smartDraft}
          onClose={() => { setShowCreate(false); setEditingTask(null); setSmartDraft(null); }}
          onCreated={() => { setShowCreate(false); setEditingTask(null); setSmartDraft(null); loadData(); }}
          preset={createPreset}
        />
      )}
      {showSmartInput && (
        <SmartInputSheet
          autoStart
          referenceDate={todayKey}
          onClose={() => { setShowSmartInput(false); setSmartInputPreset({}); }}
          onApplyDraft={applySmartDraft}
        />
      )}
      {showRecord && (
        <RecordNote
          taskContext={recordTaskContext}
          autoStart={Boolean(recordTaskContext)}
          onUploaded={() => { void loadData(); }}
          onClose={() => { setShowRecord(false); setRecordTaskContext(null); loadData(); }}
        />
      )}
      {reviewTaskContext && (
        <TaskReviewComposer
          task={reviewTaskContext}
          onClose={() => setReviewTaskContext(null)}
          onSaved={(updatedTask) => {
            setBoard((prev) => prev ? { ...prev, tasks: prev.tasks.map((t) => t.id === updatedTask.id ? updatedTask : t) } : prev);
            setReviewTaskContext(null);
          }}
        />
      )}

      {/* Drag-to-calendar overlay */}
      <View
        pointerEvents={dragTask ? "auto" : "none"}
        style={[dragStyles.overlayLayer, !dragTask && dragStyles.overlayLayerHidden]}
        {...dragPanResponder.panHandlers}
      >
        {dragTask ? (
          <View style={dragStyles.overlay}>
            <Text style={dragStyles.hint}>{dragHoveredDate ? `松手排到 ${dragHoveredDate}` : "拖到日历日期上松手安排日期"}</Text>

            <View style={dragStyles.calendarSheet}>
              <View style={dragStyles.monthNav}>
                <TouchableOpacity onPress={() => {
                  setDragCalendarMonth((prev) => {
                    const d = new Date(prev.year, prev.month - 1, 1);
                    return { year: d.getFullYear(), month: d.getMonth() };
                  });
                  setTimeout(measureDragDates, 100);
                }}>
                  <Text style={dragStyles.monthArrow}>{"<"}</Text>
                </TouchableOpacity>
                <Text style={dragStyles.monthLabel}>{dragCalendarMonth.year}年{dragCalendarMonth.month + 1}月</Text>
                <TouchableOpacity onPress={() => {
                  setDragCalendarMonth((prev) => {
                    const d = new Date(prev.year, prev.month + 1, 1);
                    return { year: d.getFullYear(), month: d.getMonth() };
                  });
                  setTimeout(measureDragDates, 100);
                }}>
                  <Text style={dragStyles.monthArrow}>{">"}</Text>
                </TouchableOpacity>
              </View>

              <View style={dragStyles.weekRow}>
                {["日", "一", "二", "三", "四", "五", "六"].map((d) => (
                  <View key={d} style={dragStyles.weekCell}><Text style={dragStyles.weekLabel}>{d}</Text></View>
                ))}
              </View>

              {(() => {
                const { year, month } = dragCalendarMonth;
                const daysInMonth = new Date(year, month + 1, 0).getDate();
                const firstDay = new Date(year, month, 1).getDay();
                const cells: (number | null)[] = Array.from({ length: firstDay }, () => null);
                for (let d = 1; d <= daysInMonth; d++) cells.push(d);
                while (cells.length % 7 !== 0) cells.push(null);
                const rows: (number | null)[][] = [];
                for (let i = 0; i < cells.length; i += 7) rows.push(cells.slice(i, i + 7));
                const todayKey = formatDateKey(new Date());

                return rows.map((row, ri) => (
                  <View key={ri} style={dragStyles.weekRow}>
                    {row.map((day, ci) => {
                      if (day === null) return <View key={ci} style={dragStyles.dayCell} />;
                      const dateKey = `${year}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
                      const isHovered = dragHoveredDate === dateKey;
                      const isToday = dateKey === todayKey;
                      return (
                        <View
                          key={ci}
                          ref={(ref) => { if (ref) dragDateRefs.current.set(dateKey, ref); }}
                          onLayout={() => setTimeout(measureDragDates, 50)}
                          style={[dragStyles.dayCell, isHovered && dragStyles.dayCellHovered]}
                        >
                          <Text style={[dragStyles.dayText, isToday && dragStyles.dayTextToday, isHovered && dragStyles.dayTextHovered]}>{day}</Text>
                        </View>
                      );
                    })}
                  </View>
                ));
              })()}
            </View>

            <Animated.View
              pointerEvents="none"
              style={[
                dragStyles.dragPill,
                {
                  opacity: dragOpacity,
                  transform: [
                    { translateX: dragTranslate.x },
                    { translateY: dragTranslate.y },
                    { scale: dragScale },
                  ],
                },
              ]}
            >
              <Text style={dragStyles.dragPillText} numberOfLines={1}>
                {dragTask.title.slice(0, 1)}
              </Text>
            </Animated.View>

            {/* Cancel button */}
            <TouchableOpacity style={dragStyles.cancelBtn} onPress={() => { setDragTask(null); setDragHoveredDate(null); }}>
              <Text style={dragStyles.cancelText}>取消</Text>
            </TouchableOpacity>
          </View>
        ) : null}
      </View>
    </SafeAreaView>
  );
}

// ─── Styles ────────────────────────────────────

const dragStyles = StyleSheet.create({
  overlayLayer: {
    ...StyleSheet.absoluteFillObject,
    zIndex: 120,
    elevation: 120,
  },
  overlayLayerHidden: {
    opacity: 0,
  },
  overlay: {
    flex: 1,
    backgroundColor: "rgba(246,247,251,0.98)",
    paddingHorizontal: 20,
    paddingTop: 84,
    justifyContent: "flex-start",
  },
  hint: {
    textAlign: "center",
    fontSize: 13,
    fontWeight: "600",
    color: "#2563EB",
    marginBottom: 18,
  },
  calendarSheet: {
    backgroundColor: "#FFFFFF",
    borderRadius: 28,
    paddingHorizontal: 18,
    paddingTop: 18,
    paddingBottom: 14,
    shadowColor: "#111827",
    shadowOffset: { width: 0, height: 14 },
    shadowOpacity: 0.12,
    shadowRadius: 28,
    elevation: 10,
  },
  monthNav: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 16,
    gap: 20,
  },
  monthArrow: {
    fontSize: 20,
    fontWeight: "700",
    color: "#2563EB",
    paddingHorizontal: 12,
    paddingVertical: 4,
  },
  monthLabel: {
    fontSize: 17,
    fontWeight: "700",
    color: "#1E293B",
  },
  weekRow: {
    flexDirection: "row",
  },
  weekCell: {
    flex: 1,
    alignItems: "center",
    paddingVertical: 6,
  },
  weekLabel: {
    fontSize: 12,
    fontWeight: "600",
    color: "#94A3B8",
  },
  dayCell: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 12,
    borderRadius: 12,
    marginHorizontal: 2,
    marginVertical: 2,
  },
  dayCellHovered: {
    backgroundColor: "#2563EB",
  },
  dayText: {
    fontSize: 15,
    fontWeight: "500",
    color: "#334155",
  },
  dayTextToday: {
    fontWeight: "800",
    color: "#2563EB",
  },
  dayTextHovered: {
    color: "#FFFFFF",
    fontWeight: "700",
  },
  dragPill: {
    position: "absolute",
    top: 0,
    left: 0,
    width: DRAG_DOT_SIZE,
    height: DRAG_DOT_SIZE,
    borderRadius: DRAG_DOT_SIZE / 2,
    backgroundColor: "#2563EB",
    alignItems: "center",
    justifyContent: "center",
    shadowColor: "#2563EB",
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.3,
    shadowRadius: 18,
    elevation: 10,
  },
  dragPillText: {
    fontSize: 17,
    fontWeight: "800",
    color: "#FFFFFF",
  },
  cancelBtn: {
    marginTop: 24,
    alignSelf: "center",
    paddingHorizontal: 32,
    paddingVertical: 12,
    backgroundColor: "#F1F5F9",
    borderRadius: 14,
  },
  cancelText: {
    fontSize: 14,
    fontWeight: "600",
    color: "#64748B",
  },
});

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: "#F6F7FB" },
  center: { flex: 1, justifyContent: "center", alignItems: "center", backgroundColor: "#F6F7FB" },

  // Header
  header: {
    backgroundColor: "#F6F7FB",
    paddingHorizontal: 20,
    paddingTop: 0,
    paddingBottom: 18,
  },
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 8,
  },
  date: { fontSize: 20, color: "#2C3340", fontWeight: "800", letterSpacing: -0.4 },
  filterDropdown: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#EBF0FC",
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: borderRadius.full,
    gap: 5,
    shadowColor: "#D9E5FB",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.18,
    shadowRadius: 10,
    elevation: 1,
  },
  filterDropdownText: { fontSize: 13, fontWeight: "700", color: colors.brand },

  // Filter menu
  menuOverlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.12)",
    justifyContent: "flex-start",
    alignItems: "flex-end",
    paddingTop: 0,
    paddingRight: 18,
  },
  menuCard: {
    backgroundColor: colors.surface,
    borderRadius: 20,
    paddingVertical: 4,
    minWidth: 140,
    ...shadow.softCard,
  },
  menuItem: { paddingHorizontal: 18, paddingVertical: 11 },
  menuItemActive: { backgroundColor: colors.headerPill },
  menuItemText: { fontSize: 13, fontWeight: "500", color: "#4B5563" },
  menuItemTextActive: { color: colors.brand, fontWeight: "600" },

  // Inbox (unscheduled tasks)
  inboxSection: { paddingHorizontal: 16, paddingTop: 8, marginBottom: 18 },
  inboxHeader: { flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 12, paddingLeft: 6 },
  inboxTitle: { fontSize: 17, fontWeight: "800", color: "#616A7A" },
  sectionHint: { fontSize: 12, color: "#98A2B3", marginBottom: 10, paddingLeft: 6, lineHeight: 18 },
  swipeCardShell: { position: "relative", marginBottom: 10, borderRadius: 18, overflow: "hidden" },
  swipeActionsLayer: {
    ...StyleSheet.absoluteFillObject,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "stretch",
    backgroundColor: colors.surfaceSecondary,
  },
  swipeAction: {
    width: SWIPE_ACTION_WIDTH,
    alignItems: "center",
    justifyContent: "center",
  },
  swipeActionEdit: { backgroundColor: "#16A34A" },
  swipeActionDelete: { backgroundColor: colors.error },
  swipeActionText: { fontSize: 14, fontWeight: "700", color: colors.textOnBrand },
  swipeCardWrap: { backgroundColor: "transparent" },
  inboxCard: {
    backgroundColor: "#FFFFFF",
    borderRadius: 24,
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 20,
    paddingHorizontal: 18,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "#EEF1F5",
    shadowColor: "#111827",
    shadowOffset: { width: 0, height: 5 },
    shadowOpacity: 0.05,
    shadowRadius: 16,
    elevation: 2,
  },
  inboxDot: { width: 10, height: 10, borderRadius: 5, marginRight: 14 },
  inboxCardBody: { flex: 1 },
  inboxCardTitleRow: { flexDirection: "row", alignItems: "flex-start", gap: 8 },
  inboxCardTitle: { fontSize: 15, fontWeight: "700", color: "#202632", lineHeight: 21 },
  inboxCardTitleDone: { textDecorationLine: "line-through", color: colors.textTertiary },
  inboxCardMeta: { fontSize: 12, color: "#A6AFBF", marginTop: 6, lineHeight: 18 },
  inboxStatusBadge: {
    backgroundColor: "#F3E8FF",
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 3,
    marginTop: 1,
  },
  inboxStatusBadgeText: {
    fontSize: 11,
    fontWeight: "700",
    color: "#7C3AED",
  },

  // Scheduled tasks section
  scheduledSection: { paddingHorizontal: 16, marginBottom: 18 },
  scheduledTitle: { fontSize: 17, fontWeight: "800", color: "#616A7A", marginBottom: 12, paddingLeft: 6 },
  scheduledCard: {
    backgroundColor: "#FFFFFF",
    borderRadius: 16,
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 14,
    paddingHorizontal: 16,
    marginBottom: 8,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "#EEF1F5",
    shadowColor: "#111827",
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.04,
    shadowRadius: 12,
    elevation: 1,
  },
  scheduledDot: { width: 8, height: 8, borderRadius: 4, marginRight: 12 },
  scheduledCardBody: { flex: 1 },
  scheduledCardTitle: { fontSize: 14, fontWeight: "600", color: "#202632" },
  scheduledCardTitleDone: { textDecorationLine: "line-through", color: colors.textTertiary },
  scheduledCardMeta: { fontSize: 11, color: "#A6AFBF", marginTop: 2 },
  scheduledCardTime: { fontSize: 12, fontWeight: "600", color: "#7C3AED", marginRight: 8 },

  // Empty
  empty: { alignItems: "center", paddingVertical: 80 },
  emptyText: { fontSize: 14, color: "#9CA3AF", marginTop: 12 },
}) as Record<string, any>;
