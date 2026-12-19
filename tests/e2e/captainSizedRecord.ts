/**
 * INF-2394: fixture ownership follows the product reader.
 * @journey-area src/core/tasks/
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { performance } from "node:perf_hooks";
import { appPathsFor } from "../../src/core/paths";
import { CardStore } from "../../src/core/storage/cardStore";
import { openDatabase } from "../../src/core/storage/db";
import { seedTask } from "../../src/core/tasks/seedTask";
import { TaskService } from "../../src/core/tasks/taskService";
import { TEMP_DIR_NAME } from "../../src/core/tasks/taskTemp";
import { seedProject } from "../../src/core/workspace/seedProject";
import type { ChangePresentationRecord } from "../../src/shared/changePresentation";
import { changePresentationSchema } from "../../src/shared/changePresentation";
import type { CheckRepairLedger } from "../../src/shared/checkRepair";
import type { CheckSnapshot } from "../../src/shared/checkSnapshot";
import type { LiveValidation } from "../../src/shared/liveValidation";
import { liveValidationSchema } from "../../src/shared/liveValidation";
import type { WorkShape } from "../../src/shared/routingPolicy";
import { BOARD_RECENT_MS } from "../../src/shared/tasks";
import { TERMINAL_HOME_ID } from "../../src/shared/terminalStep";
import { seedDelivery, seedProgressLines } from "../helpers/taskDelivery";

/**
 * A saved record the size and shape of the captain's own, for the freeze
 * journey (main-thread-freeze.spec.ts; INF-2061's plan, "seeds a record of
 * your size"), its at-rest timing of the places the app repeats
 * (recordPlaces.ts) and the latency measure. Each count is a reading of the
 * captain's record, never a guess:
 *
 * - INF-15578's reading of a copy of the captain's record, taken because
 *   every place it timed ran 2 to 200 times faster on this record when it
 *   held 7,847 tasks with 13 live: 21,205 tasks and 909,810 events; 1,487
 *   live tasks, 79 of them started and 76 of those with a crewmate's
 *   folder; 3,202 tasks live work holds through what it was filed from,
 *   waits on, builds on, carries on or retries; 11,547 links, 2,932 of them
 *   between rows the board shows; 7,240 references; 30 projects; 40 open
 *   cards in a 973,010-byte push; a board of 4,187 rows whose goals hold
 *   7,892,555 characters and whose delivery facts hold 8,361,507, four of
 *   them a step that runs in the captain's terminal;
 * - 33 open messages in 13 chains (INF-2061's reading);
 * - INF-3896's reading, taken because a record with none of it ran every
 *   suspect path under 40 ms while the captain's paused the app: closed
 *   goals, cards with the offers that carry their words, the delivery
 *   records a closed board row carries (its change story, live validation
 *   and CI repair), the open cards that name earlier work, and the heaviest
 *   task record;
 * - INF-4224's reading of what makes each task heavier to read: the work
 *   shape a started task carries (its routing, its contract and its
 *   placement request), the delivery evidence and the required-action
 *   offers a crewmate's card leaves, the tasks the captain's required
 *   actions filed;
 * - INF-4224's column sizes of the task tables, taken because a record with
 *   all of the above still read every task three times faster than the
 *   captain's: every task's brief, the closed tasks' final reports and the
 *   words the delivery evidence holds.
 *
 * The earlier readings were taken on a smaller record and stay as they were
 * read; no reading scales them. Only counts and sizes come from the
 * captain's record; every word is made here. Every row goes through the
 * stores the app writes with (`seedTask`, `TaskService`, `CardStore`,
 * `seedProject`, and `seedDelivery` for the delivery records), so the record
 * holds what the app itself writes: the events are a crewmate's progress
 * lines, the most common event the app records.
 */
