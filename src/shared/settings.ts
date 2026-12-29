import {highlights} from "./palette.js";
import { agentIcons, type AgentIcon } from "./icons.js";
/**
 * Persistent settings schema & sanitizer shared across `web` and `page` entries.
 * Stored via CodexHost `api.storage` (`$CODEXHOST_DATA_DIR/host-extension-data/tabfold/settings.json`).
 * Keeps field names (`hostTagStyles`, `workspaceIcons`, `workspaceColors`, `threadIcons`,
 * `threadDecorations`, `workingAvatarAnimation`) compatible with iCodexHost (iPad/iOS) so configs
 * can be exported/imported directly between desktop and iPad.
 */
import {
  CARD_BORDER_STYLES,
  ICON_COLOR_MODES,
  WORKING_ANIMATIONS,
  isColorTagId,
  sanitizeSticker,
  type CardBorderStyleId,
  type ColorTagId,
  type IconColorMode,
  type ThemeId,
  type WorkingAnimationId,
} from "./palette.js";
import { isTaskIconPresetId, type CustomIconStyle } from "./icons.js";
import { isHostTagIconId, type HostTagStyle } from "./host-tags.js";

export type { HostTagStyle };

export type TabColor = ColorTagId | `#${string}`;
export interface TabColorPair {
  tabBackgroundColor?: TabColor | "default";
  tabAccentColor?: TabColor;
}

export interface TabColors extends TabColorPair {
  light?: TabColorPair;
  dark?: TabColorPair;
}

export type ConversationColorMode = "project" | "project-soft" | "custom";
export type CollapsedSidebarStyle = "rail" | "wheel" | "pill" | "off";

export interface IdleTabStyle extends TabColors {
  mode: "tint" | "plain" | "custom";
}

export interface ProjectTabColors extends TabColors {
  idleTab?: IdleTabStyle;
  conversationMode?: ConversationColorMode;
  conversationColors?: TabColors;
}

export interface ThreadDecoration extends TabColors {
  idleTab?: IdleTabStyle;
  backgroundColor?: ColorTagId;
  tabColorMode?: ConversationColorMode;
  borderColor?: ColorTagId;
  borderStyle: CardBorderStyleId;
  sticker?: string;
}

export interface TabLightAppearance {
  waveStatus: boolean;
  useTabLights: boolean;
  tabLightMotion: "soft" | "clear" | "steady";
  tabRunningColor?: ColorTagId;
}

export interface TabDisplaySettings extends TabLightAppearance {
  compactTabs: boolean;
}

export interface RemuStudioSettings extends TabDisplaySettings {
  showTabClose: boolean;
  theme: ThemeId;
  workingAnimation: WorkingAnimationId;
  enableSubthreadFolding: boolean;
  openSubthreadsInFloatingWindow: boolean;
  enableSquadBar: boolean;
  deviceAlias: string;
  showProjectRow: boolean;
  showGroupTabs: boolean;
  showProjectHost: boolean;
  nativeHostUI: boolean;
  flushCanvas: boolean;
  showPanelBack: boolean;
  sidebarAgentIcons: boolean;
  compactConversationHeader: boolean;
  enableTabShortcuts: boolean;
  hideSidebarHistoryNav: boolean;
  dockHover: "all" | "single";
  dockPreview: "title" | "detail";
  collapsedSidebarStyle: CollapsedSidebarStyle;
  hideSidebarDeviceFooter: boolean;
  hideSidebarSessionHeader: boolean;
  hideSidebarHostFilter: boolean;
  hideSidebarPinned: boolean;
  sidebarGroupLimit: number;
  sidebarRecentLimit: number;
  hideSidebarGroups: boolean;
  hideSidebarWorkspaces: boolean;
  hideSidebarRecents: boolean;
  hideSidebarCustom: boolean;
  hideSidebarPanels: boolean;
  showDeviceName: boolean;
  hideSidebarHeader: boolean;
  compactSidebarCards: boolean;
  enableUnreadGlow: boolean;
  /** Group Row 1 Project tabs into spaced status segments (Pinned -> Newest Unread -> Running -> Read). */
  sortProjectTabsByStatus: boolean;
  /** Group Row 2 Conversation tabs into spaced status segments (Pinned -> Newest Unread -> Running -> Read). */
  sortThreadTabsByStatus: boolean;
  workspaceIcons: Record<string, CustomIconStyle>;
  workspaceColors: Record<string, ColorTagId>;
  groupTabColors: Record<string, TabColors>;
  workspaceTabColors: Record<string, ProjectTabColors>;
  threadIcons: Record<string, CustomIconStyle>;
  threadDecorations: Record<string, ThreadDecoration>;
  /** Matches iCodexHost `LocalDisplayCustomization.hostTagStyles` 1:1. */
  hostTagStyles: Record<string, HostTagStyle>;
  /** Pinned project keys, displayed as compact icons with an optional status marker. */
  pinnedProjects: string[];
  /** Pinned group chat room IDs. */
  pinnedGroups: string[];
  /** Hidden group chat room IDs (excluded from Row 1 group tabs). */
  hiddenGroups: string[];
  /** Pinned conversation IDs, with the same branch picker as regular conversation tabs. */
  pinnedThreads: string[];
}

