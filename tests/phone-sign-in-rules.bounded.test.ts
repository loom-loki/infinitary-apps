import { NamedSignIns } from "@core/accounts/namedSignIns";
import { SignInFlows } from "@core/accounts/signInFlows";
import type { AccountView } from "@shared/accounts";
import type { ProviderView } from "@shared/providers";
import type { NamedSignInFlow } from "@shared/signIns";
import { describe, expect, it } from "vitest";
import {
  type PhoneSignInEvent,
  type PhoneSignInFacts,
  type PhoneSignInOutput,
  signInPage,
} from "../src/renderer/src/settings/phoneSignIn";

/**
 * Bounded check of the two rules a phone's sign-ins keep:
 *
 * 1. A phone sends a request to add, renew or remove a sign-in only after its
 *    owner confirmed that one request.
 * 2. What is typed on a phone reaches only the sign-in that asked for it, and
 *    a cancelled sign-in takes nothing.
 *
 * It runs every order of the events below, of any length, in which the owner
 * is asked at most ASKS times and types at most ASKS answers, on the code that
 * ships: the phones' own step (`signInPage`) and the home's registry
 * (`NamedSignIns`). Only the connection, the lock's answer and the provider's
 * login stand in. Orders that reach one same standing are followed once.
 */
/** Requests its owner is asked about in one order: two sign-ins, so one's answer could reach the other. */
const ASKS = 2;

const CLAUDE: ProviderView = {
  id: "anthropic-claude",
  name: "Claude",
  tier: "subscription",
  authTypes: ["oauth"],
  connected: false,
  billedPerToken: false,
};
const ACCOUNT: AccountView = {
  id: "acct-1",
  providerId: CLAUDE.id,
  kind: "subscription_oauth",
  label: "Personal",
  enabled: true,
  pinned: false,
  connected: false,
  createdAt: 1,
};
const FACTS: PhoneSignInFacts = {
  home: "harbor",
  now: 1,
  takes: true,
  canChange: true,
  reached: true,
  accounts: [ACCOUNT],
  providers: [CLAUDE],
  devices: [],
};
const HELD = new Set(["inf:accounts:add", "inf:accounts:sign-in", "inf:accounts:remove"]);

type Move =
  | "add"
  | "renew"
  | "remove"
  | "cancel"
  | "close"
  | "yes"
  | "stale-yes"
  | "no"
  | "type"
  | "deliver"
  | "lose"
  | "overtake"
  | "hear"
  | "miss"
  | "reached";
const MOVES: readonly Move[] = [
  "add",
  "renew",
  "remove",
  "cancel",
  "close",
  "yes",
  "stale-yes",
  "no",
  "type",
  "deliver",
  "lose",
  "overtake",
  "hear",
  "miss",
  "reached",
];

type Out =
  | { kind: "request"; id: string; channel: string; args: unknown[] }
  | { kind: "typed"; signInId: string; promptId: string; value: string };

class World {
  private out: PhoneSignInOutput = {
    state: { at: "closed", cancels: [] },
    step: null,
    effects: [],
  };
  private names = 0;
  /** Requests on their way to the home, and its pushes on their way back, each in order. */
  private readonly toHome: Out[] = [];
  private readonly toPhone: NamedSignInFlow[] = [];
  /** Each ask the lock got: what it was for, and whether its owner said yes. */
  private readonly asks = new Map<string, { request: string; yes: number; sent: number }>();
  private open: string[] = [];
  private readonly flows = new SignInFlows((flow) => this.toPhone.push(flow));
  private readonly named = new NamedSignIns(this.flows);
  private readonly cancelled = new Set<string>();
  /** The sign-in each typed value was typed for, read off the field on screen. */
  private readonly typedFor = new Map<string, string>();
  readonly reached = { sent: 0, took: 0, refusedLate: 0 };
  readonly broken: string[] = [];

