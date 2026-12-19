import { createHash } from "node:crypto";
import type { AutomationSpec } from "@shared/automation";
import { automationWhenWords } from "@shared/automationWords";
import type { RiskDeclaration } from "@shared/cards";
import { cardWords } from "@shared/cardWords";
import { readyPresentation } from "@shared/changePresentation";
import { inLanguage } from "@shared/i18n/current";
import { formatList } from "@shared/i18n/format";
import { SOURCE_LANGUAGE } from "@shared/i18n/languages";
import { englishOf, type SaidPart, said, saidPart, wordSaid } from "@shared/i18n/said";
import { isForkReview } from "@shared/mergeReview";
import { branchWorkGoesInto } from "@shared/workingBranch";
import { offeredRebuildBases } from "../batches/line";
import { declarationsOf } from "../batches/repairSet";
import type { EventScreenModels } from "../decisions/eventScreen";
import {
  currentMergeVersion,
  MERGE_DECISION_DEADLINE_MS,
  MERGE_QUESTION_VERSION,
  type MergeDirection,
  mergeAnswerVersion,
  readMergeQuestion,
} from "../decisions/mergeQuestion";
import { MergeReadings } from "../decisions/mergeReadings";
import { currentChange } from "../storage/changeProjection";
import type { DecisionStore, MergeFactsDigest, MergeReceipt } from "../storage/decisionStore";
import type { DirectionApproval, TaskRecord } from "../storage/taskRecords";
import type { CrewSupervisorOptions } from "./crewSupervisorOptions";
import { mergesInOwnBatch } from "./workShape";

export type MergeDecisionInputs = {
  models: EventScreenModels & { switchMark(): number };
  ledger: Pick<DecisionStore, "merge" | "recordMerge" | "mergeReading" | "recordMergeReading">;
  words(record: TaskRecord): string;
  directions(repo: string): MergeDirection[];
  /** An automation rule by its id, when it still exists: its name and schedule. */
  rule?(ruleId: string): { name: string; spec: AutomationSpec } | undefined;
  /** Told once when a direction's words are kept as unsure (`MergeReadings`). */
  onUnreadable?(direction: MergeDirection): void;
  /** Every current direction, whatever it applies to: what a read ahead reads (`readAhead`). */
  everyDirection?(): MergeDirection[];
};
type Host = Pick<CrewSupervisorOptions, "tasks" | "repos" | "copiesOf" | "now">;
/** What the question read of the offered card: its words and the risk radar it declared. */
type OfferedCard = { title: string; text: string; risk?: RiskDeclaration };
const sha = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const short = (value: unknown) => sha(value).slice(0, 16);

function target(record: TaskRecord, review?: string) {
  const pull = review
    ? record.delivery?.mergeReviews?.find((item) => item.id === review)
    : record.delivery?.checkTarget;
  if (pull && isForkReview(pull)) return undefined;
  const own = currentChange(record.delivery, record.branch);
  const story = readyPresentation(record.delivery?.presentation);
  const repo = pull?.repoId ?? record.repoId;
  const head = review ? pull?.headSha : (record.delivery?.headSha ?? story?.head);
  return repo && head && (!review || pull)
    ? {
        head,
        repo,
        key: JSON.stringify([
          repo,
          pull?.host ?? null,
          pull?.owner ?? null,
          pull?.name ?? null,
          pull?.base ?? record.delivery?.prBase ?? null,
          pull?.headRepoId ?? pull?.headRepo ?? null,
          pull?.number ?? own.number ?? null,
          pull?.branch ?? own.branch,
        ]),
        pull,
      }
    : undefined;
}

export function mergeAnswerWords(receipt: MergeReceipt) {
  const d = receipt.direction;
  if (receipt.choice === "unsure" && receipt.stoppedBy)
    return saidPart("mergeDirectionReadingStopped", { id: `d:${receipt.stoppedBy}` });
  if (d && receipt.choice === `merge:d:${d.id}`)
    return saidPart("mergeDirectionSource", { id: `d:${d.id}`, words: d.words });
  if (d && receipt.choice === `ask:d:${d.id}`)
    return saidPart("mergeDirectionAsk", { id: `d:${d.id}` });
  return receipt.choice === "none"
    ? saidPart("mergeDirectionNone")
    : saidPart("mergeDirectionUnsure");
}

