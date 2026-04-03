import AsyncStorage from "@react-native-async-storage/async-storage";
import * as FileSystem from "expo-file-system/legacy";
import * as api from "./api";
import type { SmartTaskDraftResponse } from "./types";

const SMART_INPUT_QUEUE_KEY = "yiyu_smart_input_audio_queue";
const SMART_INPUT_QUEUE_DIR = `${FileSystem.documentDirectory ?? ""}smart-input-queue/`;

interface QueuedSmartInputAudio {
  id: string;
  uri: string;
  name: string;
  type: string;
  referenceDate?: string | null;
  transcriptText?: string | null;
  createdAt: string;
}

type UploadableUriFile = {
  uri: string;
  name: string;
  type: string;
};

let flushInFlight: Promise<SmartTaskDraftResponse[]> | null = null;

export function isRetriableSmartInputQueueError(error: unknown): boolean {
  if (error instanceof api.ApiError) {
    return error.status >= 500 || error.status === 408 || error.status === 429;
  }
  if (error instanceof Error) {
    const lowered = error.message.toLowerCase();
    return (
      lowered.includes("network request failed") ||
      lowered.includes("network error") ||
      lowered.includes("timed out") ||
      lowered.includes("fetch")
    );
  }
  return true;
}

export function explainSmartInputQueueError(error: unknown): string {
  if (error instanceof api.ApiError) {
    try {
      const parsed = JSON.parse(error.body);
      if (typeof parsed?.detail === "string" && parsed.detail.trim()) {
        return parsed.detail.trim();
      }
    } catch {}
    return error.body || "暂存语音补传失败。";
  }
  return error instanceof Error ? error.message : "暂存语音补传失败。";
}

function normalizeUploadableFile(file: api.UploadableFile): UploadableUriFile | null {
  if (typeof File !== "undefined" && file instanceof File) {
    return null;
  }
  if (!file || typeof file !== "object" || !("uri" in file)) {
    return null;
  }
  if (!file.uri) {
    return null;
  }
  return {
    uri: file.uri,
    name: file.name || `smart-input-${Date.now()}.m4a`,
    type: file.type || "audio/m4a",
  };
}

function inferExtension(file: UploadableUriFile): string {
  const fromName = file.name.split(".").pop()?.trim().toLowerCase();
  if (fromName) {
    return fromName;
  }
  const cleanUri = file.uri.split("?")[0].toLowerCase();
  const fromUri = cleanUri.split(".").pop()?.trim();
  if (fromUri) {
    return fromUri;
  }
  if (file.type.includes("wav")) return "wav";
  if (file.type.includes("mpeg") || file.type.includes("mp3")) return "mp3";
  if (file.type.includes("ogg")) return "ogg";
  if (file.type.includes("aac")) return "aac";
  return "m4a";
}

async function ensureQueueDirectory(): Promise<void> {
  if (!FileSystem.documentDirectory) {
    throw new Error("当前设备不支持离线暂存。");
  }
  await FileSystem.makeDirectoryAsync(SMART_INPUT_QUEUE_DIR, { intermediates: true });
}

async function persistAudioFile(itemId: string, file: UploadableUriFile): Promise<UploadableUriFile> {
  await ensureQueueDirectory();
  const extension = inferExtension(file);
  const destinationUri = `${SMART_INPUT_QUEUE_DIR}${itemId}.${extension}`;
  if (file.uri !== destinationUri) {
    await FileSystem.copyAsync({ from: file.uri, to: destinationUri });
  }
  return {
    uri: destinationUri,
    name: `smart-input-${itemId}.${extension}`,
    type: file.type,
  };
}

async function removePersistedAudio(uri: string): Promise<void> {
  try {
    await FileSystem.deleteAsync(uri, { idempotent: true });
  } catch {}
}

async function loadQueue(): Promise<QueuedSmartInputAudio[]> {
  try {
    const raw = await AsyncStorage.getItem(SMART_INPUT_QUEUE_KEY);
    if (!raw) {
      return [];
    }
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return [];
    }
    return parsed.filter((item): item is QueuedSmartInputAudio => {
      return Boolean(item && typeof item.id === "string" && typeof item.uri === "string");
    });
  } catch {
    return [];
  }
}

async function saveQueue(items: QueuedSmartInputAudio[]): Promise<void> {
  await AsyncStorage.setItem(SMART_INPUT_QUEUE_KEY, JSON.stringify(items));
}

export async function queueSmartInputAudio(
  file: api.UploadableFile,
  meta: { referenceDate?: string | null; transcriptText?: string | null } = {},
): Promise<void> {
  const normalized = normalizeUploadableFile(file);
  if (!normalized) {
    throw new Error("当前环境不支持暂存这条语音。");
  }
  const itemId = `smart_audio_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const persistedFile = await persistAudioFile(itemId, normalized);
  const queue = await loadQueue();
  queue.unshift({
    id: itemId,
    uri: persistedFile.uri,
    name: persistedFile.name,
    type: persistedFile.type,
    referenceDate: meta.referenceDate ?? null,
    transcriptText: meta.transcriptText?.trim() || null,
    createdAt: new Date().toISOString(),
  });
  await saveQueue(queue);
}

export async function getQueuedSmartInputCount(): Promise<number> {
  const queue = await loadQueue();
  return queue.length;
}

export async function clearSmartInputQueue(): Promise<number> {
  const queue = await loadQueue();
  for (const item of queue) {
    await removePersistedAudio(item.uri);
  }
  await saveQueue([]);
  return queue.length;
}

export async function flushQueuedSmartInputDrafts(limit: number = 1): Promise<SmartTaskDraftResponse[]> {
  if (flushInFlight) {
    return flushInFlight;
  }

  flushInFlight = (async () => {
    const queue = await loadQueue();
    if (!queue.length) {
      return [];
    }

    const recovered: SmartTaskDraftResponse[] = [];
    const remaining: QueuedSmartInputAudio[] = [];

    for (const [index, item] of queue.entries()) {
      if (recovered.length >= limit) {
        remaining.push(item);
        continue;
      }

      try {
        const info = await FileSystem.getInfoAsync(item.uri);
        if (!info.exists) {
          continue;
        }

        const response = await api.generateSmartTaskDraft({
          transcriptText: item.transcriptText ?? undefined,
          audioFile: {
            uri: item.uri,
            name: item.name,
            type: item.type,
          },
          referenceDate: item.referenceDate ?? undefined,
        });
        recovered.push(response);
        await removePersistedAudio(item.uri);
      } catch (error) {
        remaining.push(item);
        if (!isRetriableSmartInputQueueError(error)) {
          remaining.push(...queue.slice(index + 1));
          await saveQueue(remaining);
          throw error;
        }
      }
    }

    await saveQueue(remaining);
    return recovered;
  })();

  try {
    return await flushInFlight;
  } finally {
    flushInFlight = null;
  }
}
