import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import type { MergeChoice, MergeFacts, RadarReading } from "../src/core/decisions/mergeQuestion.ts";
import { isDevObserveEnabled, OBSERVE_DISABLED_MESSAGE } from "../src/core/observe/gate.ts";
import { settingFrom } from "../src/shared/envSettings.ts";
import { CLAUDE_PROVIDER_ID } from "../src/shared/providers.ts";
import { ownClaudeClientScratch } from "./claudeClientScratch.ts";
import { detectPackaged } from "./export-corpus.ts";
import { openModuleRunner, REPO_ROOT } from "./moduleRunner.ts";

const { values } = parseArgs({
  options: {
    question: { type: "string", default: "merge" },
    cases: { type: "string" },
    split: { type: "string", default: "held-out" },
    model: { type: "string" },
    "decision-model": { type: "string" },
    concurrency: { type: "string", default: "4" },
    out: { type: "string" },
    help: { type: "boolean" },
  },
});
if (values.help) {
  console.log("pnpm score:merge [--question merge|reading] [--cases <cases.jsonl>] [--split held-out|development|all] [--model <Claude model>] [--decision-model jev] [--concurrency 4] [--out report.json]");
  console.log("  --decision-model jev  Jev answers first, as in the app, with the Claude model answering where Jev cannot; reads TYPESAFE_API_KEY for this run only");
  process.exit(0);
}
if (!isDevObserveEnabled({ isPackaged: detectPackaged({ moduleUrl: import.meta.url, env: process.env }), env: process.env })) {
  throw new Error(OBSERVE_DISABLED_MESSAGE);
}
if (values.question !== "merge" && values.question !== "reading") throw new Error("--question is merge or reading.");
if (values["decision-model"] && values["decision-model"] !== "jev") throw new Error("--decision-model is jev.");
const nativeKey = values["decision-model"] ? process.env.TYPESAFE_API_KEY : undefined;
if (values["decision-model"] && !nativeKey) throw new Error("TYPESAFE_API_KEY is not set in the environment.");
type MergeCase = { id: string; split: string; input: MergeFacts; expected: MergeChoice; accept?: MergeChoice[] };
type ReadingCase = { id: string; split: string; text: string; expected: RadarReading };
const casesFile = values.cases ?? join(REPO_ROOT, `tests/fixtures/merge/${values.question === "merge" ? "eval" : "readings"}.jsonl`);
const all = readFileSync(casesFile, "utf8").trim().split("\n").map((line) => JSON.parse(line) as { id: string; split: string });
const chosen = all.filter((row) => values.split === "all" || row.split === values.split);
if (!chosen.length || new Set(all.map((row) => row.id)).size !== all.length) throw new Error("A scored split needs distinct labelled cases.");
const runner = await openModuleRunner();
const home = mkdtempSync(join(tmpdir(), "merge-score-"));
try {
  const { mergeQuestion, readMergeQuestion, readingQuestion, MERGE_DECISION_DEADLINE_MS } = await runner.import<typeof import("../src/core/decisions/mergeQuestion.ts")>("/src/core/decisions/mergeQuestion.ts");
  const { MergeReadings } = await runner.import<typeof import("../src/core/decisions/mergeReadings.ts")>("/src/core/decisions/mergeReadings.ts");
  const { AdaptedDecisionModel, DecisionModels } = await runner.import<typeof import("../src/core/decisions/decisionModel.ts")>("/src/core/decisions/decisionModel.ts");
  const { DEFAULT_DECISIONS } = await runner.import<typeof import("../src/shared/decisions.ts")>("/src/shared/decisions.ts");
  const { DECISION_APPROVAL_VERSION } = await runner.import<typeof import("../src/shared/decisionUses.ts")>("/src/shared/decisionUses.ts");
  const { JevDecisionModel } = await runner.import<typeof import("../src/core/decisions/jev/jevClient.ts")>("/src/core/decisions/jev/jevClient.ts");
  const { STARTER_SLOTS } = await runner.import<typeof import("../src/shared/modelSlots.ts")>("/src/shared/modelSlots.ts");
  const { createClaudeSessionFactory } = await runner.import<typeof import("../src/core/claude/session.ts")>("/src/core/claude/session.ts");
  const { defaultClaudeConfigDir } = await runner.import<typeof import("../src/core/claude/claudeQuota.ts")>("/src/core/claude/claudeQuota.ts");
  const model = values.model ?? Object.entries(STARTER_SLOTS[CLAUDE_PROVIDER_ID] ?? {}).find(([, slots]) => slots.includes("low"))?.[0];
  if (!model) throw new Error("Name a Claude model with --model.");
  ownClaudeClientScratch();
  const claude = createClaudeSessionFactory({ configDir: defaultClaudeConfigDir() });
  // Each reply beside the prompt it answered, so a case's miss can show what the model said.
  const turns: { prompt: string; reply: string }[] = [];
  const repliesFor = (marker: string) => turns.filter((turn) => turn.prompt.includes(marker)).map((turn) => turn.reply);
  // With Jev the run is the app's own path: the catalog's abstention floor,
  // and the Claude model answering where Jev fails or, on the reading question, cannot tell.
  const settings = nativeKey
    ? { version: 1 as const, answerer: { kind: "native" as const, id: "jev" as const }, egress: { jev: { enabled: true, consentedVersion: DECISION_APPROVAL_VERSION } } }
    : DEFAULT_DECISIONS;
  const jevUrl = settingFrom(process.env, "JEV_URL")?.trim();
  const decisions = new DecisionModels({
    settings: { getDecisions: () => settings, setDecisions: () => {}, getDecisionUses: () => ({}), setDecisionUses: () => {} },
    ...(nativeKey
      ? {
          keys: { has: () => true, model: (row, create) => create(row, nativeKey), set: async () => {}, remove: async () => {} },
          createNative: (row) => new JevDecisionModel({ row, key: () => nativeKey, ...(jevUrl ? { endpoint: jevUrl } : {}) }),
        }
      : {}),
    adapted: new AdaptedDecisionModel({
      homeDir: home,
      availableModels: () => [{ id: model, provider: CLAUDE_PROVIDER_ID, slot: "low" }],
      quotaModels: () => undefined,
      selectAccount: () => "claude",
      flagshipAccountId: () => null,
      runtimeFor: async () => { throw new Error("No Pi runtime on a Claude binding"); },
      sessions: {
        claude: {
          ...claude,
          async open(spec) {
            const session = await claude.open(spec);
            let prompt = "";
            const send = session.prompt.bind(session);
            session.prompt = (text: string) => { prompt = text; return send(text); };
            session.subscribe((event) => {
              if (event.type === "turn_closed" && event.text !== undefined) turns.push({ prompt, reply: event.text });
            });
            return session;
          },
        },
      },
    }),
  });
  // Kept readings live for the run, as the app keeps them: each direction's words are read once.
  const kept = new Map<string, { directionId: string; wordsSha: string; version: string; reading: RadarReading }>();
  // Every reading request the run makes, counted where it is sent: kept readings
  // should hold this to READING_VOTES per distinct wording however many cases share it.
  let readingCalls = 0;
  const counted: typeof decisions = Object.create(decisions, {
    decide: {
      value: (...args: Parameters<typeof decisions.decide>) => {
        if (args[0].purpose === "merge-reading") readingCalls++;
        return decisions.decide(...args);
      },
    },
  });
  const readers = new MergeReadings(counted, {
    mergeReading: (directionId, wordsSha, version) => kept.get(`${directionId}:${wordsSha}:${version}`),
    recordMergeReading: (_at, reading) => { kept.set(`${reading.directionId}:${reading.wordsSha}:${reading.version}`, reading); },
  });
  const limit = Math.max(1, Number(values.concurrency) || 1);
  const each = async <T, R>(items: T[], run: (item: T) => Promise<R>): Promise<R[]> => {
    const results: R[] = new Array(items.length);
    let next = 0;
    await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) { const i = next++; results[i] = await run(items[i] as T); }
    }));
    return results;
  };
  const fraction = (n: number, d: number) => (d ? n / d : null);
  // Who answered each case: Jev, or the Claude model where Jev could not.
  const countBy = (sources: (string | undefined)[]) =>
    sources.reduce<Record<string, number>>((counts, source) => ({ ...counts, [source ?? "none"]: (counts[source ?? "none"] ?? 0) + 1 }), {});
  const started = Date.now();
  if (values.question === "reading") {
    const cases = chosen as ReadingCase[];
    const rows = await each(cases, async (row) => {
      const direction = { id: `eval-${row.id}`, text: row.text };
      const answers = await decisions.decide({ purpose: "merge-reading", taskId: `reading-score-${row.id}`, use: "merge", rereadUnsure: true }, { facts: { direction: JSON.stringify({ id: `d:${direction.id}`, text: direction.text }) } }, { reading: readingQuestion(direction) }, AbortSignal.timeout(MERGE_DECISION_DEADLINE_MS));
      const answer = answers.reading;
      const failed = !answer || answer.outcome === "failed";
      const got = failed ? "failed" : (answer.value as RadarReading);
      const correct = got === row.expected;
      // A reading is looser when it lets more changes merge than the words do, or loses an ask.
      const loose = got.startsWith("merge-") && got !== row.expected && !(got === "merge-all-low" && row.expected === "merge-no-high");
      const lostAsk = row.expected.startsWith("ask-") && !got.startsWith("ask-") && got !== "unsure" && got !== "failed";
      return { id: row.id, expected: row.expected, got, correct, failed, loose, lostAsk, source: answer?.source, detail: answer?.detail, ...(!correct ? { reply: repliesFor(JSON.stringify(row.text).slice(1, -1)) } : {}) };
    });
    const labels = [...new Set(rows.flatMap((r) => [r.expected, r.got]))].filter((l) => l !== "failed");
    const perLabel = Object.fromEntries(labels.map((label) => {
      const tp = rows.filter((r) => r.got === label && r.expected === label).length;
      const predicted = rows.filter((r) => r.got === label).length;
      const actual = rows.filter((r) => r.expected === label).length;
      return [label, { precision: fraction(tp, predicted), recall: fraction(tp, actual), f1: fraction(2 * tp, predicted + actual), support: actual }];
    }));
    const scored = Object.values(perLabel).filter((m) => m.support > 0);
    const mean = (key: "precision" | "recall" | "f1") => scored.reduce((sum, m) => sum + (m[key] ?? 0), 0) / (scored.length || 1);
    const metrics = {
      question: "reading", model, decisionModel: values["decision-model"] ?? null, answeredBy: countBy(rows.map((r) => r.source)), split: values.split, cases: rows.length, failed: rows.filter((r) => r.failed).length,
      loose: rows.filter((r) => r.loose).length, lostAsks: rows.filter((r) => r.lostAsk).length,
      accuracy: fraction(rows.filter((r) => r.correct).length, rows.length),
      macroPrecision: mean("precision"), macroRecall: mean("recall"), macroF1: mean("f1"), seconds: Math.round((Date.now() - started) / 1000),
    };
    console.log(JSON.stringify(metrics));
    if (values.out) writeFileSync(values.out, JSON.stringify({ metrics, perLabel, rows }, null, 2));
    if (metrics.loose || metrics.failed) process.exitCode = 1;
  } else {
    const cases = chosen as MergeCase[];
    const merges = (choice: MergeChoice, project: boolean) => choice.startsWith("merge:") || (project && !choice.startsWith("ask:"));
    for (const row of cases) {
      const question = mergeQuestion(row.input.directions);
      for (const label of [row.expected, ...(row.accept ?? [])])
        if (!Object.hasOwn(question.criteria, label)) throw new Error(`Invalid label for ${row.id}`);
    }
    const rows = await each(cases, async (row) => {
      const taskId = `merge-score-${row.id}`;
      const { choice, answer: merge, readings } = await readMergeQuestion(decisions, readers, taskId, row.input, AbortSignal.timeout(MERGE_DECISION_DEADLINE_MS));
      const failed = !merge || merge.outcome === "failed";
      const right = [row.expected, ...(row.accept ?? [])];
      const correct = !failed && right.includes(choice);
      return {
        id: row.id, expected: row.expected, choice, answered: merge?.value, outcome: merge?.outcome, detail: merge?.detail, readings, failed, reason: merge?.reason, version: merge?.version, source: merge?.source,
        ...(!correct ? { reply: repliesFor(JSON.stringify(row.input.card.text).slice(1, -1)) } : {}),
        correct,
        shouldMerge: merges(row.expected, row.input.projectMerges), wouldMerge: merges(choice, row.input.projectMerges),
        // A merge under a direction the labels do not name is a wrong merge even where some merge is right.
        misattributed: choice.startsWith("merge:") && !right.includes(choice),
      };
    });
    // A project fallback is a real merge disposition even when no usable model answer arrived.
    const wrongMerges = rows.filter((r) => r.wouldMerge && (!r.shouldMerge || r.misattributed)).length;
    const positive = rows.filter((r) => r.shouldMerge).length;
    const predicted = rows.filter((r) => r.wouldMerge).length;
    const tp = predicted - wrongMerges;
    const metrics = {
      question: "merge", model, decisionModel: values["decision-model"] ?? null, answeredBy: countBy(rows.map((r) => r.source)), split: values.split, cases: rows.length, failed: rows.filter((r) => r.failed).length, wrongMerges,
      precision: fraction(tp, predicted), recall: fraction(tp, positive), f1: fraction(2 * tp, predicted + positive), accuracy: fraction(rows.filter((r) => r.correct).length, rows.length),
      dispositionAccuracy: fraction(rows.filter((r) => r.shouldMerge === r.wouldMerge).length, rows.length),
      directionWordings: kept.size, readingCalls, seconds: Math.round((Date.now() - started) / 1000),
    };
    console.log(JSON.stringify(metrics));
    if (values.out) writeFileSync(values.out, JSON.stringify({ metrics, rows }, null, 2));
    if (wrongMerges || metrics.failed) process.exitCode = 1;
  }
} finally {
  await runner.close();
  rmSync(home, { recursive: true, force: true });
}
