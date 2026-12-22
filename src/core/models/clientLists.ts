import { CLAUDE_CLIENT_MISSING_TEXT } from "@shared/claudeClient";
import { accessFlagSettings, readClaudeAccess } from "../claude/claudeAccess";
import { claudeClientVersion, resolveClaudeExecutable } from "../claude/claudeCli";
import {
  type ClaudeModelRow,
  claudeCatalogIsBuiltInPicker,
  claudeCatalogIsOutdated,
  claudeServedModels,
  readClaudeModelCatalog,
} from "../claude/claudeModelCatalog";
import { sessionCatalog, tryExclusiveStoreTask } from "../claude/claudeStoreLease";
import type { CatalogAccount, CatalogReader } from "./servedModels";

/**
 * The runtime read for the one subscription served by its own client
 * (docs/model-lists.md). It asks the client the account runs under - the
 * only authority on what that subscription serves on this machine - and
 * reports a failure as a failure, never as an empty catalog.
 *
 * Claude: the installed client's own account-aware catalog
 * (`supportedModels()`), read in the account's own folder - never another
 * login's, which may serve another plan's models - under that folder's store lease as a one-shot.
 * While a session holds the store, no second client starts there - the same
 * courtesy the idle rejection request pays (claudeAuth.ts): the read asks the
 * session's own attached client instead (`sessionCatalog`), and DEFERS when
 * no session offers one or its client does not answer. A deferred read keeps
 * what is in hand and is retried on the next pass.
 */
export function claudeListReader(options: {
  configDir: (account: CatalogAccount) => string;
  read?: (configDir: string) => Promise<ClaudeModelRow[]>;
  clientVersion?: () => Promise<string | undefined>;
}): CatalogReader {
  const read =
    options.read ??
    (async (configDir: string) =>
      readClaudeModelCatalog({
        configDir,
        utilityQos: true,
        settings: accessFlagSettings(await readClaudeAccess()),
      }));
  const version =
    options.clientVersion ??
    (async () => {
      const executable = resolveClaudeExecutable();
      return executable ? claudeClientVersion(executable) : undefined;
    });
  return async (account) => {
    const configDir = options.configDir(account);
    type Outcome =
      | { ok: true; rows: ClaudeModelRow[]; version?: string }
      | { ok: false; error: string };
    const claimed = await tryExclusiveStoreTask(configDir, async (): Promise<Outcome> => {
      try {
        return { ok: true, rows: await read(configDir), version: await version() };
      } catch (caught) {
        return { ok: false, error: caught instanceof Error ? caught.message : String(caught) };
      }
    });
    let outcome: Outcome;
    if (claimed.ran) outcome = claimed.value;
    else {
      const live = claimed.refusal === "session_active" ? sessionCatalog(configDir) : undefined;
      if (!live) return { status: "deferred" };
      // A client that holds the store but fails to answer told nothing about
      // the account: the read stays deferred, never a failure of the list.
      const rows = await live().catch(() => undefined);
      if (!rows) return { status: "deferred" };
      outcome = { ok: true, rows, version: await version().catch(() => undefined) };
    }
    if (!outcome.ok) {
      if (outcome.error === CLAUDE_CLIENT_MISSING_TEXT)
        return { status: "failed", reason: "no_client" };
      if (/in time/i.test(outcome.error)) return { status: "failed", reason: "timeout" };
      return { status: "failed", reason: "error", detail: outcome.error };
    }
    if (claudeCatalogIsOutdated(outcome.rows, outcome.version)) {
      return {
        status: "failed",
        reason: "unrecognised",
        detail: "client catalog predates Haiku 5.5",
      };
    }
    if (claudeCatalogIsBuiltInPicker(outcome.rows)) {
      return {
        status: "failed",
        reason: "unrecognised",
        detail: "client answered with aliases only, the shape of its built-in picker",
      };
    }
    return { status: "ok", models: claudeServedModels(outcome.rows) };
  };
}
