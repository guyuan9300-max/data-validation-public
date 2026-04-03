/**
 * Design tokens aligned with Gemini framework.
 * Primary brand: #2563EB (blue-600) + accent: #F97316 (orange-500)
 */

export const colors = {
  // Brand (blue-600 family)
  brand: "#2563EB",
  brandLight: "#3B82F6",
  brandDark: "#1D4ED8",
  brandBg: "rgba(37,99,235,0.08)",
  brandBg2: "rgba(37,99,235,0.14)",
  brandRing: "rgba(37,99,235,0.24)",

  // Accent (orange-500 family)
  accent: "#F97316",
  accentLight: "#FB923C",
  accentDark: "#EA580C",
  accentBg: "rgba(249,115,22,0.08)",
  accentBg2: "rgba(249,115,22,0.14)",

  // Background & Surface
  background: "#F5F6F8",
  surface: "#FFFFFF",
  surfaceSecondary: "#F6F8FB",
  surfaceDone: "#F8FAFC",
  panel: "#1C1D33",
  panelSecondary: "#2A2C43",
  softBlueSurface: "#EEF5FF",
  softBlueSurfaceStrong: "#E2EDFD",
  softBlueText: "#9BBEFF",
  busySurface: "#FFF0F3",

  // Text
  text: "#1F2937",
  textSecondary: "#6E7787",
  textTertiary: "#A8B0BF",
  textOnBrand: "#FFFFFF",

  // Border
  border: "#E5E7EB",
  borderLight: "#ECEFF3",
  borderFocus: "#2563EB",
  divider: "#EAEFF5",
  headerPill: "#EDF3FC",

  // Priority
  priorityHigh: "#F43F5E",
  priorityHighBg: "#FFF1F2",
  priorityHighBorder: "#FFE4E6",
  priorityNormal: "#F97316",
  priorityNormalBg: "#FFF7ED",
  priorityNormalBorder: "#FFEDD5",
  priorityLow: "#64748B",
  priorityLowBg: "#F1F5F9",
  priorityLowBorder: "#E2E8F0",

  // Status
  statusTodo: "#94A3B8",
  statusDoing: "#2563EB",
  statusDone: "#10B981",
  statusDoneBg: "#ECFDF5",
  statusDoneBorder: "#D1FAE5",

  // Semantic
  error: "#EF4444",
  warning: "#F59E0B",
  success: "#10B981",
  info: "#2563EB",

  // Event line
  eventLine: "#64748B",
  eventLineBg: "#F8FAFC",
  eventLineBorder: "#E2E8F0",

  // Client
  clientBg: "#EFF6FF",
  clientBorder: "#DBEAFE",
  clientText: "#1D4ED8",
} as const;

export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 28,
  xxxl: 36,
} as const;

export const fontSize = {
  xs: 10,
  sm: 12,
  md: 14,
  lg: 16,
  xl: 18,
  xxl: 22,
  title: 28,
} as const;

export const borderRadius = {
  sm: 6,
  md: 10,
  lg: 16,
  xl: 24,
  xxl: 30,
  full: 9999,
} as const;

export const shadow = {
  card: {
    shadowColor: "#0F172A",
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.035,
    shadowRadius: 8,
    elevation: 1,
  },
  softCard: {
    shadowColor: "#111827",
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.024,
    shadowRadius: 10,
    elevation: 1,
  },
  elevated: {
    shadowColor: "#2563EB",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.18,
    shadowRadius: 12,
    elevation: 4,
  },
  fab: {
    shadowColor: "#2563EB",
    shadowOffset: { width: 0, height: 7 },
    shadowOpacity: 0.18,
    shadowRadius: 16,
    elevation: 5,
  },
  phone: {
    shadowColor: "#000000",
    shadowOffset: { width: 0, height: 32 },
    shadowOpacity: 0.28,
    shadowRadius: 64,
    elevation: 18,
  },
} as const;
