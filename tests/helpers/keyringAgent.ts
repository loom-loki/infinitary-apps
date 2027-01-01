import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import type { KeyringPassword, SecretCustody } from "@core/secrets/custody";

/** What the agent serves, each by the name it is called with. */
export type AgentCall =
  | "read"
  | "write"
  | "remove"
  | "setup"
  | "offered"
  | "locked"
  | "open"
  | "lock";

/** Bytes cross as base64, so a key or a password never stands plain in a line. */
const packed = (value: unknown): unknown =>
  Buffer.isBuffer(value) ? { bytes: value.toString("base64") } : value;
const unpacked = (value: unknown): unknown => {
  if (typeof value !== "object" || value === null) return value;
  const fields = value as Record<string, unknown>;
  if (typeof fields.bytes === "string" && Object.keys(fields).length === 1)
    return Buffer.from(fields.bytes, "base64");
  return Object.fromEntries(Object.entries(fields).map(([key, one]) => [key, unpacked(one)]));
};
export const toLine = (value: unknown) =>
  `${JSON.stringify(value, function (this: Record<string, unknown>, key, one) {
    // A Buffer's own toJSON ran already, so read the value it came from.
    return Buffer.isBuffer(this[key]) ? packed(this[key]) : one;
  })}\n`;
export const fromLine = (line: string) => unpacked(JSON.parse(line)) as Record<string, unknown>;

/** The app's own Linux adapter, called one line at a time over the agent's input and output. */
export function keyringAgent(command: string[]) {
  const [program, ...args] = command;
  if (!program) throw new Error("PHONE_KEYRING_AGENT names no program");
  const child = spawn(program, args, { stdio: ["pipe", "pipe", "inherit"] });
  child.unref();
  const waiting = new Map<
    number,
    { answer: (value: unknown) => void; fail: (error: Error) => void }
  >();
  let last = 0;
  const end = (why: string) => {
    for (const { fail } of waiting.values()) fail(new Error(why));
    waiting.clear();
  };
  child.once("error", (error) => end(error.message));
  child.once("exit", (code) => end(`The keyring agent ended with ${code}`));
  createInterface({ input: child.stdout }).on("line", (line) => {
    const { id, answer, error } = fromLine(line);
    const call = waiting.get(id as number);
    waiting.delete(id as number);
    if (error) call?.fail(new Error(String(error)));
    else call?.answer(answer);
  });
  const call = <T>(name: AgentCall, ...given: unknown[]) =>
    new Promise<T>((resolve, reject) => {
      last += 1;
      waiting.set(last, { answer: (value) => resolve(value as T), fail: reject });
      child.stdin.write(toLine({ id: last, name, args: given }));
    });
  const custody: SecretCustody = {
    read: (slot) => call("read", slot),
    write: (slot, bytes) => call("write", slot, bytes),
    remove: (slot) => call("remove", slot),
    setup: () => call("setup"),
  };
  const keyringPassword: KeyringPassword = {
    offered: () => call("offered"),
    locked: () => call("locked"),
    open: (password, create) => call("open", password, create),
  };
  return { custody, keyringPassword, lock: () => call<void>("lock") };
}
