import { z } from "zod";
import type { ActionLine } from "./actions";
import {
  type AutomationList,
  type AutomationRule,
  automationSpecSchema,
  automationStandingStartsSchema,
  scheduleDetailsWords,
} from "./automation";
import { automationValue } from "./automationActionValue";
import { commitSchema } from "./workIdentity";

function automationRule(current: unknown, id: unknown): AutomationRule {
  const list = current as AutomationList;
  if (list.state === "unavailable") throw new Error(list.reason);
  const rule = list.rules.find((entry) => entry.id === id);
  if (!rule) throw new Error(`No automation ${id}. Its id is in this action's current value.`);
  return rule;
}
const automationIdSchema = z.string().trim().min(1).max(64);

/** The catalog's Automation lines (docs/automation.md, "One owner"). */
export const automationLines = {
  // Settings → Automation's own changes (docs/automation.md, "One owner").
  // The words are the Scheduler's, and the trail is the dispatcher's.
  "automation-edit": {
    fields: ["id", "name", "spec", "prompt", "projectId", "standingStarts", "enable", "reconnect"],
    area: "automation",
    tier: "asked",
    change: "inf:automation:save",
    current: "inf:automation:list",
    value: z.strictObject({
      id: automationIdSchema,
      name: z.string().max(80).optional(),
      spec: automationSpecSchema.optional(),
      prompt: z.string().trim().min(1).optional(),
      projectId: z.string().min(1).nullable().optional(),
      standingStarts: automationStandingStartsSchema.optional(),
      enable: z.boolean().optional(),
      reconnect: z.literal(true).optional(),
    }),
    line: `Edit one automation by id when asked: its name, spec, prompt or projectId (null takes it off); what you leave out stays. standingStarts is the captain's standing answer to offers to start work that readers of its runs propose, by the runbook offer's id, each the id of one of its choices that may stand, such as {"reproduce": "start"} to file and start every reproduce step or {"plan": "later"} to file each plan to wait on request, with no row; it replaces the answers the rule had, an offer left out asks again, and {} clears them. enable true turns a draft or a paused one on. reconnect true has an event rule that waits (stopped) listen to what its integration's id is connected to now. ${scheduleDetailsWords()} Its current value is the app's record of each rule: lastFired is when it last ran (null if never), and failing says since when an event rule's every look has failed; app_state read automation.history with its id lists its recent runs. A rule with source comes from a file in that project's repository: its name, spec, prompt and projectId change only in that file, so propose a change to the file instead; enable and standingStarts still work, and pending is a change to its file that runs only after the captain's Apply in Settings.`,
    toRequest: (v, current) => {
      const rule = automationRule(current, v.id);
      const projectId =
        v.projectId === undefined ? rule.projectId : ((v.projectId as string | null) ?? undefined);
      return [
        {
          id: rule.id,
          name: (v.name as string | undefined) ?? rule.name ?? "",
          spec: v.spec ?? rule.spec,
          prompt: (v.prompt as string | undefined) ?? rule.prompt,
          ...(projectId ? { projectId } : {}),
          ...(v.standingStarts ? { standingStarts: v.standingStarts } : {}),
          ...(v.enable === true ? { enable: true } : {}),
          ...(v.reconnect === true ? { reconnect: true } : {}),
        },
      ];
    },
    readValue: (current) => automationValue(current),
    done: (v) => String(v.text),
  },
  "automation-state": {
    area: "automation",
    tier: "judgment",
    change: "inf:automation:state",
    current: "inf:automation:list",
    value: z.strictObject({ id: automationIdSchema, change: z.enum(["pause", "resume"]) }),
    line: "Pause or resume one automation by id on your own judgment: a paused one sends nothing, and its unsent prompts are taken back. A draft turns on only through automation-edit.",
    toRequest: (v, current) => {
      const rule = automationRule(current, v.id);
      if (v.change === "resume" && rule.state === "draft")
        throw new Error(
          "This automation is a draft: turn it on with automation-edit, enable true.",
        );
      return [rule.id, v.change];
    },
    readValue: (current) => automationValue(current, true),
    done: (v) => String(v.text),
  },
  "automation-pause-all": {
    area: "automation",
    tier: "judgment",
    change: "inf:automation:pause-all",
    current: "inf:automation:list",
    value: z.strictObject({}),
    line: "Pause every running automation at once on your own judgment; drafts and paused ones stay as they are.",
    toRequest: () => [],
    readValue: (current) => automationValue(current, true),
    done: (v) => String(v.text),
  },
  // A rule's notes are the captain's to change in Settings and its runs'
  // crewmates' by file (docs/automation.md, "A rule's notes"); never the
  // first mate's.
  "automation-notes": {
    area: "automation",
    tier: "yours",
    // A notes save changes nothing the list reads back, so it always trails.
    alwaysTrail: true,
    change: "inf:automation:notes-save",
    current: "inf:automation:list",
    value: z.strictObject({ id: automationIdSchema, text: z.string() }),
    line: "An automation's notes change only in Settings or by its run's crewmate.",
    toRequest: (v, current) => [automationRule(current, v.id).id, v.text],
    readValue: (current) => automationValue(current, true),
    done: (v) => String(v.text),
  },
  // A file rule's waiting change is the captain's to apply (docs/project-files.md, "Apply").
  "automation-apply": {
    area: "automation",
    tier: "yours",
    change: "inf:automation:apply",
    current: "inf:automation:list",
    value: z.strictObject({ id: automationIdSchema, commit: commitSchema }),
    line: "A change to a project file rule that the captain did not merge runs only after their Apply in Settings.",
    toRequest: (v, current) => [automationRule(current, v.id).id, v.commit],
    readValue: (current) => automationValue(current, true),
    done: (v) => String(v.text),
  },
  "automation-delete": {
    area: "automation",
    tier: "judgment",
    change: "inf:automation:delete",
    current: "inf:automation:list",
    value: z.strictObject({ id: automationIdSchema }),
    line: "Delete one automation and its run history by id on your own judgment, as cancel_schedule does.",
    toRequest: (v, current) => [automationRule(current, v.id).id],
    readValue: (current) => automationValue(current, true),
    done: (v) => String(v.text),
  },
} as const satisfies Record<string, ActionLine>;
