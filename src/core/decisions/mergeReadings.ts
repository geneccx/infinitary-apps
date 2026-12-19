import { createHash } from "node:crypto";
import type { DecisionAnswer } from "@shared/decisions";
import type { EventScreenModels } from "./eventScreen";
import {
  type MergeDirection,
  type RadarReading,
  READING_QUESTION_VERSION,
  readingQuestion,
  readingState,
} from "./mergeQuestion";

/** A direction's kept reading, by the words it read and the reading question's version. */
export type KeptMergeReading = {
  directionId: string;
  wordsSha: string;
  version: string;
  reading: RadarReading;
};

export type MergeReadingLedger = {
  mergeReading(
    directionId: string,
    wordsSha: string,
    version: string,
  ): KeptMergeReading | undefined;
  recordMergeReading(
    at: number,
    kept: KeptMergeReading,
    answeredVersion: string,
    model?: string,
  ): void;
};

/**
 * How many times a direction's words are read before a reading is kept. The
 * reading is kept for as long as the words stand, so one stray answer would
 * stay: development scoring showed the low-tier model giving a sweep
 * direction a different reading in about one run in five.
 */
export const READING_VOTES = 3;

/**
 * The reading most answers gave, when it is more than half of the votes
 * asked. With no majority among every vote answered, the words are unclear,
 * which reads as unsure; with a vote missing, failed or abstained, the
 * missing one could have decided, so nothing is kept and a later read asks
 * again. A kept unsure stops every merge under its direction until the words
 * change.
 */
export function majority(readings: readonly RadarReading[]): RadarReading | undefined {
  const needed = Math.floor(READING_VOTES / 2) + 1;
  const counts = new Map<RadarReading, number>();
  for (const reading of readings) counts.set(reading, (counts.get(reading) ?? 0) + 1);
  for (const [reading, count] of counts) if (count >= needed) return reading;
  return readings.length === READING_VOTES ? "unsure" : undefined;
}

/** What a reading depends on: the direction's own words, and nothing of any change. */
export function wordsSha(direction: Pick<MergeDirection, "text">): string {
  return createHash("sha256").update(direction.text).digest("hex").slice(0, 16);
}

/**
 * Each direction's risk radar reading, asked once for its words and kept
 * (INF-14691: the captain chose "Read each direction once, when its words are
 * added or change, and keep the reading"). A reading reads only its own
 * direction's words, so the same words always need the same answer: a merge
 * offer reads kept readings with no call, and only a direction added or
 * reworded since, or whose earlier ask failed, is asked. Each is read
 * `READING_VOTES` times and the majority kept. An incomplete read with no
 * majority keeps nothing, so the next offer or change asks again.
 */
export class MergeReadings {
  private readonly asking = new Map<string, Promise<RadarReading | undefined>>();
  constructor(
    private readonly models: EventScreenModels,
    private readonly ledger: MergeReadingLedger,
    private readonly now: () => number = Date.now,
    /**
     * Told once per direction's words when they are kept as unsure, or when
     * most votes abstained: either way merges under that direction ask, and
     * the person would not know why otherwise. An abstention keeps nothing,
     * so it is asked again at each offer; telling once keeps that quiet.
     */
    private readonly onUnreadable?: (direction: MergeDirection) => void,
  ) {}

  private readonly told = new Set<string>();

  /** The kept reading of each direction that has one. */
  kept(directions: readonly MergeDirection[]): Record<string, RadarReading> {
    const readings: Record<string, RadarReading> = {};
    for (const d of directions) {
      const kept = this.ledger.mergeReading(d.id, wordsSha(d), READING_QUESTION_VERSION);
      if (kept) readings[d.id] = kept.reading;
    }
    return readings;
  }

  /**
   * Every direction's reading, asking only for those without a kept one;
   * absent where the ask got no answer. One ask per words at a time: a merge
   * offer and a read ahead of it share the same call.
   */
  async read(
    directions: readonly MergeDirection[],
    signal: AbortSignal,
    taskId?: string,
  ): Promise<Record<string, RadarReading>> {
    const readings = this.kept(directions);
    const missing = directions.filter((d) => !readings[d.id]);
    const asked = await Promise.all(missing.map((d) => this.ask(d, signal, taskId)));
    missing.forEach((d, i) => {
      const reading = asked[i];
      if (reading) readings[d.id] = reading;
    });
    return readings;
  }

  private ask(
    d: MergeDirection,
    signal: AbortSignal,
    taskId: string | undefined,
  ): Promise<RadarReading | undefined> {
    const sha = wordsSha(d);
    const key = `${d.id}:${sha}`;
    const running = this.asking.get(key);
    if (running) return running;
    const run = Promise.all(
      Array.from({ length: READING_VOTES }, () =>
        this.models
          .decide(
            { purpose: "merge-reading", ...(taskId ? { taskId } : {}), use: "merge" },
            readingState(d),
            { reading: readingQuestion(d) },
            signal,
          )
          .then((answers) => answers.reading)
          .catch(() => undefined),
      ),
    )
      .then((answers) => {
        // Only an answer is a vote. An abstention is a model that could not
        // tell, and kept as unsure it would stop every merge under the
        // direction until its words change (INF-15759: Jev's abstentions were
        // kept as unsure for every direction). A reasoning model's own unsure
        // is an answer, since the reading question offers it as an option.
        const given = answers.filter(
          (answer): answer is DecisionAnswer => answer?.outcome === "answered",
        );
        const abstained = answers.filter((answer) => answer?.outcome === "abstained").length;
        const reading = majority(given.map((answer) => answer.value as RadarReading));
        if (!reading) {
          if (abstained > READING_VOTES / 2) this.tell(d, key);
          return undefined;
        }
        const first = given.find((answer) => answer.value === reading);
        this.ledger.recordMergeReading(
          this.now(),
          { directionId: d.id, wordsSha: sha, version: READING_QUESTION_VERSION, reading },
          first?.version ?? READING_QUESTION_VERSION,
          first?.source,
        );
        if (reading === "unsure") this.tell(d, key);
        return reading;
      })
      .catch(() => undefined)
      .finally(() => this.asking.delete(key));
    this.asking.set(key, run);
    return run;
  }

  private tell(d: MergeDirection, key: string): void {
    if (this.told.has(key)) return;
    this.told.add(key);
    this.onUnreadable?.(d);
  }
}