/**
 * The one line that says a direction's words were kept as unsure: named by
 * its id and opening words, since a long list of rules would crowd the feed.
 */
export function unreadableDirectionLine(direction: Pick<MergeDirection, "id" | "text">) {
  const words = direction.text.trim();
  const opening = words.length > 120 ? `${words.slice(0, 119).trimEnd()}…` : words;
  return said("mergeReadingUnclear", { id: `d:${direction.id}`, words: opening });
}

export class SupersededMergeOffer extends Error {}

/**
 * What a direction-issued approval becomes once the facts its answer read
 * changed: it stands on the answer at the same version, ends in words that
 * say what changed, or is asked again on the next run because another
 * offer or a further change took this question's place.
 */
export type MergeRecheck = { stands: DirectionApproval } | { ends: string } | "again";

/** Each change between two digests of what the merge question read, in the catalog's words. */
export function mergeFactChanges(
  was: MergeFactsDigest | undefined,
  now: MergeFactsDigest | undefined,
): SaidPart[] {
  // A receipt from before digests were kept names no part; the facts as a whole changed.
  if (!was || !now) return [saidPart("mergeRecheckFacts")];
  const changes: SaidPart[] = [];
  const before = new Map(was.directions.map((d) => [d.id, d]));
  const after = new Set(now.directions.map((d) => d.id));
  for (const d of now.directions) {
    const old = before.get(d.id);
    if (!old) changes.push(saidPart("mergeRecheckDirectionAdded", { id: `d:${d.id}` }));
    else if (old.sha !== d.sha)
      changes.push(saidPart("mergeRecheckDirectionChanged", { id: `d:${d.id}` }));
  }
  for (const d of was.directions)
    if (!after.has(d.id)) changes.push(saidPart("mergeRecheckDirectionGone", { id: `d:${d.id}` }));
  if (was.parts.words !== now.parts.words) changes.push(saidPart("mergeRecheckWords"));
  if (was.parts.rigor !== now.parts.rigor) changes.push(saidPart("mergeRecheckRigor"));
  if (was.parts.review !== now.parts.review) changes.push(saidPart("mergeRecheckReview"));
  if (was.parts.other !== now.parts.other) changes.push(saidPart("mergeRecheckOther"));
  return changes.length ? changes : [saidPart("mergeRecheckFacts")];
}

/** The changes as one English list: an approval's end reason is kept in the host's English. */
function changeList(changes: SaidPart[]): string {
  return inLanguage(SOURCE_LANGUAGE, () =>
    formatList(changes.map((change) => wordSaid(change) ?? "")),
  );
}

/** Why asking again at the same version did not keep the approval, after what changed. */
function recheckEnd(changes: string, receipt: MergeReceipt | undefined): string {
  const d = receipt?.direction;
  if (!receipt) return englishOf(said("mergeRecheckUnasked", { changes }));
  if (d && receipt.choice === `ask:d:${d.id}`)
    return englishOf(said("mergeRecheckAsk", { changes, id: `d:${d.id}` }));
  if (receipt.choice === "none") return englishOf(said("mergeRecheckNone", { changes }));
  return englishOf(said("mergeRecheckUnsure", { changes }));
}

/** Only the ledger, at this target and with its current facts, can attest to the decision. */
export class MergeDirections {
  private readonly pending = new Map<string, { head: string }>();
  private readonly readings: MergeReadings;
  constructor(
    private readonly host: Host,
    private readonly input: MergeDecisionInputs,
  ) {
    this.readings = new MergeReadings(
      input.models,
      input.ledger,
      () => (this.host.now ? this.host.now() : Date.now()),
      input.onUnreadable ? (d) => input.onUnreadable?.(d) : undefined,
    );
  }
  enabled() {
    return this.input.models.allowsUse("merge");
  }

