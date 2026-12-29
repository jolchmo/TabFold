import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { build } from "esbuild";

async function exerciseV14(WorkspaceTabsController, DeviceLabel, normalizeSettings, TabActivity, mountSettings) {
  const find = (s) => document.querySelector(s);
  const dom = {
    mark(el, name) { el.setAttribute("data-cx-ext-tabfold-" + name, ""); },
    unmark(el, name) { el.removeAttribute("data-cx-ext-tabfold-" + name); },
    mount(el, position) {
      const container = document.createElement("div");
      el[position](container);
      return { container, dispose: () => container.remove() };
    },
  };

  const app = find('[data-cx-region="app"]');
  const sidebar = find('[data-cx-region="sidebar"]');
  const conv = find('[data-cx-region="conversation"]');

  const sessions = new Map([
    ["t1", { id: "t1", title: "为首页添加明暗主题切换功能", status: "", projectKey: "local-proj" }],
    ["t2", { id: "t2", title: "调整手机端导航栏", status: "", projectKey: "local-proj" }],
    ["t3", { id: "t3", title: "第三个会话标签", status: "", projectKey: "local-proj" }],
    ["r1", { id: "r1", title: "远端会话", status: "", projectKey: "remote-workspace:dev", isRemote: true }],
  ]);
  const index = {
    projects: new Map([
      ["local-proj", { key: "local-proj", label: "Macbook", isRemote: false, expanded: true, sessionIds: ["t1", "t2", "t3"] }],
      ["remote-workspace:dev", { key: "remote-workspace:dev", label: "sample-api", hostId: "h1", hostName: "dev-lab", isRemote: true, expanded: true, sessionIds: ["r1"] }],
    ]),
    sessions,
    tree: { parents: {}, handoffs: {}, nodes: {} },
    isArchived: () => false,
    isPendingArchive: () => false,
  };

  let settings = normalizeSettings({
    compactTabs: true,
    useTabLights: true,
    showTabClose: true,
    showGroupTabs: true,
    showDeviceName: true,
    compactConversationHeader: true,
    enableTabShortcuts: true,
  });
  const tabActivity = new TabActivity();
  let current = "t1";
  let switcherClicks = 0;

  find("[data-computer-switcher-trigger]").addEventListener("click", () => { switcherClicks += 1; });

  const deviceLabel = new DeviceLabel(dom);
  const tabs = new WorkspaceTabsController(dom, {
    resolveProjectIcon: () => undefined,
    describeHarness: (id) => ({ name: id, icon: "data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg'/>#" + id }),
    openNativeThread(id) { current = id; },
    onNewChatInProject: async () => true,
    onTogglePinProject: () => {},
    onTogglePinGroup(id) {
      settings = normalizeSettings({
        ...settings,
        pinnedGroups: settings.pinnedGroups.includes(id)
          ? settings.pinnedGroups.filter((x) => x !== id)
          : [...settings.pinnedGroups, id],
      });
      sync();
    },
    onHideGroup(id) {
      settings = normalizeSettings({
        ...settings,
        hiddenGroups: [...settings.hiddenGroups, id],
        pinnedGroups: settings.pinnedGroups.filter((x) => x !== id),
      });
      sync();
    },
    onRestoreHiddenGroups() {
      settings = normalizeSettings({ ...settings, hiddenGroups: [] });
      sync();
    },
    onTogglePinThread: () => {},
    onToggleSortProjects: () => {},
    onToggleSortThreads: () => {},
    onProjectHistory: () => {},
    onRenameProject: () => {},
    onRenameThread: () => {},
    onCustomizeProject: () => {},
    onCustomizeThread: () => {},
    openSubthreadFloating: () => {},
    openThreadFloating: () => {},
    onRemoteProjectsRecovered: () => {},
  });

  function sync(id = current, isBlank = false) {
    current = id;
    deviceLabel.sync(settings.showDeviceName, settings.deviceAlias);
    if (settings.compactConversationHeader) dom.mark(document.documentElement, "compact-conv-header");
    else dom.unmark(document.documentElement, "compact-conv-header");
    if (settings.hideSidebarDeviceFooter) dom.mark(document.documentElement, "hide-device-footer");
    else dom.unmark(document.documentElement, "hide-device-footer");
    if (settings.hideSidebarPanels) dom.mark(document.documentElement, "hide-panels");
    else dom.unmark(document.documentElement, "hide-panels");
    dom.mark(document.documentElement, "hide-sidebar-header");
    tabs.sync({
      tabActivity,
      doc: document,
      settings,
      index,
      locale: "zh-CN",
      isDark: false,
      deviceInfo: deviceLabel.current,
      activeSession: { id, workspaceId: id === "r1" ? "remote-workspace:dev" : "local-proj", isBlank },
    });
  }

  // Open local + remote projects and 3 local threads
  sync("r1");
  sync("t1");
  sync("t2");
  sync("t3");

  // 1. Check compact width cap & remote host micro-badge in compact mode
  const t1Width = find('.remu-thread-tab[data-remu-thread-id="t1"]').getBoundingClientRect().width;
  const compactRemoteHost = find('.remu-proj-tab[data-remu-project-key="remote-workspace:dev"] .remu-tab-host.is-compact-host')?.textContent;

  const remoteTab = () => find('.remu-proj-tab[data-remu-project-key="remote-workspace:dev"]');
  for (const compactTabs of [true,false]) {
    settings = normalizeSettings({...settings,compactTabs,showProjectHost:false});
    sync();
    const el = remoteTab();
    if(el.classList.contains("has-remote-host") || el.querySelector(".remu-tab-host, .remu-tab-host-icon") ||
       el.querySelector(".remu-proj-select").title.includes("dev-lab") ||
       !el.textContent.includes("sample-api") || !el.querySelector(".remu-tab-close") || !settings.showDeviceName)
      throw Error("remote badge toggle changed project controls");
    settings = normalizeSettings({...settings,showProjectHost:true});
    sync();
    if(remoteTab().querySelector(".remu-tab-host")?.textContent!=="dev-lab") throw Error("badge not restored");
  }
  settings = normalizeSettings({...settings,compactTabs:true});
  sync();

  // 2. Check Draft Tab ("新建对话") icon from [data-composer-toolbar] [data-harness-trigger] + proper padding
  const toolbar = document.createElement("div");
  toolbar.setAttribute("data-composer-toolbar", "");
  toolbar.innerHTML = `<button data-harness-trigger title="Antigravity"><img src="/harness-icons/antigravity" width="16" height="16"></button>`;
  conv.append(toolbar);
  find(".remu-thread-row .remu-strip-add-btn").click();
  await Promise.resolve();
  const draftEl = find("[data-remu-draft]");
  const draftSelect = draftEl?.querySelector(".remu-thread-select.remu-draft-select");
  const draftPaddingLeft = draftSelect ? parseFloat(getComputedStyle(draftSelect).paddingLeft) : 0;
  const draftImgSrc = draftSelect?.querySelector(".remu-tab-harness-badge img")?.getAttribute("src");
  const draftAgentId = draftSelect?.querySelector(".remu-tab-harness-badge")?.dataset.remuAgent;

  // Switch agent inside [data-harness-trigger] to inline vector SVG (e.g. Codex) and re-sync while blank
  toolbar.innerHTML = `<button data-harness-trigger title="Codex"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8"/></svg></button>`;
  sync("blank-draft", true);
  const draftSwitchedAgent = find("[data-remu-draft] .remu-tab-harness-badge")?.dataset.remuAgent;
  const draftHasCapturedSvg = Boolean(find("[data-remu-draft] .remu-harness-captured-svg"));
  // Close draft
  find("[data-remu-draft] .remu-tab-close").click();
  sync("t3");

  // 3. Check Group Tabs: avatar, live running/done status, pin, hide, restore
  const groupTabA = find('.remu-group-tab[data-remu-group-id="g1"]');
  const groupAvatarSrc = groupTabA?.querySelector(".remu-group-avatar img")?.getAttribute("src");
  const groupRunningDot = Boolean(groupTabA?.querySelector(".remu-thread-activity.is-running"));
  // Right-click g1 -> pin
  groupTabA.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
  find('[data-remu-menu-action="pin-group"]').click();
  const groupPinnedInStrip = Boolean(find('.remu-proj-pinned-strip .remu-group-tab[data-remu-group-id="g1"]'));
  // Right-click g2 -> hide
  find('.remu-group-tab[data-remu-group-id="g2"]').dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
  find('[data-remu-menu-action="hide-group"]').click();
  const groupHidden = !find('.remu-group-tab[data-remu-group-id="g2"]');
  // Restore via g1 context menu
  find('.remu-group-tab[data-remu-group-id="g1"]').dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
  find('[data-remu-menu-action="restore-hidden-groups"]').click();
  const groupRestored = Boolean(find('.remu-group-tab[data-remu-group-id="g2"]'));

  // 4. Device label interactive + no top-bar device pill when collapsed (moved into collapsed dock) + hide panel toggle ^
  find(".remu-device-label").click();
  const expandedClickCount = switcherClicks;
  settings = normalizeSettings({ ...settings, hideSidebarPanels: true, hideSidebarDeviceFooter: true });
  sync();
  const panelBtnHidden = !find("button._panelToggleBtn_a").checkVisibility();
  const footerHeightZero = find("._footerActions_a").getBoundingClientRect().height === 0;
  // Collapse sidebar -> Row 1 no longer renders .remu-top-device-pill (device lives in left collapsed dock above groups)
  app.setAttribute("data-sidebar-collapsed", "");
  sidebar.className = "_collapsed_a";
  sync();
  const noTopDevicePillWhenCollapsed = !find(".remu-top-device-pill");
  app.removeAttribute("data-sidebar-collapsed");
  sidebar.className = "";
  sync();

  // 5. Compact empty native conversation header vs header with breadcrumb
  const convHeader = find("[data-conversation-header]");
  const compactedPos = getComputedStyle(convHeader).position;
  const crumbSep = document.createElement("span");
  crumbSep.className = "_crumbSep_a";
  crumbSep.textContent = "/";
  convHeader.querySelector("nav").append(crumbSep);
  const withBreadcrumbPos = getComputedStyle(convHeader).position;
  crumbSep.remove();

  // 6. Close tabs to right + Reopen closed tab via Ctrl/Cmd+Shift+T + tab cycling shortcut
  sync("t1");
  find('.remu-thread-tab[data-remu-thread-id="t1"]').dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
  find('[data-remu-menu-action="close-tabs-right"]').click();
  const afterCloseRightCount = document.querySelectorAll(".remu-thread-tab").length;
  const isMac = /mac|iphone|ipad/i.test(navigator.platform || navigator.userAgent);
  window.dispatchEvent(new KeyboardEvent("keydown", {
    key: "T", code: "KeyT", shiftKey: true, metaKey: isMac, ctrlKey: !isMac, bubbles: true, cancelable: true,
  }));
  const afterReopenCount = document.querySelectorAll(".remu-thread-tab").length;
  const reopenedId = current;
  settings = normalizeSettings({...settings,pinnedThreads:["t1"]});
  sync("t2");
  sync("t3");
  find('.remu-thread-tab[data-remu-thread-id="t2"]').dispatchEvent(new MouseEvent("contextmenu",{bubbles:true,cancelable:true}));
  find('[data-remu-menu-action="close-other-tabs"]').click();
  if (!find('.remu-thread-tab.is-pinned[data-remu-thread-id="t1"]') ||
      !find('.remu-thread-tab[data-remu-thread-id="t2"]') || find('.remu-thread-tab[data-remu-thread-id="t3"]'))
    throw Error("batch close lost pinned tab or failed to close ordinary tab");

  // 7. Settings page renders new sections & preserves deviceAlias on import
  let stored = { ...settings, deviceAlias: "my-local-mac" };
  const pageHost = document.createElement("div");
  document.body.append(pageHost);
  const closePage = await mountSettings(pageHost, {
    locale: "zh-CN",
    colorScheme: "light",
    onLocaleChange: () => () => {},
    onColorSchemeChange: () => () => {},
    storage: {
      get: async () => stored,
      set: async (v) => { stored = v; return v; },
      onChange: () => () => {},
    },
  });
  const projectSwitch = () => pageHost.querySelector('[data-key="showProjectRow"]');
  if (!projectSwitch().checked) throw Error("project row default");
  projectSwitch().click();
  await Promise.resolve();
  if (stored.showProjectRow!==false || !pageHost.querySelector('[data-key="showGroupTabs"]').disabled) throw Error("project row off");
  projectSwitch().click();
  await Promise.resolve();
  const limit = key => pageHost.querySelector('[data-key="'+key+'"]');
  if (limit('sidebarGroupLimit').value!=="3" || limit('sidebarRecentLimit').value!=="7") throw Error("sidebar defaults");
  for (const v of ["-1","0","-2","2.3"]) {
    const control = limit("sidebarRecentLimit");
    control.value=v;control.dispatchEvent(new Event("change"));await Promise.resolve();
    if (stored.sidebarRecentLimit!==-1 || limit("sidebarRecentLimit").value!=="-1") throw Error("sidebar limit "+v);
  }
  const settingsCards = pageHost.querySelectorAll(".rt-card").length;
  const hasExportBtn = Boolean(pageHost.querySelector('[data-key="exportSettings"]'));
  pageHost.querySelector('[data-key="showProjectHost"]').click();
  await Promise.resolve();
  if (stored.showProjectHost !== false || !stored.showDeviceName) throw Error("independent device toggle not saved");
  closePage();

  deviceLabel.dispose();
  tabs.dispose();
  return {
    t1Width,
    compactRemoteHost,
    draftHasSelect: Boolean(draftSelect),
    draftPaddingLeft,
    draftImgSrc,
    draftAgentId,
    draftSwitchedAgent,
    draftHasCapturedSvg,
    groupAvatarSrc,
    groupRunningDot,
    groupPinnedInStrip,
    groupHidden,
    groupRestored,
    expandedClickCount,
    panelBtnHidden,
    footerHeightZero,
    noTopDevicePillWhenCollapsed,
    compactedPos,
    withBreadcrumbPos,
    afterCloseRightCount,
    afterReopenCount,
    reopenedId,
    settingsCards,
    hasExportBtn,
  };
}

