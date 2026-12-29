import type { TabDisplaySettings } from "../shared/settings.js";
import { holdCollapsedRail } from "./project-chat.js";
import { createTabStatus, type TabLightState } from "./tab-appearance.js";

const expandSelector = '[data-cx-region="sidebar"] button:is([aria-label="打开侧边栏"], [aria-label="Open sidebar" i]), [data-shell-leading] button:is([aria-label="打开侧边栏"], [aria-label="Open sidebar" i])';
const collapseSelector = '[data-cx-region="sidebar"] button:is([aria-label="收起侧边栏"], [aria-label="Collapse sidebar" i])';

export interface GroupTab {
  id: string;
  title: string;
  avatarUrl?: string;
  status?: TabLightState | "";
  isRemote?: boolean;
  hostName?: string;
}

const rowSelector = '[data-cx-region="sidebar"] [data-group-room-id]';
const heading = '[data-sidebar-group-chats][aria-expanded]';

const placementKey = "tabfold:group-positions:v1";
const RPC_COOLDOWN_MS = 15000;

type Position = { id: string; before: number };

const GROUP_STATUS_MAP: Record<string, TabLightState> = {
  ongoing: "running",
  running: "running",
  warning: "waiting",
  waiting: "waiting",
  done: "done",
  unread: "done",
};

function loadPositions(): Position[] {
  try {
    const data = JSON.parse(localStorage.getItem(placementKey) || "[]");
    if (Array.isArray(data)) return data.filter(p => typeof p?.id === "string" && Number.isInteger(p.before) && p.before >= 0);
  } catch { /* Restricted storage or invalid snapshot. */ }
  return [];
}

function resolveRpcAvatarUrl(avatar: unknown, baseURI: string): string | undefined {
  if (typeof avatar !== "string" || !avatar) return undefined;
  if (avatar.startsWith("builtin:")) {
    const name = avatar.slice(8).trim();
    if (!name || /[^a-zA-Z0-9._-]/u.test(name)) return undefined;
    try { return new URL(`./group-avatars/builtin/${encodeURIComponent(name)}.webp?v=1`, baseURI).href; }
    catch { return undefined; }
  }
  if (avatar.startsWith("custom:")) {
    const name = avatar.slice(7).trim();
    if (!name || /[^a-zA-Z0-9._-]/u.test(name)) return undefined;
    try { return new URL(`./group-avatars/custom/${encodeURIComponent(name)}`, baseURI).href; }
    catch { return undefined; }
  }
  return undefined;
}

function readRowGroup(row: HTMLElement): GroupTab | null {
  const id = row.dataset.groupRoomId;
  const titleEl = row.querySelector<HTMLElement>(':scope > [class*="title"]');
  const title = titleEl?.textContent?.trim();
  if (!id || !title) return null;
  const avatarSlot = row.querySelector<HTMLElement>(':scope > [class*="avatarSlot"]');
  const img = avatarSlot?.querySelector<HTMLImageElement>("img[src]");
  const avatarUrl = img?.getAttribute("src") || undefined;
  const statusEl = row.querySelector<HTMLElement>("[data-group-status]");
  const rawStatus = statusEl?.dataset.groupStatus?.trim().toLowerCase() ?? "";
  const status: TabLightState | "" = GROUP_STATUS_MAP[rawStatus] ?? "";
  const isRemote = Boolean(avatarSlot?.querySelector("[data-group-remote-globe]"));
  const fullTitle = titleEl?.getAttribute("title") ?? "";
  const hostMatch = isRemote && fullTitle.includes(" · ") ? fullTitle.split(" · ").slice(1).join(" · ").trim() : undefined;
  return { id, title, avatarUrl, status, isRemote, hostName: hostMatch };
}

export class GroupTabs {
  private positions = loadPositions();

  // Count ordinary projects before each group. Pins have their own strip.
  remember(tabs: HTMLElement[]) {
    let count = 0;
    const positions: Position[] = [];
    for (const tab of tabs) {
      const id = tab.dataset.remuGroupId;
      if (id) positions.push({ id, before: count });
      else count++;
    }
    const visible = new Set(positions.map(p => p.id));
    this.positions = [...positions, ...this.positions.filter(p => !visible.has(p.id))].slice(0, 500);
    try { localStorage.setItem(placementKey, JSON.stringify(this.positions)); }
    catch { /* Retain the order for this window. */ }
  }