  /**
   * Read each direction whose words have no kept reading yet, so a merge offer
   * finds every reading kept and asks only the merge question: run at start
   * and whenever a direction is added, revised or retired. Nothing is read
   * while the merge use is off.
   */
  async readAhead(): Promise<void> {
    if (!this.enabled() || !this.input.everyDirection) return;
    // One at a time: a first start reads every direction, and each ask opens
    // a model session. A direction with a kept reading asks nothing (`MergeReadings.read`).
    for (const d of this.input.everyDirection()) {
      if (!this.enabled()) return;
      await this.readings.read([d], AbortSignal.timeout(MERGE_DECISION_DEADLINE_MS));
    }
  }

  private facts(record: TaskRecord, head: string, repo: string, own: boolean) {
    const policy = this.host.tasks.policiesOf(record);
    if (!policy || policy.autonomy.source !== "project" || !this.enabled()) return undefined;
    const project = this.host.repos.get(repo);
    const batch = project?.batch;
    // The run that started the work, not only the one that filed it: a
    // backlog task a sweep starts answers that sweep's direction.
    const run = this.host.tasks.capture.startingRun(record.id);
    const rule = run ? this.input.rule?.(run.ruleId) : undefined;
    return {
      batchDelivery: own && mergesInOwnBatch(record, project),
      projectMerges: policy.autonomy.value,
      captainWords: this.input.words(record),
      automation: run
        ? {
            ruleId: run.ruleId,
            ...(run.run !== undefined ? { run: run.run } : {}),
            ...(rule
              ? {
                  name: rule.name,
                  schedule: inLanguage(SOURCE_LANGUAGE, () => automationWhenWords(rule.spec)),
                }
              : {}),
          }
        : null,
      batchFix: !!batch && declarationsOf(batch, { taskId: record.id, head }).length > 0,
      care: policy.rigor.value,
      reviewAtHead:
        record.delivery?.reviewSha === head ? (record.delivery.reviewVerdict ?? null) : null,
      directions: this.input
        .directions(repo)
        .map(({ id, revision, text, origin, scope, heard }) => ({
          id,
          revision,
          text,
          origin,
          scope,
          heard,
        })),
    };
  }

  private context(record: TaskRecord, repo: string, facts: ReturnType<MergeDirections["facts"]>) {
    const project = this.host.repos.get(repo);
    return sha([facts, project?.origin, record.shape?.into ?? project?.workingBranch]);
  }

  /** The same facts as `context`, part by part, so a later reading can name the part that changed. */
  private digest(
    record: TaskRecord,
    repo: string,
    facts: NonNullable<ReturnType<MergeDirections["facts"]>>,
  ): MergeFactsDigest {
    const project = this.host.repos.get(repo);
    return {
      parts: {
        words: short(facts.captainWords),
        rigor: short(facts.care),
        review: short(facts.reviewAtHead),
        other: short([
          facts.batchDelivery,
          facts.projectMerges,
          facts.automation,
          facts.batchFix,
          project?.origin,
          record.shape?.into ?? project?.workingBranch,
        ]),
      },
      directions: facts.directions.map((d) => ({ id: d.id, revision: d.revision, sha: short(d) })),
    };
  }

  current(record: TaskRecord, review?: string, at?: string): MergeReceipt | "checking" | undefined {
    const t = target(record, review);
    if (!t || (at && t.head !== at) || !this.enabled()) return undefined;
    // A second offer can describe different work at the same head. Its predecessor cannot dispatch while the new question is open.
    if (this.pending.get(`${record.id}:${t.key}`)?.head === t.head) return "checking";
    const receipt = this.input.ledger.merge(record.id, t.key);
    if (!receipt || receipt.head !== t.head) return undefined;
    let facts: ReturnType<MergeDirections["facts"]>;
    try {
      facts = this.facts(record, t.head, t.repo, !t.pull);
    } catch {
      return undefined;
    }
    if (!facts || receipt.contextSha !== this.context(record, t.repo, facts)) return undefined;
    if (!receipt.direction) return receipt;
    const d = facts.directions.find(
      (d) => d.id === receipt.direction?.id && d.revision === receipt.direction.revision,
    );
    if (!d || (receipt.choice.startsWith("merge:") && (!d.heard || d.origin !== "captain-turn")))
      return undefined;
    return receipt.choice === `merge:d:${d.id}` || receipt.choice === `ask:d:${d.id}`
      ? receipt
      : undefined;
  }

