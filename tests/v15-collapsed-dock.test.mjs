import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { build } from "esbuild";

async function exerciseV15(CollapsedDockController, normalizeSettings, mountSettings) {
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

  let settings = normalizeSettings({ collapsedSidebarStyle: "rail", hideSidebarHistoryNav: true });
  const sessions = new Map([
    ["t1", { id: "t1", title: "检查首页布局", projectKey: "p1", status: "running", updatedAtMs: 500 }],
    ["t2", { id: "t2", title: "对比网页版本", projectKey: "p1", status: "done", updatedAtMs: 400 }],
    ["t3", { id: "t3", title: "发布新版文档", projectKey: "p2", status: "", updatedAtMs: 300 }],
    ["t4", { id: "t4", title: "整理图标列表", projectKey: "p2", status: "", updatedAtMs: 250 }],
    ["t5", { id: "t5", title: "更新主题样式", projectKey: "p2", status: "", updatedAtMs: 200 }],
    ["t6", { id: "t6", title: "新增搜索功能", projectKey: "p2", status: "", updatedAtMs: 150 }],
  ]);
  const index = {
    projects: new Map([
      ["p1", { key: "p1", label: "Macbook", sessionIds: ["t1", "t2"] }],
      ["p2", { key: "p2", label: "sample-api", sessionIds: ["t3", "t4", "t5", "t6"] }],
    ]),
    sessions,
    tree: { parents: {}, handoffs: {}, nodes: {} },
    isArchived: () => false,
    isPendingArchive: () => false,
  };
  const groups = {
    rooms: [
      { id: "g1", title: "设计小组", avatarUrl: "/group-avatars/builtin/a.webp", status: "running" },
      { id: "g2", title: "发布计划", avatarUrl: "/group-avatars/builtin/b.webp", status: "" },
    ],
    active: null,
  };

  let openedGroup = "";
  let openedThread = "";
  let searchClicks = 0;
  let deviceClicks = 0;
  let settingsClicks = 0;
  let pluginPanelClicks = 0;
  find("button._searchButton_a").addEventListener("click", () => { searchClicks += 1; });
  find('nav._panelList_a button[aria-label="插件"]').addEventListener("click", () => { pluginPanelClicks += 1; });
  find("[data-computer-switcher-trigger]").addEventListener("click", () => {
    deviceClicks += 1;
    const pop = document.createElement("div");
    pop.className = "_menu_hkmxq_12";
    pop.setAttribute("role", "menu");
    pop.style.cssText = "position:fixed;left:8px;top:300px;width:220px;height:200px;";
    pop.textContent = "Computers";
    document.body.append(pop);
  });
  find('button[data-slot="settings.trigger"]').addEventListener("click", () => { settingsClicks += 1; });
  // Real watchTree snapshots can omit almost every recent session.
  const priorFetch = window.fetch;
  const page = [
    {sessionId:"old",updatedAt:50},
    {sessionId:"local",updatedAt:100,projections:{values:{sessionListMetadata:{lastPromptAt:600}}}},
    {sessionId:"web-remote:recent",updatedAt:800},
    {sessionId:"hidden",updatedAt:999,archived:true},
    {sessionId:"child",updatedAt:1000,projections:{values:{threadTreeParent:"old"}}},
  ];
  const expectedTop = ["web-remote:recent","local","old"];
  window.fetch = async () => new Response(JSON.stringify({result:{ok:true,value:{items:page}}}));
  const sample = {...index, sessions:new Map([["old",{id:"old",title:"old"}]]),
    tree:{parents:{},handoffs:{},nodes:{old:{updatedAtMs:50}}}};
  const refreshDock = () => probe.sync({doc:document,settings:{...settings,collapsedSidebarStyle:"pill"},
    index:sample,activeSessionId:"old",isDark:false,locale:"zh-CN"});
  const probe = new CollapsedDockController(dom, {refreshDock,getGroups:()=>groups,
    threadStatus:()=>"",agentSpec:()=>({harnessId:"codex"})});
  refreshDock();
  await new Promise(resolve=>setTimeout(resolve,20));
  const rendered = [...document.querySelectorAll('.remu-dock-list[data-list="thread"] button')]
    .map(btn=>btn.dataset.remuDockItem.slice(7));
  if (rendered.slice(0,expectedTop.length).join()!==expectedTop.join() || rendered.includes("child") || rendered.includes("hidden"))
    throw Error("sparse tree order "+rendered);
  probe.dispose();
  window.fetch = priorFetch;
  const dock = new CollapsedDockController(dom, {
    getGroups: () => groups,
    openGroup: (id) => { openedGroup = id; },
    openThread: (id) => { openedThread = id; },
    agentSpec: (id) => ({ harnessId: id === "t1" ? "antigravity" : "codex" }),
    threadStatus: (id) => sessions.get(id)?.status || "",
    setCollapsedStyle: (st) => {
      settings = normalizeSettings({ ...settings, collapsedSidebarStyle: st });
      sync();
    },
  });

  function sync() {
    if (settings.hideSidebarHistoryNav) dom.mark(document.documentElement, "hide-history-nav");
    else dom.unmark(document.documentElement, "hide-history-nav");
    for (const s of ["rail", "wheel", "pill", "off"]) {
      if (settings.collapsedSidebarStyle === s) dom.mark(document.documentElement, "collapsed-" + s);
      else dom.unmark(document.documentElement, "collapsed-" + s);
    }
    dock.sync({
      doc: document,
      settings,
      index,
      activeSessionId: "t1",
      deviceInfo: { label: "MacBook Air", fullName: "测试的MacBook Air" },
      isDark: false,
      locale: "zh-CN",
    });
  }

  sync();
  const originalSettings = settings;
  groups.rooms.push({id:"g3",title:"Third"});
  for(let i=7;i<=10;i++) sessions.set("t"+i,{id:"t"+i,title:"Thread "+i,projectKey:"p1",status:""});
  settings = normalizeSettings({...settings,sidebarRecentLimit:-1});
  for(const style of ["pill","rail"]) {
    settings.collapsedSidebarStyle=style;
    sync();
    const first = () => find('.remu-dock-list[data-list="thread"] button')?.dataset.remuDockItem;
    index.tree.nodes.t6 = {updatedAtMs: 900};
    sync();
    if (first() !== "thread:t6") throw Error(style+" active running thread beat latest");
    settings.pinnedThreads = ["t5"];
    sync();
    if (first() !== "thread:t5") throw Error(style+" pin lost");
    settings.pinnedThreads = [];
    index.tree.nodes.t6.updatedAtMs = 100;
    sync();
    if (first() !== "thread:t1") throw Error(style+" stale timestamp");
    delete index.tree.nodes.t6;
    const recent = find('.remu-dock-list[data-list="thread"]');
    const groupList = find('.remu-dock-list[data-list="group"]');
    recent.scrollTop=1000;
    if(recent.childElementCount!==10 || recent.clientHeight!==256 || recent.scrollTop!==111 || groupList.scrollTop!==0)
      throw Error(style+" independent scroll "+[recent.childElementCount,recent.clientHeight,recent.scrollTop]);
  }
  groups.rooms.pop();
  for(let i=7;i<=10;i++) sessions.delete("t"+i);
  settings=originalSettings;
  sync();
  const historyHiddenByDefault = !find("[data-history-navigation]").checkVisibility();
  const nativeRailSearchCollapsed = find("._search_a").getBoundingClientRect().height === 0;
  const nativeRailTopStripCollapsed = find("._topStrip_a").getBoundingClientRect().height === 0;

  // Mode A: Rail — verify head=[search], foot=[device, settings], chevron on device, in-place panel reuse, popover opens to right
  const panelRef = find(".remu-dock-panel");
  const railRestWidth = panelRef.getBoundingClientRect().width;
  const headActions = [...find(".remu-dock-head").querySelectorAll("[data-remu-dock-action]")].map((b) => b.dataset.remuDockAction);
  const footActions = [...find(".remu-dock-foot").querySelectorAll("[data-remu-dock-action]")].map((b) => b.dataset.remuDockAction);
  const noCycleButton = !find("[data-remu-dock-cycle]");
  const deviceAboveSettings =
    headActions[0] === "panels" &&
    headActions[1] === "search" &&
    footActions[0] === "device" &&
    footActions[1] === "settings" &&
    Boolean(find('.remu-dock-head [data-remu-dock-action="panels"] .remu-dock-action-ic svg rect')) &&
    Boolean(find('.remu-dock-head [data-remu-dock-action="panels"] .remu-dock-chev')) &&
    Boolean(find('.remu-dock-foot [data-remu-dock-action="device"] .remu-dock-chev'));
  const railGroupAvatar = find('[data-remu-dock-item="group:g1"] img')?.getAttribute("src");
  const stable = find('[data-remu-dock-item="thread:t1"]');
  const oldStatus = sessions.get("t1").status;
  sessions.get("t1").status = "waiting";
  sync();
  if (!stable.isConnected || !stable.querySelector(".is-waiting")) throw Error("status rebuilt drawer");
  sessions.get("t1").status = oldStatus;
  sync();
  const railHasStatusDot = Boolean(find('[data-remu-dock-item="thread:t1"] .remu-dock-status-pip'));
  panelRef.dispatchEvent(new PointerEvent("pointerenter", { bubbles: true }));
  const isOpen = () => panelRef.closest(".remu-collapsed-dock").classList.contains("is-open");
  const widthMs = () => parseFloat(getComputedStyle(panelRef).transitionDuration.split(",")[0])*1000;
  if (!isOpen() || widthMs() > 120) throw Error("slow drawer entry");
  panelRef.dispatchEvent(new PointerEvent("pointerleave"));
  if (!isOpen()) throw Error("missing exit grace period");
  panelRef.dispatchEvent(new PointerEvent("pointerenter"));
  await new Promise(r => setTimeout(r, 75));
  if (!isOpen()) throw Error("reentry failed to cancel exit");
  panelRef.dispatchEvent(new PointerEvent("pointerleave"));
  await new Promise(r => setTimeout(r, 75));
  if (isOpen() || widthMs() > 95) throw Error("slow drawer exit");
  panelRef.dispatchEvent(new PointerEvent("pointerenter"));
  panelRef.getAnimations({ subtree: true }).forEach((a) => a.finish());
  const railExpandedWidth = parseFloat(getComputedStyle(panelRef).width);
  find('[data-remu-dock-item="group:g1"]').click();
  groups.active = "g1";
  sync();
  const panelReusedInPlace = find(".remu-dock-panel") === panelRef;
  const stayedOpenAfterClick = find(".remu-collapsed-dock").classList.contains("is-open");
  find('.remu-dock-head [data-remu-dock-action="search"]').click();
  const priorItem = find('[data-remu-dock-item="group:g1"]');
  find('nav._panelList_a button[aria-label="插件"]').setAttribute("aria-current","page");
  sync();
  if (!priorItem.isConnected) throw Error("native panel selection rebuilt dock");
  // Click top CodexHost button -> opens submenu to the RIGHT with native unhidden panels + Expand Sidebar
  find('.remu-dock-head [data-remu-dock-action="panels"]').click();
  const panelsMenu = find(".remu-dock-panels-menu");
  if (!find('[data-remu-dock-panel-item="插件"].is-active')) throw Error("stale panel selection");
  const panelsMenuAnchoredRight =
    Boolean(panelsMenu) &&
    parseFloat(panelsMenu.style.left) >= Math.round(panelRef.getBoundingClientRect().left + 244 + 6) &&
    Boolean(find('[data-remu-dock-panel-item="__expand__"]'));
  find('[data-remu-dock-panel-item="插件"]')?.click();
  // Click Device IMMEDIATELY -> CSS custom properties + !important lock native computer menu to the RIGHT
  // even when React overwrites inline style.left to 8px!
  find('.remu-dock-foot [data-remu-dock-action="device"]').click();
  await new Promise((r) => setTimeout(r, 60));
  const compMenu = find("._menu_hkmxq_12");
  if (compMenu) compMenu.style.left = "8px"; // simulate React overwriting inline style
  const devicePopoverAnchoredRight =
    Boolean(compMenu) &&
    document.documentElement.hasAttribute("data-remu-comp-popover-right") &&
    parseFloat(getComputedStyle(compMenu).left) >= Math.round(panelRef.getBoundingClientRect().left + 244 + 6);
  compMenu?.remove();
  find('.remu-dock-foot [data-remu-dock-action="settings"]').click();

  // Switch A -> B (Wheel) via context menu
  find(".remu-collapsed-dock").dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
  find('[data-remu-dock-style-option="wheel"]').click();
  const afterCycle1 = settings.collapsedSidebarStyle;
  const hasWheelNub = Boolean(find(".remu-wheel-nub"));
  find(".remu-wheel-nub").click();
  const wheelOpen = find(".remu-collapsed-dock").classList.contains("is-open");
  const wheelInnerCount = document.querySelectorAll(".remu-wheel-node.is-inner").length;
  const wheelOuterCount = document.querySelectorAll(".remu-wheel-node.is-outer").length;
  const wheelHubIsSettings = find(".remu-wheel-hub-btn")?.dataset.remuDockAction === "settings";
  const firstOuter = find('[data-remu-dock-item="thread:t1"]');
  firstOuter.dispatchEvent(new PointerEvent("pointerenter", { bubbles: true }));
  const wheelTipTitle = find(".remu-wheel-tip.is-visible .remu-wheel-tip-title")?.textContent;
  firstOuter.click();
  // Rotate outer wheel
  find(".remu-wheel-nub").click();
  find(".remu-wheel-dial").dispatchEvent(new WheelEvent("wheel", { deltaY: 120, bubbles: true, cancelable: true }));
  const rotatedStillHasNodes = document.querySelectorAll(".remu-wheel-node.is-outer").length > 0;

  // Switch B -> C (Pill) via context menu
  find(".remu-collapsed-dock").dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
  find('[data-remu-dock-style-option="pill"]').click();
  const afterCycle2 = settings.collapsedSidebarStyle;
  const pillRestWidth = parseFloat(getComputedStyle(find(".remu-dock-panel")).width);
  find(".remu-collapsed-dock").classList.add("is-open");
  find(".remu-dock-panel").getAnimations({ subtree: true }).forEach((a) => a.finish());
  const pillExpandedWidth = parseFloat(getComputedStyle(find(".remu-dock-panel")).width);

  const nativeFetch=window.fetch;
  const calls=[];
  const pending={threadId:"t1",requestId:12,kind:"question",request:{method:"item/tool/requestUserInput"},
    interaction:{type:"question",questions:[{id:"q1",type:"choice",prompt:"Which?",multiple:false,
      options:[{label:"Blue"},{label:"Red"}]},{id:"q2",type:"text",prompt:"Why?"}]}};
  const snapshot={thread:{id:"t1"},cursor:{epoch:"e1"},activeTurnId:"turn",interactions:[pending],
    turnPlan:{turnId:"turn",plan:[{step:"检查 **加粗**\n- 示例 `SVG`",status:"completed"},{step:"review",status:"inProgress"},{step:"merge",status:"pending"}]},
    turnsPage:{data:[{id:"turn",items:[{type:"userMessage",content:[{type:"text",text:'<codexhost_group room="demo"><roster>'+ "x".repeat(2100) +'</roster><messages><msg sender_type="user">old</msg><msg seq="33" from="user" sender_type="user">这个 **CSS** &amp; SVG 是什么？</msg><msg sender_type="agent">later</msg></messages></codexhost_group>'}]},
       {type:"agentMessage",text:"它们**完全不是同一件事**。\n- 示例 `SVG`\n- <img src=x> ![图片](https://example.org/x)"},{type:"commandExecution",text:"ignore"}]}]}};
  window.fetch=async (url,opts)=>{
    const body=JSON.parse(opts.body);
    calls.push(body);
    const result=url.pathname.endsWith("snapshot") ? structuredClone(snapshot) :
      url.pathname.endsWith("respond") ? {resolved:true} :
      {value:{messages:[{senderType:"human",content:"**last question**"}]}};
    return {ok:true,json:async()=>({result})};
  };
  const hover = id=>find('[data-remu-dock-item="'+id+'"]').dispatchEvent(new PointerEvent("pointerenter"));
  settings=normalizeSettings({...settings,dockHover:"single",dockPreview:"title"});
  sync();
  find(".remu-dock-panel").dispatchEvent(new PointerEvent("pointerenter"));
  hover("thread:t1");
  if (find(".remu-collapsed-dock.is-open") || find(".remu-hover-card")?.textContent!==sessions.get("t1").title || calls.length)
    throw Error("single title hover");
  settings=normalizeSettings({...settings,dockPreview:"detail"});
  sync();
  hover("group:g1");
  hover("thread:t1");
  await new Promise(r=>setTimeout(r,240));
  if (calls.length!==1 || calls[0].threadId!=="t1" || calls[0].acknowledgeHistory!==false ||
      find(".remu-hover-message")?.textContent!=="review" || find(".remu-hover-card img") ||
      find(".remu-hover-state").textContent!=="等待回答" || find(".remu-hover-card progress").value!==1 ||
      !find(".remu-hover-body").textContent.includes("merge")) throw Error("detail hover");
  const previewText=find(".remu-hover-body").textContent;
  if (!previewText.includes("这个 CSS & SVG 是什么？") || previewText.includes("codexhost_group") ||
      previewText.includes("**") || !find(".remu-hover-message strong") || !find(".remu-hover-message code") ||
      !find(".remu-hover-message br")) throw Error("hover formatting "+previewText.slice(0,120));
  const submit=async()=>{
    find('[data-remu-dock-item="thread:t1"]').dispatchEvent(new PointerEvent("pointerleave"));
    const card=find(".remu-hover-card");
    card.dispatchEvent(new PointerEvent("pointerenter"));
    const send=find(".remu-quick-answer button");
    if(!send.disabled)throw Error("required answers missing");
    const input=find(".remu-quick-answer input");
    input.dispatchEvent(new PointerEvent("pointerdown",{bubbles:true}));
    input.click();
    const text=find(".remu-quick-answer textarea");
    text.value="because";
    text.dispatchEvent(new Event("input",{bubbles:true}));
    send.click(); send.click();
    await new Promise(r=>setTimeout(r,20));
    card.dispatchEvent(new PointerEvent("pointerleave"));
  };
  await submit();
  if(calls.length!==3||calls[2].requestId!==12||calls[2].threadId!=="t1"||calls[2].epoch!=="e1"||
     calls[2].result.answers.q1.answers[0]!=="Blue"||calls[2].result.answers.q2.answers[0]!=="because"||
     !find(".remu-quick-answer").textContent.includes("已提交")) throw Error("quick answer");
  hover("thread:t1");
  await new Promise(r=>setTimeout(r,220));
  snapshot.cursor.epoch="changed";
  await submit();
  if(calls.length!==5 || !find(".remu-quick-answer").textContent.includes("已变化"))throw Error("stale answer submitted");
  pending.kind="approval";
  hover("thread:t1");
  await new Promise(r=>setTimeout(r,220));
  if(find(".remu-quick-answer") || !find(".remu-hover-foot").textContent.includes("处理"))throw Error("approval inline");
  hover("group:g1");
  await new Promise(r=>setTimeout(r,240));
  if(find(".remu-hover-message strong")?.textContent!=="last question")throw Error("group hover");
  window.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape"}));
  if(find(".remu-hover-card"))throw Error("dismiss hover");
  settings=normalizeSettings({...settings,dockHover:"all"});
  sync();
  find(".remu-dock-panel").dispatchEvent(new PointerEvent("pointerenter"));
  hover("thread:t1");
  if (!find(".remu-collapsed-dock.is-open") || !find(".remu-hover-card.is-detailed")) throw Error("expanded details");
  window.fetch=nativeFetch;
  // Switch C -> A (Rail) via context menu
  find(".remu-collapsed-dock").dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
  find('[data-remu-dock-style-option="rail"]').click();
  const afterCycle3 = settings.collapsedSidebarStyle;

  // Right-click dock -> choose "off"
  find(".remu-collapsed-dock").dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
  find('[data-remu-dock-style-option="off"]').click();
  const offRemovedDock = !find(".remu-collapsed-dock");

  // Settings page controls
  let stored = { ...settings };
  const pageHost = document.createElement("div");
  document.body.append(pageHost);
  const closePage = await mountSettings(pageHost, {
    locale: "zh-CN",
    colorScheme: "light",
    onLocaleChange: () => () => {},
    onColorSchemeChange: () => () => {},
    storage: { get: async () => stored, set: async (v) => (stored = v), onChange: () => () => {} },
  });
  const styleSelectOptions = pageHost.querySelectorAll('select[data-key="collapsedSidebarStyle"] option').length;
  const choose = async (key, value) => {
    const field = pageHost.querySelector('select[data-key="'+key+'"]');
    if (field.disabled) throw Error("disabled "+key);
    field.value=value;
    field.dispatchEvent(new Event("change"));
    await Promise.resolve();
  };
  await choose("collapsedSidebarStyle","pill");
  await choose("dockHover","single");
  await choose("dockPreview","detail");
  if (stored.dockHover!=="single" || stored.dockPreview!=="detail") throw Error("preview persistence");
  const hasHistoryToggle = Boolean(pageHost.querySelector('input[data-key="hideSidebarHistoryNav"]'));
  closePage();

  dock.dispose();
  return {
    historyHiddenByDefault,
    nativeRailSearchCollapsed,
    nativeRailTopStripCollapsed,
    headActions,
    footActions,
    noCycleButton,
    deviceAboveSettings,
    panelsMenuAnchoredRight,
    pluginPanelClicks,
    devicePopoverAnchoredRight,
    panelReusedInPlace,
    stayedOpenAfterClick,
    searchClicks,
    deviceClicks,
    settingsClicks,
    railRestWidth,
    railExpandedWidth,
    railGroupAvatar,
    railHasStatusDot,
    openedGroup,
    afterCycle1,
    hasWheelNub,
    wheelOpen,
    wheelInnerCount,
    wheelOuterCount,
    wheelHubIsSettings,
    wheelTipTitle,
    openedThread,
    rotatedStillHasNodes,
    afterCycle2,
    pillRestWidth,
    pillExpandedWidth,
    afterCycle3,
    offRemovedDock,
    styleSelectOptions,
    hasHistoryToggle,
  };
}

