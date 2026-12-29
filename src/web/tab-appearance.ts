import { getColorMeta, type ColorTagId } from "../shared/palette.js";
import { tabPair, type TabColor, type ProjectTabColors, type TabDisplaySettings, type TabLightAppearance, type ThreadDecoration } from "../shared/settings.js";
import type { TabStatusKind } from "./tab-sorting.js";

export type TabLightState = Exclude<TabStatusKind, "">;

/** Artwork sizes in CSS pixels. The header and both appearance previews share them. */
const TAB_ICONS = {
  standard: { custom: 16, agent: 16, chat: 15 },
  compact: { custom: 14, agent: 13, chat: 13 },
} as const;

export function tabIconSizes(compact: boolean) {
  return compact ? TAB_ICONS.compact : TAB_ICONS.standard;
}

/** Keep separators, menu items and the appearance preview on the same palette. */
export function applyTabLightPalette(el: HTMLElement, appearance: TabLightAppearance): void {
  el.classList.toggle("remu-use-tab-lights", appearance.useTabLights);
  if (appearance.tabRunningColor) {
    el.style.setProperty("--remu-tab-running-color", getColorMeta(appearance.tabRunningColor).swatch);
  }
}

export function createTabLight(state: TabLightState, appearance: TabLightAppearance): HTMLElement {
  const dot = document.createElement("span");
  dot.className = `remu-status-dot remu-thread-activity is-${state}`;
  if (appearance.waveStatus && (state === "running" || state === "awaiting-subs")) dot.classList.add("remu-wave");
  dot.dataset.remuLightMotion = appearance.tabLightMotion;
  dot.setAttribute("aria-hidden", "true");
  applyTabLightPalette(dot, appearance);
  return dot;
}

/** Projects, branches and pending requests use symbols in the standard UI. */
export function createTabStatus(state: TabLightState, appearance: TabDisplaySettings): HTMLElement {
  if (appearance.useTabLights || (appearance.waveStatus && (state === "running" || state === "awaiting-subs"))) return createTabLight(state, appearance);
  const marker = document.createElement("span");
  marker.className = `remu-tab-status is-${state}`;
  marker.setAttribute("aria-hidden", "true");
  return marker;
}

/** List rows used plain theme dots before the optional tab palette. */
export function createTabListStatus(state: TabLightState, appearance?: TabLightAppearance): HTMLElement {
  if (appearance?.useTabLights) return createTabLight(state, appearance);
  const dot = document.createElement("span");
  dot.className = `remu-status-dot is-${state}`;
  dot.setAttribute("aria-hidden", "true");
  return dot;
}

export interface ProjectTabAppearance {
  colors?: ProjectTabColors;
}

function swatch(color: TabColor | "default" | undefined): string | undefined {
  return color && color !== "default" ? (color.startsWith("#") ? color : getColorMeta(color as ColorTagId).swatch) : undefined;
}

export function conversationTabMode(decoration?: Partial<ThreadDecoration>): ThreadDecoration["tabColorMode"] {
  if (decoration?.tabColorMode) return decoration.tabColorMode;
  // Older versions saved custom tab colors without a mode.
  if (decoration?.tabBackgroundColor || decoration?.tabAccentColor || decoration?.light || decoration?.dark) return "custom";
  return undefined;
}

// Older profiles used separate fill and accent colors. Use the saved accent for the rounded background.
export function applyProjectTabColors(tab:HTMLElement, project:ProjectTabAppearance, enabled:boolean, dark:boolean) {
  if (!enabled) return;
  const pair = tabPair(project.colors,dark);
  const color = swatch(pair.tabAccentColor) ?? swatch(pair.tabBackgroundColor);
  if (color) {
    tab.style.setProperty("--remu-tab-accent",color);
    tab.dataset.remuHighlight = "";
  }
}

export function applyConversationTabColors(tab:HTMLElement, decoration:Partial<ThreadDecoration>|undefined,
  project:ProjectTabAppearance, enabled:boolean, dark:boolean) {
  const colors = conversationTabMode(decoration)==="custom" ? decoration : project.colors;
  applyProjectTabColors(tab,{colors},enabled,dark);
}
