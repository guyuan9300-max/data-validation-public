import { useEffect, useState, useCallback } from "react";
import {
  ActivityIndicator,
  Animated,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  ScrollView,
} from "react-native";
import DateTimePickerSheet from "./DateTimePickerSheet";
import type { DateTimeValue } from "./DateTimePickerSheet";
import {
  ChevronLeft,
  MoreHorizontal,
  Check,
  CalendarDays,
  Flag,
  Tag,
  Users,
  Link2,
  Mic,
  PlayCircle,
  FileText,
  ArrowUpCircle,
  Sparkles,
  ClipboardList,
  CheckCircle2,
  AlertTriangle,
} from "lucide-react-native";
import { useAppChromeInsets } from "../lib/app-chrome";
import { colors, fontSize, spacing, borderRadius } from "../lib/theme";
import { fetchTaskActivities } from "../lib/api";
import type { TaskRecord, TaskActivityRecord } from "../lib/types";

// ─── Types ─────────────────────────────────

interface Props {
  task: TaskRecord;
  onClose: () => void;
  onStartReview: (task: TaskRecord) => void;
  onRecord: () => void;
  onUpdate?: (taskId: string, updates: Record<string, unknown>) => void;
}

type AttachmentProcessingStatus = "uploading" | "transcribing" | "summarizing" | "completed";

// ─── Helpers ────────────────────────────────

function formatDueDate(dateStr: string | null | undefined): string {
  if (!dateStr) return "未设定";
  const d = new Date(dateStr);
  const m = d.getMonth() + 1;
  const day = d.getDate();
  const hasTime = dateStr.includes("T");
  if (!hasTime) return `${m}月${day}日`;
  const h = String(d.getHours()).padStart(2, "0");
  const min = String(d.getMinutes()).padStart(2, "0");
  return `${m}月${day}日 ${h}:${min}`;
}

function getOverdueDays(dateStr: string | null | undefined): number {
  if (!dateStr) return 0;
  const due = new Date(dateStr);
  const now = new Date();
  now.setHours(0, 0, 0, 0);
  due.setHours(0, 0, 0, 0);
  if (due >= now) return 0;
  return Math.ceil((now.getTime() - due.getTime()) / (1000 * 60 * 60 * 24));
}

function getInitial(name: string): string {
  if (!name) return "?";
  return name.charAt(name.length - 1);
}

