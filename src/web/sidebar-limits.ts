import type { RemuStudioSettings } from "../shared/settings.js";
import { safeMark, safeUnmark, type DomBridge } from "./dom-marks.js";

// Positive limits stand alone. Automatic sections share ten visible rows.
export function sidebarSlots(groups: number, recent: number, g: number, r: number) {
  if (g > 0 && r > 0) return [g, r];
  if (!groups) return [0, r > 0 ? r : 10];
  if (!recent) return [g > 0 ? g : 10, 0];
  const first = g > 0 ? Math.min(groups, g, 9)
    : r > 0 ? 10 - Math.min(recent, r, 9)
    : Math.max(10 - recent, Math.min(groups, 3));
  return [first, 10 - first];
}

type Section = { list: HTMLElement; rows: HTMLElement[] };
function section(list: HTMLElement | null): Section | undefined {
  if (!list || !list.getClientRects().length) return;
  const rows = Array.from(list.querySelectorAll<HTMLElement>(
    '[data-group-room-id]:not([data-group-prefix]), [data-row-key^="recent:"], [data-row-key^="session:"]'
  )).filter(row => row.offsetHeight > 0 && !row.closest('[hidden]'));
  return {list, rows};
}

export class SidebarLimits {
  private readonly active = new Set<HTMLElement>();
  private readonly expanded = new WeakMap<HTMLButtonElement,number>();
  private readonly resize = new ResizeObserver(() => this.update());
  private settings?: RemuStudioSettings;
  private watched = new Set<HTMLElement>();
  constructor(private dom: DomBridge) {}

  sync(settings: RemuStudioSettings) {
    if (settings.nativeHostUI) return this.dispose();
    this.settings = settings;
    this.update();
  }

  private update() {
    const s = this.settings;
    if (!s) return;
    const side = document.querySelector<HTMLElement>('[data-cx-region="sidebar"]');
    const groups = !s.hideSidebarGroups && side ? section(side.querySelector(
      '[data-sidebar-group-chats][aria-expanded="true"] + [class*="rows"]'
    )) : undefined;
    const recent = !s.hideSidebarRecents && side ? section(side.querySelector(
      '[data-sidebar-order-block="recents"] [class*="groupSessions"]'
    )) : undefined;
    const more = recent?.list.querySelector<HTMLButtonElement>(':scope > button[data-row-key^="overflow:"]');
    // CodexHost initially displays five recents. Expand only a counted local batch,
    // never retry history requests or repeatedly click an unchanged button.
    const extra = Number(more?.textContent?.match(/\d+/)?.[0] ?? 0);
    const slots = sidebarSlots(groups?.rows.length ?? 0, (recent?.rows.length ?? 0) + extra,
      s.sidebarGroupLimit, s.sidebarRecentLimit);
    const observed = new Set<HTMLElement>();
    const heights = new Map<HTMLElement,number>();
    if (side) observed.add(side);
    for (const [i, item] of [groups, recent].entries()) {
      if (!item) continue;
      const {list,rows} = item;
      observed.add(list);
      if (rows[0]) observed.add(rows[0]);
      const limit = slots[i];
      if (!limit || rows.length < limit || (rows.length === limit && !(i === 1 && more))) continue;
      const end = rows[limit-1];
      observed.add(end);
      const h = Math.round(end.getBoundingClientRect().bottom - list.getBoundingClientRect().top + list.scrollTop);
      if (h > 0) heights.set(list,h);
    }
    for (const el of this.watched) if (!observed.has(el)) this.resize.unobserve(el);
    for (const el of observed) if (!this.watched.has(el)) this.resize.observe(el);
    this.watched = observed;
    for (const el of this.active) if (!heights.has(el)) this.clear(el);
    for (const [list,h] of heights) {
      this.active.add(list);
      if (list.style.getPropertyValue("--remu-list-limit") !== h+"px")
        list.style.setProperty("--remu-list-limit",h+"px");
      safeMark(this.dom,list,"scroll-list");
    }
    if (more && recent && extra && !more.disabled && recent.rows.length < slots[1] &&
        this.expanded.get(more) !== recent.rows.length) {
      this.expanded.set(more,recent.rows.length);
      more.click();
    }
  }

  private clear(el: HTMLElement) {
    safeUnmark(this.dom,el,"scroll-list");
    el.style.removeProperty("--remu-list-limit");
    this.active.delete(el);
  }
  dispose() {
    this.settings = undefined;
    this.resize.disconnect();
    this.watched.clear();
    for (const el of this.active) this.clear(el);
  }
}