test("v1.5.0 hides < > history nav and supports free switching across rail, wheel, pill, and off collapsed modes", { timeout: 30000 }, async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), "remu-v15-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const chrome = process.env.CHROME_BIN || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
  const { outputFiles } = await build({
    stdin: {
      contents: `
        import { CollapsedDockController } from "./src/web/collapsed-dock.ts";
        import { normalizeSettings } from "./src/shared/settings.ts";
        import { mount } from "./src/page/index.ts";
        try {
          document.body.textContent = JSON.stringify(await (${exerciseV15})(
            CollapsedDockController, normalizeSettings, mount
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
    [data-cx-region="app"] { width: 1200px; height: 760px; }
  </style>
  <div data-cx-region="app" data-sidebar-collapsed>
    <aside data-cx-region="sidebar" class="_collapsed_a">
      <div class="_topStrip_a">
        <button aria-label="打开侧边栏">Expand</button>
        <div data-history-navigation><button>&lt;</button><button>&gt;</button></div>
      </div>
      <div class="_search_a"><button class="_searchButton_a" aria-label="搜索">Search</button></div>
      <nav class="_panelList_a">
        <button aria-label="插件"><svg viewBox="0 0 16 16"></svg><span class="_panelTitle_a">插件</span></button>
        <button aria-label="角色"><svg viewBox="0 0 16 16"></svg><span class="_panelTitle_a">角色</span></button>
      </nav>
      <div class="_footArea_a">
        <div class="_footerActions_a"><button data-computer-switcher-trigger>MacBook Air</button></div>
        <div class="_settingsArea_a"><button data-slot="settings.trigger" aria-label="设置">Settings</button></div>
      </div>
    </aside>
  </div>
  <script type="module">${outputFiles[0].text}</script>`);
  const { stdout } = await promisify(execFile)(chrome, [
    "--headless", "--no-first-run", "--disable-background-networking", "--dump-dom", "--virtual-time-budget=2500",
    "--user-data-dir=" + path.join(dir, "profile"), pathToFileURL(page).href,
  ], { timeout: 20000, maxBuffer: 2 * 1024 * 1024 });
  const result = stdout.match(/<body[^>]*>([\s\S]*?)<\/body>/)?.[1]?.trim();
  assert.ok(result?.startsWith("{"), result?.slice(0, 600) || "v1.5 fixture did not run");
  const actual = JSON.parse(result);
  assert.equal(actual.historyHiddenByDefault, true);
  assert.equal(actual.nativeRailSearchCollapsed, true);
  assert.equal(actual.nativeRailTopStripCollapsed, true);
  assert.deepEqual(actual.headActions, ["panels", "search"]);
  assert.deepEqual(actual.footActions, ["device", "settings"]);
  assert.equal(actual.noCycleButton, true);
  assert.equal(actual.deviceAboveSettings, true);
  assert.equal(actual.panelsMenuAnchoredRight, true);
  assert.equal(actual.pluginPanelClicks, 1);
  assert.equal(actual.devicePopoverAnchoredRight, true);
  assert.equal(actual.panelReusedInPlace, true);
  assert.equal(actual.stayedOpenAfterClick, true);
  assert.equal(actual.searchClicks, 1);
  assert.equal(actual.deviceClicks, 1);
  assert.equal(actual.settingsClicks, 1);
  assert.ok(actual.railRestWidth <= 56 && actual.railRestWidth >= 48);
  assert.ok(actual.railExpandedWidth >= 220, `railExpandedWidth=${actual.railExpandedWidth}`);
  assert.equal(actual.railGroupAvatar, "/group-avatars/builtin/a.webp");
  assert.equal(actual.railHasStatusDot, true);
  assert.equal(actual.openedGroup, "g1");
  assert.equal(actual.afterCycle1, "wheel");
  assert.equal(actual.hasWheelNub, true);
  assert.equal(actual.wheelOpen, true);
  assert.equal(actual.wheelInnerCount, 3);
  assert.equal(actual.wheelOuterCount, 7);
  assert.equal(actual.wheelHubIsSettings, true);
  assert.equal(actual.wheelTipTitle, "检查首页布局");
  assert.equal(actual.openedThread, "t1");
  assert.equal(actual.rotatedStillHasNodes, true);
  assert.equal(actual.afterCycle2, "pill");
  assert.ok(actual.pillRestWidth <= 48 && actual.pillRestWidth >= 40);
  assert.ok(actual.pillExpandedWidth >= 220, `pillExpandedWidth=${actual.pillExpandedWidth}`);
  assert.equal(actual.afterCycle3, "rail");
  assert.equal(actual.offRemovedDock, true);
  assert.equal(actual.styleSelectOptions, 4);
  assert.equal(actual.hasHistoryToggle, true);
});

