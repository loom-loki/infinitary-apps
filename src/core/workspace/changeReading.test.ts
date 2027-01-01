import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { contains, landedUnder } from "../batches/combine";
import { ownLanding } from "../batches/ownLanding";
import { verifiedStackReplay } from "../batches/stackReplay";
import { appPathsFor } from "../paths";
import { commitsLanded } from "../projectFiles/readFolder";
import { underSignal } from "../session/requestLimit";
import { nearestAncestor } from "./ancestry";
import { commitOf } from "./bundles";
import {
  isAncestor,
  readChangeReading,
  readFilesTree,
  resolveCommit,
  seededReviewBase,
} from "./changeReading";
import { git, unpushedPast } from "./git";
import { stackedBase } from "./stackedBase";
import { SEEDED_REF } from "./workspaceRefs";
import { WorkspaceService } from "./workspaceService";

vi.mock("../utilityQos", async (importOriginal) =>
  (await import("../../../tests/helpers/unclampedQos")).unclampedQos(importOriginal),
);

vi.setConfig({ testTimeout: 20_000 });

// INF-8988's approved part 1: with no batch version under it, the change
// reading measures from where the version meets a freshly fetched default
// branch, so main's commits newer than this folder's last fetch are never
// counted as the change's own.
it("reads a version built on a newer main than the folder last fetched as the same change", async () => {
  const workspace = new WorkspaceService(appPathsFor(scratchDir("infinitary-change-reading-")));
  const origin = scratchDir("change-reading-origin-");
  await git(origin, ["init", "-q", "--bare", "-b", "main"]);
  const writer = scratchDir("change-reading-writer-");
  await git(writer, ["clone", "-q", origin, "."]);
  const commit = async (dir: string, files: Record<string, string>, title: string) => {
    for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text);
    await git(dir, ["add", "--all"]);
    await git(dir, [
      "-c",
      "user.name=Test",
      "-c",
      "user.email=test@example.com",
      "commit",
      "-q",
      "-m",
      title,
    ]);
    return git(dir, ["rev-parse", "HEAD"]);
  };
  const totals = "month,total\nNovember,47\n";
  await commit(writer, { "totals.csv": totals, "readme.md": "Exports\n" }, "chore: start");
  await git(writer, ["push", "-q", "origin", "main"]);

  const folder = scratchDir("change-reading-folder-");
  await git(folder, ["clone", "-q", origin, "."]);

  // The change, built on main as the folder last read it.
  await git(writer, ["switch", "-q", "-c", "inf/december"]);
  const december = { "totals.csv": `${totals}December,51\n` };
  const onOldMain = await commit(writer, december, "feat(export): add December");
  // main moves on far from the change, and the change is rebuilt on it.
  await git(writer, ["switch", "-q", "main"]);
  await commit(
    writer,
    { "readme.md": "Exports\n\nMonth totals as CSV.\n" },
    "docs: describe exports",
  );
  await git(writer, ["push", "-q", "origin", "main"]);
  await git(writer, ["switch", "-q", "-c", "inf/december-rebuilt"]);
  const onNewMain = await commit(writer, december, "feat(export): add December");
  await git(writer, ["push", "-q", "origin", "inf/december", "inf/december-rebuilt"]);
  // The folder holds both versions but has not read main since it moved.
  await git(folder, ["fetch", "-q", "origin", "inf/december", "inf/december-rebuilt"]);

  const old = await workspace.reviewChangeReading(folder, onOldMain);
  expect(old).toMatch(/^[0-9a-f]{64}$/);
  expect(await workspace.reviewChangeReading(folder, onNewMain)).toBe(old);
});

/**
 * A project cloned with git's `filter`, as the home keeps one, beside a clone
 * on another computer: `pushed` is a change the folder fetched, `unpushed`
 * one only the other computer holds. Every ask the folder makes of origin
 * adds a line to `asked`, then runs `first`.
 */
