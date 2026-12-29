import { invalidateSessionPages } from "./session-list.js";
import { bindThreadIconMenu } from "./thread-icon-menu.js";
import { SidebarLimits } from "./sidebar-limits.js";
import { DeviceLabel } from "./device-label.js";
import { CollapsedDockController } from "./collapsed-dock.js";
import { ComposerRefreshGuard } from "./composer-refresh.js";
import { SidebarRefreshGuard } from "./sidebar-refresh.js";
import { migrateLayout } from "./migrate.js";
import { startNativeProjectChat } from "./project-chat.js";
import { detectLocale, tr, type StudioLocale } from "../shared/i18n.js";

import {
  DEFAULT_SETTINGS,
  normalizeSettings,
  serializeSettings,
  type RemuStudioSettings,
} from "../shared/settings.js";
import { IconDecorationManager } from "./icon-decorations.js";
import { openGroupColorModal, openProjectIconModal, openThreadStyleModal } from "./picker-modal.js";
import { FloatingSubthreadManager } from "./floating-window.js";
import {
  triggerNativeRename,
} from "./native-actions.js";
import { safeMark, safeUnmark, type DomBridge } from "./dom-marks.js";
import {
  SidebarIndex,
  UNGROUPED_PROJECT_KEY,
  type SessionLiveStatus,
  type ThreadTreeData,
  type WebActiveSessionInfo,
} from "./sidebar-index.js";
import { PanelBackBarManager } from "./panel-back-bar.js";
import { SubthreadFoldManager } from "./subthreads.js";
import { PANE_QUERY_PARAM, WorkspaceTabsController } from "./workspace-tabs.js";
import { TabActivity } from "./tab-activity.js";

interface CodexHostWebApi {
  readonly id: string;
  readonly signal: AbortSignal;
  dom: DomBridge;
  session: {
    getActive(): WebActiveSessionInfo | null;
    onChange(listener: (session: WebActiveSessionInfo | null) => void): () => void;
  };
  threads?: {
    watchTree(listener: (tree: ThreadTreeData) => void): () => void;
  };
  navigate?: {
    openThread(threadId: string): Promise<void>;
  };
  harnesses?: {
    describe(harnessId: string): { name: string; icon?: string } | undefined;
  };
  storage: {
    get(): Promise<Record<string, unknown>>;
    set(values: Record<string, unknown>): Promise<Record<string, unknown>>;
    onChange(listener: (values: Record<string, unknown>) => void): () => void;
  };
  track(disposer: () => void): void;
}

const PANE_SESSION_STORAGE_KEY = "tabfold:pane-id";
const LAST_SESSION_STORAGE_KEY = "tabfold:last-session-id";

function detectPaneModeId(): string | null {
  try {
    const url = new URL(window.location.href);
    const param = url.searchParams.get(PANE_QUERY_PARAM);
    if (param) {
      window.sessionStorage.setItem(PANE_SESSION_STORAGE_KEY, param);
      return param;
    }
    if (window.self !== window.top) {
      // Hard recursion guard: ANY iframe must never activate main-window split/iframe spawning!
      return window.sessionStorage.getItem(PANE_SESSION_STORAGE_KEY) || "nested-guard";
    }
  } catch {
    if (window.self !== window.top) return "nested-guard";
  }
  return null;
}

function isDarkThemeActive(): boolean {
  return document.body?.hasAttribute("data-ds-dark-theme") ?? false;
}

const sidebarSections = {
  flushCanvas: "flush-canvas",
  hideSidebarHistoryNav: "hide-history-nav",
  hideSidebarDeviceFooter: "hide-device-footer",
  hideSidebarSessionHeader: "hide-sessions",
  hideSidebarHostFilter: "hide-hosts",
  hideSidebarPinned: "hide-pinned",
  hideSidebarGroups: "hide-groups",
  hideSidebarWorkspaces: "hide-workspaces",
  hideSidebarRecents: "hide-recents",
  hideSidebarCustom: "hide-custom",
  hideSidebarPanels: "hide-panels",
} as const;

const COLLAPSED_STYLE_MARKS = ["collapsed-rail", "collapsed-wheel", "collapsed-pill", "collapsed-off"] as const;

