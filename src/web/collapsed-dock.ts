import { DockPreview } from "./dock-preview.js";
import { sidebarSlots } from "./sidebar-limits.js";
import { createIconTileElement, type CustomIconStyle } from "../shared/icons.js";
import { tr, type StudioLocale } from "../shared/i18n.js";
import type { CollapsedSidebarStyle, RemuStudioSettings } from "../shared/settings.js";
import { createHarnessIconElement, createUiIconSvg, type HarnessIconSpec } from "../shared/ui-icons.js";
import { readCurrentDeviceInfo, triggerDeviceSwitcher, type DeviceInfo } from "./device-label.js";
import type { DomBridge } from "./dom-marks.js";
import type { GroupTab } from "./group-tabs.js";
import type { SidebarIndex } from "./sidebar-index.js";
import { dockRecents, readDockRecents } from "./dock-recents.js";
import type { SessionSummary } from "./session-list.js";
import { applyConversationTabColors, createTabStatus, type TabLightState } from "./tab-appearance.js";

export interface CollapsedDockItem {
  kind: "group" | "thread";
  id: string;
  title: string;
  subtitle?: string;
  active: boolean;
  status: TabLightState | "";
  avatarUrl?: string;
  customIcon?: CustomIconStyle;
  agentSpec?: HarnessIconSpec;
  projectKey?: string;
}

export interface CollapsedDockCallbacks {
  getGroups(): { rooms: readonly GroupTab[]; active: string | null };
  openGroup(roomId: string): void;
  openThread(threadId: string, projectKey?: string): void;
  agentSpec(threadId: string, fallback?: string): HarnessIconSpec;
  refreshDock?(): void;
  threadStatus(threadId: string): TabLightState | "";
  setCollapsedStyle(style: CollapsedSidebarStyle): void;
}

const STATUS_WEIGHT: Record<TabLightState | "", number> = {
  waiting: 4,
  running: 3,
  "awaiting-subs": 3,
  done: 2,
  "": 0,
};

function styleName(locale: StudioLocale, style: CollapsedSidebarStyle): string {
  if (style === "rail") return tr(locale, "dockStyleRail");
  if (style === "wheel") return tr(locale, "dockStyleWheel");
  if (style === "pill") return tr(locale, "dockStylePill");
  return tr(locale, "dockStyleOff");
}

function styleGlyph(style: CollapsedSidebarStyle): string {
  if (style === "wheel") {
    return '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 4a8 8 0 0 1 0 16Z"/><circle cx="15" cy="7" r="1.5" fill="currentColor" stroke="none"/><circle cx="18" cy="12" r="1.5" fill="currentColor" stroke="none"/><circle cx="15" cy="17" r="1.5" fill="currentColor" stroke="none"/></svg>';
  }
  if (style === "pill") {
    return '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="7" y="3" width="10" height="18" rx="5"/><circle cx="12" cy="8" r="1.3" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.3" fill="currentColor" stroke="none"/><circle cx="12" cy="16" r="1.3" fill="currentColor" stroke="none"/></svg>';
  }
  return '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2.5"/><path d="M9 4v16"/><path d="M5.5 9h1M5.5 12h1M5.5 15h1"/></svg>';
}

const SETTINGS_GEAR_SVG =
  '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.85 1 1.51 1H21a2 2 0 0 1 0 4h-.09c-.66 0-1.25.4-1.51 1Z"/></svg>';

const DEVICE_SVG =
  '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="12" rx="2"/><path d="M2 20h20"/></svg>';

// Match the thin sidebar glyphs used by Search and the device switcher.
const PANELS_SVG =
  '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" aria-hidden="true"><rect x="1.25" y="2.25" width="13.5" height="11.5" rx="2.5"/><path d="M6 2.75v10.5M3.45 5.35h.45m-.45 2.4h.45m-.45 2.4h.45"/></svg>';

// Tolerate brief pointer exits at the edge without delaying entry.
const DRAWER_EXIT_MS = 55;

const CHEVRON_RIGHT_SVG =
  '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg>';

function clickNativeExpand(doc: Document): boolean {
  const btn = doc.querySelector<HTMLButtonElement>(
    '[data-cx-region="sidebar"] button:is([aria-label="打开侧边栏"], [aria-label="Open sidebar" i]), [data-shell-leading] button:is([aria-label="打开侧边栏"], [aria-label="Open sidebar" i])',
  );
  if (!btn || btn.disabled) return false;
  btn.click();
  return true;
}

function clickNativeSearch(doc: Document): boolean {
  const btn =
    doc.querySelector<HTMLButtonElement>('[data-cx-region="sidebar"] button[class*="searchButton"]') ??
    doc.querySelector<HTMLButtonElement>(
      '[data-cx-region="sidebar"] button:is([aria-label*="搜索"], [aria-label*="Search" i])',
    );
  if (!btn || btn.disabled) return false;
  btn.click();
  return true;
}

interface NativePanelEntry {
  label: string;
  active: boolean;
  svgHtml: string;
  button: HTMLButtonElement;
}

function readNativePanels(doc: Document): NativePanelEntry[] {
  const buttons = doc.querySelectorAll<HTMLButtonElement>(
    '[data-cx-region="sidebar"] nav[class*="panelList"] button',
  );
  const out: NativePanelEntry[] = [];
  for (const btn of buttons) {
    const label =
      btn.getAttribute("aria-label")?.trim() ||
      btn.querySelector<HTMLElement>('[class*="panelTitle"]')?.textContent?.trim() ||
      btn.textContent?.trim() ||
      "";
    if (!label) continue;
    const svg = btn.querySelector("svg");
    const active =
      btn.getAttribute("aria-current") === "page" ||
      btn.getAttribute("aria-pressed") === "true" ||
      /panelActive/i.test(btn.className);
    out.push({
      label,
      active,
      svgHtml: svg ? svg.outerHTML : PANELS_SVG,
      button: btn,
    });
  }
  return out;
}

