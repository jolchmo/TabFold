import assert from "node:assert/strict";
import test from "node:test";
import { build } from "esbuild";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

const tempDir = await mkdtemp(path.join(tmpdir(), "remu-studio-test-"));

async function importTs(relPath) {
  const out = path.join(tempDir, `${relPath.replace(/[/.]/g, "_")}.mjs`);
  await build({
    entryPoints: [path.resolve(relPath)],
    outfile: out,
    format: "esm",
    platform: "neutral",
    target: "es2022",
    bundle: true,
  });
  return import(pathToFileURL(out).href);
}

const splitMod = await importTs("src/web/split-model.ts");
const iconsMod = await importTs("src/shared/icons.ts");
const uiIconsMod = await importTs("src/shared/ui-icons.ts");
const settingsMod = await importTs("src/shared/settings.ts");
const sidebarMod = await importTs("src/web/sidebar-index.ts");
const subthreadsMod = await importTs("src/web/subthreads.ts");
const tabSortingMod = await importTs("src/web/tab-sorting.ts");
const { loadPickerSessions, filterPickerItems, pickerSessions, projectPickerRows } = await importTs("src/web/tab-picker.ts");
const { pickerProjects, readProjectCatalog } = await importTs("src/web/project-catalog.ts");
const { attachImeInputKeys } = await importTs("src/web/ime-guard.ts");
const { TabActivity } = await importTs("src/web/tab-activity.ts");

test.after(async () => {
  await rm(tempDir, { recursive: true, force: true });
});

const { conversationTabMode, applyConversationTabColors } = await importTs("src/web/tab-appearance.ts");

test("tab density and indicator style are independent and old profiles keep standard tabs", () => {
  const { normalizeSettings, serializeSettings } = settingsMod;
  for (const raw of [{}, { compactTabs: "false", useTabLights: [] }]) {
    const clean = normalizeSettings(raw);
    assert.equal(clean.compactTabs, true);
    assert.equal(clean.useTabLights, false);
  }
  for (const compactTabs of [true, false]) for (const useTabLights of [true, false]) {
    const chosen = normalizeSettings({ compactTabs, useTabLights, tabLightMotion: "steady", tabRunningColor: "sky" });
    const saved = normalizeSettings(serializeSettings(chosen));
    assert.equal(saved.compactTabs, compactTabs);
    assert.equal(saved.useTabLights, useTabLights);
    assert.equal(saved.tabLightMotion, "steady");
    assert.equal(saved.tabRunningColor, "sky");
  }
});

test("conversation tabs inherit project colors for each scheme and retain individual overrides", () => {
  const project = { colors: { light: { tabBackgroundColor: "rose", tabAccentColor: "#663344" },
    dark: { tabBackgroundColor: "#123456", tabAccentColor: "#abcdef" } } };
  for (const dark of [false, true]) {
    const style = new Map();
    const tab = { style: { setProperty: (key, value) => style.set(key, value) }, dataset: {} };
    applyConversationTabColors(tab, undefined, project, true, dark);
    assert.equal(tab.dataset.remuHighlight, "");
    assert.equal(style.get("--remu-tab-accent"), dark ? "#abcdef" : "#663344");
    assert.equal(style.size,1);
  }
  assert.equal(conversationTabMode({ sticker: "⭐" }), undefined);
  assert.equal(conversationTabMode({ dark: { tabAccentColor: "rose" } }), "custom");
  assert.equal(conversationTabMode({ tabBackgroundColor: "default" }), "custom");
  assert.equal(conversationTabMode({ tabColorMode: "project-soft" }), "project-soft");
  const saved = settingsMod.normalizeSettings({ threadDecorations: { t: { tabColorMode: "custom" } } });
  assert.equal(conversationTabMode(saved.threadDecorations.t), "custom");
  const settings = settingsMod.normalizeSettings({ workspaceTabColors: { mac: {
    ...project.colors, conversationMode: "custom",
    conversationColors: { light: { tabBackgroundColor: "#fedcba" }, dark: { tabBackgroundColor: "#654321" } },
  } } });
  assert.deepEqual(settingsMod.normalizeSettings(settingsMod.serializeSettings(settings)).workspaceTabColors, settings.workspaceTabColors);
  const style = new Map();
  const tab = { style: { setProperty: (key, value) => style.set(key, value) }, dataset: {} };
  const updated = { colors: settings.workspaceTabColors.mac };
  applyConversationTabColors(tab, undefined, updated, true, true);
  assert.equal(style.get("--remu-tab-accent"), "#abcdef");
  applyConversationTabColors(tab, { tabColorMode: "project" }, updated, true, true);
  assert.equal(style.get("--remu-tab-accent"), "#abcdef");

});

test("legacy fills and idle styles survive export but only the highlight color is used", () => {
  const settings = settingsMod.normalizeSettings({
    workspaceTabColors: { mac: {
      tabBackgroundColor: "#123456",
      idleTab: { mode: "custom", dark: { tabBackgroundColor: "#776655", tabAccentColor: "sage" } },
    } },
    threadDecorations: { a: { idleTab: { mode: "plain" } }, b: { idleTab: { mode: "invalid" } } },
  });
  const saved = settingsMod.normalizeSettings(settingsMod.serializeSettings(settings));
  const project = { colors: saved.workspaceTabColors.mac };
  assert.equal(saved.threadDecorations.b, undefined);
  function render(active, decoration) {
    const values = new Map();
    const tab = {
      classList: { contains: name => active && name === "is-active" },
      style: { setProperty: (key, value) => values.set(key, value) },
      dataset: {},
    };
    applyConversationTabColors(tab, decoration, project, true, true);
    return values;
  }
  const inherited = render(false, { tabColorMode: "project-soft" });
  assert.equal(saved.workspaceTabColors.mac.idleTab.dark.tabBackgroundColor,"#776655");
  for (const styles of [inherited,render(false,saved.threadDecorations.a),render(true,saved.threadDecorations.a)]) {
    assert.deepEqual([...styles], [["--remu-tab-accent","#123456"]]);
  }
});

test("background activity and unread replies are tracked by thread across polling and reload", () => {
  const saved = new Map();
  const storage = { getItem: (key) => saved.get(key), setItem: (key, value) => saved.set(key, value) };
  const tracker = new TabActivity(storage);
  const running = {
    epoch: "host-1", revision: 1,
    sessions: [{ threadId: "background", state: "running", harnessId: "claude" }],
    completions: [],
  };
  tracker.update(running);
  assert.equal(tracker.status("background"), "running");
  assert.equal(tracker.harnessId("background"), "claude");
  assert.equal(tracker.status("foreground"), undefined);
  assert.equal(tracker.isUnread("background"), false);

  const finished = {
    ...running,
    revision: 2,
    sessions: [],
    completions: [{ threadId: "background", revision: 2, key: "reply-1" }],
  };
  tracker.update(finished);
  assert.equal(tracker.status("background"), undefined);
  assert.equal(tracker.isUnread("background"), true);
  tracker.update({ ...running, revision: 3 });
  assert.equal(tracker.isUnread("background"), true);
  tracker.markRead("background");

  const reloaded = new TabActivity(storage);
  reloaded.update(finished);
  assert.equal(reloaded.isUnread("background"), false);
  reloaded.update({
    ...finished, revision: 1,
    completions: [{ threadId: "background", revision: 1, key: "reply-2" }],
  });
  assert.equal(reloaded.isUnread("background"), true);
  reloaded.update({ ...running, epoch: "host-2" });
  assert.equal(reloaded.isUnread("background"), false);
});

