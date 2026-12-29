import { sessionActivityMs, sessionPages, type SessionSummary } from "./session-list.js";
import { attachImeInputKeys } from "./ime-guard.js";
import { UNGROUPED_PROJECT_KEY, archivedRow, type IndexedSession, type SidebarIndex } from "./sidebar-index.js";

interface PickerLabel {
  label: string;
  meta?: string;
  alias?: string;
}

interface PickerItem extends PickerLabel {
  key: string;
  select: () => void;
}

export function pickerSessions(
  index: Pick<SidebarIndex, "projects" | "sessions" | "isArchived" | "isPendingArchive" | "tree">,
  projectKey?: string,
  sort = true,
): IndexedSession[] {
  const updated = (s: IndexedSession) => index.tree.nodes[s.id]?.updatedAtMs ?? s.updatedAtMs ?? 0;
  const scoped = projectKey && projectKey !== UNGROUPED_PROJECT_KEY;
  const candidates = scoped
    ? (index.projects.get(projectKey)?.sessionIds ?? []).map((id) => index.sessions.get(id))
    : [...index.sessions.values()];
  const filtered = candidates
    .filter((s): s is IndexedSession =>
      Boolean(
        s &&
          !s.isBlank &&
          !index.isArchived(s.id) &&
          !index.isPendingArchive(s.id) &&
          !archivedRow(s.rowEl) &&
          (!projectKey || (s.projectKey || UNGROUPED_PROJECT_KEY) === projectKey),
      ),
    );
  return sort ? filtered.sort((a, b) => updated(b) - updated(a)) : filtered;
}

export interface PickerSnapshot {
  members?: Set<string>;
  excluded: Set<string>;
  rows: Map<string, SessionSummary>;
}

export function projectPickerRows(
  index: Parameters<typeof pickerSessions>[0],
  projectKey: string,
  snapshot: PickerSnapshot,
): IndexedSession[] {
  const { members, excluded, rows } = snapshot;
  const candidates = new Map(pickerSessions(index, projectKey, false).map((s) => [s.id, s]));
  // A collapsed workspace can have recent conversations missing from both DOM and tree.
  for (const id of members ?? []) {
    if (candidates.has(id) || !rows.has(id) || index.isArchived(id) || index.isPendingArchive(id)) continue;
    const existing = index.sessions.get(id);
    if (existing && (existing.projectKey !== projectKey || existing.isBlank || archivedRow(existing.rowEl)))
      continue;
    candidates.set(
      id,
      existing ?? { id, projectKey, title: "", status: "", isRemote: /^(web-remote|remote-control):/.test(id) },
    );
  }
  const result: IndexedSession[] = [];
  for (const session of candidates.values()) {
    const id = session.id;
    const row = rows.get(id);
    if (excluded.has(id) || (session.cacheOnly && !row)) continue;
    result.push({
      ...session,
      title: row?.projections?.values?.title || session.title,
      updatedAtMs: sessionActivityMs(row, index.tree.nodes[id]?.updatedAtMs ?? session.updatedAtMs),
    });
  }
  return result.sort((a, b) => (b.updatedAtMs ?? 0) - (a.updatedAtMs ?? 0));
}

// Publish each page so one offline host cannot delay the rest of the menu.
export async function loadPickerSessions(
  ids: readonly string[],
  snapshot: PickerSnapshot,
  signal: AbortSignal,
  refresh: () => void,
  baseUrl = document.baseURI,
): Promise<void> {
  const pending = new Set([...ids, ...(snapshot.members ?? [])]);
  for (const id of snapshot.excluded) pending.delete(id);
  if (!pending.size) return;
  for await (const page of sessionPages(false, signal, baseUrl, true)) {
    if (signal.aborted) return;
    for (const row of page.items) {
      if (!pending.delete(row.sessionId)) continue;
      if (row.archived || (row.projections?.values?.sessionListMetadata?.blank ?? row.blank)) {
        snapshot.excluded.add(row.sessionId);
      } else snapshot.rows.set(row.sessionId, row);
    }
    for (const id of page.archivedSessionIds ?? []) {
      pending.delete(id);
      snapshot.excluded.add(id);
      snapshot.rows.delete(id);
    }
    refresh();
    if (!pending.size) break;
  }
}

export function filterPickerItems<T extends PickerLabel>(items: T[], query: string, initialLimit?: number): T[] {
  const normalize = (text: string) => text.normalize("NFKC").toLowerCase();
  const q = normalize(query).trim();
  // The short default list should never limit which conversations can be found.
  if (!q) return initialLimit === undefined ? items : items.slice(0, initialLimit);
  const words = q.split(/\s+/u);
  return items.filter(({ label, meta, alias }) => {
    const text = normalize([label, meta, alias].join(" "));
    return words.every((word) => text.includes(word));
  });
}

