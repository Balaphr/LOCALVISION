import { createElement, useCallback, useEffect, useState } from "react";
import { MoiIcon, type MoiIconName } from "./components/MoiIcon";

export const MOI_THEME_MODES = ["day", "night", "light"] as const;
export type MoiThemeMode = (typeof MOI_THEME_MODES)[number];

export const MOI_THEME_STORAGE_KEY = "moi-book-theme";
export const MOI_THEME_EVENT = "moi-book-theme-change";

export const MOI_THEME_OPTIONS: ReadonlyArray<{
  mode: MoiThemeMode;
  label: string;
  icon: MoiIconName;
  description: string;
}> = [
  { mode: "day", label: "Day", icon: "sun", description: "Warm ivory daylight palette" },
  { mode: "night", label: "Night", icon: "moon", description: "Soft dusk warm palette; still light" },
  { mode: "light", label: "Light", icon: "sparkles", description: "Soft ivory and gold palette" }
];

const isMoiThemeMode = (value: unknown): value is MoiThemeMode =>
  typeof value === "string" && (MOI_THEME_MODES as readonly string[]).includes(value);

export function readMoiThemeMode(): MoiThemeMode {
  try {
    const stored = typeof window === "undefined" ? null : window.localStorage.getItem(MOI_THEME_STORAGE_KEY);
    if (isMoiThemeMode(stored)) return stored;
  } catch { /* Storage can be unavailable in private browsing. */ }
  return "light";
}

export function applyMoiThemeMode(mode: MoiThemeMode): void {
  if (typeof document === "undefined") return;
  // The attribute is namespaced so LocalVision keeps its own theme.
  document.documentElement.dataset.moiTheme = mode;
}

export function writeMoiThemeMode(mode: MoiThemeMode): void {
  try {
    if (typeof window !== "undefined") window.localStorage.setItem(MOI_THEME_STORAGE_KEY, mode);
  } catch { /* The visual preference still works without storage. */ }
  applyMoiThemeMode(mode);
  if (typeof window !== "undefined") {
    window.dispatchEvent(new window.CustomEvent(MOI_THEME_EVENT, { detail: { mode } }));
  }
}

/**
 * Shared, device-level Moi Book preference. It is deliberately separate from
 * the account-scoped voice settings stored on the server.
 */
export function useMoiThemeMode(enabled = true): readonly [MoiThemeMode, (mode: MoiThemeMode) => void] {
  const [mode, setMode] = useState<MoiThemeMode>(() => readMoiThemeMode());

  useEffect(() => {
    if (enabled) applyMoiThemeMode(mode);
  }, [enabled, mode]);

  useEffect(() => {
    if (!enabled || typeof window === "undefined") return;
    const sync = (event: Event) => {
      const detail = (event as Event & { detail?: { mode?: unknown } }).detail;
      setMode(isMoiThemeMode(detail?.mode) ? detail.mode : readMoiThemeMode());
    };
    window.addEventListener(MOI_THEME_EVENT, sync);
    return () => window.removeEventListener(MOI_THEME_EVENT, sync);
  }, [enabled]);

  const update = useCallback((next: MoiThemeMode) => {
    if (!isMoiThemeMode(next)) return;
    setMode(next);
    writeMoiThemeMode(next);
  }, []);

  return [mode, update] as const;
}

interface MoiThemeSwitcherProps {
  mode: MoiThemeMode;
  onChange: (mode: MoiThemeMode) => void;
  className?: string;
  compact?: boolean;
}

/** A small, keyboard-accessible three-way colour control. */
export function MoiThemeSwitcher({ mode, onChange, className = "", compact = false }: MoiThemeSwitcherProps) {
  return createElement(
    "div",
    {
      className: `moi-theme-switcher${compact ? " moi-theme-switcher-compact" : ""}${className ? ` ${className}` : ""}`,
      role: "group",
      "aria-label": "Moi Book colour theme"
    },
    MOI_THEME_OPTIONS.map((option) => createElement(
      "button",
      {
        key: option.mode,
        type: "button",
        className: `moi-theme-option${mode === option.mode ? " active" : ""}`,
        "data-theme": option.mode,
        "aria-pressed": mode === option.mode,
        "aria-label": `${option.label} theme — ${option.description}`,
        title: option.description,
        onClick: () => onChange(option.mode)
      },
      createElement(MoiIcon, { name: option.icon, size: 14, className: "moi-theme-option-icon" }),
      createElement("span", { className: "moi-theme-option-label" }, option.label)
    ))
  );
}