export const DEFAULT_SETTINGS: RemuStudioSettings = {
  theme: "native",
  workingAnimation: "orbitalSweep",
  tabLightMotion: "soft",
  showTabClose: true,
  waveStatus: false,
  compactTabs: true,
  useTabLights: false,
  enableSubthreadFolding: true,
  openSubthreadsInFloatingWindow: true,
  enableSquadBar: true,
  deviceAlias: "",
  showProjectRow: true,
  showGroupTabs: true,
  showProjectHost: true,
  nativeHostUI: false,
  flushCanvas: true,
  showPanelBack: true,
  sidebarAgentIcons: true,
  compactConversationHeader: true,
  enableTabShortcuts: true,
  hideSidebarHistoryNav: true,
  dockHover: "all",
  dockPreview: "title",
  collapsedSidebarStyle: "rail",
  hideSidebarDeviceFooter: false,
  hideSidebarSessionHeader: false,
  hideSidebarHostFilter: false,
  hideSidebarPinned: false,
  sidebarGroupLimit: 3,
  sidebarRecentLimit: 7,
  hideSidebarGroups: false,
  hideSidebarWorkspaces: false,
  hideSidebarRecents: false,
  hideSidebarCustom: false,
  hideSidebarPanels: false,
  showDeviceName: true,
  hideSidebarHeader: true,
  compactSidebarCards: false,
  enableUnreadGlow: true,
  sortProjectTabsByStatus: false,
  sortThreadTabsByStatus: false,
  workspaceIcons: {},
  workspaceColors: {},
  groupTabColors: {},
  workspaceTabColors: {},
  threadIcons: {},
  threadDecorations: {},
  hostTagStyles: {},
  pinnedProjects: [],
  pinnedGroups: [],
  hiddenGroups: [],
  pinnedThreads: [],
};


const VALID_MODES = new Set<string>(ICON_COLOR_MODES.map((m) => m.id));
const VALID_BORDERS = new Set<string>(CARD_BORDER_STYLES.map((b) => b.id));
const VALID_ANIMS = new Set<string>(WORKING_ANIMATIONS.map((a) => a.id));

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function sanitizeCustomIcon(value: unknown): CustomIconStyle | undefined {
  if (!isRecord(value)) return undefined;
  if (!isTaskIconPresetId(value.preset) || !isColorTagId(value.color)) return undefined;
  const colorMode: IconColorMode =
    typeof value.colorMode === "string" && VALID_MODES.has(value.colorMode)
      ? (value.colorMode as IconColorMode)
      : "duotone";
  const result: CustomIconStyle = {
    preset: value.preset,
    color: value.color,
    colorMode,
  };
  if (typeof value.agentIcon === "string" && Object.prototype.hasOwnProperty.call(agentIcons, value.agentIcon)) {
    result.agentIcon = value.agentIcon as AgentIcon;
  }
  const tint = value.tint;
  result.tint = tint === "auto" || tint === "neutral" ? tint : highlights.find(([key])=>key===tint)?.[0];
  if (!result.tint) delete result.tint;
  if (isColorTagId(value.secondaryColor)) result.secondaryColor = value.secondaryColor;
  if (value.source === "manual" || value.source === "smartLocal") result.source = value.source;
  return result;
}

