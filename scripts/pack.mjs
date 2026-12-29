import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rename, rm } from "node:fs/promises";
import path from "node:path";

const manifest = JSON.parse(await readFile("dist/manifest.json", "utf8"));
const entries = [
  "manifest.json",
  manifest.icon,
  ...(manifest.screenshots ?? []),
  manifest.page?.entry,
  manifest.page?.style,
  manifest.web?.entry,
  manifest.web?.style,
  "LICENSE", "LICENSE-marked.txt",

].filter(Boolean);

const release = path.resolve("dist-release");
await mkdir(release, { recursive: true });
const stage = await mkdtemp(path.join(release, ".pack-"));
try {
  const name = "TabFold.zip";
  const archive = path.join(stage, name);
  execFileSync("zip", ["-Xq", archive, ...entries], { cwd: "dist" });
  execFileSync("unzip", ["-tq", archive]);
  await rename(archive, path.join(release, name));
  console.log(`Built dist-release/TabFold.zip (${entries.length} entries)`);
} finally {
  await rm(stage, { recursive: true, force: true });
}
