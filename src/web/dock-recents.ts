import { sessionActivityMs, sessionHarnessId, sessionPages, type SessionSummary } from "./session-list.js";
import type { SidebarIndex } from "./sidebar-index.js";
import { buildThreadRelations } from "./subthreads.js";

export function dockRecents(
  index: Pick<SidebarIndex, "tree" | "sessions" | "isArchived" | "isPendingArchive">,
  rows: readonly SessionSummary[],
  pins: readonly string[],
  activeId?: string,
) {
  const summaries = new Map(rows.map((row) => [row.sessionId, row]));
  const rel = buildThreadRelations(index.tree);
  const activeRoot = activeId && rel.rootOf(activeId);
  const pinned = new Set(pins);
  const result = [];
  // watchTree only contains some sessions. Merge the host's recent rows even
  // when the native sidebar hasn't mounted those conversations yet.
  for (const id of new Set([...summaries.keys(), ...index.sessions.keys()])) {
    if (!id || index.isArchived(id) || index.isPendingArchive(id) || rel.rootOf(id) !== id) continue;
    const row = summaries.get(id);
    const values = row?.projections?.values;
    const session = index.sessions.get(id);
    const node = index.tree.nodes[id];
    if (
      row?.archived ||
      values?.threadTreeParent ||
      (values?.sessionListMetadata?.blank ?? row?.blank ?? session?.isBlank)
    )
      continue;
    const updated = sessionActivityMs(row, node?.updatedAtMs ?? session?.updatedAtMs);
    result.push({
      id,
      updated,
      pinned: pinned.has(id),
      active: id === activeRoot,
      title: values?.title || session?.title || node?.title,
      projectKey: session?.projectKey,
      harnessId: row && sessionHarnessId(row),
    });
  }
  return result.sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updated - a.updated);
}

export async function readDockRecents(signal: AbortSignal, base: string) {
  // The first global page contains the latest entries across workspaces.
  for await (const page of sessionPages(false, signal, base, true)) {
    const rows = new Map(page.items.map((s) => [s.sessionId, s]));
    for (const sessionId of page.archivedSessionIds ?? []) rows.set(sessionId, { sessionId, archived: true });
    return [...rows.values()];
  }
  return [];
}
