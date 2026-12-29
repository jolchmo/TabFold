import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { build } from "esbuild";

// This runs inside a new browser profile against the actual header and stylesheet, without a host service.
async function exerciseHeader(WorkspaceTabsController, normalizeSettings, TabActivity, openThreadStyleModal, openProjectIconModal, openGroupColorModal) {
  const find = (selector) => document.querySelector(selector);
  const root = '.remu-thread-tab[data-remu-thread-id="root"]';
  const other = '.remu-thread-tab[data-remu-thread-id="other"] .remu-thread-select';
  const dom = {
    mark(el, name) { el.setAttribute("data-cx-ext-tabfold-" + name, ""); },
    unmark(el, name) { el.removeAttribute("data-cx-ext-tabfold-" + name); },
    mount(el, position) {
      const container = document.createElement("div");
      el[position](container);
      return { container, dispose: () => container.remove() };
    },
  };
  const sessions = new Map(["root", "other", "first", "second"].map((id) =>
    [id, { id, title: id, status: "", projectKey: "project" }]
  ));
  const index = {
    projects: new Map([["project", { label: "Project", sessionIds: [...sessions.keys()] }]]),
    sessions,
    tree: { parents: { first: "root", second: "root" }, handoffs: {}, nodes: {} },
    isArchived: () => false,
    isPendingArchive: () => false,
  };
  const settings = normalizeSettings({
    iconPackStyle: "vector",
    threadDecorations: { root: { tabColorMode: "custom", tabAccentColor: "#663344", tabBackgroundColor: "default" } },
  });
  const tabActivity = new TabActivity();
  let current;
  const tabs = new WorkspaceTabsController(dom, {
    resolveProjectIcon: () => undefined,
    describeHarness: (id) => ({ name: id, icon: "data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg'/>#" + id }),
    openNativeThread(id) { current = id; },
    onCustomizeGroup(room) {
      openGroupColorModal({host:{container:document.body},room,settings,locale:"en",onSave:colors=>{
        settings.groupTabColors = normalizeSettings({groupTabColors:{[room.id]:colors}}).groupTabColors;
      }});
    },
    onHideGroup(id) { settings.hiddenGroups = [id]; },
  });
  function sync(id = current) {
    current = id;
    tabs.sync({ tabActivity, doc: document, settings, index, locale: "en", isDark: false, activeSession: { id, workspaceId: "project" } });
  }
  sync("root");
  sync("other");
  sync("first");
  const initialTab = find(other);
  const initialX = initialTab.getBoundingClientRect().left;
  sessions.get("root").status = "running";
  sync();
  const shift = find(other).getBoundingClientRect().left - initialX;
  const inPlace = initialTab === find(other) && !!find(root + " .remu-thread-activity.is-running");
  const pressed = find(other);
  pressed.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, isPrimary: true, pointerId: 1 }));
  sessions.get("second").status = "waiting";
  sync();
  const keptPress = pressed.isConnected;
  pressed.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, isPrimary: true, pointerId: 1 }));
  pressed.click();
  find(root + " .remu-thread-select").click();
  const resumed = current;
  find(root + " .remu-thread-subcount").click();
  const firstChoice = find('[data-remu-menu-action="add-subthread-tab"]').dataset.remuMenuTargetId;
  const pending = find(root + " .remu-thread-subcount").title;
  find('[data-remu-menu-action="open-main-thread"]').click();
  find(other).click();
  find(root + " .remu-thread-select").click();
  const afterMain = current;
  sync("first");
  const standardMarker = !!find(".remu-proj-select .remu-tab-status.is-waiting");
  settings.compactTabs = true;
  settings.useTabLights = true;
  sync();
  const color = selector => getComputedStyle(find(selector)).backgroundColor;
  const alignedLight = selector => {
    const button = find(selector);
    const label = button.querySelector(".remu-tab-label").getBoundingClientRect();
    const el = button.querySelector(".remu-thread-activity");
    const dot = el.getBoundingClientRect();
    const deltaY = (dot.top + dot.bottom - label.top - label.bottom) / 2;
    return dot.width === 5 && dot.height === 5 && Math.abs(deltaY) <= 0.5 &&
      Math.abs(dot.left - label.right - 6) <= 0.5 && dot.right <= button.getBoundingClientRect().right &&
      getComputedStyle(el).boxShadow === "none" && getComputedStyle(el).transform === "none";
  };
  const thread = root + " .remu-thread-select";
  const child = '.remu-sub-tab[data-remu-thread-id="first"]';
  const project = ".remu-proj-select";
  const trigger = root + " .remu-thread-subcount";
  const compact = {
    project: !!find(".remu-proj-select .remu-thread-activity.is-waiting"),
    running: !!find(root + " .remu-thread-select .remu-thread-activity.is-running"),
    branch: !!find(root + " .remu-thread-subcount .remu-thread-activity.is-waiting"),
    statusText: find(root + " .remu-thread-subcount").getAttribute("aria-label"),
    height: find(".remu-thread-row").getBoundingClientRect().height,
    accent: [getComputedStyle(find(root)).boxShadow, getComputedStyle(find(root)).borderRadius, getComputedStyle(find(root),"::after").content],
    current: find(".remu-sub-tab.is-active").dataset.remuThreadId,
    positions: [alignedLight(project), alignedLight(thread)],
    radii: [".remu-proj-tab", root, root + " .remu-tab-close"].map(s => getComputedStyle(find(s)).borderTopLeftRadius),
    colors: [color(project + " .is-waiting"), color(thread + " .is-running"), color(trigger + " .is-waiting")],
  };
  const badge = find(trigger).getBoundingClientRect();
  const pendingLight = find(trigger + " .is-waiting").getBoundingClientRect();
  // Allow for the 3px of extra radius on each side of the strongest pulse.
  compact.pendingInside = pendingLight.top - 3 >= badge.top && pendingLight.right + 3 <= badge.right &&
    pendingLight.left - 3 >= find(trigger + " > span").getBoundingClientRect().right;
  find(trigger).click();
  const menuEntry = find('[data-remu-menu-target-id="second"]');
  compact.pendingAfterLabel = !!menuEntry.querySelector(".remu-ctx-item-label + .is-waiting");
  menuEntry.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  const previous = find(other);
  const left = previous.getBoundingClientRect().left;
  sessions.get("second").status = "";
  sync();
  compact.shift = find(other).getBoundingClientRect().left - left;
  compact.kept = previous === find(other);
  compact.cleared = !find(".remu-thread-subcount .is-waiting");
  sessions.get("root").status = "";
  sessions.get("other").status = "done";
  tabActivity.update({ epoch: "tabs", revision: 1, sessions: [{ threadId: "first", state: "running" }], completions: [] });
  sync();
  compact.positions.push(alignedLight(child), alignedLight(other));
  compact.finishedMotion = find(other + " .is-done").getAnimations({ subtree: true }).length;
  const childColors = () => [color(thread + " .is-awaiting-subs"), color(child + " .is-running"), color(other + " .is-done")];
  compact.childColors = childColors();
  document.body.setAttribute("data-ds-dark-theme", "");
  sessions.get("second").status = "waiting";
  sync();
  compact.darkColors = [color(project + " .is-waiting"), ...childColors()];
  tabActivity.update({
    epoch: "tabs", revision: 2, sessions: [{ threadId: "other", state: "running" }],
    completions: [{ threadId: "other", revision: 1, key: "earlier" }],
  });
  sync();
  compact.liveOnly = !!find(other + " .is-running") && !find(other + " .is-done");
  const measurePulse = (dot) => {
    const halo = getComputedStyle(dot, "::after");
    const [animation] = dot.getAnimations({ subtree: true });
    if (!animation) return halo.content === "none" ? null : "static halo";
    animation.pause();
    const duration = animation.effect.getTiming().duration;
    const widths = [0, 0.25, 0.5, 0.75, 1].map((fraction) => {
      animation.currentTime = fraction * duration;
      const scale = new DOMMatrix(halo.transform).a;
      return Math.round(parseFloat(halo.width) * scale * 10) / 10;
    });
    return { duration, widths, core: dot.getBoundingClientRect().width, matches: halo.backgroundColor === getComputedStyle(dot).backgroundColor };
  };
  compact.motion = ["soft", "clear", "steady"].map(motion => {
    settings.tabLightMotion = motion;
    sync();
    return [measurePulse(find(other + " .is-running")), measurePulse(find(trigger + " .is-waiting"))];
  });
  compact.reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  settings.pinnedThreads = ["root"];
  sync();
  const pinned = find(root);
  const checkPinTitle = (tab, title) => {
    const label = tab?.querySelector(".remu-tab-label");
    if (!label || !label.checkVisibility() || label.textContent!==title || label.getBoundingClientRect().width<4)
      throw Error("missing pinned title "+title);
  };
  checkPinTitle(pinned,"root");
  const bounds = pinned.parentElement.getBoundingClientRect();
  compact.fits = pinned.parentElement.classList.contains("remu-pinned-strip") &&
    pinned.getBoundingClientRect().top >= bounds.top && pinned.getBoundingClientRect().bottom <= bounds.bottom;

  // Restore tabs with no sidebar icons. The idle remote should repaint without navigation or a status change.
  const remote = "web-remote:idle";
  sessions.set(remote, { id: remote, title: "Remote", status: "", projectKey: "project", isRemote: true });
  const select = '.remu-thread-tab[data-remu-thread-id="' + remote + '"] .remu-thread-select';
  const agent = (sessionId, id) => ({ sessionId, running: false, projections: { values: { harnessIdentity: { id } } } });
  // In --dump-dom, virtual time can advance without painting a frame.
  window.requestAnimationFrame = (callback) => setTimeout(() => callback(performance.now()), 16);
  window.cancelAnimationFrame = clearTimeout;
  window.fetch = async () => Response.json({ result: { ok: true, value: {
    items: [agent(remote, "antigravity"), agent("root", "codex")],
  } } });
  sync(remote);
  const icons = { initial: !!find(select + " .remu-tab-harness-badge svg") };
  await new Promise((resolve) => setTimeout(resolve, 50));
  const image = (selector) => find(selector + " .remu-tab-harness-badge img")?.src.split("#").pop();
  icons.remote = image(select);
  icons.local = image(thread);
  icons.unknown = !!find(other + " .remu-tab-harness-badge svg");
  settings.threadIcons[remote] = { preset: "feature", color: "ocean" };
  sync();
  icons.custom = !!find(select + " > .remu-icon-tile") && !find(select + " .remu-tab-harness-badge");
  delete settings.threadIcons[remote];
  sync();
  icons.restored = image(select);
  const side = document.createElement("aside");
  side.dataset.cxRegion = "sidebar";
  side.innerHTML = '<div data-sidebar-group-chats aria-expanded="true"></div>' +
    ["A","A","B"].map(id=>'<div data-group-room-id="'+id+'"><span class="_title_x">'+id+'</span></div>').join("");
  document.body.append(side);
  side.hidden = true;
  sync();
  settings.pinnedGroups = ["A"];
  settings.pinnedProjects = ["project"];
  sync();
  checkPinTitle(find('.is-pinned[data-remu-group-id="A"]'),"A");
  checkPinTitle(find('.is-pinned[data-remu-project-key="project"]'),"Project");
  for (const [selector,kind,action] of [[root,"thread","close-tab"],['[data-remu-group-id="A"]',"group","hide-group"],
    ['[data-remu-project-key="project"].remu-proj-tab',"project","close-project-tab"]]) {
    const locked=find(selector);
    if (locked.querySelector(".remu-tab-close")) throw Error("pin has close button "+kind);
    locked.dispatchEvent(new MouseEvent("contextmenu",{bubbles:true,cancelable:true}));
    if (!find('[data-remu-menu-action="unpin-'+kind+'"]') || find('[data-remu-menu-action="'+action+'"]')) throw Error("pin menu "+kind);
    document.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true}));
    locked.dispatchEvent(new MouseEvent("auxclick",{button:1,bubbles:true,cancelable:true}));
    if (!find(selector)) throw Error("pinned middle close "+kind);
  }
  settings.pinnedThreads = [];
  settings.pinnedGroups = [];
  settings.pinnedProjects = [];
  sync();
  for (const selector of [root,'[data-remu-group-id="A"]','.remu-proj-tab[data-remu-project-key="project"]']) {
    if (!find(selector+' > .remu-tab-close')) throw Error("unpin did not restore close "+selector);
  }
  settings.pinnedThreads = ["root"];
  sync();
  if (getComputedStyle(find(".remu-group-select .remu-tab-label")).fontSize!=="12.5px") throw Error("group font");
  settings.showTabClose = false;
  sync();
  if (find(".remu-group-tab .remu-tab-close")) throw Error("group close setting");
  settings.showTabClose = true;
  sync();
  settings.showProjectRow = false;
  sync();
  if (find(".remu-proj-row") || !find(".remu-thread-row.is-top-row .remu-thread-select")) throw Error("threads only");
  settings.showProjectRow = true;
  sync();
  const groups = { count:document.querySelectorAll(".remu-proj-row .remu-group-tab").length };
  const order = () => [...document.querySelectorAll(".remu-proj-strip .remu-proj-tab")].map(el=>el.dataset.remuGroupId || "P").join("");
  const drag = (from,to,cancel=false) => {
    const items = document.querySelectorAll(".remu-proj-strip .remu-proj-tab");
    const box = items[from].getBoundingClientRect();
    const dest = items[to].getBoundingClientRect();
    const pointer = (type,x) => new PointerEvent(type,{bubbles:true, isPrimary:true, pointerType:"mouse",
      pointerId:5, clientX:x,clientY:box.top+box.height/2,buttons:type==="pointerup"?0:1});
    items[from].querySelector("button").dispatchEvent(pointer("pointerdown",box.left+box.width/2));
    window.dispatchEvent(pointer("pointermove",from>to?dest.left+1:dest.right-1));
    window.dispatchEvent(pointer(cancel?"pointercancel":"pointerup",dest.left));
    return order();
  };
  groups.cancel = drag(2,0,true);
  groups.swap = drag(2,1);
  groups.first = drag(1,0);
  groups.project = drag(1,2);
  groups.middle = drag(2,1);
  await new Promise(resolve=>setTimeout(resolve,220));
  const surface = find('[data-cx-region="conversation"]');
  side.lastChild.onclick = () => {
    surface.removeAttribute("data-cx-region");
    surface.dataset.groupChatPage = "B";
  };
  find(".remu-proj-select:not(.remu-group-select)").dispatchEvent(new MouseEvent("contextmenu", {bubbles:true,cancelable:true}));
  if (!find('[data-remu-menu-action="pin-project"]') || find(".remu-context-menu :is(svg,.remu-ctx-scroll,.remu-ctx-header)") ||
      find('[data-remu-menu-action="project-history"],[data-remu-menu-action="project-new-chat"]')) throw Error("project context menu");
  document.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape", bubbles:true}));
  sessions.get("other").updatedAtMs = 999;
  sessions.set("foreign", {id:"foreign", title:"foreign", projectKey:"elsewhere", updatedAtMs:1000});
  index.projects.get("project").sessionIds.push("foreign");
  invalidateSessionPages(); // the next fixture replaces the host catalog
  const oldFetch = window.fetch;
  const pickerPages = [
    [{sessionId:"foreign",updatedAt:9000},{sessionId:"other",updatedAt:1100}],
    [{sessionId:"root",updatedAt:1200},{sessionId:"second",updatedAt:800,projections:{values:{sessionListMetadata:{lastPromptAt:1800}}}}],
  ];
  const expectedOrder = ["second","root","other"];
  window.fetch = async (_,init) => {
    const n = Number(JSON.parse(init.body).payload.args._request.cursor || 0);
    return Response.json({result:{ok:true,value:{items:pickerPages[n],nextCursor:n+1<pickerPages.length?String(n+1):null}}});
  };
  find('.remu-thread-row [aria-haspopup="dialog"]').click();
  if (find(".remu-tab-picker [role=option]")?.title !== "other" || find(".remu-tab-picker :is(svg,img,[title=foreign],.remu-popover-item-accent)")) throw Error("thread picker");
  await new Promise(resolve=>setTimeout(resolve,30));
  const optionTitles = () => [...document.querySelectorAll(".remu-tab-picker [role=option]")].map(el=>el.title);
  if(optionTitles().slice(0,expectedOrder.length).join()!==expectedOrder.join() ||
      find('.remu-tab-picker [aria-selected="true"]')?.title!==expectedOrder[0] || optionTitles().includes("foreign"))
    throw Error("recent picker order "+optionTitles());
  const input = find(".remu-tab-picker input");
  input.value = "o";
  input.dispatchEvent(new Event("input"));
  if(optionTitles().join()!==expectedOrder.filter(t=>t.includes("o")).join()) throw Error("filtered order "+optionTitles());
  window.fetch = oldFetch;
  find(".remu-tab-picker input").dispatchEvent(new KeyboardEvent("keydown",{key:"Escape", bubbles:true}));
  index.projects.get("project").sessionIds.pop();
  sessions.delete("foreign");
  find('.remu-proj-row [aria-haspopup="dialog"]').click();
  const query = find(".remu-tab-picker input");
  query.value = "Group chat B";
  query.dispatchEvent(new Event("input"));
  if (find(".remu-tab-picker :is(svg,img)") || find(".remu-tab-picker [role=option]")?.title !== "B") throw Error("group picker");
  find(".remu-tab-picker [role=option]").click();
  sync();
  groups.afterSwitch = order();
  groups.active = find(".remu-proj-row .is-active")?.textContent;
  groups.onlyProjects = !find(".remu-thread-row");
  // Switching group pages can unmount the old surface before the new one exists.
  // Clearing an unread badge must not resize a pinned tab or move its neighbour.
  settings.pinnedGroups = ["A","B"];
  const rowA = side.querySelector('[data-group-room-id="A"]');
  rowA.firstElementChild.dataset.groupStatus = "unread";
  sync();
  const group = id => find('[data-remu-focus="group:'+id+'"]');
  const groupBounds = () => [group("A").offsetWidth, group("B").getBoundingClientRect().left];
  const before = groupBounds();
  delete rowA.firstElementChild.dataset.groupStatus;
  sync();
  const after = groupBounds();
  const firstButton = group("A");
  const secondButton = group("B");
  rowA.onclick = () => surface.removeAttribute("data-group-chat-page");
  firstButton.click();
  sync();
  const gapHidden = find(".remu-single-chrome").hidden;
  surface.dataset.groupChatPage = "A";
  sync();
  const selectedA = group("A").getAttribute("aria-selected");
  group("B").click();
  sync();
  const stable = group("B") === secondButton && group("A") === firstButton;
  if (String(before)!==String(after) || gapHidden || !stable || selectedA!=="true" ||
      group("B").getAttribute("aria-selected")!=="true" || surface.dataset.groupChatPage!=="B")
    throw Error(JSON.stringify({before,after,gapHidden,stable,selectedA}));
  settings.pinnedGroups = [];
  sync();
  const editGroup = () => {
    find('.remu-group-tab.is-active').dispatchEvent(new MouseEvent("contextmenu", {bubbles:true,cancelable:true}));
    find('[data-remu-menu-action="customize-group"]').click();
    if (document.querySelectorAll(".remu-picker-grid button").length!==10 || find(".remu-auto-icon")) throw Error("group palette");
  };
  editGroup();
  find('[data-choice="purple"]').click();
  find(".remu-modal .remu-btn-primary").click();
  sync();
  if (settings.groupTabColors.B.dark.tabAccentColor!=="#c58af9" ||
    !getComputedStyle(find(".remu-group-tab.is-active")).boxShadow.includes("rgb(147, 52, 230)") ||
    find('[data-remu-group-id="A"]').hasAttribute("data-remu-highlight")) throw Error("group color");
  editGroup();
  find('[data-choice="auto"]').click();
  find(".remu-modal .remu-btn-primary").click();
  sync();
  if (find(".remu-group-tab.is-active").hasAttribute("data-remu-highlight")) throw Error("group reset");
  settings.showProjectRow = false;
  sync();
  if (find(".remu-proj-row") || find(".remu-single-chrome:not([hidden])")) throw Error("empty group bar");
  settings.showProjectRow = true;
  sync();
  const closeGroup = find('.remu-group-tab.is-active > .remu-tab-close');
  if (!closeGroup?.title.includes("B")) throw Error("group close label");
  closeGroup.click();
  sync();
  if (find('[data-remu-focus="group:B"]') || !find('[data-remu-focus="group:A"]') || surface.dataset.groupChatPage!=="B") throw Error("hide active group");
  settings.hiddenGroups = [];
  sync();
  find(".remu-proj-tab[data-remu-project-key] button").click();
  surface.removeAttribute("data-group-chat-page");
  surface.dataset.cxRegion = "conversation";
  settings.showGroupTabs = false;
  sync();
  groups.off = !find(".remu-group-tab") && !!find(".remu-thread-row");
  tabs.dispose();
  const restored = new WorkspaceTabsController(dom,{resolveProjectIcon:()=>undefined, describeHarness:()=>undefined});
  settings.showGroupTabs = true;
  restored.sync({tabActivity, doc:document,settings,index,locale:"en",isDark:false,activeSession:{id:current,workspaceId:"project"}});
  groups.reloaded = order();
  restored.dispose();
  let projectPatch;
  const editProject = () => openProjectIconModal({host:{container:document.body},settings,
    project:{key:"project",label:"Macbook"},locale:"zh-CN",onSave:value=>{projectPatch=value;}});
  editProject();
  find('[data-choice="blue"]').click();
  find(".remu-modal .remu-btn-ghost").click();
  if(projectPatch) throw Error("cancel changed project");
  editProject();
  const choices = document.querySelectorAll(".remu-picker-grid button");
  if(choices.length !== 20 || document.querySelectorAll(".remu-picker-grid svg").length !== 10) throw Error("icon count");
  find('[data-choice="line-laptop"]').click();
  find('[data-choice="auto"]').click();
  const ink = () => getComputedStyle(find(".remu-color-sample .remu-icon-tile svg g")).stroke;
  const neutral = ink();
  const selectedInk = () => find('[data-choice^="ink-"][aria-pressed=true]').dataset.choice;
  if(selectedInk()!=="ink-auto" || document.querySelectorAll('[data-choice^="ink-"]').length!==10) throw Error("initial icon palette");
  find('[data-choice="blue"]').click();
  if(selectedInk()!=="ink-blue") throw Error("automatic blue");
  find('[data-choice="ink-green"]').click();
  find('[data-choice="red"]').click();
  if(selectedInk()!=="ink-green") throw Error("override lost");
  find('[data-choice="ink-auto"]').click();
  if(selectedInk()!=="ink-red") throw Error("resume automatic");
  find('[data-choice="blue"]').click();
  const expectedBlue = document.body.hasAttribute("data-ds-dark-theme") ? "rgb(138, 180, 248)" : "rgb(26, 115, 232)";
  if (ink()!==expectedBlue) throw Error("accent preview "+ink());
  const sample = find(".remu-color-sample");
  sample.className = "remu-proj-tab";
  if (inkForTab()!==neutral) throw Error("inactive tint "+inkForTab()+" vs "+neutral);
  sample.classList.add("is-active");
  function inkForTab(){ return getComputedStyle(sample.querySelector("svg g")).stroke; }
  if (inkForTab()!==expectedBlue) throw Error("active tint "+inkForTab());
  sample.className = "remu-color-sample";
  find(".remu-modal .remu-btn-primary").click();
  if(projectPatch.icon.tint!=="auto" || projectPatch.icon.preset !== "line-laptop" || projectPatch.tabColors.dark.tabAccentColor !== "#8ab4f8") throw Error("project save");
  let saved, updateAgent, decoration;
  const open = (config) => {
    openThreadStyleModal({ host: { container: document.body }, session: sessions.get(remote),
      projectTabAppearance: { colors: projectPatch.tabColors }, settings: config, locale: "zh-CN",
      observeAgent: fn => { updateAgent = fn; return () => { updateAgent = undefined; }; }, onSave: patch => { saved = patch.icon; decoration = patch.decoration; } });

  };
  open(settings);
  const preview = () => find(".remu-color-sample [data-remu-agent]")?.dataset.remuAgent;
  if (document.querySelector("[data-choice=ink-auto]")) throw Error("agent tint controls");
  icons.pendingPreview = !preview();
  updateAgent({ harnessId: "antigravity" });
  icons.livePreview = preview();
  icons.auto = find(".remu-auto-icon").textContent;
  find('[data-choice="line-terminal"]').click();
  if(selectedInk()!=="ink-blue") throw Error("inherited tint");
  find('[data-choice="purple"]').click();
  if(selectedInk()!=="ink-purple") throw Error("thread tint");
  find('[data-choice="ink-green"]').click();
  find('.remu-modal .remu-btn-primary').click();
  const reloaded = normalizeSettings({ ...settings, threadIcons: { [remote]: saved },threadDecorations:{[remote]:decoration} });
  icons.line = [decoration.light.tabAccentColor,decoration.dark.tabAccentColor];
  open(reloaded);
  updateAgent({ harnessId: "codex" });
  if (saved.tint!=="green" || ink()!=="rgb(129, 201, 149)") throw Error("saved tint "+ink());
  icons.fixed = find('[data-choice="line-terminal"][aria-pressed="true"]').title;
  find('.remu-auto-icon').click();
  find('.remu-modal .remu-btn-primary').click();
  icons.reset = saved === null;
  open(reloaded);
  find('[data-choice="auto"]').click();
  const inherited = () => find(".remu-color-sample").style.getPropertyValue("--remu-tab-accent");
  if(inherited()!=="#8ab4f8") throw Error("dark project inheritance: "+inherited());
  document.body.removeAttribute("data-ds-dark-theme");
  await Promise.resolve();
  if (ink()!=="rgb(24, 128, 56)") throw Error("light tint "+ink());
  if(inherited()!=="#1a73e8") throw Error("light project inheritance: "+inherited());
  find(".remu-modal .remu-btn-primary").click();
  if(decoration!==null || saved.preset!=="line-terminal")throw Error("color reset affected icon");
  return { shift, inPlace, keptPress, resumed, firstChoice, pending, afterMain, standardMarker, compact, icons, groups };
}