  arrange(strip: HTMLElement) {
    const projects = strip.querySelectorAll<HTMLElement>("[data-remu-project-key]");
    const groups = new Map([...strip.querySelectorAll<HTMLElement>("[data-remu-group-id]")].map(el => [el.dataset.remuGroupId, el]));
    if (!groups.size) return;
    const ordered = this.positions.filter(p => groups.has(p.id)).sort((a,b) => a.before - b.before);
    const known = new Set(ordered.map(p => p.id));
    let next: Element | null = [...groups].find(([id]) => !known.has(id!))?.[1] ?? null;
    let slot = projects.length;
    for (const pos of ordered.reverse()) {
      const el = groups.get(pos.id)!;
      if (pos.before < slot) {
        slot = pos.before;
        next = projects[slot];
      }
      if (el.nextElementSibling !== next) strip.insertBefore(el, next);
      next = el;
    }
  }

  rooms: GroupTab[] = [];
  active: string | null = null;
  private pendingActive: { id: string | null; until: number } | null = null;
  private request?: AbortController;
  private gapTimer?: number;

  get awaitingGroupPage(): boolean {
    return this.pendingActive?.id != null && Date.now() < this.pendingActive.until;
  }
  private retryAfter = 0;
  private navigation = 0;
  private openingCollapsed = false;
  private queuedCollapsedId: string | null = null;

  setPendingActive(id: string | null): void {
    this.active = id;
    this.pendingActive = { id, until: Date.now() + 700 };
  }

