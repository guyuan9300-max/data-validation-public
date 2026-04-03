import * as storage from "./storage";
import * as cache from "./cache";
import type {
  AuthTokenResponse,
  TaskBoardResponse,
  TaskRecord,
  TaskListRecord,
  TaskTagRecord,
  EventLineRecord,
  ClientSummaryRecord,
  SupportRequestRecord,
  EmployeeRecord,
  TaskActivityRecord,
  TaskSettingsRecord,
  SmartTaskDraftResponse,
  ConsultationChatResponse,
} from "./types";

const TOKEN_KEY = "yiyu_access_token";
const REFRESH_KEY = "yiyu_refresh_token";
const SERVER_URL_KEY = "yiyu_server_url";
export const CLOUD_PRIMARY_BASE_URL = "https://api.yiyu.love";
export const CLOUD_FALLBACK_BASE_URL = "http://101.126.34.232";
export const DEFAULT_BASE_URL =
  process.env.EXPO_PUBLIC_YIYU_SERVER_URL?.trim() || CLOUD_FALLBACK_BASE_URL;

let baseUrl = DEFAULT_BASE_URL;

function isPrivateOrLocalHostname(hostname: string): boolean {
  const value = hostname.trim().toLowerCase();
  if (!value) return true;
  if (value === "localhost" || value.endsWith(".local")) return true;

  if (!/^\d{1,3}(?:\.\d{1,3}){3}$/.test(value)) {
    return false;
  }

  const [a, b] = value.split(".").map((part) => Number(part));
  if (Number.isNaN(a) || Number.isNaN(b)) {
    return false;
  }

  return (
    a === 10 ||
    a === 127 ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168)
  );
}

function shouldReplaceSavedBaseUrl(savedUrl: string, fallbackUrl: string): boolean {
  try {
    const saved = new URL(savedUrl);
    const fallback = new URL(fallbackUrl);
    return (
      isPrivateOrLocalHostname(saved.hostname) &&
      !isPrivateOrLocalHostname(fallback.hostname)
    );
  } catch {
    return false;
  }
}

