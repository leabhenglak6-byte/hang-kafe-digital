// Platform-neutral design tokens inspired by Packsy (high-contrast dark mode
// with color-blocked hero cards, pill navigation, and emerald/indigo/amber/coral status).
// Consumed by Next.js (Web) and React Native / Expo (Android & iOS).
export const tokens = {
  color: {
    // Dark canvas & elevated surfaces
    background: "#111113",
    surface: "#1B1B1F",
    surfaceAlt: "#24242A",
    surfaceBorder: "#2E2E35",

    // Light mode counterparts
    lightBackground: "#F5F5F7",
    lightSurface: "#FFFFFF",
    lightBorder: "#E5E5EA",

    // Typography
    text: "#F5F5F7",
    textMuted: "#9E9EA7",
    textSubtle: "#6E6E77",
    inkDark: "#141416",

    // Signature Packsy hero & status accents
    indigo: "#7277FF",
    amber: "#F5CE58",
    coral: "#EE6B5B",
    emerald: "#2ECC71",
    mint: "#C6D8CC",

    // Semantic aliases
    accent: "#FFFFFF",
    accentWarm: "#F5CE58",
    accentIndigo: "#7277FF",
    border: "#2E2E35",
    success: "#2ECC71",
    warning: "#F5CE58",
    error: "#EE6B5B",
    info: "#7277FF",
    offlineBg: "#33221F",
  },
  space: {
    xs: 4,
    small: 8,
    medium: 16,
    large: 24,
    xl: 32,
  },
  radius: {
    sm: 10,
    md: 16,
    lg: 22,
    xl: 28,
    pill: 9999,
  },
  touchTarget: {
    minHeight: 44,
    posButtonHeight: 54,
  },
  font: {
    sans: "system-ui, -apple-system, BlinkMacSystemFont, 'SF Pro Display', 'Segoe UI', 'Noto Sans Khmer', sans-serif",
    serif: "system-ui, -apple-system, 'Segoe UI', sans-serif",
    khmer: "'Noto Sans Khmer', NotoKhmer, sans-serif",
    mono: "ui-monospace, SFMono-Regular, Menlo, monospace",
  },
} as const;

export type DesignTokens = typeof tokens;
