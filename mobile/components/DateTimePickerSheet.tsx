/**
 * DateTimePickerSheet – TickTick-style date & time picker bottom sheet.
 *
 * Two tabs:
 *   1. "日期"    – Month calendar grid + optional time + reminder
 *   2. "时间段"  – Visual timeline to drag a time range + all-day toggle
 *
 * Props:
 *   value      – current { date, time, durationMinutes } (may be partial)
 *   onChange   – called with updated values on confirm
 *   onClose    – dismiss
 *   onClear    – optional: remove date entirely
 */

import { useCallback, useMemo, useRef, useState } from "react";
import {
  Animated,
  Dimensions,
  PanResponder,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { X, Check, ChevronLeft, ChevronRight, Clock, Bell, Repeat } from "lucide-react-native";
import { colors, fontSize, spacing, borderRadius, shadow } from "../lib/theme";

// ─── Types ──────────────────────────────────────

export interface DateTimeValue {
  /** ISO date string "YYYY-MM-DD" */
  date: string | null;
  /** "HH:mm" */
  time: string | null;
  /** Duration in minutes (for time-range mode) */
  durationMinutes: number | null;
}

interface Props {
  value: DateTimeValue;
  onChange: (v: DateTimeValue) => void;
  onClose: () => void;
  onClear?: () => void;
}

// ─── Constants ──────────────────────────────────

const SCREEN_WIDTH = Dimensions.get("window").width;
const WEEKDAY_LABELS = ["日", "一", "二", "三", "四", "五", "六"] as const;
const TIMELINE_HOUR_START = 6;
const TIMELINE_HOUR_END = 23;
const TIMELINE_HOURS = TIMELINE_HOUR_END - TIMELINE_HOUR_START + 1;
const TIMELINE_ROW_H = 48;
const TIMELINE_TOTAL_H = TIMELINE_HOURS * TIMELINE_ROW_H;
const HANDLE_SIZE = 20;
const MIN_DURATION = 15; // minimum 15 min

// ─── Helpers ────────────────────────────────────

function today(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function parseMonthYear(dateStr: string): [number, number] {
  const [y, m] = dateStr.split("-").map(Number);
  return [y, m];
}

function isToday(dateStr: string): boolean {
  return dateStr === today();
}

function isSameDay(a: string, b: string | null): boolean {
  if (!b) return false;
  return a === b;
}

function monthDays(year: number, month: number) {
  const first = new Date(year, month - 1, 1);
  const daysInMonth = new Date(year, month, 0).getDate();
  const startWeekday = first.getDay();
  const cells: { dateStr: string; day: number; isCurrentMonth: boolean }[] = [];

  // Previous month padding
  if (startWeekday > 0) {
    const prevDays = new Date(year, month - 1, 0).getDate();
    const prevMonth = month === 1 ? 12 : month - 1;
    const prevYear = month === 1 ? year - 1 : year;
    for (let i = startWeekday - 1; i >= 0; i--) {
      const day = prevDays - i;
      cells.push({
        dateStr: `${prevYear}-${String(prevMonth).padStart(2, "0")}-${String(day).padStart(2, "0")}`,
        day,
        isCurrentMonth: false,
      });
    }
  }
  // Current month
  for (let day = 1; day <= daysInMonth; day++) {
    cells.push({
      dateStr: `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`,
      day,
      isCurrentMonth: true,
    });
  }
  // Next month padding
  const remaining = 7 - (cells.length % 7);
  if (remaining < 7) {
    const nextMonth = month === 12 ? 1 : month + 1;
    const nextYear = month === 12 ? year + 1 : year;
    for (let day = 1; day <= remaining; day++) {
      cells.push({
        dateStr: `${nextYear}-${String(nextMonth).padStart(2, "0")}-${String(day).padStart(2, "0")}`,
        day,
        isCurrentMonth: false,
      });
    }
  }
  return cells;
}

function weekdayLabel(dateStr: string): string {
  const d = new Date(dateStr);
  return ["周日", "周一", "周二", "周三", "周四", "周五", "周六"][d.getDay()];
}

function formatMonthDay(dateStr: string): string {
  const [, m, d] = dateStr.split("-").map(Number);
  return `${m}月${d}日`;
}

function formatDuration(mins: number): string {
  if (mins < 60) return `${mins}分钟`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return m > 0 ? `${h}小时${m}分钟` : `${h}小时`;
}

function minutesToTimeStr(totalMins: number): string {
  const h = Math.floor(totalMins / 60);
  const m = totalMins % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

function timeStrToMinutes(t: string): number {
  const [h, m] = t.split(":").map(Number);
  return h * 60 + m;
}

function minutesToY(mins: number): number {
  return ((mins - TIMELINE_HOUR_START * 60) / 60) * TIMELINE_ROW_H;
}

function yToMinutes(y: number): number {
  const raw = (y / TIMELINE_ROW_H) * 60 + TIMELINE_HOUR_START * 60;
  return Math.round(raw / 5) * 5; // snap to 5-min
}

// ─── TIME PICKER (hour grid) ────────────────────

function TimeGrid({
  selected,
  onSelect,
}: {
  selected: string | null;
  onSelect: (t: string) => void;
}) {
  const hours = useMemo(() => {
    const result: string[] = [];
    for (let h = 0; h < 24; h++) {
      result.push(`${String(h).padStart(2, "0")}:00`);
      result.push(`${String(h).padStart(2, "0")}:30`);
    }
    return result;
  }, []);

  return (
    <View style={gs.timeGrid}>
      {hours.map((t) => {
        const isSel = t === selected;
        return (
          <TouchableOpacity
            key={t}
            style={[gs.timeGridCell, isSel && gs.timeGridCellSelected]}
            onPress={() => onSelect(t)}
            activeOpacity={0.6}
          >
            <Text style={[gs.timeGridText, isSel && gs.timeGridTextSelected]}>{t}</Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

// ─── VISUAL TIMELINE (draggable block) ──────────

function VisualTimeline({
  startMins,
  endMins,
  onChangeRange,
}: {
  startMins: number;
  endMins: number;
  onChangeRange: (start: number, end: number) => void;
}) {
  const startY = useRef(minutesToY(startMins));
  const endY = useRef(minutesToY(endMins));

  // Block drag (move both handles)
  const blockOffset = useRef(0);
  const blockPan = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderGrant: (_, gs) => {
          blockOffset.current = minutesToY(startMins);
        },
        onPanResponderMove: (_, gs) => {
          const duration = endMins - startMins;
          const newStartY = Math.max(0, Math.min(blockOffset.current + gs.dy, TIMELINE_TOTAL_H - minutesToY(duration)));
          const newStart = yToMinutes(newStartY);
          const newEnd = newStart + duration;
          if (newStart >= TIMELINE_HOUR_START * 60 && newEnd <= (TIMELINE_HOUR_END + 1) * 60) {
            onChangeRange(newStart, newEnd);
          }
        },
        onPanResponderRelease: () => {},
      }),
    [startMins, endMins, onChangeRange],
  );

  // Top handle (change start)
  const topPan = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderGrant: () => {
          startY.current = minutesToY(startMins);
        },
        onPanResponderMove: (_, gs) => {
          const newY = startY.current + gs.dy;
          const newStart = yToMinutes(Math.max(0, newY));
          if (newStart < endMins - MIN_DURATION && newStart >= TIMELINE_HOUR_START * 60) {
            onChangeRange(newStart, endMins);
          }
        },
        onPanResponderRelease: () => {},
      }),
    [startMins, endMins, onChangeRange],
  );

  // Bottom handle (change end)
  const bottomPan = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderGrant: () => {
          endY.current = minutesToY(endMins);
        },
        onPanResponderMove: (_, gs) => {
          const newY = endY.current + gs.dy;
          const newEnd = yToMinutes(Math.max(0, newY));
          if (newEnd > startMins + MIN_DURATION && newEnd <= (TIMELINE_HOUR_END + 1) * 60) {
            onChangeRange(startMins, newEnd);
          }
        },
        onPanResponderRelease: () => {},
      }),
    [startMins, endMins, onChangeRange],
  );

  const blockTop = minutesToY(startMins);
  const blockHeight = minutesToY(endMins) - blockTop;

  // Current time indicator
  const now = new Date();
  const nowMins = now.getHours() * 60 + now.getMinutes();
  const showNowLine = nowMins >= TIMELINE_HOUR_START * 60 && nowMins <= (TIMELINE_HOUR_END + 1) * 60;
  const nowY = minutesToY(nowMins);

  return (
    <View style={gs.timelineContainer}>
      {/* Hour labels */}
      {Array.from({ length: TIMELINE_HOURS }, (_, i) => {
        const hour = TIMELINE_HOUR_START + i;
        return (
          <View key={hour} style={[gs.timelineRow, { height: TIMELINE_ROW_H }]}>
            <Text style={gs.timelineHourLabel}>{String(hour).padStart(2, "0")}</Text>
            <View style={gs.timelineHourLine} />
            {/* Half-hour line */}
            <View style={[gs.timelineHalfLine, { top: TIMELINE_ROW_H / 2 }]} />
          </View>
        );
      })}

      {/* Time block (draggable) */}
      <View
        style={[gs.timeBlock, { top: blockTop, height: blockHeight }]}
        {...blockPan.panHandlers}
      >
        <Text style={gs.timeBlockLabel}>
          {minutesToTimeStr(startMins)} - {minutesToTimeStr(endMins)}
        </Text>
        <Text style={gs.timeBlockDuration}>{formatDuration(endMins - startMins)}</Text>
      </View>

      {/* Top handle */}
      <View
        style={[gs.handle, gs.handleTop, { top: blockTop - HANDLE_SIZE / 2 }]}
        {...topPan.panHandlers}
      >
        <View style={gs.handleDot} />
      </View>

      {/* Bottom handle */}
      <View
        style={[gs.handle, gs.handleBottom, { top: blockTop + blockHeight - HANDLE_SIZE / 2 }]}
        {...bottomPan.panHandlers}
      >
        <View style={gs.handleDot} />
      </View>

      {/* Current time line */}
      {showNowLine && (
        <View style={[gs.nowLine, { top: nowY }]} pointerEvents="none">
          <View style={gs.nowDot} />
          <View style={gs.nowBar} />
        </View>
      )}
    </View>
  );
}