export const CAPTAIN_RECORD = {
  taskEvents: 909_810,
  tasks: 21_205,
  /** Open and started tasks; the started ones, and those with a crewmate's folder. */
  live: 1_487,
  active: 79,
  crewFolders: 76,
  /** Tasks live work holds (`heldByLiveWork`), the live tasks among them. */
  held: 3_202,
  openMessages: 33,
  chains: 13,
  /** Every closed task's goal off the board together, and the longest goal, the board's. */
  goalChars: 2_202_275,
  longestGoal: 333_951,
  /** Closed cards, each with the offer that put it up, and their words together. */
  cards: 6_449,
  cardBodyChars: 66_786_785,
  /** Links between tasks, those between rows the board shows, and references. */
  links: 11_547,
  boardLinks: 2_932,
  references: 7_240,
  projects: 30,
  /** Rows on the full task board: the live tasks plus the week's closed work. */
  boardRows: 4_187,
  /** The board rows' goals, and their delivery facts as the board sends them. */
  boardGoalChars: 7_892_555,
  boardDeliveryChars: 8_361_507,
  /** Board rows whose delivery holds a step that runs in the captain's terminal. */
  terminalMarks: 4,
  /** What the board's closed rows keep beside it in delivery records, part by part. */
  delivery: { presentation: 9_059_061, liveValidation: 5_201_750, ciRepair: 1_769_421 },
  /** Open cards, the push that carries them, and the earlier work they name. */
  openCards: 40,
  openCardBytes: 973_010,
  openCardKeys: 17,
  openCardKeysOffBoard: 15,
  /** The heaviest task record: the card offers opening it reads. */
  heaviestOffers: 248,
  /** Closed tasks carrying each part of a started task's work shape. */
  shapes: { routing: 6_738, contract: 6_081, placementRequest: 3_169 },
  /** Closed tasks whose delivery evidence names the change's mode and version. */
  deliveryEvidence: 6_030,
  /** Closed tasks whose card declared required actions, most of them none. */
  requiredActionOffers: 1_727,
  /** The tasks the captain's required actions filed, each done. */
  requiredActionTasks: 67,
  /** Every task's brief together. */
  promptChars: 33_787_959,
  /** Closed tasks with a final report, and those reports together. */
  outcomes: 6_670,
  outcomeChars: 16_285_597,
  /** Delivery evidence rows that carry more than the mode and version, and their words together. */
  evidenceRows: 3_680,
  evidenceChars: 46_522_443,
} as const;

const HOUR_MS = 60 * 60 * 1000;

/**
 * Rows written in one transaction before the seed hands the event loop a
 * turn. The one writer prepares its statements on every call, and
 * better-sqlite3 frees a statement only on a turn after the garbage
 * collector finds it unused, so a seed that wrote INF-2059's 160,094 events in one
 * synchronous call held every statement it had prepared until it returned,
 * several gigabytes in the test's worker, and the Linux runner ended the
 * freeze journey with "worker process exited unexpectedly (signal=SIGKILL)".
 * Yielding each thousand writes keeps the worker near its starting size.
 */
export const WRITES_PER_TURN = 1_000;

const aTurn = () => new Promise<void>((resolve) => setImmediate(resolve));

const WORDS =
  "the change keeps each check honest and reads only the rows it needs while the board stays current for the captain who reviews every story before a merge and the crew records what it verified with pictures logs and the steps it took to show the work end to end".split(
    " ",
  );

/** Plain words, exactly `chars` long, varied by `salt`. */
export function prose(chars: number, salt = 0): string {
  const parts: string[] = [];
  let length = 0;
  for (let index = salt; length < chars; index += 7) {
    const word = WORDS[index % WORDS.length] as string;
    parts.push(word);
    length += word.length + 1;
  }
  return parts.join(" ").slice(0, chars);
}

/** `total` split into `count` whole shares that add up to it exactly. */
function share(total: number, count: number, index: number): number {
  return Math.floor((total * (index + 1)) / count) - Math.floor((total * index) / count);
}

const commit = (seed: string) => createHash("sha1").update(seed).digest("hex");

/** Plain words of `chars` characters in all, as entries of at most 4,000 each (the story's limit). */
function entries(chars: number, salt: number): string[] {
  const out: string[] = [];
  for (let left = chars; left > 0; left -= 4_003)
    out.push(prose(Math.min(left, 4_000), salt + out.length));
  return out;
}

/** A change story of about `chars` characters as saved, in the shape the app saves. */
function story(taskId: string, chars: number): ChangePresentationRecord {
  const rating = (salt: number) => ({ level: "low" as const, why: prose(60, salt) });
  const shaped = (verification: string[]) =>
    changePresentationSchema.parse({
      version: 2,
      taskId,
      revision: 1,
      destination: {
        host: "github.com",
        projectId: 1,
        fullName: "example/project",
        visibility: "public",
      },
      title: "fix: keep the board current",
      base: commit(`${taskId}-base`),
      head: commit(`${taskId}-head`),
      why: [prose(300, 1)],
      whatChanged: [prose(200, 2), prose(200, 3)],
      before: [prose(200, 4)],
      after: [prose(200, 5)],
      views: [],
      noPicture: prose(160, 6),
      checked: [{ check: prose(100, 7), result: prose(160, 8) }],
      verification,
      risk: {
        blast: rating(10),
        behavior: rating(11),
        undo: rating(12),
        evidence: rating(13),
        sensitivity: rating(14),
        novelty: rating(15),
        deps: rating(16),
      },
      requiredActions: [],
      unfinished: [],
      projectText: "",
      assets: [],
      pictures: [],
    });
  const rest = chars - JSON.stringify({ revisions: [shaped([])], receipts: [] }).length;
  return { revisions: [shaped(entries(rest, 17))], receipts: [] };
}

