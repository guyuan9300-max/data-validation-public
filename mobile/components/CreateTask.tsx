import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Alert, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from "react-native";
import { useAppChromeInsets } from "../lib/app-chrome";
import { colors, fontSize, shadow } from "../lib/theme";
import { X, Mic, Sparkles, Briefcase, ListTodo, Calendar, Tag, User, ChevronRight, CheckCircle2, Plus } from "lucide-react-native";
import { useAuth } from "../lib/auth-context";
import * as api from "../lib/api";
import * as cache from "../lib/cache";
import type { ClientSummaryRecord, EventLineRecord, SmartTaskDraft, TaskListRecord, TaskRecord, TaskSettingsRecord } from "../lib/types";
import DateTimePickerSheet from "./DateTimePickerSheet";

interface Props {
  onClose: () => void;
  onCreated: () => void;
  preset?: { dueDate?: string; dueTime?: string };
  task?: TaskRecord | null;
  draft?: SmartTaskDraft | null;
}

interface ProjectOption {
  id: string;
  name: string;
  clientId: string | null;
  eventLineIds: string[];
}

function normalizeSearchText(value: string): string {
  return value
    .toLowerCase()
    .replace(/[\s·•,，。！？、:：;；"'“”‘’（）()【】[\]{}<>《》\-_/\\]+/g, "")
    .trim();
}

function splitSearchFragments(value: string): string[] {
  return value
    .split(/[\s·•,，。！？、:：;；"'“”‘’（）()【】[\]{}<>《》\-_/\\]+/g)
    .map((item) => item.trim())
    .filter((item) => item.length >= 2);
}

function deriveProjectLabel(eventLine: EventLineRecord): string {
  if (eventLine.primaryClientName?.trim()) {
    return eventLine.primaryClientName.trim();
  }
  const [firstSegment] = eventLine.name.split(/[·•|｜/]/);
  const compact = firstSegment?.trim() || eventLine.name.trim();
  const [firstWord] = compact.split(/\s+/);
  return firstWord?.trim() || compact;
}

function getProjectKey(eventLine: EventLineRecord): string {
  if (eventLine.primaryClientId) {
    return `client:${eventLine.primaryClientId}`;
  }
  const derived = normalizeSearchText(deriveProjectLabel(eventLine));
  return `event-line:${derived || eventLine.id}`;
}

function scoreEventLineMatch(searchKey: string, eventLine: EventLineRecord): number {
  if (!searchKey || searchKey.length < 2) {
    return 0;
  }

  const aliases = new Set<string>([
    eventLine.name,
    eventLine.primaryClientName ?? "",
    deriveProjectLabel(eventLine),
    ...splitSearchFragments(eventLine.name),
    ...splitSearchFragments(eventLine.primaryClientName ?? ""),
  ]);

  let bestScore = 0;
  for (const alias of aliases) {
    const normalized = normalizeSearchText(alias);
    if (normalized.length < 2) {
      continue;
    }

    if (searchKey === normalized) {
      bestScore = Math.max(bestScore, 320 + normalized.length);
      continue;
    }
    if (searchKey.includes(normalized)) {
      bestScore = Math.max(bestScore, 220 + normalized.length);
      continue;
    }
    if (normalized.includes(searchKey) && searchKey.length >= 3) {
      bestScore = Math.max(bestScore, 120 + searchKey.length);
    }
  }

  return bestScore;
}

export default function CreateTask({ onClose, onCreated, preset, task, draft }: Props) {
  const chrome = useAppChromeInsets();
  const { user } = useAuth();
  const activeDraft = !task ? draft ?? null : null;
  const [title, setTitle] = useState(task?.title ?? activeDraft?.title ?? "");
  const [description, setDescription] = useState(task?.description ?? activeDraft?.description ?? "");
  const [dueDateOption, setDueDateOption] = useState<"today" | "tomorrow" | "custom">("today");
  const [actionType, setActionType] = useState(task?.tags?.[0] ?? activeDraft?.tags?.[0] ?? "材料/交付");
  const [allEventLines, setAllEventLines] = useState<EventLineRecord[]>([]);
  const [allClients, setAllClients] = useState<ClientSummaryRecord[]>([]);
  const [selectedEventLine, setSelectedEventLine] = useState<EventLineRecord | null>(null);
  const [selectedProjectKey, setSelectedProjectKey] = useState<string | null>(null);
  const [selectedClientId, setSelectedClientId] = useState<string | null>(null);
  const [selectedClientName, setSelectedClientName] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [customDate, setCustomDate] = useState<string | null>(task?.dueDate?.split("T")[0] ?? activeDraft?.dueDate ?? null);
  const [customTime, setCustomTime] = useState<string | null>(task?.dueDate?.includes("T") ? task.dueDate.slice(11, 16) : activeDraft?.dueTime ?? null);
  const [showClientPicker, setShowClientPicker] = useState(false);
  const [showEventLinePicker, setShowEventLinePicker] = useState(false);
  const [isCreatingEventLine, setIsCreatingEventLine] = useState(false);
  const [newEventLineName, setNewEventLineName] = useState("");
  const [creatingEventLineLoading, setCreatingEventLineLoading] = useState(false);
  const [defaultListId, setDefaultListId] = useState<string | null>(null);
  const [durationMinutes, setDurationMinutes] = useState<number | null>(task?.durationMinutes ?? activeDraft?.durationMinutes ?? null);
  const manualAssociationTitleRef = useRef("");
  const hasManuallySelectedRef = useRef(false);

  const resolveDefaultListId = useCallback(async () => {
    let settings: TaskSettingsRecord | null = null;
    await cache.loadWithCache(cache.KEYS.taskSettings, api.fetchTaskSettings, (s) => { settings = s; }).catch(() => {});
    if (settings?.defaultListId) {
      return settings.defaultListId;
    }
    let lists: TaskListRecord[] = [];
    await cache.loadWithCache(cache.KEYS.taskLists, api.fetchTaskLists, (l) => { lists = l; }).catch(() => {});
    return lists.find((item) => item.isDefault)?.id ?? lists[0]?.id ?? null;
  }, []);

  const titleSearchKey = useMemo(() => normalizeSearchText(title), [title]);
  const clientById = useMemo(
    () => new Map(allClients.map((client) => [client.id, client])),
    [allClients],
  );

  const projectOptions = useMemo(() => {
    if (allClients.length > 0) {
      return allClients.map((client) => ({
        id: `client:${client.id}`,
        name: client.name,
        clientId: client.id,
        eventLineIds: allEventLines.filter((el) => el.primaryClientId === client.id).map((el) => el.id),
      }));
    }

    const map = new Map<string, ProjectOption>();
    for (const el of allEventLines) {
      const key = getProjectKey(el);
      const existing = map.get(key);
      if (existing) {
        if (!existing.eventLineIds.includes(el.id)) {
          existing.eventLineIds.push(el.id);
        }
        if (!existing.clientId && el.primaryClientId) {
          existing.clientId = el.primaryClientId;
        }
        continue;
      }
      map.set(key, {
        id: key,
        name: deriveProjectLabel(el),
        clientId: el.primaryClientId ?? null,
        eventLineIds: [el.id],
      });
    }
    return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name, "zh-Hans-CN"));
  }, [allClients, allEventLines]);

  const filteredEventLines = useMemo(() => {
    if (selectedClientId) {
      return allEventLines.filter((el) => el.primaryClientId === selectedClientId);
    }
    if (!selectedProjectKey) return allEventLines;
    return allEventLines.filter((el) => getProjectKey(el) === selectedProjectKey);
  }, [allEventLines, selectedClientId, selectedProjectKey]);

  const syncSelectionFromEventLine = useCallback((eventLine: EventLineRecord | null, source: "auto" | "manual" | "default") => {
    if (!eventLine) {
      setSelectedEventLine(null);
      setSelectedProjectKey(null);
      setSelectedClientId(null);
      setSelectedClientName(null);
      if (source === "manual") {
        manualAssociationTitleRef.current = titleSearchKey;
        hasManuallySelectedRef.current = true;
      }
      return;
    }

    setSelectedEventLine(eventLine);
    const client = eventLine.primaryClientId ? clientById.get(eventLine.primaryClientId) : null;
    setSelectedProjectKey(eventLine.primaryClientId ? `client:${eventLine.primaryClientId}` : getProjectKey(eventLine));
    setSelectedClientId(eventLine.primaryClientId ?? null);
    setSelectedClientName(client?.name ?? eventLine.primaryClientName ?? deriveProjectLabel(eventLine));

    if (source === "manual") {
      manualAssociationTitleRef.current = titleSearchKey;
      hasManuallySelectedRef.current = true;
    }
  }, [clientById, manualAssociationTitleRef, titleSearchKey]);

  const autoMatchedEventLine = useMemo(() => {
    if (titleSearchKey.length < 2) {
      return null;
    }

    let best: EventLineRecord | null = null;
    let bestScore = 0;

    for (const eventLine of allEventLines) {
      const score = scoreEventLineMatch(titleSearchKey, eventLine);
      if (score > bestScore) {
        bestScore = score;
        best = eventLine;
      }
    }

    return bestScore >= 122 ? best : null;
  }, [allEventLines, titleSearchKey]);

  useEffect(() => {
    (async () => {
      try {
        let els: EventLineRecord[] = [];
        let clients: ClientSummaryRecord[] = [];
        const [, , resolvedListId] = await Promise.all([
          cache.loadWithCache(cache.KEYS.eventLines, api.fetchEventLines, (d) => { els = d; setAllEventLines(d); }).catch(() => {}),
          cache.loadWithCache(cache.KEYS.clients, api.fetchClients, (d) => { clients = d; setAllClients(d); }).catch(() => {}),
          resolveDefaultListId(),
        ]);
        setDefaultListId(resolvedListId);
        if (task?.eventLineId) {
          const matchingEventLine = els.find((item) => item.id === task.eventLineId) ?? null;
          if (matchingEventLine) {
            syncSelectionFromEventLine(matchingEventLine, "manual");
            return;
          }
        }
        if (activeDraft?.eventLineId) {
          const matchingEventLine = els.find((item) => item.id === activeDraft.eventLineId) ?? null;
          if (matchingEventLine) {
            syncSelectionFromEventLine(matchingEventLine, "manual");
            return;
          }
        }
        if (task?.clientId) {
          const matchingClient = clients.find((item) => item.id === task.clientId) ?? null;
          if (matchingClient) {
            setSelectedProjectKey(`client:${matchingClient.id}`);
            setSelectedClientId(matchingClient.id);
            setSelectedClientName(matchingClient.name);
            return;
          }
        }
        if (activeDraft?.clientId) {
          const matchingClient = clients.find((item) => item.id === activeDraft.clientId) ?? null;
          if (matchingClient) {
            setSelectedProjectKey(`client:${matchingClient.id}`);
            setSelectedClientId(matchingClient.id);
            setSelectedClientName(matchingClient.name);
            return;
          }
        }
        if (els.length > 0) {
          const active = els.find(e => e.status === "active") || els[0];
          syncSelectionFromEventLine(active, "default");
          return;
        }
        if (clients.length > 0) {
          setSelectedProjectKey(`client:${clients[0].id}`);
          setSelectedClientId(clients[0].id);
          setSelectedClientName(clients[0].name);
        }
      } catch {}
    })();
  }, [activeDraft?.clientId, activeDraft?.eventLineId, resolveDefaultListId, syncSelectionFromEventLine, task?.clientId, task?.eventLineId]);

  useEffect(() => {
    if (!task) {
      return;
    }
    setTitle(task.title ?? "");
    setDescription(task.description ?? "");
    setActionType(task.tags?.[0] ?? "材料/交付");
    setCustomDate(task.dueDate?.split("T")[0] ?? null);
    setCustomTime(task.dueDate?.includes("T") ? task.dueDate.slice(11, 16) : null);
    setDurationMinutes(task.durationMinutes ?? null);
  }, [task]);

  useEffect(() => {
    if (task || !activeDraft) {
      return;
    }
    setTitle(activeDraft.title ?? "");
    setDescription(activeDraft.description ?? "");
    setActionType(activeDraft.tags?.[0] ?? "材料/交付");
    setCustomDate(activeDraft.dueDate ?? null);
    setCustomTime(activeDraft.dueTime ?? null);
    setDurationMinutes(activeDraft.durationMinutes ?? null);
  }, [activeDraft, task]);

  useEffect(() => {
    if (!autoMatchedEventLine) {
      return;
    }
    // Once the user has manually selected a project/event line, never override it with auto-match
    if (hasManuallySelectedRef.current) {
      return;
    }
    if (manualAssociationTitleRef.current === titleSearchKey) {
      return;
    }
    if (selectedEventLine?.id === autoMatchedEventLine.id) {
      return;
    }
    syncSelectionFromEventLine(autoMatchedEventLine, "auto");
  }, [autoMatchedEventLine, manualAssociationTitleRef, selectedEventLine?.id, syncSelectionFromEventLine, titleSearchKey]);

  const handleSelectClient = (project: ProjectOption) => {
    // Set the project selection directly — do NOT let syncSelectionFromEventLine override it
    setSelectedProjectKey(project.id);
    setSelectedClientId(project.clientId);
    setSelectedClientName(project.name);
    hasManuallySelectedRef.current = true;
    manualAssociationTitleRef.current = titleSearchKey;

    // Find a matching event line under this project, but only set the event line — not the project
    const firstEventLine =
      allEventLines.find((el) => project.clientId ? el.primaryClientId === project.clientId && el.status === "active" : getProjectKey(el) === project.id && el.status === "active") ||
      allEventLines.find((el) => project.clientId ? el.primaryClientId === project.clientId : getProjectKey(el) === project.id) ||
      null;
    setSelectedEventLine(firstEventLine);
    setShowClientPicker(false);
  };

  const handleCreateEventLine = async () => {
    const name = newEventLineName.trim();
    if (!name) { Alert.alert("提示", "请输入事件线名称"); return; }
    setCreatingEventLineLoading(true);
    try {
      const created = await api.createEventLine({
        name,
        primaryClientId: selectedClientId ?? undefined,
        primaryClientName: selectedClientName ?? undefined,
        status: "active",
      });
      setAllEventLines((prev) => [created, ...prev]);
      syncSelectionFromEventLine(created, "manual");
      setIsCreatingEventLine(false);
      setNewEventLineName("");
      setShowEventLinePicker(false);
    } catch {
      Alert.alert("创建失败", "事件线创建失败，请重试");
    } finally {
      setCreatingEventLineLoading(false);
    }
  };

  const getDueDate = useCallback(() => {
    if (customDate) {
      return customTime ? `${customDate}T${customTime}` : customDate;
    }
    if (preset?.dueDate) {
      const time = customTime || preset.dueTime;
      return time ? `${preset.dueDate}T${time}` : preset.dueDate;
    }
    const d = new Date();
    const dateStr = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
    if (preset?.dueTime) return dateStr + "T" + preset.dueTime;
    return dateStr;
  }, [customDate, customTime, preset]);

  const handleSubmit = async () => {
    if (!title.trim()) { Alert.alert("提示", "请输入任务标题"); return; }
    setSubmitting(true);
    try {
      const listId = defaultListId ?? await resolveDefaultListId();
      if (!listId) {
        Alert.alert("创建失败", "默认任务列表未配置，请先在设置中确认列表。");
        return;
      }
      setDefaultListId(listId);
      const payload = {
        title: title.trim(),
        description: description.trim() || undefined,
        dueDate: getDueDate(),
        durationMinutes: durationMinutes ?? undefined,
        priority: task?.priority ?? "normal",
        clientId: selectedEventLine?.primaryClientId ?? selectedClientId ?? undefined,
        eventLineId: selectedEventLine?.id,
        tags: [actionType],
      };
      if (task) {
        await api.updateTask(task.id, {
          ...payload,
          listId: task.listId ?? listId,
        });
      } else {
        await api.createTask({
          ...payload,
          listId,
        });
      }
      onCreated();
    } catch (e) {
      Alert.alert(task ? "保存失败" : "创建失败", "请检查网络连接后重试");
    } finally {
      setSubmitting(false);
    }
  };

  const dueDateChips: { key: "today" | "tomorrow"; label: string }[] = [
    { key: "today", label: "今天" }, { key: "tomorrow", label: "明天" },
  ];
  const actionTypes = ["材料/交付", "会议/沟通", "内部分析"];

  return (
    <View style={s.overlay}>
      <View style={[s.header, { paddingTop: chrome.headerTopPadding }]}>
        <TouchableOpacity onPress={onClose} style={s.closeBtn}><X size={24} color={colors.textTertiary} /></TouchableOpacity>
        <Text style={s.headerTitle}>{task ? "编辑任务" : "快速新建任务"}</Text>
        <TouchableOpacity><Text style={s.draftText}>{task ? "保存" : "存草稿"}</Text></TouchableOpacity>
      </View>
      <ScrollView style={s.body} contentContainerStyle={[s.bodyContent, { paddingBottom: chrome.overlayBottomPadding + 88 }]}>
        <View style={s.titleArea}>
          <TextInput style={s.titleInput} placeholder="准备做什么？(可使用语音输入)" placeholderTextColor={colors.textTertiary} value={title} onChangeText={setTitle} multiline autoFocus />
          <TouchableOpacity style={s.micBtn}><Mic size={20} color={colors.brand} /></TouchableOpacity>
        </View>
        <View style={s.descriptionCard}>
          <Text style={s.descriptionLabel}>{activeDraft ? "智能输入摘要" : "详细内容"}</Text>
          <TextInput
            style={s.descriptionInput}
            placeholder="补充任务详情、背景和备注"
            placeholderTextColor={colors.textTertiary}
            value={description}
            onChangeText={setDescription}
            multiline
            textAlignVertical="top"
          />
        </View>
        <View style={s.contextCard}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}><Sparkles size={14} color="#4338CA" /><Text style={s.contextLabel}>{activeDraft ? "已根据智能输入自动关联" : "已根据当前场景自动关联"}</Text></View>
          {/* Client selector */}
          <TouchableOpacity style={s.contextRow} onPress={() => setShowClientPicker(true)}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}><Briefcase size={14} color={colors.textSecondary} /><Text style={s.contextKey}>关联项目</Text></View>
            <View style={s.contextVal}>
              <Text style={s.contextValText}>{selectedClientName ?? "选择项目"}</Text>
              <ChevronRight size={14} color={colors.textTertiary} />
            </View>
          </TouchableOpacity>
          {/* Event line selector */}
          <TouchableOpacity style={s.contextRow} onPress={() => setShowEventLinePicker(true)}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}><ListTodo size={14} color={colors.textSecondary} /><Text style={s.contextKey}>所在事件线</Text></View>
            <View style={s.contextVal}>
              <Text style={s.contextValText} numberOfLines={1}>{selectedEventLine?.name ?? "选择事件线"}</Text>
              <ChevronRight size={14} color={colors.textTertiary} />
            </View>
          </TouchableOpacity>
        </View>
        {/* Client picker modal */}
        <Modal visible={showClientPicker} transparent animationType="fade" onRequestClose={() => setShowClientPicker(false)}>
          <Pressable style={s.pickerOverlay} onPress={() => setShowClientPicker(false)}>
            <View style={s.pickerCardWrap} onStartShouldSetResponder={() => true}>
              <ScrollView style={s.pickerCard} keyboardShouldPersistTaps="handled">
                <Text style={s.pickerTitle}>选择关联项目</Text>
                {projectOptions.map((project) => (
                  <TouchableOpacity key={project.id} style={[s.pickerItem, selectedProjectKey === project.id && s.pickerItemActive]} onPress={() => handleSelectClient(project)}>
                    <Text style={[s.pickerItemText, selectedProjectKey === project.id && s.pickerItemTextActive]}>{project.name}</Text>
                  </TouchableOpacity>
                ))}
                {projectOptions.length === 0 && <Text style={s.pickerEmpty}>暂无可选项目，将按事件线自动关联</Text>}
                <TouchableOpacity style={s.pickerItem} onPress={() => { syncSelectionFromEventLine(null, "manual"); setShowClientPicker(false); }}>
                  <Text style={[s.pickerItemText, { color: "#9CA3AF" }]}>清除关联</Text>
                </TouchableOpacity>
              </ScrollView>
            </View>
          </Pressable>
        </Modal>
        {/* Event line picker modal */}
        <Modal visible={showEventLinePicker} transparent animationType="fade" onRequestClose={() => { setShowEventLinePicker(false); setIsCreatingEventLine(false); setNewEventLineName(""); }}>
          <Pressable style={s.pickerOverlay} onPress={() => { setShowEventLinePicker(false); setIsCreatingEventLine(false); setNewEventLineName(""); }}>
            <View style={s.pickerCardWrap} onStartShouldSetResponder={() => true}>
              <ScrollView style={s.pickerCard} keyboardShouldPersistTaps="handled">
                <Text style={s.pickerTitle}>选择事件线{selectedClientName ? ` · ${selectedClientName}` : ""}</Text>
                {isCreatingEventLine ? (
                  <View style={s.newEventLineRow}>
                    <TextInput
                      style={s.newEventLineInput}
                      placeholder="输入事件线名称"
                      placeholderTextColor="#9CA3AF"
                      value={newEventLineName}
                      onChangeText={setNewEventLineName}
                      autoFocus
                    />
                    <View style={{ flexDirection: "row", gap: 8, marginTop: 10 }}>
                      <TouchableOpacity
                        style={[s.newEventLineBtn, creatingEventLineLoading && { opacity: 0.5 }]}
                        onPress={handleCreateEventLine}
                        disabled={creatingEventLineLoading}
                      >
                        <Text style={s.newEventLineBtnText}>{creatingEventLineLoading ? "创建中..." : "确认创建"}</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={s.newEventLineCancelBtn}
                        onPress={() => { setIsCreatingEventLine(false); setNewEventLineName(""); }}
                      >
                        <Text style={s.newEventLineCancelText}>取消</Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                ) : (
                  <TouchableOpacity style={s.pickerItem} onPress={() => setIsCreatingEventLine(true)}>
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                      <Plus size={14} color="#2563EB" />
                      <Text style={[s.pickerItemText, { color: "#2563EB", fontWeight: "700" }]}>新建事件线</Text>
                    </View>
                  </TouchableOpacity>
                )}
                {filteredEventLines.map((el) => (
                  <TouchableOpacity key={el.id} style={[s.pickerItem, selectedEventLine?.id === el.id && s.pickerItemActive]} onPress={() => { syncSelectionFromEventLine(el, "manual"); setShowEventLinePicker(false); setIsCreatingEventLine(false); setNewEventLineName(""); }}>
                    <Text style={[s.pickerItemText, selectedEventLine?.id === el.id && s.pickerItemTextActive]} numberOfLines={1}>{el.name}</Text>
                  </TouchableOpacity>
                ))}
                {filteredEventLines.length === 0 && !isCreatingEventLine && <Text style={s.pickerEmpty}>该项目下暂无事件线</Text>}
                <TouchableOpacity style={s.pickerItem} onPress={() => { syncSelectionFromEventLine(null, "manual"); setShowEventLinePicker(false); setIsCreatingEventLine(false); setNewEventLineName(""); }}>
                  <Text style={[s.pickerItemText, { color: "#9CA3AF" }]}>清除关联</Text>
                </TouchableOpacity>
              </ScrollView>
            </View>
          </Pressable>
        </Modal>
        <View style={s.props}>
          <TouchableOpacity style={s.propRow} onPress={() => setShowDatePicker(true)}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}><Calendar size={20} color={colors.accent} /><Text style={s.propLabel}>设置时间</Text></View>
            <Text style={s.propDateHint}>{customDate ? `${customDate.replace(/-/g, "/")}${customTime ? " " + customTime : ""}` : (() => { const d = new Date(); return `${d.getFullYear()}/${d.getMonth()+1}/${d.getDate()} ${String(d.getHours()).padStart(2,"0")}:${String(d.getMinutes()).padStart(2,"0")}`; })()}</Text>
          </TouchableOpacity>
          {showDatePicker && (
            <DateTimePickerSheet
              value={{
                date: customDate ?? (preset?.dueDate ?? null),
                time: customTime ?? (preset?.dueTime ?? null),
                durationMinutes: null,
              }}
              onChange={(v) => {
                setCustomDate(v.date);
                setCustomTime(v.time);
              }}
              onClose={() => setShowDatePicker(false)}
              onClear={() => { setCustomDate(null); setCustomTime(null); }}
            />
          )}
          <View style={s.propRow}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}><Tag size={20} color={colors.accent} /><Text style={s.propLabel}>动作类型</Text></View>
            <View style={s.chips}>{actionTypes.map(t => (
              <TouchableOpacity key={t} style={[s.chip, actionType === t && s.chipBrand]} onPress={() => setActionType(t)}>
                <Text style={[s.chipText, actionType === t && s.chipTextActive]}>{t}</Text>
              </TouchableOpacity>
            ))}</View>
          </View>
          <View style={s.propRow}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}><User size={20} color={colors.accent} /><Text style={s.propLabel}>执行 / 协同</Text></View>
            <TouchableOpacity style={s.assigneeBtn}>
              <View style={s.assigneeAvatar}><Text style={s.assigneeAvatarText}>我</Text></View>
              <Text style={s.assigneeText}>分派给...</Text>
              <ChevronRight size={14} color={colors.textTertiary} />
            </TouchableOpacity>
          </View>
        </View>
      </ScrollView>
      <View style={[s.bottomBar, { paddingBottom: chrome.overlayBottomPadding }]}>
        <TouchableOpacity style={[s.submitBtn, submitting && s.submitBtnDisabled]} onPress={handleSubmit} disabled={submitting}>
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6 }}>{!submitting && <CheckCircle2 size={20} color="#fff" />}<Text style={s.submitBtnText}>{submitting ? (task ? "保存中..." : "创建中...") : (task ? "保存修改" : "创建任务")}</Text></View>
        </TouchableOpacity>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  overlay: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: colors.surface, zIndex: 50 },
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 16, paddingTop: 0, paddingBottom: 12, borderBottomWidth: 1, borderBottomColor: colors.borderLight },
  closeBtn: { padding: 8 }, closeText: { fontSize: 20, color: colors.textTertiary },
  headerTitle: { fontSize: 14, fontWeight: "700", color: colors.text },
  draftText: { fontSize: 14, fontWeight: "700", color: colors.accent },
  body: { flex: 1 }, bodyContent: { padding: 20, paddingBottom: 0 },
  titleArea: { position: "relative", marginBottom: 20 },
  titleInput: { fontSize: 22, fontWeight: "700", color: colors.text, minHeight: 80, textAlignVertical: "top", paddingRight: 44 },
  micBtn: { position: "absolute", right: 0, bottom: 4, padding: 8, backgroundColor: colors.surfaceSecondary, borderRadius: 20 },
  micIcon: { fontSize: 18 },
  descriptionCard: { backgroundColor: colors.surfaceSecondary, borderRadius: 16, padding: 16, marginBottom: 20, borderWidth: 1, borderColor: colors.borderLight },
  descriptionLabel: { fontSize: 12, fontWeight: "700", color: colors.textSecondary, marginBottom: 10 },
  descriptionInput: { minHeight: 104, fontSize: 14, lineHeight: 22, color: colors.text },
  contextCard: { backgroundColor: "#EEF2FF", borderWidth: 1, borderColor: "#C7D2FE", borderRadius: 16, padding: 16, marginBottom: 20 },
  contextLabel: { fontSize: 11, fontWeight: "800", color: "#4338CA", marginBottom: 12, textTransform: "uppercase" as const },
  contextRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", backgroundColor: "rgba(255,255,255,0.6)", paddingHorizontal: 12, paddingVertical: 8, borderRadius: 12, borderWidth: 1, borderColor: "rgba(255,255,255,0.8)", marginBottom: 8 },
  contextKey: { fontSize: 12, color: colors.textSecondary, fontWeight: "500" },
  contextVal: { flexDirection: "row", alignItems: "center", gap: 8 },
  contextValText: { fontSize: 14, fontWeight: "700", color: colors.text, maxWidth: 140 },
  contextX: { fontSize: 12, color: colors.textTertiary },
  props: { gap: 16, paddingTop: 8 },
  propRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingBottom: 16, borderBottomWidth: 1, borderBottomColor: colors.borderLight },
  propLabel: { fontSize: 14, fontWeight: "500", color: colors.textSecondary },
  propDateHint: { fontSize: 13, color: "#9CA3AF", fontWeight: "400" },
  chips: { flexDirection: "row", gap: 8 },
  chip: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 8, backgroundColor: colors.surfaceSecondary },
  chipActive: { backgroundColor: colors.accentBg2, borderWidth: 1, borderColor: colors.accent },
  chipBrand: { backgroundColor: colors.brandBg2, borderWidth: 1, borderColor: colors.brand },
  chipText: { fontSize: 12, fontWeight: "500", color: colors.textSecondary },
  chipTextActive: { color: colors.text, fontWeight: "700" },
  assigneeBtn: { flexDirection: "row", alignItems: "center", backgroundColor: colors.surfaceSecondary, paddingHorizontal: 12, paddingVertical: 6, borderRadius: 8, gap: 6 },
  assigneeAvatar: { width: 16, height: 16, borderRadius: 8, backgroundColor: colors.brand, alignItems: "center", justifyContent: "center" },
  assigneeAvatarText: { fontSize: 8, fontWeight: "700", color: colors.textOnBrand },
  assigneeText: { fontSize: 14, fontWeight: "700", color: colors.text },
  assigneeChevron: { fontSize: 14, color: colors.textTertiary },
  bottomBar: { position: "absolute", bottom: 0, left: 0, right: 0, padding: 16, paddingBottom: 0, borderTopWidth: 1, borderTopColor: colors.borderLight, backgroundColor: colors.surface },
  submitBtn: { backgroundColor: colors.accent, borderRadius: 16, paddingVertical: 14, alignItems: "center", ...shadow.elevated },
  submitBtnDisabled: { opacity: 0.6 },
  submitBtnText: { fontSize: 18, fontWeight: "800", color: colors.textOnBrand },
  // Picker modals
  pickerOverlay: { flex: 1, backgroundColor: "rgba(0,0,0,0.3)", justifyContent: "center", alignItems: "center", paddingHorizontal: 40 },
  pickerCardWrap: { width: "100%" },
  pickerCard: { backgroundColor: "#FFFFFF", borderRadius: 16, paddingVertical: 8, width: "100%", maxHeight: 400, shadowColor: "#000", shadowOffset: { width: 0, height: 8 }, shadowOpacity: 0.15, shadowRadius: 24, elevation: 8 },
  pickerTitle: { fontSize: 14, fontWeight: "700", color: "#6B7280", paddingHorizontal: 20, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: "#F3F4F6" },
  pickerItem: { paddingHorizontal: 20, paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: "#F9FAFB" },
  pickerItemActive: { backgroundColor: "#EFF6FF" },
  pickerItemText: { fontSize: 15, fontWeight: "500", color: "#1F2937" },
  pickerItemTextActive: { color: "#2563EB", fontWeight: "700" },
  pickerEmpty: { fontSize: 13, color: "#9CA3AF", paddingHorizontal: 20, paddingVertical: 14, textAlign: "center" },
  newEventLineRow: { paddingHorizontal: 20, paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: "#F3F4F6" },
  newEventLineInput: { fontSize: 15, fontWeight: "500", color: "#1F2937", borderWidth: 1, borderColor: "#D1D5DB", borderRadius: 10, paddingHorizontal: 14, paddingVertical: 10, backgroundColor: "#F9FAFB" },
  newEventLineBtn: { flex: 1, backgroundColor: "#2563EB", borderRadius: 10, paddingVertical: 10, alignItems: "center" },
  newEventLineBtnText: { fontSize: 14, fontWeight: "700", color: "#FFFFFF" },
  newEventLineCancelBtn: { flex: 1, backgroundColor: "#F3F4F6", borderRadius: 10, paddingVertical: 10, alignItems: "center" },
  newEventLineCancelText: { fontSize: 14, fontWeight: "500", color: "#6B7280" },
});
