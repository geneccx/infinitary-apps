import { copyFileSync, existsSync, mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import {
  carriesTerminalStep,
  terminalStepFor,
} from "../../src/core/connection/terminalStepCompatibility";
import { CrewSupervisor } from "../../src/core/orchestrator/crewSupervisor";
import { FirstmateAgent } from "../../src/core/orchestrator/firstmateAgent";
import { TICK_PERIOD_MS, Ticker } from "../../src/core/orchestrator/ticker";
import { appPathsFor, crewmateTempDir } from "../../src/core/paths";
import type { ModelRuntime } from "../../src/core/pi/types";
import { type TaskTies, tiedMachines } from "../../src/core/placed/machineTies";
import { CardStore } from "../../src/core/storage/cardStore";
import { openDatabase } from "../../src/core/storage/db";
import { InboxStore } from "../../src/core/storage/inboxStore";
import { SettingsStore } from "../../src/core/storage/settingsStore";
import { ClosedTaskFiles } from "../../src/core/tasks/closedTaskFiles";
import { TaskProtocol } from "../../src/core/tasks/taskProtocol";
import { TaskService } from "../../src/core/tasks/taskService";
import { WorkPresentation } from "../../src/core/tasks/workPresentation";
import { RepoRegistry } from "../../src/core/workspace/repoRegistry";
import type { WorkspaceService } from "../../src/core/workspace/workspaceService";
import { diffTaskBoards } from "../../src/shared/tasks";
import { TERMINAL_HOME_ID } from "../../src/shared/terminalStep";
import { fakeBinding, fakeSessionFactory } from "../helpers/fakeSession";
import { scratchDir } from "../helpers/scratchDirs";

/**
 * The places the app repeats while it rests, timed on the record the freeze
 * journey seeds (INF-15578's plan, part bigger-test-record): on a copy of the
 * captain's record each ran 2 to 200 times slower than on a smaller test
 * record, which met almost none of them as stalls. Each is the app's own
 * code, wired as `services.ts` wires it, run in the journey's worker before
 * the app opens the record:
 *
 * - machine ties: a resource reading's tie of one machine program's open
 *   files to the started tasks' folders (`tiedMachines`);
 * - board build and push: one started task written, the board brought up to
 *   date, the change against the last board pushed, and the frame a window
 *   is sent, with its terminal steps rewritten for that window;
 * - first mate context: the context a first mate turn opens with;
 * - ready sweep: the minute's ready and approvals sweep (`sweepGates`), after
 *   the first one a launch runs;
 * - closed-task pass: the pass over closed tasks' files that a task's close
 *   sets off, after the first pass a launch runs;
 * - minute pass: one minute's pass of the crew's watchdog and the work
 *   presentation refresh, and the work they set off.
 *
 * Each place's time is the processor time of the worker's own thread, never
 * wall time (the captain's B1 timing rule), so a busy test computer does not
 * move it.
 */
export const RECORD_PLACES = [
  "machine ties",
  "board build and push",
  "first mate context",
  "ready sweep",
  "closed-task pass",
  "minute pass",
] as const;
export type RecordPlace = (typeof RECORD_PLACES)[number];

export type PlaceReading = {
  place: RecordPlace;
  runs: number;
  /** The middle run's processor time, and the longest run's, in milliseconds. */
  cpuMs: number;
  longestCpuMs: number;
  /** What the place read or wrote on its last run, to show it did its work. */
  did: string;
};

/**
 * Open files of one machine program, a reading INF-15578 took on the
 * captain's Mac: a virtual machine whose disk, logs and shared folders lie
 * in its own folder, one of them in a started task's temporary folder.
 */
export const MACHINE_FILES = 3_471;

/** The processor time `work` spent on this thread, awaited, in milliseconds. */
async function cpuOf<T>(work: () => T | Promise<T>): Promise<{ ms: number; result: T }> {
  const start = process.threadCpuUsage();
  const result = await work();
  const spent = process.threadCpuUsage(start);
  return { ms: (spent.user + spent.system) / 1000, result };
}

/**
 * Times each place `runs` times on a copy of the record in `userDataDir`,
 * which the app has not opened, and answers each place's reading. The places
 * write what the app's own passes would write, such as a sweep's carried
 * waits, and the minute pass wakes this worker's first mate, whose seat has
 * no model and fails its turn: on the record itself the app opened to that
 * failure's card and never started the journey's crewmate. The copy is
 * deleted before this returns, so the record the app opens is the seed's.
 */
export async function timeRecordPlaces(userDataDir: string, runs = 5): Promise<PlaceReading[]> {
  const copyDir = scratchDir("infinitary-record-places-");
  for (const name of ["firstmate.db", "firstmate.db-wal", "firstmate.db-shm"])
    if (existsSync(join(userDataDir, name)))
      copyFileSync(join(userDataDir, name), join(copyDir, name));
  const paths = appPathsFor(copyDir);
  const db = openDatabase(copyDir);
  const now = () => Date.now();
  const repos = new RepoRegistry(db, paths.fleetDir);
  const tasks = new TaskService({ db, repos, strict: true, now });
  tasks.delivery.terminalComputers.set(() => [{ id: TERMINAL_HOME_ID, name: "Home", opens: true }]);
  const cardStore = new CardStore(db);
  const inbox = new InboxStore(db, { now });
  const settings = new SettingsStore(db);
  const supervisor = new CrewSupervisor({
    sessions: { pi: fakeSessionFactory() },
    bind: async (accountId) => fakeBinding(accountId),
    workspace: {
      removeTaskWorktree: async () => {},
      retireTaskWorktree: async () => ({ outcome: "removed" as const, kept: null }),
    } as unknown as WorkspaceService,
    repos,
    tasks,
    cardStore,
    inbox,
    paths,
    now,
    broadcastEvent: () => {},
    broadcastCards: () => {},
  });
  const selfSourceDir = join(copyDir, "self-source");
  mkdirSync(selfSourceDir, { recursive: true });
  const agent = new FirstmateAgent({
    paths,
    inbox,
    settings,
    modelRuntime: {} as ModelRuntime,
    availableModels: () => [{ provider: "fm-mock", id: "mock-1" }],
    quotaModels: () => undefined,
    quotaLine: () => "codex 62% weekly on_pace",
    repos,
    supervisor,
    tasks,
    broadcastEvent: () => {},
    selfSourceDir,
    now,
  });
  const protocol = new TaskProtocol({
    tasks,
    repos,
    cards: {
      listOpen: () => cardStore.listOpen(),
      snapshot: () => supervisor.cards.snapshot(),
      forTask: (taskId, extraIds) => cardStore.forTask(taskId, extraIds),
    },
    workPosture: (record) => supervisor.postures.workPosture(record),
    place: (record) => supervisor.placement.taskPlace(record),
    computerMove: (record) => supervisor.moves.computerMoveFacts(record),
    runsOn: (record) => supervisor.placement.runsOnFact(record),
    broadcastEvent: () => {},
    emit: () => {},
    now,
    coalesceMs: 60 * 60 * 1000,
  });
  // The minute pass as services.ts registers it, each step's promise kept
  // so the pass's time takes in the work it set off.
  const passWork: unknown[] = [];
  const ticker = new Ticker({
    now,
    timers: { repeat: () => 0, cancel: () => {} },
    steps: {
      passStarted: () => {},
      run: <T>(_name: string, step: () => T): T => {
        const result = step();
        passWork.push(result);
        return result;
      },
    },
  });
  const presentation = new WorkPresentation({
    tasks,
    protocol,
    broadcastEvent: () => {},
    step: (_name, run) => run(),
  });
  supervisor.watch.startWatchdog(ticker);
  ticker.register("work-presentation", TICK_PERIOD_MS, () => presentation.schedule());
  const closedFiles = new ClosedTaskFiles({ paths, tasks, deleteInBackground: () => {}, now });
  try {
    // The started tasks as the resource reading ties machines to them
    // (`homeDevices.ts`): each one's temporary folder and working copy.
    const active = tasks.listActive().filter((record) => !record.deviceId);
    const ties: TaskTies[] = active.map((record) => ({
      taskId: record.id,
      ...(record.key ? { key: record.key } : {}),
      prefixes: [
        crewmateTempDir(paths, record.id),
        ...(record.worktreeDir && record.workspaceState === "present" ? [record.worktreeDir] : []),
      ],
      stops: [],
    }));
    const owner = active.find((record) => record.worktreeDir) ?? active[0];
    if (!owner) throw new Error("The record holds no started task for a machine to tie to.");
    // A machine's own folder lies in the person's home folder, outside the
    // app's data folder: a path sharing the task folders' long start would
    // make every comparison longer than the captain's reading (46 ms at
    // these counts on INF-15578's copy). Only the paths are read.
    const machineDir = join("/home/person", ".lima", "build-box");
    const machine = new Map([
      [
        4242,
        Array.from({ length: MACHINE_FILES }, (_, index) =>
          index === 0
            ? join(crewmateTempDir(paths, owner.id), "disk.img")
            : join(machineDir, `part-${index % 97}`, `file-${index}`),
        ),
      ],
    ]);
    // One write's push, as board-push runs it, from the board a window last read.
    const live = active.map((record) => record.id);
    const touched = (protocol as unknown as { touched: Map<string, unknown> }).touched;
    let pushed = protocol.board();
    let write = 0;
    const pushOne = () => {
      const id = live[write++ % live.length] as string;
      touched.set(id, tasks.get(id));
      const next = protocol.board();
      const frame = JSON.stringify({
        t: "push",
        seq: write,
        channel: "inf:tasks:delta",
        payload: diffTaskBoards(pushed, next),
      });
      pushed = next;
      if (!carriesTerminalStep(frame)) return frame.length;
      const parsed = JSON.parse(frame);
      return JSON.stringify({
        ...parsed,
        payload: terminalStepFor(parsed.payload, { reads: true, here: [TERMINAL_HOME_ID] }),
      }).length;
    };
    // A launch's first ready sweep and closed-task pass, before the repeats.
    supervisor.watch.sweepGates(now());
    await closedFiles.sweep();
    const places: Record<RecordPlace, () => unknown> = {
      "machine ties": () => tiedMachines(machine, ties),
      "board build and push": pushOne,
      "first mate context": () => agent.buildContextBlock(),
      "ready sweep": () => supervisor.watch.sweepGates(now()),
      "closed-task pass": async () => {
        closedFiles.sweep();
        await closedFiles.settled();
        return tasks.heldByLiveWork().size;
      },
      "minute pass": async () => {
        ticker.tick();
        await Promise.all(passWork.splice(0));
        await presentation.settled();
        return passWork.length;
      },
    };
    const did: Record<RecordPlace, (result: unknown) => string> = {
      "machine ties": (result) =>
        `${MACHINE_FILES} open files against ${ties.length} started tasks, tied to ${JSON.stringify(
          (result as { taskIds: string[] }[]).map((tie) => tie.taskIds),
        )}`,
      "board build and push": (result) => `a ${result} byte frame`,
      "first mate context": (result) => `${String(result).length} characters`,
      "ready sweep": () => `${tasks.listLive().length} live tasks`,
      "closed-task pass": (result) => `${result} held tasks`,
      "minute pass": () => `${tasks.listLive().length} live tasks`,
    };
    const readings: PlaceReading[] = [];
    for (const place of RECORD_PLACES) {
      const times: number[] = [];
      let last: unknown;
      for (let run = 0; run < runs; run += 1) {
        const { ms, result } = await cpuOf(places[place]);
        times.push(ms);
        last = result;
      }
      const sorted = times.toSorted((a, b) => a - b);
      readings.push({
        place,
        runs,
        cpuMs: Math.round((sorted[sorted.length >> 1] as number) * 10) / 10,
        longestCpuMs: Math.round((sorted.at(-1) as number) * 10) / 10,
        did: did[place](last),
      });
    }
    return readings;
  } finally {
    protocol.dispose();
    presentation.dispose();
    await supervisor.disposeAll();
    db.close();
    rmSync(copyDir, { recursive: true, force: true });
  }
}
