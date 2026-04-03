import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Animated,
  AppState,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { BlurView } from "expo-blur";
import {
  AudioModule,
  AudioQuality,
  IOSOutputFormat,
  RecordingPresets,
  type RecordingOptions,
  setAudioModeAsync,
  useAudioRecorder,
  useAudioRecorderState,
} from "expo-audio";
import * as Haptics from "expo-haptics";
import { Mic, Square, WifiOff, X } from "lucide-react-native";
import { useAppChromeInsets } from "../lib/app-chrome";
import * as api from "../lib/api";
import {
  clearSmartInputQueue,
  getQueuedSmartInputCount,
  queueSmartInputAudio,
} from "../lib/smart-input-queue";
import type { SmartTaskDraft, SmartTaskDraftResponse } from "../lib/types";

interface Props {
  readonly onClose: () => void;
  readonly onApplyDraft: (draft: SmartTaskDraft) => void;
  readonly referenceDate?: string | null;
  readonly autoStart?: boolean;
}

const METER_BAR_MULTIPLIERS = [0.52, 0.78, 1.1, 1.42, 1.1, 0.78, 0.52] as const;
const SMART_INPUT_RECORDING_PRESET: RecordingOptions = {
  ...RecordingPresets.HIGH_QUALITY,
  extension: ".m4a",
  sampleRate: 16000,
  numberOfChannels: 1,
  bitRate: 32000,
  android: {
    extension: ".m4a",
    outputFormat: "mpeg4",
    audioEncoder: "aac",
  },
  ios: {
    outputFormat: IOSOutputFormat.MPEG4AAC,
    audioQuality: AudioQuality.MEDIUM,
    linearPCMBitDepth: 16,
    linearPCMIsBigEndian: false,
    linearPCMIsFloat: false,
  },
  web: {
    mimeType: "audio/webm",
    bitsPerSecond: 48000,
  },
};
const SPEECH_DETECTED_THRESHOLD = 0.24;
const AUTO_STOP_SILENCE_THRESHOLD = 0.14;
const AUTO_STOP_SILENCE_MS = 1100;
const AUTO_STOP_MIN_SECONDS = 1;

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function formatTime(seconds: number): string {
  const minutes = String(Math.floor(seconds / 60)).padStart(2, "0");
  const secs = String(seconds % 60).padStart(2, "0");
  return `${minutes}:${secs}`;
}