function sanitizeDecoration(value: unknown): ThreadDecoration | undefined {
  if (!isRecord(value)) return undefined;
  const borderStyle: CardBorderStyleId =
    typeof value.borderStyle === "string" && VALID_BORDERS.has(value.borderStyle)
      ? (value.borderStyle as CardBorderStyleId)
      : "standard";
  const backgroundColor = isColorTagId(value.backgroundColor) ? value.backgroundColor : undefined;
  const tabColorMode = readConversationMode(value.tabColorMode);
  const borderColor = isColorTagId(value.borderColor) ? value.borderColor : undefined;
  const sticker = sanitizeSticker(typeof value.sticker === "string" ? value.sticker : undefined);
  const tabColors = sanitizeTabColors(value);
  const idleTab = readIdleTab(value.idleTab);
  if (!idleTab && !backgroundColor && !tabColorMode && !tabColors && !borderColor && borderStyle === "standard" && !sticker) {
    return undefined;
  }
  const out: ThreadDecoration = { borderStyle, ...tabColors };
  if (idleTab) out.idleTab = idleTab;
  if (backgroundColor) out.backgroundColor = backgroundColor;
  if (tabColorMode) out.tabColorMode = tabColorMode;
  if (borderColor) out.borderColor = borderColor;
  if (sticker) out.sticker = sticker;
  return out;
}

function isTabColor(value: unknown): value is TabColor {
  return isColorTagId(value) || (typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value));
}

function readTabPair(raw: unknown): TabColorPair | undefined {
  if (!isRecord(raw)) return undefined;
  const pair: TabColorPair = {};
  if (raw.tabBackgroundColor === "default" || isTabColor(raw.tabBackgroundColor)) pair.tabBackgroundColor = raw.tabBackgroundColor;
  if (isTabColor(raw.tabAccentColor)) pair.tabAccentColor = raw.tabAccentColor;
  return Object.keys(pair).length ? pair : undefined;
}

function sanitizeTabColors(raw: unknown): TabColors | undefined {
  if (!isRecord(raw)) return undefined;
  const colors: TabColors = { ...readTabPair(raw) };
  for (const scheme of ["light", "dark"] as const) {
    const pair = readTabPair(raw[scheme]);
    if (pair) colors[scheme] = pair;
  }
  return Object.keys(colors).length ? colors : undefined;
}

export function tabPair(colors: TabColors | undefined, dark: boolean): TabColorPair {
  return colors?.[dark ? "dark" : "light"] ?? {
    tabBackgroundColor: colors?.tabBackgroundColor, tabAccentColor: colors?.tabAccentColor,
  };
}

function readIdleTab(value: unknown): IdleTabStyle | undefined {
  if (!isRecord(value)) return undefined;
  const mode = value.mode;
  if (mode !== "tint" && mode !== "plain" && mode !== "custom") return undefined;
  return { mode, ...sanitizeTabColors(value) };
}

function readConversationMode(value: unknown): ConversationColorMode | undefined {
  return value === "project" || value === "project-soft" || value === "custom" ? value : undefined;
}

function sanitizeWorkspaceTabColors(raw: unknown): Record<string, ProjectTabColors> {
  if (!isRecord(raw)) return {};
  const out: Record<string, ProjectTabColors> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (!key || key.length > 256) continue;
    if (!isRecord(value)) continue;
    const colors: ProjectTabColors = { ...sanitizeTabColors(value) };
    const idle = readIdleTab(value.idleTab);
    if (idle) colors.idleTab = idle;
    const mode = readConversationMode(value.conversationMode);
    const defaults = sanitizeTabColors(value.conversationColors);
    if (mode) colors.conversationMode = mode;
    if (defaults) colors.conversationColors = defaults;
    if (Object.keys(colors).length) out[key] = colors;
  }
  return out;
}

function sanitizeIconRecord(raw: unknown): Record<string, CustomIconStyle> {
  if (!isRecord(raw)) return {};
  const out: Record<string, CustomIconStyle> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (!k || k.length > 256) continue;
    const clean = sanitizeCustomIcon(v);
    if (clean) out[k] = clean;
  }
  return out;
}

