import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page, test } from "@playwright/test";
import { CLAUDE_MODELS } from "../../src/core/claude/claudeModels";
import {
  modelAddedLead,
  modelAddedNote,
  modelGoneLead,
  modelGoneNote,
} from "../../src/core/routing/modelNews";
import * as m from "../../src/shared/i18n/messages.generated";
import { levelList } from "../../src/shared/levelWords";
import { CLAUDE_PROVIDER_ID, catalogEntry } from "../../src/shared/providers";
import { scratchDir } from "../helpers/scratchDirs";
import { seedAccountRegistry, seedAccountStore } from "./accountFixtures";
import { expectClaudeConnected, launchSignedInClaude } from "./claudeAccount";
import { SHORT_TICK } from "./launch";
import {
  type MockClaudeClientOptions,
  writeClaudeModelListing,
  writeMockClaudeClient,
} from "./mockClaudeClient";
import { modelsSection } from "./modelsBoard";
import { regionShot } from "./pictures";
import { feedLine } from "./rails";
import { claudeStarter } from "./starters";
import { focusOn, pressKey, runFromSearch } from "./windowKeys";

/**
 * Lean model lists (captain, 2026-09-23; docs/model-lists.md), end to end
 * against the app's real runtime read of a Claude account's catalog - the
 * stand-in client answers the SDK's model list with the current four
 * models and nine older generations, plus what each test adds.
 *
 * The two rules under test are the captain's: nothing waits on a read, and
 * a failed read falls back to the shipped catalog silently. And the lean
 * rule itself: a family's newest generation is a row, the rest of the
 * catalog is reachable by name only, and the news is one line per new
 * generation and one per model that left - never one per catalog id.
 */

const CLAUDE_ACCOUNT = "acct_claude_lean";

const CLAUDE = catalogEntry(CLAUDE_PROVIDER_ID)?.name ?? CLAUDE_PROVIDER_ID;

/** A feed line holding the product's own words, wherever they fall in it. */
const holding = (words: string) => new RegExp(words.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));

/** A Claude row's offering key on the board. */
const rowKey = (id: string) => `${CLAUDE_PROVIDER_ID}/${id}`;

/** The shipped catalog's rows, by offering key: what serves until a read lands, and after one fails. */
const SHIPPED_ROWS = CLAUDE_MODELS.map((model) => rowKey(model.id)).sort();

const MEDIUM_STARTER = claudeStarter("medium");

type Row = { value: string; displayName: string };

// The approved Fable 5.2 update follows the installed 2.1.321 client's
// listing, and Opus 5.6 the 2.1.356 client's.
const CLAUDE_CURRENT: Row[] = [
  { value: "claude-fable-5-2", displayName: "Fable 5.2" },
  { value: "claude-fable-5-1", displayName: "Fable 5.1" },
  { value: "claude-opus-5-6", displayName: "Opus 5.6" },
  { value: "claude-opus-5-5", displayName: "Opus 5.5" },
  { value: "claude-sonnet-5-5", displayName: "Sonnet 5.5" },
  { value: "claude-haiku-5-5", displayName: "Haiku 5.5" },
  { value: "claude-haiku-4-5", displayName: "Haiku 4.5" },
  { value: "claude-opus-5", displayName: "Opus 5" },
  { value: "claude-fable-5", displayName: "Fable 5" },
  { value: "claude-opus-4-8", displayName: "Opus 4.8" },
  { value: "claude-opus-4-7", displayName: "Opus 4.7" },
  { value: "claude-opus-4-6", displayName: "Opus 4.6" },
  { value: "claude-sonnet-5", displayName: "Sonnet 5" },
  { value: "claude-sonnet-4-6", displayName: "Sonnet 4.6" },
];

/** A future generation that the shipped list has not named yet. */
const WITH_SONNET_5_6: Row[] = [
  { value: "claude-sonnet-5-6", displayName: "Sonnet 5.6" },
  ...CLAUDE_CURRENT,
];

