import assert from "node:assert/strict";
import test from "node:test";
import { build } from "esbuild";
const { outputFiles } = await build({
  entryPoints: ["src/web/session-list.ts"],
  bundle: true,
  write: false,
  format: "esm",
});
const { sessionPages, invalidateSessionPages } = await import(
  "data:text/javascript;base64," + Buffer.from(outputFiles[0].contents).toString("base64")
);
const page = (id) => Response.json({ result: { ok: true, value: { items: [{ sessionId: id }] } } });
const read = async (signal, reuse = true, archived = false, base = "https://host.invalid/") =>
  (await sessionPages(archived, signal, base, reuse).next()).value.items[0].sessionId;

test("concurrent consumers share one read and cancelling one keeps the other live", async (t) => {
  invalidateSessionPages();
  const a = new AbortController(),
    b = new AbortController();
  const pending = Promise.withResolvers();
  const fetch = t.mock.method(globalThis, "fetch", () => pending.promise);
  const first = read(a.signal),
    second = read(b.signal, false);
  a.abort();
  await assert.rejects(first, { name: "AbortError" });
  assert.equal(fetch.mock.calls[0].arguments[1].signal.aborted, false);
  pending.resolve(page("shared"));
  assert.equal(await second, "shared");
  assert.equal(await read(b.signal), "shared");
  assert.equal(fetch.mock.callCount(), 1);
});

test("a stale response cannot overwrite new activity and history bypasses the live cache", async (t) => {
  invalidateSessionPages();
  const s = new AbortController().signal;
  const pending = Promise.withResolvers();
  let n = 0;
  t.mock.method(globalThis, "fetch", async () => (++n === 1 ? pending.promise : page(String(n))));
  const old = read(s);
  invalidateSessionPages();
  assert.equal(await read(s), "2");
  pending.resolve(page("old"));
  await old;
  assert.equal(await read(s), "2");
  assert.equal(await read(s, true, true), "3");
  assert.equal(await read(s), "2");
  assert.equal(await read(s, false), "4");
  assert.equal(await read(s, true, false, "https://host.invalid/other/"), "5");
});

test("failed reads are retried and short-lived snapshots expire", async (t) => {
  invalidateSessionPages();
  let now = 0,
    n = 0;
  t.mock.method(performance, "now", () => now);
  t.mock.method(globalThis, "fetch", async () =>
    ++n === 1 ? new Response("", { status: 503 }) : page(String(n)),
  );
  const s = new AbortController().signal;
  await assert.rejects(read(s), /unavailable/);
  assert.equal(await read(s), "2");
  now = 1600;
  assert.equal(await read(s), "3");
});