test("144 curated icons span 6 categories and smart matcher recognizes domain keywords", () => {
  assert.equal(iconsMod.ICON_CATEGORIES.length, 6);
  assert.equal(iconsMod.TASK_ICONS.length, 144);
  const ids = new Set(iconsMod.TASK_ICONS.map((i) => i.id));
  assert.equal(ids.size, 144);
  const lineIcons = iconsMod.TASK_ICONS.filter(icon => icon.id.startsWith("line-"));
  assert.equal(lineIcons.length, 96);
  for (const icon of lineIcons) {
    assert.ok(iconsMod.isTaskIconPresetId(icon.id));
  }
  const hand = { preset: "line-hand", color: "sky", colorMode: "monochrome" };
  const settings = settingsMod.normalizeSettings({ workspaceIcons: { mac: hand }, threadIcons: { t: hand } });
  assert.deepEqual(settings.workspaceIcons.mac, hand);
  assert.deepEqual(settings.threadIcons.t, hand);

  const iosPick = iconsMod.suggestProjectIcon("iCodexHost", "/workspace/xcode/iCodexHost");
  assert.equal(iosPick.preset, "mobile");

  const secPick = iconsMod.suggestIconLocally("刷新令牌轮换与并发吊销审计");
  assert.equal(secPick.preset, "security");

  const uiPick = iconsMod.suggestIconLocally("构建新的界面美化插件");
  assert.equal(uiPick.preset, "uiDesign");
});

test("settings normalizer preserves valid customizations, iPad hostTagStyles, and drops malformed data", () => {
  const clean = settingsMod.normalizeSettings({
    theme: "ambient-fluid",
    workingAvatarAnimation: "prismSpectrum",
    tabLightMotion: "steady",
    tabRunningColor: "lavender",
    workspaceIcons: {
      "ws-1": { preset: "mobile", color: "mint", secondaryColor: "ocean", colorMode: "duotone" },
      bad: { preset: "nonexistent", color: "nope" },
    },
    workspaceTabColors: {
      "ws-1": { tabBackgroundColor: "sage", tabAccentColor: "ocean" },
      invalid: { tabBackgroundColor: "bad" },
    },
    threadDecorations: {
      "t-1": { backgroundColor: "amber", borderStyle: "flowingRainbow", sticker: "🚀✨extra" },
      "t-2": { tabColorMode: "project" },
      "t-3": { backgroundColor: "rose", tabColorMode: "project-soft", tabBackgroundColor: "default", tabAccentColor: "sage" },
      "invalid-mode": { tabColorMode: "copy" },
      empty: { borderStyle: "standard" },
    },
    hostTagStyles: {
      local: { customName: "主力 Mac", iconName: "macstudio", color: "sky" },
      A6000: { customName: "算力卡", iconName: "cpu", color: "terracotta" },
      invalid: { iconName: "not.a.real.icon", color: "bogus" },
    },
  });

  assert.equal(clean.theme, "native");
  assert.equal(clean.workingAnimation, "prismSpectrum");
  assert.equal(clean.tabLightMotion, "steady");
  assert.equal(clean.tabRunningColor, "lavender");
  assert.equal(settingsMod.normalizeSettings({ tabLightMotion: "invalid", tabRunningColor: "bad" }).tabLightMotion, "soft");
  assert.equal(settingsMod.normalizeSettings({ tabRunningColor: "bad" }).tabRunningColor, undefined);
  assert.equal(clean.openSubthreadsInFloatingWindow, true);
  assert.equal(clean.workspaceIcons["ws-1"].preset, "mobile");
  assert.equal(clean.workspaceIcons.bad, undefined);
  assert.deepEqual(clean.workspaceTabColors, { "ws-1": { tabBackgroundColor: "sage", tabAccentColor: "ocean" } });
  assert.equal(clean.threadDecorations["t-1"].borderStyle, "flowingRainbow");
  assert.equal(clean.threadDecorations["t-1"].sticker, "🚀✨");
  assert.deepEqual(clean.threadDecorations["t-2"], { tabColorMode: "project", borderStyle: "standard" });
  assert.equal(clean.threadDecorations["t-3"].backgroundColor, "rose");
  assert.equal(clean.threadDecorations["t-3"].tabColorMode, "project-soft");
  assert.equal(clean.threadDecorations["t-3"].tabBackgroundColor, "default");
  assert.equal(clean.threadDecorations["t-3"].tabAccentColor, "sage");
  assert.deepEqual(settingsMod.normalizeSettings(settingsMod.serializeSettings(clean)).threadDecorations, clean.threadDecorations);
  assert.equal(clean.threadDecorations["invalid-mode"], undefined);
  assert.equal(clean.threadDecorations.empty, undefined);
  assert.deepEqual(clean.hostTagStyles.local, { customName: "主力 Mac", iconName: "macstudio", color: "sky" });
  assert.deepEqual(clean.hostTagStyles.A6000, { customName: "算力卡", iconName: "cpu", color: "terracotta" });
  assert.equal(clean.hostTagStyles.invalid, undefined);
});

test("close looks right then left in visual order, skipping pin and status separators", () => {
  const items = ["idle", "running", "pin", "unread"].map((key, i) => ({
    key, originalIndex: i, isPinned: key === "pin", pinIndex: 0, activityAtMs: 0,
    status: key === "running" ? "running" : key === "unread" ? "done" : "",
  }));
  const sorted = tabSortingMod.buildOrderedTabEntries(items, true);
  assert.equal(tabSortingMod.adjacentTab(sorted, "pin").key, "unread");
  assert.equal(tabSortingMod.adjacentTab(sorted, "unread").key, "running");
  assert.equal(tabSortingMod.adjacentTab(sorted, "idle").key, "running");
  assert.equal(tabSortingMod.adjacentTab(sorted, "absent"), undefined);
  assert.equal(tabSortingMod.adjacentTab(tabSortingMod.buildOrderedTabEntries(items.slice(0, 1), false), "idle"), undefined);
});

test("closing a conversation removes the whole group only from its own pane", () => {
  let state = splitMod.createInitialWorkspaceState();
  for (const threadId of ["root", "second", "sub1", "third", "sub2"]) {
    state = splitMod.openThreadInPane(state, "pane-1", { projectKey: "a", threadId });
  }
  const split = splitMod.splitPane(state, "pane-1", "right", { projectKey: "a", threadId: "root" });
  const close = (ids) => splitMod.closeThreadGroupInPane(split.state, "pane-1", "a", ids, { nextThreadId: "third" });
  const background = close(["second"]);
  assert.equal(splitMod.getActiveThreadOfLeaf(splitMod.findLeaf(background.root, "pane-1")), "sub2");
  const current = close(["root", "sub1", "sub2"]);
  const primary = splitMod.findLeaf(current.root, "pane-1");
  assert.deepEqual(primary.projects[0].threadIds, ["second", "third"]);
  assert.equal(splitMod.getActiveThreadOfLeaf(primary), "third");
  assert.equal(current.focusedPaneId, split.newPaneId);
  assert.equal(splitMod.getActiveThreadOfLeaf(splitMod.findLeaf(current.root, split.newPaneId)), "root");
  assert.equal(close(["missing"]), split.state);
});