function formatActivityTime(iso: string | undefined): string {
  if (!iso) return "";
  try {
    const d = new Date(iso);
    return `${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  } catch {
    return "";
  }
}

function activityLabel(eventType: string, payload?: Record<string, unknown>): string {
  switch (eventType) {
    case "attachment_transcribed": return "录音转写完成";
    case "attachment_added": return `上传附件${payload?.attachmentTitle ? `「${payload.attachmentTitle}」` : ""}`;
    case "task_completed_with_review": return "完成复盘";
    case "task_created": return "创建任务";
    case "updated": {
      if (payload?.eventLineId) return "关联事件线";
      if (payload?.clientId) return "关联客户";
      return "更新任务";
    }
    case "status_changed": return "状态变更";
    default: return eventType;
  }
}

function formatDuration(seconds: number): string {
  const m = String(Math.floor(seconds / 60)).padStart(2, "0");
  const s = String(seconds % 60).padStart(2, "0");
  return `${m}:${s}`;
}

// ─── Component ──────────────────────────────

export default function TaskDetail({ task, onClose, onStartReview, onRecord, onUpdate }: Props) {
  const chrome = useAppChromeInsets();
  const isDone = task.progressStatus === "done";
  const overdueDays = getOverdueDays(task.dueDate);
  const isOverdue = overdueDays > 0 && !isDone;
  const isReviewed = Boolean(task.completionNote);

  const [activities, setActivities] = useState<readonly TaskActivityRecord[]>([]);
  const [activitiesLoading, setActivitiesLoading] = useState(true);
  const [showDatePicker, setShowDatePicker] = useState(false);

  // Local processing status for newly recorded attachments
  const [processingAttachments, setProcessingAttachments] = useState<Map<string, AttachmentProcessingStatus>>(new Map());

  useEffect(() => {
    let cancelled = false;
    setActivitiesLoading(true);
    fetchTaskActivities(task.id)
      .then((data) => { if (!cancelled) setActivities(data); })
      .catch(() => {})
      .finally(() => { if (!cancelled) setActivitiesLoading(false); });
    return () => { cancelled = true; };
  }, [task.id]);

  const collaborators = task.collaborators ?? [];
  const attachments = task.attachments ?? [];

  return (
    <View style={s.overlay}>
      {/* Header */}
      <View style={[s.header, { paddingTop: chrome.headerTopPadding }]}>
        <TouchableOpacity onPress={onClose} style={s.headerBtn}>
          <ChevronLeft size={26} strokeWidth={2} color="#1F2937" />
        </TouchableOpacity>
        <TouchableOpacity style={s.headerBtn}>
          <MoreHorizontal size={24} color="#A8B0BF" />
        </TouchableOpacity>
      </View>

      {/* Scrollable content */}
      <ScrollView
        style={s.body}
        contentContainerStyle={[s.bodyContent, { paddingBottom: chrome.overlayBottomPadding + 100 }]}
        showsVerticalScrollIndicator={false}
      >
        {/* Title with checkbox */}
        <View style={s.titleRow}>
          <View style={[
            s.checkbox,
            isDone && s.checkboxDone,
            isOverdue && !isDone && s.checkboxOverdue,
          ]}>
            {isDone && <Check size={16} strokeWidth={3} color="#FFFFFF" />}
          </View>
          <Text style={[s.title, isDone && s.titleDone]} numberOfLines={3}>
            {task.title}
          </Text>
        </View>

        {/* Meta info */}
        <View style={s.metaArea}>
          {/* Row 1: Tags */}
          <View style={s.metaRow}>
            {isReviewed && (
              <View style={s.reviewedBadge}>
                <Sparkles size={12} color="#FFFFFF" />
                <Text style={s.reviewedBadgeText}>已复盘</Text>
              </View>
            )}
            {isOverdue && (
              <TouchableOpacity style={s.metaItem} onPress={() => setShowDatePicker(true)} activeOpacity={0.6}>
                <CalendarDays size={16} color="#EF4444" />
                <Text style={s.metaTextRed}>已逾期 {overdueDays} 天 ({formatDueDate(task.dueDate)})</Text>
              </TouchableOpacity>
            )}
            {!isOverdue && (
              <TouchableOpacity style={s.metaItem} onPress={() => setShowDatePicker(true)} activeOpacity={0.6}>
                <CalendarDays size={16} color={isDone ? "#A8B0BF" : "#2563EB"} />
                <Text style={[s.metaText, isDone && s.metaTextDone]}>{formatDueDate(task.dueDate)}</Text>
              </TouchableOpacity>
            )}
            {task.priority === "high" && (
              <View style={s.metaItem}>
                <Flag size={16} color={isDone ? "#A8B0BF" : "#F97316"} />
                <Text style={[s.metaTextOrange, isDone && s.metaTextDone]}>高优</Text>
              </View>
            )}
            {task.businessCategory && (
              <View style={s.metaItem}>
                <Tag size={16} color={isDone ? "#A8B0BF" : "#6B7280"} />
                <Text style={[s.metaTextGray, isDone && s.metaTextDone]}>{task.businessCategory}</Text>
              </View>
            )}
          </View>

          {/* Row 2: Collaborators */}
          {collaborators.length > 0 && (
            <View style={s.metaRow}>
              <Users size={14} color="#A8B0BF" />
              {collaborators.map((c) => (
                <View key={c.userId} style={s.collaboratorChip}>
                  <View style={[s.avatar, c.isOwner ? s.avatarOwner : s.avatarCollab]}>
                    <Text style={s.avatarText}>{getInitial(c.fullName)}</Text>
                  </View>
                  <Text style={[s.collaboratorName, isDone && s.metaTextDone]}>{c.fullName}</Text>
                  {c.isOwner && <Text style={s.ownerLabel}>负责</Text>}
                </View>
              ))}
            </View>
          )}

          {/* Row 3: Related objects */}
          {(task.clientName || task.eventLineName) && (
            <View style={s.metaRow}>
              {task.clientName && (
                <View style={s.relatedItem}>
                  <Link2 size={14} color="#A8B0BF" />
                  <Text style={s.relatedText}>{task.clientName}</Text>
                </View>
              )}
              {task.eventLineName && (
                <View style={s.relatedItem}>
                  <Link2 size={14} color="#A8B0BF" />
                  <Text style={s.relatedText}>「{task.eventLineName}」</Text>
                </View>
              )}
            </View>
          )}
        </View>

        {/* Divider */}
        <View style={s.divider} />

        {/* Description */}
        <View style={s.descriptionArea}>
          {task.description ? (
            <Text selectable style={[s.descriptionText, isDone && s.descriptionTextDone]}>
              {task.description}
            </Text>
          ) : (
            <Text style={s.descriptionPlaceholder}>暂无说明</Text>
          )}
        </View>

        {/* Blocker warning */}
        {task.currentBlocker && !isDone && (
          <View style={s.blockerCard}>
            <AlertTriangle size={16} color="#F97316" />
            <View style={s.blockerContent}>
              <Text style={s.blockerLabel}>当前阻塞</Text>
              <Text selectable style={s.blockerText}>{task.currentBlocker}</Text>
            </View>
          </View>
        )}

        {/* Attachments */}
        {attachments.length > 0 && (
          <View style={s.attachmentSection}>
            {attachments.map((att) => {
              const localStatus = processingAttachments.get(att.id);
              const status: AttachmentProcessingStatus = localStatus ?? "completed";
              const isProcessing = status !== "completed";
              const isAudio = att.mimeType?.startsWith("audio/");

              return (
                <View key={att.id} style={[s.attachmentCard, isProcessing && s.attachmentCardProcessing]}>
                  {isProcessing && <View style={s.attachmentShimmer} />}
                  <View style={s.attachmentRow}>
                    {isProcessing ? (
                      status === "uploading" ? <ArrowUpCircle size={24} color="#3B82F6" /> :
                      status === "transcribing" ? <FileText size={24} color="#6366F1" /> :
                      <Sparkles size={24} color="#8B5CF6" />
                    ) : (
                      <PlayCircle size={24} color="#2563EB" />
                    )}
                    <View style={s.attachmentBody}>
                      <View style={s.attachmentHeader}>
                        <Text style={s.attachmentTitle} numberOfLines={1}>{att.title || "附件"}</Text>
                        {!isProcessing && att.durationSeconds != null && (
                          <Text style={s.attachmentDuration}>{formatDuration(att.durationSeconds)}</Text>
                        )}
                      </View>
                      {isProcessing ? (
                        <Text style={s.attachmentStatusText}>
                          {status === "uploading" ? "上传中..." : status === "transcribing" ? "转写中..." : "AI 整理中..."}
                        </Text>
                      ) : att.summary ? (
                        <Text selectable style={s.attachmentSummary} numberOfLines={6}>{att.summary}</Text>
                      ) : null}
                    </View>
                  </View>
                </View>
              );
            })}
          </View>
        )}

        {/* Completion note */}
        {task.completionNote && (
          <View style={s.completionCard}>
            <CheckCircle2 size={16} color="#10B981" />
            <Text selectable style={s.completionText}>{task.completionNote}</Text>
          </View>
        )}

        {/* Activity timeline */}
        <View style={s.activitySection}>
          <Text style={s.sectionLabel}>活动记录</Text>
          {activitiesLoading ? (
            <ActivityIndicator size="small" color={colors.brand} style={{ marginTop: 8 }} />
          ) : activities.length > 0 ? (
            activities.slice(0, 8).map((a, idx) => (
              <View key={a.id} style={s.activityRow}>
                <View style={s.timelineDot} />
                {idx < Math.min(activities.length, 8) - 1 && <View style={s.timelineLine} />}
                <View style={s.activityContent}>
                  <Text style={s.activityTime}>{formatActivityTime(a.createdAt)}</Text>
                  <Text style={s.activityLabel}>{activityLabel(a.eventType, a.payload as Record<string, unknown>)}</Text>
                  {a.actorName && <Text style={s.activityActor}>{a.actorName}</Text>}
                </View>
              </View>
            ))
          ) : (
            <Text style={s.emptyText}>暂无活动记录</Text>
          )}
        </View>

        {/* Bottom info */}
        <View style={s.bottomInfo}>
          <Text style={s.bottomInfoText}>
            {[task.clientName, task.listName, task.createdAt ? `创建于 ${formatActivityTime(task.createdAt)}` : ""].filter(Boolean).join(" · ")}
          </Text>
        </View>
      </ScrollView>

      {/* Fixed bottom bar */}
      <View style={[s.bottomBar, { paddingBottom: chrome.overlayBottomPadding }]}>
        <TouchableOpacity style={s.micButton} onPress={onRecord}>
          <Mic size={22} strokeWidth={2} color="#2563EB" />
        </TouchableOpacity>
        <TouchableOpacity
          style={[s.reviewButton, isReviewed && s.reviewButtonDone]}
          onPress={() => onStartReview(task)}
        >
          {isReviewed ? (
            <CheckCircle2 size={18} strokeWidth={2} color="#FFFFFF" />
          ) : (
            <ClipboardList size={18} strokeWidth={2} color="#FFFFFF" />
          )}
          <Text style={s.reviewButtonText}>
            {isReviewed ? "已复盘" : isDone ? "查看复盘" : "开始复盘"}
          </Text>
        </TouchableOpacity>
      </View>

      {/* Date/Time picker sheet */}
      {showDatePicker && (
        <DateTimePickerSheet
          value={{
            date: task.dueDate ? task.dueDate.split("T")[0] : null,
            time: task.dueDate?.includes("T") ? task.dueDate.split("T")[1] : null,
            durationMinutes: task.durationMinutes ?? null,
          }}
          onChange={(v) => {
            if (!onUpdate) return;
            let dueDate: string | null = null;
            if (v.date) {
              dueDate = v.time ? `${v.date}T${v.time}` : v.date;
            }
            onUpdate(task.id, {
              dueDate,
              ...(v.durationMinutes != null ? { durationMinutes: v.durationMinutes } : {}),
            });
          }}
          onClose={() => setShowDatePicker(false)}
          onClear={() => {
            if (onUpdate) onUpdate(task.id, { dueDate: null });
          }}
        />
      )}
    </View>
  );
}

// ─── Styles ─────────────────────────────────

const s = StyleSheet.create({
  overlay: {
    position: "absolute", top: 0, left: 0, right: 0, bottom: 0,
    backgroundColor: "#FFFFFF", zIndex: 50,
  },
  header: {
    flexDirection: "row", alignItems: "center", justifyContent: "space-between",
    paddingHorizontal: 16, paddingBottom: 12,
  },
  headerBtn: { padding: 8 },

  body: { flex: 1 },
  bodyContent: { paddingHorizontal: 24, paddingTop: 8 },

  // Title
  titleRow: { flexDirection: "row", alignItems: "flex-start", gap: 14 },
  checkbox: {
    width: 24, height: 24, borderRadius: 6, borderWidth: 2,
    borderColor: "#D1D5DB", alignItems: "center", justifyContent: "center", marginTop: 4,
  },
  checkboxDone: { backgroundColor: "#2563EB", borderColor: "#2563EB" },
  checkboxOverdue: { borderColor: "#EF4444", backgroundColor: "#FEF2F2" },
  title: { flex: 1, fontSize: 22, fontWeight: "600", color: "#1F2937", lineHeight: 32 },
  titleDone: { color: "#A8B0BF", textDecorationLine: "line-through" },

  // Meta
  metaArea: { paddingLeft: 38, marginTop: 14, gap: 10 },
  metaRow: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 12 },
  metaItem: { flexDirection: "row", alignItems: "center", gap: 5 },
  metaText: { fontSize: 14, fontWeight: "500", color: "#2563EB" },
  metaTextRed: { fontSize: 14, fontWeight: "500", color: "#EF4444" },
  metaTextOrange: { fontSize: 14, fontWeight: "500", color: "#F97316" },
  metaTextGray: { fontSize: 14, fontWeight: "500", color: "#6B7280" },
  metaTextDone: { color: "#A8B0BF" },

  reviewedBadge: {
    flexDirection: "row", alignItems: "center", gap: 4,
    backgroundColor: "#F97316", paddingHorizontal: 8, paddingVertical: 3, borderRadius: 12,
  },
  reviewedBadgeText: { fontSize: 11, fontWeight: "700", color: "#FFFFFF" },

  // Collaborators
  collaboratorChip: { flexDirection: "row", alignItems: "center", gap: 5 },
  avatar: {
    width: 20, height: 20, borderRadius: 10,
    alignItems: "center", justifyContent: "center",
  },
  avatarOwner: { backgroundColor: "#3B82F6" },
  avatarCollab: { backgroundColor: "#10B981" },
  avatarText: { fontSize: 10, fontWeight: "600", color: "#FFFFFF" },
  collaboratorName: { fontSize: 13, fontWeight: "500", color: "#374151" },
  ownerLabel: { fontSize: 10, fontWeight: "600", color: "#3B82F6" },

  // Related
  relatedItem: { flexDirection: "row", alignItems: "center", gap: 4 },
  relatedText: {
    fontSize: 13, color: "#6B7280",
    borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: "#D1D5DB",
    paddingBottom: 1,
  },

  divider: { height: 1, backgroundColor: "#F3F4F6", marginVertical: 20, marginLeft: 38 },

  // Description
  descriptionArea: { paddingLeft: 38, marginBottom: 20 },
  descriptionText: { fontSize: 15, lineHeight: 26, color: "#374151" },
  descriptionTextDone: { color: "#A8B0BF" },
  descriptionPlaceholder: { fontSize: 15, color: "#D1D5DB", fontStyle: "italic" },

  // Blocker
  blockerCard: {
    flexDirection: "row", alignItems: "flex-start", gap: 10,
    marginLeft: 38, marginBottom: 20,
    backgroundColor: "#FFF7ED", borderLeftWidth: 3, borderLeftColor: "#F97316",
    borderRadius: 12, padding: 14,
  },
  blockerContent: { flex: 1 },
  blockerLabel: { fontSize: 11, fontWeight: "800", color: "#F97316", marginBottom: 4 },
  blockerText: { fontSize: 13, color: "#9A3412", lineHeight: 20 },

  // Attachments
  attachmentSection: { paddingLeft: 38, marginBottom: 20, gap: 10 },
  attachmentCard: {
    borderWidth: 1, borderColor: "#E5E7EB", borderRadius: 16,
    padding: 14, backgroundColor: "#FAFAFA", overflow: "hidden",
  },
  attachmentCardProcessing: { backgroundColor: "#EFF6FF", borderColor: "#DBEAFE" },
  attachmentShimmer: {
    position: "absolute", top: 0, left: 0, right: 0, height: 2,
    backgroundColor: "#93C5FD",
  },
  attachmentRow: { flexDirection: "row", alignItems: "flex-start", gap: 10 },
  attachmentBody: { flex: 1 },
  attachmentHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 6 },
  attachmentTitle: { fontSize: 14, fontWeight: "600", color: "#1F2937", flex: 1 },
  attachmentDuration: { fontSize: 12, color: "#A8B0BF", fontFamily: "monospace" },
  attachmentStatusText: { fontSize: 13, fontWeight: "500", color: "#6366F1" },
  attachmentSummary: { fontSize: 13, color: "#4B5563", lineHeight: 22 },

  // Completion note
  completionCard: {
    flexDirection: "row", alignItems: "flex-start", gap: 10,
    marginLeft: 38, marginBottom: 20,
    backgroundColor: "#ECFDF5", borderRadius: 12, padding: 14,
  },
  completionText: { flex: 1, fontSize: 13, color: "#065F46", lineHeight: 20 },

  // Activity timeline
  activitySection: { paddingLeft: 38, marginBottom: 20 },
  sectionLabel: { fontSize: 11, fontWeight: "800", color: "#A8B0BF", marginBottom: 12 },
  activityRow: { flexDirection: "row", alignItems: "flex-start", marginBottom: 16, position: "relative" },
  timelineDot: {
    width: 8, height: 8, borderRadius: 4, backgroundColor: "#2563EB",
    marginTop: 4, marginRight: 12, zIndex: 1,
  },
  timelineLine: {
    position: "absolute", left: 3.5, top: 14, bottom: -12,
    width: 1, backgroundColor: "#E5E7EB",
  },
  activityContent: { flex: 1, flexDirection: "row", flexWrap: "wrap", gap: 8 },
  activityTime: { fontSize: 11, color: "#A8B0BF", fontFamily: "monospace" },
  activityLabel: { fontSize: 12, color: "#374151", flex: 1 },
  activityActor: { fontSize: 12, color: "#A8B0BF" },
  emptyText: { fontSize: 12, color: "#A8B0BF" },

  // Bottom info
  bottomInfo: { paddingLeft: 38, marginBottom: 20 },
  bottomInfoText: { fontSize: 11, color: "#A8B0BF" },

  // Bottom bar
  bottomBar: {
    flexDirection: "row", gap: 12,
    paddingHorizontal: 24, paddingTop: 16,
    backgroundColor: "rgba(255,255,255,0.9)",
    borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: "#F3F4F6",
  },
  micButton: {
    width: 52, height: 52, borderRadius: 16,
    backgroundColor: "#F9FAFB", borderWidth: 1, borderColor: "#E5E7EB",
    alignItems: "center", justifyContent: "center",
  },
  reviewButton: {
    flex: 1, height: 52, borderRadius: 16,
    backgroundColor: "#2563EB",
    flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8,
  },
  reviewButtonDone: { backgroundColor: "#10B981" },
  reviewButtonText: { fontSize: 15, fontWeight: "600", color: "#FFFFFF", letterSpacing: 0.3 },
});
