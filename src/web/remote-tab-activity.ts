import { invalidateSessionPages, sessionHarnessId, sessionPages, type SessionSummary } from "./session-list.js";
import type { RemoteWorkspaceMembership } from "./sidebar-index.js";

export function isRemoteTab(id: string): boolean {
  return id.startsWith("web-remote:") || id.startsWith("remote-control:");
}

type RemoteState = "running" | "done";

/**
 * The extension thread tree and backend activity can be local-only. Read the web
 * session catalog for open remote tabs and listen for changes without opening a
 * conversation. Keep host-qualified IDs intact, even across different peers.
 */
export class RemoteTabActivity {
  private ids = new Set<string>();
  private localLookups = new Set<string>();
  private viewed = new Set<string>();
  private readonly states = new Map<string, RemoteState>();
  // Only cache positive identities. Empty projections are common during restore.
  private readonly harnesses = new Map<string, string>();
  private retryMs = 1500;
  private socket?: WebSocket;
  private ready = false;
  private missedSnapshots = 0;
  private timer?: number;
  private request?: { controller: AbortController; pending: Set<string>; newerStatus: Set<string>; timeout: number };

  constructor(
    private readonly changed: () => void,
    private readonly onWorkspaces: (items: RemoteWorkspaceMembership[], open: ReadonlySet<string>, archived: ReadonlySet<string>) => void,
  ) {}

  status(id: string): RemoteState | undefined {
    return this.states.get(id);
  }

  harnessId(id: string): string | undefined {
    return this.harnesses.get(id);
  }

  sync(ids: Set<string>, viewed: Set<string>, localLookups = new Set<string>()): void {
    const added = [...ids].some((id) => !this.ids.has(id));
    const stoppedWatching = this.ids.size > 0 && !ids.size;
    this.ids = ids;
    this.viewed = viewed;
    for (const [id, state] of this.states) {
      if (!ids.has(id) || (state === "done" && viewed.has(id))) this.states.delete(id);
    }
    for (const id of this.harnesses.keys()) {
      if (!ids.has(id) && !localLookups.has(id)) this.harnesses.delete(id);
    }
    if ((!ids.size && !localLookups.size) || document.hidden) {
      this.pause();
      return;
    }
    if (stoppedWatching) this.pause();
    // Lookups share one snapshot and never require their own stream.
    const lookup = [...localLookups].some((id) => !this.localLookups.has(id) && !this.harnesses.has(id));
    this.localLookups = localLookups;
    if (lookup) this.retryMs = 1500;
    const unresolved = [...localLookups].some(id => !this.harnesses.has(id));
    if (!ids.size && !unresolved) {
      window.clearTimeout(this.timer);
      this.timer = undefined;
    } else if (added || lookup || (this.timer === undefined && !this.request)) this.schedule(0);
  }

  pause(): void {
    this.localLookups = new Set();
    this.cancelRequest();
    window.clearTimeout(this.timer);
    this.timer = undefined;
    this.ready = false;
    const socket = this.socket;
    this.socket = undefined;
    socket?.close();
  }

  private cancelRequest(): void {
    if (!this.request) return;
    window.clearTimeout(this.request.timeout);
    this.request.controller.abort();
    this.request = undefined;
  }

  private schedule(delay: number): void {
    window.clearTimeout(this.timer);
    this.timer = window.setTimeout(() => {
      this.timer = undefined;
      void this.refresh();
    }, delay);
  }

  private apply(row: SessionSummary, newerStatus = false): boolean {
    const id = row.sessionId;
    if (!this.ids.has(id) && !this.localLookups.has(id)) return false;
    const previousHarness = this.harnesses.get(id);
    const harnessId = sessionHarnessId(row);
    if (row.blank || row.archived) {
      if (!newerStatus) this.harnesses.delete(id);
    } else if (harnessId) {
      this.harnesses.set(id, harnessId);
    }
    const iconChanged = this.harnesses.get(id) !== previousHarness;
    if (newerStatus || !this.ids.has(id)) return iconChanged;
    const previous = this.states.get(id);
    const host = row.projections?.values?.remoteHost;
    if (row.blank || row.archived || row.agentAvailable === false || (host?.state && host.state !== "connected")) {
      // Losing the connection is not evidence that the task finished.
      this.states.delete(id);
    } else if (row.running === true) {
      this.states.set(id, "running");
    } else if (row.running === false && previous === "running") {
      if (this.viewed.has(id)) this.states.delete(id);
      else this.states.set(id, "done");
    }
    return iconChanged || this.states.get(id) !== previous;
  }

