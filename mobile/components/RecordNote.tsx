import { useCallback, useEffect, useRef, useState } from "react";
import {
  Alert,
  Animated,
  PermissionsAndroid,
  Platform,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import {
  AudioModule,
  RecordingPresets,
  setAudioModeAsync,
  useAudioRecorder,
  useAudioRecorderState,
} from "expo-audio";
import * as Haptics from "expo-haptics";
import { Mic, Pause, Play, Trash2, Check } from "lucide-react-native";
import { useAppChromeInsets } from "../lib/app-chrome";
import * as api from "../lib/api";
import { colors } from "../lib/theme";
import type { TaskRecord } from "../lib/types";

// ─── Types ─────────────────────────────────

interface RecordNoteProps {
  readonly onClose: () => void;
  readonly taskContext?: TaskRecord | null;
  readonly autoStart?: boolean;
  readonly onUploaded?: (task: TaskRecord) => void;
}

function fileExtensionFromMimeType(mimeType: string): string {
  if (mimeType.includes("ogg")) return "ogg";
  if (mimeType.includes("aac") || mimeType.includes("mp4") || mimeType.includes("m4a")) return "m4a";
  if (mimeType.includes("mpeg")) return "mp3";
  return "webm";
}

function extractApiErrorMessage(error: unknown, fallback: string): string {
  if (!(error instanceof api.ApiError)) {
    return error instanceof Error ? error.message : fallback;
  }
  try {
    const parsed = JSON.parse(error.body);
    if (typeof parsed?.detail === "string" && parsed.detail.trim()) {
      return parsed.detail.trim();
    }
  } catch {}
  return error.body || fallback;
}

// ─── Component ──────────────────────────────

export default function RecordNote({
  onClose,
  taskContext = null,
  autoStart = false,
  onUploaded,
}: RecordNoteProps) {
  const chrome = useAppChromeInsets();
  const isTaskMode = Boolean(taskContext);

  const [isRecording, setIsRecording] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [isUploading, setIsUploading] = useState(false);

  const nativeRecorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const nativeRecorderState = useAudioRecorderState(nativeRecorder, 250);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const webRecorderRef = useRef<any>(null);
  const webStreamRef = useRef<any>(null);
  const webChunksRef = useRef<BlobPart[]>([]);
  const autoStartedRef = useRef(false);
  const slideAnim = useRef(new Animated.Value(300)).current;

  // Slide-in animation
  useEffect(() => {
    Animated.spring(slideAnim, {
      toValue: 0, useNativeDriver: true, speed: 14, bounciness: 4,
    }).start();
  }, [slideAnim]);

  // Format time
  const formatTime = (secs: number) => {
    const m = String(Math.floor(secs / 60)).padStart(2, "0");
    const s = String(secs % 60).padStart(2, "0");
    return `${m}:${s}`;
  };

  // Timer for web
  useEffect(() => {
    if (Platform.OS === "web" && isRecording && !isPaused) {
      timerRef.current = setInterval(() => setRecordingSeconds((s) => s + 1), 1000);
    } else {
      if (timerRef.current) clearInterval(timerRef.current);
    }
    return () => { if (timerRef.current) clearInterval(timerRef.current); };
  }, [isRecording, isPaused]);

  // Sync native recorder state
  useEffect(() => {
    if (Platform.OS === "web") return;
    setIsRecording(nativeRecorderState.isRecording);
    setRecordingSeconds(Math.max(0, Math.floor(nativeRecorderState.durationMillis / 1000)));
  }, [nativeRecorderState.durationMillis, nativeRecorderState.isRecording]);

  const stopWebTracks = useCallback(() => {
    const stream = webStreamRef.current;
    if (stream && typeof stream.getTracks === "function") {
      for (const track of stream.getTracks()) track.stop();
    }
    webStreamRef.current = null;
  }, []);

  const resetNativeAudioMode = useCallback(async () => {
    if (Platform.OS === "web") return;
    try {
      await setAudioModeAsync({
        playsInSilentMode: true,
        allowsRecording: false,
        shouldRouteThroughEarpiece: false,
        shouldPlayInBackground: false,
        allowsBackgroundRecording: false,
        interruptionMode: "mixWithOthers",
      });
    } catch {}
  }, []);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
      stopWebTracks();
      void resetNativeAudioMode();
    };
  }, [resetNativeAudioMode, stopWebTracks]);

  // ─── Start recording ──────────────────────

  const startRecording = useCallback(async () => {
    if (isRecording || isUploading) return;
    try {
      if (Platform.OS === "web") {
        const mediaDevices = (globalThis as any).navigator?.mediaDevices;
        const MediaRecorderCtor = (globalThis as any).MediaRecorder;
        if (!mediaDevices?.getUserMedia || !MediaRecorderCtor) {
          throw new Error("当前浏览器不支持录音，请用手机真机测试。");
        }
        const stream = await mediaDevices.getUserMedia({ audio: true });
        const recorder = new MediaRecorderCtor(stream);
        webChunksRef.current = [];
        recorder.ondataavailable = (event: any) => {
          if (event.data?.size > 0) webChunksRef.current.push(event.data);
        };
        recorder.start();
        webStreamRef.current = stream;
        webRecorderRef.current = recorder;
        setIsRecording(true);
        setIsPaused(false);
        setRecordingSeconds(0);
      } else {
        const permission = await AudioModule.requestRecordingPermissionsAsync();
        if (!permission.granted) throw new Error("请先允许麦克风权限。");

        if (Platform.OS === "android") {
          const sdkInt = typeof Platform.Version === "number" ? Platform.Version : Number(Platform.Version);
          if (Number.isFinite(sdkInt) && sdkInt >= 33) {
            await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS);
          }
        }

        await setAudioModeAsync({
          playsInSilentMode: true,
          allowsRecording: true,
          shouldRouteThroughEarpiece: false,
          shouldPlayInBackground: true,
          allowsBackgroundRecording: true,
          interruptionMode: "doNotMix",
        });
        await nativeRecorder.prepareToRecordAsync(RecordingPresets.HIGH_QUALITY);
        nativeRecorder.record();
        setIsPaused(false);
      }
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    } catch (error) {
      const message = error instanceof Error ? error.message : "无法开始录音";
      setIsRecording(false);
      Alert.alert("录音失败", message);
    }
  }, [isRecording, isUploading, nativeRecorder]);

  // Always auto-start recording when the panel mounts.
  // The panel's sole purpose is to record, so we start immediately.
  useEffect(() => {
    if (autoStartedRef.current) return;
    autoStartedRef.current = true;
    void startRecording();
  }, [startRecording]);

  // ─── Pause / Resume ──────────────────────

  const pauseRecording = useCallback(() => {
    setIsPaused(true);
    if (Platform.OS === "web" && webRecorderRef.current?.state === "recording") {
      webRecorderRef.current.pause();
    } else if (Platform.OS !== "web") {
      nativeRecorder.pause();
    }
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
  }, [nativeRecorder]);

  const resumeRecording = useCallback(() => {
    setIsPaused(false);
    if (Platform.OS === "web" && webRecorderRef.current?.state === "paused") {
      webRecorderRef.current.resume();
    } else if (Platform.OS !== "web") {
      nativeRecorder.record();
    }
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
  }, [nativeRecorder]);

  // ─── Cancel ──────────────────────────────

  const cancelRecording = useCallback(async () => {
    if (timerRef.current) clearInterval(timerRef.current);
    setIsRecording(false);
    setIsPaused(false);
    setRecordingSeconds(0);
    try {
      if (Platform.OS === "web" && webRecorderRef.current?.state !== "inactive") {
        webRecorderRef.current.stop();
        webRecorderRef.current = null;
        webChunksRef.current = [];
      }
      if (Platform.OS !== "web" && nativeRecorderState.isRecording) {
        await nativeRecorder.stop();
      }
    } catch {}
    await resetNativeAudioMode();
    stopWebTracks();
    onClose();
  }, [nativeRecorder, nativeRecorderState.isRecording, onClose, resetNativeAudioMode, stopWebTracks]);

  // ─── Finish and upload ────────────────────

  const finishRecording = useCallback(async () => {
    const duration = recordingSeconds;
    setIsRecording(false);
    setIsPaused(false);
    if (timerRef.current) clearInterval(timerRef.current);

    let uploadFile: api.UploadableFile | null = null;
    try {
      if (Platform.OS === "web" && webRecorderRef.current) {
        const recorder = webRecorderRef.current;
        const file = await new Promise<File>((resolve, reject) => {
          recorder.onerror = () => reject(new Error("浏览器录音失败"));
          recorder.onstop = () => {
            const mimeType = recorder.mimeType || "audio/webm";
            const blob = new Blob(webChunksRef.current, { type: mimeType });
            resolve(new File([blob], `recording-${Date.now()}.${fileExtensionFromMimeType(mimeType)}`, { type: mimeType }));
          };
          recorder.stop();
        });
        stopWebTracks();
        webRecorderRef.current = null;
        webChunksRef.current = [];
        uploadFile = file;
      } else {
        if (nativeRecorderState.isRecording) await nativeRecorder.stop();
        const uri = nativeRecorder.uri ?? nativeRecorderState.url;
        await resetNativeAudioMode();
        if (uri) {
          const ext = (uri.split("?")[0].split(".").pop() || "m4a").toLowerCase();
          uploadFile = { uri, name: `recording-${Date.now()}.${ext}`, type: `audio/${ext === "caf" ? "x-caf" : ext}` };
        }
      }

      if (!uploadFile) throw new Error("录音文件生成失败");

      if (isTaskMode && taskContext) {
        setIsUploading(true);
        const uploadedTask = await api.uploadTaskAttachment(taskContext.id, {
          file: uploadFile,
          clientId: taskContext.clientId,
          eventLineId: taskContext.eventLineId,
          title: `${taskContext.title} 录音 ${formatTime(duration)}`,
          durationSeconds: duration,
        });
        // Auto-transcribe
        const latestAtt = uploadedTask.attachments?.[0];
        if (latestAtt?.id) {
          try {
            await api.transcribeTaskAttachmentToDocument(taskContext.id, latestAtt.id);
          } catch (e) {
            Alert.alert("转写提示", extractApiErrorMessage(e, "录音已上传，自动转写稍后完成"));
          }
        }
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        onUploaded?.(uploadedTask);
        onClose();
        return;
      }

      // Inbox mode: create task + upload
      setIsUploading(true);
      const createdTask = await api.createTask({
        title: `速记录音 ${formatTime(duration)}`,
        description: `手机速记录音，时长 ${formatTime(duration)}`,
        tags: ["速记"],
      });
      await api.uploadTaskAttachment(createdTask.id, {
        file: uploadFile,
        title: `速记录音 ${formatTime(duration)}`,
        durationSeconds: duration,
      });
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      onClose();
    } catch (error) {
      const message = error instanceof Error ? error.message : "录音上传失败";
      Alert.alert("上传失败", message);
    } finally {
      setIsUploading(false);
      setRecordingSeconds(0);
      await resetNativeAudioMode();
      stopWebTracks();
    }
  }, [isTaskMode, nativeRecorder, nativeRecorderState.isRecording, nativeRecorderState.url, onClose, onUploaded, recordingSeconds, resetNativeAudioMode, stopWebTracks, taskContext]);

  return (
    <View style={s.overlay}>
      {/* Backdrop */}
      <TouchableOpacity style={s.backdrop} activeOpacity={1} onPress={cancelRecording} />

      {/* Bottom sheet */}
      <Animated.View style={[s.sheet, { transform: [{ translateY: slideAnim }], paddingBottom: chrome.overlayBottomPadding + 16 }]}>
        <View style={s.handle} />

        {/* Timer */}
        <Text style={s.timer}>{formatTime(recordingSeconds)}</Text>

        {/* Status */}
        <View style={s.statusRow}>
          <View style={[s.statusDot, isPaused ? s.statusDotPaused : isRecording ? s.statusDotRecording : s.statusDotPaused]} />
          <Text style={s.statusText}>
            {isUploading ? "上传中..." : isPaused ? "已暂停" : isRecording ? "录音中，可锁屏继续" : "准备录音..."}
          </Text>
        </View>

        {/* Controls */}
        <View style={s.controls}>
          {/* Cancel */}
          <TouchableOpacity style={s.cancelBtn} onPress={cancelRecording} disabled={isUploading}>
            <Trash2 size={22} strokeWidth={1.5} color="#6B7280" />
          </TouchableOpacity>

          {/* Pause / Resume */}
          <TouchableOpacity
            style={[s.mainBtn, isPaused ? s.mainBtnPaused : s.mainBtnRecording]}
            onPress={isPaused ? resumeRecording : pauseRecording}
            disabled={isUploading}
          >
            {isPaused ? (
              <Play size={32} strokeWidth={1.5} color="#FFFFFF" style={{ marginLeft: 3 }} />
            ) : (
              <Pause size={32} strokeWidth={1.5} color="#EF4444" />
            )}
          </TouchableOpacity>

          {/* Finish */}
          <TouchableOpacity style={s.finishBtn} onPress={finishRecording} disabled={isUploading}>
            <Check size={26} strokeWidth={2} color="#FFFFFF" />
          </TouchableOpacity>
        </View>
      </Animated.View>
    </View>
  );
}