  sync(doc: Document, enabled: boolean, refresh: () => void) {
    const domActive = enabled ? doc.querySelector<HTMLElement>('[data-group-chat-page]')?.dataset.groupChatPage ?? null : null;
    if (!enabled) {
      this.pendingActive = null;
      this.active = null;
      this.dispose();
      this.rooms = [];
      return;
    }
    window.clearTimeout(this.gapTimer);
    if (this.pendingActive) {
      if (domActive === this.pendingActive.id || Date.now() >= this.pendingActive.until) {
        this.pendingActive = null;
        this.active = domActive;
      } else {
        this.active = this.pendingActive.id;
        // Recheck even if navigation was cancelled and no further mutation arrives.
        if (!domActive && this.pendingActive.id !== null)
          this.gapTimer = window.setTimeout(refresh, Math.max(1, this.pendingActive.until - Date.now() + 1));
      }
    } else {
      this.active = domActive;
    }
    // Off-screen navigation mounts only a subset of rows. Track the active
    // page above, but keep the last complete list until the rail is restored.
    if (this.openingCollapsed || doc.querySelector('[data-cx-region="app"].remu-hold-rail')) return;
    const entries = new Map<string, GroupTab>();
    const expanded = doc.querySelector(heading)?.getAttribute("aria-expanded") === "true";
    for (const row of doc.querySelectorAll<HTMLElement>(rowSelector)) {
      const room = readRowGroup(row);
      if (room) {
        const prev = entries.get(room.id);
        // Prefer the richer row if duplicated across Pinned and Groups.
        if (!prev || (!prev.avatarUrl && room.avatarUrl) || (!prev.status && room.status)) {
          entries.set(room.id, room);
        }
      }
    }
    if (expanded) {
      this.request?.abort();
      this.request = undefined;
      this.retryAfter = 0;
      this.rooms = [...entries.values()];
      return;
    }
    // A collapsed sidebar unmounts its rows. Retain previous room metadata and refresh via RPC.
    for (const room of this.rooms) if (!entries.has(room.id)) entries.set(room.id, room);
    this.rooms = [...entries.values()];
    if (this.request || Date.now() < this.retryAfter || doc.hidden || !/^https?:$/.test(doc.location.protocol)) return;
    this.retryAfter = Date.now() + RPC_COOLDOWN_MS;
    const controller = this.request = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 8000);
    const fetchRooms = async (): Promise<unknown[] | null> => {
      try {
        const res = await fetch(new URL("./api/codexhost/groups/list", doc.baseURI), {
          method: "POST", mode: "same-origin", credentials: "same-origin", signal: controller.signal,
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            type: "client-request",
            rpcId: `remu-groups-${Date.now()}`,
            method: "codexhost/groups/list",
            payload: { args: {} },
          }),
        });
        if (res.ok) {
          const data = await res.json();
          const list = data?.result?.value?.rooms ?? data?.result?.rooms;
          if (Array.isArray(list)) return list;
        }
      } catch {
        // Fall through to legacy RPC endpoint.
      }
      const res = await fetch(new URL("./api/ch/v1/rpc", doc.baseURI), {
        method: "POST", mode: "same-origin", credentials: "same-origin", signal: controller.signal,
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ method: "codexhost/groups/list", params: {} }),
      });
      if (!res.ok) return null;
      const data = await res.json();
      const list = data?.result?.value?.rooms ?? data?.result?.rooms;
      return Array.isArray(list) ? list : null;
    };
    void fetchRooms().then(rawRooms => {
      if (controller.signal.aborted || !Array.isArray(rawRooms)) return;
      const prevById = new Map(this.rooms.map(r => [r.id, r]));
      const rooms = new Map<string, GroupTab>();
      for (const item of rawRooms) {
        const room = item as Record<string, unknown> | null;
        if (typeof room?.roomId === "string" && typeof room.title === "string") {
          const prev = prevById.get(room.roomId);
          const avatarUrl = resolveRpcAvatarUrl(room.avatar, doc.baseURI) ?? prev?.avatarUrl;
          const remoteObj = room.remote && typeof room.remote === "object"
            ? (room.remote as Record<string, unknown>)
            : null;
          const isRemote = Boolean(remoteObj || room.hostId) || prev?.isRemote;
          const hostName =
            (typeof remoteObj?.displayName === "string" && remoteObj.displayName) ||
            (typeof remoteObj?.hostName === "string" && remoteObj.hostName) ||
            (typeof room.hostDisplayName === "string" && room.hostDisplayName) ||
            prev?.hostName;
          const rawState = typeof room.status === "string" ? room.status.toLowerCase() : "";
          const status: TabLightState | "" =
            GROUP_STATUS_MAP[rawState] ?? (room.running === true ? "running" : prev?.status ?? "");
          rooms.set(room.roomId, { id: room.roomId, title: room.title, avatarUrl, status, isRemote, hostName });
        }
      }
      this.rooms = [...rooms.values()];
      refresh();
    }).catch(() => {}).finally(() => {
      clearTimeout(timer);
      if (this.request === controller) this.request = undefined;
    });
  }

  private buildAvatar(room: GroupTab): HTMLElement {
    if (room.avatarUrl) {
      const wrap = document.createElement("span");
      wrap.className = "remu-group-avatar";
      wrap.setAttribute("aria-hidden", "true");
      const img = document.createElement("img");
      img.src = room.avatarUrl;
      img.alt = "";
      img.width = 15;
      img.height = 15;
      img.draggable = false;
      img.onerror = () => {
        wrap.replaceWith(this.buildFallbackSvg());
      };
      wrap.append(img);
      return wrap;
    }
    return this.buildFallbackSvg();
  }

  private buildFallbackSvg(): HTMLElement {
    const span = document.createElement("span");
    span.className = "remu-group-fallback-icon";
    span.setAttribute("aria-hidden", "true");
    span.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="9" cy="8" r="3.5"/><path d="M2 20v-1a7 6 0 0 1 14 0v1M16 5a3.5 3.5 0 0 1 0 6.6M18 14a6 6 0 0 1 4 6"/></svg>';
    return span;
  }

  append(
    strip: HTMLElement,
    pinnedStrip: HTMLElement | null,
    zh: boolean,
    opts: {
      pinnedIds: ReadonlySet<string>;
      hiddenIds: ReadonlySet<string>;
      applyColors?: (tab: HTMLElement, room: GroupTab) => void;
      closeButton?: (room: GroupTab) => HTMLButtonElement;
      appearance: TabDisplaySettings;
      start: (e: PointerEvent, room: GroupTab) => void;
      ignore: (e: MouseEvent) => boolean;
      onSelect?: (room: GroupTab) => void;
      onContextMenu?: (e: MouseEvent, room: GroupTab, isPinned: boolean) => void;
    },
  ) {
    for (const room of this.rooms) {
      if (opts.hiddenIds.has(room.id)) continue;
      const isPinned = opts.pinnedIds.has(room.id);
      const tab = document.createElement("div");
      tab.className = `remu-proj-tab remu-group-tab${isPinned ? " is-pinned" : ""}`;
      tab.dataset.remuGroupId = room.id;
      if (isPinned) tab.dataset.remuPinned = "1";
      if (room.status) tab.classList.add("has-status");
      if (room.status === "done") tab.classList.add("is-unread");
      if (!isPinned) {
        tab.onpointerdown = event => {
          if (event.button !== 0) return;
          if (event.pointerType === "mouse") event.preventDefault();
          opts.start(event, room);
        };
      }
      const selected = this.active === room.id;
      tab.classList.toggle("is-active", selected);
      opts.applyColors?.(tab, room);
      const button = document.createElement("button");
      button.type = "button";
      button.className = "remu-proj-select remu-group-select";
      button.setAttribute("role", "tab");
      button.setAttribute("aria-selected", String(selected));
      button.dataset.remuFocus = "group:" + room.id;
      const hostSuffix = room.hostName ? ` · ${room.hostName}` : "";
      button.title = `${zh ? "群聊" : "Group chat"} · ${room.title}${hostSuffix}`;
      button.setAttribute("aria-label", button.title);
      button.append(this.buildAvatar(room));
      const label = document.createElement("span");
      label.className = "remu-tab-label";
      label.dataset.remuLabel = room.title;
      label.textContent = room.title;
      button.append(label);
      if (room.status) {
        button.append(createTabStatus(room.status, opts.appearance));
      }
      button.onclick = event => {
        if (opts.ignore(event) || this.active === room.id) return;
        if (opts.onSelect) opts.onSelect(room);
        else this.open(room.id);
      };
      if (opts.onContextMenu) {
        tab.addEventListener("contextmenu", event => {
          event.preventDefault();
          event.stopPropagation();
          opts.onContextMenu?.(event, room, isPinned);
        });
      }
      tab.append(button);
      if (!isPinned && opts.closeButton) tab.append(opts.closeButton(room));
      if (isPinned && pinnedStrip) {
        pinnedStrip.append(tab);
      } else {
        strip.append(tab);
      }
    }
    this.arrange(strip);
  }

  open(id: string) {
    const clickRow = () => {
      const row = [...document.querySelectorAll<HTMLElement>(rowSelector)].find(el => el.dataset.groupRoomId === id);
      row?.click();
      return !!row;
    };
    clearTimeout(this.navigation);
    if (clickRow()) return;
    const toggle = document.querySelector<HTMLElement>(heading + '[aria-expanded="false"]');
    if (toggle) {
      toggle.click();
      this.navigation = window.setTimeout(() => {
        const clicked = clickRow();
        if (toggle.getAttribute("aria-expanded") === "true") toggle.click();
        if (!clicked) this.fallbackAssign(id);
      }, 120);
      return;
    }
    // Sidebar is collapsed so group rows are unmounted. Hold the collapsed rail visually
    // while briefly mounting the sidebar off-screen to trigger in-page SPA navigation
    // without popping out the sidebar or reloading the page!
    const expand = document.querySelector<HTMLButtonElement>(expandSelector);
    if (expand) {
      if (this.openingCollapsed) {
        this.queuedCollapsedId = id;
        return;
      }
      void this.openWhileCollapsed(id, expand);
      return;
    }
    this.fallbackAssign(id);
  }

  private fallbackAssign(id: string) {
    const url = new URL("./", document.baseURI);
    url.searchParams.set("room", id);
    location.assign(url.href);
  }

  private async openWhileCollapsed(id: string, expand: HTMLButtonElement): Promise<void> {
    this.openingCollapsed = true;
    this.queuedCollapsedId = null;
    const release = holdCollapsedRail(document, expand);
    let expandedHeading: HTMLElement | null = null;
    let targetId = id;
    let clicked = false;
    try {
      expand.click();
      while (true) {
        clicked = false;
        const deadline = Date.now() + 1200;
        while (Date.now() < deadline) {
          if (this.queuedCollapsedId) {
            targetId = this.queuedCollapsedId;
            this.queuedCollapsedId = null;
          }
          const row = [...document.querySelectorAll<HTMLElement>(rowSelector)].find(
            el => el.dataset.groupRoomId === targetId,
          );
          if (row) {
            row.click();
            clicked = true;
            break;
          }
          if (!expandedHeading) {
            const h = document.querySelector<HTMLElement>(heading + '[aria-expanded="false"]');
            if (h) {
              expandedHeading = h;
              h.click();
            }
          }
          await new Promise((r) => window.setTimeout(r, 25));
        }
        if (this.queuedCollapsedId && this.queuedCollapsedId !== targetId) {
          targetId = this.queuedCollapsedId;
          this.queuedCollapsedId = null;
          continue;
        }
        break;
      }
      if (clicked) {
        await new Promise((r) => window.setTimeout(r, 16));
      }
      if (expandedHeading?.getAttribute("aria-expanded") === "true") {
        expandedHeading.click();
      }
      document.querySelector<HTMLButtonElement>(collapseSelector)?.click();
      if (!clicked) this.fallbackAssign(targetId);
    } finally {
      const finish = () => {
        this.openingCollapsed = false;
        const nextId = this.queuedCollapsedId;
        this.queuedCollapsedId = null;
        if (nextId && nextId !== targetId) {
          this.open(nextId);
        }
      };
      if (release) release(finish);
      else finish();
    }
  }

  dispose() {
    clearTimeout(this.gapTimer);
    this.pendingActive = null;
    clearTimeout(this.navigation);
    this.request?.abort();
    this.request = undefined;
    this.retryAfter = 0;
  }
}