// ═════════════════════════════════════════════════
// ─── MAIN COMPONENT ─────────────────────────────
// ═════════════════════════════════════════════════

export default function DateTimePickerSheet({ value, onChange, onClose, onClear }: Props) {
  const todayStr = today();

  // Local state
  const initialDate = value.date ?? todayStr;
  const [selectedDate, setSelectedDate] = useState(initialDate);
  const [selectedTime, setSelectedTime] = useState<string | null>(value.time);
  const [showTimeGrid, setShowTimeGrid] = useState(false);
  const [duration, setDuration] = useState(value.durationMinutes ?? 60);
  const [isAllDay, setIsAllDay] = useState(!value.time);

  // Tab: "date" or "range"
  const [tab, setTab] = useState<"date" | "range">(
    value.durationMinutes && value.durationMinutes > 0 ? "range" : "date",
  );

  // Calendar month navigation
  const [calYear, calMonth] = parseMonthYear(selectedDate);
  const [viewYear, setViewYear] = useState(calYear);
  const [viewMonth, setViewMonth] = useState(calMonth);

  const days = useMemo(() => monthDays(viewYear, viewMonth), [viewYear, viewMonth]);

  const prevMonth = useCallback(() => {
    setViewMonth((m) => {
      if (m === 1) { setViewYear((y) => y - 1); return 12; }
      return m - 1;
    });
  }, []);
  const nextMonth = useCallback(() => {
    setViewMonth((m) => {
      if (m === 12) { setViewYear((y) => y + 1); return 1; }
      return m + 1;
    });
  }, []);

  // Time-range state (for "时间段" tab)
  const initialStartMins = selectedTime ? timeStrToMinutes(selectedTime) : 9 * 60;
  const [rangeStart, setRangeStart] = useState(initialStartMins);
  const [rangeEnd, setRangeEnd] = useState(initialStartMins + duration);

  const handleRangeChange = useCallback((start: number, end: number) => {
    setRangeStart(start);
    setRangeEnd(end);
    setSelectedTime(minutesToTimeStr(start));
    setDuration(end - start);
    setIsAllDay(false);
  }, []);

  // Confirm
  const handleConfirm = useCallback(() => {
    if (tab === "range" && !isAllDay) {
      onChange({
        date: selectedDate,
        time: minutesToTimeStr(rangeStart),
        durationMinutes: rangeEnd - rangeStart,
      });
    } else if (isAllDay) {
      onChange({
        date: selectedDate,
        time: null,
        durationMinutes: null,
      });
    } else {
      onChange({
        date: selectedDate,
        time: selectedTime,
        durationMinutes: duration > 0 ? duration : null,
      });
    }
    onClose();
  }, [tab, isAllDay, selectedDate, selectedTime, rangeStart, rangeEnd, duration, onChange, onClose]);

  // Select time from grid
  const handleTimeSelect = useCallback((t: string) => {
    setSelectedTime(t);
    setShowTimeGrid(false);
    setIsAllDay(false);
    // Update range too
    const mins = timeStrToMinutes(t);
    setRangeStart(mins);
    setRangeEnd(mins + duration);
  }, [duration]);

  // ═════ RENDER ═════

  return (
    <View style={s.overlay}>
      <Pressable style={s.backdrop} onPress={onClose} />
      <Animated.View style={s.sheet}>
        {/* Top bar: close / tabs / confirm */}
        <View style={s.topBar}>
          <TouchableOpacity onPress={onClose} hitSlop={12}>
            <X size={22} color={colors.text} />
          </TouchableOpacity>
          <View style={s.tabRow}>
            <TouchableOpacity
              style={[s.tabButton, tab === "date" && s.tabButtonActive]}
              onPress={() => setTab("date")}
            >
              <Text style={[s.tabLabel, tab === "date" && s.tabLabelActive]}>日期</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[s.tabButton, tab === "range" && s.tabButtonActive]}
              onPress={() => setTab("range")}
            >
              <Text style={[s.tabLabel, tab === "range" && s.tabLabelActive]}>时间段</Text>
            </TouchableOpacity>
          </View>
          <TouchableOpacity onPress={handleConfirm} hitSlop={12}>
            <Check size={22} color={colors.brand} />
          </TouchableOpacity>
        </View>

        {/* ═══════ DATE TAB ═══════ */}
        {tab === "date" && (
          <View style={s.tabContent}>
            {/* Month navigation */}
            <View style={s.monthNav}>
              <Text style={s.monthTitle}>{viewMonth}月</Text>
              {viewYear !== new Date().getFullYear() && (
                <Text style={s.yearLabel}>{viewYear}年</Text>
              )}
              <View style={s.monthNavRight}>
                <TouchableOpacity onPress={prevMonth} hitSlop={10}>
                  <ChevronLeft size={20} color={colors.textSecondary} />
                </TouchableOpacity>
                <TouchableOpacity onPress={nextMonth} hitSlop={10}>
                  <ChevronRight size={20} color={colors.textSecondary} />
                </TouchableOpacity>
              </View>
            </View>

            {/* Weekday header */}
            <View style={s.weekRow}>
              {WEEKDAY_LABELS.map((label) => (
                <Text key={label} style={s.weekLabel}>{label}</Text>
              ))}
            </View>

            {/* Days grid */}
            <View style={s.daysGrid}>
              {days.map((cell, idx) => {
                const isTd = isToday(cell.dateStr);
                const isSel = isSameDay(cell.dateStr, selectedDate);
                return (
                  <TouchableOpacity
                    key={idx}
                    style={s.dayCell}
                    onPress={() => setSelectedDate(cell.dateStr)}
                    activeOpacity={0.6}
                  >
                    <View style={[s.dayCircle, isSel && s.dayCircleSel, isTd && !isSel && s.dayCircleToday]}>
                      <Text
                        style={[
                          s.dayText,
                          !cell.isCurrentMonth && s.dayTextOther,
                          isSel && s.dayTextSel,
                          isTd && !isSel && s.dayTextToday,
                        ]}
                      >
                        {cell.day}
                      </Text>
                    </View>
                  </TouchableOpacity>
                );
              })}
            </View>

            {/* Options: time, reminder */}
            <View style={s.optionsSection}>
              {/* Time row */}
              <TouchableOpacity
                style={s.optionRow}
                onPress={() => setShowTimeGrid((v) => !v)}
                activeOpacity={0.6}
              >
                <Clock size={18} color={colors.textSecondary} />
                <Text style={s.optionLabel}>时间</Text>
                {selectedTime && !isAllDay ? (
                  <View style={s.optionValueRow}>
                    <Text style={s.optionValueBlue}>{selectedTime}</Text>
                    <TouchableOpacity
                      hitSlop={8}
                      onPress={() => { setSelectedTime(null); setIsAllDay(true); setShowTimeGrid(false); }}
                    >
                      <X size={14} color={colors.textTertiary} />
                    </TouchableOpacity>
                  </View>
                ) : (
                  <Text style={s.optionValueGray}>无</Text>
                )}
              </TouchableOpacity>

              {/* Inline time grid */}
              {showTimeGrid && (
                <TimeGrid selected={selectedTime} onSelect={handleTimeSelect} />
              )}

              {/* Reminder row (placeholder) */}
              <View style={s.optionRow}>
                <Bell size={18} color={colors.textSecondary} />
                <Text style={s.optionLabel}>提醒</Text>
                <Text style={s.optionValueGray}>准时</Text>
              </View>

              {/* Repeat row (placeholder) */}
              <View style={s.optionRow}>
                <Repeat size={18} color={colors.textSecondary} />
                <Text style={s.optionLabel}>重复</Text>
                <Text style={s.optionValueGray}>无</Text>
              </View>
            </View>
          </View>
        )}

        {/* ═══════ TIME RANGE TAB ═══════ */}
        {tab === "range" && (
          <View style={s.tabContent}>
            {/* Summary cards: date + time range */}
            <View style={s.rangeSummary}>
              <View style={s.rangeSummaryCard}>
                <Text style={s.rangeSummaryLabel}>日期</Text>
                <Text style={s.rangeSummaryValue}>
                  {formatMonthDay(selectedDate)}, {weekdayLabel(selectedDate)}
                </Text>
                {isToday(selectedDate) && <Text style={s.rangeSummaryHint}>今天</Text>}
              </View>
              <View style={s.rangeSummaryCard}>
                <Text style={s.rangeSummaryLabel}>时间</Text>
                {isAllDay ? (
                  <Text style={s.rangeSummaryValue}>全天</Text>
                ) : (
                  <>
                    <Text style={s.rangeSummaryValue}>
                      {minutesToTimeStr(rangeStart)} - {minutesToTimeStr(rangeEnd)}
                    </Text>
                    <Text style={s.rangeSummaryHint}>持续时间: {formatDuration(rangeEnd - rangeStart)}</Text>
                  </>
                )}
              </View>
            </View>

            {/* All-day toggle */}
            <TouchableOpacity
              style={s.allDayRow}
              onPress={() => {
                const next = !isAllDay;
                setIsAllDay(next);
                if (!next && !selectedTime) {
                  setSelectedTime("09:00");
                  setRangeStart(9 * 60);
                  setRangeEnd(10 * 60);
                }
              }}
              activeOpacity={0.6}
            >
              <Text style={s.allDayLabel}>全天</Text>
              <View style={[s.toggle, isAllDay && s.toggleOn]}>
                <View style={[s.toggleKnob, isAllDay && s.toggleKnobOn]} />
              </View>
            </TouchableOpacity>

            {/* Visual timeline */}
            {!isAllDay && (
              <View style={s.timelineScroll}>
                <VisualTimeline
                  startMins={rangeStart}
                  endMins={rangeEnd}
                  onChangeRange={handleRangeChange}
                />
              </View>
            )}

            {/* Reminder / repeat placeholders */}
            <View style={s.optionsSection}>
              <View style={s.optionRow}>
                <Bell size={18} color={colors.textSecondary} />
                <Text style={s.optionLabel}>提醒</Text>
                <Text style={s.optionValueGray}>准时</Text>
              </View>
              <View style={s.optionRow}>
                <Repeat size={18} color={colors.textSecondary} />
                <Text style={s.optionLabel}>重复</Text>
                <Text style={s.optionValueGray}>无</Text>
              </View>
            </View>
          </View>
        )}

        {/* Clear button */}
        {onClear && (
          <TouchableOpacity style={s.clearButton} onPress={() => { onClear(); onClose(); }}>
            <Text style={s.clearButtonText}>清除</Text>
          </TouchableOpacity>
        )}
      </Animated.View>
    </View>
  );
}