function validation(taskId: string, chars: number, at: number): LiveValidation {
  const head = commit(`${taskId}-head`);
  const part = Math.max(1, Math.floor((chars - 700) / 8));
  const words = (salt: number) => prose(Math.min(part, 4_000), salt);
  const scenario = {
    id: "board-current",
    source: "the task's goal",
    importance: "required" as const,
    action: words(21),
    expected: words(22),
    adverse: words(23),
    environment: words(24),
    signal: words(25),
    boundary: words(26),
  };
  return liveValidationSchema.parse({
    scenarioRevision: 1,
    scenarios: [scenario],
    plans: [{ revision: 1, reason: prose(80, 27), scenarios: [], at }],
    runs: [
      {
        kind: "run",
        id: "run-1",
        head,
        scenarioRevision: 1,
        revision: 1,
        deviceId: null,
        at,
        completion: "complete",
        verdict: "go",
        reason: prose(80, 28),
        observations: [
          {
            scenario: "board-current",
            result: "pass",
            live: true,
            actual: words(29),
            evidence: [],
            standIns: [],
            unproven: [],
            attempted: [],
          },
        ],
        evidence: [],
      },
    ],
    reviews: [],
    permissions: [],
  });
}

function repair(taskId: string, chars: number, at: number): CheckRepairLedger {
  const headSha = commit(`${taskId}-head`);
  const evidence = prose(Math.max(1, Math.floor((chars - 400) / 2)), 31);
  return {
    failures: [{ headSha, checks: ["typecheck-lint-build"] }],
    diagnoses: [
      { headSha, check: "typecheck-lint-build", classification: "own-regression", evidence, at },
    ],
    repairs: [
      {
        id: "repair-1",
        sourceHead: headSha,
        headSha: commit(`${taskId}-repaired`),
        check: "typecheck-lint-build",
        evidence: prose(Math.max(1, chars - 400 - evidence.length), 32),
        outcome: "passed",
      },
    ],
  };
}

/** Runs `write` with the clock reading `at`, for the store that reads `Date.now` itself. */
function atTime<T>(at: number, write: () => T): T {
  const real = Date.now;
  Date.now = () => at;
  try {
    return write();
  } finally {
    Date.now = real;
  }
}

/**
 * A CI reading of about `chars` characters as the board sends it, the
 * delivery fact a long record's board rows carry most of: one item per
 * check the change ran, each named in made-up words.
 */
function checks(taskId: string, chars: number): CheckSnapshot {
  const items: CheckSnapshot["items"] = [];
  const base = JSON.stringify({
    checks: { headSha: commit(`${taskId}-head`), items: [], absenceDeclared: false },
  }).length;
  for (let left = chars - base, index = 0; left > 0; index += 1) {
    const name = `${WORDS[index % WORDS.length]} ${WORDS[(index * 7 + 3) % WORDS.length]} ${index}`;
    const item = { name, state: index % 11 === 0 ? ("skipped" as const) : ("success" as const) };
    items.push(item);
    left -= JSON.stringify(item).length + 1;
  }
  return { headSha: commit(`${taskId}-head`), items, absenceDeclared: false };
}

/** The ways live work holds a closed task, as `heldByLiveWork` follows them. */
type Hold = "filed-from" | "waits-on" | "replaced-by" | "basis" | "retry-of";
/** Every way, for a live holder; a closed holder reads its references only with a shape, so links alone. */
const LIVE_HOLDS: readonly Hold[] = ["filed-from", "waits-on", "basis", "replaced-by", "retry-of"];
const CLOSED_HOLDS: readonly Hold[] = ["filed-from", "waits-on", "replaced-by"];

/** How long each part of the seed took, in milliseconds, printed by the journeys that seed it. */
export type SeedPhases = Record<string, number>;

/**
 * Writes the record into `userDataDir` and answers the ids of the tasks the
 * open messages are about, the heaviest record, the started tasks and how
 * long each part of the seed took. Older work is closed, as most of a long
 * record is, the newest of it within the board's week. The live work waits
 * in the backlog, on other live work or for the captain's merge, so no
 * crewmate starts. It writes in transactions of `WRITES_PER_TURN` rows and
 * gives the event loop a turn between them, and refuses a record whose
 * counts differ from `CAPTAIN_RECORD`.
 */