test("closing a project or its last chat follows the visible neighbor and preserves active drafts", () => {
  let state = splitMod.createInitialWorkspaceState();
  for (const projectKey of ["a", "b", "c", "a"]) {
    state = splitMod.openThreadInPane(state, "pane-1", { projectKey, threadId: "t-" + projectKey });
  }
  const background = splitMod.closeProjectInPane(state, "pane-1", "b", "c");
  assert.equal(splitMod.getActiveThreadOfLeaf(background.root), "t-a");
  const project = splitMod.closeProjectInPane(state, "pane-1", "a", "c");
  assert.equal(splitMod.getActiveThreadOfLeaf(project.root), "t-c");
  assert.deepEqual(splitMod.closeThreadGroupInPane(state, "pane-1", "a", ["t-a"], { nextProjectKey: "c" }), project);
  const draft = splitMod.closeThreadGroupInPane(state, "pane-1", "a", ["t-a"], { keepProject: true });
  assert.equal(draft.root.activeProjectKey, "a");
  assert.deepEqual(draft.root.projects[0].threadIds, []);
  const last = splitMod.closeProjectInPane(background, "pane-1", "c");
  const empty = splitMod.closeThreadInPane(last, "pane-1", "a", "t-a");
  assert.equal(empty.root.activeProjectKey, "a");
  assert.equal(splitMod.getActiveThreadOfLeaf(empty.root), undefined);
  assert.deepEqual(splitMod.closeProjectInPane(empty, "pane-1", "a").root.projects, []);
});

test("conversation splits follow their project, while explicit project splits stay independent", () => {
  let state = splitMod.createInitialWorkspaceState();
  for (const [projectKey, threadId] of [["b", "other"], ["a", "one"], ["a", "two"]]) {
    state = splitMod.openThreadInPane(state, "pane-1", { projectKey, threadId });
  }
  const split = splitMod.dropTabOntoPane(state,
    { kind: "thread", fromPaneId: "pane-1", projectKey: "a", threadId: "two" }, "pane-1", "left");
  const restored = splitMod.sanitizeWorkspaceState(JSON.parse(JSON.stringify(split.state)));
  const view = splitMod.visibleSplitTree(restored.root);
  assert.equal(view.withinProject?.paneId, "pane-1");
  assert.deepEqual(splitMod.collectLeaves(view).map(splitMod.getActiveThreadOfLeaf), ["two", "one"]);
  const switched = splitMod.openProjectInPane(restored, "pane-1", "b");
  assert.equal(splitMod.visibleSplitTree(switched.root).id, "pane-1");
  const both = splitMod.splitPane(switched, "pane-1", "bottom", { projectKey: "b", threadId: "extra" }).state;
  assert.equal(splitMod.visibleSplitTree(both.root).direction, "vertical");
  const again = splitMod.openProjectInPane(both, "pane-1", "a");
  const reduced = splitMod.closePane(again, "pane-1");
  assert.equal(splitMod.visibleSplitTree(reduced.root).kind, "leaf");
  const other = splitMod.openProjectInPane(reduced, reduced.primaryPaneId, "b");
  assert.equal(splitMod.visibleSplitTree(other.root).direction, "vertical");
  const back = splitMod.openProjectInPane(switched, "pane-1", "a");
  assert.deepEqual(splitMod.visibleSplitTree(back.root), view);
  const promoted = splitMod.closePane(back, "pane-1");
  assert.deepEqual(promoted.root.projects.map(p => p.projectKey), ["b", "a"]);
  assert.equal(splitMod.getActiveThreadOfLeaf(promoted.root), "two");
  const closed = splitMod.closeProjectInPane(back, "pane-1", "a");
  assert.equal(closed.root.kind, "leaf");
  assert.equal(closed.root.activeProjectKey, "b");
  const project = splitMod.splitPane(state, "pane-1", "right", { project: state.root.projects[1] });
  assert.equal(project.state.root.withinProject, undefined);
  const mixed = splitMod.splitPane(state, "pane-1", "bottom", { projectKey: "b", threadId: "other" });
  assert.equal(mixed.state.root.withinProject, undefined);
});

test("split-model handles two-level Project/Conversation tabs, recursive splits, presets, and drag-drop", () => {
  let state = splitMod.createInitialWorkspaceState();
  state = splitMod.openThreadInPane(state, "pane-1", { projectKey: "codex-host", threadId: "t1" });
  state = splitMod.openThreadInPane(state, "pane-1", { projectKey: "codex-host", threadId: "t2" });
  state = splitMod.openThreadInPane(state, "pane-1", { projectKey: "iCodexHost", threadId: "t3" });

  let leaf1 = splitMod.findLeaf(state.root, "pane-1");
  assert.equal(leaf1.projects.length, 2);
  assert.equal(leaf1.activeProjectKey, "iCodexHost");
  assert.equal(splitMod.getActiveThreadOfLeaf(leaf1), "t3");

  // Drag project "codex-host" onto right edge of pane-1 -> horizontal split (moves project out of pane-1 since pane-1 still has iCodexHost!)
  const dropRes = splitMod.dropTabOntoPane(
    state,
    { kind: "project", fromPaneId: "pane-1", projectKey: "codex-host", threadIds: ["t1", "t2"], activeThreadId: "t2" },
    "pane-1",
    "right",
  );
  state = dropRes.state;
  const pane2Id = dropRes.destinationPaneId;
  assert.equal(splitMod.collectLeaves(state.root).length, 2);
  assert.equal(state.root.kind, "split");
  assert.equal(state.root.direction, "horizontal");
  assert.equal(splitMod.getActiveThreadOfLeaf(splitMod.findLeaf(state.root, pane2Id)), "t2");
  assert.equal(splitMod.findLeaf(state.root, "pane-1").projects.length, 1);

  // VS Code cross-pane move: drag thread t1 from pane-2 into pane-1's tab bar ("center") -> moves t1 without creating a 3rd pane!
  const moveRes = splitMod.dropTabOntoPane(
    state,
    { kind: "thread", fromPaneId: pane2Id, projectKey: "codex-host", threadId: "t1" },
    "pane-1",
    "center",
  );
  state = moveRes.state;
  assert.equal(splitMod.collectLeaves(state.root).length, 2);
  assert.equal(moveRes.destinationPaneId, "pane-1");
  assert.deepEqual(
    splitMod.findLeaf(state.root, pane2Id).projects.find((p) => p.projectKey === "codex-host").threadIds,
    ["t2"],
  );
  assert.deepEqual(
    splitMod.findLeaf(state.root, "pane-1").projects.find((p) => p.projectKey === "codex-host").threadIds,
    ["t1"],
  );

  // Move last remaining thread t2 from pane-2 into pane-1 -> auto-closes empty pane-2!
  const moveLastRes = splitMod.dropTabOntoPane(
    state,
    { kind: "thread", fromPaneId: pane2Id, projectKey: "codex-host", threadId: "t2" },
    "pane-1",
    "center",
    { insertIndex: 0 },
  );
  state = moveLastRes.state;
  assert.equal(splitMod.collectLeaves(state.root).length, 1);
  assert.deepEqual(
    splitMod.findLeaf(state.root, "pane-1").projects.find((p) => p.projectKey === "codex-host").threadIds,
    ["t2", "t1"],
  );

  // Re-split right and then vertically (left 1 + right 2!)
  const resplit = splitMod.splitPane(state, "pane-1", "right", { projectKey: "codex-host", threadId: "t2" });
  state = resplit.state;
  const splitV = splitMod.splitPane(state, resplit.newPaneId, "bottom", {
    projectKey: "the-folio",
    threadId: "t4",
  });
  state = splitV.state;
  assert.equal(splitMod.collectLeaves(state.root).length, 3);

  // Close primary pane -> promotes surviving leaf to primaryPaneId
  state = splitMod.closePane(state, "pane-1");
  assert.equal(splitMod.collectLeaves(state.root).length, 2);
  assert.notEqual(state.primaryPaneId, "pane-1");
  assert.ok(splitMod.findLeaf(state.root, state.primaryPaneId));

  // Apply 2x2 grid preset -> exactly 4 leaves
  state = splitMod.applyLayoutPreset(state, "grid2x2");
  assert.equal(splitMod.collectLeaves(state.root).length, 4);

  // Round-trip sanitize
  const roundTrip = splitMod.sanitizeWorkspaceState(JSON.parse(JSON.stringify(state)));
  assert.equal(splitMod.collectLeaves(roundTrip.root).length, 4);
  assert.equal(roundTrip.primaryPaneId, state.primaryPaneId);
});

