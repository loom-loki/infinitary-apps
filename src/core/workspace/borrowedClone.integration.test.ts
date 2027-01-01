import { randomBytes } from "node:crypto";
import { readdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { englishOf } from "@shared/i18n/said";
import { describe, expect, it, vi } from "vitest";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { service } from "../../../tests/helpers/workspaceServices";
import { CLONE_SETTINGS_FOLDER } from "./cloneSettings";
import { followFolder } from "./folderFollow";
import { git } from "./git";
import {
  AnotherInClonesPlace,
  giveToClone,
  makeTaskClone,
  type OwnClone,
  ownObjects,
  syncTaskClone,
} from "./taskClone";
import { taskCloneAt, taskCloneFile } from "./taskCloneFile";

/**
 * The goal's words (INF-25173): "A cloud start copies no more than the sandbox
 * needs and does not write the project's whole object store to the home disk",
 * "Any such copy first checks the free disk and says plainly when it does not
 * fit", and "Stopping or closing a task while its copy is being made ends the
 * copy and removes the partial folder".
 */

// Integration budget (docs/test-cohorts.md): real git, some fifty git processes a test.
vi.setConfig({ testTimeout: 30_000 });

vi.mock("../utilityQos", async (importOriginal) =>
  (await import("../../../tests/helpers/unclampedQos")).unclampedQos(importOriginal),
);

type Asked = Parameters<typeof git>;
/** Hears each git as it has just started, and each that ran to its end as it ends. */
let heard: { started(asked: Asked): void; finished(asked: Asked): void } | undefined;
vi.mock("./git", async (importOriginal) => {
  const real = await importOriginal<typeof import("./git")>();
  return {
    ...real,
    git: (...asked: Asked) => {
      const answer = real.git(...asked);
      answer.then(
        () => heard?.finished(asked),
        () => {},
      );
      heard?.started(asked);
      return answer;
    },
  };
});

const ME = ["-c", "user.name=Crew", "-c", "user.email=crew@example.test"];
const TASK = "aabbccdd";

/** As a person or a command in the sandbox does it: git by the folder's own settings. */
async function commit(repo: string, file: string, content: string | Buffer): Promise<string> {
  const inside = (...args: string[]) => git(repo, args, { cloneOwnSettings: true });
  writeFileSync(join(repo, file), content);
  await inside("add", file);
  await inside(...ME, "commit", "--quiet", "-m", file);
  return inside("rev-parse", "HEAD");
}

async function project(ownClone: OwnClone = "borrows", freeBytes?: (dir: string) => number) {
  const { workspace, paths } = await service({
    ownClone: () => ownClone,
    ...(freeBytes ? { freeBytes } : {}),
  });
  const repo = paths.defaultWorkspaceDir;
  // So that a removed branch leaves nothing that still names its commits.
  await git(repo, ["config", "core.logAllRefUpdates", "false"]);
  const start = (run = {}) =>
    workspace.createTaskWorktree(TASK, repo, undefined, undefined, undefined, undefined, run);
  return { workspace, paths, repo, start };
}

const branchesIn = async (repo: string) =>
  (await git(repo, ["for-each-ref", "--format=%(refname)"])).split("\n").filter(Boolean);
const lentIn = async (repo: string) =>
  (await branchesIn(repo)).filter((ref) => ref.startsWith("refs/infinitary/lent/"));
const storeKib = async (repo: string) =>
  [...(await git(repo, ["count-objects", "-v"])).matchAll(/^size(?:-pack)?: (\d+)$/gm)].reduce(
    (sum, [, kib]) => sum + Number(kib),
    0,
  );
/** All that stands in a folder of working copies, the settings kept for each among them. */
const leftIn = (dir: string) =>
  readdirSync(dir).flatMap((name) =>
    name === CLONE_SETTINGS_FOLDER ? readdirSync(join(dir, name)) : [name],
  );
/** Git reads every object that a ref of the repository leads to. */
const readsWhole = (repo: string) => git(repo, ["rev-list", "--objects", "--all", "--quiet"]);

describe("a clone nothing mounts", () => {
  it("writes none of the project's objects, and names only what its task needs", async () => {
    const { repo, start } = await project();
    await commit(repo, "film.bin", randomBytes(3_000_000));
    await git(repo, ["tag", "v1"]);
    await git(repo, ["checkout", "--quiet", "-b", "someone-elses"]);
    await commit(repo, "other.bin", randomBytes(3_000_000));
    await git(repo, ["tag", "theirs"]);
    await git(repo, ["checkout", "--quiet", "main"]);
    await git(repo, ["update-ref", "refs/remotes/origin/main", "main"]);
    await git(repo, ["update-ref", "refs/remotes/origin/someone-elses", "someone-elses"]);
    await git(repo, ["symbolic-ref", "refs/remotes/origin/HEAD", "refs/remotes/origin/main"]);

    const { cwd, branch } = await start();
    expect(await storeKib(repo)).toBeGreaterThan(5_000);
    expect(await storeKib(cwd)).toBe(0);
    expect(await branchesIn(cwd)).toEqual([
      `refs/heads/${branch}`,
      "refs/heads/main",
      "refs/remotes/origin/HEAD",
      "refs/remotes/origin/main",
      "refs/tags/v1",
      `refs/worktree/infinitary/copy-of/${TASK}`,
    ]);
    expect(await git(cwd, ["status", "--porcelain"])).toBe("");
  });

  it("still reads all it names, whatever the project drops and cleans up", async () => {
    const { repo, start } = await project();
    await git(repo, ["checkout", "--quiet", "-b", "given"]);
    await commit(repo, "given.txt", "given\n");
    await git(repo, ["checkout", "--quiet", "--detach", "main"]);
    await git(repo, ["update-ref", "refs/remotes/origin/main", await commit(repo, "a.txt", "a\n")]);
    await git(repo, ["checkout", "--quiet", "main"]);
    await git(repo, ["update-ref", "refs/remotes/origin/HEAD", "refs/remotes/origin/main"]);
    await commit(repo, "b.txt", "b\n");
    await git(repo, [...ME, "tag", "-a", "-m", "first", "v1"]);
    const { cwd, branch } = await start();
    await giveToClone(cwd, ["given"]);
    await git(repo, ["checkout", "--quiet", "--orphan", "elsewhere"]);
    await git(repo, ["rm", "-r", "-f", "--quiet", "."]);
    await commit(repo, "elsewhere.txt", "elsewhere\n");
    const kept = await git(repo, ["for-each-ref", "--format=%(objectname) %(refname)"]);
    const named = await readsWhole(cwd);

    const drops = [
      `heads/${branch}`,
      "heads/main",
      "heads/given",
      "remotes/origin/main",
      "tags/v1",
    ];
    for (let chosen = 1; chosen < 2 ** drops.length; chosen++) {
      // Each case starts from every ref, over what the case before it cleaned up.
      const gone = drops.filter((_, at) => chosen & (1 << at)).map((ref) => `refs/${ref}`);
      const input = kept
        .split("\n")
        .map((line) => line.split(" ") as [string, string])
        .filter(([, ref]) => gone.includes(ref))
        .map(([, ref]) => `delete ${ref}\n`)
        .join("");
      await git(repo, ["update-ref", "--stdin"], { input });
      await git(repo, ["gc", "--quiet", "--prune=now"]);
      await readsWhole(cwd).catch((caught: unknown) => {
        throw new Error(`without ${gone.join(", ")}: ${String(caught)}`);
      });
      const back = gone.map((ref) => `+${ref}:${ref}`);
      await git(repo, ["fetch", "--quiet", "--no-tags", cwd, ...back]);
    }
    expect(await readsWhole(cwd)).toBe(named);
    // What one clone held, the project may drop once that clone is gone.
    expect(await lentIn(repo)).not.toEqual([]);
  });

  it("lets the project drop what it held for the clone once the task is closed", async () => {
    const { workspace, repo, start } = await project();
    const copy = await start();
    expect(await lentIn(repo)).not.toEqual([]);
    await workspace.removeTaskWorktree(copy);
    expect(await lentIn(repo)).toEqual([]);
  });

  it("reads the project where its folder moved, and where it was once that is undone", async () => {
    const { repo, start } = await project();
    const copy = await start();
    const moved = join(scratchDir("infinitary-moved-"), "project");
    renameSync(repo, moved);
    const follow = await followFolder(moved, [copy]);
    if (follow.missing) throw new Error(`${follow.missing} did not follow.`);
    expect(taskCloneAt(copy.cwd)?.repoDir).toBe(moved);
    await readsWhole(copy.cwd);
    await follow.undo();
    renameSync(moved, repo);
    expect(taskCloneAt(copy.cwd)?.repoDir).toBe(repo);
    await readsWhole(copy.cwd);
  });

  it("leaves a folder a person put in its place as it is", async () => {
    const { repo, start } = await project();
    const copy = await start();
    renameSync(copy.cwd, `${copy.cwd}-away`);
    const theirs = scratchDir("infinitary-theirs-");
    await git(theirs, ["clone", "--quiet", "--shared", repo, copy.cwd]);
    const borrows = join(copy.cwd, ".git", "objects", "info", "alternates");
    const before = readFileSync(borrows, "utf8");
    await expect(ownObjects(copy.cwd)).rejects.toThrow(AnotherInClonesPlace);
    const moved = join(scratchDir("infinitary-moved-"), "project");
    renameSync(repo, moved);
    expect(await followFolder(moved, [copy])).not.toHaveProperty("missing");
    expect(readFileSync(borrows, "utf8")).toBe(before);
  });

  it("holds every object itself before a container gets it", async () => {
    const { repo, start } = await project();
    const { cwd } = await start();
    await ownObjects(cwd);
    expect(taskCloneAt(cwd)).not.toHaveProperty("borrows");
    expect(await lentIn(repo)).toEqual([]);
    await syncTaskClone(cwd);
    renameSync(repo, `${repo}-away`);
    await readsWhole(cwd);
  });

  it("starts from a project that holds only its newest commits", async () => {
    const { repo } = await project();
    await commit(repo, "a.txt", "a\n");
    const shallow = join(scratchDir("infinitary-shallow-"), "project");
    await git(repo, ["clone", "--quiet", "--depth=1", `file://${repo}`, shallow]);
    await git(shallow, ["branch", "inf/task"]);
    const cwd = join(dirname(shallow), "copy");
    const clone = { taskId: TASK, repoDir: shallow, branch: "inf/task" };
    await makeTaskClone({ ...clone, cwd, borrows: true });
    await commit(cwd, "work.txt", "work\n");
    await syncTaskClone(cwd);
    expect(await git(shallow, ["log", "--format=%s", "inf/task"])).toBe("work.txt\na.txt");
  });
});

describe("the room a clone takes", () => {
  const MIB = 1024 ** 2;

  it.each<[string, OwnClone, number, boolean]>([
    ["whole, with the room for its objects and files and as much again", true, 13, true],
    ["whole, with less", true, 11, false],
    ["borrowing, with the room for its files and as much again", "borrows", 7, true],
    ["borrowing, with less", "borrows", 5, false],
  ])("is checked before anything is written: %s", async (_, ownClone, mib, fits) => {
    const free = vi.fn(() => mib * MIB);
    const { paths, repo, start } = await project(ownClone, free);
    await commit(repo, "film.bin", randomBytes(3 * MIB));
    const before = await branchesIn(repo);
    const made = start().then(
      () => undefined,
      (caught: { said?: Parameters<typeof englishOf>[0] }) => caught.said && englishOf(caught.said),
    );
    const words = `needs about ${ownClone === true ? 12 : 6} MB free on its disk, and ${mib} MB is free`;
    expect(await made).toEqual(fits ? undefined : expect.stringContaining(words));
    expect(free).toHaveBeenCalledWith(paths.worktreesDir);
    if (!fits) {
      expect(leftIn(paths.worktreesDir)).toEqual([]);
      expect(await branchesIn(repo)).toEqual(before);
    }
  });
});

describe("a clone stopped while it is made", () => {
  /** What a stopped copy still asks the project: to let go of what it held for the clone. */
  const LETS_GO =
    /^(for-each-ref --format=%\(refname\)|update-ref --stdin delete) refs\/infinitary\/lent\//;

  // Every moment a stop can land on: before the first of the copy's own gits, as each runs, and as each has ended.
  it.each<[string, OwnClone, "started" | "finished"]>([
    ["as a git of a clone with every object runs", true, "started"],
    ["as one has ended", true, "finished"],
    ["as a git of a clone with borrowed objects runs", "borrows", "started"],
    ["as one of those has ended", "borrows", "finished"],
  ])(
    "runs no further and leaves nothing of itself, wherever the stop lands: %s",
    async (_, ownClone, moment) => {
      const { paths, repo, start } = await project(ownClone);
      await git(repo, ["update-ref", "refs/remotes/origin/main", "main"]);
      await git(repo, [...ME, "tag", "-a", "-m", "first", "v1"]);
      const before = {
        refs: await branchesIn(repo),
        config: await git(repo, ["config", "--list"]),
      };
      let steps = 0;
      for (let at = 0; ; at++) {
        const stop = new AbortController();
        const ranOn: string[] = [];
        steps = 0;
        const step = () => {
          steps++;
          if (steps === at) stop.abort();
        };
        const during = async <T>(copy: () => Promise<T>) => {
          heard = {
            started: () => moment === "started" && step(),
            finished: ([, args, options]) => {
              const asked = [...args, options?.input ?? ""].join(" ").trim();
              if (stop.signal.aborted && !LETS_GO.test(asked)) ranOn.push(asked);
              if (moment === "finished") step();
            },
          };
          if (at === 0) stop.abort();
          try {
            return await copy();
          } finally {
            heard = undefined;
          }
        };
        const made = await start({ signal: stop.signal, during }).then(
          ({ cwd }) => cwd,
          (caught: Error) => caught,
        );
        if (typeof made === "string") {
          expect(stop.signal.aborted).toBe(false);
          expect(await git(made, ["status", "--porcelain"])).toBe("");
          break;
        }
        const where = `stopped at step ${at}`;
        expect(made, where).toMatchObject({ name: "AbortError" });
        expect(ranOn, where).toEqual([]);
        expect(leftIn(paths.worktreesDir), where).toEqual([]);
        expect(await branchesIn(repo), where).toEqual(before.refs);
        expect(await git(repo, ["config", "--list"]), where).toBe(before.config);
      }
      expect(steps).toBeGreaterThan(10);
    },
    120_000,
  );

  it("leaves a copy that stood there already as it was", async () => {
    const { repo, start } = await project();
    const { cwd, branch } = await start();
    const note = readFileSync(taskCloneFile(cwd), "utf8");
    const clone = { taskId: TASK, repoDir: repo, branch, cwd, borrows: true } as const;
    await expect(makeTaskClone({ ...clone, signal: AbortSignal.abort() })).rejects.toThrow();
    expect(readFileSync(taskCloneFile(cwd), "utf8")).toBe(note);
    await syncTaskClone(cwd);
  });
});