test("workspace tabs stay put through activity changes and resume the chosen branch", { timeout: 30000 }, async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), "remu-header-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const chrome = process.env.CHROME_BIN || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
  const { outputFiles } = await build({
    stdin: {
      contents: `
        import { invalidateSessionPages } from "./src/web/session-list.ts";
        import { WorkspaceTabsController } from "./src/web/workspace-tabs.ts";
        import { openThreadStyleModal, openProjectIconModal, openGroupColorModal } from "./src/web/picker-modal.ts";
        import { TabActivity } from "./src/web/tab-activity.ts";
        import { normalizeSettings } from "./src/shared/settings.ts";
        try {
          document.body.textContent = JSON.stringify(await (${exerciseHeader})(WorkspaceTabsController, normalizeSettings, TabActivity, openThreadStyleModal, openProjectIconModal, openGroupColorModal));
        } catch (error) { document.body.textContent = String(error.stack); }
      `,
      resolveDir: process.cwd(),
    },
    bundle: true, platform: "browser", format: "esm", write: false,
  });
  const page = path.join(dir, "test.html");
  const css = await readFile("src/web/style.css", "utf8");
  await writeFile(page, `<!doctype html><meta charset="utf-8"><style>${css}</style>
    <main><section data-cx-region="conversation"></section></main>
    <script type="module">${outputFiles[0].text}</script>`);
  const { stdout } = await promisify(execFile)(chrome, [
    "--headless", "--no-first-run", "--disable-background-networking", "--dump-dom", "--virtual-time-budget=1000",
    "--user-data-dir=" + path.join(dir, "profile"), pathToFileURL(page).href,
  ], { timeout: 20000, maxBuffer: 2 * 1024 * 1024 });
  const result = stdout.match(/<body[^>]*>([\s\S]*?)<\/body>/)?.[1]?.trim();
  assert.ok(result?.startsWith("{"), result?.slice(0, 500) || "Header fixture did not run");
  const actual = JSON.parse(result);
  assert.deepEqual(actual.groups, {count:2, active:"B", onlyProjects:true, off:true, cancel:"PAB", swap:"PBA", first:"BPA",project:"BAP",middle:"BPA",afterSwitch:"BPA",reloaded:"BPA"});
  assert.deepEqual(actual.icons, {
    livePreview: "antigravity", pendingPreview: true, auto: "跟随 Agent", fixed: "终端", line:["#9334e6","#c58af9"], reset: true, initial: true, remote: "antigravity", local: "codex", unknown: true, custom: true, restored: "antigravity",
  });
  assert.equal(actual.shift, 0);
  assert.equal(actual.inPlace, true);
  assert.equal(actual.keptPress, true);
  assert.equal(actual.resumed, "first");
  assert.equal(actual.firstChoice, "second");
  assert.match(actual.pending, /1 waiting/);
  assert.equal(actual.afterMain, "root");
  assert.equal(actual.standardMarker, true);
  assert.equal(actual.compact.project, true);
  assert.equal(actual.compact.running, true);
  assert.equal(actual.compact.branch, true);
  assert.match(actual.compact.statusText, /1 waiting/);
  assert.equal(actual.compact.height, 30);
  assert.match(actual.compact.accent[0], /rgb\(102, 51, 68\).*0px 2px/);
  assert.deepEqual(actual.compact.accent.slice(1), ["8px 8px 0px 0px","none"]);
  assert.equal(actual.compact.current, "first");
  const amber = "rgb(153, 108, 5)", blue = "rgb(37, 99, 235)", green = "rgb(22, 131, 75)";
  assert.deepEqual(actual.compact.positions, [true, true, true, true]);
  assert.deepEqual(actual.compact.radii, ["8px", "8px", "5px"]);
  assert.equal(actual.compact.pendingInside, true);
  assert.equal(actual.compact.finishedMotion, 0);
  const soft = actual.compact.reduced ? null : { duration: 2600, widths: [5, 7, 9, 7, 5], core: 5, matches: true };
  const clear = actual.compact.reduced ? null : { duration: 1800, widths: [5, 8, 11, 8, 5], core: 5, matches: true };
  assert.deepEqual(actual.compact.motion, [[soft, soft], [clear, clear], [null, null]]);
  assert.deepEqual(actual.compact.colors, [amber, blue, amber]);
  assert.equal(actual.compact.pendingAfterLabel, true);
  assert.deepEqual(actual.compact.childColors, [blue, blue, green]);
  assert.deepEqual(actual.compact.darkColors,
    ["rgb(231, 187, 85)", "rgb(96, 165, 250)", "rgb(96, 165, 250)", "rgb(74, 222, 128)"]);
  assert.equal(actual.compact.liveOnly, true);
  assert.equal(actual.compact.shift, 0);
  assert.equal(actual.compact.kept, true);
  assert.equal(actual.compact.cleared, true);
  assert.equal(actual.compact.fits, true);
});