async function partialClone(filter: string, first = "") {
  const root = scratchDir("change-reading-partial-");
  const [origin, there, folder, asked] = ["origin", "there", "folder", "asked"].map((name) =>
    join(root, name),
  ) as [string, string, string, string];
  await git(root, ["init", "-q", "--bare", "-b", "main", origin]);
  for (const allowed of ["uploadpack.allowFilter", "uploadpack.allowAnySHA1InWant"])
    await git(origin, ["config", allowed, "true"]);
  await git(root, ["clone", "-q", origin, there]);
  const commit = async (text: string) => {
    writeFileSync(join(there, "totals.csv"), text);
    await git(there, ["add", "--all"]);
    await git(there, [
      ...["-c", "user.name=Test", "-c", "user.email=test@example.com"],
      ...["commit", "-q", "-m", "feat(export): add a month"],
    ]);
    return git(there, ["rev-parse", "HEAD"]);
  };
  const main = await commit("November,47\n");
  await git(there, ["push", "-q", "origin", "HEAD:main"]);
  const pushed = await commit("November,47\nDecember,51\n");
  await git(there, ["push", "-q", "origin", "HEAD:inf/december"]);
  const unpushed = await commit("November,47\nDecember,52\n");
  await git(root, [
    "clone",
    "-q",
    "--no-checkout",
    `--filter=${filter}`,
    `file://${origin}`,
    folder,
  ]);
  const stand = join(root, "upload-pack");
  writeFileSync(stand, `#!/bin/sh\necho $$ >> '${asked}'\n${first}\nexec git-upload-pack "$@"\n`, {
    mode: 0o755,
  });
  await git(folder, ["config", "remote.origin.uploadpack", stand]);
  return { there, folder, asked, main, pushed, unpushed };
}

// A partial clone asks its remote for a commit it lacks, then reads through
// every pack: the home's lookups of another computer's unpushed version ran
// for 22 to 29 minutes (INF-25231), and a review's for over 70 (INF-25269).
it("answers from disk for a version a partial clone lacks", async () => {
  const { there, folder, asked, main, pushed, unpushed } = await partialClone("blob:none");
  const workspace = new WorkspaceService(appPathsFor(scratchDir("infinitary-change-reading-")));
  await git(folder, ["update-ref", SEEDED_REF, main]);

  expect({
    tree: await readFilesTree(folder, unpushed),
    reading: await readChangeReading(folder, unpushed),
    commit: await resolveCommit(folder, unpushed),
    bundled: await commitOf(folder, unpushed),
    holds: await isAncestor(folder, main, unpushed),
    nearest: await nearestAncestor(folder, pushed, [unpushed, main]),
    seeded: await seededReviewBase(folder, unpushed),
    past: await unpushedPast(folder, unpushed, pushed),
    under: await workspace.commitsUnder(folder, unpushed),
    stacked: await stackedBase(folder, {
      head: pushed,
      main: "refs/remotes/origin/main",
      fork: main,
      versions: [{ head: unpushed }],
    }),
    contained: await contains(folder, pushed, unpushed),
    landing: await ownLanding(folder, unpushed, "feat(export): add a month", main),
    landedUnder: await landedUnder(folder, pushed, unpushed, main),
    // A review's brief asks this of the commit the other computer counted the change from.
    onReviewBase: await workspace.onReviewBase(folder, unpushed),
    replayed: await verifiedStackReplay(
      folder,
      pushed,
      { original: { head: unpushed, base: main }, steps: [{ head: pushed, base: main }] },
      main,
    ),
    landed: [
      await commitsLanded(folder, unpushed),
      await commitsLanded(folder, unpushed, main),
      await commitsLanded(folder, pushed, main, unpushed),
    ],
  }).toEqual({
    tree: null,
    reading: null,
    commit: null,
    bundled: null,
    holds: false,
    nearest: main,
    seeded: undefined,
    past: undefined,
    under: [],
    stacked: main,
    contained: false,
    landing: undefined,
    landedUnder: false,
    onReviewBase: false,
    replayed: false,
    landed: [undefined, undefined, [pushed]],
  });
  expect(existsSync(asked)).toBe(false);

  // A version it holds reads as in a full clone, its files still fetched as they are needed.
  expect(await workspace.onReviewBase(folder, main)).toBe(true);
  expect(await readFilesTree(folder, pushed)).toBe(await readFilesTree(there, pushed));
  expect(await readChangeReading(folder, pushed)).toBe(await readChangeReading(there, pushed));
  expect(existsSync(asked)).toBe(true);
});

it("reads a held version's files id from a clone that leaves out folders too", async () => {
  const { there, folder, asked, pushed } = await partialClone("tree:0");
  expect(await readFilesTree(folder, pushed)).toBe(await readFilesTree(there, pushed));
  expect(existsSync(asked)).toBe(false);
});

it("stops a version's read once the home gives up on the request it is for", async () => {
  const { folder, asked, pushed } = await partialClone("blob:none", "exec sleep 60");
  const request = new AbortController();
  const read = underSignal(request.signal, () => readChangeReading(folder, pushed));
  const gaveUp = expect(read).rejects.toThrow("the home gave up");
  const remote = await vi.waitFor(
    () => {
      const line = readFileSync(asked, "utf8");
      expect(line).toMatch(/^\d+\n$/);
      return Number(line);
    },
    { timeout: 10_000 },
  );
  request.abort(new Error("the home gave up"));
  await gaveUp;
  await vi.waitFor(() => expect(() => process.kill(remote, 0)).toThrow("ESRCH"), {
    timeout: 5_000,
  });
});