test("v1.4.0 draft agent/layout, group avatars/status/pin/hide, collapsed device badge, compact header and shortcuts", { timeout: 30000 }, async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), "remu-v14-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const chrome = process.env.CHROME_BIN || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
  const { outputFiles } = await build({
    stdin: {
      contents: `
        import { WorkspaceTabsController } from "./src/web/workspace-tabs.ts";
        import { DeviceLabel } from "./src/web/device-label.ts";
        import { TabActivity } from "./src/web/tab-activity.ts";
        import { normalizeSettings } from "./src/shared/settings.ts";
        import { mount } from "./src/page/index.ts";
        try {
          document.body.textContent = JSON.stringify(await (${exerciseV14})(
            WorkspaceTabsController, DeviceLabel, normalizeSettings, TabActivity, mount
          ));
        } catch (error) { document.body.textContent = String(error.stack); }
      `,
      resolveDir: process.cwd(),
    },
    bundle: true, platform: "browser", format: "esm", write: false,
  });
  const page = path.join(dir, "test.html");
  const css = await readFile("src/web/style.css", "utf8");
  await writeFile(page, `<!doctype html><meta charset="utf-8"><style>${css}
    [data-cx-region="app"] { display: grid; grid-template-columns: 200px 1fr; width: 1200px; height: 700px; }
    [data-cx-region="conversation"] { position: relative; display: flex; flex-direction: column; height: 600px; }
    [data-conversation-header] { position: static; min-height: 46px; }
  </style>
  <div data-cx-region="app">
    <div class="_sidebarCol_a">
      <aside data-cx-region="sidebar">
        <div class="_logoRow_a"><span class="_brand_a">codex HOST</span></div>
        <div class="_newSessionRow_a"><button class="_newSession_a">New</button><button class="_panelToggleBtn_a" aria-expanded="true">^</button></div>
        <nav class="_panelList_a"><button>Plugins</button></nav>
        <div data-sidebar-group-chats aria-expanded="true"></div>
        <div data-group-room-id="g1">
          <span class="_avatarSlot_a"><img src="/group-avatars/builtin/team.webp" width="16" height="16"></span>
          <span class="_title_a">发布计划</span>
          <span data-group-status="ongoing"></span>
        </div>
        <div data-group-room-id="g2">
          <span class="_avatarSlot_a"><img src="/group-avatars/builtin/data.webp" width="16" height="16"></span>
          <span class="_title_a">设计小组</span>
        </div>
        <div class="_footerActions_a">
          <button data-computer-switcher-trigger><span class="_triggerName_a">测试的MacBook Air (22)</span></button>
        </div>
      </aside>
    </div>
    <main data-layout-center-col>
      <section data-cx-region="conversation">
        <header data-conversation-header data-cx-region="topbar">
          <div data-slot="conversation.session.header">
            <div class="_titleRow_a">
              <div class="_titleCluster_a"><nav><span class="_crumbCurrent_a">Title</span></nav></div>
              <div class="_headerCorner_a"><button type="button">Panel</button></div>
            </div>
          </div>
        </header>
      </section>
    </main>
  </div>
  <script type="module">${outputFiles[0].text}</script>`);
  const { stdout } = await promisify(execFile)(chrome, [
    "--headless", "--no-first-run", "--disable-background-networking", "--dump-dom",
    "--user-data-dir=" + path.join(dir, "profile"), pathToFileURL(page).href,
  ], { timeout: 20000, maxBuffer: 2 * 1024 * 1024 });
  const result = stdout.match(/<body[^>]*>([\s\S]*?)<\/body>/)?.[1]?.trim();
  assert.ok(result?.startsWith("{"), result?.slice(0, 600) || "v1.4 fixture did not run");
  const actual = JSON.parse(result);
  assert.ok(actual.t1Width > 184 && actual.t1Width <= 300);
  assert.equal(actual.compactRemoteHost, "dev-lab");
  assert.equal(actual.draftHasSelect, true);
  assert.ok(actual.draftPaddingLeft >= 6, `expected >=6px left padding, got ${actual.draftPaddingLeft}`);
  assert.equal(actual.draftImgSrc, "/harness-icons/antigravity");
  assert.equal(actual.draftAgentId, "antigravity");
  assert.equal(actual.draftSwitchedAgent, "codex");
  assert.equal(actual.draftHasCapturedSvg, true);
  assert.equal(actual.groupAvatarSrc, "/group-avatars/builtin/team.webp");
  assert.equal(actual.groupRunningDot, true);
  assert.equal(actual.groupPinnedInStrip, true);
  assert.equal(actual.groupHidden, true);
  assert.equal(actual.groupRestored, true);
  assert.equal(actual.expandedClickCount, 1);
  assert.equal(actual.panelBtnHidden, true);
  assert.equal(actual.footerHeightZero, true);
  assert.equal(actual.noTopDevicePillWhenCollapsed, true);
  assert.equal(actual.compactedPos, "absolute");
  assert.equal(actual.withBreadcrumbPos, "static");
  assert.equal(actual.afterCloseRightCount, 1);
  assert.equal(actual.afterReopenCount, 2);
  assert.equal(actual.reopenedId, "t3");
  assert.equal(actual.settingsCards, 3);
  assert.equal(actual.hasExportBtn, true);
});
