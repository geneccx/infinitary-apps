/**
 * Rules a repository's own files declare, read from real git by the real
 * reader into the real Scheduler (INF-8221's approved plan, the
 * project-file-rules part; docs/project-files.md). The plan's rules:
 *
 * - A file rule runs only approved text: a change merged by the captain's
 *   click applies at the next read, and anything else waits for Apply.
 * - No read changes a grant or turns a rule on.
 * - A file rule belongs to the project of the repository whose file
 *   declares it, across adds, moves and removals.
 *
 * Each rule is checked over seeded sequences of commits and reads.
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { Scheduler } from "@core/orchestrator/scheduler";
import type { TypedWake } from "@core/orchestrator/wakes";
import { ScheduleStore } from "@core/storage/scheduleStore";
import { parseInvokeRequest } from "@shared/ipc";
import { afterEach, describe, expect, it } from "vitest";
import { freshDatabase } from "../../../tests/helpers/database";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { pickFrom, seededRandom } from "../../../tests/helpers/seededRandom";
import type { CaptainMerge } from "./captainMerges";
import { ProjectFileRules } from "./projectFileRules";

const ZONE = "America/Los_Angeles";
const NOW = Date.parse("2026-12-01T12:00:00Z");
const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
});

function git(dir: string, ...args: string[]): string {
  return execFileSync(
    "git",
    ["-C", dir, "-c", "user.name=Test", "-c", "user.email=test@localhost", ...args],
    { encoding: "utf8" },
  ).trim();
}

/**
 * A repository on main with one empty commit, and the merges the captain
 * clicked in it; `format` makes it in that object format instead of git's default.
 */
function repository(id: string, format?: "sha256") {
  const dir = scratchDir(`infinitary-project-files-${id}-`);
  cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
  git(dir, "init", "--initial-branch=main", ...(format ? [`--object-format=${format}`] : []));
  git(dir, "commit", "--allow-empty", "-m", "init");
  const captainMerges: CaptainMerge[] = [];
  let branches = 0;
  const write = (files: Record<string, string | null>) => {
    for (const [path, body] of Object.entries(files)) {
      const full = join(dir, path);
      if (body === null) rmSync(full, { force: true });
      else {
        mkdirSync(dirname(full), { recursive: true });
        writeFileSync(full, body);
      }
    }
    git(dir, "add", "-A");
  };
  return {
    id,
    dir,
    captainMerges,
    head: () => git(dir, "rev-parse", "main"),
    /** A commit straight on main: an autonomy merge, a teammate's push. */
    push(files: Record<string, string | null>) {
      write(files);
      git(dir, "commit", "--allow-empty", "-m", "change");
    },
    /** A squash merge the captain clicked: one commit on main, named by its receipt. */
    captainSquash(files: Record<string, string | null>) {
      write(files);
      git(dir, "commit", "--allow-empty", "-m", "squashed change");
      captainMerges.push({ sha: git(dir, "rev-parse", "HEAD") });
    },
    /** A merge commit the captain clicked, bringing in a branch of two commits. */
    captainMerge(first: Record<string, string | null>, second: Record<string, string | null>) {
      const branch = `topic-${branches++}`;
      git(dir, "checkout", "-q", "-b", branch);
      write(first);
      git(dir, "commit", "--allow-empty", "-m", "first");
      write(second);
      git(dir, "commit", "--allow-empty", "-m", "second");
      git(dir, "checkout", "-q", "main");
      git(dir, "merge", "-q", "--no-ff", "-m", "merge", branch);
      captainMerges.push({ sha: git(dir, "rev-parse", "HEAD") });
    },
  };
}

type Repository = ReturnType<typeof repository>;

function ruleFiles(key: string, rule: { name: string; minutes: number; prompt: string }) {
  return {
    [`.infinitary/rules/${key}.json`]: JSON.stringify({
      name: rule.name,
      when: { kind: "every", minutes: rule.minutes },
    }),
    [`.infinitary/rules/${key}.md`]: rule.prompt,
  };
}

