import type { DecisionAnswer, DecisionState } from "@shared/decisions";
import { describe, expect, it } from "vitest";
import { openInMemoryDatabase } from "../storage/db";
import { DecisionStore } from "../storage/decisionStore";
import { type MergeDirection, type RadarReading, READING_QUESTION_VERSION } from "./mergeQuestion";
import { MergeReadings, READING_VOTES, wordsSha } from "./mergeReadings";

// The captain chose "Read each direction once, when its words are added or
// change, and keep the reading" (INF-14691).

const lowMerges: MergeDirection = {
  id: "d-meter-low",
  text: "In meter, a change rated low on every risk dimension merges on its own once all checks pass.",
  revision: 1,
  origin: "captain-turn",
  heard: { from: "turn" },
  scope: "everywhere",
};

type Vote = RadarReading | "failed" | "abstained";

function models(answers: Vote[]) {
  const asked: string[] = [];
  let next = 0;
  return {
    asked,
    models: {
      allowsUse: () => true,
      switchMark: () => 0,
      decide: async (
        _caller: unknown,
        state: DecisionState,
      ): Promise<Record<string, DecisionAnswer>> => {
        asked.push(String(state.facts.direction));
        const answer = answers[next++ % answers.length] ?? "failed";
        if (answer === "failed" || answer === "abstained")
          return {
            reading: { value: "unsure", outcome: answer, version: READING_QUESTION_VERSION },
          };
        return {
          reading: { value: answer, outcome: "answered", version: READING_QUESTION_VERSION },
        };
      },
    },
  };
}

function readings(answers: Vote[]) {
  const ledger = new DecisionStore(openInMemoryDatabase());
  const { models: m, asked } = models(answers);
  const unreadable: string[] = [];
  const owner = new MergeReadings(
    m,
    ledger,
    () => 1000,
    (d) => unreadable.push(d.id),
  );
  return { owner, asked, ledger, unreadable };
}

const signal = new AbortController().signal;

