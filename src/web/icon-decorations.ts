import {applyConversationTabColors} from "./tab-appearance.js";
import {createIconTileElement, type CustomIconStyle} from "../shared/icons.js";
import {createHarnessIconElement, type HarnessIconSpec} from "../shared/ui-icons.js";
import {extractSessionIdFromRowKey, isRemoteFallbackWorkspaceKey, type SidebarIndex} from "./sidebar-index.js";
import type {RemuStudioSettings} from "../shared/settings.js";
import type {DomBridge} from "./dom-marks.js";

export class IconDecorationManager {
  private readonly mounts = new Map<HTMLElement, {container: HTMLElement; dispose(): void; signature: string}>();
  constructor(private readonly dom: DomBridge) {}

  // Only the plugin's own project tabs use these icons.
  resolveProjectIcon(
    projectKey: string,
    settings: RemuStudioSettings,
    index: SidebarIndex,
  ): CustomIconStyle | undefined {
    return settings.workspaceIcons[projectKey] ?? this.automaticProjectIcon(projectKey,settings,index);
  }

  automaticProjectIcon(key:string, settings:RemuStudioSettings, index:SidebarIndex):CustomIconStyle|undefined {
    const project = index.projects.get(key);
    const label = project?.label || key;
    const glyph = /macbook|laptop|笔记本/i.test(label) ? "laptop"
      : /phone|android|ios|手机/i.test(label) ? "smartphone"
      : /desktop|imac|屏幕|显示器/i.test(label) ? "monitor"
      : /sql|database|数据库/i.test(label) ? "database"
      : /cloud|云端/i.test(label) || isRemoteFallbackWorkspaceKey(key) ? "cloud"
      : /terminal|shell|终端/i.test(label) ? "terminal"
      : /code|开发|代码/i.test(label) ? "code-xml"
      : /network|web|网络/i.test(label) ? "globe"
      : project?.isRemote || /server|服务器/i.test(label) ? "server" : "folder";
    return {preset:`line-${glyph}`,color:"slate",colorMode:"monochrome",source:"smartLocal"};
  }

  // Use the tab identity and palette while retaining the native toggle and status controls.
  sync(doc: Document, settings: RemuStudioSettings, resolve: (id:string)=>HarnessIconSpec, isDark: boolean, projectFor?: (id:string)=>string|undefined, activeId?:string) {
    const keep = new Set<HTMLElement>();
    const rows = doc.querySelectorAll<HTMLElement>('[data-cx-region="sidebar"] :is([data-row-key^="session:"],[data-row-key^="recent:"],[data-row-key^="linked:"])');
    for (const row of rows) {
      const id = extractSessionIdFromRowKey(row.dataset.rowKey ?? null);
      const slot = row.querySelector<HTMLElement>('[data-thread-icon-toggle], [class*="sessionMain"] > [class*="slot"]');
      if (!id || !slot) continue;
      const manual = settings.threadIcons[id];
      const spec = resolve(id);
      if (!manual && !spec.harnessId && !spec.iconUrl && !spec.capturedSvg) continue;
      const decoration = settings.threadDecorations?.[id];
      const colors = settings.workspaceTabColors?.[projectFor?.(id) ?? ""];
      keep.add(slot);
      const signature = JSON.stringify([id, manual ?? spec, isDark, decoration, colors, activeId === id]);
      const prev = this.mounts.get(slot);
      if (prev?.signature === signature && prev.container.parentElement === slot) continue;
      prev?.dispose();
      this.mounts.delete(slot);
      const mount = this.dom.mount(slot,"prepend");
      if (!mount) continue;
      mount.container.className = "remu-agent-repair";
      mount.container.classList.toggle("is-active", activeId === id);
      if (manual) applyConversationTabColors(mount.container,decoration,{colors},true,isDark);
      mount.container.append(manual ? createIconTileElement(manual,{size:16,shape:"circle",isDark})
        : createHarnessIconElement({...spec,size:16}));
      this.mounts.set(slot,{container:mount.container,dispose:()=>mount.dispose(),signature});
    }
    for (const [slot,mount] of this.mounts) if (!keep.has(slot)) {
      mount.dispose();
      this.mounts.delete(slot);
    }
  }

  dispose() {
    for (const mount of this.mounts.values()) mount.dispose();
    this.mounts.clear();
  }
}