test("v1.5.1 group <-> project tab switching is atomic with zero stagger or chrome remount", { timeout: 30000 }, async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), "remu-v151-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const chrome = process.env.CHROME_BIN || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
  const script = `
    import { WorkspaceTabsController } from "./src/web/workspace-tabs.ts";
    import { TabActivity } from "./src/web/tab-activity.ts";
    import { normalizeSettings } from "./src/shared/settings.ts";
    try {
      const dom = {
        mark(el, name) { el.setAttribute("data-cx-ext-tabfold-" + name, ""); },
        unmark(el, name) { el.removeAttribute("data-cx-ext-tabfold-" + name); },
        mount(el, position) {
          const container = document.createElement("div");
          el[position](container);
          return { container, dispose: () => container.remove() };
        },
      };
      const sessions = new Map([["t1", { id: "t1", title: "Chat 1", status: "", projectKey: "p1" }]]);
      const index = {
        projects: new Map([["p1", { key: "p1", label: "Macbook", sessionIds: ["t1"] }]]),
        sessions,
        tree: { parents: {}, handoffs: {}, nodes: {} },
        isArchived: () => false,
        isPendingArchive: () => false,
      };
      const settings = normalizeSettings({ compactTabs: true, showGroupTabs: true });
      const tabActivity = new TabActivity();
      let current = "t1";
      const tabs = new WorkspaceTabsController(dom, {
        resolveProjectIcon: () => undefined,
        describeHarness: () => undefined,
        openNativeThread(id) { current = id; },
        onRemoteProjectsRecovered: () => {},
      });
      const sync = () => tabs.sync({
        tabActivity, doc: document, settings, index, locale: "zh-CN", isDark: false,
        activeSession: { id: current, workspaceId: "p1" },
      });
      sync();
      const chromeBefore = document.querySelector(".remu-single-chrome");
      const mainSlot = document.querySelector("#slot");

      // 1. Click Group Tab while React has NOT swapped DOM yet -> must switch immediately (0ms!)
      document.querySelector('[data-remu-focus="group:g1"]').click();
      const immediateGroupActive = document.querySelector(".remu-proj-row .is-active")?.dataset.remuGroupId;
      const immediateRow2Gone = !document.querySelector(".remu-thread-row");
      // Stale intermediate sync before React mounts [data-group-chat-page] must NOT revert or hide chrome
      sync();
      const midGroupStillActive = document.querySelector(".remu-proj-row .is-active")?.dataset.remuGroupId;
      const midChromeVisible = !document.querySelector(".remu-single-chrome")?.hidden;
      // Now React swaps surface inside a DIFFERENT intermediate wrapper div inside [data-layout-center-col]
      mainSlot.innerHTML = '<div class="group-wrapper"><div data-group-chat-page="g1"></div></div>';
      sync();
      const sameChromeOnGroup = document.querySelector(".remu-single-chrome") === chromeBefore;

      // 2. Click Project Tab while React STILL has [data-group-chat-page] mounted -> must switch immediately!
      document.querySelector('.remu-proj-tab[data-remu-project-key="p1"] .remu-proj-select').click();
      const immediateProjActive = document.querySelector(".remu-proj-row .is-active")?.dataset.remuProjectKey;
      const immediateRow2Restored = Boolean(document.querySelector(".remu-thread-row"));
      // Stale intermediate sync while [data-group-chat-page] is still mounted must NOT revert or hide chrome!
      sync();
      const midProjStillActive = document.querySelector(".remu-proj-row .is-active")?.dataset.remuProjectKey;
      const midProjChromeVisible = !document.querySelector(".remu-single-chrome")?.hidden;
      // Now React swaps back to conversation surface
      mainSlot.innerHTML = '<div class="conv-wrapper"><section data-cx-region="conversation"></section></div>';
      sync();
      const sameChromeBackOnProj = document.querySelector(".remu-single-chrome") === chromeBefore;

      tabs.dispose();
      document.body.textContent = JSON.stringify({
        immediateGroupActive, immediateRow2Gone, midGroupStillActive, midChromeVisible, sameChromeOnGroup,
        immediateProjActive, immediateRow2Restored, midProjStillActive, midProjChromeVisible, sameChromeBackOnProj,
      });
    } catch (e) { document.body.textContent = String(e.stack); }
  `;
  const { outputFiles } = await build({
    stdin: { contents: script, resolveDir: process.cwd() },
    bundle: true, platform: "browser", format: "esm", write: false,
  });
  const page = path.join(dir, "test.html");
  const css = await readFile("src/web/style.css", "utf8");
  await writeFile(page, `<!doctype html><meta charset="utf-8"><style>${css}</style>
    <div data-cx-region="app">
      <aside data-cx-region="sidebar">
        <div data-sidebar-group-chats aria-expanded="true"></div>
        <div data-group-room-id="g1"><span class="_title_a">设计小组</span></div>
      </aside>
      <main data-layout-center-col><div id="slot"><div class="conv-wrapper"><section data-cx-region="conversation"></section></div></div></main>
    </div>
    <script type="module">${outputFiles[0].text}</script>`);
  const { stdout } = await promisify(execFile)(chrome, [
    "--headless", "--no-first-run", "--disable-background-networking", "--dump-dom",
    "--user-data-dir=" + path.join(dir, "profile"), pathToFileURL(page).href,
  ], { timeout: 20000, maxBuffer: 2 * 1024 * 1024 });
  const result = stdout.match(/<body[^>]*>([\s\S]*?)<\/body>/)?.[1]?.trim();
  assert.ok(result?.startsWith("{"), result?.slice(0, 600) || "v1.5.1 fixture did not run");
  assert.deepEqual(JSON.parse(result), {
    immediateGroupActive: "g1",
    immediateRow2Gone: true,
    midGroupStillActive: "g1",
    midChromeVisible: true,
    sameChromeOnGroup: true,
    immediateProjActive: "p1",
    immediateRow2Restored: true,
    midProjStillActive: "p1",
    midProjChromeVisible: true,
    sameChromeBackOnProj: true,
  });
});

