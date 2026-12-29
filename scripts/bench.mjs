import { build } from "esbuild";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { mkdtemp, readFile, writeFile, rm } from "node:fs/promises";
const root = resolve(process.argv[2] || ".");
const dir = await mkdtemp(join(tmpdir(), "tabfold-bench-"));
function bench(Dock, normalize, projectPickerRows) {
  const data = [];
  const dom = {
    mount(el, pos) {
      const container = document.createElement("div");
      el[pos](container);
      return { container, dispose: () => container.remove() };
    },
  };
  for (const count of [100, 400]) {
    const ids = Array.from({ length: count }, (_, i) => "t" + i);
    const sessions = new Map(
      ids.map((id, i) => [id, { id, title: "Conversation " + i, projectKey: "p", updatedAtMs: (i * 97) % count }]),
    );
    const index = {
      sessions,
      tree: { parents: {}, nodes: {}, handoffs: {} },
      projects: new Map([["p", { sessionIds: ids, label: "Project" }]]),
      isArchived: () => false,
      isPendingArchive: () => false,
    };
    const settings = normalize({ collapsedSidebarStyle: "pill", showDeviceName: false });
    const dock = new Dock(dom, {
      getGroups: () => ({ rooms: [], active: null }),
      agentSpec: () => ({ harnessId: "codex" }),
      threadStatus: (id) => sessions.get(id).status || "",
    });
    const sync = (activeSessionId) => {
      dock.sync({ doc: document, index, settings, locale: "en", isDark: false, activeSessionId });
      void document.body.offsetHeight;
    };
    sync(ids[0]);
    if (document.querySelectorAll(".remu-dock-item").length !== count) throw Error("Missing rows");
    const measure = (fn, n = 25) => {
      const times = [];
      for (let i = 0; i < n + 5; i++) {
        const t = performance.now();
        fn(i);
        if (i >= 5) times.push(performance.now() - t);
      }
      return +(times.reduce((a, b) => a + b, 0) / n).toFixed(3);
    };
    const idle = measure(() => sync(ids[0]));
    const status = measure((i) => {
      sessions.get(ids[2]).status = i % 2 ? "running" : "waiting";
      sync(ids[0]);
    });
    const change = measure((i) => sync(ids[i % 5]));
    const snapshot = { rows: new Map(), excluded: new Set() };
    const picker = measure(() => {
      for (let n = 0; n < 20; n++) projectPickerRows(index, "p", snapshot);
    });
    data.push({ count, idle, status, change, picker20: picker });
    dock.dispose();
  }
  return data;
}
try {
  const { outputFiles } = await build({
    stdin: {
      resolveDir: root,
      contents: `
 import {CollapsedDockController} from './src/web/collapsed-dock.ts';
 import {normalizeSettings} from './src/shared/settings.ts';
 import {projectPickerRows} from './src/web/tab-picker.ts';
 document.body.textContent=JSON.stringify((${bench})(CollapsedDockController,normalizeSettings,projectPickerRows));
 `,
    },
    bundle: true,
    format: "esm",
    write: false,
  });
  const page = join(dir, "bench.html");
  await writeFile(
    page,
    `<!doctype html><meta charset="utf-8"><style>${await readFile(join(root, "src/web/style.css"), "utf8")}</style><body><div data-cx-region="app" data-sidebar-collapsed><aside data-cx-region="sidebar" class="_collapsed_a"></aside></div><script type="module">${outputFiles[0].text}</script>`,
  );
  const html = execFileSync(
    process.env.CHROME_BIN || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    [
      "--headless",
      "--no-first-run",
      "--disable-background-networking",
      "--user-data-dir=" + join(dir, "profile"),
      "--dump-dom",
      pathToFileURL(page).href,
    ],
    { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: 45000, maxBuffer: 8e6 },
  );
  console.log(JSON.parse(html.match(/<body>(\[.*?\])<\/body>/s)[1]));
} finally {
  await rm(dir, { recursive: true, force: true });
}