  private happen(event: Omit<PhoneSignInEvent, "fresh"> & { fresh?: string }): void {
    this.names += 1;
    this.out = signInPage({
      state: this.out.state,
      event: { fresh: `n${this.names}`, ...event } as PhoneSignInEvent,
      facts: FACTS,
    });
    for (const effect of this.out.effects) {
      if (effect.do === "confirm") {
        const { pending } = this.out.state;
        this.asks.set(effect.id, {
          request: JSON.stringify(pending?.id === effect.id ? pending.request : null),
          yes: 0,
          sent: 0,
        });
        this.open.push(effect.id);
      }
      if (effect.do !== "send") continue;
      if (HELD.has(effect.channel)) {
        const ask = this.asks.get(effect.id);
        const request = JSON.stringify({ channel: effect.channel, args: effect.args });
        if (!ask || ask.yes === 0) this.broken.push("a request left with no yes");
        else if (ask.sent > 0) this.broken.push("one yes sent two requests");
        else if (ask.request !== request) this.broken.push("the yes was for another request");
        if (ask) ask.sent += 1;
        this.reached.sent += 1;
      }
      const { do: _do, ...request } = effect;
      // Which programs the computer lacks bears on neither rule, and one asked again while on its way is one.
      if (effect.channel === "inf:auth:missing-clients") continue;
      if (this.toHome.some((entry) => entry.kind === "request" && entry.id === effect.id)) continue;
      this.toHome.push({ kind: "request", ...request });
    }
    const asked = this.out.step?.field?.answer;
    if (asked && asked.promptId !== `ask-${asked.signInId}`)
      this.broken.push("a field answers a sign-in that did not ask");
    for (const value of this.typedFor.keys())
      if (JSON.stringify(this.out).includes(value))
        this.broken.push("the script held what was typed");
  }

  /** Runs one move, or answers false where it cannot happen now. */
  async move(move: Move): Promise<boolean> {
    const { step, state } = this.out;
    if ((move === "add" || move === "renew" || move === "remove") && this.asks.size >= ASKS)
      return false;
    const button = (id: string) => step?.buttons.some((entry) => entry.id === id);
    switch (move) {
      case "add":
        this.happen({ type: "connect", providerId: CLAUDE.id } as never);
        break;
      case "renew":
        this.happen({ type: "again", account: ACCOUNT.id } as never);
        break;
      case "remove":
        this.happen({ type: "manage", accountId: ACCOUNT.id } as never);
        this.happen({ type: "press", id: "remove" } as never);
        this.happen({ type: "press", id: "remove-yes" } as never);
        break;
      case "cancel":
        if (!button("cancel")) return false;
        this.happen({ type: "press", id: "cancel" } as never);
        break;
      case "close":
        if (state.at === "closed") return false;
        this.happen({ type: "closed" });
        break;
      case "yes":
      case "stale-yes":
      case "no": {
        // The newest ask, or one left over from a step the person has since left.
        const at = move === "stale-yes" ? 0 : this.open.length - 1;
        const id = this.open[at];
        if (!id || (move === "stale-yes" && this.open.length < 2)) return false;
        this.open = this.open.filter((entry) => entry !== id);
        const ask = this.asks.get(id);
        if (ask && move !== "no") ask.yes += 1;
        this.happen({ type: "confirmed", id, answer: move === "no" ? "no" : "yes" } as never);
        break;
      }
      case "type": {
        const answer = step?.field?.answer;
        if (!answer || this.typedFor.size >= ASKS) return false;
        const value = `typed-${this.typedFor.size + 1}`;
        // The person reads the sign-in on screen; the field names where the words go.
        this.typedFor.set(value, state.signInId ?? "none");
        this.toHome.push({ kind: "typed", ...answer, value });
        break;
      }
      case "deliver":
      case "lose":
      case "overtake": {
        // The home answers requests side by side, so a later one can be taken first.
        const [next] = this.toHome.splice(move === "overtake" ? 1 : 0, 1);
        if (!next) return false;
        this.arrive(next, move === "lose");
        break;
      }
      case "hear":
      case "miss": {
        const flow = this.toPhone.shift();
        if (!flow) return false;
        if (move === "hear") this.happen({ type: "flow", flow } as never);
        break;
      }
      case "reached":
        if (state.at !== "flow" && state.cancels.length === 0) return false;
        this.happen({ type: "reached" });
        break;
    }
    await new Promise((resolve) => setImmediate(resolve));
    return true;
  }