test("sub-thread relation builder folds nested children and handoff chains safely", () => {
  const rel = subthreadsMod.buildThreadRelations({
    parents: {
      c1: "root",
      c2: "root",
      gc1: "c1",
      archivedChild: "root",
    },
    handoffs: {
      root: { sourceThreadId: "old1", createdAtMs: 200 },
      old1: { sourceThreadId: "old0", createdAtMs: 100 },
    },
    nodes: {
      root: { title: "Main", status: "running", updatedAtMs: 300 },
      c1: { title: "Child 1", status: "waiting", updatedAtMs: 250 },
      c2: { title: "Child 2", status: "idle", updatedAtMs: 220 },
      gc1: { title: "Grandchild", status: "running", updatedAtMs: 260 },
      archivedChild: { title: "Old", archived: true, updatedAtMs: 100 },
      old1: { title: "Prev 1", status: "idle", updatedAtMs: 180 },
      old0: { title: "Prev 0", status: "idle", updatedAtMs: 120 },
    },
  });

  const desc = rel.descendantsOf("root");
  assert.deepEqual(desc, [
    { id: "c1", depth: 1 },
    { id: "gc1", depth: 2 },
    { id: "c2", depth: 1 },
  ]);
  assert.deepEqual(rel.handoffPredecessorsByTarget.get("root"), ["old1", "old0"]);
  assert.equal(rel.rootOf("gc1"), "root");
});

test("open sub-tabs keep Main, follow opening order and ignore missing or archived branches", () => {
  const index = {
    sessions: new Map(),
    tree: {
      parents: { first: "root", next: "root", nested: "first", old: "root" },
      handoffs: {},
      nodes: {
        root: { title: "Parent" },
        first: { updatedAtMs: 10 },
        next: { updatedAtMs: 50 },
        nested: { updatedAtMs: 20 },
        old: { archived: true },
      },
    },
  };
  const ids = (current, opened) => subthreadsMod.visibleSubthreadTabs(
    subthreadsMod.buildSquadMembers(current, index),
    opened && new Set(opened),
  ).map((item) => item.id);
  assert.deepEqual(ids("root"), []);
  assert.deepEqual(ids("root", ["old", "missing"]), []);
  assert.deepEqual(ids("nested"), ["root", "nested"]);
  assert.deepEqual(ids("root", ["first", "next"]), ["root", "first", "next"]);
  assert.deepEqual(ids("next", ["first", "old", "next"]), ["root", "first", "next"]);
  assert.deepEqual(ids("nested", ["next"]), ["root", "next", "nested"]);
});

test("project status gives pending input priority across open and background conversations", () => {
  const sessions = new Map([
    ["review", { status: "waiting" }],
    ["work", { status: "running" }],
    ["parent", { status: "", awaitingSubthreads: true }],
    ["finished", { status: "done" }],
    ["unread", { status: "", hasUnreadSubthreads: true }],
  ]);
  const status = (open, background) => tabSortingMod.projectTabStatus(open, { sessionIds: background }, sessions);
  assert.equal(status(["work"], ["finished", "review"]), "waiting");
  assert.equal(status(["review"], ["work"]), "waiting");
  assert.equal(status(["finished"], ["work"]), "running");
  assert.equal(status(["parent"], ["finished"]), "awaiting-subs");
  assert.equal(status([], ["unread"]), "done");
  assert.equal(status(["unknown"], []), "");
});

test("remote workspace/session decoders, linked row keys, and Windows paths classify accurately", () => {
  const b64u = (obj) =>
    Buffer.from(JSON.stringify(obj), "utf8")
      .toString("base64")
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/g, "");

  const remoteProjKey = `remote-workspace:${b64u(["remote-peer:gpu-box", "proj-42"])}`;
  const remoteFallbackKey = `remote-workspace:${b64u(["remote-peer:gpu-box", null])}`;
  const remoteSid = `web-remote:${b64u(["remote-peer:gpu-box", "thr-99"])}`;

  assert.deepEqual(sidebarMod.decodeRemoteWorkspaceKey(remoteProjKey), {
    hostId: "remote-peer:gpu-box",
    projectId: "proj-42",
  });
  assert.equal(sidebarMod.isRemoteFallbackWorkspaceKey(remoteProjKey), false);
  assert.equal(sidebarMod.isRemoteFallbackWorkspaceKey(remoteFallbackKey), true);
  assert.deepEqual(sidebarMod.decodeRemoteSessionId(remoteSid), {
    hostId: "remote-peer:gpu-box",
    threadId: "thr-99",
  });
  assert.equal(sidebarMod.formatRemoteHostFallbackName("remote-peer:gpu-box"), "gpu-box");

  assert.equal(sidebarMod.extractSessionIdFromRowKey(`session:${remoteSid}`), remoteSid);
  assert.equal(sidebarMod.extractSessionIdFromRowKey(`recent:${remoteSid}`), remoteSid);
  assert.equal(
    sidebarMod.extractSessionIdFromRowKey(`linked:${remoteProjKey}:${remoteSid}`, remoteProjKey),
    remoteSid,
  );
  assert.equal(
    sidebarMod.extractSessionIdFromRowKey(`linked:${remoteProjKey}:${remoteSid}`),
    remoteSid,
  );

  // Windows path normalization & leaf-name icon suggestion
  assert.equal(sidebarMod.normalizeComparePath("C:\\Users\\Alice\\Work\\App\\"), "c:/users/alice/work/app");
  const winPick = iconsMod.suggestProjectIcon("C:\\Users\\Alice\\Repos\\analytics-dashboard");
  assert.equal(winPick.preset, "analytics");

  // Bundled UI SVG markup contains zero SVG url(#...) references
  for (const id of [
    "folder",
    "folderPlus",
    "edit",
    "palette",
    "sparkles",
    "arrowLeft",
    "return",
    "branch",
    "chevronRight",
    "chevronDown",
    "ellipsis",
    "check",
    "none",
    "handoff",
    "pin",
    "sortSegments",
    "layoutSingle",
    "layoutCols2",
    "layoutRows2",
    "layoutCols3",
    "layoutLeft1Right2",
    "layoutGrid2x2",
  ]) {
    const markup = uiIconsMod.uiIconMarkup(id, 14);
    assert.ok(markup.startsWith("<svg ") && markup.endsWith("</svg>"), `expected valid svg for ${id}`);
    assert.ok(!markup.includes("url(#"), `unexpected url(#) in ${id}`);
  }
});