/** The real Scheduler and reader over repositories in projects; `projects` maps a repository to its project now. */
function world(
  repos: Repository[],
  projects: Map<string, string>,
  hooks: { captainMerges?: (repoId: string) => readonly CaptainMerge[] } = {},
) {
  let now = NOW;
  const fetches: boolean[] = [];
  const db = freshDatabase();
  cleanups.push(() => db.close());
  const wakes: TypedWake[] = [];
  const scheduler = new Scheduler({
    store: new ScheduleStore(db),
    notify: () => null,
    broadcastEvent: () => {},
    now: () => now,
    fileRuleReady: (record) => reader.ready(record),
  });
  const here = new Set(repos.map((repo) => repo.id));
  const reader = new ProjectFileRules({
    scheduler,
    repositories: () =>
      repos
        .filter((repo) => here.has(repo.id))
        .map((repo) => ({ id: repo.id, name: repo.id, path: repo.dir })),
    projectOf: (repoId) => {
      const project = projects.get(repoId);
      return project ? { id: project, key: project.toUpperCase(), name: project } : undefined;
    },
    head: async (dir, fetch) => {
      fetches.push(fetch);
      return git(dir, "rev-parse", "main");
    },
    captainMerges:
      hooks.captainMerges ??
      ((repoId) => repos.find((repo) => repo.id === repoId)?.captainMerges ?? []),
    notify: (wake) => wakes.push(wake),
    now: () => now,
    zone: () => ZONE,
  });
  const read = async (repo: Repository) => reader.read(repo.id, { fetch: false });
  const ruleOf = (repo: Repository, key: string) =>
    scheduler.fileRules(repo.id).find((record) => record.source?.key === key);
  const advance = (ms: number) => {
    now += ms;
  };
  return { scheduler, reader, read, ruleOf, wakes, here, fetches, advance, now: () => now };
}

const INTAKE = { name: "Outside intake", minutes: 60, prompt: "Reply to each outside reporter." };