  /** The home takes one request. `lost`: it arrived, and its answer never came back. */
  private arrive(out: Out, lost: boolean): void {
    let answer: { ok: boolean; value?: unknown; error?: string };
    try {
      answer = { ok: true, value: this.home(out) };
    } catch (caught) {
      answer = { ok: false, error: String(caught) };
    }
    const back = lost ? { ok: false, away: true } : answer;
    if (out.kind === "typed")
      this.happen({ type: "answered", promptId: out.promptId, ...back } as never);
    else this.happen({ type: "sent", id: out.id, ...back } as never);
  }

  private home(out: Out): unknown {
    if (out.kind === "typed") {
      try {
        return this.named.answer(out.signInId, out.promptId, out.value);
      } catch (caught) {
        if (this.cancelled.has(out.signInId)) this.reached.refusedLate += 1;
        throw caught;
      }
    }
    const { channel, args } = out;
    if (channel === "inf:accounts:add" || channel === "inf:accounts:sign-in") {
      const { signInId } = args.at(-1) as { signInId: string };
      return this.named.start(signInId, { providerId: CLAUDE.id }, (stoppable) =>
        stoppable(async (bridge) => {
          const value = await bridge.prompt({
            promptId: `ask-${signInId}`,
            providerId: CLAUDE.id,
            kind: "manual_code",
            message: "Paste the code",
          });
          this.reached.took += 1;
          if (this.typedFor.get(value) !== signInId)
            this.broken.push("a sign-in took what was typed for another");
          if (this.cancelled.has(signInId)) this.broken.push("a cancelled sign-in took an answer");
          return { id: "acct-2" };
        }),
      );
    }
    if (channel === "inf:auth:cancel") {
      this.cancelled.add(args[0] as string);
      return this.named.cancel(args[0] as string);
    }
    if (channel === "inf:auth:flow") return this.flows.view(args[0] as string);
    if (channel === "inf:auth:missing-clients") return [];
    return { ok: true };
  }

  /** The whole standing with its made-up names numbered in order, so two orders that differ only in them are one. */
  standing(): string {
    const whole = JSON.stringify([
      this.out.state,
      this.toHome,
      this.toPhone,
      this.open,
      this.open.map((id) => this.asks.get(id)),
      [...this.typedFor],
      [...this.cancelled],
      [...this.asks.keys()].map((id) => this.flows.view(id)),
    ]);
    const known = new Map<string, string>();
    return whole.replace(/\bn\d+\b/g, (name) => {
      if (!known.has(name)) known.set(name, `N${known.size}`);
      return known.get(name) as string;
    });
  }
}

async function follow(path: readonly Move[]): Promise<{ world: World; went: boolean }> {
  const world = new World();
  let went = true;
  for (const move of path) went = await world.move(move);
  return { world, went };
}

describe("a phone's sign-ins, in every order of events", () => {
  it("keeps both rules in every order, until no order reaches anything new", async () => {
    const seen = new Set<string>();
    let front: Move[][] = [[]];
    const total = { orders: 0, sent: 0, took: 0, refusedLate: 0 };
    while (front.length > 0) {
      const next: Move[][] = [];
      const paths = front.flatMap((path) => MOVES.map((move) => [...path, move]));
      for (let at = 0; at < paths.length; at += 200) {
        const ran = await Promise.all(
          paths.slice(at, at + 200).map(async (path) => ({ path, ...(await follow(path)) })),
        );
        for (const { path, world, went } of ran) {
          if (!went) continue;
          total.orders += 1;
          expect(world.broken, path.join(" > ")).toEqual([]);
          total.sent += world.reached.sent;
          total.took += world.reached.took;
          total.refusedLate += world.reached.refusedLate;
          const standing = world.standing();
          if (seen.has(standing)) continue;
          seen.add(standing);
          next.push(path);
        }
      }
      front = next;
    }
    // The orders reach what the rules are about, so a pass is not an empty one.
    expect(total.sent).toBeGreaterThan(0);
    expect(total.took).toBeGreaterThan(0);
    expect(total.refusedLate).toBeGreaterThan(0);
  }, 240_000);
});