function tailText(value: string, maxChars: number): string {
  const trimmed = value.replace(/\s+/g, " ").trim();
  if (trimmed.length <= maxChars) {
    return trimmed;
  }
  return `…${trimmed.slice(-maxChars)}`;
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

function inferMimeTypeFromUri(uri: string): string {
  const lower = uri.split("?")[0].toLowerCase();
  if (lower.endsWith(".wav")) return "audio/wav";
  if (lower.endsWith(".mp3")) return "audio/mpeg";
  if (lower.endsWith(".ogg")) return "audio/ogg";
  if (lower.endsWith(".aac")) return "audio/aac";
  if (lower.endsWith(".caf")) return "audio/x-caf";
  if (lower.endsWith(".webm")) return "audio/webm";
  return "audio/m4a";
}

function isRetriableDraftError(error: unknown): boolean {
  // Only retry on genuine network failures, not server-side bugs
  if (error instanceof api.ApiError) {
    return error.status === 408 || error.status === 429 || error.status === 503;
  }
  if (error instanceof Error) {
    const lowered = error.message.toLowerCase();
    return (
      lowered.includes("network request failed") ||
      lowered.includes("network error") ||
      lowered.includes("timed out")
    );
  }
  return false;
}

export default function SmartInputSheet({
  onClose,
  onApplyDraft,
  referenceDate,
  autoStart = true,
}: Props) {
  const chrome = useAppChromeInsets();
  const [transcript, setTranscript] = useState("");
  const [isGenerating, setIsGenerating] = useState(false);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [liveHint, setLiveHint] = useState("正在聆听...");
  const [queuedCount, setQueuedCount] = useState(0);

  const recorder = useAudioRecorder({ ...SMART_INPUT_RECORDING_PRESET, isMeteringEnabled: true });
  const recorderState = useAudioRecorderState(recorder, 120);
  const autoStartedRef = useRef(false);
  const waveValues = useRef(METER_BAR_MULTIPLIERS.map(() => new Animated.Value(0.2))).current;
  const pulseScale = useRef(new Animated.Value(1)).current;
  const pulseOpacity = useRef(new Animated.Value(0.18)).current;
  const panelScale = useRef(new Animated.Value(0.9)).current;
  const panelOpacity = useRef(new Animated.Value(0)).current;
  const pulseLoopRef = useRef<Animated.CompositeAnimation | null>(null);
  const pendingAudioRef = useRef<api.UploadableFile | null>(null);
  const appStateRef = useRef(AppState.currentState);
  const speechDetectedRef = useRef(false);
  const silenceStartedAtRef = useRef<number | null>(null);
  const autoStopInFlightRef = useRef(false);

  const isRecording = recorderState.isRecording;
  const recordingSeconds = Math.max(0, Math.floor(recorderState.durationMillis / 1000));

  const normalizedMeter = useMemo(() => {
    if (!isRecording) {
      return 0.08;
    }
    const rawMeter = typeof recorderState.metering === "number" ? recorderState.metering : -60;
    return clamp((rawMeter + 60) / 60, 0.08, 1);
  }, [isRecording, recorderState.metering]);

  const displayText = useMemo(() => {
    if (isGenerating) {
      return "正在上传语音并识别，请稍等…";
    }
    if (transcript.trim()) {
      return transcript.trim();
    }
    if (warnings.length > 0) {
      return warnings[warnings.length - 1];
    }
    return liveHint;
  }, [isGenerating, liveHint, transcript, warnings]);

  const transcriptTail = useMemo(() => {
    if (isGenerating) {
      return tailText(displayText, 36);
    }
    if (isRecording && !transcript.trim()) {
      return "正在聆听你的语音…";
    }
    return tailText(displayText, 42);
  }, [displayText, isGenerating, isRecording, transcript]);

  useEffect(() => {
    Animated.parallel([
      Animated.spring(panelScale, { toValue: 1, useNativeDriver: true, speed: 16, bounciness: 7 }),
      Animated.timing(panelOpacity, { toValue: 1, duration: 220, useNativeDriver: true }),
    ]).start();
  }, [panelOpacity, panelScale]);

  useEffect(() => {
    waveValues.forEach((value, index) => {
      const nextValue = isRecording
        ? clamp(0.18 + normalizedMeter * 1.6 * METER_BAR_MULTIPLIERS[index], 0.22, 2.2)
        : 0.22;
      Animated.spring(value, {
        toValue: nextValue,
        useNativeDriver: true,
        speed: 18,
        bounciness: isRecording ? 8 : 4,
      }).start();
    });
  }, [isRecording, normalizedMeter, waveValues]);

  useEffect(() => {
    pulseLoopRef.current?.stop();
    if (!isRecording) {
      Animated.parallel([
        Animated.spring(pulseScale, { toValue: 1, useNativeDriver: true, speed: 18, bounciness: 5 }),
        Animated.timing(pulseOpacity, { toValue: 0.18, duration: 160, useNativeDriver: true }),
      ]).start();
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.parallel([
          Animated.timing(pulseScale, { toValue: 1.08, duration: 320, useNativeDriver: true }),
          Animated.timing(pulseOpacity, { toValue: 0.38, duration: 320, useNativeDriver: true }),
        ]),
        Animated.parallel([
          Animated.timing(pulseScale, { toValue: 0.98, duration: 280, useNativeDriver: true }),
          Animated.timing(pulseOpacity, { toValue: 0.14, duration: 280, useNativeDriver: true }),
        ]),
      ]),
    );
    pulseLoopRef.current = loop;
    loop.start();
    return () => loop.stop();
  }, [isRecording, pulseOpacity, pulseScale]);

  useEffect(() => {
    if (!isRecording) {
      speechDetectedRef.current = false;
      silenceStartedAtRef.current = null;
      autoStopInFlightRef.current = false;
    }
  }, [isRecording]);

  const resetAudioMode = useCallback(async () => {
    if (Platform.OS === "web") {
      return;
    }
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
      pulseLoopRef.current?.stop();
      try {
        recorder.stop();
      } catch {}
      void resetAudioMode();
    };
  }, [recorder, resetAudioMode]);

  const buildPendingAudio = useCallback((): api.UploadableFile | null => {
    const uri = recorder.uri ?? recorderState.url;
    if (!uri) {
      return null;
    }
    const cleanUri = uri.split("?")[0];
    const extension = (cleanUri.split(".").pop() || "m4a").toLowerCase();
    return {
      uri,
      name: `smart-input-${Date.now()}.${extension}`,
      type: inferMimeTypeFromUri(cleanUri),
    };
  }, [recorder, recorderState.url]);

  const applyDraftResponse = useCallback((response: SmartTaskDraftResponse) => {
    setTranscript(response.transcript || "");
    setWarnings(response.warnings);
    onApplyDraft(response.draft);
  }, [onApplyDraft]);

  const refreshQueuedCount = useCallback(async () => {
    try {
      setQueuedCount(await getQueuedSmartInputCount());
    } catch {}
  }, []);

  const generateFromCurrentInput = useCallback(async () => {
    const trimmedTranscript = transcript.trim();
    const audioFile = pendingAudioRef.current;
    if (!trimmedTranscript && !audioFile) {
      Alert.alert("提示", "先说一段话，再生成任务草稿。");
      return false;
    }

    // Close the sheet immediately so user can do other things
    pendingAudioRef.current = null;
    onClose();

    // Process in background — the draft will be applied when ready
    try {
      const response = await api.generateSmartTaskDraft({
        transcriptText: trimmedTranscript || undefined,
        audioFile: audioFile ?? undefined,
        referenceDate: referenceDate ?? undefined,
      });
      applyDraftResponse(response);
      return true;
    } catch (error) {
      if (audioFile && isRetriableDraftError(error)) {
        await queueSmartInputAudio(audioFile, {
          referenceDate: referenceDate ?? null,
          transcriptText: trimmedTranscript || null,
        });
        await refreshQueuedCount();
        // Silent — user already left this screen
        return false;
      }
      Alert.alert("智能输入失败", extractApiErrorMessage(error, "请稍后再试。"));
      return false;
    }
  }, [applyDraftResponse, onClose, referenceDate, refreshQueuedCount, transcript]);

  const startRecording = useCallback(async () => {
    if (isGenerating || isRecording) {
      return;
    }
    setWarnings([]);
    setTranscript("");
    pendingAudioRef.current = null;
    try {
      const permission = await AudioModule.requestRecordingPermissionsAsync();
      if (!permission.granted) {
        throw new Error("请先允许麦克风权限。");
      }
      if (Platform.OS !== "web") {
        await setAudioModeAsync({
          playsInSilentMode: true,
          allowsRecording: true,
          shouldRouteThroughEarpiece: false,
          shouldPlayInBackground: true,
          allowsBackgroundRecording: true,
          interruptionMode: "doNotMix",
        });
      }
      await recorder.prepareToRecordAsync({ ...SMART_INPUT_RECORDING_PRESET, isMeteringEnabled: true });
      recorder.record();
      setLiveHint("正在聆听…");
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    } catch (error) {
      Alert.alert("开始录音失败", error instanceof Error ? error.message : "请重试");
    }
  }, [isGenerating, isRecording, recorder]);

  const stopRecording = useCallback(async (generateImmediately: boolean) => {
    if (!isRecording) {
      return;
    }
    try {
      await recorder.stop();
      await resetAudioMode();
      pendingAudioRef.current = buildPendingAudio();
      setLiveHint(
        generateImmediately
          ? "正在上传语音并识别…"
          : "收音完成，可重新开始，或继续整理成任务草稿。",
      );
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      if (generateImmediately) {
        await generateFromCurrentInput();
      }
    } catch (error) {
      Alert.alert("停止录音失败", error instanceof Error ? error.message : "请重试");
    } finally {
      speechDetectedRef.current = false;
      silenceStartedAtRef.current = null;
      autoStopInFlightRef.current = false;
    }
  }, [buildPendingAudio, generateFromCurrentInput, isRecording, recorder, resetAudioMode]);

  useEffect(() => {
    if (!isRecording || isGenerating) {
      return;
    }
    const now = Date.now();
    if (normalizedMeter >= SPEECH_DETECTED_THRESHOLD) {
      speechDetectedRef.current = true;
      silenceStartedAtRef.current = null;
      return;
    }
    if (!speechDetectedRef.current || recordingSeconds < AUTO_STOP_MIN_SECONDS || autoStopInFlightRef.current) {
      return;
    }
    if (normalizedMeter <= AUTO_STOP_SILENCE_THRESHOLD) {
      if (!silenceStartedAtRef.current) {
        silenceStartedAtRef.current = now;
        return;
      }
      if (now - silenceStartedAtRef.current >= AUTO_STOP_SILENCE_MS) {
        autoStopInFlightRef.current = true;
        setLiveHint("检测到停顿，正在整理语音…");
        void stopRecording(true);
      }
      return;
    }
    silenceStartedAtRef.current = null;
  }, [isGenerating, isRecording, normalizedMeter, recordingSeconds, stopRecording]);

  const handleClose = useCallback(async () => {
    if (isGenerating) {
      return;
    }
    try {
      if (isRecording) {
        await recorder.stop();
      }
    } catch {}
    await resetAudioMode();
    onClose();
  }, [isGenerating, isRecording, onClose, recorder, resetAudioMode]);

  useEffect(() => {
    void refreshQueuedCount();
  }, [refreshQueuedCount]);

  useEffect(() => {
    if (!autoStart || autoStartedRef.current) {
      return;
    }
    autoStartedRef.current = true;
    void startRecording();
  }, [autoStart, startRecording]);

  useEffect(() => {
    const interval = setInterval(() => {
      void refreshQueuedCount();
    }, 12000);

    const subscription = AppState.addEventListener("change", (nextState) => {
      const wasInactive = appStateRef.current !== "active";
      appStateRef.current = nextState;
      if (nextState === "active" && wasInactive) {
        void refreshQueuedCount();
      }
    });

    return () => {
      clearInterval(interval);
      subscription.remove();
    };
  }, [refreshQueuedCount]);

  return (
    <View style={s.overlay} pointerEvents="box-none">
      <TouchableOpacity style={s.backdrop} activeOpacity={1} onPress={() => { void handleClose(); }} />

      <View
        pointerEvents="box-none"
        style={[
          s.contentLayer,
          {
            paddingTop: chrome.headerTopPadding + 124,
            paddingBottom: chrome.overlayBottomPadding + 24,
          },
        ]}
      >
        {queuedCount > 0 ? (
          <TouchableOpacity
            style={s.queueBadge}
            activeOpacity={0.7}
            onPress={() => {
              Alert.alert("清理暂存语音", `确定清除 ${queuedCount} 条暂存语音？`, [
                { text: "取消", style: "cancel" },
                {
                  text: "清除",
                  style: "destructive",
                  onPress: async () => {
                    await clearSmartInputQueue();
                    void refreshQueuedCount();
                  },
                },
              ]);
            }}
          >
            <WifiOff size={14} color="#F8D26A" />
            <Text style={s.queueBadgeText}>本机还有 {queuedCount} 条暂存语音。点击清除。</Text>
          </TouchableOpacity>
        ) : null}

        <Animated.View
          style={[
            s.panelShell,
            {
              opacity: panelOpacity,
              transform: [{ scale: panelScale }],
            },
          ]}
        >
          <BlurView intensity={32} tint="dark" style={StyleSheet.absoluteFillObject} />
          <View style={s.panelTint} />
          <TouchableOpacity style={s.closeBtn} onPress={() => { void handleClose(); }} activeOpacity={0.8}>
            <X size={18} color="rgba(255,255,255,0.82)" />
          </TouchableOpacity>

          <View style={s.panelContent}>
            <Text style={s.panelEyebrow}>智能输入</Text>

            <View style={s.recorderStage}>
              <View style={s.waveRow}>
                {waveValues.map((value, index) => (
                  <Animated.View
                    key={`wave-${index}`}
                    style={[
                      s.waveBar,
                      index === 3 && s.waveBarAccent,
                      {
                        opacity: isRecording ? 1 : 0.58,
                        transform: [{ scaleY: value }],
                      },
                    ]}
                  />
                ))}
              </View>

              <Animated.View
                pointerEvents="none"
                style={[
                  s.micPulseRing,
                  {
                    opacity: pulseOpacity,
                    transform: [{ scale: pulseScale }],
                  },
                ]}
              />
              <View style={s.transcriptShell}>
                <Text numberOfLines={3} ellipsizeMode="head" style={s.liveText}>
                  {transcriptTail}
                </Text>
              </View>

              <View style={s.controlRow}>
                <TouchableOpacity
                  style={[s.micCircle, isRecording && s.micCircleRecording, isGenerating && s.micCircleBusy]}
                  activeOpacity={0.88}
                  disabled={isGenerating}
                  onPressIn={() => {
                    if (!isGenerating && !isRecording) {
                      void startRecording();
                    }
                  }}
                  onPressOut={() => {
                    if (isRecording) {
                      void stopRecording(true);
                    }
                  }}
                  onPress={() => {
                    if (isRecording) {
                      void stopRecording(true);
                    }
                  }}
                >
                  {isGenerating ? (
                    <ActivityIndicator color="#FFFFFF" />
                  ) : isRecording ? (
                    <Square size={20} color="#FFFFFF" fill="#FFFFFF" />
                  ) : (
                    <Mic size={22} color="#FFFFFF" />
                  )}
                </TouchableOpacity>
                <Text style={s.timerText}>{isRecording ? formatTime(recordingSeconds) : isGenerating ? "识别中..." : "按住说话"}</Text>
              </View>
            </View>

            {warnings.length > 0 ? (
              <ScrollView style={s.warningScroll} contentContainerStyle={s.warningContent}>
                {warnings.map((warning, index) => (
                  <Text key={`${warning}-${index}`} style={s.warningText}>
                    • {warning}
                  </Text>
                ))}
              </ScrollView>
            ) : null}

            <Text style={s.footerHint}>
              {isGenerating
                ? "云端正在识别这段语音。"
                : isRecording
                  ? "波形会跟着音量变化。松手即可结束。"
                  : "按住麦克风说话，松手自动识别。"}
            </Text>
          </View>
        </Animated.View>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  overlay: {
    ...StyleSheet.absoluteFillObject,
    zIndex: 60,
  },
  backdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: "rgba(15,23,42,0.14)",
  },
  contentLayer: {
    flex: 1,
    alignItems: "center",
    justifyContent: "flex-start",
    paddingHorizontal: 18,
  },
  queueBadge: {
    width: "100%",
    maxWidth: 336,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: "rgba(69,47,15,0.88)",
    borderRadius: 18,
    borderWidth: 1,
    borderColor: "rgba(248,210,106,0.24)",
    paddingHorizontal: 14,
    paddingVertical: 11,
    marginBottom: 14,
  },
  queueBadgeText: {
    flex: 1,
    fontSize: 12,
    lineHeight: 18,
    color: "#FCE7B2",
    fontWeight: "600",
  },
  panelShell: {
    width: "100%",
    maxWidth: 344,
    borderRadius: 34,
    overflow: "hidden",
    borderWidth: 1.2,
    borderColor: "rgba(255,255,255,0.14)",
    shadowColor: "#000000",
    shadowOffset: { width: 0, height: 24 },
    shadowOpacity: 0.22,
    shadowRadius: 36,
    elevation: 12,
  },
  panelTint: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: "rgba(63,69,81,0.88)",
  },
  closeBtn: {
    position: "absolute",
    top: 14,
    right: 14,
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255,255,255,0.08)",
    zIndex: 2,
  },
  panelContent: {
    paddingHorizontal: 28,
    paddingTop: 20,
    paddingBottom: 22,
    alignItems: "center",
  },
  panelEyebrow: {
    fontSize: 14,
    lineHeight: 17,
    fontWeight: "800",
    color: "rgba(255,255,255,0.94)",
    letterSpacing: 0.3,
    marginBottom: 10,
  },
  recorderStage: {
    width: "100%",
    alignItems: "center",
  },
  micPulseRing: {
    position: "absolute",
    bottom: 14,
    width: 84,
    height: 84,
    borderRadius: 42,
    backgroundColor: "rgba(139,132,250,0.18)",
  },
  micCircle: {
    width: 64,
    height: 64,
    borderRadius: 32,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#316AF4",
    shadowColor: "#316AF4",
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.28,
    shadowRadius: 20,
    elevation: 8,
  },
  micCircleRecording: {
    backgroundColor: "#EF5350",
    shadowColor: "#EF5350",
  },
  micCircleBusy: {
    opacity: 0.9,
  },
  waveRow: {
    height: 52,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    marginTop: 8,
    marginBottom: 18,
  },
  waveBar: {
    width: 7,
    height: 32,
    borderRadius: 999,
    backgroundColor: "rgba(255,255,255,0.86)",
  },
  waveBarAccent: {
    backgroundColor: "#8B84FA",
    shadowColor: "#8B84FA",
    shadowOpacity: 0.55,
    shadowRadius: 10,
    elevation: 2,
  },
  timerText: {
    fontSize: 13,
    lineHeight: 16,
    fontWeight: "700",
    color: "rgba(226,232,240,0.82)",
    letterSpacing: 1,
  },
  transcriptShell: {
    width: "100%",
    minHeight: 170,
    justifyContent: "center",
    alignItems: "center",
    paddingHorizontal: 8,
    paddingBottom: 18,
  },
  liveText: {
    minHeight: 116,
    fontSize: 24,
    lineHeight: 42,
    color: "rgba(255,255,255,0.96)",
    textAlign: "center",
    fontWeight: "800",
    letterSpacing: 0.25,
  },
  controlRow: {
    width: "100%",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 14,
    marginTop: 4,
    marginBottom: 8,
  },
  warningScroll: {
    width: "100%",
    maxHeight: 96,
    marginTop: 4,
  },
  warningContent: {
    gap: 6,
  },
  warningText: {
    fontSize: 12,
    lineHeight: 18,
    color: "#FCD34D",
    textAlign: "center",
  },
  footerHint: {
    marginTop: 12,
    fontSize: 11.5,
    lineHeight: 18,
    color: "rgba(226,232,240,0.72)",
    textAlign: "center",
  },
});
