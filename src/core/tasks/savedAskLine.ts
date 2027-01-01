import * as m from "@shared/i18n/messages.generated";
import { type SaidPart, saidPart, wordSaid } from "@shared/i18n/said";
import type { TaskView } from "@shared/tasks";
import type { SavedAskKind } from "../session/tools";
import { sinceWords } from "./queueWait";

/** What the first mate asked of a task and when: the oldest still to be carried out. */
export type SavedAskFact = { kind: SavedAskKind; askedAt: number };

/** What each ask on a task does to it; a batch's answer is its project's, on no task's row. */
const SAID: Readonly<Record<Exclude<SavedAskKind, "batch">, SaidPart>> = {
  close: saidPart("taskSavedAskClosing"),
  merge: saidPart("taskSavedAskMerging"),
  land: saidPart("taskSavedAskMerging"),
  discard: saidPart("taskSavedAskDiscarding"),
  move: saidPart("taskSavedAskMoveStarting"),
  "move-cancel": saidPart("taskSavedAskMoveCancelling"),
  review: saidPart("taskSavedAskReviewing"),
  replace: saidPart("taskSavedAskReplacing"),
};

/** The line a task's row and record say while the app carries out what was asked of it. */
export function savedAskLine(ask: SavedAskFact | undefined): TaskView["savedAsk"] {
  if (!ask || ask.kind === "batch") return undefined;
  const said = SAID[ask.kind];
  return {
    line: m.taskQueueWaitSince({ wait: wordSaid(said) ?? said.m, since: sinceWords(ask.askedAt) }),
    since: ask.askedAt,
    said,
  };
}
