import type { DecisionAnswer, DecisionQuestion, DecisionState } from "@shared/decisions";
import { setCurrentLanguage } from "@shared/i18n/current";
import { afterEach, expect, it } from "vitest";
import { fakeCrewmate, setup } from "../../../tests/helpers/crewHarness";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import type { ComputerCopiesSide } from "../computers/copies";
import { nativeServing } from "../decisions/decisionModel";
import type { MergeDirection } from "../decisions/mergeQuestion";
import { READING_VOTES } from "../decisions/mergeReadings";
import { DecisionStore } from "../storage/decisionStore";
import { seedTask } from "../tasks/seedTask";
import { seedProject } from "../workspace/seedProject";
import { MergeDirections } from "./mergeDirections";

afterEach(() => setCurrentLanguage("en"));

const HEAD = "5d41402abc4b2a76b9719d911017c592ae0b7d21";

const lowMerges: MergeDirection = {
  id: "d-meter-low",
  text: "In meter, a change rated low on every risk dimension merges on its own once all checks pass.",
  revision: 1,
  origin: "captain-turn",
  heard: { from: "turn" },
  scope: "meter",
};
const undoAsks: MergeDirection = {
  id: "d-meter-undo",
  text: "In meter, a change rated high on Undo asks me before it merges.",
  revision: 1,
  origin: "captain-turn",
  heard: { from: "turn" },
  scope: "meter",
};
const sweep: MergeDirection = {
  id: "d-meter-sweep",
  text: 'In meter, a fix started by the daily 2 AM backlog fix sweep merges on its own once all checks pass, "unless any risk assessment dimension is high".',
  revision: 1,
  origin: "captain-turn",
  heard: { from: "turn" },
  scope: "meter",
};

/** A merge-directions owner whose model answers every reading merge-all-low and records what it was asked. */
function owner(directions: MergeDirection[], on = { use: true }) {
  const h = setup(fakeCrewmate());
  const project = seedProject(h.db, {
    id: "meter",
    name: "meter",
    path: scratchDir("infinitary-meter-"),
    origin: "https://github.com/octo/meter.git",
    delivery: "queue-pr",
  });
  const asked: { questions: Record<string, DecisionQuestion>; state: DecisionState }[] = [];
  const ledger = new DecisionStore(h.db);
  const merge = new MergeDirections(
    {
      ...h,
      copiesOf: () =>
        ({
          fileStats: async () => [
            { path: "src/export/format.ts", status: "M", added: 4, deleted: 1 },
          ],
        }) as unknown as ComputerCopiesSide,
    },
    {
      ledger,
      words: () => "Fix the meter export's date format.",
      directions: () => directions,
      everyDirection: () => directions,
      rule: (ruleId) =>
        ruleId === "7c1e94ab"
          ? {
              name: "Backlog fix sweep",
              spec: { kind: "daily", hour: 2, minute: 0, timeZone: "America/Los_Angeles" },
            }
          : undefined,
      models: {
        allowsUse: () => on.use,
        switchMark: () => 0,
        decide: async (_caller, state, questions): Promise<Record<string, DecisionAnswer>> => {
          asked.push({ questions, state });
          const serving = nativeServing(questions, "meter-decision-model");
          if (questions.merge)
            return {
              merge: {
                value: "unsure",
                outcome: "answered",
                version: serving.versions.merge ?? "",
              },
            };
          return {
            reading: {
              value: "merge-all-low",
              outcome: "answered",
              version: serving.versions.reading ?? "",
            },
          };
        },
      },
    },
  );
  return { h, project, merge, asked, ledger };
}

const readsOf = (asked: { questions: Record<string, DecisionQuestion>; state: DecisionState }[]) =>
  asked
    .filter((a) => a.questions.reading)
    .map((a) => JSON.parse(String(a.state.facts.direction)).id);

// The captain chose "Read each direction once, when its words are added or
// change, and keep the reading" (INF-14691): a read ahead reads each direction
// with no kept reading, so the merge offer that follows asks only its own question.
it("reads ahead each direction without a kept reading, and skips one already kept", async () => {
  const { merge, asked } = owner([lowMerges]);
  await merge.readAhead();
  expect(readsOf(asked)).toEqual(Array(READING_VOTES).fill("d:d-meter-low"));

  const directions = [lowMerges, undoAsks];
  const both = owner(directions);
  await both.merge.readAhead();
  both.asked.length = 0;
  directions.push(sweep);
  await both.merge.readAhead();
  expect(readsOf(both.asked)).toEqual(Array(READING_VOTES).fill("d:d-meter-sweep"));
});

