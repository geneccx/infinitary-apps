/**
 * The Terminal's own Claude Code login on a Windows PC whose HOME names a
 * folder other than the profile, as Git for Windows, MSYS2 and Cygwin users
 * often set it. Claude Code keeps `.claude` and `.claude.json` under the
 * folder Node's `os.homedir()` names, which on Windows is %USERPROFILE%
 * whatever HOME says, so the app reads that login there and not under %HOME%.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { scratchDir } from "../../../tests/helpers/scratchDirs";

// The readers ask the system they run on here; on Windows they read the profile.
vi.mock("../platform", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../platform")>();
  return { ...actual, hostPlatform: (): NodeJS.Platform => "win32" };
});

// A module the test setup already loaded keeps the real platform, so the
// readers are loaded again under the mock above.
vi.resetModules();
const { clearClaudeCredentialCache, defaultClaudeConfigDir, readClaudeStore } = await import(
  "./claudeQuota"
);

beforeEach(() => clearClaudeCredentialCache());

/** One Claude Code login as the client writes it on Windows, where it keeps no Keychain item. */
function writeLogin(home: string, login: { email: string; account: string; token: string }) {
  mkdirSync(join(home, ".claude"), { recursive: true });
  writeFileSync(
    join(home, ".claude", ".credentials.json"),
    JSON.stringify({
      claudeAiOauth: {
        accessToken: login.token,
        refreshToken: `${login.token}-refresh`,
        expiresAt: 4_102_444_800_000,
        scopes: ["user:inference", "user:profile", "user:sessions:claude_code"],
        subscriptionType: "max",
      },
    }),
  );
  writeFileSync(
    join(home, ".claude.json"),
    JSON.stringify({
      numStartups: 4,
      oauthAccount: {
        accountUuid: login.account,
        emailAddress: login.email,
        organizationUuid: "org-personal",
        organizationName: `${login.email}'s Organization`,
      },
    }),
  );
}

/** A Windows profile, and HOME naming another folder that holds an older login of its own. */
function windowsProfileWithHomeElsewhere() {
  const root = scratchDir("infinitary-claude-windows-home-");
  const profile = join(root, "Users", "sam");
  const home = join(root, "home", "sam");
  writeLogin(profile, {
    email: "sam@example.com",
    account: "account-profile",
    token: "profile-token",
  });
  writeLogin(home, { email: "old-sam@example.com", account: "account-home", token: "home-token" });
  const env: NodeJS.ProcessEnv = { HOME: home, USERPROFILE: profile };
  return { env, profile };
}

describe("the Terminal's own Claude login on Windows with HOME naming another folder", () => {
  it("is the profile's .claude folder", () => {
    const { env, profile } = windowsProfileWithHomeElsewhere();
    expect(defaultClaudeConfigDir(env)).toBe(join(profile, ".claude"));
  });

  it("names who is signed in from the profile's .claude.json", async () => {
    const { env, profile } = windowsProfileWithHomeElsewhere();
    const read = await readClaudeStore(join(profile, ".claude"), { env });
    expect(read).toMatchObject({
      state: "present",
      identity: {
        label: "sam@example.com",
        accountUuid: "account-profile",
        organization: "sam@example.com's Organization",
      },
    });
  });
});
