export interface SessionUser {
  id: string;
  fullName: string;
  email: string;
  title?: string | null;
  organizationId?: string | null;
  avatarUrl?: string | null;
}

export interface AuthTokenResponse {
  accessToken: string;
  refreshToken?: string | null;
  user: SessionUser;
}

export type TaskPriority = "low" | "normal" | "high" | string;
export type TaskProgressStatus = "inbox" | "todo" | "doing" | "done" | "rejected" | string;

export interface TaskAttachmentRecord {
  id: string;
  title?: string | null;
  summary?: string | null;
  mimeType?: string | null;
  url?: string | null;
  localPath?: string | null;
  durationSeconds?: number | null;
  createdAt?: string;
}

export interface TaskCollaboratorRecord {
  userId: string;
  fullName: string;
  isOwner: boolean;
  inboxStatus?: string | null;
}

export interface TaskRecord {
  id: string;
  title: string;
  description?: string | null;
  dueDate?: string | null;
  durationMinutes?: number | null;
  priority: TaskPriority;
  progressStatus: TaskProgressStatus;
  tags?: string[] | null;
  clientId?: string | null;
  clientName?: string | null;
  eventLineId?: string | null;
  eventLineName?: string | null;
  listId?: string | null;
  listName?: string | null;
  ownerId?: string | null;
  ownerName?: string | null;
  businessCategory?: string | null;
  currentBlocker?: string | null;
  nextAction?: string | null;
  recentDecision?: string | null;
  completionNote?: string | null;
  attachments?: TaskAttachmentRecord[];
  collaborators?: TaskCollaboratorRecord[];
  viewerInboxStatus?: "pending" | "accepted" | "returned" | null;
  createdAt?: string;
  updatedAt?: string;
}

export interface TaskBoardResponse {
  tasks: TaskRecord[];
  inboxCount?: number;
  tasksTodayCount?: number;
}

export interface TaskListRecord {
  id: string;
  name: string;
  color?: string | null;
  isDefault?: boolean;
}

export interface TaskTagRecord {
  id: string;
  name: string;
  color?: string | null;
}

export interface ClientSummaryRecord {
  id: string;
  name: string;
  alias?: string | null;
}

export interface EventLineRecord {
  id: string;
  name: string;
  primaryClientId?: string | null;
  primaryClientName?: string | null;
  summary?: string | null;
  currentBlocker?: string | null;
  nextStep?: string | null;
  recentDecision?: string | null;
  stage?: string | null;
  status?: string;
}

export type SmartInputIntent = "task_schedule" | "record_note" | "unknown";

export interface SmartTaskDraft {
  title?: string | null;
  dueDate?: string | null;
  endDate?: string | null;
  dueTime?: string | null;
  durationMinutes?: number | null;
  location?: string | null;
  description?: string | null;
  tags?: string[];
  clientId?: string | null;
  clientName?: string | null;
  eventLineId?: string | null;
  eventLineName?: string | null;
  projectQuery?: string | null;
  eventLineQuery?: string | null;
}

export interface SmartTaskDraftResponse {
  transcript: string;
  intent: SmartInputIntent;
  draft: SmartTaskDraft;
  warnings: string[];
  confidence?: number | null;
}

export interface ConsultationKnowledgeRequestRecord {
  id: string;
  answerId?: string | null;
  target?: "vector_memory" | "document_archive" | string;
  status?: "pending" | "processing" | "completed" | "failed" | string;
  clientId?: string | null;
  clientName?: string | null;
  taskId?: string | null;
  eventLineId?: string | null;
  question?: string | null;
  answer?: string | null;
  errorMessage?: string | null;
  localDocumentId?: string | null;
  localDocumentPath?: string | null;
  completedAt?: string | null;
  createdAt?: string;
  updatedAt?: string;
}

export interface ConsultationChatResponse {
  reply: string;
  model?: string | null;
}

export interface SupportRequestRecord {
  id: string;
  title: string;
  description?: string | null;
  status?: string;
  requesterName?: string | null;
  createdAt?: string;
}

export interface EmployeeRecord {
  id: string;
  fullName: string;
  email?: string | null;
  title?: string | null;
}

export interface TaskActivityRecord {
  id: string;
  eventType: string;
  actorId?: string | null;
  actorName?: string | null;
  payload?: Record<string, unknown> | null;
  createdAt?: string;
}

export interface TaskSettingsRecord {
  defaultListId?: string | null;
  defaultPriority?: "low" | "normal" | "high";
  defaultDueDatePreset?: "today" | "none";
  defaultViewMode?: "inbox" | "list" | "calendar" | "review";
  listSortMode?: "manual" | "priority" | "dueDate";
  showCompletedTasks?: boolean;
  defaultReviewScope?: "work" | "personal";
  autoAssignSelf?: boolean;
}
