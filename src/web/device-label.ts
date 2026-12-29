import type { DomBridge } from "./dom-marks.js";

export interface DeviceInfo {
  label: string;
  fullName: string;
}

export function formatDeviceLabel(rawName: string, alias: string): DeviceInfo {
  const name = rawName.trim();
  const model = name.match(/(?:^|的|’s |'s )(MacBook(?: Air| Pro)?|Mac mini|Mac Studio|Mac Pro|iMac)(?:\s*\(\d+\))?$/i);
  const label = alias.trim() || model?.[1] || name;
  return { label, fullName: name || label };
}

export function findComputerSwitcherTrigger(doc: Document = document): HTMLButtonElement | null {
  return doc.querySelector<HTMLButtonElement>(
    '[data-cx-region="sidebar"] [data-computer-switcher-trigger], [data-cx-region="sidebar"] [class*="footerActions"] button:has([class*="triggerName"])',
  );
}

export function readCurrentDeviceInfo(alias: string, doc: Document = document): DeviceInfo | null {
  const sidebar = doc.querySelector('[data-cx-region="sidebar"]');
  const source = sidebar?.querySelector<HTMLElement>('[class*="footerActions"] [class*="triggerName"]');
  const raw = source?.textContent?.trim() ||
    findComputerSwitcherTrigger(doc)?.getAttribute("aria-label")?.trim() || "";
  if (!raw && !alias.trim()) return null;
  const info = formatDeviceLabel(raw, alias);
  return info.label ? info : null;
}

export function triggerDeviceSwitcher(doc: Document = document): boolean {
  const trigger = findComputerSwitcherTrigger(doc);
  if (!trigger || trigger.disabled) return false;
  trigger.click();
  return true;
}

// Read only the current computer, never the selected SSH project or account.
export class DeviceLabel {
  private mount: ReturnType<DomBridge["mount"]> = null;
  private readonly observer = new MutationObserver(() => this.render());
  private source: HTMLElement | null = null;
  private onChange?: () => void;
  constructor(private readonly dom: DomBridge, onChange?: () => void) {
    this.onChange = onChange;
  }

  private alias = "";
  private lastLabel = "";
  private lastFullName = "";

  get current(): DeviceInfo | null {
    return this.lastLabel ? { label: this.lastLabel, fullName: this.lastFullName } : null;
  }

  sync(enabled: boolean, alias: string) {
    this.alias = alias;
    const sidebar = enabled ? document.querySelector('[data-cx-region="sidebar"]') : null;
    const collapsed = !sidebar || /collapsed/i.test(sidebar.className) ||
      Boolean(document.querySelector('[data-cx-region="app"]:is([data-sidebar-collapsed], [data-sidebar-zero])'));
    const source = sidebar?.querySelector<HTMLElement>('[class*="footerActions"] [class*="triggerName"]') ?? null;

    // Even when collapsed, remember the latest device name so the top-bar badge can display it.
    if (enabled) {
      const info = readCurrentDeviceInfo(alias);
      if (info) {
        const changed = info.label !== this.lastLabel || info.fullName !== this.lastFullName;
        this.lastLabel = info.label;
        this.lastFullName = info.fullName;
        if (changed) this.onChange?.();
      } else if (alias.trim()) {
        const changed = alias.trim() !== this.lastLabel;
        this.lastLabel = alias.trim();
        this.lastFullName = alias.trim();
        if (changed) this.onChange?.();
      }
    } else {
      this.lastLabel = "";
      this.lastFullName = "";
    }

    const row = !collapsed ? sidebar?.querySelector<HTMLElement>(':scope > [class*="logoRow"]') : null;
    if (!enabled || !row || (!source && !alias.trim())) return this.disposeMountOnly();
    if (this.mount?.container.parentElement !== row || this.source !== source) {
      this.disposeMountOnly();
      this.mount = this.dom.mount(row, "prepend");
      if (!this.mount) return;
      const el = this.mount.container;
      el.className = "remu-device-label";
      el.setAttribute("role", "button");
      el.tabIndex = 0;
      el.addEventListener("click", (e) => {
        e.stopPropagation();
        triggerDeviceSwitcher(document);
      });
      el.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          triggerDeviceSwitcher(document);
        }
      });
      this.source = source;
      if (source) this.observer.observe(source, { subtree: true, childList: true, characterData: true });
    }
    this.render();
  }

  private render() {
    const el = this.mount?.container;
    if (!el) return;
    const name = this.source?.textContent?.trim() ?? "";
    const info = formatDeviceLabel(name, this.alias);
    const changed = info.label !== this.lastLabel || info.fullName !== this.lastFullName;
    this.lastLabel = info.label;
    this.lastFullName = info.fullName;
    const clickable = Boolean(findComputerSwitcherTrigger(document));
    el.classList.toggle("is-interactive", clickable);
    if (el.title !== info.fullName) el.title = info.fullName;
    if (el.textContent !== info.label) el.textContent = info.label;
    if (changed) this.onChange?.();
  }

  private disposeMountOnly() {
    this.observer.disconnect();
    this.source = null;
    this.mount?.dispose();
    this.mount = null;
  }

  dispose() {
    this.disposeMountOnly();
    this.lastLabel = "";
    this.lastFullName = "";
  }
}
