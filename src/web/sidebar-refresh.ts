import type { DomBridge } from "./dom-marks.js";
import { mountVisual, REFRESH_GRACE_MS, visualCopy } from "./refresh-visual.js";

// Workspace refreshes withdraw section management until the stream is idle.
// Only retain a control that the host actually rendered in this row.
const REFRESH_SLOTS = [
  { parent: '[class*="sectionHeader"] > [class*="headerActions"]', child: 'button[class*="iconButton"][class*="wide"]', position: "prepend" },
  { parent: '[data-sidebar-custom-section] [data-row-key^="section:"]', child: 'span[class*="trailing"]', position: "append" },
  { parent: '[data-project-activity="ongoing"]', child: '[data-state="done"]', position: "append" },
] as const;

export class SidebarRefreshGuard {
  constructor(private readonly dom: DomBridge) {}
  private sidebar?: HTMLElement;
  private readonly held = new Map<HTMLElement, { release(): void; restored(): boolean }>();
  private readonly refreshObserver = new MutationObserver((records) => {
    for (const { target, removedNodes } of records) {
      if (!(target instanceof HTMLElement)) continue;
      const held = this.held.get(target);
      if (held?.restored()) held.release();
      if (!removedNodes.length || !target.isConnected || this.held.has(target)) continue;
      const slot = REFRESH_SLOTS.find(({ parent }) => target.matches(parent));
      if (!slot) continue;
      const removed = [...removedNodes].find((node): node is HTMLElement =>
        node instanceof HTMLElement && node.matches(slot.child),
      );
      if (!removed) continue;
      const restored = () => !target.matches(slot.parent) || !!target.querySelector(`:scope > ${slot.child}`);
      if (restored()) continue;
      const mount = mountVisual(this.dom, target, visualCopy(removed), slot.position, "sidebar");
      if (!mount) continue;
      const release = () => {
        window.clearTimeout(timer);
        mount.dispose();
        this.held.delete(target);
      };
      const timer = window.setTimeout(release, REFRESH_GRACE_MS);
      this.held.set(target, { release, restored });
    }
  });

  sync() {
    const sidebar = document.querySelector<HTMLElement>('[data-cx-region="sidebar"]');
    if (sidebar === this.sidebar) return;
    this.dispose();
    if (!sidebar) return;
    this.sidebar = sidebar;
    this.refreshObserver.observe(sidebar, { subtree: true, childList: true, attributeFilter: ["data-project-activity"] });
  }
  dispose() {
    this.refreshObserver.disconnect();
    this.sidebar = undefined;
    for (const held of this.held.values()) held.release();
  }
}