function seedClaudeAccount(userDataDir: string, enabled = true): void {
  // Vault bookkeeping only; the login lives in HOME/.claude (CD-1=B).
  seedAccountStore(userDataDir, "anthropic-claude", CLAUDE_ACCOUNT, {
    recursive: true,
    mode: 0o700,
  });
  seedAccountRegistry(
    userDataDir,
    [
      {
        id: CLAUDE_ACCOUNT,
        providerId: "anthropic-claude",
        kind: "subscription_oauth",
        label: "Personal Max",
        enabled,
        createdAt: Date.parse("2026-08-03T00:00:00Z"),
      },
    ],
    {},
    { mode: 0o600 },
  );
}

async function openModels(page: Page) {
  if ((await page.getByRole("tab", { name: "Intelligence" }).count()) === 0) {
    await page.getByRole("button", { name: "Settings" }).click();
  }
  await page.getByRole("tab", { name: "Intelligence" }).click();
  const models = modelsSection(page);
  await expect(models).toBeVisible({ timeout: 20_000 });
  const head = models.getByRole("button", { name: /^Models/ });
  if ((await head.getAttribute("aria-expanded")) !== "true") await head.click();
  await expect(head).toHaveAttribute("aria-expanded", "true");
  return models;
}

async function claudeRows(page: Page): Promise<string[]> {
  const keys = await page
    .locator("[data-model-row^='anthropic-claude/']")
    .evaluateAll((rows) => rows.map((row) => row.getAttribute("data-model-row") ?? ""));
  return [...new Set(keys)].sort();
}

function claudeLaunch(
  userDataDir: string,
  options: MockClaudeClientOptions,
  env: Record<string, string> = {},
) {
  return launchSignedInClaude(CLAUDE_ACCOUNT, {
    withMockProvider: true,
    userDataDir,
    env: {
      ...env,
      // Dummy credentials never reach the provider's allowance endpoint.
      INFINITARY_CLAUDE_USAGE_URL: "http://127.0.0.1:9/usage",
      INFINITARY_CLAUDE_CLI: writeMockClaudeClient(join(userDataDir, "claude-stub"), options),
    },
  });
}

test("a catalog read that never answers holds nothing up: the shipped list serves", async () => {
  const userDataDir = scratchDir("infinitary-e2e-");
  seedClaudeAccount(userDataDir);
  const listing = join(userDataDir, "claude-listing.json");
  writeClaudeModelListing(listing, CLAUDE_CURRENT);
  const app = await claudeLaunch(userDataDir, {
    listModelsFile: listing,
    listModelsHangMs: 10 * 60_000,
  });
  try {
    await expectClaudeConnected(app.page, CLAUDE_ACCOUNT);
    // The pool answers from the shipped catalog while the read is out: the
    // read hangs for ten minutes, far past this test's own time, so an
    // answer at all is an answer that did not wait for it.
    const available = await app.page.evaluate(() => window.infinitary.models.available());
    expect(available).toContainEqual({ provider: CLAUDE_PROVIDER_ID, id: MEDIUM_STARTER.id });
    expect(available).not.toContainEqual({ provider: CLAUDE_PROVIDER_ID, id: "claude-sonnet-5" });

    const models = await openModels(app.page);
    await expect(
      models
        .locator('[data-slot-group="medium"]')
        .getByRole("button", { name: MEDIUM_STARTER.name, exact: true }),
    ).toBeVisible();
    expect(await claudeRows(app.page)).toEqual(SHIPPED_ROWS);
  } finally {
    await app.close();
  }
});