// Never persist these overrides. Switching back must restore the user's exact profile.
function displayProfile(saved: RemuStudioSettings): RemuStudioSettings {
  if (!saved.nativeHostUI) return saved;
  const profile = {...saved};
  for (const key of Object.keys(sidebarSections) as (keyof typeof sidebarSections)[]) profile[key] = false;
  return {...profile, collapsedSidebarStyle:"off", showDeviceName:false, hideSidebarHeader:false,
    compactConversationHeader:false, showPanelBack:false, sidebarAgentIcons:false,
    enableSubthreadFolding:false, openSubthreadsInFloatingWindow:false};
}

function applyDisplaySettings(dom: DomBridge, saved: RemuStudioSettings): void {
  const settings = displayProfile(saved);
  for (const key of Object.keys(sidebarSections) as (keyof typeof sidebarSections)[]) {
    (settings[key] ? safeMark : safeUnmark)(dom, document.documentElement, sidebarSections[key]);
  }
  (settings.nativeHostUI ? safeUnmark : safeMark)(dom, document.documentElement, "stabilize-controls");
  const activeStyleMark = `collapsed-${settings.collapsedSidebarStyle}`;
  for (const mark of COLLAPSED_STYLE_MARKS) {
    (mark === activeStyleMark ? safeMark : safeUnmark)(dom, document.documentElement, mark);
  }
  if (settings.hideSidebarHeader) safeMark(dom, document.documentElement, "hide-sidebar-header");
  else safeUnmark(dom, document.documentElement, "hide-sidebar-header");
  if (settings.compactConversationHeader) safeMark(dom, document.documentElement, "compact-conv-header");
  else safeUnmark(dom, document.documentElement, "compact-conv-header");
}

// Chat rendering may replace many Markdown nodes per second. Only shell changes
// (e.g. replacing the composer or the chat surface) need a new layout scan.
function isContentMutation(record: MutationRecord): boolean {
  const target = record.target;
  if (!(target instanceof Element)) return false;
  // Group transcripts stream outside the conversation surface. Their messages
  // never own shell controls. Keep observing page swaps and sidebar badges.
  if (target.closest("[data-group-timeline-scroll]")) return true;
  if (record.attributeName === "aria-busy") {
    return !target.matches("[data-sidebar-browser-frame], [data-harness-trigger]") &&
      !target.querySelector("[data-sidebar-browser-frame], [data-harness-trigger]");
  }
  if (!target.closest('[data-cx-region="conversation"]')) return false;
  if (target.closest("[data-chat-flow], [data-chat-flow-key], [contenteditable=true]")) return true;
  if (record.type !== "childList" || target.closest("[data-composer-dock], [data-cx-region=composer-dock], [data-composer-toolbar], [data-harness-trigger]")) return false;
  const shell = "[data-composer-toolbar], [data-composer-dock], [data-harness-trigger], [data-cx-region], [data-sidebar-browser-frame], [data-document-preview], [data-files-state]";
  return ![...record.addedNodes, ...record.removedNodes].some(
    (node) => node instanceof Element && (node.matches(shell) || node.querySelector(shell)),
  );
}

