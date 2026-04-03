import { useCallback, useRef } from "react";
import {
  Animated,
  PanResponder,
  StyleSheet,
  View,
} from "react-native";
import * as Haptics from "expo-haptics";
import { Plus } from "lucide-react-native";
import { colors } from "../lib/theme";

interface SuperFABProps {
  readonly onCreateTask: () => void;
  readonly onSmartInput: () => void;
}

const FAB_SIZE = 58;
const LONG_PRESS_DELAY = 280;

export default function SuperFAB({ onCreateTask, onSmartInput }: SuperFABProps) {
  const longPressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isLongPress = useRef(false);
  const smartTriggeredRef = useRef(false);

  const clearTimer = useCallback(() => {
    if (longPressTimer.current) {
      clearTimeout(longPressTimer.current);
      longPressTimer.current = null;
    }
  }, []);

  const panResponder = PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: () => false,
    onPanResponderGrant: () => {
      smartTriggeredRef.current = false;
      isLongPress.current = false;
      longPressTimer.current = setTimeout(() => {
        isLongPress.current = true;
        smartTriggeredRef.current = true;
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
        onSmartInput();
      }, LONG_PRESS_DELAY);
    },
    onPanResponderRelease: () => {
      clearTimer();
      if (smartTriggeredRef.current) {
        // Long press already triggered smart input
        smartTriggeredRef.current = false;
        isLongPress.current = false;
        return;
      }
      // Short press → create task
      isLongPress.current = false;
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      onCreateTask();
    },
    onPanResponderTerminate: () => {
      clearTimer();
      smartTriggeredRef.current = false;
      isLongPress.current = false;
    },
  });

  return (
    <View style={s.container} pointerEvents="box-none">
      <Animated.View style={s.fab} {...panResponder.panHandlers}>
        <Plus size={34} strokeWidth={2.05} color="#FFFFFF" />
      </Animated.View>
    </View>
  );
}

const s = StyleSheet.create({
  container: {
    alignItems: "center",
    justifyContent: "center",
    zIndex: 999,
  },
  fab: {
    width: FAB_SIZE,
    height: FAB_SIZE,
    borderRadius: FAB_SIZE / 2,
    backgroundColor: colors.brand,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 4,
    borderColor: "rgba(255,255,255,0.98)",
    shadowColor: colors.brand,
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.36,
    shadowRadius: 24,
    elevation: 8,
  },
});