function sanitizeColorRecord(raw: unknown): Record<string, ColorTagId> {
  if (!isRecord(raw)) return {};
  const out: Record<string, ColorTagId> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (!k || k.length > 256) continue;
    if (isColorTagId(v)) out[k] = v;
  }
  return out;
}

function sanitizeDecorationRecord(raw: unknown): Record<string, ThreadDecoration> {
  if (!isRecord(raw)) return {};
  const out: Record<string, ThreadDecoration> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (!k || k.length > 256) continue;
    const clean = sanitizeDecoration(v);
    if (clean) out[k] = clean;
  }
  return out;
}

function sanitizeHostTagStyles(raw: unknown): Record<string, HostTagStyle> {
  if (!isRecord(raw)) return {};
  const out: Record<string, HostTagStyle> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (!k || k.length > 256 || !isRecord(v)) continue;
    const customName =
      typeof v.customName === "string" && v.customName.trim().length > 0
        ? v.customName.trim().slice(0, 64)
        : undefined;
    const iconName = isHostTagIconId(v.iconName) ? v.iconName : undefined;
    const color = isColorTagId(v.color) ? v.color : undefined;
    if (customName || iconName || color) {
      out[k] = {
        ...(customName ? { customName } : {}),
        ...(iconName ? { iconName } : {}),
        ...(color ? { color } : {}),
      };
    }
  }
  return out;
}

function sanitizeStringList(raw: unknown, maxLen: number, rejectReserved?: ReadonlySet<string>): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (typeof item !== "string") continue;
    const key = item.trim();
    if (!key || key.length > 256 || rejectReserved?.has(key)) continue;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(key);
    if (out.length >= maxLen) break;
  }
  return out;
}

const RESERVED_HOST_KEYS = new Set(["all", "全部"]);

function sanitizePinnedProjects(raw: unknown): string[] {
  return sanitizeStringList(raw, 64);
}

function sanitizePinnedThreads(raw: unknown): string[] {
  return sanitizeStringList(raw, 128);
}

function normalizeLimit(value:unknown, fallback:number) {
  return typeof value==="number" && Number.isSafeInteger(value) && (value===-1 || value>0) ? value : fallback;
}

