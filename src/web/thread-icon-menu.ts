import type { StudioLocale } from "../shared/i18n.js";
import { extractSessionIdFromRowKey, type SidebarIndex } from "./sidebar-index.js";
import { isRemoteTab } from "./remote-tab-activity.js";
import { buildThreadRelations } from "./subthreads.js";

export async function requestThreadAction(action: "archive" | "fork", sessionId: string, signal: AbortSignal) {
  const method = action === "archive" ? "workspace/archiveSession" : "session/fork";
  const request = action === "archive" ? { sessionId, scope: "single" } : { sessionId };
  const response = await fetch(new URL("./api/" + method, document.baseURI), {
    method: "POST",
    mode: "same-origin",
    credentials: "same-origin",
    signal,
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      type: "client-request",
      rpcId: crypto.randomUUID(),
      method,
      payload: { args: { request } },
    }),
  });
  if (!response.ok) throw Error("HTTP " + response.status);
  const { result } = await response.json();
  if (!result?.ok) throw Error(result?.error?.message || method);
  if (action === "archive") {
    const ids = result.value?.archivedSessionIds;
    if (!Array.isArray(ids) || !ids.includes(sessionId)) throw Error(method);
    return sessionId;
  }
  const id = result.value?.sessionId;
  if (typeof id !== "string" || !id || id === sessionId) throw Error(method);
  return id;
}

export function bindThreadIconMenu(
  index: SidebarIndex,
  opts: {
    locale(): StudioLocale;
    sidebarEnabled(): boolean;
    pinned(id: string): boolean;
    pin(id: string): void;
    customize(id: string): void;
    archiveConfirmed(id: string): void;
    openFork(id: string): Promise<void>;
    dismissPreview(): void;
  },
) {
  const controller = new AbortController();
  const { signal } = controller;
  const busy = new Set<string>();
  let menu: HTMLElement | undefined;
  function close() {
    menu?.remove();
    menu = undefined;
  }
  document.addEventListener(
    "pointerdown",
    (e) => {
      if (!menu?.contains(e.target as Node)) close();
    },
    { capture: true, signal },
  );
  document.addEventListener(
    "keydown",
    (e) => {
      if (!menu) return;
      if (e.key === "Escape") close();
      else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        const buttons = [...menu.querySelectorAll<HTMLButtonElement>("button:enabled")];
        const i = buttons.indexOf(document.activeElement as HTMLButtonElement);
        buttons[(i + (e.key === "ArrowDown" ? 1 : -1) + buttons.length) % buttons.length]?.focus();
      } else return;
      e.preventDefault();
      e.stopPropagation();
    },
    { capture: true, signal },
  );
  document.addEventListener(
    "contextmenu",
    (e) => {
      close();
      if (!(e.target instanceof Element)) return;
      const dock = e.target.closest<HTMLElement>('[data-remu-dock-item^="thread:"]');
      const tab = e.target
        .closest(".remu-harness-badge,.remu-icon-tile")
        ?.closest<HTMLElement>(".remu-thread-tab,.remu-sub-tab");
      const slot =
        opts.sidebarEnabled() &&
        e.target.closest('[data-thread-icon-toggle], [class*="sessionMain"] > [class*="slot"]');
      const row = slot && slot.closest<HTMLElement>('[data-cx-region="sidebar"] [data-row-key]');
      const id =
        dock?.dataset.remuDockItem?.slice(7) ||
        tab?.dataset.remuThreadId ||
        (row && extractSessionIdFromRowKey(row.dataset.rowKey ?? null));
      if (!id || index.isArchived(id) || index.isPendingArchive(id)) return;
      e.preventDefault();
      e.stopPropagation();
      opts.dismissPreview();
      const zh = opts.locale() === "zh-CN";
      const session = index.sessions.get(id);
      const root = buildThreadRelations(index.tree).rootOf(id);
      const title = session?.title || index.tree.nodes[id]?.title || id;
      const pinned = opts.pinned(root);
      const unavailable = () => busy.has(id) || index.isArchived(id) || index.isPendingArchive(id);
      const run = async (action: "archive" | "fork") => {
        if (unavailable()) return;
        if (
          action === "archive" &&
          !window.confirm(zh ? "归档会话「" + title + "」？" : "Archive “" + title + "”?")
        )
          return;
        busy.add(id);
        try {
          const result = await requestThreadAction(action, id, signal);
          if (signal.aborted) return;
          if (action === "archive") opts.archiveConfirmed(id);
          else {
            try {
              await opts.openFork(result);
            } catch {
              if (!signal.aborted)
                window.alert((zh ? "已分叉，但未能打开新会话 " : "Created fork but could not open it ") + result);
            }
          }
        } catch (err) {
          if (!signal.aborted)
            window.alert((zh ? "会话操作未完成" : "Conversation action failed") + " — " + String(err));
        } finally {
          busy.delete(id);
        }
      };
      const panel = document.createElement("div");
      panel.className = "remu-context-menu remu-thread-icon-menu";
      panel.setAttribute("role", "menu");
      panel.setAttribute("aria-label", title);
      const add = (key: string, label: string, fn: () => void, disabled = false) => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.setAttribute("role", "menuitem");
        btn.dataset.remuMenuAction = key;
        btn.textContent = label;
        btn.disabled = disabled;
        btn.onclick = () => {
          close();
          if (!unavailable()) fn();
        };
        panel.append(btn);
        return btn;
      };
      add("toggle-pin", zh ? (pinned ? "取消固定" : "固定") : pinned ? "Unpin" : "Pin", () => opts.pin(root));
      add("archive", zh ? "归档" : "Archive", () => void run("archive"), busy.has(id));
      const remote = session?.isRemote || isRemoteTab(id);
      const fork = add("fork", zh ? "分叉" : "Fork", () => void run("fork"), remote || busy.has(id));
      if (remote) fork.title = zh ? "CodexHost 暂不支持远程会话分叉" : "Remote forks are unavailable in CodexHost";
      add("change-icon", zh ? "切换图标" : "Change icon", () => opts.customize(id));
      document.body.append(panel);
      menu = panel;
      panel.style.left = Math.max(6, Math.min(e.clientX, innerWidth - panel.offsetWidth - 6)) + "px";
      panel.style.top = Math.max(6, Math.min(e.clientY, innerHeight - panel.offsetHeight - 6)) + "px";
      panel.querySelector("button")?.focus({ preventScroll: true });
    },
    { capture: true, signal },
  );
  return () => {
    controller.abort();
    close();
  };
}
