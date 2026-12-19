import { rm } from "node:fs/promises";
import { git } from "./git";

export type ObjectFormat = "sha1" | "sha256";

/**
 * Removes the repository at `dir` when it was made in another object format
 * than `format` and holds nothing but what `own` allows, for its caller to
 * make again in `format`; refuses one that holds more. Git fixes a
 * repository's format when it is made and fetches only between
 * repositories of one format, so a repository here in the other format can
 * never take the home's commits it is kept for (docs/helper.md, "Its
 * working copies"). What it holds is every ref, each passed to `own`, every
 * working copy of it beside its own checkout, and an edit in that checkout
 * once it has a commit: before its first commit, a checkout holds only
 * what the app was making it with.
 */
export async function clearOtherFormat(
  dir: string,
  format: ObjectFormat,
  what: string,
  own: (ref: string, commit: string) => Promise<boolean>,
): Promise<void> {
  // Only a repository whose top is `dir`: in any other folder git reads one above it.
  const gitDir = await git(dir, ["rev-parse", "--git-dir"]).catch(() => "");
  if (gitDir !== "." && gitDir !== ".git") return;
  const made = await git(dir, ["rev-parse", "--show-object-format"]);
  if (made === format) return;
  if (await holdsMore(dir, own))
    throw new Error(
      `${what} holds work in ${nameOf(made)}, and the home's is ${nameOf(format)}; git moves commits only between repositories of one object format.`,
    );
  await rm(dir, { recursive: true, force: true });
}

async function holdsMore(
  dir: string,
  own: (ref: string, commit: string) => Promise<boolean>,
): Promise<boolean> {
  const refs = await git(dir, ["for-each-ref", "--format=%(refname)%09%(objectname)"]);
  for (const line of refs.split("\n").filter(Boolean)) {
    const [ref = "", commit = ""] = line.split("\t");
    if (!(await own(ref, commit))) return true;
  }
  const worktrees = await git(dir, ["worktree", "list", "--porcelain"]);
  if (worktrees.split("\n").filter((line) => line.startsWith("worktree ")).length > 1) return true;
  if ((await git(dir, ["rev-parse", "--is-bare-repository"])) === "true") return false;
  const born = await git(dir, ["rev-parse", "--verify", "--quiet", "HEAD^{commit}"]).catch(
    () => "",
  );
  return born !== "" && (await git(dir, ["status", "--porcelain"])) !== "";
}

function nameOf(format: string): string {
  return format === "sha256" ? "SHA-256" : format === "sha1" ? "SHA-1" : format;
}
