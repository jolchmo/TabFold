export interface SessionSummary {
  sessionId: string;
  updatedAt?: number;
  blank?: boolean;
  archived?: boolean;
  running?: boolean;
  agentAvailable?: boolean;
  projections?: {
    values?: {
      title?: string;
      threadTreeParent?: string;
      sessionListMetadata?: { blank?: boolean; lastPromptAt?: number };
      remoteHost?: { state?: string };
      harnessIdentity?: { id?: string };
    };
  };
}

export function sessionActivityMs(row: SessionSummary | undefined, fallback = 0): number {
  return Math.max(row?.updatedAt ?? 0, row?.projections?.values?.sessionListMetadata?.lastPromptAt ?? 0, fallback);
}

export function sessionHarnessId(row: SessionSummary): string | undefined {
  const id = row.projections?.values?.harnessIdentity?.id;
  return typeof id === "string" ? id.trim() || undefined : undefined;
}

interface SessionPage {
  items: SessionSummary[];
  archivedSessionIds?: string[];
  nextCursor?: string | null;
}

async function fetchPage(
  baseUrl: string,
  includeArchived: boolean,
  cursor: string | undefined,
  signal: AbortSignal,
): Promise<SessionPage> {
  const response = await fetch(new URL("./api/session/list", baseUrl), {
    method: "POST",
    mode: "same-origin",
    credentials: "same-origin",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      type: "client-request",
      rpcId: crypto.randomUUID?.() ?? "remu-sessions-" + Date.now(),
      method: "session/list",
      payload: { args: { _request: { includeArchived, cursor } } },
    }),
    signal,
  });
  if (!response.ok) throw new Error("Session list unavailable");
  const { result } = await response.json();
  const page = result?.value;
  if (!result?.ok || !Array.isArray(page?.items)) throw new Error("Invalid session list");
  return page;
}

// Only share reads in this document. Cursors belong to one traversal and
// archived history must never satisfy a live catalog request.
interface Flight {
  controller: AbortController;
  result: Promise<SessionPage>;
  readers: number;
}
const flights = new Map<string, Flight>();
let latest: { url: string; page: SessionPage; expires: number } | undefined;
export function invalidateSessionPages() {
  latest = undefined;
  // Readers that were already waiting can finish, but won't repopulate the cache.
  flights.clear();
}

function firstPage(baseUrl: string, signal: AbortSignal, reuse: boolean): Promise<SessionPage> {
  const url = new URL("./api/session/list", baseUrl).href;
  if (reuse && latest?.url === url && performance.now() < latest.expires && !flights.has(url))
    return Promise.resolve(latest.page);
  let flight = flights.get(url);
  if (!flight) {
    const controller = new AbortController();
    const entry: Flight = {
      controller,
      readers: 0,
      result: fetchPage(baseUrl, false, undefined, controller.signal)
        .then((page) => {
          if (flights.get(url) === entry) latest = { url, page, expires: performance.now() + 1500 };
          return page;
        })
        .finally(() => {
          if (flights.get(url) === entry) flights.delete(url);
        }),
    };
    flights.set(url, entry);
    flight = entry;
  }
  const current = flight;
  current.readers++;
  return new Promise<SessionPage>((resolve, reject) => {
    const cancel = () => {
      if (--current.readers === 0) {
        if (flights.get(url) === current) flights.delete(url);
        current.controller.abort();
      }
      reject(signal.reason);
    };
    signal.addEventListener("abort", cancel, { once: true });
    current.result.then(resolve, reject).finally(() => signal.removeEventListener("abort", cancel));
    if (signal.aborted) cancel();
  });
}

export async function* sessionPages(
  includeArchived: boolean,
  signal: AbortSignal,
  baseUrl: string,
  reuseRecent = false,
): AsyncGenerator<SessionPage> {
  const seen = new Set<string>();
  let cursor: string | undefined;
  while (!signal.aborted) {
    const page =
      !includeArchived && cursor === undefined
        ? await firstPage(baseUrl, signal, reuseRecent)
        : await fetchPage(baseUrl, includeArchived, cursor, signal);
    if (signal.aborted) return;
    yield page;
    cursor = page.nextCursor ?? undefined;
    if (!cursor) break;
    if (typeof cursor !== "string" || seen.has(cursor)) {
      if (includeArchived) throw new Error("Incomplete archive list");
      break;
    }
    seen.add(cursor);
  }
}