function activateSecondaryPaneMode(api: CodexHostWebApi, paneId: string): () => void {
  const abort = new AbortController();
  safeMark(api.dom, document.documentElement, "pane-mode");

  let settings: RemuStudioSettings = { ...DEFAULT_SETTINGS };
  applyDisplaySettings(api.dom, settings);

  const guard = new ComposerRefreshGuard(api.dom);
  const syncToolbar = () => !settings.nativeHostUI ? guard.sync(api.session.getActive()) : guard.dispose();
  const updateDisplay = (raw: unknown) => {
    settings = displayProfile(normalizeSettings(raw));
    applyDisplaySettings(api.dom, settings);
    syncToolbar();
  };
  const stopStorage = api.storage.onChange(updateDisplay);
  void api.storage.get().then(raw => {
    if (!abort.signal.aborted) updateDisplay(raw);
  }).catch(() => {});
  const post = (payload: Record<string, unknown>): void => {
    try {
      window.parent?.postMessage({ ...payload, paneId }, window.location.origin);
    } catch {
      // Ignore cross-origin errors.
    }
  };

  window.addEventListener(
    "message",
    (event: MessageEvent) => {
      if (event.source !== window.parent || event.origin !== window.location.origin) return;
      const data = event.data as Record<string, unknown> | null;
      if (!data || data.paneId !== paneId) return;
      if (
        data.type === "rtabs:pane-navigate" &&
        typeof data.sessionId === "string" &&
        data.sessionId
      ) {
        void api.navigate?.openThread(data.sessionId).catch(() => undefined);
      }
    },
    { signal: abort.signal },
  );

  const notifyFocus = (): void => post({ type: "rtabs:pane-focus" });
  window.addEventListener("pointerdown", notifyFocus, { capture: true, signal: abort.signal });
  window.addEventListener("focusin", notifyFocus, { capture: true, signal: abort.signal });

  const toolbarObserver = new MutationObserver(records => {
    if (records.some(r => [...r.addedNodes].some(n => n instanceof Element &&
      (n.matches("[data-composer-toolbar]") || n.querySelector("[data-composer-toolbar]"))))) syncToolbar();
  });
  toolbarObserver.observe(document, {childList:true, subtree:true});
  syncToolbar();
  const stopSession = api.session.onChange((sess) => {
    if (!settings.nativeHostUI) guard.sync(sess);
    post({ type: "rtabs:pane-session", session: sess });
  });

  post({ type: "rtabs:pane-ready" });
  const initial = api.session.getActive();
  if (initial) post({ type: "rtabs:pane-session", session: initial });

  const dispose = (): void => {
    abort.abort();
    stopStorage();
    toolbarObserver.disconnect();
    guard.dispose();
    stopSession();
    for (const name of ["pane-mode", "compact", "hide-sidebar-header", "compact-conv-header", "stabilize-controls", ...COLLAPSED_STYLE_MARKS, ...Object.values(sidebarSections)]) {
      safeUnmark(api.dom, document.documentElement, name);
    }
  };

  api.signal.addEventListener("abort", dispose, { once: true });
  return dispose;
}