function clickNativeSettings(doc: Document): boolean {
  const area = doc.querySelector<HTMLElement>('[data-cx-region="sidebar"] [class*="settingsArea"]');
  const btn =
    area?.querySelector<HTMLButtonElement>('button[data-slot="settings.trigger"]') ??
    area?.querySelector<HTMLButtonElement>('[data-slot="settings.trigger"] button') ??
    area?.querySelector<HTMLButtonElement>('button:has([data-slot="settings.trigger"])') ??
    area?.querySelector<HTMLButtonElement>('button:is([aria-label*="设置"], [aria-label*="Settings" i])') ??
    Array.from(area?.querySelectorAll<HTMLButtonElement>("button") ?? []).at(-1) ??
    null;
  if (btn && !btn.disabled) {
    btn.click();
    return true;
  }
  const isMac = /mac|iphone|ipad/i.test(navigator.platform || navigator.userAgent);
  const evt = new KeyboardEvent("keydown", {
    key: ",",
    code: "Comma",
    metaKey: isMac,
    ctrlKey: !isMac,
    bubbles: true,
    cancelable: true,
  });
  (doc.activeElement instanceof HTMLElement ? doc.activeElement : doc.body).dispatchEvent(evt);
  return true;
}

export class CollapsedDockController {
  private recentRows: SessionSummary[] = [];
  private recentRequest?: AbortController;
  private recentTimer?: number;
  private nextRead = 0;

  private refreshRecents(doc: Document): void {
    if (!this.callbacks.refreshDock || this.recentRequest || doc.hidden) return;
    if (Date.now() < this.nextRead) {
      if (this.recentTimer === undefined) this.recentTimer = window.setTimeout(() => {
        this.recentTimer = undefined;
        this.refreshRecents(doc);
      }, this.nextRead - Date.now());
      return;
    }
    const controller = new AbortController();
    this.recentRequest = controller;
    const timeout = window.setTimeout(() => controller.abort(), 8000);
    void readDockRecents(controller.signal, doc.baseURI).then(rows => {
      if (controller.signal.aborted) return;
      this.recentRows = rows;
      this.callbacks.refreshDock?.();
    }).catch(() => {
      // Keep the last good list on transient host errors.
    }).finally(() => {
      window.clearTimeout(timeout);
      if (this.recentRequest === controller) {
        this.recentRequest = undefined;
        this.nextRead = Date.now() + 5000;
      }
    });
  }

  private mount: { container: HTMLElement; dispose(): void } | null = null;
  private preview = new DockPreview();
  private single = false;
  private menuEl: HTMLElement | null = null;
  private lastSig = "";
  private readonly drawerButtons = new WeakMap<CollapsedDockItem, HTMLButtonElement>();
  private renderedStyle: CollapsedSidebarStyle | "" = "";
  private isOpen = false;
  private isPointerInside = false;
  private pinnedForPopover = false;
  private popoverCleanup: (() => void) | null = null;
  private hoverTimer: number | null = null;
  private wheelOffset = 0;
  private locale: StudioLocale = "zh-CN";
  private style: CollapsedSidebarStyle = "rail";
  private lastItems: { groups: CollapsedDockItem[]; threads: CollapsedDockItem[] } = { groups: [], threads: [] };
  private readonly onDocPointerDown = (e: PointerEvent) => {
    if (!this.preview.contains(e.target)) this.preview.hide();
    if (this.menuEl && e.target instanceof Node && !this.menuEl.contains(e.target)) {
      this.closeMenu();
    }
  };
  private readonly onDocKeyDown = (e: KeyboardEvent) => {
    if (e.key === "Escape") {
      this.preview.hide();
      this.closeMenu();
      this.setOpen(false);
    }
  };

  constructor(
    private readonly dom: DomBridge,
    private readonly callbacks: CollapsedDockCallbacks,
  ) {
    document.addEventListener("pointerdown", this.onDocPointerDown, true);
    window.addEventListener("keydown", this.onDocKeyDown, true);
  }

  private isCollapsed(doc: Document): boolean {
    const app = doc.querySelector<HTMLElement>('[data-cx-region="app"]');
    if (!app || app.hasAttribute("data-phone")) return false;
    if (app.matches("[data-sidebar-collapsed], [data-sidebar-zero], [data-sidebar-hidden]")) return true;
    const sb = doc.querySelector<HTMLElement>('[data-cx-region="sidebar"]');
    return Boolean(sb && /collapsed/i.test(sb.className));
  }