test("reclassifyThreadsInState migrates remote threads out of __ungrouped__ while preserving focus", () => {
  let state = splitMod.createInitialWorkspaceState();
  state = splitMod.openThreadInPane(state, "pane-1", { projectKey: "local-proj", threadId: "local-1" });
  state = splitMod.openThreadInPane(state, "pane-1", {
    projectKey: sidebarMod.UNGROUPED_PROJECT_KEY,
    threadId: "remote-1",
  });
  state = splitMod.openThreadInPane(state, "pane-1", {
    projectKey: sidebarMod.UNGROUPED_PROJECT_KEY,
    threadId: "remote-2",
  });

  // Active thread is remote-2 sitting in __ungrouped__.
  assert.equal(splitMod.findLeaf(state.root, "pane-1").activeProjectKey, sidebarMod.UNGROUPED_PROJECT_KEY);
  assert.equal(splitMod.getActiveThreadOfLeaf(splitMod.findLeaf(state.root, "pane-1")), "remote-2");

  // Peer finishes connecting and resolves remote-1 & remote-2 to their real remote projects.
  const next = splitMod.reclassifyThreadsInState(state, (tid, cur) => {
    if (cur !== sidebarMod.UNGROUPED_PROJECT_KEY) return undefined;
    if (tid === "remote-1") return "remote-workspace:A";
    if (tid === "remote-2") return "remote-workspace:B";
    return undefined;
  });

  const leaf = splitMod.findLeaf(next.root, "pane-1");
  // Empty __ungrouped__ tab was cleanly removed, and active focus followed remote-2 to remote-workspace:B!
  assert.equal(leaf.projects.some((p) => p.projectKey === sidebarMod.UNGROUPED_PROJECT_KEY), false);
  assert.equal(leaf.activeProjectKey, "remote-workspace:B");
  assert.equal(splitMod.getActiveThreadOfLeaf(leaf), "remote-2");
  assert.deepEqual(
    leaf.projects.find((p) => p.projectKey === "remote-workspace:A")?.threadIds,
    ["remote-1"],
  );
  assert.deepEqual(
    leaf.projects.find((p) => p.projectKey === "remote-workspace:B")?.threadIds,
    ["remote-2"],
  );

  // Calling again when nothing needs migration preserves object identity.
  const noop = splitMod.reclassifyThreadsInState(next, () => undefined);
  assert.equal(noop, next);
});

test("legacy themes always inherit native CodexHost colors", () => {
  const expectedThemes = [
    "editorial-studio",
    "ambient-fluid",
    "tactical-instrument",
    "tokyo-midnight",
    "nordic-aurora",
    "rose-velvet",
    "forest-matcha",
    "obsidian-amber",
    "native",
  ];
  for (const theme of expectedThemes) {
    const clean = settingsMod.normalizeSettings({ theme });
    assert.equal(clean.theme, "native");
  }
  assert.equal(settingsMod.normalizeSettings({ theme: "nonexistent-theme" }).theme, "native");
});

test("deduplication across real projects and unclassified/remote-fallback ('未归类') buckets", () => {
  const b64u = (obj) =>
    Buffer.from(JSON.stringify(obj), "utf8")
      .toString("base64")
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/g, "");

  const realRemoteKey = `remote-workspace:${b64u(["remote-peer:gpu-box", "proj-1"])}`;
  const fallbackRemoteKey = `remote-workspace:${b64u(["remote-peer:gpu-box", null])}`;

  assert.equal(sidebarMod.isUnclassifiedProjectKey(""), true);
  assert.equal(sidebarMod.isUnclassifiedProjectKey(sidebarMod.UNGROUPED_PROJECT_KEY), true);
  assert.equal(sidebarMod.isUnclassifiedProjectKey(fallbackRemoteKey), true);
  assert.equal(sidebarMod.isUnclassifiedProjectKey(realRemoteKey), false);
  assert.equal(sidebarMod.isUnclassifiedProjectKey("local-proj"), false);

  // 1. openThreadInPane removes duplicate from fallback/ungrouped tab when opened under real project
  let state = splitMod.createInitialWorkspaceState();
  state = splitMod.openThreadInPane(state, "pane-1", {
    projectKey: fallbackRemoteKey,
    threadId: "t-remote-1",
  });
  state = splitMod.openThreadInPane(state, "pane-1", {
    projectKey: realRemoteKey,
    threadId: "t-remote-1",
  });
  const leafAfterOpen = splitMod.findLeaf(state.root, "pane-1");
  assert.equal(leafAfterOpen.projects.length, 1);
  assert.equal(leafAfterOpen.projects[0].projectKey, realRemoteKey);
  assert.deepEqual(leafAfterOpen.projects[0].threadIds, ["t-remote-1"]);

  // 2. reclassifyThreadsInState collapses a pre-existing persisted state where t-dup lives in BOTH
  //    realRemoteKey AND fallbackRemoteKey ('未归类'), AND migrates t-migrate out of fallbackRemoteKey
  const persistedDup = splitMod.sanitizeWorkspaceState({
    root: {
      kind: "leaf",
      id: "pane-1",
      activeProjectKey: fallbackRemoteKey,
      projects: [
        { projectKey: realRemoteKey, threadIds: ["t-dup"], activeThreadId: "t-dup" },
        {
          projectKey: fallbackRemoteKey,
          threadIds: ["t-dup", "t-migrate", "t-only-fallback"],
          activeThreadId: "t-dup",
        },
      ],
    },
    primaryPaneId: "pane-1",
    focusedPaneId: "pane-1",
    nextSeq: 2,
  });

  const isUnclassified = (k) => sidebarMod.isUnclassifiedProjectKey(k);
  const cleaned = splitMod.reclassifyThreadsInState(
    persistedDup,
    (tid, cur) => {
      if (isUnclassified(cur) && tid === "t-migrate") return realRemoteKey;
      return undefined;
    },
    isUnclassified,
  );
  const cleanedLeaf = splitMod.findLeaf(cleaned.root, "pane-1");
  assert.deepEqual(
    cleanedLeaf.projects.find((p) => p.projectKey === realRemoteKey)?.threadIds,
    ["t-dup", "t-migrate"],
  );
  assert.deepEqual(
    cleanedLeaf.projects.find((p) => p.projectKey === fallbackRemoteKey)?.threadIds,
    ["t-only-fallback"],
  );
  // Active focus followed t-dup into realRemoteKey!
  assert.equal(cleanedLeaf.activeProjectKey, realRemoteKey);
  assert.equal(splitMod.getActiveThreadOfLeaf(cleanedLeaf), "t-dup");
});