test("a Claude account read at runtime: the newest generations, a kept model that left, and a failed read", async () => {
  // One account across three launches: each step reads what the one before
  // it left in the account's catalog and slots. Each launch keeps the minute
  // it had as a test of its own.
  test.setTimeout(3 * 60_000);
  const userDataDir = scratchDir("infinitary-e2e-");
  const listing = join(userDataDir, "claude-listing.json");
  seedClaudeAccount(userDataDir);

  await test.step("lists each family's newest generation, says so once, and leaves the rest by name", async () => {
    writeClaudeModelListing(listing, WITH_SONNET_5_6);
    const app = await claudeLaunch(userDataDir, { listModelsFile: listing });
    try {
      await expectClaudeConnected(app.page, CLAUDE_ACCOUNT);
      // One line for the new generation once the read lands, and none for
      // the nine older ones.
      await expect(feedLine(app.page, modelAddedNote(CLAUDE, "claude-sonnet-5-6", []))).toBeVisible(
        { timeout: 25_000 },
      );
      await expect(feedLine(app.page, holding(modelAddedLead(CLAUDE)))).toHaveCount(1);

      const models = await openModels(app.page);
      await expect(
        models
          .locator('[data-slot-group="off"]')
          .getByRole("button", { name: "Claude Sonnet 5.6", exact: true }),
      ).toBeVisible({ timeout: 25_000 });
      // Six rows for fifteen served ids: each family's newest, plus the
      // Opus 5.5 and Sonnet 5.5 starters they have not replaced yet.
      expect(await claudeRows(app.page)).toEqual(
        [...SHIPPED_ROWS, rowKey("claude-sonnet-5-6")].sort(),
      );

      // An older generation is reachable by name from a slot's picker, and
      // choosing it keeps it listed.
      const low = models.locator('[data-slot-group="low"]');
      await low.getByRole("button", { name: "Add model" }).click();
      const picker = low.getByRole("group", { name: `Add a model to ${levelList(["low"])}` });
      await picker
        .getByRole("textbox", { name: `Find a model to add to ${levelList(["low"])}` })
        .fill("opus 4.8");
      await picker
        .getByRole("button", { name: `Add Claude Opus 4.8 to ${levelList(["low"])}` })
        .click();
      await expect(low.getByRole("button", { name: "Claude Opus 4.8", exact: true })).toBeVisible();
      expect(await claudeRows(app.page)).toContain(rowKey("claude-opus-4-8"));

      await app.page.screenshot({ path: test.info().outputPath("dark-models-lean-claude.png") });
    } finally {
      await app.close();
    }
  });

  await test.step("announces once a kept model a later successful read no longer serves", async () => {
    // Claude drops Opus 4.8 between launches; the person had kept it in low.
    writeClaudeModelListing(
      listing,
      WITH_SONNET_5_6.filter((row) => row.value !== "claude-opus-4-8"),
    );
    const app = await claudeLaunch(userDataDir, { listModelsFile: listing });
    try {
      await expectClaudeConnected(app.page, CLAUDE_ACCOUNT);
      // A model the account no longer serves has no label left to read,
      // so the line names it by id, as the arrival line does.
      await expect(
        feedLine(app.page, modelGoneNote(CLAUDE, "claude-opus-4-8", ["low"])),
      ).toBeVisible({ timeout: 25_000 });
      await expect(feedLine(app.page, holding(modelGoneLead(CLAUDE)))).toHaveCount(1);
    } finally {
      await app.close();
    }
  });

  await test.step("a failed read falls back to the shipped list and says nothing", async () => {
    writeClaudeModelListing(listing, "Authentication required\n");
    const app = await claudeLaunch(userDataDir, { listModelsFile: listing });
    try {
      await expectClaudeConnected(app.page, CLAUDE_ACCOUNT);
      // A failure is not evidence a model left: no line about Sonnet 5.6,
      // once the read has failed. The app logs the failed read before the
      // models and their news follow it (`ServedModels`, as
      // quota-live-sensor.spec.ts waits); a line the core sent then reached
      // the window before the answer to a later read, and two frames after
      // that answer the feed has drawn it.
      await expect
        .poll(() => readFileSync(join(app.diagnosticsDir, "main.stderr.log"), "utf8"), {
          timeout: 25_000,
        })
        .toContain(`[models] ${CLAUDE_PROVIDER_ID} model list unavailable`);
      await app.page.evaluate(async () => {
        await window.infinitary.models.available();
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      });
      await expect(
        feedLine(app.page, modelGoneNote(CLAUDE, "claude-opus-4-8", ["low"])),
      ).toBeVisible();
      await expect(
        feedLine(app.page, holding(`${modelGoneLead(CLAUDE)}claude-sonnet-5-6`)),
      ).toHaveCount(0);

      const models = await openModels(app.page);
      // Shipped: Sonnet 5.6 is not in it, so its row goes; the current
      // four serve on.
      await expect(
        models.getByRole("button", { name: "Claude Sonnet 5.6", exact: true }),
      ).toHaveCount(0, { timeout: 25_000 });
      await expect(
        models
          .locator('[data-slot-group="medium"]')
          .getByRole("button", { name: MEDIUM_STARTER.name, exact: true }),
      ).toBeVisible();
    } finally {
      await app.close();
    }
  });
});