  private async refresh(): Promise<void> {
    if ((!this.ids.size && !this.localLookups.size) || document.hidden) return;
    this.cancelRequest();
    const controller = new AbortController();
    const local = [...this.localLookups].filter((id) => !this.harnesses.has(id));
    const pending = new Set([...this.ids, ...local]);
    const newerStatus = new Set<string>();
    const timeout = window.setTimeout(() => controller.abort(), 8000);
    this.request = { controller, pending, newerStatus, timeout };
    if (this.ids.size && !this.socket) this.connect();
    let changed = false;
    let success = false;
    try {
      for await (const page of sessionPages(false, controller.signal, document.baseURI)) {
        if (controller.signal.aborted) return;
        for (const id of page.archivedSessionIds ?? []) {
          if (pending.delete(id) && this.apply({ sessionId: id, archived: true }, newerStatus.has(id))) changed = true;
        }
        for (const row of page.items) {
          if (pending.delete(row.sessionId) && this.apply(row, newerStatus.has(row.sessionId))) changed = true;
        }
        if (!pending.size) break;
      }
      controller.signal.throwIfAborted();
      // A missing tab can be offline or archived. Don't turn it into an unread reply.
      for (const id of pending) if (!newerStatus.has(id) && this.states.delete(id)) changed = true;
      success = true;
    } catch {
      // Keep the last known states on a transient failure. Native row status still works.
    } finally {
      window.clearTimeout(timeout);
      if (this.request?.controller === controller) {
        this.request = undefined;
        if (success || this.ready) this.missedSnapshots = 0;
        else if (++this.missedSnapshots >= 2) {
          // Avoid a permanent running light when both sources remain unavailable.
          for (const id of pending) {
            if (!newerStatus.has(id) && this.states.get(id) === "running") {
              this.states.delete(id);
              changed = true;
            }
          }
        }
        if (this.timer === undefined) {
          const missing = [...this.localLookups].some(id => !this.harnesses.has(id));
          const poll = this.ids.size ? (success && this.ready ? 60000 : 8000) : Infinity;
          if (missing || this.ids.size) this.schedule(missing ? Math.min(this.retryMs, poll) : poll);
          this.retryMs = missing ? Math.min(60000, this.retryMs * 2) : 1500;
        }
        if (changed) this.changed();
      }
    }
  }

  private connect(): void {
    try {
      const url = new URL("./api/remote.mux", document.baseURI);
      if (url.origin !== window.location.origin || !["http:", "https:"].includes(url.protocol)) return;
      url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
      const streamId = crypto.randomUUID?.() ?? "remu-status-" + Date.now();
      const workspaceStream = streamId + "-workspaces";
      let archived = new Set<string>();
      const socket = new WebSocket(url);
      this.socket = socket;
      socket.onopen = () => {
        if (this.socket !== socket) return;
        socket.send(JSON.stringify({ type: "open", streamId, endpoint: "$events", payload: { args: {} } }));
        socket.send(JSON.stringify({ type: "open", streamId: workspaceStream, endpoint: "workspace/follow", payload: { args: {} } }));
      };
      socket.onclose = () => {
        if (this.socket !== socket) return;
        this.socket = undefined;
        this.ready = false;
        this.schedule(5000);
      };
      socket.onerror = () => socket.close();
      socket.onmessage = ({ data }) => {
        if (this.socket !== socket) return;
        let frame;
        try { frame = JSON.parse(data); } catch { return; }
        if (frame?.streamId === workspaceStream && frame.type === "item") {
          const event = frame.value;
          if (event?.type === "baseline" && Array.isArray(event.value?.items)) {
            archived = new Set(Array.isArray(event.value.archivedSessionIds) ? event.value.archivedSessionIds : []);
            this.onWorkspaces(event.value.items, this.ids, archived);
          } else if (event?.type === "archived" && Array.isArray(event.archivedSessionIds)) {
            archived = new Set(event.archivedSessionIds);
          } else if (event?.type === "upsert" && event.workspace?.remote) {
            this.onWorkspaces([event.workspace], this.ids, archived);
          }
          return;
        }
        if (frame?.streamId !== streamId) return;
        if (frame.type === "error" || frame.type === "end") {
          socket.close();
          return;
        }
        const event = frame.value;
        if (frame.type !== "item" || !event) return;
        if (event.type === "ready" && !this.ready) {
          this.ready = true;
          if (!this.request) this.schedule(0);
          return;
        }
        // Passive subscriber: never answer host requests or handle unrelated events.
        if (event.type !== "emit" || !Array.isArray(event.args)) return;
        const [first, running] = event.args;
        let row: SessionSummary;
        if (event.event === "api-session/added" && first) row = first;
        else if (event.event === "api-session/status" && typeof running === "boolean") row = { sessionId: first, running };
        else if (event.event === "api-session/removed") row = { sessionId: first, archived: true };
        else return;
        invalidateSessionPages();
        if (!this.ids.has(row.sessionId)) return;
        // A partial event supersedes the running flag but still needs the snapshot's identity.
        if (row.archived || row.blank || sessionHarnessId(row)) this.request?.pending.delete(row.sessionId);
        else this.request?.newerStatus.add(row.sessionId);
        if (this.apply(row)) this.changed();
      };
    } catch {
      // Older hosts can still supply snapshots when the event stream is unavailable.
    }
  }
}