test("v1.5.2 macOS traffic-light Row 1/Row 2 alignment, flush Row 2, and SPA collapsed group switch", { timeout: 30000 }, async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), "remu-v152-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const chrome = process.env.CHROME_BIN || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
  const script = `
    import { GroupTabs } from "./src/web/group-tabs.ts";
    try {
      const app = document.querySelector('[data-cx-region="app"]');
      const sidebar = document.querySelector('[data-cx-region="sidebar"]');
      const projRow = document.querySelector(".remu-proj-row");
      const threadRow = document.querySelector(".remu-thread-row");
      for (const [row, tabClass] of [[projRow,"remu-proj-tab"],[threadRow,"remu-thread-tab"]]) {
        const tab = document.createElement("div");
        tab.className = tabClass;
        row.append(tab);
        const rect = tab.getBoundingClientRect();
        const expectedSize = row===projRow ? "12.5px" : "11.5px";
        if (getComputedStyle(tab).fontSize!==expectedSize) throw Error("inactive size "+tabClass);
        tab.classList.add("is-active");
        const active = tab.getBoundingClientRect();
        if(row===projRow && active.top+active.height/2-row.getBoundingClientRect().top!==25)
          throw Error("project tab and traffic lights misaligned");
        const css = getComputedStyle(tab);
        if (css.fontSize!==expectedSize || active.height!==26 || rect.height!==active.height || rect.top!==active.top ||
          css.borderRadius!=="8px 8px 0px 0px")
          throw Error("compact tab geometry "+tabClass);
        tab.remove();
      }
      const projHeight = Math.round(projRow.getBoundingClientRect().height);
      const threadHeight = Math.round(threadRow.getBoundingClientRect().height);
      const projPadLeft = Math.round(parseFloat(getComputedStyle(projRow).paddingLeft));
      const threadPadLeft = Math.round(parseFloat(getComputedStyle(threadRow).paddingLeft));
      threadRow.classList.add("is-top-row");
      const topTab = document.createElement("div");
      topTab.className = "remu-thread-tab is-active";
      threadRow.append(topTab);
      const rect = topTab.getBoundingClientRect();
      if (rect.top + rect.height/2 - threadRow.getBoundingClientRect().top !== 25 ||
          parseFloat(getComputedStyle(threadRow).paddingLeft) !== projPadLeft)
        throw Error("thread-only row must clear and align with macOS window controls");
      topTab.remove();
      threadRow.classList.remove("is-top-row");

      // Simulate collapsed sidebar mounting group rows when expand is clicked, then collapsing back
      const clickedRooms = [];
      let expandedCount = 0;
      let collapsedCount = 0;
      let heldRailDuringExpand = false;
      let railCopyChildCount = -1;
      const renderCollapsed = () => {
        app.setAttribute("data-sidebar-collapsed", "");
        app.setAttribute("data-sidebar-zero", "");
        sidebar.className = "_collapsed_a";
        sidebar.innerHTML = '<button aria-label="打开侧边栏">Expand</button>';
        sidebar.querySelector("button").onclick = () => {
          expandedCount += 1;
          heldRailDuringExpand = app.classList.contains("remu-hold-rail");
          railCopyChildCount = document.querySelector(".remu-rail-copy")?.children.length ?? -1;
          app.removeAttribute("data-sidebar-collapsed");
          app.removeAttribute("data-sidebar-zero");
          sidebar.className = "";
          sidebar.innerHTML = '<button aria-label="收起侧边栏">Collapse</button>'
            + '<div data-sidebar-group-chats aria-expanded="true"></div>'
            + '<div data-group-room-id="g1"><span class="title">Release</span></div>';
          // The selected room is not mounted yet in this temporary sidebar.
          capture();
          sidebar.querySelector('[aria-label="收起侧边栏"]').onclick = () => {
            collapsedCount += 1;
            renderCollapsed();
          };
          for (const row of sidebar.querySelectorAll("[data-group-room-id]")) {
            row.onclick = () => { clickedRooms.push(row.dataset.groupRoomId); };
          }
        };
      };
      renderCollapsed();

      const center = document.querySelector("[data-layout-center-col]");
      const dimensions = () => {
        const box = center.getBoundingClientRect();
        return [box.x,box.y,box.width,box.height].join(",");
      };
      const initial = dimensions();
      const geometry = [];
      const gt = new GroupTabs();
      gt.rooms = [{id:"g2",title:"Design"},{id:"g1",title:"Release"}];
      gt.active = "g2";
      const snapshots = [];
      const capture = () => {
        gt.sync(document,true,()=>{});
        geometry.push(dimensions()===initial);
        snapshots.push(gt.rooms.map(r=>r.id).join(","));
      };
      gt.setPendingActive("g1");
      gt.open("g1");
      await new Promise((r) => setTimeout(r, 120));
      capture();
      const endedCollapsed = app.hasAttribute("data-sidebar-collapsed") && !app.classList.contains("remu-hold-rail");
      // A real expanded sidebar must still reconcile a removed room.
      sidebar.innerHTML = '<div data-sidebar-group-chats aria-expanded="true"></div><div data-group-room-id="g1"><span class="title">Release</span></div>';
      app.removeAttribute("data-sidebar-collapsed");
      app.removeAttribute("data-sidebar-zero");
      capture();
      document.body.textContent = JSON.stringify({
        projHeight,
        threadHeight,
        projPadLeft,
        threadPadLeft,
        geometry, snapshots, clickedRooms,
        expandedCount,
        collapsedCount,
        heldRailDuringExpand,
        railCopyChildCount,
        endedCollapsed,
      });
    } catch (e) { document.body.textContent = String(e.stack); }
  `;
  const { outputFiles } = await build({
    stdin: { contents: script, resolveDir: process.cwd() },
    bundle: true, platform: "browser", format: "esm", write: false,
  });
  const page = path.join(dir, "test.html");
  const css = await readFile("src/web/style.css", "utf8");
  await writeFile(page, `<!doctype html><html data-platform="darwin" style="--dsh-mac-lights-end: 76px; --dsh-mac-lights-bottom: 32px;"><meta charset="utf-8"><style>${css}
    [data-cx-region="app"] { --dsh-canvas-inset: 8px; }
    [data-cx-region="app"][data-sidebar-zero] { --dsh-canvas-inset: 0px; }
    [data-layout-center-col] { grid-column:2;grid-row:2;margin:var(--dsh-canvas-inset) var(--dsh-canvas-inset) var(--dsh-canvas-inset) 0; }
    [data-cx-region="app"] { display: grid; grid-template-columns: 0px 1fr; width: 1200px; height: 700px; }
  </style>
  <div data-cx-region="app" data-cx-ext-tabfold-top-tabs-span data-sidebar-collapsed data-sidebar-zero>
    <div class="_sidebarCol_a"><aside data-cx-region="sidebar" class="_collapsed_a"></aside></div>
    <div data-layout-center-col></div>
    <div class="remu-single-chrome tabfold-chrome is-compact">
      <div class="remu-proj-row"></div>
      <div class="remu-thread-row"></div>
    </div>
  </div>
  <script type="module">${outputFiles[0].text}</script></html>`);
  const { stdout } = await promisify(execFile)(chrome, [
    "--headless", "--no-first-run", "--disable-background-networking", "--dump-dom", "--virtual-time-budget=1500",
    "--user-data-dir=" + path.join(dir, "profile"), pathToFileURL(page).href,
  ], { timeout: 20000, maxBuffer: 2 * 1024 * 1024 });
  const result = stdout.match(/<body[^>]*>([\s\S]*?)<\/body>/)?.[1]?.trim();
  assert.ok(result?.startsWith("{"), result?.slice(0, 600) || "v1.5.2 fixture did not run");
  assert.deepEqual(JSON.parse(result), {
    projHeight: 40,
    threadHeight: 30,
    projPadLeft: 32,
    threadPadLeft: 4,
    geometry: [true,true,false],
    snapshots: ["g2,g1","g2,g1","g1"],
    clickedRooms: ["g1"],
    expandedCount: 1,
    collapsedCount: 1,
    heldRailDuringExpand: true,
    railCopyChildCount: 0,
    endedCollapsed: true,
  });
});