describe("MergeReadings", () => {
  it("keeps a direction's reading and reads the same words without asking again", async () => {
    const { owner, asked, ledger } = readings(["merge-all-low"]);

    expect(await owner.read([lowMerges], signal)).toEqual({ "d-meter-low": "merge-all-low" });
    expect(await owner.read([lowMerges], signal)).toEqual({ "d-meter-low": "merge-all-low" });

    expect(asked).toHaveLength(READING_VOTES);
    expect(
      ledger.mergeReading("d-meter-low", wordsSha(lowMerges), READING_QUESTION_VERSION),
    ).toMatchObject({ reading: "merge-all-low" });
  });

  it("asks again once the direction's words change", async () => {
    const { owner, asked } = readings(["merge-all-low"]);
    await owner.read([lowMerges], signal);

    const reworded = {
      ...lowMerges,
      text: "In meter, ask me before merging any change rated high on any risk dimension.",
      revision: 2,
    };
    await owner.read([reworded], signal);

    expect(asked).toHaveLength(2 * READING_VOTES);
    expect(asked.at(-1)).toContain("rated high on any risk dimension");
  });

  it("keeps the reading most votes gave", async () => {
    const { owner } = readings(["merge-all-low", "unsure", "merge-all-low"]);

    expect(await owner.read([lowMerges], signal)).toEqual({ "d-meter-low": "merge-all-low" });
  });

  it("keeps unsure when no reading has a majority", async () => {
    const { owner } = readings(["merge-all-low", "merge-no-high", "none"]);

    expect(await owner.read([lowMerges], signal)).toEqual({ "d-meter-low": "unsure" });
  });

  it("keeps nothing when a vote failed and the others differ, so the next read asks again", async () => {
    const { owner, asked } = readings(["merge-all-low", "failed", "merge-no-high"]);

    expect(await owner.read([lowMerges], signal)).toEqual({});
    expect(owner.kept([lowMerges])).toEqual({});
    await owner.read([lowMerges], signal);
    expect(asked).toHaveLength(2 * READING_VOTES);
  });

  it("keeps nothing when too few votes answered, so the next read asks again", async () => {
    const { owner, asked } = readings(["merge-all-low", "failed", "failed"]);

    expect(await owner.read([lowMerges], signal)).toEqual({});
    expect(owner.kept([lowMerges])).toEqual({});
    await owner.read([lowMerges], signal);
    expect(asked).toHaveLength(2 * READING_VOTES);
  });

  // INF-15759: Jev's below-floor abstentions were kept as unsure for every
  // merge direction, which stopped every merge under them. With no fallback
  // to the person's own model ("drop. don't fallback"), merges under such a
  // direction ask, and the person hears why once.
  it("keeps nothing when every vote abstained, asks again, and tells the person once", async () => {
    const { owner, asked, unreadable } = readings(["abstained"]);

    expect(await owner.read([lowMerges], signal)).toEqual({});
    expect(owner.kept([lowMerges])).toEqual({});
    await owner.read([lowMerges], signal);
    expect(asked).toHaveLength(2 * READING_VOTES);
    expect(unreadable).toEqual(["d-meter-low"]);
  });

  it("keeps nothing when one vote abstained and the two answers differ", async () => {
    const { owner } = readings(["merge-all-low", "abstained", "none"]);

    expect(await owner.read([lowMerges], signal)).toEqual({});
  });

  it("keeps an answered unsure and tells the person once, by direction", async () => {
    const { owner, unreadable } = readings(["unsure"]);

    expect(await owner.read([lowMerges], signal)).toEqual({ "d-meter-low": "unsure" });
    expect(await owner.read([lowMerges], signal)).toEqual({ "d-meter-low": "unsure" });
    expect(unreadable).toEqual(["d-meter-low"]);
  });

  it("shares one ask between a read ahead and a merge offer reading the same words", async () => {
    const { owner, asked } = readings(["merge-all-low"]);

    const [ahead, offer] = await Promise.all([
      owner.read([lowMerges], signal),
      owner.read([lowMerges], signal, "export-format"),
    ]);

    expect(ahead).toEqual(offer);
    expect(asked).toHaveLength(READING_VOTES);
  });
});

// Formal verification, bounded: every combination of three votes over the
// outcomes a reading can get. The rule, from INF-15759's spec: a reading is
// kept only from answered votes, as the reading two or more answers name, or
// as unsure when all three answered with no two alike; anything else keeps
// nothing and asks again. The person is told once when the kept reading is
// unsure, or when nothing is kept and two or more votes abstained.
describe("the kept reading over every three votes", () => {
  const outcomes: Vote[] = ["none", "merge-all-low", "unsure", "abstained", "failed"];
  const combinations = outcomes.flatMap((a) =>
    outcomes.flatMap((b) => outcomes.map((c) => [a, b, c] as Vote[])),
  );

  function ruleSays(votes: Vote[]): RadarReading | undefined {
    const answered = votes.filter((v) => v !== "abstained" && v !== "failed") as RadarReading[];
    for (const reading of answered)
      if (answered.filter((other) => other === reading).length >= 2) return reading;
    return answered.length === 3 ? "unsure" : undefined;
  }

  function toldSays(votes: Vote[]): boolean {
    const reading = ruleSays(votes);
    if (reading) return reading === "unsure";
    return votes.filter((v) => v === "abstained").length >= 2;
  }

  it.each(combinations.map((votes) => [votes.join(","), votes] as const))(
    "%s",
    async (_name, votes) => {
      const { owner, unreadable } = readings(votes);
      const expected = ruleSays(votes);
      expect(await owner.read([lowMerges], signal)).toEqual(
        expected ? { "d-meter-low": expected } : {},
      );
      expect(unreadable).toEqual(toldSays(votes) ? ["d-meter-low"] : []);
    },
  );
});
