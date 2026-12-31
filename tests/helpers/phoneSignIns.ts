import { chmodSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { Core } from "@core/index";
import { AntigravityAuthBackend } from "../../src/core/antigravity/antigravityAuth";
import { ClaudeAuthBackend } from "../../src/core/claude/claudeAuth";
import { NoLoginSessionError } from "../../src/core/claude/loginSession";
import { FIRSTMATE_SIGN_IN_CARD_ID } from "../../src/core/orchestrator/hostCards";
import { catalogEntry } from "../../src/shared/providers";

/**
 * The phone's subscriptions part: a computer with no subscription yet, whose
 * providers are stand-ins answered in this process. Codex and Grok run Pi's
 * own code sign-ins against `fetch` as patched here, Claude runs the real
 * sign-in against a stand-in client this file writes, and every other host is
 * refused, so nobody signs in to anything real and nothing leaves this computer.
 * Antigravity's program always reads as missing, whatever this computer has.
 */

/** The one code the stand-in Claude client takes. */
export const PHONE_CLAUDE_CODE = "phone-claude-code#state";
const GROK = { seconds: 600, page: "https://accounts.x.ai/device" };
const CODES = { codex: "PHNE-4821", grok: "WXYZ-7731" };

type Answer = "waiting" | "approved" | "expired" | "refused";

const jwt = (claims: Record<string, unknown>) =>
  [{ alg: "none" }, claims]
    .map((part) => Buffer.from(JSON.stringify(part)).toString("base64url"))
    .concat("sig")
    .join(".");

const CLAUDE_CLIENT = `#!/bin/sh
dir="\${CLAUDE_CONFIG_DIR:-$HOME/.claude}"
case "$1 $2" in
"--version "*) echo "99.0.0 (Claude Code)" ;;
"auth login")
  echo "If the browser didn't open, visit: https://claude.com/cai/oauth/authorize?stub=1"
  read -r code
  [ "$code" = "${PHONE_CLAUDE_CODE}" ] || { echo "That code did not work." >&2; exit 1; }
  mkdir -p "$dir"
  printf '%s' '{"claudeAiOauth":{"accessToken":"invented-claude","subscriptionType":"max","expiresAt":4102444800000}}' > "$dir/.credentials.json"
  printf '%s' '{"oauthAccount":{"emailAddress":"ada@example.com","accountUuid":"invented"}}' > "$dir/.claude.json"
  ;;
"auth logout") rm -f "$dir/.credentials.json" "$dir/.claude.json" ;;
"auth status")
  if [ -f "$dir/.credentials.json" ]; then echo '{"loggedIn":true,"authMethod":"claude.ai"}'
  else echo '{"loggedIn":false}'; fi
  ;;
*) exit 1 ;;
esac
`;

const antigravity = AntigravityAuthBackend.prototype as unknown as { installed(): boolean };

/** Set before the core starts, since it reads where Claude's client is as it does. */
export function standInSignIns(root: string) {
  const client = join(root, "claude-client", "claude");
  const before = {
    fetch: globalThis.fetch,
    client: process.env.INFINITARY_CLAUDE_CLI,
    login: ClaudeAuthBackend.prototype.login,
    antigravity: antigravity.installed,
  };
  process.env.INFINITARY_CLAUDE_CLI = client;
  let answer: Answer = "waiting";
  let nobodyLoggedIn = false;
  /** Grok's next code alone: how long it lasts, and the page it is typed on. */
  let next = GROK;
  let codes = 0;
  const json = (status: number, value: unknown) =>
    new Response(JSON.stringify(value), {
      status,
      headers: { "content-type": "application/json" },
    });
  const tokens = () => ({
    access_token: jwt({ "https://api.openai.com/auth": { chatgpt_account_id: `phone-${codes}` } }),
    refresh_token: "invented-refresh",
    expires_in: 30 * 24 * 3600,
  });
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    if (["127.0.0.1", "localhost"].includes(url.hostname)) return before.fetch(input, init);
    switch (url.origin + url.pathname) {
      case "https://auth.openai.com/api/accounts/deviceauth/usercode":
        answer = "waiting";
        codes += 1;
        return json(200, { device_auth_id: "phone", user_code: CODES.codex, interval: 1 });
      case "https://auth.openai.com/api/accounts/deviceauth/token":
        if (answer === "waiting") return json(403, {});
        return answer === "approved"
          ? json(200, { authorization_code: "invented", code_verifier: "invented" })
          : json(400, { error: answer === "expired" ? "expired_token" : "access_denied" });
      case "https://auth.openai.com/oauth/token":
        return json(200, tokens());
      case "https://auth.x.ai/oauth2/device/code":
        answer = "waiting";
        codes += 1;
        {
          const { seconds, page } = next;
          next = GROK;
          return json(200, {
            device_code: "phone",
            user_code: CODES.grok,
            verification_uri: page,
            expires_in: seconds,
            interval: 1,
          });
        }
      case "https://auth.x.ai/oauth2/token":
        if (answer === "approved") return json(200, tokens());
        return json(400, {
          error: {
            waiting: "authorization_pending",
            expired: "expired_token",
            refused: "access_denied",
          }[answer],
        });
    }
    return json(404, {});
  }) as typeof fetch;
  ClaudeAuthBackend.prototype.login = function (request) {
    return nobodyLoggedIn
      ? Promise.reject(new NoLoginSessionError())
      : before.login.call(this, request);
  };
  antigravity.installed = () => false;

  /** The sign-in requests the computer heard, in order: what each phone asked for, never a typed answer. */
  const asked: string[] = [];
  const answers: Record<string, () => void> = {
    "sign-ins-approve": () => (answer = "approved"),
    "sign-ins-expire": () => (answer = "expired"),
    "sign-ins-refuse": () => (answer = "refused"),
    "sign-ins-short-code": () => (next = { ...GROK, seconds: 5 }),
    // Nothing answers there, so a phone that opens it asks nothing of a real provider.
    "sign-ins-local-page": () => (next = { ...GROK, page: "https://127.0.0.1:1/device" }),
    "sign-ins-nobody-logged-in": () => (nobodyLoggedIn = true),
    "sign-ins-logged-in": () => (nobodyLoggedIn = false),
  };
  return {
    heard: (channel: string): void => {
      if (
        ["inf:accounts:add", "inf:accounts:sign-in", "inf:accounts:remove"].includes(channel) ||
        channel === "inf:auth:cancel"
      )
        asked.push(channel);
    },
    /** Claude Code's own installer, in place of the vendor's: it writes the stand-in client. */
    installs: (core: Core): void => {
      const { clients } = core.services.computerPort.at(null).signIns;
      clients.install = async (which) => {
        if (which !== "claude") return false;
        mkdirSync(dirname(client), { recursive: true });
        writeFileSync(client, CLAUDE_CLIENT);
        chmodSync(client, 0o755);
        return true;
      };
      clients.missing = async () => (existsSync(client) ? [] : ["claude"]);
    },
    command: async (core: Core, asks: string): Promise<unknown> => {
      const [method, command = ""] = asks.split(" ");
      if (method === "POST" && answers[command]) {
        answers[command]();
        return { ok: true };
      }
      if (asks === "GET sign-ins-state") {
        const accounts = await core.dispatch("inf:accounts:list", []);
        return {
          asked: [...asked],
          accounts: accounts.map(({ id, providerId, label, enabled, connected }) => ({
            id,
            providerId,
            label,
            enabled,
            connected,
          })),
        };
      }
      // The first mate's own card about the oldest subscription's lapsed sign-in, with the newest offered in its place.
      if (asks === "POST sign-ins-lapse") {
        const accounts = await core.dispatch("inf:accounts:list", []);
        const lapsed = accounts[0];
        const other = accounts.at(-1);
        if (!lapsed || !other || lapsed.id === other.id) throw new Error("Connect two accounts");
        core.services.supervisor.cards.hostCards.addAuthDecisionCard(
          FIRSTMATE_SIGN_IN_CARD_ID,
          "firstmate",
          "<p>The first mate cannot answer until its subscription signs in again.</p>",
          {
            account: lapsed.id,
            flagshipMove: {
              providerId: other.providerId,
              providerName: catalogEntry(other.providerId)?.name ?? other.providerId,
            },
          },
        );
        return { account: lapsed.id, label: lapsed.label };
      }
      return undefined;
    },
    close: (): void => {
      globalThis.fetch = before.fetch;
      ClaudeAuthBackend.prototype.login = before.login;
      antigravity.installed = before.antigravity;
      if (before.client === undefined) delete process.env.INFINITARY_CLAUDE_CLI;
      else process.env.INFINITARY_CLAUDE_CLI = before.client;
    },
  };
}