it("reads nothing ahead while the merge use is off", async () => {
  const on = { use: false };
  const { merge, asked } = owner([lowMerges, undoAsks], on);
  await merge.readAhead();
  expect(asked).toEqual([]);
});

it("asks only the merge question at an offer once every reading was read ahead", async () => {
  const { h, project, merge, asked } = owner([lowMerges, undoAsks]);
  await merge.readAhead();
  asked.length = 0;
  const task = seedTask(h.tasks, {
    id: "export-format",
    title: "Fix the meter export's date format",
    status: "running",
    repoId: project.id,
    branch: "inf/export-format",
  });
  h.tasks.delivery.recordChangeEvidence(task.id, { headSha: HEAD });
  const record = h.tasks.get(task.id);
  if (!record) throw new Error("No task export-format");
  await merge.offer(record, undefined, {
    title: "The meter export writes dates as the utility reads them",
    body: "<p>The export's dates now follow the utility's format.</p>",
  });
  expect(asked.map((a) => Object.keys(a.questions))).toEqual([["merge"]]);
});

// A direction naming an automation, such as the captain's backlog sweep
// direction, is matched by the run's rule name and schedule, served in
// English whatever the app's language, since the run's id alone is random.
it("serves an automation run's rule name and schedule in English to the merge question", async () => {
  setCurrentLanguage("fr");
  const { h, project, merge, asked } = owner([sweep]);
  const task = seedTask(h.tasks, {
    id: "sweep-fix",
    title: "Fix the meter export's date format",
    status: "running",
    repoId: project.id,
    branch: "inf/sweep-fix",
  });
  h.tasks.capture.saveOrigin(task.id, {
    kind: "automation",
    ruleId: "7c1e94ab",
    name: "Backlog fix sweep",
    run: 12,
  });
  h.tasks.delivery.recordChangeEvidence(task.id, { headSha: HEAD });
  const record = h.tasks.get(task.id);
  if (!record) throw new Error("No task sweep-fix");
  await merge.offer(record, undefined, {
    title: "The meter export writes dates as the utility reads them",
    body: "<p>The export's dates now follow the utility's format.</p>",
  });
  const served = asked.find((a) => a.questions.merge)?.state.facts.automation_run;
  expect(JSON.parse(String(served))).toEqual({
    ruleId: "7c1e94ab",
    run: 12,
    name: "Backlog fix sweep",
    schedule: "Every day at 2:00 AM",
  });
});

// INF-15759: a backlog task the 2 AM sweep starts was filed by something
// else, so the merge question was served no sweep run and the sweep
// direction never applied. The run that started the work is served.
it("serves the run that started a backlog task, not only the one that filed it", async () => {
  const { h, project, merge, asked } = owner([sweep]);
  const reporter = seedTask(h.tasks, {
    id: "export-audit",
    title: "Audit the meter export",
    status: "completed",
    repoId: project.id,
  });
  const task = seedTask(h.tasks, {
    id: "backlog-fix",
    title: "Fix the meter export's date format",
    status: "running",
    repoId: project.id,
    branch: "inf/backlog-fix",
  });
  h.tasks.capture.saveOrigin(task.id, { kind: "report", taskId: reporter.id });
  h.tasks.capture.saveStartedRun(task.id, {
    kind: "automation",
    ruleId: "7c1e94ab",
    name: "Backlog fix sweep",
    run: 31,
  });
  h.tasks.delivery.recordChangeEvidence(task.id, { headSha: HEAD });
  const record = h.tasks.get(task.id);
  if (!record) throw new Error("No task backlog-fix");
  await merge.offer(record, undefined, {
    title: "The meter export writes dates as the utility reads them",
    body: "<p>The export's dates now follow the utility's format.</p>",
  });
  const served = asked.find((a) => a.questions.merge)?.state.facts.automation_run;
  expect(JSON.parse(String(served))).toEqual({
    ruleId: "7c1e94ab",
    run: 31,
    name: "Backlog fix sweep",
    schedule: "Every day at 2:00 AM",
  });
});
