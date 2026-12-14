import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

describe("utils/update-sample-checksums.mjs", () => {
  // A copy of two sample packages, each with a file changed, and a package
  // whose manifest lists a file that does not exist.
  let root: string;
  const packages = ["docs/tutorials/options/samples", "samples"];
  const run = () =>
    spawnSync(
      process.execPath,
      ["utils/update-sample-checksums.mjs", "--root", root],
      { encoding: "utf8" }
    );
  const manifest = (folder: string) =>
    readFile(join(root, folder, "Manifest.ocf.json"), "utf8");

  beforeAll(async () => {
    root = await mkdtemp(join(tmpdir(), "ocf-sample-checksums-"));
    for (const folder of packages) {
      await cp(folder, join(root, folder), { recursive: true });
      const plans = join(root, folder, "StockPlans.ocf.json");
      await writeFile(plans, (await readFile(plans, "utf8")) + "\n");
    }
    await mkdir(join(root, "docs/broken"));
    await writeFile(
      join(root, "docs/broken/Manifest.ocf.json"),
      JSON.stringify({
        stakeholders_files: [{ filepath: "./Missing.ocf.json", md5: "" }],
      })
    );
  });
  afterAll(() => rm(root, { recursive: true }));

  it("updates every sample package it can, reports the one it cannot and exits with 1", async () => {
    const before = await Promise.all(packages.map(manifest));
    const { status, stdout, stderr } = run();
    expect(status).toBe(1);
    expect(stdout).toBe(
      packages
        .map(
          (folder) =>
            `${folder}/Manifest.ocf.json: updated ./StockPlans.ocf.json\n`
        )
        .join("")
    );
    expect(stderr).toMatch(/^docs\/broken: ENOENT: .*Missing\.ocf\.json'\n$/);
    for (const [index, folder] of packages.entries()) {
      // Only the checksum of the changed file changed.
      const old = JSON.parse(before[index]).stock_plans_files[0].md5;
      const bytes = await readFile(join(root, folder, "StockPlans.ocf.json"));
      const sum = createHash("md5").update(bytes).digest("hex");
      expect(await manifest(folder)).toBe(before[index].replace(old, sum));
    }
  });

  it("changes nothing once the checksums are right", async () => {
    await rm(join(root, "docs/broken"), { recursive: true });
    const before = await Promise.all(packages.map(manifest));
    const { status, stdout, stderr } = run();
    expect([status, stdout, stderr]).toEqual([0, "", ""]);
    expect(await Promise.all(packages.map(manifest))).toEqual(before);
  });
});