// ═════════════════════════════════════════════════
// ─── STYLES ─────────────────────────────────────
// ═════════════════════════════════════════════════

const s = StyleSheet.create({
  overlay: {
    ...StyleSheet.absoluteFillObject,
    zIndex: 100,
    justifyContent: "flex-end",
  },
  backdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: "rgba(0,0,0,0.45)",
  },
  sheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: borderRadius.lg,
    borderTopRightRadius: borderRadius.lg,
    maxHeight: "88%",
    ...shadow.elevated,
  },

  // Top bar
  topBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.lg,
    paddingBottom: spacing.sm,
  },
  tabRow: {
    flexDirection: "row",
    gap: spacing.xl,
  },
  tabButton: {
    paddingBottom: spacing.sm,
    borderBottomWidth: 2,
    borderBottomColor: "transparent",
  },
  tabButtonActive: {
    borderBottomColor: colors.brand,
  },
  tabLabel: {
    fontSize: fontSize.lg,
    fontWeight: "500",
    color: colors.textTertiary,
  },
  tabLabelActive: {
    color: colors.text,
    fontWeight: "700",
  },

  // Tab content
  tabContent: {
    paddingHorizontal: spacing.lg,
    paddingBottom: Platform.OS === "ios" ? 34 : spacing.lg,
  },

  // Month nav
  monthNav: {
    flexDirection: "row",
    alignItems: "center",
    marginTop: spacing.md,
    marginBottom: spacing.sm,
    gap: spacing.sm,
  },
  monthTitle: {
    fontSize: fontSize.xl,
    fontWeight: "700",
    color: colors.text,
  },
  yearLabel: {
    fontSize: fontSize.md,
    color: colors.textSecondary,
  },
  monthNavRight: {
    marginLeft: "auto",
    flexDirection: "row",
    gap: spacing.md,
  },

  // Week labels
  weekRow: {
    flexDirection: "row",
    marginBottom: spacing.xs,
  },
  weekLabel: {
    flex: 1,
    textAlign: "center",
    fontSize: fontSize.xs,
    color: colors.textTertiary,
    fontWeight: "600",
  },

  // Days grid
  daysGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
  },
  dayCell: {
    width: `${100 / 7}%` as any,
    alignItems: "center",
    paddingVertical: spacing.xs + 2,
  },
  dayCircle: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
  },
  dayCircleSel: {
    backgroundColor: colors.brand,
  },
  dayCircleToday: {
    backgroundColor: colors.brandBg2,
  },
  dayText: {
    fontSize: fontSize.md,
    color: colors.text,
  },
  dayTextOther: {
    color: colors.textTertiary,
  },
  dayTextSel: {
    color: colors.textOnBrand,
    fontWeight: "700",
  },
  dayTextToday: {
    color: colors.brand,
    fontWeight: "700",
  },

  // Options
  optionsSection: {
    marginTop: spacing.md,
    backgroundColor: colors.surfaceSecondary,
    borderRadius: borderRadius.md,
    overflow: "hidden",
  },
  optionRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md + 2,
    gap: spacing.sm,
  },
  optionLabel: {
    flex: 1,
    fontSize: fontSize.md,
    color: colors.text,
  },
  optionValueBlue: {
    fontSize: fontSize.md,
    color: colors.brand,
    fontWeight: "600",
  },
  optionValueGray: {
    fontSize: fontSize.md,
    color: colors.textTertiary,
  },
  optionValueRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
  },

  // Range summary
  rangeSummary: {
    flexDirection: "row",
    gap: spacing.md,
    marginTop: spacing.md,
  },
  rangeSummaryCard: {
    flex: 1,
    backgroundColor: colors.surfaceSecondary,
    borderRadius: borderRadius.md,
    padding: spacing.md,
  },
  rangeSummaryLabel: {
    fontSize: fontSize.xs,
    color: colors.textTertiary,
    marginBottom: 4,
  },
  rangeSummaryValue: {
    fontSize: fontSize.lg,
    fontWeight: "600",
    color: colors.brand,
  },
  rangeSummaryHint: {
    fontSize: fontSize.xs,
    color: colors.textTertiary,
    marginTop: 2,
  },

  // All-day toggle
  allDayRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.sm,
    marginTop: spacing.sm,
  },
  allDayLabel: {
    fontSize: fontSize.md,
    fontWeight: "500",
    color: colors.text,
  },
  toggle: {
    width: 48,
    height: 28,
    borderRadius: 14,
    backgroundColor: "#E5E7EB",
    justifyContent: "center",
    paddingHorizontal: 2,
  },
  toggleOn: {
    backgroundColor: colors.brand,
  },
  toggleKnob: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: colors.surface,
    ...shadow.card,
  },
  toggleKnobOn: {
    alignSelf: "flex-end",
  },

  // Timeline scroll
  timelineScroll: {
    height: 240,
    overflow: "hidden",
    marginTop: spacing.sm,
  },

  // Clear button
  clearButton: {
    alignItems: "center",
    paddingVertical: spacing.md,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.borderLight,
    marginBottom: Platform.OS === "ios" ? 34 : spacing.md,
  },
  clearButtonText: {
    fontSize: fontSize.md,
    color: "#EF4444",
    fontWeight: "600",
  },
});