test("remote group switch under the Local host filter never reloads or reopens the rail", {timeout:30000}, async t=>{
  const dir=await mkdtemp(path.join(tmpdir(),"tabfold-remote-room-"));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const chrome=process.env.CHROME_BIN||"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
  async function scenario(GroupTabs){
    const app=document.querySelector("main"),side=document.querySelector("aside"),page=document.querySelector("section");
    let scope="local",expanded=false,delay=80;
    const clicked=[],reloads=[];
    const gt=new GroupTabs();
    gt.fallbackAssign=id=>reloads.push(id);
    gt.rooms=["remote:A","remote:B","local"].map(id=>({id,title:"Demo",isRemote:id!=="local"}));
    const sync=()=>gt.sync(document,true,()=>sync());
    const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
    function collapsed(){
      app.setAttribute("data-sidebar-zero","");
      app.setAttribute("data-sidebar-collapsed","");
      side.innerHTML='<button aria-label="打开侧边栏"></button>';
      side.firstChild.onclick=mount;
    }
    function mount(){
      app.removeAttribute("data-sidebar-zero");
      app.removeAttribute("data-sidebar-collapsed");
      side.innerHTML='<button aria-label="收起侧边栏"></button><div class="_tabBarRow_x"><div role="tablist"></div></div><button data-sidebar-group-chats></button><div class="rows"></div>';
      side.firstChild.onclick=collapsed;
      for(const key of ["all","local"]){
        const tab=document.createElement("button");
        tab.setAttribute("role","tab");tab.setAttribute("aria-selected",String(key===scope));
        tab.innerHTML='<span data-st-label>'+(key==="all"?"全部":"本机")+'</span>';
        tab.onclick=()=>{scope=key;mount()};
        side.querySelector('[role="tablist"]').append(tab);
      }
      const title=side.querySelector('[data-sidebar-group-chats]');
      title.setAttribute("aria-expanded",String(expanded));
      title.onclick=()=>{expanded=!expanded;mount()};
      const rows=side.lastChild;
      const add=id=>{
        const row=document.createElement("div");
        row.dataset.groupRoomId=id;
        row.innerHTML='<span class="_title_x">Demo</span>';
        row.onclick=()=>{clicked.push(id);page.dataset.groupChatPage=id;sync()};
        rows.append(row);
      };
      if(expanded){
        add("local");
        if(scope==="all")setTimeout(()=>{add("remote:A");add("remote:B")},delay);
      }
      sync();
    }
    const open=id=>{gt.setPendingActive(id);gt.open(id)};
    collapsed();
    open("remote:A");
    await wait(1350);
    if(reloads.length||clicked.join()!=="remote:A")throw Error("first switch "+JSON.stringify({clicked,reloads}));
    if(scope!=="local"||expanded||!app.hasAttribute("data-sidebar-zero")||app.classList.contains("remu-hold-rail"))throw Error("sidebar not restored");
    open("remote:B");await wait(10);open("remote:A");await wait(10);open("remote:B");
    await wait(500);
    if(clicked.join()!=="remote:A,remote:B"||scope!=="local"||expanded)throw Error("latest click "+clicked);
    expanded=true;mount();
    if(!gt.rooms.some(r=>r.id==="remote:A"))throw Error("filtered list lost remote tab");
    delay=900;open("remote:A");await wait(780);sync();
    if(gt.active!=="remote:A")throw Error("pending selection reverted too early");
    await wait(450);
    if(clicked.at(-1)!=="remote:A"||scope!=="local"||!expanded||app.hasAttribute("data-sidebar-zero"))throw Error("expanded navigation");
    collapsed();open("missing");await wait(4400);sync();
    if(reloads.length||scope!=="local"||gt.active!=="remote:A"||!app.hasAttribute("data-sidebar-zero")||clicked.length!==3)throw Error("missing room fallback");
    gt.dispose();
  }
  const {outputFiles}=await build({stdin:{resolveDir:process.cwd(),contents:`
    import {GroupTabs} from "./src/web/group-tabs.ts";
    try{await (${scenario})(GroupTabs);document.body.textContent="passed"}
    catch(e){document.body.textContent=String(e.stack)}
  `},bundle:true,write:false,format:"esm"});
  const file=path.join(dir,"test.html");
  await writeFile(file,`<!DOCTYPE html><meta charset=utf-8><main data-cx-region="app" style="display:grid;grid-template-columns:0px 1fr"><div class="_sidebarCol_x"><aside data-cx-region="sidebar"></aside></div><section data-group-chat-page="local"></section></main><script type="module">${outputFiles[0].text}</script>`);
  const {stdout}=await promisify(execFile)(chrome,["--headless","--no-first-run","--disable-background-networking","--dump-dom","--virtual-time-budget=9000","--user-data-dir="+path.join(dir,"profile"),pathToFileURL(file).href],{maxBuffer:4000000});
  assert.equal(stdout.match(/<body[^>]*>([\s\S]*?)<\/body>/)?.[1]?.trim().slice(0,350),"passed");
});
