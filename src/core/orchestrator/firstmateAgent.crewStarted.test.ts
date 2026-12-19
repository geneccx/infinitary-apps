import type { ServedWakeOrigin } from "@shared/servedFrame";
import { describe, expect, it, vi } from "vitest";
import { fakeClockEachTest, setup, tick, toolsOf } from "../../../tests/helpers/firstmateHarness";
import { FIRSTMATE_RECIPIENT, InboxStore } from "../storage/inboxStore";
import { seedTask } from "../tasks/seedTask";
import type { TypedWake } from "./wakes";

// This file is not about the utility-QoS clamp, so what the product spawns
// runs at this run's own priority (tests/helpers/unclampedQos.ts).
vi.mock("../utilityQos", async (importOriginal) =>
  (await import("../../../tests/helpers/unclampedQos")).unclampedQos(importOriginal),
);

fakeClockEachTest();

const RULE = { id: "r-intake", name: "Outside intake" };
/** The run as `schedule_runs` numbers it, which the scheduled wake carries. */
const RUN = { kind: "automation", ruleId: RULE.id, name: RULE.name, run: 41 } as const;
const LATER = () => new Date(Date.now() + 3_600_000).toISOString();

/**
 * INF-7712 part 1, the plan the captain approved: "A task an automation
 * leads to raises no outcome card and never waits for your Done." On Nov 29
 * intake's send and thank-you tasks, filed in later turns from a round's
 * report, each ended on an FYI card. Driven through the real agent over a
 * scripted session, the real TaskService and SQLite: work the first mate
 * files while answering an automation, or a report or notice of a task one
 * leads to, is the crew's own unless it says otherwise.
 */