test("pinnedProjects setting sanitizes duplicates and round-trips cleanly", () => {
  const clean = settingsMod.normalizeSettings({
    pinnedProjects: ["  proj-a ", "proj-b", "", "proj-a", 123, null, "remote-workspace:xyz"],
  });
  assert.deepEqual(clean.pinnedProjects, ["proj-a", "proj-b", "remote-workspace:xyz"]);

  const roundTrip = settingsMod.normalizeSettings(settingsMod.serializeSettings(clean));
  assert.deepEqual(roundTrip.pinnedProjects, ["proj-a", "proj-b", "remote-workspace:xyz"]);

  const defaults = settingsMod.normalizeSettings({});
  assert.deepEqual(defaults.pinnedProjects, []);
});

test("picker search matches titles, host aliases and project names across the entire list", () => {
  const items = Array.from({ length: 32 }, (_, i) => ({ label: "记录 " + i }));
  const last = { label: "UI007  配色结果", meta: "远程工作区", alias: "DevBox" };
  items.push(last);
  assert.deepEqual(filterPickerItems(items, " ", 30), items.slice(0, 30));
  assert.deepEqual(filterPickerItems(items, "配色 ｕＩ００７ ", 30), [last]);
  assert.deepEqual(filterPickerItems(items, "远程   devbox"), [last]);
  assert.deepEqual(filterPickerItems(items, "记录", 30), items.slice(0, 32));
  assert.deepEqual(filterPickerItems(items, "记录 远程"), []);
  assert.deepEqual(filterPickerItems(items, ""), items);
});

test("picker keyboard navigation gives IME candidates priority over moving or opening a tab", () => {
  const input = new EventTarget();
  const actions = [];
  const detach = attachImeInputKeys(input, {
    onStep: (step) => actions.push(step),
    onCommit: () => actions.push("open"),
    onCancel: () => actions.push("cancel"),
  });
  const send = (key, keyCode = 0) =>
    input.dispatchEvent(Object.assign(new Event("keydown", { cancelable: true }), { key, keyCode }));
  send("ArrowDown");
  send("ArrowUp");
  send("Enter");
  send("Escape");
  assert.deepEqual(actions, [1, -1, "open", "cancel"]);
  actions.length = 0;
  assert.equal(send("ArrowDown", 229), true);
  input.dispatchEvent(new Event("compositionstart"));
  for (const key of ["ArrowDown", "ArrowUp", "Enter", "Escape"]) assert.equal(send(key), true);
  input.dispatchEvent(new Event("compositionend"));
  assert.equal(send("Enter"), false);
  assert.deepEqual(actions, []);
  detach();
});

test("project picker requires live IDs for cached names, preserves empty projects and skips archives", () => {
  const projects = new Map();
  const add = (key, extras = {}) => projects.set(key, { key, label: "same", sessionIds: [], cacheOnly: true, ...extras });
  add("visible", { cacheOnly: false });
  add("obsolete");
  add("remote-workspace:dev-lab:", {cacheOnly:false, sessionIds:["t1"]});
  add("real", {label:"未归类",cacheOnly:false});
  add("empty");
  add("archived");
  add("archivedRow", { cacheOnly: false, rowEl: { matches: () => true } });
  add("fallback", { isRemoteFallback: true, label: "未归类", hostName: "old" });
  const catalog = new Map([
    ["empty", { title: "renamed" }],
    ["archived", { title: "same", archived: true }],
    ["fallback", { title: "host", remote: { displayName: "new" } }],
  ]);
  assert.deepEqual(pickerProjects(projects).map((p) => p.key), ["visible", "real"]);
  const visible = pickerProjects(projects, catalog);
  assert.deepEqual(visible.map((p) => p.key), ["visible", "real", "empty"]);
  assert.deepEqual(visible.map((p) => p.label), ["same", "未归类", "renamed"]);
  assert.deepEqual(projects.get("remote-workspace:dev-lab:").sessionIds, ["t1"]);
  assert.equal(projects.get("fallback").hostName, "old");
});

test("project snapshot uses one same-origin stream and fails closed on cancellation or a bad baseline", async () => {
  const base = "https://example.org/codex/";
  const original = { window: globalThis.window, WebSocket: globalThis.WebSocket };
  const sockets = [];
  globalThis.window = { location: new URL(base), setTimeout, clearTimeout };
  globalThis.WebSocket = class {
    constructor(url) {
      assert.equal(url.href, "wss://example.org/codex/api/remote.mux");
      sockets.push(this);
      queueMicrotask(() => this.onopen?.());
    }
    send(data) {
      this.frame = JSON.parse(data);
      assert.equal(this.frame.endpoint, "workspace/follow");
      assert.equal(this.frame.type, "open");
    }
    baseline(items, streamId = this.frame.streamId) {
      this.onmessage({ data: JSON.stringify({ type: "item", streamId, value: { type: "baseline", value: { items } } }) });
    }
    close() { this.closed = true; }
  };
  try {
    const controller = new AbortController();
    const request = () => readProjectCatalog(controller.signal, base);
    await assert.rejects(readProjectCatalog(controller.signal, "https://other.test/"), /origin/);
    assert.equal(sockets.length, 0);
    const ready = request();
    await Promise.resolve();
    sockets[0].baseline([], "another-stream");
    sockets[0].baseline([{ workspaceId: "codex-project:a", title: "first" }]);
    assert.equal((await ready).get("codex-project:a").title, "first");
    for (const items of [[], [{ title: "missing ID" }], [{ workspaceId: "remote-workspace:bad", title: "bad" }]]) {
      const invalid = request();
      await Promise.resolve();
      sockets.at(-1).baseline(items);
      await assert.rejects(invalid, /workspace list/);
    }
    const disconnected = request();
    sockets.at(-1).onclose();
    await assert.rejects(disconnected, /unavailable/);
    const pending = request();
    controller.abort();
    await assert.rejects(pending, { name: "AbortError" });
    await assert.rejects(request(), { name: "AbortError" });
    assert.ok(sockets.every((socket) => socket.closed));
  } finally {
    Object.assign(globalThis, original);
  }
});