  offer(
    record: TaskRecord,
    review: string | undefined,
    card: { title: string; body: string },
    risk?: RiskDeclaration,
  ): Promise<MergeReceipt | undefined> {
    return this.ask(record, review, {
      title: card.title,
      text: cardWords(card.body),
      ...(risk ? { risk } : {}),
    });
  }

  /**
   * A direction-issued approval whose answer no longer reads as current
   * (`current`): when only the facts the question read changed - a
   * direction recorded, revised or retired, the captain's words, the
   * rigor or the review - the question is asked again at the same
   * version with the card's own words, and the approval stands on an
   * answer that names a current, heard direction of the captain's. Any
   * other answer, or a change the question cannot be asked again for,
   * ends it in words that say what changed.
   */
  async recheck(
    record: TaskRecord,
    review: string | undefined,
    approval: DirectionApproval,
  ): Promise<MergeRecheck> {
    const invalidated = { ends: englishOf(said("mergeDirectionInvalidated")) };
    if (!this.enabled()) return { ends: englishOf(said("mergeDirectionUseOff")) };
    const t = target(record, review);
    if (!t || t.head !== approval.head) return invalidated;
    const receipt = this.input.ledger.merge(record.id, t.key);
    if (!receipt || receipt.row !== approval.row || receipt.head !== t.head) return invalidated;
    let facts: ReturnType<MergeDirections["facts"]>;
    try {
      facts = this.facts(record, t.head, t.repo, !t.pull);
    } catch {
      return invalidated;
    }
    if (!facts || receipt.contextSha === this.context(record, t.repo, facts)) return invalidated;
    const before = mergeFactChanges(receipt.digest, this.digest(record, t.repo, facts));
    if (!receipt.card) return { ends: recheckEnd(changeList(before), undefined) };
    let next: MergeReceipt | undefined;
    try {
      next = await this.ask(record, review, receipt.card);
    } catch (caught) {
      if (caught instanceof SupersededMergeOffer) return "again";
      throw caught;
    }
    const changes = changeList(next ? mergeFactChanges(receipt.digest, next.digest) : before);
    const d = next?.direction;
    if (next && d && next.choice === `merge:d:${d.id}`)
      return {
        stands: { ...approval, id: d.id, revision: d.revision, words: d.words, row: next.row },
      };
    return { ends: recheckEnd(changes, next) };
  }