describe("work an automation leads to is the crew's own", () => {
  it("marks work filed in an automation's turn, unless the first mate keeps it the captain's", async () => {
    const { agent, session, specs, tasks } = setup();
    agent.notifyOp(
      {
        facts: {
          kind: "scheduled",
          prompt: "run outside intake",
          catchUp: false,
          rule: RULE,
          run: 41,
        },
      },
      "scheduled",
    );
    await tick();
    const tools = toolsOf(specs);
    await tools.get("create_task")?.execute("file", {
      title: "Send the round's replies",
      goal: "Every picked reply is posted.",
      user_words: "run outside intake",
    });
    await tools.get("spawn_crewmate")?.execute("start", {
      title: "Read today's reports",
      goal: "Every new report is sorted.",
      user_words: "run outside intake",
      at_time: LATER(),
    });
    await tools.get("spawn_crewmate")?.execute("answer", {
      title: "Write the morning briefing",
      goal: "The captain reads one briefing.",
      user_words: "run outside intake",
      at_time: LATER(),
      shape: { internal_step: false },
    });
    const byTitle = (title: string) => tasks.list().find((task) => task.title === title);
    for (const title of ["Send the round's replies", "Read today's reports"]) {
      expect(byTitle(title)?.shape?.internal_step).toBe(true);
      expect(tasks.capture.automationLead(byTitle(title)?.id ?? "")).toEqual(RUN);
    }
    expect(byTitle("Write the morning briefing")?.shape?.internal_step).toBeUndefined();
    session.emitTurnEnd("Filed the round's work.");
    session.resolveNextPrompt();
    await tick();
  });

  it("leaves work the captain's own message files theirs", async () => {
    const { agent, session, specs, tasks } = setup();
    await agent.converse("file a task to send the round's replies");
    await toolsOf(specs).get("create_task")?.execute("file", {
      title: "Send the round's replies",
      goal: "Every picked reply is posted.",
      user_words: "file a task to send the round's replies",
    });
    const filed = tasks.list().find((task) => task.title === "Send the round's replies");
    expect(filed?.shape?.internal_step).toBeUndefined();
    expect(tasks.capture.automationLead(filed?.id ?? "")).toBeUndefined();
    session.emitTurnEnd("Filed.");
    session.resolveNextPrompt();
    await tick();
  });

  it("marks work filed from an automation task's report or notice, never from words it passed on", async () => {
    const { agent, session, specs, tasks, db } = setup({
      seedTasks: [{ id: "round", title: "Outside intake round", status: "idle" }],
    });
    tasks.capture.saveOrigin("round", RUN);
    const inbox = new InboxStore(db);
    const report = (captainWords?: { text: string; at: number }) =>
      ({
        facts: {
          kind: "report",
          task: { id: "round", title: "Outside intake round" },
          crewmate: "crewmate",
          excerpt: "Two replies are drafted.",
          filed: [],
          cards: [],
          ...(captainWords ? { captainWords } : {}),
        },
      }) as unknown as TypedWake;
    const fileIn = async (wake: TypedWake, origin: ServedWakeOrigin, title: string) => {
      inbox.enqueueWake(FIRSTMATE_RECIPIENT, wake, origin, "round");
      agent.pokeInbox();
      await tick();
      await toolsOf(specs).get("create_task")?.execute(title, {
        title,
        goal: "It is done.",
        user_words: title,
      });
      session.emitTurnEnd("Filed.");
      session.resolveNextPrompt();
      await tick();
      return tasks.list().find((task) => task.title === title);
    };

    const fromReport = await fileIn(report(), "crewmate-report", "Send the drafted replies");
    expect(fromReport?.shape?.internal_step).toBe(true);
    // Its origin stays the report; the run it came from is kept beside it.
    expect(tasks.capture.savedOrigin(fromReport?.id ?? "")).toEqual({
      kind: "report",
      taskId: "round",
    });
    expect(tasks.capture.automationRun(fromReport?.id ?? "")).toEqual(RUN);

    const notice = {
      facts: {
        kind: "idle-stall",
        task: { id: "round", title: "Outside intake round" },
        crewmate: "crewmate",
        key: tasks.get("round")?.key,
        idleMs: 2_700_000,
        thread: false,
        nudged: true,
        wakes: 1,
      },
    } as unknown as TypedWake;
    const fromNotice = await fileIn(notice, "agent", "Finish the stalled round");
    expect(fromNotice?.shape?.internal_step).toBe(true);
    expect(tasks.capture.automationLead(fromNotice?.id ?? "")).toEqual(RUN);

    const words = { text: "please also thank the reporter", at: Date.now() };
    const fromWords = await fileIn(report(words), "crewmate-report", "Thank the reporter");
    expect(fromWords?.shape?.internal_step).toBeUndefined();
  });

  it("answers one run read twice, and never mixes two runs of one rule", async () => {
    const { agent, session, specs, tasks, db } = setup({
      seedTasks: [{ id: "round", title: "Outside intake round", status: "idle" }],
    });
    tasks.capture.saveOrigin("round", RUN);
    const inbox = new InboxStore(db);
    // Each notice differs, as two stalls do, so the inbox keeps both.
    const stall = (idleMs: number) =>
      ({
        facts: {
          kind: "idle-stall",
          task: { id: "round", title: "Outside intake round" },
          crewmate: "crewmate",
          key: tasks.get("round")?.key,
          idleMs,
          thread: false,
          nudged: true,
          wakes: 1,
        },
      }) as unknown as TypedWake;
    const turn = async (run: number, title: string, retry?: string) => {
      inbox.enqueueWake(
        FIRSTMATE_RECIPIENT,
        {
          facts: {
            kind: "scheduled",
            prompt: "run outside intake",
            catchUp: false,
            rule: RULE,
            run,
          },
        },
        "scheduled",
      );
      inbox.enqueueWake(FIRSTMATE_RECIPIENT, stall(run * 60_000), "agent", "round");
      agent.pokeInbox();
      await tick();
      const filed = toolsOf(specs)
        .get("create_task")
        ?.execute(title, { title, goal: "It is done.", user_words: "run outside intake" });
      let outcome = await filed?.then(
        () => "filed",
        (refused: Error) => refused.message,
      );
      if (retry) {
        // The first mate copies a run's own id from the refusal.
        outcome = await toolsOf(specs)
          .get("create_task")
          ?.execute(title, {
            title,
            goal: "It is done.",
            user_words: "run outside intake",
            origin: retry,
          })
          .then(
            () => "filed",
            (refused: Error) => refused.message,
          );
      }
      session.emitTurnEnd("Done.");
      session.resolveNextPrompt();
      await tick();
      return outcome;
    };

    // The run and a notice about work it led to name one run.
    expect(await turn(41, "Finish the round")).toBe("filed");
    const same = tasks.list().find((task) => task.title === "Finish the round");
    expect(tasks.capture.automationStart(same?.id ?? "")).toMatchObject({
      ruleId: RULE.id,
      run: 41,
    });
    expect(same?.shape?.internal_step).toBe(true);

    // A later run of the same rule beside a notice from run 41 is two runs,
    // and the refusal names each by its own id.
    const refused = await turn(42, "Start the next round");
    expect(refused).toMatch(/name the one this work answers/);
    expect(refused).toContain(`${RULE.id}#41 ("${RULE.name}")`);
    expect(refused).toContain(`${RULE.id}#42 ("${RULE.name}")`);
    expect(tasks.list().some((task) => task.title === "Start the next round")).toBe(false);

    // The rule's id alone names neither; each run's own id names that run.
    expect(await turn(43, "Close the round", RULE.id)).toMatch(/name the one this work answers/);
    expect(await turn(44, "Start round 44", `${RULE.id}#44`)).toBe("filed");
    expect(await turn(45, "Finish round 41", `${RULE.id}#41`)).toBe("filed");
    for (const [title, run] of [
      ["Start round 44", 44],
      ["Finish round 41", 41],
    ] as const) {
      const filed = tasks.list().find((task) => task.title === title);
      expect(tasks.capture.automationStart(filed?.id ?? "")).toMatchObject({ run });
      expect(filed?.shape?.internal_step).toBe(true);
    }
  });

  it("answers a report's run beside a scheduled run, and never mixes a report's run with another", async () => {
    const { agent, session, specs, tasks, db } = setup({
      seedTasks: [{ id: "round", title: "Outside intake round", status: "idle" }],
    });
    tasks.capture.saveOrigin("round", RUN);
    const key = tasks.get("round")?.key ?? "";
    const inbox = new InboxStore(db);
    const turn = async (run: number, title: string, origin?: string) => {
      inbox.enqueueWake(
        FIRSTMATE_RECIPIENT,
        {
          facts: {
            kind: "scheduled",
            prompt: "run outside intake",
            catchUp: false,
            rule: RULE,
            run,
          },
        },
        "scheduled",
      );
      inbox.enqueueWake(
        FIRSTMATE_RECIPIENT,
        {
          facts: {
            kind: "report",
            task: { id: "round", title: "Outside intake round" },
            crewmate: "crewmate",
            excerpt: `Round report ${run}.`,
            filed: [],
            cards: [],
          },
        } as unknown as TypedWake,
        "crewmate-report",
        "round",
      );
      agent.pokeInbox();
      await tick();
      const file = (named?: string) =>
        toolsOf(specs)
          .get("create_task")
          ?.execute(title, {
            title,
            goal: "It is done.",
            user_words: "run outside intake",
            ...(named ? { origin: named } : {}),
          })
          .then(
            () => "filed",
            (refused: Error) => refused.message,
          );
      const outcomes = [await file()];
      if (origin) outcomes.push(await file(origin));
      session.emitTurnEnd("Done.");
      session.resolveNextPrompt();
      await tick();
      return outcomes;
    };

    // The report of run 41's task beside run 41 itself is one run: the
    // work keeps the report as its origin and run 41 beside it.
    expect(await turn(41, "Send the drafted replies")).toEqual(["filed"]);
    const same = tasks.list().find((task) => task.title === "Send the drafted replies");
    expect(tasks.capture.savedOrigin(same?.id ?? "")).toEqual({ kind: "report", taskId: "round" });
    expect(tasks.capture.automationRun(same?.id ?? "")).toEqual(RUN);
    expect(same?.shape?.internal_step).toBe(true);

    // Beside run 42 it is two runs: refused, naming each; the rule's id names neither.
    const [refused, bare] = await turn(42, "Start the next round", RULE.id);
    expect(refused).toContain(`${RULE.id}#42 ("${RULE.name}")`);
    expect(refused).toContain(`${key} ("${RULE.name}")`);
    expect(bare).toMatch(/name the one this work answers/);
    const [, byReport] = await turn(43, "Thank the round's reporters", key);
    expect(byReport).toBe("filed");
    const thanks = tasks.list().find((task) => task.title === "Thank the round's reporters");
    expect(tasks.capture.automationRun(thanks?.id ?? "")).toEqual(RUN);
    expect(thanks?.shape?.internal_step).toBe(true);
  });

  it("asks which source work answers when a scheduled run arrives beside a report of the captain's work", async () => {
    // The agents-reach journey's step 4 (INF-7734): the weekly audit's run
    // reached the first mate in the same turn as a captain-asked task's report.
    const { agent, session, specs, tasks, db } = setup({
      seedTasks: [{ id: "rerun", title: "Rerun the failed checks", status: "idle" }],
    });
    const inbox = new InboxStore(db);
    inbox.enqueueWake(
      FIRSTMATE_RECIPIENT,
      {
        facts: {
          kind: "report",
          task: { id: "rerun", title: "Rerun the failed checks" },
          crewmate: "crewmate",
          excerpt: "Reran the failed job once more.",
          filed: [],
          cards: [],
        },
      } as unknown as TypedWake,
      "crewmate-report",
      "rerun",
    );
    inbox.enqueueWake(
      FIRSTMATE_RECIPIENT,
      {
        facts: { kind: "scheduled", prompt: "run the audit", catchUp: false, rule: RULE, run: 41 },
      },
      "scheduled",
    );
    agent.pokeInbox();
    await tick();
    const spawn = (origin?: string) =>
      toolsOf(specs)
        .get("spawn_crewmate")
        ?.execute("audit", {
          title: "Run the weekly audit",
          goal: "The audit answers on a card.",
          user_words: "run the audit",
          at_time: LATER(),
          ...(origin ? { origin } : {}),
        })
        .then(
          () => "filed",
          (refused: Error) => refused.message,
        );
    const refused = await spawn();
    expect(refused).toContain("an automation's run among them");
    expect(refused).toContain(`${RULE.id}#41`);
    expect(refused).toContain(tasks.get("rerun")?.key ?? "");
    expect(tasks.list().some((task) => task.title === "Run the weekly audit")).toBe(false);
    // The journey's scripted first mate names the rule's id, read from the wake.
    expect(await spawn(RULE.id)).toBe("filed");
    const audit = tasks.list().find((task) => task.title === "Run the weekly audit");
    expect(tasks.capture.automationStart(audit?.id ?? "")).toMatchObject({
      ruleId: RULE.id,
      run: 41,
    });
    expect(audit?.shape?.internal_step).toBe(true);
    session.emitTurnEnd("Started the audit.");
    session.resolveNextPrompt();
    await tick();
  });

  it("asks which source work answers when a run's report arrives beside another report", async () => {
    // Another report of the same run, then a report of work no automation led to.
    for (const sameRun of [true, false]) {
      const { agent, session, specs, tasks, db } = setup({
        seedTasks: [
          { id: "drafts", title: "Draft the round's replies", status: "idle" },
          { id: "other", title: "Tidy the release notes", status: "idle" },
        ],
      });
      tasks.capture.saveOrigin("drafts", RUN);
      if (sameRun) tasks.capture.saveOrigin("other", RUN);
      const inbox = new InboxStore(db);
      for (const id of ["drafts", "other"])
        inbox.enqueueWake(
          FIRSTMATE_RECIPIENT,
          {
            facts: {
              kind: "report",
              task: { id, title: tasks.get(id)?.title },
              crewmate: "crewmate",
              excerpt: `Report from ${id}.`,
              filed: [],
              cards: [],
            },
          } as unknown as TypedWake,
          "crewmate-report",
          id,
        );
      agent.pokeInbox();
      await tick();
      const file = (origin?: string) =>
        toolsOf(specs)
          .get("create_task")
          ?.execute("send", {
            title: "Send the drafted replies",
            goal: "Every picked reply is posted.",
            user_words: "Send the drafted replies",
            ...(origin ? { origin } : {}),
          })
          .then(
            () => "filed",
            (refused: Error) => refused.message,
          );
      const drafts = tasks.get("drafts")?.key ?? "";
      const refused = await file();
      expect(refused).toContain("an automation's run among them");
      expect(refused).toContain(drafts);
      expect(refused).toContain(tasks.get("other")?.key ?? "");
      expect(tasks.list().some((task) => task.title === "Send the drafted replies")).toBe(false);
      expect(await file(drafts)).toBe("filed");
      const send = tasks.list().find((task) => task.title === "Send the drafted replies");
      expect(tasks.capture.savedOrigin(send?.id ?? "")).toEqual({
        kind: "report",
        taskId: "drafts",
      });
      expect(tasks.capture.automationRun(send?.id ?? "")).toEqual(RUN);
      expect(send?.shape?.internal_step).toBe(true);
      session.emitTurnEnd("Filed.");
      session.resolveNextPrompt();
      await tick();
    }
  });

  it("leads work from a captain-chosen row's report or notice back to the run it keeps", async () => {
    const { agent, session, specs, tasks, db } = setup({
      seedTasks: [{ id: "round", title: "Outside intake round", status: "idle" }],
    });
    tasks.capture.saveOrigin("round", RUN);
    const chosen = tasks.fileFollowup({
      id: "chosen",
      originId: "round",
      title: "Reproduce issue #140",
      goal: "Issue #140 reproduces or does not.",
      why: "The round offered it.",
      prompt: "Reproduce issue #140.",
      actor: "captain",
    }).record;
    expect(chosen.shape?.internal_step).toBeUndefined();
    const inbox = new InboxStore(db);
    const fileIn = async (wake: TypedWake, origin: ServedWakeOrigin, title: string) => {
      inbox.enqueueWake(FIRSTMATE_RECIPIENT, wake, origin, "chosen");
      agent.pokeInbox();
      await tick();
      await toolsOf(specs)
        .get("create_task")
        ?.execute(title, { title, goal: "It is done.", user_words: title });
      session.emitTurnEnd("Filed.");
      session.resolveNextPrompt();
      await tick();
      return tasks.list().find((task) => task.title === title);
    };
    const fromReport = await fileIn(
      {
        facts: {
          kind: "report",
          task: { id: "chosen", title: "Reproduce issue #140" },
          crewmate: "crewmate",
          excerpt: "It reproduces.",
          filed: [],
          cards: [],
        },
      } as unknown as TypedWake,
      "crewmate-report",
      "Fix issue #140",
    );
    expect(fromReport?.shape?.internal_step).toBe(true);
    expect(tasks.capture.automationRun(fromReport?.id ?? "")).toEqual(RUN);
    const fromNotice = await fileIn(
      {
        facts: {
          kind: "idle-stall",
          task: { id: "chosen", title: "Reproduce issue #140" },
          crewmate: "crewmate",
          key: chosen.key,
          idleMs: 2_700_000,
          thread: false,
          nudged: true,
          wakes: 1,
        },
      } as unknown as TypedWake,
      "agent",
      "Finish reproducing issue #140",
    );
    expect(fromNotice?.shape?.internal_step).toBe(true);
    expect(tasks.capture.savedOrigin(fromNotice?.id ?? "")).toEqual(RUN);
    // The row itself stays the captain's.
    expect(tasks.get("chosen")?.shape?.internal_step).toBeUndefined();
  });

  it("names a notice about work an unnumbered run led to by its task, beside a numbered run", async () => {
    const { agent, session, specs, tasks, db } = setup({
      seedTasks: [{ id: "legacy", title: "Last month's intake round", status: "idle" }],
    });
    // Saved before runs were kept with their origin: the rule alone.
    const legacyRun = { kind: "automation", ruleId: RULE.id, name: RULE.name } as const;
    tasks.capture.saveOrigin("legacy", legacyRun);
    const inbox = new InboxStore(db);
    inbox.enqueueWake(
      FIRSTMATE_RECIPIENT,
      {
        facts: {
          kind: "scheduled",
          prompt: "run outside intake",
          catchUp: false,
          rule: RULE,
          run: 46,
        },
      },
      "scheduled",
    );
    const key = tasks.get("legacy")?.key ?? "";
    inbox.enqueueWake(
      FIRSTMATE_RECIPIENT,
      {
        facts: {
          kind: "idle-stall",
          task: { id: "legacy", title: "Last month's intake round" },
          crewmate: "crewmate",
          key,
          idleMs: 2_700_000,
          thread: false,
          nudged: true,
          wakes: 1,
        },
      } as unknown as TypedWake,
      "agent",
      "legacy",
    );
    agent.pokeInbox();
    await tick();
    const file = (origin?: string) =>
      toolsOf(specs)
        .get("create_task")
        ?.execute("file", {
          title: "Finish last month's round",
          goal: "It is done.",
          user_words: "run outside intake",
          ...(origin ? { origin } : {}),
        })
        .then(
          () => "filed",
          (refused: Error) => refused.message,
        );
    const refused = await file();
    expect(refused).toContain(`${RULE.id}#46 ("${RULE.name}")`);
    expect(refused).toContain(`${key} ("${RULE.name}")`);
    expect(refused).not.toContain(`${RULE.id} (`);
    expect(await file(key)).toBe("filed");
    const filed = tasks.list().find((task) => task.title === "Finish last month's round");
    expect(tasks.capture.automationRun(filed?.id ?? "")).toEqual(legacyRun);
    session.emitTurnEnd("Filed.");
    session.resolveNextPrompt();
    await tick();
  });

  // INF-15759: a backlog task the 2 AM sweep starts kept only the run that
  // filed it, so the sweep's merge direction never applied to its change.
  it("keeps the run that starts backlog work filed by something else", async () => {
    const sweep = { id: "r-sweep", name: "Backlog fix sweep" };
    const { agent, session, specs, tasks } = setup({
      seedTasks: [
        { id: "audit", title: "Audit the export", status: "completed" },
        { id: "fix", title: "Fix the export's dates", status: "queued" },
      ],
    });
    tasks.capture.saveOrigin("fix", { kind: "report", taskId: "audit" });
    agent.notifyOp(
      {
        facts: {
          kind: "scheduled",
          prompt: "start one backlog fix",
          catchUp: false,
          rule: sweep,
          run: 52,
        },
      },
      "scheduled",
    );
    await tick();
    await toolsOf(specs)
      .get("update_task")
      ?.execute("start", { task: tasks.get("fix")?.key, start_now: true });
    await tick();
    expect(tasks.capture.automationRun("fix")).toBeUndefined();
    expect(tasks.capture.startingRun("fix")).toEqual({
      kind: "automation",
      ruleId: sweep.id,
      name: sweep.name,
      run: 52,
    });
    session.emitTurnEnd("Started the fix.");
    session.resolveNextPrompt();
    await tick();
  });

  it("leaves work filed after the captain's own Start, or started by their message, theirs", async () => {
    const { agent, session, specs, tasks, db } = setup({
      seedTasks: [{ id: "round", title: "Outside intake round", status: "idle" }],
    });
    tasks.capture.saveOrigin("round", RUN);
    const inbox = new InboxStore(db);
    inbox.enqueueWake(
      FIRSTMATE_RECIPIENT,
      {
        facts: {
          kind: "queued-start-failed",
          task: { id: "round", title: "Outside intake round" },
          error: "No computer can take it now.",
          by: "captain",
        },
      } as unknown as TypedWake,
      "agent",
      "round",
    );
    agent.pokeInbox();
    await tick();
    const tools = toolsOf(specs);
    await tools.get("create_task")?.execute("file", {
      title: "Send the drafted replies",
      goal: "Every picked reply is posted.",
      user_words: "Send the drafted replies",
    });
    const filed = tasks.list().find((task) => task.title === "Send the drafted replies");
    expect(filed?.shape?.internal_step).toBeUndefined();
    session.emitTurnEnd("Filed.");
    session.resolveNextPrompt();
    await tick();

    // Work the host marked, which the captain then asks by message to start.
    seedTask(tasks, {
      id: "send",
      title: "Post the round's replies",
      status: "queued",
      shape: { kind: "unclear", kind_source: "none", internal_step: true },
    });
    tasks.capture.saveOrigin("send", RUN, true);
    await agent.converse("start the round's replies now");
    await tools
      .get("update_task")
      ?.execute("start", { task: tasks.get("send")?.key, start_now: true });
    await tick();
    expect(tasks.get("send")?.shape?.internal_step).toBeUndefined();
    expect(tasks.capture.automationRun("send")).toEqual(RUN);
    session.emitTurnEnd("Started.");
    session.resolveNextPrompt();
    await tick();

    // Dropped work the host marked, which the captain asks by message to start again.
    seedTask(tasks, {
      id: "thanks",
      title: "Thank the round's reporters",
      status: "queued",
      shape: { kind: "unclear", kind_source: "none", internal_step: true },
    });
    tasks.capture.saveOrigin("thanks", RUN, true);
    tasks.close("thanks", { status: "dropped", reason: "cancelled", actor: "captain" });
    await agent.converse("start the thank-yous again");
    await tools
      .get("update_task")
      ?.execute("again", { task: tasks.get("thanks")?.key, start_again: true });
    await tick();
    const fresh = tasks
      .list()
      .find((task) => task.title === "Thank the round's reporters" && task.id !== "thanks");
    expect(fresh?.status).toBe("active");
    expect(fresh?.shape?.internal_step).toBeUndefined();
    expect(tasks.capture.automationRun(fresh?.id ?? "")).toEqual(RUN);
    session.emitTurnEnd("Started again.");
    session.resolveNextPrompt();
    await tick();
  });

  it("leaves work filed while serving the captain's own Start theirs", async () => {
    const { agent, session, specs, tasks, db } = setup({
      seedTasks: [{ id: "round", title: "Outside intake round", status: "queued" }],
    });
    tasks.capture.saveOrigin("round", RUN, true);
    new InboxStore(db).enqueueWake(
      FIRSTMATE_RECIPIENT,
      {
        facts: {
          kind: "captain-start",
          task: {
            id: "round",
            key: tasks.get("round")?.key ?? "round",
            title: "Outside intake round",
          },
          move: "start",
          at: Date.now(),
        },
      },
      "agent",
      "round",
    );
    agent.pokeInbox();
    await tick();
    await toolsOf(specs).get("create_task")?.execute("file", {
      title: "Send the drafted replies",
      goal: "Every picked reply is posted.",
      user_words: "Send the drafted replies",
    });
    const filed = tasks.list().find((task) => task.title === "Send the drafted replies");
    expect(filed?.shape?.internal_step).toBeUndefined();
    expect(tasks.capture.automationLead(filed?.id ?? "")).toBeUndefined();
    session.emitTurnEnd("Filed.");
    session.resolveNextPrompt();
    await tick();
  });
});