  sync(opts: {
    doc: Document;
    settings: RemuStudioSettings;
    index: SidebarIndex;
    activeSessionId?: string;
    deviceInfo?: DeviceInfo | null;
    isDark: boolean;
    locale: StudioLocale;
  }): void {
    const { doc, settings, index, activeSessionId, isDark, locale } = opts;
    this.locale = locale;
    this.style = settings.collapsedSidebarStyle;

    // Freeze dock DOM during invisible holdCollapsedRail transitions (no blink or teardown!).
    const appEl = doc.querySelector<HTMLElement>('[data-cx-region="app"]');
    if (appEl?.classList.contains("remu-hold-rail")) return;

    if (this.style === "off" || !this.isCollapsed(doc)) {
      this.teardown();
      return;
    }

    this.refreshRecents(doc);
    const { rooms, active: activeGroupId } = this.callbacks.getGroups();
    const hiddenGroups = new Set(settings.hiddenGroups);
    const groupItems: CollapsedDockItem[] = rooms
      .filter((r) => !hiddenGroups.has(r.id) || activeGroupId === r.id)
      .slice(0, this.style === "wheel" ? 12 : undefined)
      .map((r) => ({
        kind: "group",
        id: r.id,
        title: r.title,
        subtitle: r.hostName
          ? `${tr(locale, "groupChatPrefix")} · ${r.hostName}`
          : tr(locale, "groupChatPrefix"),
        active: activeGroupId === r.id,
        status: r.status ?? "",
        avatarUrl: r.avatarUrl,
      }));

    const recent = dockRecents(index, this.recentRows, settings.pinnedThreads,
      activeGroupId === null ? activeSessionId : undefined);
    const threadItems = recent.slice(0, this.style === "wheel" ? 12 : undefined).map((row): CollapsedDockItem => {
      const title = row.title || tr(locale, "untitledThread");
      const label = row.projectKey && index.projects.get(row.projectKey)?.label;
      return {
        kind: "thread", id: row.id, title, active: row.active,
        subtitle: label && label !== title ? label : undefined,
        status: this.callbacks.threadStatus(row.id),
        customIcon: settings.threadIcons[row.id],
        agentSpec: this.callbacks.agentSpec(row.id, row.harnessId),
        projectKey: row.projectKey,
      };
    });

    const deviceInfo = settings.showDeviceName
      ? (opts.deviceInfo ?? readCurrentDeviceInfo(settings.deviceAlias, doc))
      : null;
    // The native panel menu reads its own live entries on open. Its selection
    // must not invalidate the drawer or serialize every panel SVG on each sync.
    const sig = JSON.stringify([
      this.style,
      isDark,
      locale,
      settings.dockHover, settings.dockPreview, settings.sidebarGroupLimit, settings.sidebarRecentLimit,
      settings.showDeviceName,
      settings.useTabLights,
      settings.waveStatus,
      settings.tabLightMotion, settings.tabRunningColor,
      deviceInfo?.label ?? "",
      groupItems.map(g => [g.id, g.title, g.subtitle, g.avatarUrl]),
      threadItems.map(t => [t.id, t.title, t.projectKey, t.subtitle, t.customIcon, t.agentSpec,
        settings.threadDecorations[t.id], settings.workspaceTabColors[t.projectKey ?? ""]]),
      // The wheel also renders the aggregate status on its hub.
      this.style === "wheel" ? [...groupItems, ...threadItems].map(t => [t.active, t.status]) : null,
    ]);

    if (sig === this.lastSig && this.mount?.container.isConnected && this.mount.container.parentElement === appEl) {
      if (this.style === "wheel") return;
      if (this.updateDrawerState(this.lastItems.groups, groupItems, settings) &&
          this.updateDrawerState(this.lastItems.threads, threadItems, settings)) return;
    }
    this.lastItems = { groups: groupItems, threads: threadItems };
    if (!this.preview.engaged || this.renderedStyle!==this.style) this.preview.hide();
    const single = this.style !== "wheel" && settings.dockHover === "single";
    if (this.renderedStyle !== this.style || this.single !== single) this.popoverCleanup?.();
    if (this.single !== single) {
      this.single = single;
      this.setOpen(false);
    }
    this.lastSig = sig;

    const app = appEl ?? doc.body;
    if (!this.mount || !this.mount.container.isConnected || this.mount.container.parentElement !== app) {
      this.mount?.dispose();
      this.mount = this.dom.mount(app, "append");
      this.renderedStyle = "";
      if (!this.mount) return;
    }

    const root = this.mount.container;
    root.className = `remu-collapsed-dock is-style-${this.style}${this.isOpen ? " is-open" : ""}`;
    root.dataset.remuDockStyle = this.style;
    root.onpointerenter = () => this.refreshRecents(doc);
    root.oncontextmenu = (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.openStyleMenu(e.clientX, e.clientY, doc);
    };

    if (this.style === "wheel") {
      this.renderedStyle = "wheel";
      this.renderWheel(root, doc, settings, deviceInfo, isDark, locale);
    } else {
      this.renderDrawerDock(root, doc, settings, deviceInfo, isDark, locale);
    }
  }

  dismissPreview(): void { this.preview.hide(); this.closeMenu(); }

  private setOpen(next: boolean, delay = 0): void {
    if (this.hoverTimer !== null) {
      window.clearTimeout(this.hoverTimer);
      this.hoverTimer = null;
    }
    const apply = () => {
      this.hoverTimer = null;
      this.isOpen = next;
      this.mount?.container.classList.toggle("is-open", next);
    };
    if (delay > 0) this.hoverTimer = window.setTimeout(apply, delay);
    else apply();
  }

  private buildItemIcon(item: CollapsedDockItem, settings: RemuStudioSettings, isDark: boolean, size = 24): HTMLElement {
    const wrap = document.createElement("span");
    wrap.className = "remu-dock-av";
    if (item.kind === "group") {
      if (item.avatarUrl) {
        const img = document.createElement("img");
        img.src = item.avatarUrl;
        img.alt = "";
        img.width = size;
        img.height = size;
        img.draggable = false;
        img.onerror = () => {
          img.remove();
          wrap.prepend(createUiIconSvg("chat", Math.round(size * 0.6)));
        };
        wrap.append(img);
      } else {
        wrap.classList.add("is-fallback");
        wrap.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" aria-hidden="true"><circle cx="9" cy="8" r="3.5"/><path d="M2 20v-1a7 6 0 0 1 14 0v1M16 5a3.5 3.5 0 0 1 0 6.6M18 14a6 6 0 0 1 4 6"/></svg>';
      }
    } else if (item.customIcon) {
      if (item.active) wrap.classList.add("is-active");
      applyConversationTabColors(wrap,settings.threadDecorations[item.id],
        {colors:settings.workspaceTabColors[item.projectKey ?? ""]},true,isDark);
      wrap.append(createIconTileElement(item.customIcon, { size: size - 2, shape: "circle", isDark }));
    } else {
      wrap.append(createHarnessIconElement({ ...(item.agentSpec ?? {}), size: size - 4 }));
    }

    this.updateStatus(wrap, item.status, settings);
    return wrap;
  }