test("an older successful catalog cannot remove the runnable Haiku low starter", async () => {
  const userDataDir = scratchDir("infinitary-e2e-");
  seedClaudeAccount(userDataDir, false);
  const listing = join(userDataDir, "claude-listing.json");
  writeClaudeModelListing(
    listing,
    CLAUDE_CURRENT.filter((row) => row.value !== "claude-haiku-5-5"),
  );
  const app = await claudeLaunch(userDataDir, { listModelsFile: listing, version: "2.1.290" });
  try {
    await expectClaudeConnected(app.page, CLAUDE_ACCOUNT);
    // A successful metadata response is not an exhaustive catalog on this client.
    // The fallback remains available for routing.
    const log: string[] = [];
    app.app.process().stderr?.on("data", (chunk) => log.push(String(chunk)));
    await app.page.evaluate(
      (id) => window.infinitary.accounts.setEnabled(id, true),
      CLAUDE_ACCOUNT,
    );
    await expect.poll(() => log.join("")).toContain("client catalog predates Haiku 5.5");
    expect(await app.page.evaluate(() => window.infinitary.models.available())).toContainEqual({
      provider: "anthropic-claude",
      id: "claude-haiku-5-5",
    });
  } finally {
    await app.close();
  }
});

// INF-8664's approved plan, part 2: opening Settings reads an account's list
// again once its last read is ten periods old, and no read runs a turn.
test("opening Settings reads a list again: a model the account gained since shows in Add model", async () => {
  test.setTimeout(2 * 60_000);
  const userDataDir = scratchDir("infinitary-e2e-");
  seedClaudeAccount(userDataDir);
  const listing = join(userDataDir, "claude-listing.json");
  const reads = join(userDataDir, "claude-list-reads.log");
  const answered = () =>
    existsSync(reads) ? readFileSync(reads, "utf8").split("\n").filter(Boolean) : [];
  const readCount = () => answered().filter((line) => line === "initialize").length;
  writeClaudeModelListing(listing, CLAUDE_CURRENT);
  // SHORT_TICK's two-second period makes the ten periods twenty seconds.
  const app = await claudeLaunch(
    userDataDir,
    { listModelsFile: listing, listModelsLog: reads },
    SHORT_TICK,
  );
  try {
    await expectClaudeConnected(app.page, CLAUDE_ACCOUNT);
    await expect.poll(readCount, { timeout: 25_000 }).toBeGreaterThanOrEqual(1);
    const first = readCount();
    // The account gains a model after its last read, with the app open.
    writeClaudeModelListing(listing, WITH_SONNET_5_6);

    // The person comes back to Settings later: the opening reads the list.
    // Leaving the Intelligence tab and coming back mounts it again.
    await expect(async () => {
      await openModels(app.page);
      await app.page.getByRole("tab", { name: "General", exact: true }).click();
      await openModels(app.page);
      await expect.poll(readCount, { timeout: 3_000 }).toBeGreaterThan(first);
    }).toPass({ timeout: 60_000, intervals: [2_000] });

    const models = await openModels(app.page);
    const low = models.locator('[data-slot-group="low"]');
    await low.getByRole("button", { name: "Add model" }).click();
    const picker = low.getByRole("group", { name: `Add a model to ${levelList(["low"])}` });
    await picker
      .getByRole("textbox", { name: `Find a model to add to ${levelList(["low"])}` })
      .fill("sonnet 5.6");
    await expect(
      picker.getByRole("button", { name: `Add Claude Sonnet 5.6 to ${levelList(["low"])}` }),
    ).toBeVisible({ timeout: 25_000 });
    await regionShot(low, test.info().outputPath("evidence", "settings-open-gained-model.png"));

    // Every read was a model-list read: no catalog session sent a turn.
    expect(answered().filter((line) => line === "message user")).toEqual([]);
  } finally {
    await app.close();
  }
});