export function createTabPicker(opts: {
  placeholder: string;
  empty: string;
  noMatches: string;
  items: () => PickerItem[];
  pendingMessage?: () => string | undefined;
  initialLimit?: number;
  close: () => void;
  anchor: HTMLElement;
}) {
  const pop = document.createElement("div");
  pop.className = "remu-popover remu-tab-picker";
  pop.setAttribute("role", "dialog");
  pop.setAttribute("aria-label", opts.placeholder);
  const field = document.createElement("div");
  field.className = "remu-tab-search";
  const search = document.createElement("input");
  search.type = "search";
  search.className = "remu-text-input";
  search.placeholder = opts.placeholder;
  search.autocomplete = "off";
  search.spellcheck = false;
  search.setAttribute("role", "combobox");
  search.setAttribute("aria-label", opts.placeholder);
  search.setAttribute("aria-autocomplete", "list");
  search.setAttribute("aria-expanded", "true");
  field.append(search);

  const list = document.createElement("div");
  list.className = "remu-popover-list";
  list.id = "remu-tab-picker-options";
  list.setAttribute("role", "listbox");
  list.setAttribute("aria-label", opts.placeholder);
  search.setAttribute("aria-controls", list.id);
  const empty = document.createElement("div");
  empty.className = "remu-popover-empty";
  empty.setAttribute("role", "status");
  pop.append(field, list, empty);

  let active = -1;
  const highlight = (index: number): void => {
    if (active === index) return;
    list.children[active]?.setAttribute("aria-selected", "false");
    active = index;
    const option = list.children[index];
    if (option) {
      option.setAttribute("aria-selected", "true");
      search.setAttribute("aria-activedescendant", option.id);
    } else {
      search.removeAttribute("aria-activedescendant");
    }
  };

  let navigated = false;
  let shown: PickerItem[] = [];
  const render = (refresh = false): void => {
    const matches = filterPickerItems(opts.items(), search.value, opts.initialLimit);
    const message = matches.length
      ? ""
      : (opts.pendingMessage?.() ?? (search.value.trim() ? opts.noMatches : opts.empty));
    if (
      refresh &&
      message === empty.textContent &&
      matches.length === shown.length &&
      matches.every(
        (item, i) => item.key === shown[i].key && item.label === shown[i].label && item.meta === shown[i].meta,
      )
    )
      return;
    if (!refresh) navigated = false;
    const previousKey = refresh && navigated ? shown[active]?.key : undefined;
    const previousIndex = active;
    const previousScroll = refresh ? list.scrollTop : 0;
    shown = matches;
    highlight(-1);
    list.replaceChildren();
    empty.hidden = matches.length > 0;
    empty.textContent = message;
    matches.forEach((item, i) => {
      const button = document.createElement("button");
      button.type = "button";
      button.tabIndex = -1;
      button.className = "remu-popover-item";
      button.id = list.id + "-" + i;
      button.title = item.label;
      button.setAttribute("role", "option");
      button.setAttribute("aria-selected", "false");
      const label = document.createElement("span");
      label.className = "remu-popover-item-label";
      label.textContent = item.label;
      button.append(label);
      if (item.meta) {
        const meta = document.createElement("span");
        meta.className = "remu-popover-item-meta";
        meta.textContent = item.meta;
        button.append(meta);
      }
      button.addEventListener("pointermove", () => {
        navigated = true;
        highlight(i);
      });
      button.addEventListener("click", () => {
        // A sidebar update can arrive between the last render and pressing Enter.
        const current = opts.items().find((entry) => entry.key === item.key);
        if (!current) {
          render(true);
          return;
        }
        opts.close();
        current.select();
      });
      list.append(button);
    });
    if (matches.length) {
      const kept = matches.findIndex((item) => item.key === previousKey);
      const nearest = previousKey ? Math.min(previousIndex, matches.length - 1) : 0;
      highlight(kept >= 0 ? kept : nearest);
    }
    list.scrollTop = previousScroll;
  };

  search.addEventListener("input", () => render());
  attachImeInputKeys(search, {
    stopPropagation: true,
    onCommit: () => (list.children[active] as HTMLButtonElement | undefined)?.click(),
    onCancel: () => {
      opts.close();
      opts.anchor.focus({ preventScroll: true });
    },
    onStep: (step) => {
      const count = list.childElementCount;
      if (!count) return;
      navigated = true;
      highlight((active + step + count) % count);
      list.children[active].scrollIntoView({ block: "nearest" });
    },
  });
  pop.addEventListener("focusout", (event) => {
    if (event.relatedTarget instanceof Node && !pop.contains(event.relatedTarget)) opts.close();
  });
  render();
  return { pop, search, refresh: () => render(true) };
}