  private updateStatus(wrap: HTMLElement, status: CollapsedDockItem["status"], settings: RemuStudioSettings) {
    const old = wrap.querySelector(".remu-dock-status-pip");
    if (!status) {
      old?.remove();
      return;
    }
    const badge = old ?? document.createElement("span");
    badge.className = "remu-dock-status-pip";
    badge.replaceChildren(createTabStatus(status, settings));
    if (!old) wrap.append(badge);
  }

  // Keep the button, image, focus, preview target and scroll position intact.
  private updateDrawerState(previous: CollapsedDockItem[], next: CollapsedDockItem[], settings: RemuStudioSettings): boolean {
    for (let i = 0; i < next.length; i++) {
      const item = previous[i], value = next[i];
      if (item.active === value.active && item.status === value.status) continue;
      const btn = this.drawerButtons.get(item);
      const icon = btn?.querySelector<HTMLElement>(".remu-dock-av");
      if (!btn?.isConnected || !icon) return false;
      if (item.active !== value.active) {
        item.active = value.active;
        btn.classList.toggle("is-active", item.active);
        if (item.customIcon) icon.classList.toggle("is-active", item.active);
      }
      if (item.status !== value.status) {
        item.status = value.status;
        this.updateStatus(icon, item.status, settings);
      }
    }
    return true;
  }

  private activateItem(item: CollapsedDockItem): void {
    this.closeMenu();
    // In wheel mode close smoothly on pick; in rail/pill keep drawer steady while cursor stays
    // inside so switching across multiple groups/chats never snaps shut and bounces back open!
    if (this.style === "wheel") this.setOpen(false);
    if (item.kind === "group") this.callbacks.openGroup(item.id);
    else this.callbacks.openThread(item.id, item.projectKey);
  }

  private makeDockAction(
    actionId: string,
    labelText: string,
    tooltip: string,
    iconNode: string | Element,
    onClick: () => void,
    extraClass = "",
  ): HTMLButtonElement {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = extraClass ? `remu-dock-action ${extraClass}` : "remu-dock-action";
    btn.dataset.remuDockAction = actionId;
    btn.title = tooltip;
    btn.setAttribute("aria-label", tooltip);
    const ic = document.createElement("span");
    ic.className = "remu-dock-action-ic";
    if (typeof iconNode === "string") ic.innerHTML = iconNode;
    else ic.append(iconNode);
    const lbl = document.createElement("span");
    lbl.className = "remu-dock-title";
    lbl.textContent = labelText;
    btn.append(ic, lbl);
    btn.onpointerdown = (e) => {
      if (e.button === 0) e.preventDefault();
    };
    btn.onclick = (e) => {
      e.stopPropagation();
      onClick();
    };
    return btn;
  }

  /** Renders Mode A ("rail") and Mode C ("pill") — updates in place so the drawer never snaps/bounces. */
  private renderDrawerDock(
    root: HTMLElement,
    doc: Document,
    settings: RemuStudioSettings,
    deviceInfo: DeviceInfo | null,
    isDark: boolean,
    locale: StudioLocale,
  ): void {
    const canReuse =
      (this.renderedStyle === "rail" || this.renderedStyle === "pill") &&
      root.firstElementChild?.classList.contains("remu-dock-panel");

    let panel: HTMLElement;
    let head: HTMLElement;
    let scroll: HTMLElement;
    let foot: HTMLElement;

    if (canReuse) {
      panel = root.firstElementChild as HTMLElement;
      head = panel.querySelector<HTMLElement>(".remu-dock-head")!;
      scroll = panel.querySelector<HTMLElement>(".remu-dock-scroll")!;
      foot = panel.querySelector<HTMLElement>(".remu-dock-foot")!;
    } else {
      panel = document.createElement("nav");
      panel.className = "remu-dock-panel";
      panel.addEventListener("pointerenter", () => {
        this.isPointerInside = true;
        if (!this.single) this.setOpen(true);
      });
      panel.addEventListener("pointerleave", () => {
        this.preview.dismissSoon();
        this.isPointerInside = false;
        if (!this.menuEl && !this.pinnedForPopover) this.setOpen(false, DRAWER_EXIT_MS);
      });
      panel.addEventListener("focusin", () => { if (!this.single) this.setOpen(true); });
      panel.addEventListener("focusout", (e) => {
        if (this.isPointerInside || this.menuEl || this.pinnedForPopover) return;
        if (!(e.relatedTarget instanceof Node) || !panel.contains(e.relatedTarget)) {
          this.setOpen(false, DRAWER_EXIT_MS);
        }
      });
      head = document.createElement("div");
      head.className = "remu-dock-head";
      scroll = document.createElement("div");
      scroll.className = "remu-dock-scroll";
      scroll.addEventListener("scroll",()=>{if(!this.preview.engaged)this.preview.hide();},true);
      foot = document.createElement("div");
      foot.className = "remu-dock-foot";
      panel.append(head, scroll, foot);
      root.replaceChildren(panel);
    }

    this.renderedStyle = this.style;
    panel.setAttribute("aria-label", styleName(locale, this.style));

    // Top section: CodexHost panels row (opens unhidden panels + Expand Sidebar to right) + Search.
    const brandBtn = this.makeDockAction(
      "panels",
      "CodexHost",
      "CodexHost",
      PANELS_SVG,
      () => {
        this.openPanelsMenuToRight(doc, panel, brandBtn);
      },
      "remu-dock-brand",
    );
    const brandChev = document.createElement("span");
    brandChev.className = "remu-dock-chev";
    brandChev.innerHTML = CHEVRON_RIGHT_SVG;
    brandBtn.append(brandChev);

    head.replaceChildren(
      brandBtn,
      this.makeDockAction(
        "search",
        tr(locale, "dockSearch"),
        tr(locale, "dockSearch"),
        createUiIconSvg("search", 14),
        () => {
          this.setOpen(false);
          clickNativeSearch(doc);
        },
      ),
    );

    // Middle scrollable items (preserve scroll position across in-place updates!)
    const prevScroll = scroll.scrollTop;
    const scrollNodes: HTMLElement[] = [];

    const [groupSlots,threadSlots] = sidebarSlots(this.lastItems.groups.length,this.lastItems.threads.length,
      settings.sidebarGroupLimit,settings.sidebarRecentLimit);
    const positions = new Map<HTMLElement,number>();
    const addSection = (headingText: string, items: CollapsedDockItem[], slots: number) => {
      if (!items.length) return;
      const headEl = document.createElement("div");
      headEl.className = "remu-dock-sec";
      headEl.textContent = headingText;
      const list = document.createElement("div");
      list.className = "remu-dock-list";
      list.dataset.list = items[0].kind;
      list.style.setProperty("--remu-slots", String(Math.min(slots,items.length)));
      const old = scroll.querySelector<HTMLElement>('[data-list="'+items[0].kind+'"]');
      const changedTop = items[0].kind === "thread" &&
        old?.querySelector<HTMLElement>("[data-remu-dock-item]")?.dataset.remuDockItem !== "thread:" + items[0].id;
      if (old?.scrollTop && (!changedTop || this.isPointerInside)) positions.set(list,old.scrollTop);
      scrollNodes.push(headEl,list);

      for (const item of items) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = `remu-dock-item${item.active ? " is-active" : ""}`;
        btn.dataset.remuDockItem = `${item.kind}:${item.id}`;
        this.drawerButtons.set(item, btn);
        btn.setAttribute("aria-label",item.subtitle ? item.title+" · "+item.subtitle : item.title);
        const show = () => {
          if (this.menuEl || this.pinnedForPopover || (!this.single && settings.dockPreview==="title")) return;
          this.preview.show(btn,item,settings.dockPreview==="detail",locale,!this.single,()=>this.activateItem(item));
        };
        btn.onpointerenter = show;
        btn.onpointerleave = () => this.preview.dismissSoon();
        btn.onfocus = show;
        btn.onblur = () => this.preview.dismissSoon();
        btn.append(this.buildItemIcon(item, settings, isDark, 24));

        const textWrap = document.createElement("span");
        textWrap.className = "remu-dock-text";
        const titleEl = document.createElement("span");
        titleEl.className = "remu-dock-title";
        titleEl.textContent = item.title;
        textWrap.append(titleEl);
        if (settings.dockPreview==="detail" && item.subtitle) {
          const sub = document.createElement("span");
          sub.className = "remu-dock-sub";
          sub.textContent = item.subtitle;
          textWrap.append(sub);
        }
        btn.append(textWrap);
        btn.onpointerdown = (e) => {
          if (e.button === 0) e.preventDefault();
        };
        btn.onclick = (e) => {
          e.stopPropagation();
          this.activateItem(item);
        };
        list.append(btn);
      }
    };