function normalizeBaseUrl(url: string): string {
  const trimmed = url.trim();
  const withProtocol = /^https?:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`;
  const parsed = new URL(withProtocol);
  return parsed.toString().replace(/\/+$/, "");
}

export async function initBaseUrl(): Promise<void> {
  const saved = await storage.getItem(SERVER_URL_KEY);
  if (!saved) {
    baseUrl = DEFAULT_BASE_URL;
    return;
  }

  try {
    baseUrl = normalizeBaseUrl(saved);
    if (
      baseUrl === CLOUD_PRIMARY_BASE_URL ||
      shouldReplaceSavedBaseUrl(baseUrl, DEFAULT_BASE_URL)
    ) {
      baseUrl = DEFAULT_BASE_URL;
      await storage.deleteItem(SERVER_URL_KEY);
    }
  } catch {
    baseUrl = DEFAULT_BASE_URL;
    await storage.deleteItem(SERVER_URL_KEY);
  }
}

export function setBaseUrl(url: string): void {
  baseUrl = normalizeBaseUrl(url);
}

export function getBaseUrl(): string {
  return baseUrl;
}

export async function setAndSaveBaseUrl(url: string): Promise<void> {
  const trimmed = normalizeBaseUrl(url);
  baseUrl = trimmed;
  await storage.setItem(SERVER_URL_KEY, trimmed);
}

async function getToken(): Promise<string | null> {
  return storage.getItem(TOKEN_KEY);
}

export async function saveTokens(auth: AuthTokenResponse): Promise<void> {
  await storage.setItem(TOKEN_KEY, auth.accessToken);
  if (auth.refreshToken) {
    await storage.setItem(REFRESH_KEY, auth.refreshToken);
  }
}

export async function clearTokens(): Promise<void> {
  await storage.deleteItem(TOKEN_KEY);
  await storage.deleteItem(REFRESH_KEY);
}

function withAuthHeaders(options: RequestInit, token: string | null, json: boolean): Record<string, string> {
  const headers: Record<string, string> = {
    ...(json ? { "Content-Type": "application/json" } : {}),
    ...(options.headers as Record<string, string>),
  };
  if (token) {
    headers["Authorization"] = `Bearer ${token}`;
  }
  return headers;
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const token = await getToken();
  const headers = withAuthHeaders(options, token, true);

  const res = await fetch(`${baseUrl}${path}`, { ...options, headers });

  if (res.status === 401) {
    const refreshed = await tryRefresh();
    if (refreshed) {
      headers["Authorization"] = `Bearer ${refreshed}`;
      const retry = await fetch(`${baseUrl}${path}`, { ...options, headers });
      if (!retry.ok) throw new ApiError(retry.status, await retry.text());
      return retry.json() as Promise<T>;
    }
    throw new ApiError(401, "Unauthorized");
  }

  if (!res.ok) throw new ApiError(res.status, await res.text());
  return res.json() as Promise<T>;
}

async function requestForm<T>(path: string, body: FormData, options: RequestInit = {}): Promise<T> {
  const token = await getToken();
  const headers = withAuthHeaders(options, token, false);

  const res = await fetch(`${baseUrl}${path}`, { ...options, headers, body });
  if (res.status === 401) {
    const refreshed = await tryRefresh();
    if (refreshed) {
      const retryHeaders = withAuthHeaders(options, refreshed, false);
      const retry = await fetch(`${baseUrl}${path}`, { ...options, headers: retryHeaders, body });
      if (!retry.ok) throw new ApiError(retry.status, await retry.text());
      return retry.json() as Promise<T>;
    }
    throw new ApiError(401, "Unauthorized");
  }

  if (!res.ok) throw new ApiError(res.status, await res.text());
  return res.json() as Promise<T>;
}

async function tryRefresh(): Promise<string | null> {
  const refreshToken = await storage.getItem(REFRESH_KEY);
  if (!refreshToken) return null;
  try {
    const res = await fetch(`${baseUrl}/api/v1/auth/refresh`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ refreshToken }),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as AuthTokenResponse;
    await saveTokens(data);
    return data.accessToken;
  } catch {
    return null;
  }
}

export class ApiError extends Error {
  constructor(public status: number, public body: string) {
    super(`API Error ${status}: ${body}`);
  }
}

// ─── Auth ────────────────────────────────────────
export async function login(email: string, password: string): Promise<AuthTokenResponse> {
  const res = await fetch(`${baseUrl}/api/v1/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  if (!res.ok) throw new ApiError(res.status, await res.text());
  const data = (await res.json()) as AuthTokenResponse;
  await saveTokens(data);
  return data;
}

export interface HealthResponse {
  service: string;
  organizationCount: number;
  employeeCount: number;
  taskCount: number;
}

