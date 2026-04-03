import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Animated,
  AppState,
  GestureResponderEvent,
  Modal,
  PanResponder,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import * as Haptics from "expo-haptics";
import { useAppChromeInsets } from "../../lib/app-chrome";
import { colors, fontSize, spacing, borderRadius, shadow } from "../../lib/theme";
import { useAndroidBackToTasks } from "../../lib/android-back";
import { ChevronLeft, ChevronRight, ChevronDown, Inbox } from "lucide-react-native";
import { fetchTaskBoard, updateTask } from "../../lib/api";
import * as cache from "../../lib/cache";
import type { TaskRecord, SmartTaskDraft } from "../../lib/types";
import TaskDetail from "../../components/TaskDetail";
import RecordNote from "../../components/RecordNote";
import TaskReviewComposer from "../../components/TaskReviewComposer";
import CreateTask from "../../components/CreateTask";
import SmartInputSheet from "../../components/SmartInputSheet";

// ─── Constants ─────────────────────────────────

type CalendarView = "day" | "week" | "month";

const VIEW_OPTIONS: { key: CalendarView; label: string }[] = [
  { key: "month", label: "月" },
  { key: "week", label: "周" },
  { key: "day", label: "日" },
];

const WEEKDAY_LABELS = ["日", "一", "二", "三", "四", "五", "六"] as const;
const WEEKDAY_CN = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"] as const;

const HOUR_HEIGHT = 60;
const TIMELINE_START = 0;
const TIMELINE_END = 24;
const DRAG_DOT_SIZE = 40;
const DRAG_DOT_FINGER_OFFSET_Y = 130; // two finger-widths above touch point (touch is on finger pad, not tip)
const DRAG_LONG_PRESS_MS = 250;
const DRAG_CANCEL_DISTANCE = 8;

// ─── Helpers ────────────────────────────────────

function getDaysInMonth(year: number, month: number): number {
  return new Date(year, month + 1, 0).getDate();
}

function getFirstDayOfWeek(year: number, month: number): number {
  return new Date(year, month, 1).getDay();
}

function toDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function formatTime(dateStr: string): string {
  const d = new Date(dateStr);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

function getWeekDates(date: Date): Date[] {
  const day = date.getDay();
  const dates: Date[] = [];
  for (let i = 0; i < 7; i++) {
    const d = new Date(date);
    d.setDate(date.getDate() - day + i);
    d.setHours(0, 0, 0, 0);
    dates.push(d);
  }
  return dates;
}

function getTaskTopOffset(dueDate: string): number {
  const d = new Date(dueDate);
  return (d.getHours() - TIMELINE_START) * HOUR_HEIGHT + (d.getMinutes() / 60) * HOUR_HEIGHT;
}

function getTaskBlockHeight(durationMinutes: number): number {
  return Math.max((durationMinutes / 60) * HOUR_HEIGHT, 28);
}

function getCurrentTimeOffset(): number {
  const now = new Date();
  return (now.getHours() - TIMELINE_START) * HOUR_HEIGHT + (now.getMinutes() / 60) * HOUR_HEIGHT;
}

// ─── Types ──────────────────────────────────────

interface CalendarDay {
  day: number;
  dateKey: string;
  isCurrentMonth: boolean;
}

interface DropZoneLayout {
  key: string; // dateKey or "hour:HH"
  x: number;
  y: number;
  width: number;
  height: number;
}

function resolveDragDotHoverPoint(pageX: number, pageY: number) {
  return {
    x: pageX,
    y: pageY - DRAG_DOT_FINGER_OFFSET_Y,
  };
}

// ─── Component ──────────────────────────────────

export default function CalendarScreen() {
  const chrome = useAppChromeInsets();
  const now = new Date();

  const [viewMode, setViewMode] = useState<CalendarView>("month");
  const [showViewMenu, setShowViewMenu] = useState(false);
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth());
  const [selectedDate, setSelectedDate] = useState(
    new Date(now.getFullYear(), now.getMonth(), now.getDate()),
  );
  const selectedDateKey = toDateKey(selectedDate);

  const [tasks, setTasks] = useState<readonly TaskRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Modal states
  const [selectedTask, setSelectedTask] = useState<TaskRecord | null>(null);
  const [recordTaskContext, setRecordTaskContext] = useState<TaskRecord | null>(null);
  const [reviewTaskContext, setReviewTaskContext] = useState<TaskRecord | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [showSmartInput, setShowSmartInput] = useState(false);
  const [smartDraft, setSmartDraft] = useState<SmartTaskDraft | null>(null);
  const [createPreset, setCreatePreset] = useState<{ dueDate?: string; dueTime?: string }>({});
  const [smartInputPreset, setSmartInputPreset] = useState<{ dueDate?: string; dueTime?: string }>({});

  // Week view expanded days
  const [expandedWeekDay, setExpandedWeekDay] = useState<string | null>(null);

  const timelineRef = useRef<ScrollView>(null);
  const [currentTimeOffset, setCurrentTimeOffset] = useState(getCurrentTimeOffset());

  // ─── Drag system ─────────────────────────────

  const [draggingTask, setDraggingTask] = useState<TaskRecord | null>(null);
  const [hoveredDropKey, setHoveredDropKey] = useState<string | null>(null);
  const dragTranslate = useRef(new Animated.ValueXY({ x: 0, y: 0 })).current;
  const dragOpacity = useRef(new Animated.Value(0)).current;
  const dragScale = useRef(new Animated.Value(0.9)).current;
  const containerRef = useRef<View>(null);
  const containerOffsetRef = useRef({ x: 0, y: 0 });
  const dropZonesRef = useRef<DropZoneLayout[]>([]);
  const dragPointRef = useRef({ x: 0, y: 0 });
  const resizingTaskRef = useRef<{ taskId: string; startHeight: number; startDuration: number } | null>(null);
  const pendingTaskPressRef = useRef<{
    taskId: string | null;
    startX: number;
    startY: number;
    longPressed: boolean;
    timer: ReturnType<typeof setTimeout> | null;
  }>({
    taskId: null,
    startX: 0,
    startY: 0,
    longPressed: false,
    timer: null,
  });
  const suppressTaskPressRef = useRef(false);

  const measureContainer = useCallback(() => {
    (containerRef.current as any)?.measureInWindow?.((x: number, y: number) => {
      containerOffsetRef.current = { x, y };
    });
  }, []);

  const registerDropZone = useCallback((key: string, ref: View | null) => {
    if (!ref) return;
    ref.measureInWindow((x, y, width, height) => {
      if (width <= 0) return;
      const existing = dropZonesRef.current.findIndex((z) => z.key === key);
      const zone: DropZoneLayout = { key, x, y, width, height };
      if (existing >= 0) dropZonesRef.current[existing] = zone;
      else dropZonesRef.current.push(zone);
    });
  }, []);

  const measureAllDropZones = useCallback(() => {
    // Re-measure after a small delay to allow layout
    requestAnimationFrame(() => {
      dropZonesRef.current.forEach((zone) => {
        // zones already measured during render via ref callback
      });
    });
  }, []);

  const findHoveredZone = useCallback((pageX: number, pageY: number): string | null => {
    for (const zone of dropZonesRef.current) {
      if (
        pageX >= zone.x && pageX <= zone.x + zone.width &&
        pageY >= zone.y && pageY <= zone.y + zone.height
      ) {
        return zone.key;
      }
    }
    return null;
  }, []);

  const clearPendingTaskPress = useCallback(() => {
    const pending = pendingTaskPressRef.current;
    if (pending.timer) clearTimeout(pending.timer);
    pendingTaskPressRef.current = {
      taskId: null,
      startX: 0,
      startY: 0,
      longPressed: false,
      timer: null,
    };
  }, []);

  const beginDrag = useCallback((task: TaskRecord, pageX: number, pageY: number) => {
    dropZonesRef.current = [];
    measureContainer();
    measureAllDropZones();
    setDraggingTask(task);
    setHoveredDropKey(null);
    const co = containerOffsetRef.current;
    dragTranslate.setValue({
      x: pageX - DRAG_DOT_SIZE / 2 - co.x,
      y: pageY - DRAG_DOT_SIZE / 2 - DRAG_DOT_FINGER_OFFSET_Y - co.y,
    });
    dragOpacity.setValue(0);
    dragScale.setValue(0.9);
    Animated.parallel([
      Animated.spring(dragScale, { toValue: 1, useNativeDriver: true, speed: 20, bounciness: 6 }),
      Animated.timing(dragOpacity, { toValue: 1, duration: 140, useNativeDriver: true }),
    ]).start();
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
  }, [dragOpacity, dragScale, dragTranslate, measureAllDropZones, measureContainer]);

  const updateDrag = useCallback((pageX: number, pageY: number) => {
    const co = containerOffsetRef.current;
    dragTranslate.setValue({
      x: pageX - DRAG_DOT_SIZE / 2 - co.x,
      y: pageY - DRAG_DOT_SIZE / 2 - DRAG_DOT_FINGER_OFFSET_Y - co.y,
    });
    const hoverPoint = resolveDragDotHoverPoint(pageX, pageY);
    dragPointRef.current = hoverPoint;
    const hovered = findHoveredZone(hoverPoint.x, hoverPoint.y);
    if (hovered !== hoveredDropKey) {
      setHoveredDropKey(hovered);
      if (hovered) void Haptics.selectionAsync();
    }
  }, [dragTranslate, findHoveredZone, hoveredDropKey]);

  const endDrag = useCallback(async () => {
    const task = draggingTask;
    const targetKey = hoveredDropKey;

    const cleanup = () => {
      setDraggingTask(null);
      setHoveredDropKey(null);
    };

    if (!task || !targetKey) {
      Animated.parallel([
        Animated.timing(dragOpacity, { toValue: 0, duration: 120, useNativeDriver: true }),
        Animated.timing(dragScale, { toValue: 0.8, duration: 120, useNativeDriver: true }),
      ]).start(cleanup);
      return;
    }

    // Determine new dueDate based on target key
    let newDueDate: string;
    if (targetKey.startsWith("hour:")) {
      // Day view: drop on hour slot → keep same date, change time
      const hour = parseInt(targetKey.slice(5), 10);
      const timeStr = `${String(hour).padStart(2, "0")}:00`;
      newDueDate = `${selectedDateKey}T${timeStr}`;
    } else {
      // Date key: keep existing time if any
      const existingTime = task.dueDate?.includes("T") ? task.dueDate.slice(10) : "";
      newDueDate = targetKey + existingTime;
      const [y, m, d] = targetKey.split("-").map(Number);
      setSelectedDate(new Date(y, m - 1, d));
      setYear(y);
      setMonth(m - 1);
    }

    // Optimistic update — cleanup drag state immediately so UI refreshes (dots, lists)
    setTasks((prev) => prev.map((t) => t.id === task.id ? { ...t, dueDate: newDueDate } : t));
    cleanup();
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);

    Animated.parallel([
      Animated.timing(dragOpacity, { toValue: 0, duration: 150, useNativeDriver: true }),
      Animated.timing(dragScale, { toValue: 0.85, duration: 150, useNativeDriver: true }),
    ]).start();

    try {
      await updateTask(task.id, { dueDate: newDueDate });
    } catch {
      // Revert on error
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      const board = await fetchTaskBoard();
      setTasks(board.tasks);
    }
  }, [draggingTask, hoveredDropKey, selectedDateKey, dragOpacity, dragScale]);

  const dragResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => !!draggingTask,
        onStartShouldSetPanResponderCapture: () => !!draggingTask,
        onMoveShouldSetPanResponder: () => !!draggingTask,
        onMoveShouldSetPanResponderCapture: () => !!draggingTask,
        onPanResponderMove: (event) => {
          if (!draggingTask) return;
          const { pageX, pageY } = event.nativeEvent;
          updateDrag(pageX, pageY);
        },
        onPanResponderRelease: () => {
          if (!draggingTask) return;
          void endDrag();
        },
        onPanResponderTerminate: () => {
          if (!draggingTask) return;
          void endDrag();
        },
      }),
    [draggingTask, endDrag, updateDrag],
  );

  const handleTaskTouchStart = useCallback((task: TaskRecord, event: GestureResponderEvent) => {
    if (draggingTask) return;
    clearPendingTaskPress();
    const { pageX, pageY } = event.nativeEvent;
    const timer = setTimeout(() => {
      pendingTaskPressRef.current.longPressed = true;
      suppressTaskPressRef.current = true;
      beginDrag(task, pageX, pageY);
    }, DRAG_LONG_PRESS_MS);
    pendingTaskPressRef.current = {
      taskId: task.id,
      startX: pageX,
      startY: pageY,
      longPressed: false,
      timer,
    };
  }, [beginDrag, clearPendingTaskPress, draggingTask]);

  const handleTaskTouchMove = useCallback((event: GestureResponderEvent) => {
    const pending = pendingTaskPressRef.current;
    if (!pending.taskId) return;
    const { pageX, pageY } = event.nativeEvent;
    if (!pending.longPressed) {
      // Cancel long-press if finger moves too far before timer fires
      if (
        Math.abs(pageX - pending.startX) > DRAG_CANCEL_DISTANCE ||
        Math.abs(pageY - pending.startY) > DRAG_CANCEL_DISTANCE
      ) {
        clearPendingTaskPress();
      }
      return;
    }
    // Once dragging, root onTouchMove handles updates — no need to duplicate
  }, [clearPendingTaskPress]);

  const handleTaskTouchEnd = useCallback(() => {
    const pending = pendingTaskPressRef.current;
    clearPendingTaskPress();
    // Once dragging, root onTouchEnd handles endDrag — no need to duplicate
  }, [clearPendingTaskPress]);

  // ─── Android back ────────────────────────────

  useAndroidBackToTasks(
    useCallback(() => {
      if (draggingTask) { setDraggingTask(null); setHoveredDropKey(null); return true; }
      if (reviewTaskContext) { setReviewTaskContext(null); return true; }
      if (recordTaskContext) { setRecordTaskContext(null); return true; }
      if (showCreate) { setShowCreate(false); return true; }
      if (showSmartInput) { setShowSmartInput(false); return true; }
      if (selectedTask) { setSelectedTask(null); return true; }
      if (showViewMenu) { setShowViewMenu(false); return true; }
      return false;
    }, [draggingTask, recordTaskContext, reviewTaskContext, selectedTask, showCreate, showSmartInput, showViewMenu]),
  );

  // ─── Data loading ────────────────────────────

  const loadTasks = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    setError(null);
    try {
      await cache.loadWithCache(
        cache.KEYS.taskBoard,
        fetchTaskBoard,
        (board) => setTasks(board.tasks),
        { forceNetwork: isRefresh },
      );
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "加载失败");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => { void loadTasks(); }, [loadTasks]);

  useEffect(() => {
    const sub = AppState.addEventListener("change", (s) => {
      if (s === "active") void loadTasks(true);
    });
    return () => sub.remove();
  }, [loadTasks]);

  // Update current time line every minute
  useEffect(() => {
    if (viewMode !== "day") return;
    const timer = setInterval(() => setCurrentTimeOffset(getCurrentTimeOffset()), 60000);
    return () => clearInterval(timer);
  }, [viewMode]);

  // Auto-scroll timeline to current time
  useEffect(() => {
    if (viewMode !== "day") return;
    const offset = getCurrentTimeOffset() - 200;
    requestAnimationFrame(() => {
      timelineRef.current?.scrollTo({ y: Math.max(0, offset), animated: false });
    });
  }, [viewMode, selectedDateKey]);

  // ─── Task grouping ──────────────────────────

  const tasksByDate = useMemo(() => {
    const map = new Map<string, TaskRecord[]>();
    for (const t of tasks) {
      if (!t.dueDate) continue;
      const key = t.dueDate.slice(0, 10);
      const existing = map.get(key);
      if (existing) existing.push(t);
      else map.set(key, [t]);
    }
    return map;
  }, [tasks]);

  const dayScheduledTasks = useMemo(() => {
    const dayTasks = tasksByDate.get(selectedDateKey) ?? [];
    return dayTasks.filter((t) => t.dueDate?.includes("T"));
  }, [tasksByDate, selectedDateKey]);

  const dayAllDayTasks = useMemo(() => {
    const dayTasks = tasksByDate.get(selectedDateKey) ?? [];
    return dayTasks.filter((t) => t.dueDate && !t.dueDate.includes("T"));
  }, [tasksByDate, selectedDateKey]);

  const selectedTasks = useMemo(
    () => tasksByDate.get(selectedDateKey) ?? [],
    [tasksByDate, selectedDateKey],
  );

  const weekDates = useMemo(() => getWeekDates(selectedDate), [selectedDate]);

  // ─── Calendar grid (month view) ─────────────

  const calendarDays = useMemo((): readonly CalendarDay[] => {
    const daysInMonth = getDaysInMonth(year, month);
    const firstDay = getFirstDayOfWeek(year, month);
    const result: CalendarDay[] = [];

    for (let i = 0; i < firstDay; i++) {
      const prevMonth = month === 0 ? 11 : month - 1;
      const prevYear = month === 0 ? year - 1 : year;
      const prevDays = getDaysInMonth(prevYear, prevMonth);
      const day = prevDays - firstDay + 1 + i;
      result.push({
        day,
        dateKey: `${prevYear}-${String(prevMonth + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`,
        isCurrentMonth: false,
      });
    }

    for (let d = 1; d <= daysInMonth; d++) {
      result.push({
        day: d,
        dateKey: `${year}-${String(month + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`,
        isCurrentMonth: true,
      });
    }

    const remainder = result.length % 7;
    if (remainder > 0) {
      const nextMonth = month === 11 ? 0 : month + 1;
      const nextYear = month === 11 ? year + 1 : year;
      for (let i = 1; i <= 7 - remainder; i++) {
        result.push({
          day: i,
          dateKey: `${nextYear}-${String(nextMonth + 1).padStart(2, "0")}-${String(i).padStart(2, "0")}`,
          isCurrentMonth: false,
        });
      }
    }

    return result;
  }, [year, month]);

  const todayKey = toDateKey(now);

  // ─── Navigation ─────────────────────────────

  const goToPrevMonth = useCallback(() => {
    if (month === 0) { setYear((y) => y - 1); setMonth(11); }
    else setMonth((m) => m - 1);
  }, [month]);

  const goToNextMonth = useCallback(() => {
    if (month === 11) { setYear((y) => y + 1); setMonth(0); }
    else setMonth((m) => m + 1);
  }, [month]);

  const goToPrevWeek = useCallback(() => {
    setSelectedDate((d) => {
      const n = new Date(d);
      n.setDate(n.getDate() - 7);
      setYear(n.getFullYear());
      setMonth(n.getMonth());
      return n;
    });
  }, []);

  const goToNextWeek = useCallback(() => {
    setSelectedDate((d) => {
      const n = new Date(d);
      n.setDate(n.getDate() + 7);
      setYear(n.getFullYear());
      setMonth(n.getMonth());
      return n;
    });
  }, []);

  const goToPrevDay = useCallback(() => {
    setSelectedDate((d) => {
      const n = new Date(d);
      n.setDate(n.getDate() - 1);
      setYear(n.getFullYear());
      setMonth(n.getMonth());
      return n;
    });
  }, []);

  const goToNextDay = useCallback(() => {
    setSelectedDate((d) => {
      const n = new Date(d);
      n.setDate(n.getDate() + 1);
      setYear(n.getFullYear());
      setMonth(n.getMonth());
      return n;
    });
  }, []);

  const selectDate = useCallback((dateKey: string, switchView?: CalendarView) => {
    const [y, m, d] = dateKey.split("-").map(Number);
    setSelectedDate(new Date(y, m - 1, d));
    setYear(y);
    setMonth(m - 1);
    if (switchView) setViewMode(switchView);
  }, []);

  // ─── Timeline interactions ──────────────────

  const handleTimelineSlotPress = useCallback((hour: number) => {
    if (draggingTask) return;
    setSmartDraft(null);
    setCreatePreset({ dueDate: selectedDateKey, dueTime: `${String(hour).padStart(2, "0")}:00` });
    setShowCreate(true);
  }, [selectedDateKey, draggingTask]);

  const handleTimelineSlotLongPress = useCallback((hour: number) => {
    if (draggingTask) return;
    setSmartInputPreset({ dueDate: selectedDateKey, dueTime: `${String(hour).padStart(2, "0")}:00` });
    setShowSmartInput(true);
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
  }, [selectedDateKey, draggingTask]);

  const applySmartDraft = useCallback((draft: SmartTaskDraft) => {
    const mergedDraft: SmartTaskDraft = {
      ...draft,
      dueDate: draft.dueDate ?? smartInputPreset.dueDate ?? null,
      dueTime: draft.dueTime ?? smartInputPreset.dueTime ?? null,
    };
    setShowSmartInput(false);
    setSmartInputPreset({});
    setSmartDraft(mergedDraft);
    setCreatePreset({
      dueDate: mergedDraft.dueDate ?? undefined,
      dueTime: mergedDraft.dueTime ?? undefined,
    });
    setShowCreate(true);
  }, [smartInputPreset.dueDate, smartInputPreset.dueTime]);

  // ─── Header ─────────────────────────────────

  const headerTitle = useMemo(() => {
    if (viewMode === "month") return `${year}年${month + 1}月`;
    if (viewMode === "week") {
      const start = weekDates[0];
      const end = weekDates[6];
      if (start.getMonth() === end.getMonth()) {
        return `${start.getFullYear()}年${start.getMonth() + 1}月`;
      }
      return `${start.getMonth() + 1}月 – ${end.getMonth() + 1}月`;
    }
    const weekday = ["星期日", "星期一", "星期二", "星期三", "星期四", "星期五", "星期六"][selectedDate.getDay()];
    return `${selectedDate.getMonth() + 1}月${selectedDate.getDate()}日 · ${weekday}`;
  }, [viewMode, year, month, selectedDate, weekDates]);

  const viewLabel = VIEW_OPTIONS.find((v) => v.key === viewMode)?.label ?? "月";

  const goToPrev = viewMode === "month" ? goToPrevMonth : viewMode === "week" ? goToPrevWeek : goToPrevDay;
  const goToNext = viewMode === "month" ? goToNextMonth : viewMode === "week" ? goToNextWeek : goToNextDay;

  // ─── Render ──────────────────────────────────

  if (loading) {
    return (
      <SafeAreaView style={[sty.centered, { paddingTop: chrome.screenTopPadding }]} edges={["left", "right"]}>
        <ActivityIndicator size="large" color={colors.brand} />
        <Text style={sty.loadingText}>加载中...</Text>
      </SafeAreaView>
    );
  }

  if (error) {
    return (
      <SafeAreaView style={[sty.centered, { paddingTop: chrome.screenTopPadding }]} edges={["left", "right"]}>
        <Text style={sty.errorText}>{error}</Text>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView
      ref={containerRef as any}
      style={sty.container}
      edges={["left", "right"]}
      onLayout={measureContainer}
      onTouchMove={(e) => {
        if (!draggingTask) return;
        const { pageX, pageY } = e.nativeEvent;
        updateDrag(pageX, pageY);
      }}
      onTouchEnd={() => {
        if (!draggingTask) return;
        void endDrag();
      }}
      onTouchCancel={() => {
        if (!draggingTask) return;
        void endDrag();
      }}
    >
      {/* ─── Header ─── */}
      <View style={[sty.header, { paddingTop: chrome.headerTopPadding }]}>
        <View style={sty.headerNav}>
          <TouchableOpacity onPress={goToPrev} style={sty.navButton}>
            <ChevronLeft size={18} color={colors.textSecondary} />
          </TouchableOpacity>
          <Text style={sty.headerTitle}>{headerTitle}</Text>
          <TouchableOpacity onPress={goToNext} style={sty.navButton}>
            <ChevronRight size={18} color={colors.textSecondary} />
          </TouchableOpacity>
        </View>
        <TouchableOpacity style={sty.viewSwitcher} onPress={() => setShowViewMenu(true)}>
          <Text style={sty.viewSwitcherText}>{viewLabel}</Text>
          <ChevronDown size={14} strokeWidth={2} color={colors.brand} />
        </TouchableOpacity>
      </View>

      {/* ═══════════ MONTH VIEW ═══════════ */}
      {viewMode === "month" && (
        <>
          <View style={sty.weekRow}>
            {WEEKDAY_LABELS.map((label) => (
              <View key={label} style={sty.weekCell}>
                <Text style={sty.weekLabel}>{label}</Text>
              </View>
            ))}
          </View>

          <View style={sty.calendarGrid}>
            {calendarDays.map((item, idx) => {
              const isSelected = item.dateKey === selectedDateKey;
              const isToday = item.dateKey === todayKey;
              const hasTasks = tasksByDate.has(item.dateKey);
              const isDragHover = draggingTask && hoveredDropKey === item.dateKey;
              return (
                <TouchableOpacity
                  key={`${item.dateKey}-${idx}`}
                  ref={(ref) => { if (ref && draggingTask) registerDropZone(item.dateKey, ref as any); }}
                  style={sty.dayCell}
                  onPress={() => { if (!draggingTask) selectDate(item.dateKey); }}
                  activeOpacity={0.6}
                >
                  <View style={[
                    sty.dayCircle,
                    isSelected && sty.dayCircleSelected,
                    isToday && !isSelected && sty.dayCircleToday,
                    isDragHover && sty.dayCircleDragHover,
                  ]}>
                    <Text style={[
                      sty.dayText,
                      !item.isCurrentMonth && sty.dayTextOther,
                      isSelected && sty.dayTextSelected,
                      isToday && !isSelected && sty.dayTextToday,
                      isDragHover && sty.dayTextDragHover,
                    ]}>{item.day}</Text>
                  </View>
                  {hasTasks && <View style={[sty.taskDot, isSelected && sty.taskDotSelected]} />}
                </TouchableOpacity>
              );
            })}
          </View>

          <ScrollView
            style={sty.taskSection}
            contentContainerStyle={[sty.taskSectionContent, { paddingBottom: chrome.tabBarHeight + spacing.lg }]}
            scrollEnabled={!draggingTask}
            refreshControl={
              <RefreshControl refreshing={refreshing} onRefresh={() => { void loadTasks(true); }} tintColor={colors.brand} />
            }
          >
            {selectedTasks.length > 0 ? (
              <>
                <Text style={sty.sectionTitle}>待办任务</Text>
                {selectedTasks.map((task) => {
                  const isDragging = draggingTask?.id === task.id;
                  return (
                    <Pressable
                      key={task.id}
                      style={[sty.taskCard, isDragging && sty.taskCardDragging]}
                      onPress={() => {
                        if (suppressTaskPressRef.current) {
                          suppressTaskPressRef.current = false;
                          return;
                        }
                        if (!draggingTask) setSelectedTask(task);
                      }}
                      onPressIn={(e) => handleTaskTouchStart(task, e)}
                      onMoveShouldSetResponder={() => !!draggingTask || pendingTaskPressRef.current.taskId === task.id}
                      onResponderMove={handleTaskTouchMove}
                      onResponderRelease={handleTaskTouchEnd}
                      onResponderTerminate={handleTaskTouchEnd}
                    >
                      <View style={sty.taskRow}>
                        <View style={sty.taskCheckCircle} />
                        <View style={sty.taskContent}>
                          <Text style={sty.taskTitle} numberOfLines={1}>{task.title}</Text>
                          {task.dueDate?.includes("T") && (
                            <Text style={sty.taskTime}>{formatTime(task.dueDate)}</Text>
                          )}
                        </View>
                      </View>
                    </Pressable>
                  );
                })}
              </>
            ) : (
              <View style={sty.emptyState}>
                <Inbox size={48} color={colors.textTertiary} />
                <Text style={sty.emptyText}>这一天没有安排任务</Text>
              </View>
            )}
            {draggingTask && (
              <Text style={sty.dragHint}>拖到上方日历格子中，改变任务日期</Text>
            )}
          </ScrollView>
        </>
      )}

      {/* ═══════════ DAY VIEW ═══════════ */}
      {viewMode === "day" && (
        <>
          {/* Week strip — also serves as drop zones for day-change */}
          <View style={sty.weekStrip}>
            {weekDates.map((date) => {
              const dateKey = toDateKey(date);
              const isSelected = dateKey === selectedDateKey;
              const isToday = dateKey === todayKey;
              const dayOfWeek = date.getDay();
              const isDragHover = draggingTask && hoveredDropKey === dateKey;
              return (
                <TouchableOpacity
                  key={dateKey}
                  ref={(ref) => { if (ref && draggingTask) registerDropZone(dateKey, ref as any); }}
                  style={sty.weekStripDay}
                  onPress={() => { if (!draggingTask) selectDate(dateKey); }}
                  activeOpacity={0.6}
                >
                  <Text style={[
                    sty.weekStripLabel,
                    (dayOfWeek === 0 || dayOfWeek === 6) && sty.weekStripLabelWeekend,
                  ]}>
                    {WEEKDAY_LABELS[dayOfWeek]}
                  </Text>
                  <View style={[
                    sty.weekStripCircle,
                    isSelected && sty.weekStripCircleSelected,
                    isToday && !isSelected && sty.weekStripCircleToday,
                    isDragHover && sty.weekStripCircleDragHover,
                  ]}>
                    <Text style={[
                      sty.weekStripDate,
                      isSelected && sty.weekStripDateSelected,
                      isToday && !isSelected && sty.weekStripDateToday,
                    ]}>{date.getDate()}</Text>
                  </View>
                  {tasksByDate.has(dateKey) && !isSelected && !isDragHover && (
                    <View style={sty.weekStripDot} />
                  )}
                </TouchableOpacity>
              );
            })}
          </View>

          {/* Timeline */}
          <ScrollView
            ref={timelineRef}
            style={sty.timeline}
            contentContainerStyle={[sty.timelineContent, { paddingBottom: chrome.tabBarHeight + 40 }]}
            showsVerticalScrollIndicator={false}
            scrollEnabled={!draggingTask}
            refreshControl={
              <RefreshControl refreshing={refreshing} onRefresh={() => { void loadTasks(true); }} tintColor={colors.brand} />
            }
          >
            {/* All-day tasks (no specific time) */}
            {dayAllDayTasks.length > 0 && (
              <View style={sty.allDaySection}>
                <Text style={sty.allDayLabel}>全天</Text>
                <View style={sty.allDayList}>
                  {dayAllDayTasks.map((task) => {
                    const isDone = task.progressStatus === "done";
                    return (
                      <TouchableOpacity
                        key={task.id}
                        style={[sty.allDayTask, isDone && sty.allDayTaskDone]}
                        activeOpacity={0.7}
                        onPress={() => setSelectedTask(task)}
                      >
                        <View style={[sty.timelineTaskCheck, isDone && sty.timelineTaskCheckDone]} />
                        <Text
                          style={[sty.allDayTaskTitle, isDone && sty.allDayTaskTitleDone]}
                          numberOfLines={1}
                        >
                          {task.title}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </View>
            )}

            {/* Hour grid rows — each is a drop zone */}
            {Array.from({ length: TIMELINE_END - TIMELINE_START + 1 }, (_, i) => {
              const hour = TIMELINE_START + i;
              const hourKey = `hour:${String(hour).padStart(2, "0")}`;
              const isDragHover = draggingTask && hoveredDropKey === hourKey;
              return (
                <View
                  key={hour}
                  ref={(ref) => { if (ref && draggingTask) registerDropZone(hourKey, ref as any); }}
                  collapsable={false}
                >
                  <TouchableOpacity
                    style={[sty.hourRow, isDragHover && sty.hourRowDragHover]}
                    activeOpacity={draggingTask ? 1 : 0.7}
                    onPress={() => handleTimelineSlotPress(hour)}
                    onLongPress={() => handleTimelineSlotLongPress(hour)}
                    delayLongPress={300}
                  >
                    <Text style={sty.hourLabel}>
                      {hour === 24 ? "00" : String(hour).padStart(2, "0")}
                    </Text>
                    <View style={[sty.hourLine, isDragHover && sty.hourLineDragHover]} />
                    {isDragHover && (
                      <Text style={sty.hourDropHint}>松手安排到{String(hour).padStart(2, "0")}:00</Text>
                    )}
                  </TouchableOpacity>
                </View>
              );
            })}

            {/* Task blocks (positioned absolutely) */}
            {dayScheduledTasks.map((task) => {
              if (!task.dueDate) return null;
              const top = getTaskTopOffset(task.dueDate);
              const height = getTaskBlockHeight(task.durationMinutes || 60);
              const isDone = task.progressStatus === "done";
              const isDragging = draggingTask?.id === task.id;
              const isTall = height > 50;
              return (
                <View
                  key={task.id}
                  style={[
                    sty.timelineTask,
                    isDone && sty.timelineTaskDone,
                    isDragging && sty.timelineTaskHidden,
                    { top, height, left: 52, right: 12 },
                  ]}
                >
                  <TouchableOpacity
                    style={sty.timelineTaskTouchable}
                    activeOpacity={0.82}
                    onPress={() => {
                      if (suppressTaskPressRef.current) {
                        suppressTaskPressRef.current = false;
                        return;
                      }
                      if (!draggingTask) setSelectedTask(task);
                    }}
                    onPressIn={(e) => handleTaskTouchStart(task, e)}
                  >
                    {/* Header row: checkbox + time */}
                    <View style={sty.timelineTaskHeader}>
                      <View style={[sty.timelineTaskCheck, isDone && sty.timelineTaskCheckDone]} />
                      <Text style={sty.timelineTaskTime}>{formatTime(task.dueDate)}</Text>
                    </View>
                    {/* Title — always visible */}
                    <Text
                      style={[sty.timelineTaskTitle, isDone && sty.timelineTaskTitleDone]}
                      numberOfLines={isTall ? 3 : 1}
                    >
                      {task.title}
                    </Text>
                  </TouchableOpacity>
                  {/* Resize handle at bottom */}
                  {isTall && !isDragging && (
                    <View
                      style={sty.timelineResizeHandle}
                      onStartShouldSetResponder={() => true}
                      onMoveShouldSetResponder={() => true}
                      onResponderGrant={() => {
                        resizingTaskRef.current = { taskId: task.id, startHeight: height, startDuration: task.durationMinutes || 60 };
                        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                      }}
                      onResponderMove={(e) => {
                        const meta = resizingTaskRef.current;
                        if (!meta) return;
                        const deltaY = e.nativeEvent.pageY - (top + meta.startHeight + containerOffsetRef.current.y);
                        const newDuration = Math.max(30, Math.round((meta.startDuration + (deltaY / HOUR_HEIGHT) * 60) / 15) * 15);
                        setTasks((prev) => prev.map((t) => t.id === meta.taskId ? { ...t, durationMinutes: newDuration } : t));
                      }}
                      onResponderRelease={() => {
                        const meta = resizingTaskRef.current;
                        if (meta) {
                          const updated = tasks.find((t) => t.id === meta.taskId);
                          if (updated) {
                            void updateTask(meta.taskId, { durationMinutes: updated.durationMinutes ?? 60 });
                          }
                        }
                        resizingTaskRef.current = null;
                      }}
                      onResponderTerminate={() => { resizingTaskRef.current = null; }}
                    >
                      <View style={sty.timelineResizeGrip} />
                    </View>
                  )}
                </View>
              );
            })}

            {/* Current time line (red) */}
            {selectedDateKey === todayKey && (
              <View style={[sty.currentTimeLine, { top: currentTimeOffset }]} pointerEvents="none">
                <View style={sty.currentTimeDot} />
                <View style={sty.currentTimeBar} />
              </View>
            )}
          </ScrollView>
        </>
      )}

      {/* ═══════════ WEEK VIEW ═══════════ */}
      {viewMode === "week" && (
        <ScrollView
          style={sty.weekView}
          contentContainerStyle={[sty.weekViewContent, { paddingBottom: chrome.tabBarHeight + spacing.lg }]}
          scrollEnabled={!draggingTask}
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={() => { void loadTasks(true); }} tintColor={colors.brand} />
          }
        >
          {/* Mini month calendar */}
          <View style={sty.miniCalendar}>
            <View style={sty.miniCalendarHeader}>
              {WEEKDAY_LABELS.map((label) => (
                <Text key={label} style={sty.miniCalendarWeekday}>{label}</Text>
              ))}
            </View>
            <View style={sty.miniCalendarGrid}>
              {calendarDays.map((item, idx) => {
                const isToday = item.dateKey === todayKey;
                const isSelected = item.dateKey === selectedDateKey;
                const isInWeek = weekDates.some((d) => toDateKey(d) === item.dateKey);
                const hasTasks = tasksByDate.has(item.dateKey);
                return (
                  <TouchableOpacity
                    key={`mini-${idx}`}
                    style={[sty.miniCalendarCell, isInWeek && sty.miniCalendarCellInWeek]}
                    onPress={() => selectDate(item.dateKey)}
                    activeOpacity={0.6}
                  >
                    <View style={[
                      sty.miniCalendarDayCircle,
                      isToday && sty.miniCalendarDayToday,
                      isSelected && sty.miniCalendarDaySelected,
                    ]}>
                      <Text style={[
                        sty.miniCalendarDayText,
                        !item.isCurrentMonth && sty.miniCalendarDayTextOther,
                        isToday && sty.miniCalendarDayTextToday,
                        isSelected && sty.miniCalendarDayTextSelected,
                      ]}>{item.day}</Text>
                    </View>
                    {hasTasks && <View style={sty.miniCalendarDot} />}
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>

          {/* Week day columns (2-column grid) — each is a drop zone */}
          <View style={sty.weekDayGrid}>
            {weekDates.map((date) => {
              const dateKey = toDateKey(date);
              const isToday = dateKey === todayKey;
              const dayTasks = tasksByDate.get(dateKey) ?? [];
              const dayOfWeek = date.getDay();
              const isWeekend = dayOfWeek === 0 || dayOfWeek === 6;
              const isDragHover = draggingTask && hoveredDropKey === dateKey;
              const isExpanded = expandedWeekDay === dateKey;
              const visibleTasks = isExpanded ? dayTasks : dayTasks.slice(0, 3);
              const hasMore = dayTasks.length > 3 && !isExpanded;
              return (
                <View
                  key={dateKey}
                  ref={(ref) => { if (ref && draggingTask) registerDropZone(dateKey, ref as any); }}
                  collapsable={false}
                  style={[
                    sty.weekDayColumn,
                    isDragHover && sty.weekDayColumnDragHover,
                  ]}
                >
                  <TouchableOpacity
                    activeOpacity={0.8}
                    onPress={() => { if (!draggingTask) selectDate(dateKey, "day"); }}
                  >
                    <View style={sty.weekDayHeader}>
                      <Text style={[sty.weekDayName, isWeekend && sty.weekDayNameWeekend]}>
                        {WEEKDAY_CN[dayOfWeek]}
                      </Text>
                      <View style={[sty.weekDayDateCircle, isToday && sty.weekDayDateCircleToday]}>
                        <Text style={[sty.weekDayDate, isToday && sty.weekDayDateToday]}>
                          {date.getDate()}
                        </Text>
                      </View>
                      {isWeekend && <Text style={sty.weekDayRestBadge}>休</Text>}
                    </View>
                  </TouchableOpacity>
                  {visibleTasks.length > 0 ? (
                    visibleTasks.map((task) => {
                      const isDragging = draggingTask?.id === task.id;
                      return (
                        <Pressable
                          key={task.id}
                          style={[sty.weekTaskCard, isDragging && sty.weekTaskCardDragging]}
                          onPress={() => {
                            if (suppressTaskPressRef.current) {
                              suppressTaskPressRef.current = false;
                              return;
                            }
                            if (!draggingTask) setSelectedTask(task);
                          }}
                          onPressIn={(e) => handleTaskTouchStart(task, e)}
                          onMoveShouldSetResponder={() => !!draggingTask || pendingTaskPressRef.current.taskId === task.id}
                          onResponderMove={handleTaskTouchMove}
                          onResponderRelease={handleTaskTouchEnd}
                          onResponderTerminate={handleTaskTouchEnd}
                        >
                          <View style={[
                            sty.weekTaskDot,
                            { backgroundColor: task.progressStatus === "done" ? "#10B981" : "#8B5CF6" },
                          ]} />
                          <Text style={sty.weekTaskTitle} numberOfLines={1}>{task.title}</Text>
                          {task.dueDate?.includes("T") && (
                            <Text style={sty.weekTaskTime}>{formatTime(task.dueDate)}</Text>
                          )}
                        </Pressable>
                      );
                    })
                  ) : (
                    <View style={sty.weekDayEmpty}>
                      {isDragHover && <Text style={sty.weekDayDropHint}>放在这里</Text>}
                    </View>
                  )}
                  {hasMore && (
                    <TouchableOpacity
                      onPress={() => setExpandedWeekDay(dateKey)}
                      activeOpacity={0.7}
                      style={sty.weekDayMoreButton}
                    >
                      <Text style={sty.weekDayMore}>+{dayTasks.length - 3} 更多</Text>
                      <ChevronDown size={12} color={colors.brand} />
                    </TouchableOpacity>
                  )}
                  {isExpanded && dayTasks.length > 3 && (
                    <TouchableOpacity
                      onPress={() => setExpandedWeekDay(null)}
                      activeOpacity={0.7}
                      style={sty.weekDayMoreButton}
                    >
                      <Text style={sty.weekDayMore}>收起</Text>
                    </TouchableOpacity>
                  )}
                </View>
              );
            })}
          </View>
        </ScrollView>
      )}

      {/* ─── Drag dot overlay ─── */}
      {draggingTask && (
        <View pointerEvents="none" style={sty.dragLayer}>
          <Animated.View
            style={[
              sty.dragDot,
              {
                backgroundColor: draggingTask.priority === "high" ? "#F97316" : colors.brand,
                opacity: dragOpacity,
                transform: [
                  { translateX: dragTranslate.x },
                  { translateY: dragTranslate.y },
                  { scale: dragScale },
                ],
              },
            ]}
          >
            <Text style={sty.dragDotText}>{draggingTask.title.charAt(0)}</Text>
          </Animated.View>
        </View>
      )}

      {/* ─── View switcher modal ─── */}
      <Modal visible={showViewMenu} transparent animationType="fade" onRequestClose={() => setShowViewMenu(false)}>
        <TouchableOpacity
          style={[sty.menuOverlay, { paddingTop: chrome.floatingMenuTopInset }]}
          activeOpacity={1}
          onPress={() => setShowViewMenu(false)}
        >
          <View style={sty.menuCard}>
            {VIEW_OPTIONS.map((opt) => (
              <TouchableOpacity
                key={opt.key}
                style={[sty.menuItem, viewMode === opt.key && sty.menuItemActive]}
                onPress={() => { setViewMode(opt.key); setShowViewMenu(false); }}
              >
                <Text style={[sty.menuItemText, viewMode === opt.key && sty.menuItemTextActive]}>
                  {opt.label}视图
                </Text>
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
          onStartReview={(task) => {
            setReviewTaskContext(task);
            setSelectedTask(null);
          }}
          onRecord={() => {
            setRecordTaskContext(selectedTask);
            setSelectedTask(null);
          }}
          onUpdate={(taskId, updates) => {
            void updateTask(taskId, updates as any).then(() => loadTasks(true));
          }}
        />
      )}
      {recordTaskContext && (
        <RecordNote
          taskContext={recordTaskContext}
          autoStart
          onUploaded={(updatedTask) => {
            setTasks((prev) => prev.map((t) => (t.id === updatedTask.id ? updatedTask : t)));
            void loadTasks(true);
          }}
          onClose={() => setRecordTaskContext(null)}
        />
      )}
      {reviewTaskContext && (
        <TaskReviewComposer
          task={reviewTaskContext}
          onClose={() => setReviewTaskContext(null)}
          onSaved={(updatedTask) => {
            setTasks((prev) => prev.map((t) => (t.id === updatedTask.id ? updatedTask : t)));
            setReviewTaskContext(null);
          }}
        />
      )}
      {showCreate && (
        <CreateTask
          task={null}
          draft={smartDraft}
          onClose={() => { setShowCreate(false); setSmartDraft(null); setCreatePreset({}); }}
          onCreated={() => { setShowCreate(false); setSmartDraft(null); setCreatePreset({}); void loadTasks(true); }}
          preset={createPreset}
        />
      )}
      {showSmartInput && (
        <SmartInputSheet
          autoStart
          referenceDate={selectedDateKey}
          onClose={() => { setShowSmartInput(false); setSmartInputPreset({}); }}
          onApplyDraft={applySmartDraft}
        />
      )}
    </SafeAreaView>
  );
}

// ─── Styles ─────────────────────────────────────

const CELL_SIZE = 44;

const sty = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  centered: { flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: colors.background },
  loadingText: { marginTop: spacing.md, color: colors.textSecondary, fontSize: fontSize.md },
  errorText: { color: colors.error, fontSize: fontSize.md },

  // ─── Header ───
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.lg,
    backgroundColor: colors.surface,
  },
  headerNav: { flexDirection: "row", alignItems: "center", flex: 1 },
  headerTitle: { fontSize: fontSize.xl, fontWeight: "700", color: colors.text, marginHorizontal: spacing.md },
  navButton: {
    width: 32, height: 32, borderRadius: 16,
    backgroundColor: colors.surfaceSecondary, alignItems: "center", justifyContent: "center",
  },
  viewSwitcher: {
    flexDirection: "row", alignItems: "center", gap: 4,
    paddingHorizontal: 14, paddingVertical: 8,
    borderRadius: borderRadius.full, backgroundColor: "#EBF0FC",
    borderWidth: 1, borderColor: "#DCE6F8",
  },
  viewSwitcherText: { fontSize: 13, fontWeight: "700", color: colors.brand },

  // ─── Month View ───
  weekRow: {
    flexDirection: "row", backgroundColor: colors.surface,
    paddingBottom: spacing.sm, paddingHorizontal: spacing.sm,
  },
  weekCell: { flex: 1, alignItems: "center" },
  weekLabel: { fontSize: fontSize.sm, color: colors.textTertiary, fontWeight: "600" },

  calendarGrid: {
    flexDirection: "row", flexWrap: "wrap",
    backgroundColor: colors.surface, paddingHorizontal: spacing.sm, paddingBottom: spacing.md,
  },
  dayCell: {
    width: `${100 / 7}%` as unknown as number, alignItems: "center", paddingVertical: 2,
  },
  dayCircle: {
    width: CELL_SIZE, height: CELL_SIZE, borderRadius: CELL_SIZE / 2,
    alignItems: "center", justifyContent: "center",
  },
  dayCircleSelected: { backgroundColor: colors.brand },
  dayCircleToday: { backgroundColor: colors.brandBg2 },
  dayCircleDragHover: {
    backgroundColor: "#DBEAFE", borderWidth: 2, borderColor: colors.brand,
  },
  dayText: { fontSize: fontSize.md, color: colors.text },
  dayTextOther: { color: colors.textTertiary },
  dayTextSelected: { color: colors.textOnBrand, fontWeight: "700" },
  dayTextToday: { color: colors.brand, fontWeight: "700" },
  dayTextDragHover: { color: colors.brand, fontWeight: "800" },
  taskDot: { width: 5, height: 5, borderRadius: 2.5, backgroundColor: colors.brand, marginTop: 2 },
  taskDotSelected: { backgroundColor: colors.textOnBrand },

  taskSection: { flex: 1, backgroundColor: colors.background },
  taskSectionContent: { padding: spacing.lg, paddingBottom: 100 },
  sectionTitle: { fontSize: fontSize.lg, fontWeight: "700", color: colors.text, marginBottom: spacing.md },

  taskCard: {
    backgroundColor: colors.surface, borderRadius: borderRadius.md,
    padding: spacing.lg, marginBottom: spacing.sm, ...shadow.card,
  },
  taskCardDragging: { opacity: 0.25, borderWidth: 1, borderColor: colors.brand, borderStyle: "dashed" },
  taskRow: { flexDirection: "row", alignItems: "center" },
  taskCheckCircle: {
    width: 20, height: 20, borderRadius: 10,
    borderWidth: 2, borderColor: colors.border, marginRight: spacing.md,
  },
  taskContent: { flex: 1 },
  taskTitle: { fontSize: fontSize.md, fontWeight: "600", color: colors.text },
  taskTime: { fontSize: fontSize.sm, color: colors.textTertiary, marginTop: 2 },
  emptyState: { alignItems: "center", justifyContent: "center", paddingVertical: 60 },
  emptyText: { fontSize: fontSize.md, color: colors.textTertiary, marginTop: spacing.md },
  dragHint: { fontSize: 12, color: colors.brand, textAlign: "center", marginTop: 8, fontWeight: "500" },

  // ─── Day View ───
  weekStrip: {
    flexDirection: "row", backgroundColor: colors.surface,
    paddingVertical: 8, paddingHorizontal: 4,
    borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: "#EEF1F5",
  },
  weekStripDay: { flex: 1, alignItems: "center", paddingVertical: 4 },
  weekStripLabel: { fontSize: 12, fontWeight: "600", color: colors.textTertiary, marginBottom: 4 },
  weekStripLabelWeekend: { color: "#CBD5E1" },
  weekStripCircle: {
    width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center",
  },
  weekStripCircleSelected: { backgroundColor: colors.brand },
  weekStripCircleToday: { backgroundColor: colors.brandBg2 },
  weekStripCircleDragHover: {
    backgroundColor: "#DBEAFE", borderWidth: 2, borderColor: colors.brand,
  },
  weekStripDate: { fontSize: 16, fontWeight: "700", color: colors.text },
  weekStripDateSelected: { color: "#FFFFFF" },
  weekStripDateToday: { color: colors.brand },
  weekStripDot: { width: 4, height: 4, borderRadius: 2, backgroundColor: colors.brand, marginTop: 3 },

  timeline: { flex: 1, backgroundColor: colors.background },
  timelineContent: {
    position: "relative" as const,
    minHeight: (TIMELINE_END - TIMELINE_START + 1) * HOUR_HEIGHT,
  },
  allDaySection: {
    flexDirection: "row" as const,
    alignItems: "flex-start" as const,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.borderLight,
    backgroundColor: "#FAFAFF",
  },
  allDayLabel: {
    width: 40,
    fontSize: 11,
    fontWeight: "600" as const,
    color: colors.textTertiary,
    paddingTop: 6,
  },
  allDayList: {
    flex: 1,
    gap: 4,
  },
  allDayTask: {
    flexDirection: "row" as const,
    alignItems: "center" as const,
    gap: 8,
    backgroundColor: "#EDE9FE",
    borderRadius: 8,
    borderLeftWidth: 3,
    borderLeftColor: "#8B5CF6",
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  allDayTaskDone: {
    backgroundColor: "#ECFDF5",
    borderLeftColor: "#10B981",
    opacity: 0.7,
  },
  allDayTaskTitle: {
    flex: 1,
    fontSize: 13,
    fontWeight: "500" as const,
    color: colors.text,
  },
  allDayTaskTitleDone: {
    textDecorationLine: "line-through" as const,
    color: colors.textTertiary,
  },
  hourRow: {
    height: HOUR_HEIGHT, flexDirection: "row", alignItems: "flex-start",
  },
  hourRowDragHover: { backgroundColor: "#EEF5FF" },
  hourLabel: {
    width: 44, fontSize: 12, fontWeight: "500", color: "#9CA3AF",
    textAlign: "right", paddingRight: 8, marginTop: -7, fontFamily: "monospace",
  },
  hourLine: { flex: 1, height: StyleSheet.hairlineWidth, backgroundColor: "#E5E7EB" },
  hourLineDragHover: { height: 2, backgroundColor: colors.brand },
  hourDropHint: {
    position: "absolute", right: 12, top: 4,
    fontSize: 11, fontWeight: "600", color: colors.brand,
  },

  // Timeline task blocks
  timelineTask: {
    position: "absolute" as const, borderRadius: 10,
    backgroundColor: "#EDE9FE", borderLeftWidth: 3, borderLeftColor: "#8B5CF6",
    overflow: "hidden",
  },
  timelineTaskDone: { backgroundColor: "#ECFDF5", borderLeftColor: "#10B981", opacity: 0.7 },
  timelineTaskHidden: { opacity: 0, height: 0, overflow: "hidden" },
  timelineTaskTouchable: { flex: 1, paddingHorizontal: 10, paddingVertical: 8 },
  timelineTaskHeader: {
    flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 3,
  },
  timelineTaskCheck: { width: 14, height: 14, borderRadius: 3, borderWidth: 1.5, borderColor: "#8B5CF6" },
  timelineTaskCheckDone: { backgroundColor: "#10B981", borderColor: "#10B981" },
  timelineTaskTitle: { fontSize: 13, fontWeight: "600", color: "#5B21B6", lineHeight: 18 },
  timelineTaskTitleDone: { color: "#059669", textDecorationLine: "line-through" },
  timelineTaskTime: { fontSize: 11, fontWeight: "600", color: "#7C3AED" },
  timelineResizeHandle: {
    position: "absolute" as const, left: 10, right: 10, bottom: 0, height: 20,
    alignItems: "center", justifyContent: "center",
  },
  timelineResizeGrip: {
    width: 32, height: 4, borderRadius: 2, backgroundColor: "rgba(139,92,246,0.3)",
  },

  // Current time indicator
  currentTimeLine: {
    position: "absolute" as const, left: 0, right: 0,
    flexDirection: "row", alignItems: "center", zIndex: 10,
  },
  currentTimeDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: "#EF4444", marginLeft: 38 },
  currentTimeBar: { flex: 1, height: 2, backgroundColor: "#EF4444" },

  // ─── Week View ───
  weekView: { flex: 1, backgroundColor: colors.background },
  weekViewContent: { padding: spacing.md },

  miniCalendar: {
    backgroundColor: colors.surface, borderRadius: borderRadius.lg,
    padding: spacing.md, marginBottom: spacing.md, ...shadow.softCard,
  },
  miniCalendarHeader: { flexDirection: "row", marginBottom: 4 },
  miniCalendarWeekday: { flex: 1, textAlign: "center", fontSize: 11, fontWeight: "600", color: colors.textTertiary },
  miniCalendarGrid: { flexDirection: "row", flexWrap: "wrap" },
  miniCalendarCell: {
    width: `${100 / 7}%` as unknown as number, alignItems: "center", paddingVertical: 2,
  },
  miniCalendarCellInWeek: { backgroundColor: "#F8FAFC" },
  miniCalendarDayCircle: { width: 28, height: 28, borderRadius: 14, alignItems: "center", justifyContent: "center" },
  miniCalendarDayToday: { backgroundColor: colors.brandBg2 },
  miniCalendarDaySelected: { backgroundColor: colors.brand },
  miniCalendarDayText: { fontSize: 12, color: colors.text },
  miniCalendarDayTextOther: { color: colors.textTertiary },
  miniCalendarDayTextToday: { color: colors.brand, fontWeight: "700" },
  miniCalendarDayTextSelected: { color: "#FFFFFF", fontWeight: "700" },

  weekDayGrid: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  weekDayColumn: {
    width: "48.5%" as unknown as number,
    backgroundColor: colors.surface, borderRadius: borderRadius.md,
    padding: spacing.md, minHeight: 120, ...shadow.softCard,
  },
  weekDayColumnDragHover: {
    borderWidth: 2, borderColor: colors.brand, backgroundColor: "#F0F7FF",
  },
  weekDayHeader: { flexDirection: "row", alignItems: "center", gap: 6, marginBottom: spacing.sm },
  weekDayName: { fontSize: 13, fontWeight: "600", color: colors.textSecondary },
  weekDayNameWeekend: { color: "#CBD5E1" },
  weekDayDateCircle: { width: 24, height: 24, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  weekDayDateCircleToday: { backgroundColor: colors.brand },
  weekDayDate: { fontSize: 14, fontWeight: "700", color: colors.text },
  weekDayDateToday: { color: "#FFFFFF" },
  weekDayRestBadge: {
    fontSize: 10, fontWeight: "700", color: "#10B981",
    backgroundColor: "#ECFDF5", paddingHorizontal: 4, paddingVertical: 1,
    borderRadius: 4, overflow: "hidden",
  },
  weekTaskCard: {
    flexDirection: "row", alignItems: "center",
    paddingVertical: 6, paddingHorizontal: 8,
    backgroundColor: "#F3F0FF", borderRadius: 6, marginBottom: 4, gap: 6,
  },
  weekTaskCardDragging: { opacity: 0.2, borderWidth: 1, borderColor: "#8B5CF6", borderStyle: "dashed" },
  weekTaskDot: { width: 6, height: 6, borderRadius: 3 },
  weekTaskTitle: { flex: 1, fontSize: 12, fontWeight: "500", color: colors.text },
  weekTaskTime: { fontSize: 10, fontWeight: "600", color: colors.textTertiary },
  weekDayEmpty: { minHeight: 30, justifyContent: "center", alignItems: "center" },
  weekDayDropHint: { fontSize: 11, color: colors.brand, fontWeight: "500" },
  weekDayMoreButton: {
    flexDirection: "row", alignItems: "center", justifyContent: "center",
    gap: 4, paddingVertical: 6,
  },
  weekDayMore: { fontSize: 11, color: colors.brand, fontWeight: "500" },

  // ─── Drag dot overlay ───
  dragLayer: { ...StyleSheet.absoluteFillObject, zIndex: 20 },
  dragDot: {
    position: "absolute", left: 0, top: 0,
    width: DRAG_DOT_SIZE, height: DRAG_DOT_SIZE, borderRadius: DRAG_DOT_SIZE / 2,
    alignItems: "center", justifyContent: "center",
    shadowColor: "#2563EB", shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.35, shadowRadius: 14, elevation: 10,
  },
  dragDotText: { fontSize: 16, fontWeight: "800", color: "#FFFFFF" },

  // ─── View switcher menu ───
  menuOverlay: {
    flex: 1, backgroundColor: "rgba(0,0,0,0.12)",
    justifyContent: "flex-start", alignItems: "flex-end", paddingRight: 18,
  },
  menuCard: {
    backgroundColor: colors.surface, borderRadius: 20,
    paddingVertical: 4, minWidth: 120, ...shadow.softCard,
  },
  menuItem: { paddingHorizontal: 18, paddingVertical: 11 },
  menuItemActive: { backgroundColor: "#EBF0FC" },
  menuItemText: { fontSize: 13, fontWeight: "500", color: "#4B5563" },
  menuItemTextActive: { color: colors.brand, fontWeight: "600" },
}) as Record<string, any>;