    addSection(tr(locale, "dockGroupsHeading"), this.lastItems.groups, groupSlots);
    if (this.lastItems.groups.length && this.lastItems.threads.length) {
      const sep = document.createElement("div");
      sep.className = "remu-dock-sep";
      scrollNodes.push(sep);
    }
    addSection(tr(locale, "dockRecentsHeading"), this.lastItems.threads, threadSlots);
    scroll.replaceChildren(...scrollNodes);
    if (prevScroll > 0) scroll.scrollTop = prevScroll;
    for (const [list,top] of positions) list.scrollTop = top;

    // Bottom footer: Device (opens computer list to right) + Settings gear
    const footChildren: HTMLElement[] = [];
    if (deviceInfo?.label) {
      const devBtn = this.makeDockAction(
        "device",
        deviceInfo.label,
        tr(locale, "switchDeviceTitle", { name: deviceInfo.fullName }),
        DEVICE_SVG,
        () => {
          this.openDevicePopoverToRight(doc, panel, devBtn);
        },
        "remu-dock-device",
      );
      const chev = document.createElement("span");
      chev.className = "remu-dock-chev";
      chev.innerHTML = CHEVRON_RIGHT_SVG;
      devBtn.append(chev);
      footChildren.push(devBtn);
    }
    footChildren.push(
      this.makeDockAction(
        "settings",
        tr(locale, "dockSettings"),
        tr(locale, "dockSettings"),
        SETTINGS_GEAR_SVG,
        () => {
          this.setOpen(false);
          clickNativeSettings(doc);
        },
      ),
    );
    foot.replaceChildren(...footChildren);
  }

  /** Opens a submenu cleanly to the RIGHT of the dock listing all native CodexHost panels (Plugins, Roles, etc.). */
  private openPanelsMenuToRight(doc: Document, panel: HTMLElement, triggerBtn: HTMLElement): void {
    this.popoverCleanup?.();
    this.popoverCleanup = null;
    this.closeMenu();

    const panels = readNativePanels(doc);
    if (!this.single) this.setOpen(true);

    const menu = document.createElement("div");
    menu.className = "remu-context-menu remu-dock-panels-menu";
    menu.setAttribute("role", "menu");
    menu.dataset.remuAnchoredRight = "1";

    for (const entry of panels) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.setAttribute("role", "menuitem");
      btn.dataset.remuDockPanelItem = entry.label;
      if (entry.active) btn.classList.add("is-active");
      const ic = document.createElement("span");
      ic.className = "remu-ctx-icon";
      ic.innerHTML = entry.svgHtml;
      const tx = document.createElement("span");
      tx.className = "remu-ctx-item-label";
      tx.textContent = entry.label;
      btn.append(ic, tx);
      if (entry.active) {
        const chk = document.createElement("span");
        chk.className = "remu-ctx-check";
        chk.append(createUiIconSvg("check", 12));
        btn.append(chk);
      }
      btn.onclick = () => {
        this.closeMenu();
        this.setOpen(false);
        entry.button.click();
      };
      menu.append(btn);
    }

    if (panels.length > 0) {
      const sep = document.createElement("div");
      sep.className = "remu-ctx-sep";
      menu.append(sep);
    }
    const expBtn = document.createElement("button");
    expBtn.type = "button";
    expBtn.setAttribute("role", "menuitem");
    expBtn.dataset.remuDockPanelItem = "__expand__";
    const expIc = document.createElement("span");
    expIc.className = "remu-ctx-icon";
    expIc.append(createUiIconSvg("sidebar", 14));
    const expTx = document.createElement("span");
    expTx.className = "remu-ctx-item-label";
    expTx.textContent = tr(this.locale, "dockExpandSidebar");
    expBtn.append(expIc, expTx);
    expBtn.onclick = () => {
      this.closeMenu();
      this.setOpen(false);
      clickNativeExpand(doc);
    };
    menu.append(expBtn);

    doc.body.append(menu);
    this.menuEl = menu;

    const pRect = panel.getBoundingClientRect();
    const bRect = triggerBtn.getBoundingClientRect();
    const mRect = menu.getBoundingClientRect();
    const vw = doc.defaultView?.innerWidth || window.innerWidth;
    const vh = doc.defaultView?.innerHeight || window.innerHeight;
    const targetRight = this.single ? pRect.right : Math.max(pRect.right, pRect.left + 244);
    const left = Math.max(8, Math.min(Math.round(targetRight + 8), vw - mRect.width - 12));
    // Anchor top-aligned with the top "codex HOST" button (falling back cleanly inside viewport)
    const top = Math.max(12, Math.min(Math.round(bRect.top), vh - mRect.height - 12));
    menu.style.left = `${left}px`;
    menu.style.top = `${top}px`;
    menu.style.zIndex = "125";
  }

  /** Opens CodexHost's native computer switcher popover and anchors it cleanly to the RIGHT of the dock
   *  using CSS custom properties + !important so React's subsequent layout pass can never snap it back! */
  private openDevicePopoverToRight(doc: Document, panel: HTMLElement, triggerBtn: HTMLElement): void {
    this.popoverCleanup?.();
    this.popoverCleanup = null;
    this.closeMenu();

    const docEl = doc.documentElement;
    const existingMenus = new Set(doc.querySelectorAll<HTMLElement>('[role="menu"], [class*="_menu_hkmxq_"]'));
    this.pinnedForPopover = true;
    if (!this.single) this.setOpen(true);

    const applyVars = (menuHeight = 320, menuWidth = 248) => {
      const pRect = panel.getBoundingClientRect();
      const bRect = triggerBtn.getBoundingClientRect();
      const vw = doc.defaultView?.innerWidth || window.innerWidth;
      const vh = doc.defaultView?.innerHeight || window.innerHeight;
      const targetRight = this.single ? pRect.right : Math.max(pRect.right, pRect.left + 244);
      const left = Math.max(8, Math.min(Math.round(targetRight + 8), vw - menuWidth - 12));
      const top = Math.max(12, Math.min(Math.round(bRect.bottom - menuHeight), vh - menuHeight - 12));
      docEl.style.setProperty("--remu-comp-menu-left", `${left}px`);
      docEl.style.setProperty("--remu-comp-menu-top", `${top}px`);
      docEl.setAttribute("data-remu-comp-popover-right", "");
    };

    // Pre-apply CSS anchor BEFORE clicking native trigger so Frame 1 is already anchored to the RIGHT!
    applyVars();
    triggerDeviceSwitcher(doc);

    const findMenu = (): HTMLElement | null => {
      const byClass = [...doc.querySelectorAll<HTMLElement>('[class*="_menu_hkmxq_"]')]
        .find((el) => !existingMenus.has(el) && el.isConnected);
      if (byClass) return byClass;
      return [...doc.querySelectorAll<HTMLElement>('[role="menu"]')]
        .find((el) => !existingMenus.has(el) && !el.classList.contains("remu-context-menu") && el.isConnected) ?? null;
    };

    const refineFromMenu = (menu: HTMLElement) => {
      const r = menu.getBoundingClientRect();
      if (r.height > 20 && r.width > 20) applyVars(r.height, r.width);
      menu.dataset.remuAnchoredRight = "1";
    };

    let tracked: HTMLElement | null = null;
    let settled = false;
    const onTransitionEnd = () => {
      if (tracked?.isConnected) refineFromMenu(tracked);
      else applyVars();
    };
    panel.addEventListener("transitionend", onTransitionEnd);
    const stop = () => {
      if (settled) return;
      settled = true;
      obs.disconnect();
      panel.removeEventListener("transitionend", onTransitionEnd);
      window.clearTimeout(fallbackTimer);
      docEl.removeAttribute("data-remu-comp-popover-right");
      docEl.style.removeProperty("--remu-comp-menu-left");
      docEl.style.removeProperty("--remu-comp-menu-top");
      this.pinnedForPopover = false;
      this.popoverCleanup = null;
      if (!this.isPointerInside && !this.menuEl) this.setOpen(false, DRAWER_EXIT_MS);
    };

    const sync = () => {
      if (!tracked || !tracked.isConnected) {
        const found = findMenu();
        if (found) {
          tracked = found;
          refineFromMenu(tracked);
          window.requestAnimationFrame(() => { if (tracked?.isConnected) refineFromMenu(tracked); });
        } else if (tracked) {
          stop();
        }
      } else {
        refineFromMenu(tracked);
      }
    };

    const obs = new MutationObserver(sync);
    obs.observe(doc.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-placed", "class"] });
    const fallbackTimer = window.setTimeout(() => {
      if (!tracked) stop();
    }, 1500);
    this.popoverCleanup = stop;
    window.requestAnimationFrame(sync);
    window.setTimeout(sync, 40);
  }

  /** Renders Mode B ("wheel") — sleek left-edge semicircle radial dial with hover preview & wheel rotation. */
  private renderWheel(
    root: HTMLElement,
    doc: Document,
    settings: RemuStudioSettings,
    deviceInfo: DeviceInfo | null,
    isDark: boolean,
    locale: StudioLocale,
  ): void {
    const zone = document.createElement("div");
    zone.className = "remu-wheel-zone";

    const nub = document.createElement("button");
    nub.type = "button";
    nub.className = "remu-wheel-nub";
    nub.setAttribute("aria-label", tr(locale, "dockStyleWheel"));
    nub.title = tr(locale, "dockStyleWheel");

    const allItems = [...this.lastItems.groups, ...this.lastItems.threads];
    const highestStatus = allItems.reduce<TabLightState | "">((best, item) =>
      STATUS_WEIGHT[item.status] > STATUS_WEIGHT[best] ? item.status : best, "");
    if (highestStatus) {
      const pip = document.createElement("span");
      pip.className = "remu-wheel-nub-status";
      pip.append(createTabStatus(highestStatus, settings));
      nub.append(pip);
    }
    const bar = document.createElement("span");
    bar.className = "remu-wheel-nub-bar";
    nub.append(bar);
    nub.onclick = (e) => {
      e.stopPropagation();
      this.setOpen(!this.isOpen);
    };

    const dial = document.createElement("div");
    dial.className = "remu-wheel-dial";

    const ring = document.createElement("div");
    ring.className = "remu-wheel-ring";
    dial.append(ring);

    const tip = document.createElement("div");
    tip.className = "remu-wheel-tip";
    const showTip = (title: string, sub?: string) => {
      tip.replaceChildren();
      const t = document.createElement("div");
      t.className = "remu-wheel-tip-title";
      t.textContent = title;
      tip.append(t);
      if (sub) {
        const s = document.createElement("div");
        s.className = "remu-wheel-tip-sub";
        s.textContent = sub;
        tip.append(s);
      }
      tip.classList.add("is-visible");
    };
    const hideTip = () => tip.classList.remove("is-visible");

    // Center hub: Settings button (right-click wheel to switch style)
    const hub = document.createElement("div");
    hub.className = "remu-wheel-hub";
    const hubBtn = document.createElement("button");
    hubBtn.type = "button";
    hubBtn.className = "remu-wheel-hub-btn";
    hubBtn.dataset.remuDockAction = "settings";
    hubBtn.innerHTML = SETTINGS_GEAR_SVG;
    hubBtn.title = tr(locale, "dockSettings");
    hubBtn.setAttribute("aria-label", tr(locale, "dockSettings"));
    hubBtn.onpointerenter = () => showTip(tr(locale, "dockSettings"), deviceInfo?.label || undefined);
    hubBtn.onpointerleave = hideTip;
    hubBtn.onclick = (e) => {
      e.stopPropagation();
      this.setOpen(false);
      clickNativeSettings(doc);
    };
    hub.append(hubBtn);
    dial.append(hub);

    const nodesLayer = document.createElement("div");
    nodesLayer.className = "remu-wheel-nodes";
    dial.append(nodesLayer);

    const cx = 148;
    const cy = 148;
    type InnerEntry =
      | { kind: "device"; info: DeviceInfo }
      | { kind: "group"; item: CollapsedDockItem };
    const innerEntries: InnerEntry[] = [
      ...(deviceInfo ? [{ kind: "device" as const, info: deviceInfo }] : []),
      ...this.lastItems.groups.slice(0, deviceInfo ? 3 : 4).map((item) => ({ kind: "group" as const, item })),
    ];
    const outerThreads = this.lastItems.threads;
    const outerActions: Array<{
      id: string;
      title: string;
      sub: string;
      svg: Element;
      run: () => void;
    }> = [
      {
        id: "search",
        title: tr(locale, "dockSearch"),
        sub: "",
        svg: createUiIconSvg("search", 15),
        run: () => { this.setOpen(false); clickNativeSearch(doc); },
      },
      {
        id: "expand",
        title: tr(locale, "dockExpandSidebar"),
        sub: deviceInfo?.label || "",
        svg: createUiIconSvg("sidebar", 15),
        run: () => { this.setOpen(false); clickNativeExpand(doc); },
      },
    ];

    const renderNodes = () => {
      nodesLayer.replaceChildren();
      const innerCount = innerEntries.length;
      innerEntries.forEach((entry, i) => {
        const span = innerCount > 1 ? 108 : 0;
        const deg = innerCount > 1 ? -span / 2 + (span * i) / (innerCount - 1) : 0;
        const rad = (deg * Math.PI) / 180;
        const r = 74;
        const btn = document.createElement("button");
        btn.type = "button";
        btn.style.left = `${Math.round(cx + Math.cos(rad) * r)}px`;
        btn.style.top = `${Math.round(cy + Math.sin(rad) * r)}px`;
        if (entry.kind === "device") {
          btn.className = "remu-wheel-node is-inner is-action";
          btn.dataset.remuDockAction = "device";
          btn.setAttribute("aria-label", entry.info.label);
          btn.innerHTML = DEVICE_SVG;
          btn.onpointerenter = () => showTip(entry.info.label, tr(locale, "switchDeviceTitle", { name: entry.info.fullName }));
          btn.onpointerleave = hideTip;
          btn.onclick = (e) => { e.stopPropagation(); triggerDeviceSwitcher(doc); };
        } else {
          btn.className = `remu-wheel-node is-inner${entry.item.active ? " is-active" : ""}`;
          btn.dataset.remuDockItem = `group:${entry.item.id}`;
          btn.setAttribute("aria-label", entry.item.title);
          btn.append(this.buildItemIcon(entry.item, settings, isDark, 26));
          btn.onpointerenter = () => showTip(entry.item.title, entry.item.subtitle);
          btn.onpointerleave = hideTip;
          btn.onclick = (e) => { e.stopPropagation(); this.activateItem(entry.item); };
        }
        nodesLayer.append(btn);
      });

      const totalOuter = outerThreads.length + outerActions.length;
      const visibleCount = Math.min(totalOuter, 7);
      const maxOffset = Math.max(0, totalOuter - visibleCount);
      if (this.wheelOffset > maxOffset) this.wheelOffset = maxOffset;
      if (this.wheelOffset < 0) this.wheelOffset = 0;

      const combined = [
        ...outerThreads.map((item) => ({ kind: "item" as const, item })),
        ...outerActions.map((act) => ({ kind: "action" as const, act })),
      ];
      const slice = combined.slice(this.wheelOffset, this.wheelOffset + visibleCount);
      const outerSpan = slice.length > 1 ? Math.min(144, (slice.length - 1) * 24) : 0;
      const rOuter = 122;

      slice.forEach((entry, i) => {
        const deg = slice.length > 1 ? -outerSpan / 2 + (outerSpan * i) / (slice.length - 1) : 0;
        const rad = (deg * Math.PI) / 180;
        const btn = document.createElement("button");
        btn.type = "button";
        btn.style.left = `${Math.round(cx + Math.cos(rad) * rOuter)}px`;
        btn.style.top = `${Math.round(cy + Math.sin(rad) * rOuter)}px`;
        if (entry.kind === "item") {
          btn.className = `remu-wheel-node is-outer${entry.item.active ? " is-active" : ""}`;
          btn.dataset.remuDockItem = `thread:${entry.item.id}`;
          btn.setAttribute("aria-label", entry.item.title);
          btn.append(this.buildItemIcon(entry.item, settings, isDark, 24));
          const scrollHint = maxOffset > 0 ? ` · ${tr(locale, "dockWheelHint")}` : "";
          btn.onpointerenter = () => showTip(entry.item.title, (entry.item.subtitle || tr(locale, "dockRecentsHeading")) + scrollHint);
          btn.onpointerleave = hideTip;
          btn.onclick = (e) => { e.stopPropagation(); this.activateItem(entry.item); };
        } else {
          btn.className = "remu-wheel-node is-outer is-action";
          btn.dataset.remuDockAction = entry.act.id;
          btn.setAttribute("aria-label", entry.act.title);
          btn.append(entry.act.svg);
          btn.onpointerenter = () => showTip(entry.act.title, entry.act.sub || undefined);
          btn.onpointerleave = hideTip;
          btn.onclick = (e) => { e.stopPropagation(); entry.act.run(); };
        }
        nodesLayer.append(btn);
      });
    };

    renderNodes();

    dial.addEventListener("wheel", (e: WheelEvent) => {
      const total = outerThreads.length + outerActions.length;
      if (total <= 7) return;
      e.preventDefault();
      this.wheelOffset += e.deltaY > 0 ? 1 : -1;
      renderNodes();
    }, { passive: false });

    zone.addEventListener("pointerenter", () => this.setOpen(true, 45));
    zone.addEventListener("pointerleave", () => {
      if (!this.menuEl) {
        hideTip();
        this.setOpen(false, 220);
      }
    });

    zone.append(nub, dial, tip);
    root.replaceChildren(zone);
  }

  private openStyleMenu(x: number, y: number, doc: Document): void {
    this.closeMenu();
    const menu = document.createElement("div");
    menu.className = "remu-context-menu remu-dock-style-menu";
    menu.setAttribute("role", "menu");

    const styles: CollapsedSidebarStyle[] = ["rail", "wheel", "pill", "off"];
    for (const st of styles) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.setAttribute("role", "menuitem");
      btn.dataset.remuDockStyleOption = st;
      const ic = document.createElement("span");
      ic.className = "remu-ctx-icon";
      ic.innerHTML = styleGlyph(st);
      const tx = document.createElement("span");
      tx.className = "remu-ctx-item-label";
      tx.textContent = styleName(this.locale, st);
      btn.append(ic, tx);
      if (st === this.style) {
        const chk = document.createElement("span");
        chk.className = "remu-ctx-check";
        chk.append(createUiIconSvg("check", 12));
        btn.append(chk);
      }
      btn.onclick = () => {
        this.closeMenu();
        this.setOpen(false);
        this.callbacks.setCollapsedStyle(st);
      };
      menu.append(btn);
    }

    doc.body.append(menu);
    this.menuEl = menu;
    const r = menu.getBoundingClientRect();
    menu.style.left = `${Math.max(8, Math.min(x, window.innerWidth - r.width - 8))}px`;
    menu.style.top = `${Math.max(8, Math.min(y, window.innerHeight - r.height - 8))}px`;
  }

  private closeMenu(): void {
    this.menuEl?.remove();
    this.menuEl = null;
  }

  private teardown(): void {
    this.recentRequest?.abort();
    this.recentRequest = undefined;
    window.clearTimeout(this.recentTimer);
    this.recentTimer = undefined;
    this.nextRead = 0;
    this.preview.hide();
    if (this.hoverTimer !== null) {
      window.clearTimeout(this.hoverTimer);
      this.hoverTimer = null;
    }
    this.popoverCleanup?.();
    this.popoverCleanup = null;
    this.closeMenu();
    this.isOpen = false;
    this.isPointerInside = false;
    this.pinnedForPopover = false;
    this.lastSig = "";
    this.renderedStyle = "";
    this.mount?.dispose();
    this.mount = null;
  }

  dispose(): void {
    document.removeEventListener("pointerdown", this.onDocPointerDown, true);
    window.removeEventListener("keydown", this.onDocKeyDown, true);
    this.teardown();
  }
}