export function normalizeSettings(raw: unknown): RemuStudioSettings {
  if (!isRecord(raw)) return { ...DEFAULT_SETTINGS };
  // Support both `tabfold` settings and imported iCodexHost `LocalDisplayCustomization` snapshots!
  const rawAnim = raw.workingAnimation ?? raw.workingAvatarAnimation;
  const rawHosts = raw.hostTagStyles ?? raw.hostStyles;
  return {
    theme: "native",
    workingAnimation:
      typeof rawAnim === "string" && VALID_ANIMS.has(rawAnim)
        ? (rawAnim as WorkingAnimationId)
        : DEFAULT_SETTINGS.workingAnimation,
    enableSubthreadFolding:
      typeof raw.enableSubthreadFolding === "boolean"
        ? raw.enableSubthreadFolding
        : DEFAULT_SETTINGS.enableSubthreadFolding,
    openSubthreadsInFloatingWindow:
      typeof raw.openSubthreadsInFloatingWindow === "boolean"
        ? raw.openSubthreadsInFloatingWindow
        : DEFAULT_SETTINGS.openSubthreadsInFloatingWindow,
    enableSquadBar:
      typeof raw.enableSquadBar === "boolean"
        ? raw.enableSquadBar
        : DEFAULT_SETTINGS.enableSquadBar,
    deviceAlias: typeof raw.deviceAlias === "string" ? raw.deviceAlias.trim().slice(0,64) : "",
    showProjectRow: raw.showProjectRow !== false,
    showGroupTabs: raw.showGroupTabs !== false,
    showProjectHost: raw.showProjectHost !== false,
    nativeHostUI: raw.nativeHostUI === true,
    flushCanvas: raw.flushCanvas !== false,
    showPanelBack: raw.showPanelBack !== false,
    sidebarAgentIcons: raw.sidebarAgentIcons !== false,
    compactConversationHeader: raw.compactConversationHeader !== false,
    enableTabShortcuts: raw.enableTabShortcuts !== false,
    hideSidebarHistoryNav: raw.hideSidebarHistoryNav !== false,
    dockHover: raw.dockHover === "single" ? "single" : "all",
    dockPreview: raw.dockPreview === "detail" ? "detail" : "title",
    collapsedSidebarStyle:
      raw.collapsedSidebarStyle === "rail" ||
      raw.collapsedSidebarStyle === "wheel" ||
      raw.collapsedSidebarStyle === "pill" ||
      raw.collapsedSidebarStyle === "off"
        ? raw.collapsedSidebarStyle
        : DEFAULT_SETTINGS.collapsedSidebarStyle,
    hideSidebarDeviceFooter: raw.hideSidebarDeviceFooter === true,
    hideSidebarSessionHeader: raw.hideSidebarSessionHeader === true,
    hideSidebarHostFilter: raw.hideSidebarHostFilter === true,
    hideSidebarPinned: raw.hideSidebarPinned === true,
    sidebarGroupLimit: normalizeLimit(raw.sidebarGroupLimit, 3),
    sidebarRecentLimit: normalizeLimit(raw.sidebarRecentLimit, 7),
    hideSidebarGroups: raw.hideSidebarGroups === true,
    hideSidebarWorkspaces: raw.hideSidebarWorkspaces === true,
    hideSidebarRecents: raw.hideSidebarRecents === true,
    hideSidebarCustom: raw.hideSidebarCustom === true,
    hideSidebarPanels: raw.hideSidebarPanels === true,
    showDeviceName: raw.showDeviceName !== false,
    hideSidebarHeader: raw.hideSidebarHeader !== false,
    compactSidebarCards:
      typeof raw.compactSidebarCards === "boolean"
        ? raw.compactSidebarCards
        : DEFAULT_SETTINGS.compactSidebarCards,
    enableUnreadGlow:
      typeof raw.enableUnreadGlow === "boolean"
        ? raw.enableUnreadGlow
        : DEFAULT_SETTINGS.enableUnreadGlow,
    showTabClose: raw.showTabClose !== false,
    waveStatus: raw.waveStatus === true,
    compactTabs: raw.compactTabs !== false,
    useTabLights: raw.useTabLights === true,
    tabLightMotion: raw.tabLightMotion === "clear" || raw.tabLightMotion === "steady" ? raw.tabLightMotion : "soft",
    ...(isColorTagId(raw.tabRunningColor) ? { tabRunningColor: raw.tabRunningColor } : {}),
    sortProjectTabsByStatus:
      typeof raw.sortProjectTabsByStatus === "boolean"
        ? raw.sortProjectTabsByStatus
        : DEFAULT_SETTINGS.sortProjectTabsByStatus,
    sortThreadTabsByStatus:
      typeof raw.sortThreadTabsByStatus === "boolean"
        ? raw.sortThreadTabsByStatus
        : DEFAULT_SETTINGS.sortThreadTabsByStatus,
    workspaceIcons: sanitizeIconRecord(raw.workspaceIcons),
    workspaceColors: sanitizeColorRecord(raw.workspaceColors),
    groupTabColors: sanitizeWorkspaceTabColors(raw.groupTabColors),
    workspaceTabColors: sanitizeWorkspaceTabColors(raw.workspaceTabColors),
    threadIcons: Object.fromEntries(Object.entries(sanitizeIconRecord(raw.threadIcons)).filter(([, v]) => v.source !== "smartLocal" || v.agentIcon)),
    threadDecorations: sanitizeDecorationRecord(raw.threadDecorations),
    hostTagStyles: sanitizeHostTagStyles(rawHosts),
    pinnedProjects: sanitizePinnedProjects(raw.pinnedProjects),
    pinnedGroups: sanitizeStringList(raw.pinnedGroups, 64),
    hiddenGroups: sanitizeStringList(raw.hiddenGroups, 128),
    pinnedThreads: sanitizePinnedThreads(raw.pinnedThreads),
  };
}

export function serializeSettings(settings: RemuStudioSettings): Record<string, unknown> {
  // Include `workingAvatarAnimation` alias on export so iCodexHost (iPad/iOS) reads it cleanly too.
  return JSON.parse(
    JSON.stringify({
      ...settings,
      workingAvatarAnimation: settings.workingAnimation,
    }),
  ) as Record<string, unknown>;
}
