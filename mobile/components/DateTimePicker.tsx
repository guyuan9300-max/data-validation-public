import { useCallback, useMemo, useState } from "react";
import {
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { Clock, AlarmClock, ChevronLeft, ChevronRight } from "lucide-react-native";

const WEEKDAYS = ["日", "一", "二", "三", "四", "五", "六"];
const HOURS = Array.from({ length: 24 }, (_, i) => String(i).padStart(2, "0"));
const MINUTES = ["00", "15", "30", "45"];

interface Props {
  visible: boolean;
  initialDate?: string; // YYYY-MM-DD
  initialTime?: string; // HH:MM
  initialEndDate?: string;
  initialEndTime?: string;
  onConfirm: (data: { date: string; time: string | null; endDate?: string; endTime?: string; allDay?: boolean; reminder?: string }) => void;
  onClear: () => void;
  onClose: () => void;
}

function getDaysInMonth(y: number, m: number) { return new Date(y, m + 1, 0).getDate(); }
function getFirstDay(y: number, m: number) { return new Date(y, m, 1).getDay(); }
function pad(n: number) { return String(n).padStart(2, "0"); }
function fmtDateKey(y: number, m: number, d: number) { return `${y}-${pad(m + 1)}-${pad(d)}`; }

export default function DateTimePicker({ visible, initialDate, initialTime, onConfirm, onClear, onClose }: Props) {
  const now = new Date();
  const [mode, setMode] = useState<"date" | "range">("date");

  // Date mode state
  const [year, setYear] = useState(initialDate ? parseInt(initialDate.slice(0, 4)) : now.getFullYear());
  const [month, setMonth] = useState(initialDate ? parseInt(initialDate.slice(5, 7)) - 1 : now.getMonth());
  const [selectedDate, setSelectedDate] = useState(initialDate ?? fmtDateKey(now.getFullYear(), now.getMonth(), now.getDate()));
  const [selectedHour, setSelectedHour] = useState(initialTime?.slice(0, 2) ?? pad(now.getHours()));
  const [selectedMinute, setSelectedMinute] = useState(initialTime?.slice(3, 5) ?? (now.getMinutes() < 30 ? "00" : "30"));
  const [hasTime, setHasTime] = useState(!!initialTime);
  const [showTimePicker, setShowTimePicker] = useState(false);

  // Range mode state
  const [startDate, setStartDate] = useState(initialDate ?? fmtDateKey(now.getFullYear(), now.getMonth(), now.getDate()));
  const [startTime, setStartTime] = useState(initialTime ?? `${pad(now.getHours())}:${now.getMinutes() < 30 ? "00" : "30"}`);
  const [endDate, setEndDate] = useState(initialDate ?? fmtDateKey(now.getFullYear(), now.getMonth(), now.getDate()));
  const [endTime, setEndTime] = useState(`${pad(Math.min(now.getHours() + 1, 23))}:${now.getMinutes() < 30 ? "00" : "30"}`);
  const [allDay, setAllDay] = useState(false);

  // Reminder
  const [reminder, setReminder] = useState<string | null>(null);
  const [showReminderPicker, setShowReminderPicker] = useState(false);
  const reminderOptions = ["准时", "5分钟前", "15分钟前", "30分钟前", "1小时前"];

  const todayKey = fmtDateKey(now.getFullYear(), now.getMonth(), now.getDate());

  // Calendar grid
  const calDays = useMemo(() => {
    const firstDay = getFirstDay(year, month);
    const daysInMonth = getDaysInMonth(year, month);
    const cells: (number | null)[] = [];
    for (let i = 0; i < firstDay; i++) cells.push(null);
    for (let d = 1; d <= daysInMonth; d++) cells.push(d);
    return cells;
  }, [year, month]);

  const goMonth = (delta: number) => {
    let m = month + delta;
    let y = year;
    if (m < 0) { m = 11; y--; }
    if (m > 11) { m = 0; y++; }
    setMonth(m); setYear(y);
  };

  const goToday = () => {
    setYear(now.getFullYear());
    setMonth(now.getMonth());
    setSelectedDate(todayKey);
  };

  const handleConfirm = () => {
    if (mode === "date") {
      onConfirm({
        date: selectedDate,
        time: hasTime ? `${selectedHour}:${selectedMinute}` : null,
        reminder: reminder ?? undefined,
      });
    } else {
      onConfirm({
        date: startDate,
        time: allDay ? null : startTime,
        endDate,
        endTime: allDay ? undefined : endTime,
        allDay,
        reminder: reminder ?? undefined,
      });
    }
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={s.overlay}>
        <View style={s.container}>
          {/* Mode tabs */}
          <View style={s.tabs}>
            <TouchableOpacity style={[s.tab, mode === "date" && s.tabActive]} onPress={() => setMode("date")}>
              <Text style={[s.tabText, mode === "date" && s.tabTextActive]}>日期</Text>
            </TouchableOpacity>
            <TouchableOpacity style={[s.tab, mode === "range" && s.tabActive]} onPress={() => setMode("range")}>
              <Text style={[s.tabText, mode === "range" && s.tabTextActive]}>时间段</Text>
            </TouchableOpacity>
          </View>

          {mode === "date" ? (
            <ScrollView style={s.body} showsVerticalScrollIndicator={false}>
              {/* Month nav */}
              <View style={s.monthNav}>
                <Text style={s.monthTitle}>{year}年{month + 1}月</Text>
                <View style={s.monthBtns}>
                  <TouchableOpacity onPress={() => goMonth(-1)} style={s.navBtn}><ChevronLeft size={18} color="#9CA3AF" /></TouchableOpacity>
                  <TouchableOpacity onPress={goToday} style={s.navBtnToday}><View style={s.todayDot} /></TouchableOpacity>
                  <TouchableOpacity onPress={() => goMonth(1)} style={s.navBtn}><ChevronRight size={18} color="#9CA3AF" /></TouchableOpacity>
                </View>
              </View>

              {/* Weekday headers */}
              <View style={s.weekRow}>
                {WEEKDAYS.map((w) => <View key={w} style={s.weekCell}><Text style={s.weekText}>{w}</Text></View>)}
              </View>

              {/* Calendar grid */}
              <View style={s.grid}>
                {calDays.map((day, idx) => {
                  if (day === null) return <View key={`e-${idx}`} style={s.dayCell} />;
                  const key = fmtDateKey(year, month, day);
                  const isSelected = key === selectedDate;
                  const isToday = key === todayKey;
                  return (
                    <TouchableOpacity key={key} style={s.dayCell} onPress={() => setSelectedDate(key)}>
                      <View style={[s.dayCircle, isSelected && s.dayCircleSelected, isToday && !isSelected && s.dayCircleToday]}>
                        <Text style={[s.dayText, isSelected && s.dayTextSelected, isToday && !isSelected && s.dayTextToday]}>{day}</Text>
                      </View>
                    </TouchableOpacity>
                  );
                })}
              </View>

              {/* Time row */}
              <TouchableOpacity style={s.optionRow} onPress={() => { setHasTime(!hasTime); if (!hasTime) setShowTimePicker(true); }}>
                <View style={s.optionLeft}><Clock size={18} color="#6B7280" /><Text style={s.optionLabel}>时间</Text></View>
                {hasTime ? (
                  <TouchableOpacity onPress={() => setShowTimePicker(true)}>
                    <Text style={s.optionValue}>{selectedHour}:{selectedMinute}</Text>
                  </TouchableOpacity>
                ) : (
                  <ChevronRight size={18} color="#D1D5DB" />
                )}
              </TouchableOpacity>

              {/* Time picker inline */}
              {hasTime && showTimePicker && (
                <View style={s.timePickerRow}>
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} style={s.timeScroll} contentContainerStyle={s.timeScrollContent}>
                    {HOURS.map((h) => (
                      <TouchableOpacity key={h} style={[s.timeChip, selectedHour === h && s.timeChipActive]} onPress={() => setSelectedHour(h)}>
                        <Text style={[s.timeChipText, selectedHour === h && s.timeChipTextActive]}>{h}</Text>
                      </TouchableOpacity>
                    ))}
                  </ScrollView>
                  <Text style={s.timeSep}>:</Text>
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} style={s.timeScroll} contentContainerStyle={s.timeScrollContent}>
                    {MINUTES.map((m) => (
                      <TouchableOpacity key={m} style={[s.timeChip, selectedMinute === m && s.timeChipActive]} onPress={() => setSelectedMinute(m)}>
                        <Text style={[s.timeChipText, selectedMinute === m && s.timeChipTextActive]}>{m}</Text>
                      </TouchableOpacity>
                    ))}
                  </ScrollView>
                </View>
              )}

              {/* Reminder row */}
              <TouchableOpacity style={s.optionRow} onPress={() => setShowReminderPicker(!showReminderPicker)}>
                <View style={s.optionLeft}><AlarmClock size={18} color="#6B7280" /><Text style={s.optionLabel}>提醒</Text></View>
                <Text style={s.optionValue}>{reminder ?? "无"}</Text>
              </TouchableOpacity>
              {showReminderPicker && (
                <View style={s.reminderList}>
                  {reminderOptions.map((opt) => (
                    <TouchableOpacity key={opt} style={[s.reminderItem, reminder === opt && s.reminderItemActive]} onPress={() => { setReminder(opt); setShowReminderPicker(false); }}>
                      <Text style={[s.reminderItemText, reminder === opt && s.reminderItemTextActive]}>{opt}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              )}
            </ScrollView>
          ) : (
            /* Range mode */
            <View style={s.body}>
              <View style={s.rangeRow}>
                <Text style={s.rangeLabel}>开始</Text>
                <View style={s.rangeValue}><Text style={s.rangeValueText}>{startDate.replace(/-/g, "/")}</Text></View>
                <View style={s.rangeValue}><Text style={s.rangeValueText}>{allDay ? "--:--" : startTime}</Text></View>
              </View>
              <View style={s.rangeRow}>
                <Text style={s.rangeLabel}>结束</Text>
                <View style={s.rangeValue}><Text style={s.rangeValueText}>{endDate.replace(/-/g, "/")}</Text></View>
                <View style={s.rangeValue}><Text style={s.rangeValueText}>{allDay ? "--:--" : endTime}</Text></View>
              </View>
              <View style={s.allDayRow}>
                <Text style={s.allDayLabel}>全天</Text>
                <TouchableOpacity style={[s.toggle, allDay && s.toggleOn]} onPress={() => setAllDay(!allDay)}>
                  <View style={[s.toggleKnob, allDay && s.toggleKnobOn]} />
                </TouchableOpacity>
              </View>

              {/* Reminder */}
              <TouchableOpacity style={[s.optionRow, { marginTop: 20 }]} onPress={() => setShowReminderPicker(!showReminderPicker)}>
                <View style={s.optionLeft}><AlarmClock size={18} color="#6B7280" /><Text style={s.optionLabel}>提醒</Text></View>
                <Text style={s.optionValue}>{reminder ?? "准时"}</Text>
              </TouchableOpacity>
              {showReminderPicker && (
                <View style={s.reminderList}>
                  {reminderOptions.map((opt) => (
                    <TouchableOpacity key={opt} style={[s.reminderItem, reminder === opt && s.reminderItemActive]} onPress={() => { setReminder(opt); setShowReminderPicker(false); }}>
                      <Text style={[s.reminderItemText, reminder === opt && s.reminderItemTextActive]}>{opt}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              )}
            </View>
          )}

          {/* Bottom buttons */}
          <View style={s.bottomBar}>
            <TouchableOpacity style={s.clearBtn} onPress={() => { onClear(); onClose(); }}>
              <Text style={s.clearBtnText}>清除</Text>
            </TouchableOpacity>
            <TouchableOpacity style={s.confirmBtn} onPress={handleConfirm}>
              <Text style={s.confirmBtnText}>确定</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: "rgba(0,0,0,0.5)", justifyContent: "flex-end" },
  container: { backgroundColor: "#1C1C2E", borderTopLeftRadius: 24, borderTopRightRadius: 24, maxHeight: "85%" },

  // Tabs
  tabs: { flexDirection: "row", marginHorizontal: 20, marginTop: 20, backgroundColor: "#2A2A3C", borderRadius: 12, overflow: "hidden" },
  tab: { flex: 1, paddingVertical: 10, alignItems: "center" },
  tabActive: { backgroundColor: "#3A3A4C" },
  tabText: { fontSize: 14, fontWeight: "600", color: "#6B7280" },
  tabTextActive: { color: "#FFFFFF" },

  body: { paddingHorizontal: 20, paddingTop: 16, paddingBottom: 8 },

  // Month nav
  monthNav: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 16 },
  monthTitle: { fontSize: 18, fontWeight: "700", color: "#FFFFFF" },
  monthBtns: { flexDirection: "row", alignItems: "center", gap: 12 },
  navBtn: { padding: 4 },
  navBtnToday: { padding: 4 },
  todayDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: "#FFFFFF", borderWidth: 1, borderColor: "#6B7280" },

  // Weekday
  weekRow: { flexDirection: "row", marginBottom: 8 },
  weekCell: { flex: 1, alignItems: "center" },
  weekText: { fontSize: 12, color: "#6B7280", fontWeight: "500" },

  // Grid
  grid: { flexDirection: "row", flexWrap: "wrap" },
  dayCell: { width: "14.28%", alignItems: "center", paddingVertical: 6 },
  dayCircle: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center" },
  dayCircleSelected: { backgroundColor: "#2563EB" },
  dayCircleToday: { borderWidth: 1, borderColor: "#2563EB" },
  dayText: { fontSize: 15, color: "#D1D5DB", fontWeight: "500" },
  dayTextSelected: { color: "#FFFFFF", fontWeight: "700" },
  dayTextToday: { color: "#2563EB", fontWeight: "700" },

  // Option row
  optionRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingVertical: 14, borderTopWidth: 1, borderTopColor: "#2A2A3C" },
  optionLeft: { flexDirection: "row", alignItems: "center", gap: 10 },
  optionLabel: { fontSize: 15, color: "#D1D5DB", fontWeight: "500" },
  optionValue: { fontSize: 14, color: "#2563EB", fontWeight: "600" },

  // Time picker
  timePickerRow: { flexDirection: "row", alignItems: "center", paddingBottom: 12, gap: 4 },
  timeScroll: { flex: 1 },
  timeScrollContent: { gap: 6, paddingHorizontal: 4 },
  timeChip: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 8, backgroundColor: "#2A2A3C" },
  timeChipActive: { backgroundColor: "#2563EB" },
  timeChipText: { fontSize: 14, color: "#9CA3AF", fontWeight: "500" },
  timeChipTextActive: { color: "#FFFFFF", fontWeight: "700" },
  timeSep: { fontSize: 18, color: "#6B7280", fontWeight: "700" },

  // Reminder
  reminderList: { flexDirection: "row", flexWrap: "wrap", gap: 8, paddingBottom: 12 },
  reminderItem: { paddingHorizontal: 14, paddingVertical: 7, borderRadius: 8, backgroundColor: "#2A2A3C" },
  reminderItemActive: { backgroundColor: "#2563EB" },
  reminderItemText: { fontSize: 13, color: "#9CA3AF", fontWeight: "500" },
  reminderItemTextActive: { color: "#FFFFFF", fontWeight: "700" },

  // Range mode
  rangeRow: { flexDirection: "row", alignItems: "center", gap: 12, marginBottom: 14 },
  rangeLabel: { fontSize: 15, fontWeight: "700", color: "#2563EB", width: 40 },
  rangeValue: { flex: 1, backgroundColor: "#2A2A3C", borderRadius: 10, paddingVertical: 10, paddingHorizontal: 14 },
  rangeValueText: { fontSize: 15, color: "#D1D5DB", fontWeight: "500" },
  allDayRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingVertical: 12 },
  allDayLabel: { fontSize: 15, color: "#D1D5DB", fontWeight: "500" },
  toggle: { width: 44, height: 24, borderRadius: 12, backgroundColor: "#3A3A4C", padding: 2, justifyContent: "center" },
  toggleOn: { backgroundColor: "#2563EB" },
  toggleKnob: { width: 20, height: 20, borderRadius: 10, backgroundColor: "#FFFFFF" },
  toggleKnobOn: { alignSelf: "flex-end" },

  // Bottom
  bottomBar: { flexDirection: "row", paddingHorizontal: 20, paddingVertical: 16, paddingBottom: 36, gap: 12 },
  clearBtn: { flex: 1, borderWidth: 1, borderColor: "#3A3A4C", borderRadius: 14, paddingVertical: 14, alignItems: "center" },
  clearBtnText: { fontSize: 16, fontWeight: "700", color: "#D1D5DB" },
  confirmBtn: { flex: 1, backgroundColor: "#2563EB", borderRadius: 14, paddingVertical: 14, alignItems: "center" },
  confirmBtnText: { fontSize: 16, fontWeight: "700", color: "#FFFFFF" },
});