test("thread picker respects project membership, fallback buckets, archives and blank sessions", () => {
  const { UNGROUPED_PROJECT_KEY } = sidebarMod;
  const index = {
    tree: {nodes: {}},
    projects: new Map([
      ["a", { sessionIds: ["b", "gone", "draft", "a", "archived", "pending", "hidden", "restorable"] }],
      ["remote", { sessionIds: ["fallback", "a"], isRemoteFallback: true }],
    ]),
    sessions: new Map([
      ["a", { id: "a", projectKey: "a" }],
      ["b", { id: "b", projectKey: "a" }],
      ["draft", { id: "draft", projectKey: "a", isBlank: true }],
      ["archived", { id: "archived", projectKey: "a" }],
      ["pending", { id: "pending", projectKey: "a" }],
      ["hidden", { id: "hidden", projectKey: "a", rowEl: { matches: () => true } }],
      ["restorable", { id: "restorable", projectKey: "a", rowEl: {
        matches: () => false, getAttribute: () => "已归档的对话无法打开",
      } }],
      ["fallback", { id: "fallback", projectKey: "remote" }],
      ["other", { id: "other", projectKey: UNGROUPED_PROJECT_KEY }],
    ]),
    isArchived: (id) => id === "archived",
    isPendingArchive: (id) => id === "pending",
  };
  const ids = (key) => pickerSessions(index, key).map((s) => s.id);
  assert.deepEqual(ids("a"), ["b", "a"]);
  index.projects.get("a").sessionIds.push("fallback", "other");
  index.tree = { nodes: { a: { updatedAtMs: 20 } } };
  index.sessions.get("a").updatedAtMs = 5;
  index.sessions.get("b").updatedAtMs = 10;
  assert.deepEqual(ids("a"), ["a", "b"]);
  index.tree.nodes = {};
  delete index.sessions.get("a").updatedAtMs;
  delete index.sessions.get("b").updatedAtMs;
  assert.deepEqual(ids("missing"), []);
  assert.deepEqual(ids("remote"), ["fallback"]);
  assert.deepEqual(ids(UNGROUPED_PROJECT_KEY), ["other"]);
  assert.deepEqual(ids(), ["a", "b", "fallback", "other"]);
});

test("picker adds confirmed workspace members missing from the tree and orders by last prompt", () => {
  const index = {
    projects: new Map([["project",{sessionIds:["old","moved","cached"]}]]),
    sessions: new Map(["old","moved","cached"].map(id=>[id,{id,projectKey:"project",cacheOnly:id==="cached"}])),
    tree: {nodes:{old:{updatedAtMs:100}}}, isArchived:()=>false, isPendingArchive:()=>false,
  };
  const snapshot = {
    members:new Set(["old","new","cached"]), excluded:new Set(["moved"]),
    rows:new Map([["new",{updatedAt:50,projections:{values:{title:"Latest",sessionListMetadata:{lastPromptAt:150}}}}],
      ["foreign",{updatedAt:500}],["moved",{updatedAt:1000}]])
  };
  const rows = projectPickerRows(index,"project",snapshot);
  assert.deepEqual(rows.map(r=>r.id),["new","old"]);
  assert.equal(rows[0].title,"Latest");
  assert.equal(rows[0].projectKey,"project");
});

test("cache-only picker candidates need positive confirmation, even for a later remote page", async (t) => {
  const confirmCachedSessions = async (ids,signal,base) => {
    const snapshot = {rows:new Map(),excluded:new Set()};
    await loadPickerSessions(ids,snapshot,signal,()=>{},base);
    return snapshot.rows.keys();
  };
  const request = t.mock.method(globalThis, "fetch", async (url, init) => {
    assert.equal(url.href, "https://example.org/codex/api/session/list");
    assert.equal(init.mode, "same-origin");
    const { method, payload } = JSON.parse(init.body);
    assert.equal(method, "session/list");
    const { includeArchived, cursor } = payload.args._request;
    assert.equal(includeArchived, false);
    const value = cursor ? {
      items: [{ sessionId: "web-remote:live" }, { sessionId: "restored", archived: true }],
      nextCursor: "next",
    } : {
      items: [{ sessionId: "live" }, { sessionId: "archived" }, { sessionId: "draft", blank: true }],
      archivedSessionIds: ["archived"],
      nextCursor: "next",
    };
    return Response.json({ result: { ok: true, value } });
  });
  const abort = new AbortController();
  const ids = ["live", "stale", "draft", "archived", "restored", "web-remote:live"];
  const base = "https://example.org/codex/";
  assert.deepEqual([...await confirmCachedSessions(ids, abort.signal, base)], ["live", "web-remote:live"]);
  assert.equal(request.mock.callCount(), 2, "stop on a repeated cursor");
  await confirmCachedSessions(["live"], abort.signal, base);
  assert.equal(request.mock.callCount(), 2, "reuse the recent first page without revisiting later pages");
  abort.abort();
  await confirmCachedSessions(ids, abort.signal, base);
  assert.equal(request.mock.callCount(), 2, "a closed picker should not start a request");
});

test("an old live tree cannot undo a pending archive, and an explicit restore reappears", () => {
  const index = new sidebarMod.SidebarIndex();
  const scan = (archived) => {
    index.updateTree({ nodes: { thread: { archived, title: "example" } }, parents: {}, handoffs: {} });
    index.scan({ querySelector: () => null }, null);
    return pickerSessions(index).map((s) => s.id);
  };
  assert.deepEqual(scan(false), ["thread"]);
  index.markArchived("thread");
  assert.deepEqual(scan(false), []);
  assert.deepEqual(scan(true), []);
  assert.deepEqual(scan(false), ["thread"]);
});

test("buildOrderedTabEntries groups tabs into Pinned | Newest Unread | Running | Viewed segments", () => {
  const items = [
    { key: "read-old", isPinned: false, pinIndex: -1, status: "", activityAtMs: 100, originalIndex: 0, data: "read-old" },
    { key: "run-sub", isPinned: false, pinIndex: -1, status: "awaiting-subs", activityAtMs: 300, originalIndex: 1, data: "run-sub" },
    { key: "done-older", isPinned: false, pinIndex: -1, status: "done", activityAtMs: 200, originalIndex: 2, data: "done-older" },
    { key: "pin-2", isPinned: true, pinIndex: 1, status: "", activityAtMs: 50, originalIndex: 3, data: "pin-2" },
    { key: "run-wait", isPinned: false, pinIndex: -1, status: "waiting", activityAtMs: 250, originalIndex: 4, data: "run-wait" },
    { key: "done-newest", isPinned: false, pinIndex: -1, status: "done", activityAtMs: 500, originalIndex: 5, data: "done-newest" },
    { key: "pin-1", isPinned: true, pinIndex: 0, status: "running", activityAtMs: 400, originalIndex: 6, data: "pin-1" },
    { key: "read-new", isPinned: false, pinIndex: -1, status: "", activityAtMs: 350, originalIndex: 7, data: "read-new" },
    { key: "run-main", isPinned: false, pinIndex: -1, status: "running", activityAtMs: 450, originalIndex: 8, data: "run-main" },
  ];

  // Unsorted: pinned first by pinIndex, divider, then unpinned in original order
  const unsorted = tabSortingMod.buildOrderedTabEntries(items, false);
  assert.deepEqual(
    unsorted.map((e) => (e.kind === "divider" ? `|${e.variant}|` : e.item.key)),
    ["pin-1", "pin-2", "|pinned|", "read-old", "run-sub", "done-older", "run-wait", "done-newest", "read-new", "run-main"],
  );

  // Segmented: Pinned | pinned-divider | Newest Done -> Older Done | seg-gap(running) | Waiting -> Running -> Awaiting-Subs | seg-gap(read) | Viewed
  const segmented = tabSortingMod.buildOrderedTabEntries(items, true);
  assert.deepEqual(
    segmented.map((e) => (e.kind === "divider" ? `|${e.variant}:${e.beforeSegment}|` : `${e.segment}:${e.item.key}`)),
    [
      "pinned:pin-1",
      "pinned:pin-2",
      "|pinned:unread|",
      "unread:done-newest",
      "unread:done-older",
      "|segment:running|",
      "running:run-wait",
      "running:run-main",
      "running:run-sub",
      "|segment:read|",
      "read:read-new",
      "read:read-old",
    ],
  );
});

