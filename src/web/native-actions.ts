import { extractSessionIdFromRowKey, extractWorkspaceKeyFromRowKey } from "./sidebar-index.js";
function closeNativeOpenMenu(menuEl?: HTMLElement | null): void {
  const evt = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
  menuEl?.dispatchEvent(evt);
  document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
}

/** Find a project's native CodexHost "New session" (`+`) button inside its sidebar workspace row. */
export function findProjectNewSessionButton(
  doc: Document,
  projectKey: string,
): HTMLButtonElement | null {
  const sidebar = doc.querySelector<HTMLElement>('[data-cx-region="sidebar"]');
  if (!sidebar) return null;
  for (const row of sidebar.querySelectorAll<HTMLElement>('[data-row-key^="workspace:"]')) {
    if (extractWorkspaceKeyFromRowKey(row.getAttribute("data-row-key")) !== projectKey) continue;
    const actions = row.querySelector<HTMLElement>('[class*="rowActions"]');
    if (!actions) return null;
    // Disconnected hosts may omit New session. Never substitute another row action.
    return actions.querySelector<HTMLButtonElement>(
      'button:not([aria-haspopup]):is([aria-label$="中新建会话"], [aria-label$="中新增對話"], [aria-label^="New session in " i], [class*="newSession" i])',
    );
  }
  return null;
}

/**
 * Programmatically trigger CodexHost's native Rename modal for a sidebar Project (`workspace:<key>`)
 * or Conversation (`session:<id>`). For sessions not currently rendered in the sidebar (e.g., folded
 * sub-threads or older sessions behind "Show more"), activates the session first and dispatches
 * CodexHost's native `session.rename` shortcut (`Alt+Meta+G` / `Alt+Ctrl+G`).
 */
export function triggerNativeRename(
  doc: Document,
  kind: "project" | "session",
  key: string,
  opts?: { ensureActiveSession?: () => void },
): void {
  const sidebar = doc.querySelector<HTMLElement>('[data-cx-region="sidebar"]');

  const findVisibleRow = (): HTMLElement | null => {
    if (!sidebar) return null;
    if (kind === "project") {
      for (const row of sidebar.querySelectorAll<HTMLElement>('[data-row-key^="workspace:"]')) {
        if (extractWorkspaceKeyFromRowKey(row.getAttribute("data-row-key")) !== key) continue;
        const r = row.getBoundingClientRect();
        if (r.width > 0 && r.height > 0) return row;
      }
      return null;
    }
    for (const row of sidebar.querySelectorAll<HTMLElement>(
      ':is([data-row-key^="session:"], [data-row-key^="recent:"])',
    )) {
      if (extractSessionIdFromRowKey(row.getAttribute("data-row-key")) !== key) continue;
      const r = row.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) return row;
    }
    return null;
  };

  const dispatchRenameShortcut = (): void => {
    const isMac = /mac|iphone|ipad/i.test(navigator.platform || navigator.userAgent);
    const evt = new KeyboardEvent("keydown", {
      key: "g",
      code: "KeyG",
      altKey: true,
      metaKey: isMac,
      ctrlKey: !isMac,
      bubbles: true,
      cancelable: true,
    });
    (doc.activeElement instanceof HTMLElement ? doc.activeElement : doc.body).dispatchEvent(evt);
  };

  const row = findVisibleRow();
  if (!row) {
    if (kind === "session") {
      opts?.ensureActiveSession?.();
      window.setTimeout(dispatchRenameShortcut, 200);
    }
    return;
  }

  // Open the native Radix DropdownMenu (`⋯`) or ContextMenu on the sidebar row.
  const triggerBtn = [...row.querySelectorAll<HTMLButtonElement>('button[aria-haspopup="menu"]')].find(
    (b) => !b.closest(".remu-pack-header-slot, .remu-pack-tail-slot, .remu-customize-trigger-mount"),
  );
  const openMenu = (useClickFallback: boolean): void => {
    if (triggerBtn) {
      if (!useClickFallback) {
        triggerBtn.dispatchEvent(
          new PointerEvent("pointerdown", {
            bubbles: true,
            cancelable: true,
            button: 0,
            buttons: 1,
            pointerType: "mouse",
          }),
        );
        triggerBtn.dispatchEvent(
          new PointerEvent("pointerup", {
            bubbles: true,
            cancelable: true,
            button: 0,
            buttons: 0,
            pointerType: "mouse",
          }),
        );
      } else {
        triggerBtn.click();
      }
    } else {
      const r = row.getBoundingClientRect();
      row.dispatchEvent(
        new MouseEvent("contextmenu", {
          bubbles: true,
          cancelable: true,
          button: 2,
          clientX: Math.round(r.left + 12),
          clientY: Math.round(r.top + r.height / 2),
        }),
      );
    }
  };

  openMenu(false);

  let attempts = 0;
  let triedClickFallback = false;
  const pollForRenameItem = (): void => {
    attempts += 1;
    const menus = [...doc.querySelectorAll<HTMLElement>('[role="menu"]')].filter((m) => {
      if (m.classList.contains("remu-context-menu")) return false;
      const r = m.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    });
    const nativeMenu = menus[menus.length - 1];
    if (nativeMenu) {
      const renameItem = [
        ...nativeMenu.querySelectorAll<HTMLElement>('[role="menuitem"]:not(.remu-native-menu-item)'),
      ].find((el) => {
        const txt = el.textContent?.trim() ?? "";
        return /^(?:重命名|rename)\b/i.test(txt) || /(?:^|\s)(?:重命名|rename)(?:\s|$)/i.test(txt);
      });
      if (renameItem) {
        renameItem.click();
        return;
      }
      if (attempts >= 5) {
        // Menu opened without a Rename entry (e.g. remote read-only workspace); dismiss cleanly.
        closeNativeOpenMenu(nativeMenu);
        return;
      }
    } else if (attempts === 3 && !triedClickFallback && triggerBtn) {
      triedClickFallback = true;
      openMenu(true);
    }

    if (attempts < 16) {
      window.setTimeout(pollForRenameItem, 25);
    } else if (kind === "session") {
      opts?.ensureActiveSession?.();
      window.setTimeout(dispatchRenameShortcut, 180);
    }
  };

  window.setTimeout(pollForRenameItem, 25);
}