// ─── Styles ─────────────────────────────────

const s = StyleSheet.create({
  overlay: {
    position: "absolute", top: 0, left: 0, right: 0, bottom: 0,
    zIndex: 55, justifyContent: "flex-end",
  },
  backdrop: {
    position: "absolute", top: 0, left: 0, right: 0, bottom: 0,
    backgroundColor: "rgba(0,0,0,0.2)",
  },
  sheet: {
    backgroundColor: "#FFFFFF",
    borderTopLeftRadius: 32, borderTopRightRadius: 32,
    paddingTop: 12, paddingHorizontal: 24,
    shadowColor: "#000", shadowOffset: { width: 0, height: -10 },
    shadowOpacity: 0.12, shadowRadius: 40, elevation: 20,
    alignItems: "center",
  },
  handle: {
    width: 48, height: 6, borderRadius: 3,
    backgroundColor: "#E5E7EB", marginBottom: 32,
  },

  timer: {
    fontSize: 56, fontFamily: "monospace", fontWeight: "300",
    color: "#1F2937", letterSpacing: -1, marginBottom: 8,
  },

  statusRow: { flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 40 },
  statusDot: { width: 8, height: 8, borderRadius: 4 },
  statusDotRecording: { backgroundColor: "#EF4444" },
  statusDotPaused: { backgroundColor: "#F97316" },
  statusText: { fontSize: 14, fontWeight: "500", color: "#6B7280", letterSpacing: 0.3 },

  controls: {
    flexDirection: "row", alignItems: "center", justifyContent: "center",
    gap: 32, width: "100%", paddingHorizontal: 16,
  },
  cancelBtn: {
    width: 50, height: 50, borderRadius: 25,
    backgroundColor: "#F3F4F6", alignItems: "center", justifyContent: "center",
  },
  mainBtn: {
    width: 72, height: 72, borderRadius: 36,
    alignItems: "center", justifyContent: "center",
  },
  mainBtnRecording: {
    backgroundColor: "#FEF2F2", borderWidth: 2, borderColor: "#FECACA",
  },
  mainBtnPaused: {
    backgroundColor: "#1F2937",
  },
  finishBtn: {
    width: 50, height: 50, borderRadius: 25,
    backgroundColor: "#2563EB", alignItems: "center", justifyContent: "center",
    shadowColor: "#2563EB", shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3, shadowRadius: 8, elevation: 4,
  },
});