// INF-8664's approved plan, part 3: "Check for new models" in an account
// row's menu, with the line "Uses no allowance", reads that account's list
// now and says "Checked just now"; it is reached by keys and from command
// search, and no read runs a turn.
test("Check for new models reads an account's list now, from its row's menu or command search", async () => {
  test.setTimeout(2 * 60_000);
  const userDataDir = scratchDir("infinitary-e2e-");
  seedClaudeAccount(userDataDir);
  const listing = join(userDataDir, "claude-listing.json");
  const reads = join(userDataDir, "claude-list-reads.log");
  const answered = () =>
    existsSync(reads) ? readFileSync(reads, "utf8").split("\n").filter(Boolean) : [];
  const readCount = () => answered().filter((line) => line === "initialize").length;
  writeClaudeModelListing(listing, CLAUDE_CURRENT);
  const app = await claudeLaunch(userDataDir, { listModelsFile: listing, listModelsLog: reads });
  try {
    await expectClaudeConnected(app.page, CLAUDE_ACCOUNT);
    await openModels(app.page);
    await expect.poll(readCount, { timeout: 25_000 }).toBeGreaterThanOrEqual(1);
    // The account gains a model just after Settings opened, inside the ten
    // minutes that keep Settings from reading it again.
    writeClaudeModelListing(listing, WITH_SONNET_5_6);
    const before = readCount();

    const row = app.page.locator(`[data-account-row="${CLAUDE_ACCOUNT}"]`);
    const kebab = row.getByRole("button", {
      name: m.settingsSubscriptionsRowActions({ account: "Personal Max" }),
    });
    await focusOn(kebab);
    await pressKey(kebab, "Enter");
    const item = app.page.getByRole("menuitem", {
      name: new RegExp(m.settingsSubscriptionsMenuCheckModels()),
    });
    await expect(item).toContainText(m.settingsSubscriptionsMenuCheckModelsDetail());
    await focusOn(item);
    await pressKey(item, "Enter");
    const line = app.page.locator(`[data-model-check="${CLAUDE_ACCOUNT}"]`);
    await expect(line).toHaveText(m.settingsSubscriptionsModelCheckDone(), { timeout: 25_000 });
    expect(readCount()).toBe(before + 1);

    const models = await openModels(app.page);
    const low = models.locator('[data-slot-group="low"]');
    await low.getByRole("button", { name: "Add model" }).click();
    const picker = low.getByRole("group", { name: `Add a model to ${levelList(["low"])}` });
    await picker
      .getByRole("textbox", { name: `Find a model to add to ${levelList(["low"])}` })
      .fill("sonnet 5.6");
    await expect(
      picker.getByRole("button", { name: `Add Claude Sonnet 5.6 to ${levelList(["low"])}` }),
    ).toBeVisible({ timeout: 25_000 });

    // From command search, wherever the person is: every such row checks.
    await app.page.getByRole("tab", { name: "General", exact: true }).click();
    // The menu press's line still shows for its minute, so only the read
    // count tells that the command ran.
    await runFromSearch(app.app, app.page, "models.check");
    await expect.poll(readCount, { timeout: 25_000 }).toBeGreaterThanOrEqual(before + 2);

    expect(answered().filter((line) => line === "message user")).toEqual([]);
  } finally {
    await app.close();
  }
});