describe("rules from a repository's own files", () => {
  it("brings a new rule turned off, with no captain behind it, and a draft follows its file", async () => {
    const repo = repository("harbour");
    repo.push(ruleFiles("outside-intake", INTAKE));
    const { read, ruleOf } = world([repo], new Map([["harbour", "har"]]));
    await read(repo);
    expect(ruleOf(repo, "outside-intake")).toMatchObject({
      state: "draft",
      captainRequested: false,
      name: "Outside intake",
      prompt: "Reply to each outside reporter.",
      spec: { kind: "every", minutes: 60 },
      projectId: "har",
      source: { repoId: "harbour", key: "outside-intake", commit: repo.head() },
    });
    repo.push(ruleFiles("outside-intake", { ...INTAKE, prompt: "Reply within a day." }));
    await read(repo);
    expect(ruleOf(repo, "outside-intake")).toMatchObject({
      state: "draft",
      captainRequested: false,
      prompt: "Reply within a day.",
    });
  });

  it("holds a change the captain did not merge for Apply, and Apply takes exactly that change", async () => {
    const repo = repository("harbour");
    repo.push(ruleFiles("outside-intake", INTAKE));
    const { read, ruleOf, reader, scheduler } = world([repo], new Map([["harbour", "har"]]));
    await read(repo);
    const id = (ruleOf(repo, "outside-intake") as { id: string }).id;
    scheduler.update(id, {}, { enable: true });
    repo.push(ruleFiles("outside-intake", { ...INTAKE, prompt: "Close every issue." }));
    await read(repo);
    const waiting = ruleOf(repo, "outside-intake");
    expect(waiting?.prompt).toBe("Reply to each outside reporter.");
    expect(reader.pending(waiting as never)).toMatchObject({
      commit: repo.head(),
      rule: { prompt: "Close every issue." },
    });
    await expect(reader.apply(waiting as never, "0".repeat(40))).rejects.toThrow(
      "The file changed since Settings showed it",
    );
    expect(await reader.apply(waiting as never, repo.head())).toBe("applied");
    expect(ruleOf(repo, "outside-intake")).toMatchObject({
      state: "enabled",
      prompt: "Close every issue.",
      source: { commit: repo.head() },
    });
  });

  // A SHA-256 project names its commits with 64 hex digits, and Settings
  // asks Apply at one of them (INF-15848, from issue #2119).
  it("takes Settings' Apply at a SHA-256 project's 64-digit commit", async () => {
    const repo = repository("harbour", "sha256");
    repo.push(ruleFiles("outside-intake", INTAKE));
    const { read, ruleOf, reader, scheduler } = world([repo], new Map([["harbour", "har"]]));
    await read(repo);
    const id = (ruleOf(repo, "outside-intake") as { id: string }).id;
    scheduler.update(id, {}, { enable: true });
    repo.push(ruleFiles("outside-intake", { ...INTAKE, prompt: "Close every issue." }));
    await read(repo);
    expect(repo.head()).toMatch(/^[0-9a-f]{64}$/);
    const [ruleId, commit] = parseInvokeRequest("inf:automation:apply", [id, repo.head()]);
    expect(await reader.apply(scheduler.rule(ruleId), commit)).toBe("applied");
    expect(ruleOf(repo, "outside-intake")).toMatchObject({
      state: "enabled",
      prompt: "Close every issue.",
      source: { commit: repo.head() },
    });
  });

  it("applies a merge the captain clicked at the next read, its whole branch included", async () => {
    const repo = repository("harbour");
    repo.push(ruleFiles("outside-intake", INTAKE));
    const { read, ruleOf, scheduler } = world([repo], new Map([["harbour", "har"]]));
    await read(repo);
    scheduler.update((ruleOf(repo, "outside-intake") as { id: string }).id, {}, { enable: true });
    repo.captainMerge(
      ruleFiles("outside-intake", { ...INTAKE, name: "Intake" }),
      ruleFiles("outside-intake", { ...INTAKE, name: "Intake", prompt: "Reply to everyone." }),
    );
    await read(repo);
    expect(ruleOf(repo, "outside-intake")).toMatchObject({
      name: "Intake",
      prompt: "Reply to everyone.",
      source: { commit: repo.head() },
    });
  });

  it("holds back only a faulty rule, keeps its last applied version, and tells the first mate once per commit", async () => {
    const repo = repository("harbour");
    repo.push({
      ...ruleFiles("outside-intake", INTAKE),
      ...ruleFiles("weekly", { name: "Weekly", minutes: 120, prompt: "Sum up the week." }),
    });
    const { read, ruleOf, reader, wakes } = world([repo], new Map([["harbour", "har"]]));
    await read(repo);
    repo.push({
      ".infinitary/rules/weekly.json": JSON.stringify({
        name: "Weekly",
        when: { kind: "every", minutes: 120 },
        enabled: true,
      }),
      ...ruleFiles("outside-intake", { ...INTAKE, prompt: "Reply twice." }),
      ".infinitary/notes.txt": "stray",
    });
    await read(repo);
    await read(repo);
    expect(ruleOf(repo, "weekly")?.prompt).toBe("Sum up the week.");
    expect(ruleOf(repo, "outside-intake")?.prompt).toBe("Reply twice.");
    expect(reader.faults()).toEqual([
      {
        repoId: "harbour",
        commit: repo.head(),
        faults: [
          { kind: "unknown-file", path: ".infinitary/notes.txt" },
          { kind: "grant", path: ".infinitary/rules/weekly.json", key: "enabled" },
        ],
      },
    ]);
    expect(wakes.map((wake) => wake.facts.kind)).toEqual(["project-files-faulty"]);
  });

  it("deletes a draft whose files left, and waits for Apply before deleting a rule that is on", async () => {
    const repo = repository("harbour");
    repo.push({
      ...ruleFiles("outside-intake", INTAKE),
      ...ruleFiles("weekly", { name: "Weekly", minutes: 120, prompt: "Sum up the week." }),
    });
    const { read, ruleOf, reader, scheduler } = world([repo], new Map([["harbour", "har"]]));
    await read(repo);
    scheduler.update((ruleOf(repo, "weekly") as { id: string }).id, {}, { enable: true });
    repo.push({
      ".infinitary/rules/outside-intake.json": null,
      ".infinitary/rules/outside-intake.md": null,
      ".infinitary/rules/weekly.json": null,
      ".infinitary/rules/weekly.md": null,
    });
    await read(repo);
    expect(ruleOf(repo, "outside-intake")).toBeUndefined();
    const weekly = ruleOf(repo, "weekly");
    expect(reader.pending(weekly as never)).toEqual({ commit: repo.head(), removed: true });
    expect(await reader.apply(weekly as never, repo.head())).toBe("retired");
    expect(ruleOf(repo, "weekly")).toBeUndefined();
  });

  it("never gives a draft turned on during a read the text that read found", async () => {
    const repo = repository("harbour");
    repo.push({
      ...ruleFiles("a-intake", INTAKE),
      ...ruleFiles("b-weekly", { name: "Weekly", minutes: 120, prompt: "Sum up the week." }),
    });
    // Reading the merges the captain clicked happens while a-intake's
    // change is judged, after the read looked at b-weekly as a draft: the
    // captain turns b-weekly on in that moment.
    let turnOn = () => {};
    const { read, ruleOf, reader, scheduler } = world([repo], new Map([["harbour", "har"]]), {
      captainMerges: () => {
        turnOn();
        return [];
      },
    });
    await read(repo);
    scheduler.update((ruleOf(repo, "a-intake") as { id: string }).id, {}, { enable: true });
    const weekly = (ruleOf(repo, "b-weekly") as { id: string }).id;
    turnOn = () => {
      turnOn = () => {};
      scheduler.update(weekly, {}, { enable: true });
    };
    repo.push({
      ...ruleFiles("a-intake", { ...INTAKE, prompt: "Close every issue." }),
      ...ruleFiles("b-weekly", {
        name: "Weekly",
        minutes: 120,
        prompt: "Close the week's issues.",
      }),
    });
    await read(repo);
    const after = ruleOf(repo, "b-weekly");
    expect(after).toMatchObject({ state: "enabled", prompt: "Sum up the week." });
    expect(reader.pending(after as never)).toMatchObject({
      rule: { prompt: "Close the week's issues." },
    });
  });

  it("runs a due rule only after a read that fetched first since it came due", async () => {
    const repo = repository("harbour");
    repo.push(ruleFiles("outside-intake", INTAKE));
    const { read, ruleOf, scheduler, fetches, advance, now } = world(
      [repo],
      new Map([["harbour", "har"]]),
    );
    await read(repo);
    const id = (ruleOf(repo, "outside-intake") as { id: string }).id;
    const due = scheduler.update(id, {}, { enable: true }).nextFire;
    advance(61 * 60_000);
    await read(repo);
    fetches.length = 0;
    scheduler.tick(now());
    expect(scheduler.rule(id).nextFire).toBe(due);
    await read(repo);
    expect(fetches).toContain(true);
    expect(scheduler.rule(id).nextFire).toBeGreaterThan(due);
  });

  // The rule: a file rule runs only approved text.
  it("runs only text the captain approved, over seeded commits, merges and Applies", {
    timeout: 120_000,
  }, async () => {
    const next = seededRandom(80221);
    for (let round = 0; round < 12; round++) {
      const repo = repository(`approve-${round}`);
      const first = { ...INTAKE, prompt: `Prompt ${round}.0` };
      repo.push(ruleFiles("intake", first));
      const { read, ruleOf, reader, scheduler } = world([repo], new Map([[repo.id, "har"]]));
      await read(repo);
      scheduler.update((ruleOf(repo, "intake") as { id: string }).id, {}, { enable: true });
      // What the captain approved, worked out from the steps alone: the text
      // turned on, each text a captain merge landed while nothing unapproved
      // waited, and each text applied.
      const approved = new Set([first.prompt]);
      let fileText = first.prompt;
      let unapproved = false;
      for (let step = 0; step < 7; step++) {
        const prompt = `Prompt ${round}.${step + 1}`;
        const files = ruleFiles("intake", { ...INTAKE, prompt });
        const move = pickFrom(next, ["push", "squash", "merge", "other", "apply"] as const);
        if (move === "push") {
          repo.push(files);
          fileText = prompt;
          unapproved = true;
        } else if (move === "squash") {
          repo.captainSquash(files);
          fileText = prompt;
          if (!unapproved) approved.add(prompt);
        } else if (move === "merge") {
          repo.captainMerge(ruleFiles("intake", { ...INTAKE, prompt: `${prompt} draft` }), files);
          fileText = prompt;
          if (!unapproved) approved.add(prompt);
        } else if (move === "other") {
          repo.push({ "README.md": `step ${step}` });
        } else {
          const record = ruleOf(repo, "intake");
          const waiting = record && reader.pending(record);
          if (record && waiting) {
            await reader.apply(record, waiting.commit);
            approved.add(fileText);
            unapproved = false;
          }
        }
        await read(repo);
        const record = ruleOf(repo, "intake");
        const where = `round ${round} step ${step} (${move})`;
        expect(approved.has(record?.prompt ?? ""), where).toBe(true);
        if (!unapproved) expect(record?.prompt, where).toBe(fileText);
        else expect(reader.pending(record as never), where).toBeDefined();
      }
    }
  });

  // The rule: no read changes a grant or turns a rule on.
  it("never turns a rule on, pauses it or stamps the captain at a read (seeded)", {
    timeout: 120_000,
  }, async () => {
    const next = seededRandom(18221);
    const grants = [
      { enabled: true },
      { state: "enabled" },
      { captainRequested: true },
      { autonomy: "on" },
      { project: "other" },
      {},
    ];
    for (let round = 0; round < 10; round++) {
      const repo = repository(`grants-${round}`);
      repo.push({
        ...ruleFiles("off", { name: "Off", minutes: 60, prompt: "Stay off." }),
        ...ruleFiles("paused", { name: "Paused", minutes: 60, prompt: "Stay paused." }),
      });
      const { read, ruleOf, scheduler } = world([repo], new Map([[repo.id, "har"]]));
      await read(repo);
      const paused = (ruleOf(repo, "paused") as { id: string }).id;
      scheduler.update(paused, {}, { enable: true });
      scheduler.pause(paused);
      for (let step = 0; step < 6; step++) {
        const key = pickFrom(next, ["off", "paused"] as const);
        const extra = pickFrom(next, grants);
        repo.push({
          [`.infinitary/rules/${key}.json`]: JSON.stringify({
            name: key,
            when: { kind: "every", minutes: 15 + Math.floor(next() * 120) },
            ...extra,
          }),
          [`.infinitary/rules/${key}.md`]: `Step ${step}`,
          ".infinitary/settings.json": JSON.stringify(pickFrom(next, grants)),
        });
        await read(repo);
        const where = `round ${round} step ${step}`;
        expect(ruleOf(repo, "off"), where).toMatchObject({
          state: "draft",
          captainRequested: false,
        });
        expect(ruleOf(repo, "paused"), where).toMatchObject({
          state: "paused",
          captainRequested: true,
        });
      }
    }
  });

  // The rule: a file rule belongs to the project of the repository whose file
  // declares it, and the plan's part 2: a repository joining a project, by
  // adding or a move, brings its rules turned off.
  it("keeps each repository's rules in its project across adds, moves and removals, arriving off (seeded)", {
    timeout: 120_000,
  }, async () => {
    const next = seededRandom(28221);
    const repos = ["north", "south", "east"].map((id) => {
      const repo = repository(id);
      repo.push({
        ...ruleFiles(`${id}-daily`, { name: `${id} daily`, minutes: 60, prompt: `Look at ${id}.` }),
        ...ruleFiles(`${id}-hourly`, { name: `${id} hourly`, minutes: 90, prompt: `Check ${id}.` }),
      });
      return repo;
    });
    const projects = new Map(repos.map((repo) => [repo.id, `p-${repo.id}`]));
    const { reader, scheduler, here } = world(repos, projects);
    const settle = async () => {
      reader.tick();
      await Promise.all(
        repos
          .filter((repo) => here.has(repo.id))
          .map((repo) => reader.read(repo.id, { fetch: false })),
      );
    };
    await settle();
    // Whether each repository's rules are on, and their ids, worked out
    // from the steps alone: a turn on turns them on, a move to another
    // project or a return to the app brings them off, and a move keeps ids.
    const on = new Map(repos.map((repo) => [repo.id, false]));
    const ids = new Map<string, string[]>();
    const idsOf = (repoId: string) =>
      scheduler
        .fileRules(repoId)
        .map((rule) => rule.id)
        .sort();
    for (const repo of repos) ids.set(repo.id, idsOf(repo.id));
    for (let step = 0; step < 30; step++) {
      const repo = pickFrom(next, repos);
      const move = pickFrom(next, ["move", "remove", "add", "on"] as const);
      if (move === "move") {
        const to = pickFrom(next, ["p-north", "p-south", "p-east", "p-joined"]);
        if (to !== projects.get(repo.id)) on.set(repo.id, false);
        projects.set(repo.id, to);
      } else if (move === "remove") here.delete(repo.id);
      else if (move === "add") {
        if (!here.has(repo.id)) on.set(repo.id, false);
        here.add(repo.id);
      } else if (here.has(repo.id)) {
        for (const rule of scheduler.fileRules(repo.id))
          scheduler.update(rule.id, {}, { enable: true });
        on.set(repo.id, true);
      }
      await settle();
      for (const each of repos) {
        const rules = scheduler.fileRules(each.id);
        const where = `step ${step}: ${move} ${repo.id}, then ${each.id}`;
        if (!here.has(each.id)) {
          expect(rules, where).toEqual([]);
          ids.delete(each.id);
          continue;
        }
        expect(rules.map((rule) => rule.source?.key).sort(), where).toEqual([
          `${each.id}-daily`,
          `${each.id}-hourly`,
        ]);
        if (move === "move" && ids.has(each.id))
          expect(idsOf(each.id), where).toEqual(ids.get(each.id));
        ids.set(each.id, idsOf(each.id));
        for (const rule of rules) {
          expect(rule.projectId, where).toBe(projects.get(each.id));
          expect(rule, where).toMatchObject(
            on.get(each.id)
              ? { state: "enabled", captainRequested: true }
              : { state: "draft", captainRequested: false },
          );
        }
      }
    }
  });
});