test("a sort window keeps segment gaps and sibling order stable while live data and pins change", () => {
  const frame = new tabSortingMod.TabOrderSnapshot();
  const tabs = ["a", "b"].map((key, i) => ({
    key, originalIndex: i, isPinned: false, pinIndex: -1, status: "running", activityAtMs: 10 - i, data: key,
  }));
  const order = (snapshot, items) => snapshot.order("projects", items, true)
    .map((e) => e.kind === "divider" ? e.variant : [e.item.key, e.item.status, e.item.data]);
  const initial = order(frame, tabs);
  tabs[1] = { ...tabs[1], activityAtMs: 30, data: "live", status: "done" };
  assert.deepEqual(order(frame, tabs), [initial[0], ["b", "done", "live"]]);
  assert.deepEqual(order(new tabSortingMod.TabOrderSnapshot(), tabs),
    [["b", "done", "live"], "segment", initial[0]]);
  tabs[1] = { ...tabs[1], isPinned: true, pinIndex: 0 };
  assert.deepEqual(order(frame, tabs), [["b", "done", "live"], "pinned", initial[0]]);
  assert.deepEqual(order(frame, tabs.slice(0, 1)), [initial[0]]);

  const tree = { parents: { a: "root", b: "root" }, nodes: { a: { updatedAtMs: 2 }, b: { updatedAtMs: 1 } } };
  const children = (snapshot) => subthreadsMod.buildThreadRelations(tree, snapshot.childActivity)
    .descendantsOf("root").map((d) => d.id);
  assert.deepEqual(children(frame), ["a", "b"]);
  tree.nodes.b.updatedAtMs = 3;
  assert.deepEqual(children(frame), ["a", "b"]);
  assert.deepEqual(children(new tabSortingMod.TabOrderSnapshot()), ["b", "a"]);
});

test("pruneThreadsFromWorkspaceState evicts archived tabs, repairs active thread, and drops emptied projects", () => {
  let state = splitMod.createInitialWorkspaceState();
  state = splitMod.openThreadInPane(state, "pane-1", { projectKey: "proj-a", threadId: "a-1" });
  state = splitMod.openThreadInPane(state, "pane-1", { projectKey: "proj-a", threadId: "a-2" });
  state = splitMod.openThreadInPane(state, "pane-1", { projectKey: "proj-b", threadId: "b-1" });
  state = splitMod.openThreadInPane(state, "pane-1", { projectKey: "proj-a", threadId: "a-2" });

  // No-op returns identical reference
  assert.equal(splitMod.pruneThreadsFromWorkspaceState(state, () => false), state);

  // Archiving active thread a-2 repairs proj-a to a-1
  const step1 = splitMod.pruneThreadsFromWorkspaceState(state, (id) => id === "a-2");
  const leaf1 = splitMod.findLeaf(step1.root, "pane-1");
  assert.equal(leaf1.activeProjectKey, "proj-a");
  assert.equal(splitMod.getActiveThreadOfLeaf(leaf1), "a-1");
  assert.deepEqual(leaf1.projects.find((p) => p.projectKey === "proj-a")?.threadIds, ["a-1"]);

  // Archiving proj-a's last thread a-1 drops proj-a tab and shifts focus cleanly to proj-b / b-1
  const step2 = splitMod.pruneThreadsFromWorkspaceState(step1, (id) => id === "a-1");
  const leaf2 = splitMod.findLeaf(step2.root, "pane-1");
  assert.deepEqual(
    leaf2.projects.map((p) => p.projectKey),
    ["proj-b"],
  );
  assert.equal(leaf2.activeProjectKey, "proj-b");
  assert.equal(splitMod.getActiveThreadOfLeaf(leaf2), "b-1");

  // Archiving the very last thread in the pane leaves projects empty rather than stale archived tabs
  const step3 = splitMod.pruneThreadsFromWorkspaceState(step2, (id) => id === "b-1");
  const leaf3 = splitMod.findLeaf(step3.root, "pane-1");
  assert.deepEqual(leaf3.projects, []);
  assert.equal(leaf3.activeProjectKey, undefined);
});

test("project chat reveals filtered workspace by key and restores collapsed sidebar and filter", async () => {
  const { startNativeProjectChat } = await importTs("src/web/project-chat.ts");
  let collapsed = true;
  let filter = "remote";
  const clicks = [];
  const tabs = ["all", "local", "remote"].map((key) => ({
    dataset: { remuHostKey: key },
    get ariaSelected() { return String(filter === key); },
    click() { filter = key; },
  }));
  const row = (key) => ({
    getAttribute: () => "workspace:" + key,
    querySelector: () => ({
      querySelector: () => ({ matches: () => false, click: () => clicks.push(key) }),
    }),
  });
  const doc = {
    querySelectorAll: () => collapsed ? [] : tabs,
    querySelector(selector) {
      if (selector.includes("Open sidebar")) return { click() { collapsed = false; } };
      if (selector.includes("Collapse sidebar")) return { click() { collapsed = true; } };
      if (selector.includes("data-row-key")) return collapsed ? null : row("other");
      return { querySelectorAll: () => !collapsed && filter === "local"
        ? [row("other"), row("codex-project:target")] : [] };
    },
  };
  const signal = new AbortController().signal;
  assert.equal(await startNativeProjectChat(doc, "codex-project:target", undefined, signal), true);
  assert.deepEqual(clicks, ["codex-project:target"]);
  assert.equal(filter, "remote");
  assert.equal(collapsed, true);
});

test("retired controls do not survive imports and legacy icons still resolve", () => {
  const old = {iconPackStyle:"studio3d",autoSuggestProjectIcons:false,enableTwoLevelTabs:false,showStickersOnTabs:false,stabilizeControls:false};
  const clean = settingsMod.serializeSettings(settingsMod.normalizeSettings(old));
  for (const key of Object.keys(old)) assert.ok(!(key in clean));
  assert.equal(iconsMod.TASK_ICONS.filter(icon=>!icon.id.startsWith("line-")).length,48);
});