// ─── Timeline sub-styles ────────────────────────

const gs = StyleSheet.create({
  // Time picker grid
  timeGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.sm,
    gap: spacing.xs,
    maxHeight: 180,
  },
  timeGridCell: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: borderRadius.sm,
    backgroundColor: colors.surface,
  },
  timeGridCellSelected: {
    backgroundColor: colors.brand,
  },
  timeGridText: {
    fontSize: fontSize.sm,
    color: colors.text,
  },
  timeGridTextSelected: {
    color: colors.textOnBrand,
    fontWeight: "700",
  },

  // Visual timeline
  timelineContainer: {
    position: "relative",
    height: TIMELINE_TOTAL_H,
  },
  timelineRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    position: "relative",
  },
  timelineHourLabel: {
    width: 32,
    fontSize: fontSize.xs,
    color: colors.textTertiary,
    textAlign: "right",
    marginRight: spacing.sm,
    paddingTop: 1,
  },
  timelineHourLine: {
    flex: 1,
    height: StyleSheet.hairlineWidth,
    backgroundColor: colors.borderLight,
    marginTop: 8,
  },
  timelineHalfLine: {
    position: "absolute",
    left: 40,
    right: 0,
    height: StyleSheet.hairlineWidth,
    backgroundColor: colors.borderLight,
    opacity: 0.5,
  },

  // Time block
  timeBlock: {
    position: "absolute",
    left: 42,
    right: 8,
    backgroundColor: "rgba(37,99,235,0.7)",
    borderRadius: borderRadius.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    justifyContent: "center",
    zIndex: 10,
  },
  timeBlockLabel: {
    fontSize: fontSize.sm,
    fontWeight: "700",
    color: colors.textOnBrand,
  },
  timeBlockDuration: {
    fontSize: fontSize.xs,
    color: "rgba(255,255,255,0.8)",
    marginTop: 2,
  },

  // Handles
  handle: {
    position: "absolute",
    width: HANDLE_SIZE,
    height: HANDLE_SIZE,
    borderRadius: HANDLE_SIZE / 2,
    backgroundColor: colors.surface,
    borderWidth: 2,
    borderColor: colors.brand,
    alignItems: "center",
    justifyContent: "center",
    zIndex: 20,
    left: SCREEN_WIDTH / 2 - HANDLE_SIZE / 2 - spacing.lg,
  },
  handleTop: {},
  handleBottom: {},
  handleDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: colors.brand,
  },

  // Current time line
  nowLine: {
    position: "absolute",
    left: 32,
    right: 0,
    flexDirection: "row",
    alignItems: "center",
    zIndex: 5,
  },
  nowDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: "#EF4444",
  },
  nowBar: {
    flex: 1,
    height: 1.5,
    backgroundColor: "#EF4444",
  },
});
