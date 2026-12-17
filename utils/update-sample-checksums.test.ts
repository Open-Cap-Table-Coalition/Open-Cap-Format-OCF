import { afterEach, beforeEach, expect, it } from "@jest/globals";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

let root: string;
const run = (...args: string[]) =>
  spawnSync(
    process.execPath,
    ["utils/update-sample-checksums.mjs", "--root", root, ...args],
    { encoding: "utf8" }
  );
const manifest = (folder: string) => join(root, folder, "Manifest.ocf.json");
const listed = (md5: string) =>
  JSON.stringify({
    stock_plans_files: [{ filepath: "./StockPlans.ocf.json", md5 }],
  });
const checksum = (text: string) => createHash("md5").update(text).digest("hex");

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "ocf-sample-checksums-"));
});
afterEach(() => rm(root, { recursive: true }));

async function sample(folder: string, text?: string) {
  await mkdir(join(root, folder), { recursive: true });
  await writeFile(manifest(folder), listed(""));
  if (text) await writeFile(join(root, folder, "StockPlans.ocf.json"), text);
}

it("updates all sample packages, reports missing files and is idempotent", async () => {
  const packages = ["docs/a tutorial/samples", "samples"];
  for (const folder of packages) await sample(folder, folder);
  await sample("docs/broken");
  const { status, stdout, stderr } = run();
  expect(status).toBe(1);
  expect(stdout.trim().split(/\r?\n/)).toEqual(
    packages.map(
      (folder) => folder + "/Manifest.ocf.json: updated ./StockPlans.ocf.json"
    )
  );
  expect(stderr).toMatch(
    /^docs\/broken: ENOENT: .*StockPlans\.ocf\.json'\r?\n$/
  );
  for (const folder of packages)
    expect(await readFile(manifest(folder), "utf8")).toBe(
      listed(checksum(folder))
    );

  await rm(join(root, "docs/broken"), { recursive: true });
  expect(run()).toMatchObject({ status: 0, stdout: "", stderr: "" });
});

it("hashes staged LF bytes even if the working copy uses CRLF", async () => {
  const git = (...args: string[]) =>
    execFileSync("git", args, { cwd: root, stdio: "pipe" });
  git("init", "-q");
  await writeFile(join(root, ".gitattributes"), "*.ocf.json text eol=lf\n");
  await sample("samples", "{}\n");
  git("add", ".");
  await writeFile(join(root, "samples/StockPlans.ocf.json"), "{}\r\n");
  expect(run("--staged")).toMatchObject({
    status: 0,
    stderr: "",
    stdout: "samples/Manifest.ocf.json: updated ./StockPlans.ocf.json\n",
  });
  expect(await readFile(manifest("samples"), "utf8")).toBe(
    listed(checksum("{}\n"))
  );
});