export async function seedCaptainSizedRecord(
  userDataDir: string,
  now = Date.now(),
): Promise<{
  chainTasks: string[];
  heaviestTask: string;
  activeTasks: string[];
  phases: SeedPhases;
}> {
  const phases: SeedPhases = {};
  let phaseAt = performance.now();
  const phase = (name: string) => {
    const at = performance.now();
    phases[name] = Math.round(at - phaseAt);
    phaseAt = at;
  };
  const db = openDatabase(userDataDir);
  const paths = appPathsFor(userDataDir);
  try {
    let clock = now;
    const tasks = new TaskService({ db, strict: true, now: () => clock });
    tasks.delivery.terminalComputers.set(() => [
      { id: TERMINAL_HOME_ID, name: "Home", opens: true },
    ]);
    const cards = new CardStore(db);
    const chainTasks: string[] = [];
    const activeTasks: string[] = [];
    const ids: string[] = [];
    const keys: string[] = [];
    const inTurns = async (from: number, to: number, write: (index: number) => void) => {
      for (let first = from; first < to; first += WRITES_PER_TURN) {
        const last = Math.min(first + WRITES_PER_TURN, to);
        db.transaction(() => {
          for (let index = first; index < last; index += 1) write(index);
        })();
        await aTurn();
      }
    };
    const R = CAPTAIN_RECORD;
    // The projects the work belongs to, each a folder of its own on this
    // computer, kept there with no place it lives.
    const projects = Array.from({ length: R.projects }, (_, index) => {
      const name = `project${index}`;
      const path = join(userDataDir, "projects", name);
      execFileSync("git", ["init", "--quiet", "--initial-branch=main", path], { stdio: "pipe" });
      execFileSync(
        "git",
        ["-C", path, "-c", "user.name=Test", "-c", "user.email=test@localhost", "commit"].concat([
          "--quiet",
          "--allow-empty",
          "-m",
          "chore: start the project",
        ]),
        { stdio: "pipe" },
      );
      seedProject(db, {
        id: `repo-${name}`,
        name,
        path,
        setupKind: "init",
        origin: null,
        runsOn: null,
        delivery: "local-only",
        addedAt: now - (R.projects - index) * 24 * HOUR_MS,
      });
      return { id: `repo-${name}`, path };
    });
    phase("projects");
    // The required actions file the rest of the captain's tasks themselves.
    const seeded = R.tasks - R.requiredActionTasks;
    const closed = seeded - R.live;
    // The live work is the newest: the chains' tasks first, then the rest of
    // the backlog, then the started work.
    const firstActive = seeded - R.active;
    const isLive = (index: number) => index >= closed;
    const isChain = (index: number) => isLive(index) && index < closed + R.chains;
    const isActive = (index: number) => index >= firstActive;
    // The board's week holds the newest closed work, one close every
    // `spacing`, and the older work closed before it at the same pace.
    const boardClosed = R.boardRows - R.live;
    const spacing = BOARD_RECENT_MS / (boardClosed + 1);
    const closedAt = (index: number) => now - (closed - index) * spacing;
    const firstOnBoard = closed - boardClosed;
    const onBoard = (index: number) => index >= firstOnBoard;
    // The board's closed rows keep their delivery parts beside the board;
    // the older evidence rows keep the rest of the evidence's words as a
    // change story.
    const boardEvidence = R.delivery.presentation + R.delivery.liveValidation + R.delivery.ciRepair;
    const olderEvidence = R.evidenceRows - boardClosed;
    const longest = closed - 1;
    // The board's rows share its goals, the longest among them; the closed
    // work off the board shares the rest of the earlier reading's goals.
    const boardGoal = (index: number) =>
      index === longest
        ? R.longestGoal
        : share(
            R.boardGoalChars - R.longestGoal,
            R.boardRows - 1,
            index > longest ? index - firstOnBoard - 1 : index - firstOnBoard,
          );
    const goalEach = (index: number) =>
      onBoard(index) ? boardGoal(index) : share(R.goalChars - R.longestGoal, firstOnBoard, index);
    // The board's delivery facts: the closed rows' and the started work's.
    const deliveryRows = boardClosed + R.active;
    const deliveryEach = (index: number) =>
      share(
        R.boardDeliveryChars,
        deliveryRows,
        isActive(index) ? boardClosed + index - firstActive : index - firstOnBoard,
      );
    // The newest closed work carries each part of the work shape and the
    // delivery evidence, as work started since those records began does.
    const newest = (index: number) => closed - 1 - index;
    const shape = (index: number, at: number): WorkShape | undefined =>
      isLive(index) || newest(index) < R.shapes.routing
        ? {
            kind: "implement",
            kind_source: "classifier",
            rigor: "standard",
            autonomy: false,
            intelligence: "high",
            ...(isLive(index) || newest(index) < R.shapes.contract
              ? { deliverable: "change" as const }
              : {}),
            ...(isLive(index) || newest(index) < R.shapes.placementRequest
              ? { start_wait_since: { policy: at - HOUR_MS } }
              : {}),
          }
        : undefined;
    // What live work holds: each live task one closed task, and the rest of
    // the held tasks one step further, through a closed task already held.
    // The held closed tasks are spread over the whole history, newest first,
    // so each is written before the task that holds it.
    const heldClosed = R.held - R.live;
    const held = Array.from(
      { length: heldClosed },
      (_, step) => closed - 1 - Math.floor((step * closed) / heldClosed),
    );
    const heldSet = new Set(held);
    const holderOf = (step: number) =>
      step < R.live ? closed + step : (held[step - R.live] as number);
    const holdOf = (step: number): Hold =>
      step < R.live
        ? (LIVE_HOLDS[step % LIVE_HOLDS.length] as Hold)
        : (CLOSED_HOLDS[step % CLOSED_HOLDS.length] as Hold);
    // A live holder names what it builds on or retries in its shape.
    const named = new Map<number, { field: "basis" | "escalate_from"; index: number }>();
    for (let step = 0; step < R.live; step += 1) {
      const hold = holdOf(step);
      if (hold === "basis" || hold === "retry-of")
        named.set(holderOf(step), {
          field: hold === "basis" ? "basis" : "escalate_from",
          index: held[step] as number,
        });
    }
    // The other references sit on the closed work no live work holds, each
    // naming earlier work: what it built on, the branch it started from and
    // the attempt it retried, in that order across the shaped closed work.
    const free = Array.from({ length: closed }, (_, offset) => closed - 1 - offset).filter(
      (index) => !heldSet.has(index) && newest(index) < R.shapes.routing && index >= 8 * R.projects,
    );
    const references = new Map<
      number,
      Partial<Record<"basis" | "branch_from" | "escalate_from", number>>
    >();
    const freeReferences = R.references - named.size;
    for (let slot = 0; slot < freeReferences; slot += 1) {
      const index = free[slot % free.length] as number;
      const field = (["basis", "branch_from", "escalate_from"] as const)[
        Math.floor(slot / free.length)
      ];
      if (!field) throw new Error("The closed work holds too few places for the references.");
      references.set(index, {
        ...references.get(index),
        // Earlier work in its own project, where a branch can start.
        [field]: index - R.projects * (1 + (slot % 7)),
      });
    }
    // The backlog's newer half waits to start on other backlog work.
    const firstWaiter = closed + R.chains + Math.floor((firstActive - closed - R.chains) / 2);
    const waiting = (index: number) => index >= firstWaiter && index < firstActive;
    // The required-action offers spread over the closed work, the one in
    // `offers` of them that declared an action among the work older than
    // the board's week, so the tasks they file keep the board's own count.
    const offerRank = (index: number) => Math.floor((index * R.requiredActionOffers) / closed);
    const offers = (index: number) => offerRank(index + 1) !== offerRank(index);
    const olderOffers = offerRank(firstOnBoard);
    const declares = (index: number) => {
      const rank = offerRank(index);
      return (
        offers(index) &&
        rank < olderOffers &&
        Math.floor(((rank + 1) * R.requiredActionTasks) / olderOffers) !==
          Math.floor((rank * R.requiredActionTasks) / olderOffers)
      );
    };
    // The started work's newest few wait on a step that runs in the captain's terminal.
    const terminal = (index: number) => index >= seeded - R.terminalMarks;
    await inTurns(0, seeded, (index) => {
      const id = `history-${index}`;
      const live = isLive(index);
      const at = live ? now - HOUR_MS : closedAt(index);
      clock = at - HOUR_MS;
      const base = shape(index, at);
      const holds = named.get(index);
      const refs = references.get(index);
      const nameOf = (other: number) => keys[other] as string;
      const workShape: WorkShape | undefined = base && {
        ...base,
        ...(holds ? { [holds.field]: nameOf(holds.index) } : {}),
        ...(refs?.basis !== undefined ? { basis: nameOf(refs.basis) } : {}),
        ...(refs?.branch_from !== undefined ? { branch_from: nameOf(refs.branch_from) } : {}),
        ...(refs?.escalate_from !== undefined ? { escalate_from: nameOf(refs.escalate_from) } : {}),
      };
      const project = projects[index % projects.length] as { id: string; path: string };
      // A started task with a crewmate's folder has its working copy too.
      const folders = isActive(index) && index - firstActive < R.crewFolders;
      const worktreeDir = join(paths.worktreesDir, id);
      const branch = `inf/piece-${index}`;
      if (folders)
        execFileSync(
          "git",
          ["-C", project.path, "worktree", "add", "--quiet", "-b", branch, worktreeDir],
          {
            stdio: "pipe",
          },
        );
      const record = seedTask(tasks, {
        id,
        title: `Earlier work ${index}`,
        prompt: prose(share(R.promptChars, seeded, index), index + 5),
        repoId: project.id,
        status: isActive(index) ? "completed" : live ? "queued" : "completed",
        ...(live && !isActive(index) && !waiting(index)
          ? { startPolicy: "on-request" as const }
          : {}),
        ...(waiting(index)
          ? {
              blockedBy: [
                ids[
                  closed + R.chains + ((index - firstWaiter) % (firstWaiter - closed - R.chains))
                ] as string,
              ],
            }
          : {}),
        intent: { goal: prose(goalEach(index), index), userWords: "" },
        ...(workShape ? { shape: workShape } : {}),
        ...(isActive(index)
          ? {
              repoDir: project.path,
              ...(folders ? { worktreeDir, branch } : {}),
              outcome: prose(share(R.outcomeChars, R.outcomes, index % R.outcomes), index + 9),
            }
          : !live && newest(index) < R.outcomes
            ? { outcome: prose(share(R.outcomeChars, R.outcomes, newest(index)), index + 9) }
            : {}),
        createdAt: clock,
      });
      keys.push(record.key ?? id);
      if (isActive(index)) {
        if (folders)
          for (const part of [TEMP_DIR_NAME, "evidence"])
            mkdirSync(join(paths.crewmatesDir, id, part), { recursive: true });
        seedDelivery(tasks, id, {
          mode: "local-only",
          headSha: commit(`${id}-head`),
          checks: checks(id, deliveryEach(index)),
        });
        if (terminal(index))
          tasks.delivery.declareRequiredActions(id, {
            cardId: `terminal-card-${index}`,
            offerId: `terminal-offer-${index}`,
            head: commit(`${id}-head`),
            actions: [
              {
                id: "rebuild",
                target: "the home computer",
                title: `Rebuild piece ${index} on the home computer`,
                consequence: prose(80, index),
                instructions: [prose(60, index + 1)],
                criterion: prose(80, index + 3),
                prerequisites: [],
                completion: { kind: "terminal" },
                terminal: { command: `make piece-${index}`, on: [TERMINAL_HOME_ID] },
              },
            ],
          });
        activeTasks.push(id);
      }
      if (!live && newest(index) < R.deliveryEvidence) {
        const part = index - firstOnBoard;
        seedDelivery(tasks, id, {
          mode: "local-only",
          headSha: commit(`${id}-head`),
          ...(onBoard(index)
            ? {
                presentation: story(id, share(R.delivery.presentation, boardClosed, part)),
                liveValidation: validation(
                  id,
                  share(R.delivery.liveValidation, boardClosed, part),
                  at,
                ),
                ciRepair: repair(id, share(R.delivery.ciRepair, boardClosed, part), at),
                checks: checks(id, deliveryEach(index)),
              }
            : newest(index) < R.evidenceRows
              ? {
                  presentation: story(
                    id,
                    share(
                      R.evidenceChars - boardEvidence,
                      olderEvidence,
                      newest(index) - boardClosed,
                    ),
                  ),
                }
              : {}),
        });
      }
      clock = at;
      if (!live && offers(index)) {
        const action = declares(index)
          ? [
              {
                id: "install",
                target: "the work computer",
                title: `Install piece ${index} on the work computer`,
                consequence: prose(80, index),
                instructions: [prose(60, index + 1), prose(60, index + 2)],
                criterion: prose(80, index + 3),
                prerequisites: [],
                completion: { kind: "manual" as const, label: "I installed it" },
              },
            ]
          : [];
        tasks.delivery.declareRequiredActions(
          id,
          {
            cardId: `history-offer-card-${index}`,
            offerId: `history-offer-${index}`,
            head: commit(`${id}-head`),
            actions: action,
          },
          action.length > 0,
        );
        for (const filed of tasks.listWithRequirementFrom(id, [])) {
          const shown = tasks.delivery.presentCaptainAction(filed.id);
          if (
            !shown ||
            !tasks.delivery.completeCaptainAction(filed.id, shown.generation, "confirmed")
          )
            throw new Error(`The required action ${filed.id} filed could not be confirmed`);
        }
      }
      if (!live)
        tasks.close(
          id,
          index % 7 === 0
            ? { status: "dropped", reason: "cancelled", actor: "host" }
            : { status: "done", reason: "finished", actor: "host" },
        );
      if (isChain(index)) chainTasks.push(id);
      ids.push(id);
    });
    clock = now;
    phase("tasks");
    // The heaviest record is the newest closed work, so a journey can open it from the board.
    const heaviestTask = ids[longest - 1] as string;
    // Closed cards, each put up by its offer and answered: the heaviest
    // record's first, then one by one over the rest of the closed work.
    const cardOwner = (index: number) =>
      index < R.heaviestOffers ? heaviestTask : (ids[index % closed] as string);
    await inTurns(0, R.cards, (index) => {
      const taskId = cardOwner(index);
      const createdAt = Math.min(now, (tasks.get(taskId)?.createdAt ?? now) + index);
      const body = `<p>${prose(share(R.cardBodyChars, R.cards, index) - 7, index)}</p>`;
      const id = `history-card-${index}`;
      const offerId = `${id}-offer`;
      const actions = [
        { id: "later", label: "Not now", variant: "ghost" as const },
        { id: "go", label: "Go ahead", variant: "primary" as const, default: true },
      ];
      cards.upsert({
        id,
        taskId,
        author: "crewmate",
        priority: 30,
        title: `Earlier choice ${index}`,
        meta: "crewmate",
        body,
        actions,
        status: "ready",
        createdAt,
        lifecycleId: id,
        offerId,
      });
      cards.observe({
        id: offerId,
        kind: "offer",
        cardId: id,
        lifecycleId: id,
        taskId,
        at: createdAt,
        actor: "crewmate",
        source: "tool",
        offerId,
        payload: {
          basis: "emitted",
          fingerprint: createHash("sha256").update(body).digest("hex"),
          author: "crewmate",
          title: `Earlier choice ${index}`,
          meta: "crewmate",
          body,
          actions,
        },
      });
      atTime(createdAt + 60_000, () => cards.resolve(id, "go"));
    });
    phase("closed cards");
    // The links that hold closed work for live work, each the way its step names.
    const holdLinks: [string, string, "discovered-from" | "blocks" | "replaced-by"][] = [];
    for (let step = 0; step < heldClosed; step += 1) {
      const holder = ids[holderOf(step)] as string;
      const target = ids[held[step] as number] as string;
      const hold = holdOf(step);
      if (hold === "filed-from") holdLinks.push([holder, target, "discovered-from"]);
      else if (hold === "waits-on") holdLinks.push([target, holder, "blocks"]);
      else if (hold === "replaced-by") holdLinks.push([target, holder, "replaced-by"]);
    }
    const shown = (id: string) => onBoard(ids.indexOf(id));
    const linkedOnBoard =
      holdLinks.filter(([from, to]) => shown(from) && shown(to)).length +
      (firstActive - firstWaiter);
    // The rest of the links relate work to other work: first between rows
    // the board shows, then between older closed work, each to the work
    // before it, then to the work two before it, and so on, so no two are
    // the same. Each filed required action already links its task to the
    // work that declared it.
    const related =
      R.links - R.requiredActionTasks - holdLinks.length - (firstActive - firstWaiter);
    const relatedOnBoard = R.boardLinks - linkedOnBoard;
    const between = (from: number, to: number, index: number): [string, string] => {
      const span = to - from;
      const step = 1 + Math.floor(index / span);
      const at = index % span;
      return [ids[from + at] as string, ids[from + ((at + step) % span)] as string];
    };
    await inTurns(0, holdLinks.length + related, (index) => {
      if (index < holdLinks.length) {
        const [from, to, type] = holdLinks[index] as (typeof holdLinks)[number];
        tasks.graph.link(from, to, type, "host");
        return;
      }
      const at = index - holdLinks.length;
      const [from, to] =
        at < relatedOnBoard
          ? between(firstOnBoard, seeded, at)
          : between(0, firstOnBoard, at - relatedOnBoard);
      tasks.graph.link(from, to, "related", "host");
    });
    phase("links");
    // The open cards, on the live work, name earlier work: most of it
    // closed before the board's week, the rest within it.
    const named17 = Array.from({ length: R.openCardKeys }, (_, index) => {
      const at =
        index < R.openCardKeysOffBoard
          ? Math.floor((firstOnBoard * (index + 1)) / (R.openCardKeysOffBoard + 1))
          : longest - 2 - index;
      return keys[at] as string;
    });
    db.transaction(() => {
      for (let index = 0; index < R.openCards; index += 1) {
        const names = named17.filter((_, at) => at % R.openCards === index);
        const lead = names.length ? `<p>This builds on ${names.join(", ")}.</p>` : "";
        // The push's share, less the rest of the card's fields.
        const words = share(R.openCardBytes, R.openCards, index) - 400 - lead.length;
        // Half wait on the started work's merge, half on a plan in the backlog.
        const taskId =
          index % 2 === 0
            ? activeTasks[index % activeTasks.length]
            : chainTasks[index % chainTasks.length];
        cards.upsert({
          id: `open-card-${index}`,
          taskId: taskId as string,
          author: "crewmate",
          priority: 30,
          title: `Plan for piece ${index}`,
          meta: "crewmate",
          body: `${lead}<p>${prose(words - 7, index)}</p>`,
          actions: [],
          status: "ready",
          createdAt: now - (R.openCards - index) * 60_000,
        });
      }
    })();
    // Each open message is about one chain's task: the first one starts the
    // chain, and every later one about the same work joins it.
    await inTurns(0, R.openMessages, (index) => {
      const askId = `open-message-${index}`;
      const taskId = chainTasks[index % R.chains] as string;
      tasks.capture.openAsk({
        id: askId,
        text: `How is piece ${index} going?`,
        at: now - (R.openMessages - index) * 60_000,
      });
      tasks.capture.attachAsk(askId, taskId, "tool:spawn_task");
      tasks.capture.closeAsk(askId, "closed");
      tasks.capture.setAskDelivery(askId, "covered");
    });
    phase("open cards and messages");
    // The rest of the history: progress lines spread over every task. A
    // timeline past its cap folds its oldest lines into one, so the seed
    // writes until the count is the captain's.
    const events = () =>
      (db.prepare("SELECT COUNT(*) AS n FROM task_events").get() as { n: number }).n;
    for (
      let written = 0, left = R.taskEvents - events();
      left > 0;
      left = R.taskEvents - events()
    ) {
      const from = written;
      written += left;
      for (let first = from; first < written; first += WRITES_PER_TURN) {
        seedProgressLines(
          tasks,
          Array.from({ length: Math.min(WRITES_PER_TURN, written - first) }, (_, offset) => {
            const index = first + offset;
            return {
              taskId: ids[index % ids.length] as string,
              at: now - (written - index),
              text: `Checked part ${index} of the change.`,
            };
          }),
        );
        await aTurn();
      }
    }
    phase("events");
    const count = (sql: string) => (db.prepare(sql).get() as { n: number }).n;
    const counts = {
      taskEvents: events(),
      tasks: count("SELECT COUNT(*) AS n FROM tasks"),
      live: tasks.listLive().length,
      active: tasks.listActive().length,
      held: tasks.heldByLiveWork().size,
      cards: count("SELECT COUNT(*) AS n FROM cards WHERE resolved_at IS NOT NULL"),
      openCards: cards.listOpen().length,
      links: count("SELECT COUNT(*) AS n FROM task_links"),
      references: count("SELECT COUNT(*) AS n FROM task_references"),
      projects: count("SELECT COUNT(*) AS n FROM repos"),
      offers: count(
        "SELECT COUNT(*) AS n FROM task_permissions WHERE required_action_offer_json IS NOT NULL",
      ),
      filed: count(
        "SELECT COUNT(*) AS n FROM task_permissions WHERE captain_action_json IS NOT NULL",
      ),
    };
    const expected = {
      taskEvents: R.taskEvents,
      tasks: R.tasks,
      live: R.live,
      active: R.active,
      held: R.held,
      cards: R.cards,
      openCards: R.openCards,
      links: R.links,
      references: R.references,
      projects: R.projects,
      offers: R.requiredActionOffers + R.terminalMarks,
      filed: R.requiredActionTasks,
    };
    const off = Object.entries(expected).filter(
      ([name, value]) => counts[name as keyof typeof counts] !== value,
    );
    if (off.length > 0)
      throw new Error(
        `The seeded record differs from the captain's: ${off
          .map(([name, value]) => `${counts[name as keyof typeof counts]} ${name}, not ${value}`)
          .join("; ")}.`,
      );
    phase("count check");
    return { chainTasks, heaviestTask, activeTasks, phases };
  } finally {
    db.close();
  }
}