export interface ConsultationKnowledgeRequestRecord {
  id: string;
  answerId: string;
  organizationId: string;
  target: "vector_memory" | "document_archive";
  status: "pending" | "processing" | "completed" | "failed";
  requestedByUserId: string;
  requestedByName: string;
  clientId?: string | null;
  clientName?: string | null;
  taskId?: string | null;
  eventLineId?: string | null;
  question: string;
  answer: string;
  errorMessage?: string | null;
  localDocumentId?: string | null;
  localDocumentPath?: string | null;
  completedAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ConsultationKnowledgeRequestPayload {
  target: "vector_memory" | "document_archive";
  question?: string;
  answer: string;
  clientId?: string | null;
  clientName?: string | null;
  taskId?: string | null;
  eventLineId?: string | null;
}

export async function fetchHealth(baseUrlOverride?: string): Promise<HealthResponse> {
  const targetBaseUrl = normalizeBaseUrl(baseUrlOverride ?? baseUrl);
  const res = await fetch(`${targetBaseUrl}/health`);
  if (!res.ok) throw new ApiError(res.status, await res.text());
  return res.json() as Promise<HealthResponse>;
}

export async function getMe() {
  return request<AuthTokenResponse["user"]>("/api/v1/auth/me");
}

export async function updateMe(payload: { fullName?: string; primaryRole?: string }) {
  return request<AuthTokenResponse["user"]>("/api/v1/auth/me", {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

export async function logout(): Promise<void> {
  try {
    await request("/api/v1/auth/logout", { method: "POST" });
  } finally {
    await clearTokens();
    await cache.clearAll();
  }
}

// ─── Tasks ───────────────────────────────────────
export async function fetchTaskBoard(): Promise<TaskBoardResponse> {
  return request<TaskBoardResponse>("/api/v1/tasks");
}

// ─── Event Lines ─────────────────────────────────
export async function fetchEventLines(): Promise<EventLineRecord[]> {
  return request<EventLineRecord[]>("/api/v1/event-lines");
}

export async function createEventLine(payload: {
  name: string;
  primaryClientId?: string;
  primaryClientName?: string;
  status?: string;
}): Promise<EventLineRecord> {
  const result = await request<EventLineRecord>("/api/v1/event-lines", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  cache.invalidate(cache.KEYS.eventLines);
  return result;
}

export async function fetchClients(): Promise<ClientSummaryRecord[]> {
  return request<ClientSummaryRecord[]>("/api/v1/clients");
}

export async function enqueueConsultationKnowledgeRequest(
  payload: ConsultationKnowledgeRequestPayload,
): Promise<ConsultationKnowledgeRequestRecord> {
  return request<ConsultationKnowledgeRequestRecord>("/api/v1/consultation/knowledge-requests", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function fetchConsultationKnowledgeRequests(
  status?: "pending" | "processing" | "completed" | "failed",
): Promise<ConsultationKnowledgeRequestRecord[]> {
  const qs = status ? `?status=${encodeURIComponent(status)}` : "";
  return request<ConsultationKnowledgeRequestRecord[]>(`/api/v1/consultation/knowledge-requests${qs}`);
}

interface ConsultationChatPayload {
  message: string;
  clientId?: string | null;
  clientName?: string | null;
  eventLineId?: string | null;
  taskContext?: string | null;
}

export async function sendConsultationChat(
  payload: ConsultationChatPayload,
): Promise<ConsultationChatResponse> {
  return request<ConsultationChatResponse>("/api/v1/consultation/chat", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

// ─── Task Creation ──────────────────────────────
export interface CreateTaskPayload {
  title: string;
  dueDate?: string;
  durationMinutes?: number;
  assigneeId?: string;
  priority?: string;
  clientId?: string;
  listId?: string;
  description?: string;
  eventLineId?: string;
  scopeMode?: string;
  tags?: string[];
  collaboratorIds?: string[];
  businessCategory?: string;
  currentBlocker?: string;
  nextAction?: string;
  recentDecision?: string;
}

export async function createTask(payload: CreateTaskPayload): Promise<TaskRecord> {
  const result = await request<TaskRecord>("/api/v1/tasks", {
    method: "POST",
    body: JSON.stringify(payload),
  });
  cache.invalidate(cache.KEYS.taskBoard);
  return result;
}

export async function updateTask(taskId: string, payload: Partial<CreateTaskPayload>): Promise<TaskRecord> {
  const result = await request<TaskRecord>(`/api/v1/tasks/${taskId}`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
  cache.invalidate(cache.KEYS.taskBoard);
  return result;
}

export async function deleteTask(taskId: string): Promise<{ ok?: boolean; success?: boolean }> {
  const result = await request<{ ok?: boolean; success?: boolean }>(`/api/v1/tasks/${taskId}`, {
    method: "DELETE",
  });
  cache.invalidate(cache.KEYS.taskBoard);
  return result;
}

export async function completeTaskWithReview(taskId: string, reviewNote: string): Promise<TaskRecord> {
  const result = await request<TaskRecord>(`/api/v1/tasks/${taskId}/complete-with-review`, {
    method: "POST",
    body: JSON.stringify({ reviewNote }),
  });
  cache.invalidate(cache.KEYS.taskBoard);
  return result;
}

export type UploadableFile =
  | File
  | {
      uri: string;
      name: string;
      type: string;
    };

export interface UploadTaskAttachmentPayload {
  file: UploadableFile;
  clientId?: string | null;
  eventLineId?: string | null;
  title?: string | null;
  durationSeconds?: number | null;
}

export async function uploadTaskAttachment(taskId: string, payload: UploadTaskAttachmentPayload): Promise<TaskRecord> {
  const formData = new FormData();
  formData.append("file", payload.file as any);
  if (payload.clientId) formData.append("clientId", payload.clientId);
  if (payload.eventLineId) formData.append("eventLineId", payload.eventLineId);
  if (payload.title) formData.append("title", payload.title);
  if (payload.durationSeconds && payload.durationSeconds > 0) {
    formData.append("durationSeconds", String(payload.durationSeconds));
  }
  const result = await requestForm<TaskRecord>(`/api/v1/tasks/${taskId}/attachments`, formData, {
    method: "POST",
  });
  cache.invalidate(cache.KEYS.taskBoard);
  return result;
}

export interface TaskAttachmentTranscriptionResponse {
  attachmentId: string;
  transcript: string;
  documentRequest: ConsultationKnowledgeRequestRecord;
}

export async function transcribeTaskAttachmentToDocument(
  taskId: string,
  attachmentId: string,
): Promise<TaskAttachmentTranscriptionResponse> {
  return request<TaskAttachmentTranscriptionResponse>(
    `/api/v1/tasks/${taskId}/attachments/${attachmentId}/transcribe-to-document`,
    { method: "POST" },
  );
}

export interface GenerateSmartTaskDraftPayload {
  transcriptText?: string | null;
  audioFile?: UploadableFile | null;
  referenceDate?: string | null;
  currentEventLineId?: string | null;
}

export async function generateSmartTaskDraft(
  payload: GenerateSmartTaskDraftPayload,
): Promise<SmartTaskDraftResponse> {
  const formData = new FormData();
  if (payload.transcriptText?.trim()) {
    formData.append("transcriptText", payload.transcriptText.trim());
  }
  if (payload.referenceDate?.trim()) {
    formData.append("referenceDate", payload.referenceDate.trim());
  }
  if (payload.currentEventLineId?.trim()) {
    formData.append("currentEventLineId", payload.currentEventLineId.trim());
  }
  if (payload.audioFile) {
    formData.append("audio", payload.audioFile as any);
  }
  return requestForm<SmartTaskDraftResponse>("/api/v1/mobile/smart-input/task-draft", formData, {
    method: "POST",
  });
}

// ─── Task Lists & Tags ──────────────────────────
export async function fetchTaskLists(): Promise<TaskListRecord[]> {
  const res = await request<{ lists: TaskListRecord[] }>("/api/v1/task-lists");
  return res.lists;
}

// ─── Task Activities ────────────────────────────
export async function fetchTaskActivities(taskId: string): Promise<TaskActivityRecord[]> {
  return request<TaskActivityRecord[]>(`/api/v1/tasks/${taskId}/activity`);
}

// ─── Task Settings ─────────────────────────────
interface TaskSettingsPayload {
  defaultListId?: string | null;
  defaultPriority?: "low" | "normal" | "high";
  defaultDueDatePreset?: "today" | "none";
  defaultViewMode?: "inbox" | "list" | "calendar" | "review";
  listSortMode?: "manual" | "priority" | "dueDate";
  showCompletedTasks?: boolean;
  defaultReviewScope?: "work" | "personal";
  autoAssignSelf?: boolean;
}

export async function fetchTaskSettings(): Promise<TaskSettingsRecord> {
  return request<TaskSettingsRecord>("/api/v1/settings/tasks");
}

export async function updateTaskSettings(
  payload: Partial<TaskSettingsPayload>,
): Promise<TaskSettingsRecord> {
  const result = await request<TaskSettingsRecord>("/api/v1/settings/tasks", {
    method: "POST",
    body: JSON.stringify(payload),
  });
  cache.invalidate(cache.KEYS.taskSettings);
  return result;
}