  private async ask(
    record: TaskRecord,
    review: string | undefined,
    offeredCard: OfferedCard,
  ): Promise<MergeReceipt | undefined> {
    const t = target(record, review);
    if (!t) return undefined;
    const facts = this.facts(record, t.head, t.repo, !t.pull);
    if (!facts) return undefined;
    const contextSha = this.context(record, t.repo, facts);
    const mark = this.input.models.switchMark();
    const token = { head: t.head },
      key = `${record.id}:${t.key}`;
    const previous = this.input.ledger.merge(record.id, t.key);
    this.pending.set(key, token);
    const controller = new AbortController();
    const reusable = (stateSha: string) =>
      previous?.head === t.head &&
      (previous.outcome === "answered" || previous.outcome === "abstained") &&
      currentMergeVersion(previous.version) &&
      previous.contextSha === contextSha &&
      previous.stateSha === stateSha
        ? previous
        : undefined;
    let stateSha = sha([t.head, contextSha, offeredCard]);
    const fallback = {
      choice: "unsure" as const,
      outcome: "failed" as const,
      version: mergeAnswerVersion(MERGE_QUESTION_VERSION),
      model: undefined,
    };
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const read = async () => {
        // With no applicable directions the host knows the answer, without a model call.
        if (!facts.directions.length)
          return { ...fallback, choice: "none" as const, outcome: "answered" as const };
        // A different repository or review base must not borrow the task checkout's files.
        if (t.repo !== record.repoId || (t.pull && !t.pull.base && t.pull.branch !== record.branch))
          return fallback;
        const project = this.host.repos.get(t.repo);
        const branch =
          t.pull?.base ?? record.delivery?.prBase ?? branchWorkGoesInto(record, project);
        // A new rebuild instruction names a possible base for a later commit, not a change to this head’s permission.
        const batchBases =
          facts.batchDelivery && project?.batch
            ? offeredRebuildBases(project.batch, record.id)
            : undefined;
        const files = await this.host
          .copiesOf?.(record.deviceId ?? null)
          .fileStats(record.id, t.head, branch, batchBases);
        if (!files || controller.signal.aborted) return fallback;
        const { risk, ...card } = offeredCard;
        const input = { ...facts, card, files, ...(risk ? { risk } : {}) };
        // Compare the actual question inputs, never the random fence around the card.
        stateSha = sha(input);
        return (
          reusable(stateSha) ??
          readMergeQuestion(this.input.models, this.readings, record.id, input, controller.signal)
        );
      };
      const result = await Promise.race([
        read().catch(() => fallback),
        new Promise<typeof fallback>((resolve) => {
          timer = setTimeout(() => {
            controller.abort();
            resolve(fallback);
          }, MERGE_DECISION_DEADLINE_MS);
        }),
      ]);
      const current = this.host.tasks.get(record.id);
      const now = current && target(current, review);
      if (this.pending.get(key) !== token || now?.head !== t.head || now.key !== t.key || !current)
        // i18n-exempt: a tool refusal served to the crewmate offering the merge
        throw new SupersededMergeOffer(
          "Another version or newer merge offer took the place of this card. Show the current offer instead.",
        );
      const latest = this.facts(current, t.head, t.repo, !t.pull);
      if (!latest) return undefined;
      if (
        this.input.models.switchMark() !== mark ||
        this.context(current, t.repo, latest) !== contextSha
      )
        // i18n-exempt: a tool refusal served to the crewmate offering the merge
        throw new SupersededMergeOffer(
          "The facts for this merge changed while its card was being checked. Show the current offer instead.",
        );
      const cached = reusable(stateSha);
      if (cached) return cached;
      const direction = facts.directions.find(
        (d) => result.choice === `merge:d:${d.id}` || result.choice === `ask:d:${d.id}`,
      );
      const receipt = this.input.ledger.recordMerge(
        record.id,
        t.key,
        this.host.now?.() ?? Date.now(),
        {
          head: t.head,
          version: result.version,
          stateSha,
          contextSha,
          choice: result.choice,
          outcome: result.outcome,
          ...("answer" in result && result.answer
            ? {
                answer: {
                  value: result.answer.value,
                  outcome: result.answer.outcome,
                  ...(result.answer.source ? { source: result.answer.source } : {}),
                  ...(result.answer.reason ? { reason: result.answer.reason } : {}),
                  ...(result.answer.detail ? { detail: result.answer.detail } : {}),
                },
              }
            : {}),
          ...("stoppedBy" in result && result.stoppedBy ? { stoppedBy: result.stoppedBy } : {}),
          card: offeredCard,
          digest: this.digest(current, t.repo, latest),
          ...(direction
            ? {
                direction: {
                  id: direction.id,
                  revision: direction.revision,
                  words: direction.text,
                },
              }
            : {}),
        },
        "model" in result ? result.model : undefined,
      );
      const line = said("mergeDirectionAtVersion", {
        head: t.head.slice(0, 12),
        answer: mergeAnswerWords(receipt),
      });
      this.host.tasks.note(record.id, englishOf(line), {
        news: true,
        data: { mergeDecision: receipt.row, head: t.head, said: line },
      });
      return receipt;
    } finally {
      clearTimeout(timer);
      controller.abort();
      if (this.pending.get(key) === token) this.pending.delete(key);
    }
  }
}