export function activate(api: CodexHostWebApi): () => void {
  migrateLayout();
  const paneModeId = detectPaneModeId();
  if (paneModeId) {
    return activateSecondaryPaneMode(api, paneModeId);
  }

  let disposed = false;
  let settings: RemuStudioSettings = { ...DEFAULT_SETTINGS };
  let locale: StudioLocale = detectLocale();
  let isDark = isDarkThemeActive();
  let refreshTimer: number | null = null;
  let refreshPreview: (() => void) | undefined;
  let activeModalClose: (() => void) | null = null;
  let lastActiveSessionId: string | null = null;
  let lastActiveSessionTitle = "";
  const composerRefresh = new ComposerRefreshGuard(api.dom);
  const deviceLabel = new DeviceLabel(api.dom, () => scheduleRefresh());
  const sidebarRefresh = new SidebarRefreshGuard(api.dom);
  const sidebarLimits = new SidebarLimits(api.dom);
  try {
    lastActiveSessionId = window.sessionStorage.getItem(LAST_SESSION_STORAGE_KEY) || null;
  } catch {
    lastActiveSessionId = null;
  }

  const rememberActiveSession = (session: WebActiveSessionInfo | null): void => {
    if (!session?.id) return;
    lastActiveSessionId = session.id;
    if (session.title) lastActiveSessionTitle = session.title;
    try {
      window.sessionStorage.setItem(LAST_SESSION_STORAGE_KEY, session.id);
    } catch {
      // Ignore restricted sessionStorage.
    }
  };

  const index = new SidebarIndex();
  const tabActivity = new TabActivity();
  const modalHost = api.dom.mount(document.body, "append");
  if (modalHost) modalHost.container.className = "remu-modal-host";

  const persistSettings = (updater: (current: RemuStudioSettings) => RemuStudioSettings): void => {
    settings = updater(settings);
    applyDisplaySettings(api.dom, settings);
    scheduleRefresh();
    void api.storage
      .set(serializeSettings(settings))
      .catch((err) => console.error("[tabfold] failed to persist settings:", err));
  };

  const openProjectPicker = (projectKey: string): void => {
    if (!modalHost) return;
    activeModalClose?.();
    const project = index.projects.get(projectKey) ?? {
      key: projectKey,
      label: projectKey,
      isRemote: false,
      expanded: true,
      sessionIds: [],
    };
    activeModalClose = openProjectIconModal({
      host: modalHost,
      project,
      displayIcon: projectKey === UNGROUPED_PROJECT_KEY ? undefined : decorations.automaticProjectIcon(projectKey, settings, index),
      settings,
      locale,
      onSave: ({ icon, tabColors }) => {
        persistSettings((cur) => {
          const workspaceIcons = { ...cur.workspaceIcons };
          const workspaceColors = { ...cur.workspaceColors };
          const workspaceTabColors = { ...cur.workspaceTabColors };
          if (icon) workspaceIcons[projectKey] = icon;
          else delete workspaceIcons[projectKey];
          delete workspaceColors[projectKey];
          if (tabColors) workspaceTabColors[projectKey] = tabColors;
          else delete workspaceTabColors[projectKey];
          return { ...cur, workspaceIcons, workspaceColors, workspaceTabColors };
        });
      },
    });
  };

  const openThreadPicker = (sessionId: string, tabProjectKey?: string): void => {
    if (!modalHost) return;
    activeModalClose?.();
    const session = index.sessions.get(sessionId) ?? {
      id: sessionId,
      title: "",
      projectKey: "__ungrouped__",
      status: "" as const,
      isRemote: false,
    };
    const project = index.getProjectForSession(sessionId);
    const projectKey = tabProjectKey ?? project?.key ?? UNGROUPED_PROJECT_KEY;
    const agent = workspaceTabs.agentSpec(sessionId);

    activeModalClose = openThreadStyleModal({
      host: modalHost,
      session,
      projectTabAppearance: {
        colors: settings.workspaceTabColors[projectKey],
      },
      harnessId: agent.harnessId,
      harnessIconUrl: agent.iconUrl,
      observeAgent: update => {
        refreshPreview = () => update(workspaceTabs.agentSpec(sessionId));
        return () => { refreshPreview = undefined; };
      },
      settings,
      locale,
      onSave: ({ icon, decoration }) => {
        persistSettings((cur) => {
          const threadIcons = { ...cur.threadIcons };
          const threadDecorations = { ...cur.threadDecorations };
          if (icon) threadIcons[sessionId] = icon;
          else delete threadIcons[sessionId];
          if (decoration) threadDecorations[sessionId] = decoration;
          else delete threadDecorations[sessionId];
          return {
            ...cur,
            threadIcons,
            threadDecorations,
          };
        });
      },
    });
  };

  const buildFloatingMeta = (sessionId: string) => {
    const sess = index.sessions.get(sessionId);
    const node = index.tree.nodes[sessionId];
    const harnessId = workspaceTabs.resolveHarnessId(sessionId);
    const hInfo = harnessId ? api.harnesses?.describe(harnessId) : undefined;
    const status: SessionLiveStatus =
      sess?.status ||
      (node?.status === "waiting" ? "waiting" : node?.status === "running" ? "running" : "");
    return {
      sessionId,
      title: sess?.title || node?.title || sessionId.slice(0, 8),
      status,
      customIcon: settings.threadIcons[sessionId],
      harnessId,
      harnessIconUrl: sess?.harnessIconUrl || hInfo?.icon,
      harnessIconSvg: sess?.harnessIconSvg,
    };
  };

  let workspaceTabs!: WorkspaceTabsController;

  const floatingWindows = new FloatingSubthreadManager(api.dom, {
    onOpenInMain: (sessionId) => {
      void api.navigate?.openThread(sessionId).catch(() => undefined);
    },
    onSplitRight: (sessionId) => {
      workspaceTabs.openThreadInSplitRight(sessionId);
    },
  });

  const openThreadFloating = (
    sessionId: string,
    opts?: { pinned?: boolean; isSubthread?: boolean },
  ): void => {
    floatingWindows.syncContext(isDark, locale);
    floatingWindows.open({
      ...buildFloatingMeta(sessionId),
      isSubthread: opts?.isSubthread,
      pinned: opts?.pinned,
    });
  };

  /**
   * Clicking a sub-thread: if it has already been promoted/opened in ANY workspace Tab,
   * jump straight to that Tab instead of opening a floating window!
   */
  const openSubthreadSmart = (sessionId: string): void => {
    if (workspaceTabs.focusThreadIfOpen(sessionId)) {
      return;
    }
    openThreadFloating(sessionId, { pinned: false, isSubthread: true });
  };

  let panelBackBar!: PanelBackBarManager;
  const decorations = new IconDecorationManager(api.dom);
  const subthreads = new SubthreadFoldManager(api.dom, openSubthreadSmart);
  const togglePinThread = (threadId: string) => {
    persistSettings((cur) => {
      const pinnedThreads = cur.pinnedThreads.includes(threadId)
        ? cur.pinnedThreads.filter((k) => k !== threadId)
        : [...cur.pinnedThreads, threadId];
      return { ...cur, pinnedThreads };
    });
  };
  const collapsedDock = new CollapsedDockController(api.dom, {
    getGroups: () => workspaceTabs.getGroupSnapshot(),
    openGroup: (roomId) => workspaceTabs.openGroupRoom(roomId),
    openThread: (threadId, projectKey) => {
      if (!projectKey && !index.sessions.has(threadId)) void api.navigate?.openThread(threadId).catch(() => undefined);
      else workspaceTabs.openThreadFromDock(threadId, projectKey);
    },
    agentSpec: (threadId, fallback) => workspaceTabs.agentSpec(threadId, workspaceTabs.resolveHarnessId(threadId) || fallback),
    refreshDock: () => syncDock(displayProfile(settings), api.session.getActive()?.id),
    threadStatus: (threadId) => workspaceTabs.getThreadStatus(threadId),
    setCollapsedStyle: (collapsedSidebarStyle) => {
      persistSettings((cur) => ({ ...cur, collapsedSidebarStyle }));
    },
  });
  workspaceTabs = new WorkspaceTabsController(api.dom, {
    onAgentRefresh: () => scheduleRefresh(),
    onRemoteProjectsRecovered: () => scheduleRefresh(),
    resolveProjectIcon: (projectKey) => decorations.resolveProjectIcon(projectKey, settings, index),
    describeHarness: (id) => api.harnesses?.describe(id),
    openNativeThread: (threadId) => {
      void api.navigate?.openThread(threadId).catch(() => undefined);
    },
    openSubthreadFloating: openSubthreadSmart,
    openThreadFloating,
    onNewChatInProject: (projectKey, doc, signal) =>
      startNativeProjectChat(doc, projectKey, index.projects.get(projectKey)?.hostName, signal),
    onRenameProject: (projectKey) => {
      triggerNativeRename(document, "project", projectKey);
    },
    onRenameThread: (sessionId) => {
      triggerNativeRename(document, "session", sessionId, {
        ensureActiveSession: () => {
          void api.navigate?.openThread(sessionId).catch(() => undefined);
        },
      });
    },
    onCustomizeProject: openProjectPicker,
    onCustomizeThread: openThreadPicker,
    onTogglePinProject: (projectKey) => {
      persistSettings((cur) => {
        const pinnedProjects = cur.pinnedProjects.includes(projectKey)
          ? cur.pinnedProjects.filter((k) => k !== projectKey)
          : [...cur.pinnedProjects, projectKey];
        return { ...cur, pinnedProjects };
      });
    },
    onTogglePinGroup: (roomId) => {
      persistSettings((cur) => {
        const pinnedGroups = cur.pinnedGroups.includes(roomId)
          ? cur.pinnedGroups.filter((k) => k !== roomId)
          : [...cur.pinnedGroups, roomId];
        return { ...cur, pinnedGroups };
      });
    },
    onCustomizeGroup: (room) => {
      if (!modalHost) return;
      activeModalClose?.();
      activeModalClose = openGroupColorModal({
        host: modalHost, room, settings, locale,
        onSave: (colors) => persistSettings((cur) => {
          const groupTabColors = { ...cur.groupTabColors };
          if (colors) groupTabColors[room.id] = colors;
          else delete groupTabColors[room.id];
          return { ...cur, groupTabColors };
        }),
      });
    },
    onHideGroup: (roomId) => {
      persistSettings((cur) => {
        if (cur.hiddenGroups.includes(roomId) || cur.pinnedGroups.includes(roomId)) return cur;
        return {
          ...cur,
          hiddenGroups: [...cur.hiddenGroups, roomId],
        };
      });
    },
    onRestoreHiddenGroups: () => {
      persistSettings((cur) => ({ ...cur, hiddenGroups: [] }));
    },
    onTogglePinThread: togglePinThread,
    onToggleSortProjects: () => {
      persistSettings((cur) => ({
        ...cur,
        sortProjectTabsByStatus: !cur.sortProjectTabsByStatus,
      }));
    },
    onToggleSortThreads: () => {
      persistSettings((cur) => ({
        ...cur,
        sortThreadTabsByStatus: !cur.sortThreadTabsByStatus,
      }));
    },
    onArchivedSessionDetected: () => {
      scheduleRefresh();
    },
  });

  const stopIconMenu = bindThreadIconMenu(index, {
    locale: () => locale,
    sidebarEnabled: () => !settings.nativeHostUI && settings.sidebarAgentIcons,
    pinned: id => settings.pinnedThreads.includes(id),
    pin: togglePinThread,
    customize: openThreadPicker,
    archiveConfirmed: id => { invalidateSessionPages(); index.markArchived(id); scheduleRefresh(); },
    openFork: async id => {
      invalidateSessionPages();
      if (!api.navigate) throw Error(id);
      await api.navigate.openThread(id);
    },
    dismissPreview: () => collapsedDock.dismissPreview(),
  });

  const fallbackReturnToChat = (preferredId?: string): void => {
    if (preferredId) {
      const targetRow = document.querySelector<HTMLElement>(
        `[data-cx-region="sidebar"] [data-row-key="session:${CSS.escape(preferredId)}"], ` +
          `[data-cx-region="sidebar"] [data-row-key="recent:${CSS.escape(preferredId)}"]`,
      );
      if (targetRow) {
        targetRow.click();
        return;
      }
    }
    const sidebarRow = document.querySelector<HTMLElement>(
      '[data-cx-region="sidebar"] [data-row-key^="session:"][aria-selected="true"], ' +
        '[data-cx-region="sidebar"] [data-row-key^="session:"], ' +
        '[data-cx-region="sidebar"] [data-row-key^="recent:"]',
    );
    if (sidebarRow) {
      sidebarRow.click();
      return;
    }
    const newChatBtn = document.querySelector<HTMLButtonElement>(
      '[data-cx-region="sidebar"] button[class*="newSession"], ' +
        '[data-cx-region="sidebar"] button[aria-label*="新会话"], ' +
        '[data-cx-region="sidebar"] button[aria-label*="新对话"], ' +
        '[data-cx-region="sidebar"] button[aria-label*="New thread"], ' +
        '[data-cx-region="sidebar"] button[aria-label*="New session"], ' +
        '[data-cx-region="sidebar"] button[aria-label*="New chat"]',
    );
    if (newChatBtn) {
      newChatBtn.click();
    } else if (window.history.length > 1) {
      window.history.back();
    }
  };

  const returnToPreviousConversation = (): void => {
    const candidates: string[] = [];
    if (lastActiveSessionId && !index.isArchived(lastActiveSessionId)) {
      candidates.push(lastActiveSessionId);
    }
    try {
      const stored = window.sessionStorage.getItem(LAST_SESSION_STORAGE_KEY);
      if (stored && !index.isArchived(stored)) candidates.push(stored);
    } catch {
      // Ignore storage failures.
    }
    for (const sid of index.sessions.keys()) {
      if (!index.isArchived(sid)) {
        candidates.push(sid);
        break;
      }
    }
    const targetId = candidates.find((id) => typeof id === "string" && id.trim().length > 0);
    if (targetId && api.navigate) {
      void api.navigate.openThread(targetId).catch(() => {
        fallbackReturnToChat(targetId);
      });
      // Safety net: if `openThread` didn't exit the panel (e.g. archived/deleted target), fall back cleanly.
      window.setTimeout(() => {
        if (disposed) return;
        const hasConv = Boolean(
          document.querySelector('[data-cx-region="conversation"], [data-split-workspace]'),
        );
        if (!hasConv) fallbackReturnToChat(targetId);
      }, 140);
      return;
    }
    fallbackReturnToChat(targetId);
  };

  panelBackBar = new PanelBackBarManager(api.dom, returnToPreviousConversation);

  const visibleThreadIdFor = (session: WebActiveSessionInfo | null): string | undefined =>
    document.visibilityState === "visible" && document.querySelector('[data-split-workspace], [data-cx-region="conversation"]')
      ? session?.id : undefined;

  const syncDock = (profile: RemuStudioSettings, activeSessionId?: string): void => {
    collapsedDock.sync({
      doc: document,
      settings: profile,
      index,
      activeSessionId,
      deviceInfo: deviceLabel.current,
      isDark,
      locale,
    });
  };

  const runRefresh = (): void => {
    refreshTimer = null;
    if (disposed) return;

    locale = detectLocale();
    isDark = isDarkThemeActive();
    applyDisplaySettings(api.dom, settings);
    const activeSession = api.session.getActive();
    const profile = displayProfile(settings);
    if (!profile.nativeHostUI) {
      composerRefresh.sync(activeSession);
      sidebarRefresh.sync();
    } else {
      composerRefresh.dispose();
      sidebarRefresh.dispose();
    }
    deviceLabel.sync(profile.showDeviceName, profile.deviceAlias);
    const visibleThreadId = visibleThreadIdFor(activeSession);
    if (visibleThreadId) tabActivity.markRead(visibleThreadId);
    index.scan(document, activeSession);
    if (activeSession && !index.isArchived(activeSession.id)) {
      rememberActiveSession(activeSession);
    }
    if (lastActiveSessionId && index.isArchived(lastActiveSessionId)) {
      lastActiveSessionId = null;
      lastActiveSessionTitle = "";
      try {
        window.sessionStorage.removeItem(LAST_SESSION_STORAGE_KEY);
      } catch {
        // Ignore restricted sessionStorage.
      }
    }

    const pinnedThreads = settings.pinnedThreads.filter(id => !index.isArchived(id));
    if (pinnedThreads.length !== settings.pinnedThreads.length)
      persistSettings(cur => ({ ...cur, pinnedThreads }));
    if (lastActiveSessionId) {
      const idxSess = index.sessions.get(lastActiveSessionId);
      if (idxSess?.title) lastActiveSessionTitle = idxSess.title;
    }



    subthreads.setConfig(profile.enableSubthreadFolding, profile.openSubthreadsInFloatingWindow);
    subthreads.sync(document, index, activeSession?.id, locale, scheduleRefresh);

    sidebarLimits.sync(profile);
    floatingWindows.syncContext(isDark, locale);

    workspaceTabs.sync({
      doc: document,
      settings: profile,
      index,
      activeSession,
      visibleThreadId,
      tabActivity,
      deviceInfo: deviceLabel.current,
      isDark,
      locale,
    });

    syncDock(profile, activeSession?.id);

    if (profile.sidebarAgentIcons) decorations.sync(document, settings, id => workspaceTabs.agentSpec(id), isDark, id => index.sessions.get(id)?.projectKey, activeSession?.id);
    else decorations.dispose();
    refreshPreview?.();
    if (profile.showPanelBack) panelBackBar.sync(document, locale, lastActiveSessionTitle);
    else panelBackBar.dispose();

  };

  let refreshMicrotask = false;
  const scheduleRefresh = (): void => {
    if (disposed || refreshTimer !== null) return;
    refreshTimer = window.setTimeout(runRefresh, 60);
  };

  // Surface swaps (Conversation <-> Group Chat) must update tabs before the next paint
  // so Row 2 never lingers or arrives 60ms late and jerks the page vertically.
  const flushRefreshBeforePaint = (): void => {
    if (disposed || refreshMicrotask) return;
    if (refreshTimer !== null) {
      window.clearTimeout(refreshTimer);
      refreshTimer = null;
    }
    refreshMicrotask = true;
    queueMicrotask(() => {
      refreshMicrotask = false;
      if (!disposed) runRefresh();
    });
  };

  // Load persisted settings from shared Host storage.
  void api.storage
    .get()
    .then((raw) => {
      if (disposed) return;
      settings = normalizeSettings(raw);
      runRefresh();
    })
    .catch(() => {
      if (!disposed) runRefresh();
    });

  const stopStorage = api.storage.onChange((raw) => {
    settings = normalizeSettings(raw);
    scheduleRefresh();
  });

  const stopSession = api.session.onChange((next) => {
    invalidateSessionPages();
    composerRefresh.onSessionChange(next);
    rememberActiveSession(next);
    scheduleRefresh();
  });

  const onExitExtensionPage = (event: Event): void => {
    event.preventDefault();
    returnToPreviousConversation();
  };
  window.addEventListener("tabfold:exit-page", onExitExtensionPage);

  // A menu click may be cancelled or fail. Only act on confirmed archive state.
  const stopTree = api.threads?.watchTree((tree) => {
    const change = index.updateTree(tree);
    if (change) invalidateSessionPages();
    if (change === "tree") scheduleRefresh();
    else if (change === "activity") {
      workspaceTabs.syncActivity();
      if (document.querySelector(".remu-collapsed-dock")) {
        syncDock(displayProfile(settings), api.session.getActive()?.id);
      }
    }
  });

  // Watch DOM changes in sidebar, theme attributes, live status dots, and panel transitions.
  const OWN_CONTAINERS =
    ".remu-device-label, .remu-collapsed-dock, .remu-dock-style-menu, .remu-single-chrome, .remu-iframe-layer, .remu-split-shell, .remu-overlay-root, .remu-modal-host, .remu-float-layer, .remu-subcount-mount, .remu-work-ring-mount, .remu-icon-slot-mount, .remu-sticker-mount, .remu-customize-trigger-mount, .remu-panel-back-bar";

  const SURFACE_SWAP_SELECTOR = '[data-group-chat-page], [data-cx-region="conversation"], [data-split-workspace]';
  const domObserver = new MutationObserver((records) => {
    let needsRefresh = false;
    for (const m of records) {
      if (isContentMutation(m)) continue;
      const target = m.target as Element;
      if (target instanceof HTMLElement && target.closest(OWN_CONTAINERS) !== null) {
        continue;
      }
      if (m.type === "attributes" && m.attributeName?.startsWith("data-cx-ext-tabfold-")) {
        continue;
      }
      if (m.type === "attributes" && m.attributeName === "data-group-chat-page") {
        flushRefreshBeforePaint();
        return;
      }
      if (m.type === "childList") {
        if (m.removedNodes.length && target instanceof HTMLElement && target.matches('[data-project-activity="ongoing"]')) { scheduleRefresh(); return; }
        // Ignore pure extension mount insertions/removals inside foreign parents.
        const touched = [...m.addedNodes, ...m.removedNodes];
        if (
          touched.length > 0 &&
          touched.every(
            (n) => n instanceof HTMLElement && n.hasAttribute("data-cx-web-ext-mount"),
          )
        ) {
          continue;
        }
        if (touched.some((n) => n instanceof Element && (n.matches(SURFACE_SWAP_SELECTOR) || n.querySelector(SURFACE_SWAP_SELECTOR)))) {
          flushRefreshBeforePaint();
          return;
        }
      }
      needsRefresh = true;
    }
    if (needsRefresh) scheduleRefresh();
  });
  domObserver.observe(document.documentElement, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: [
      "data-ds-dark-theme",
      "data-phone",
      "data-sidebar-collapsed",
      "data-sidebar-zero",
      "data-sidebar-hidden",
      "lang",
      "aria-expanded",
      "aria-selected",
      "aria-label",
      "data-state",
      "data-session-status",
      "data-group-chat-page", "data-group-room-id", "data-group-status", "title",
      "data-harness-id",
      "src",
      "data-project-activity",
      "aria-busy",
      "inert",
      "data-files-state",
      "data-files-root",
    ],
  });

  const onNativeIconError = (event: Event) => {
    if (event.target instanceof HTMLImageElement &&
        event.target.matches('[data-cx-region="sidebar"] [data-harness-id] img') &&
        !event.target.closest(".remu-agent-repair")) scheduleRefresh();
  };
  document.addEventListener("error", onNativeIconError, {capture: true, signal: api.signal});
  const onVisibilityChange = scheduleRefresh;
  document.addEventListener("visibilitychange", onVisibilityChange, { signal: api.signal });
  applyDisplaySettings(api.dom, settings);
  scheduleRefresh();

  const dispose = (): void => {
    if (disposed) return;
    disposed = true;
    if (refreshTimer !== null) window.clearTimeout(refreshTimer);
    domObserver.disconnect();
    document.removeEventListener("error", onNativeIconError, true);
    window.removeEventListener("tabfold:exit-page", onExitExtensionPage);
    document.removeEventListener("visibilitychange", onVisibilityChange);
    stopStorage();
    stopSession();
    stopTree?.();
    activeModalClose?.();
    composerRefresh.dispose();
    deviceLabel.dispose();
    invalidateSessionPages();
    stopIconMenu();
    collapsedDock.dispose();
    sidebarLimits.dispose();
    sidebarRefresh.dispose();
    floatingWindows.dispose();
    panelBackBar.dispose();
    decorations.dispose();
    subthreads.dispose();
    workspaceTabs.dispose();
    index.dispose();
    modalHost?.dispose();
    for (const name of ["compact", "hide-sidebar-header", "compact-conv-header", "stabilize-controls", "dragging-any", ...COLLAPSED_STYLE_MARKS, ...Object.values(sidebarSections)]) {
      safeUnmark(api.dom, document.documentElement, name);
    }
  };

  api.signal.addEventListener("abort", dispose, { once: true });
  return dispose;
}
