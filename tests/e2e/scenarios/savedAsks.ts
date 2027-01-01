import type { Scenario } from "../mockProvider";

/** The first mate closes the task with the id that follows, as finished. */
export const SAVED_CLOSE_MARKER = "close this task as finished: ";
/** The first mate starts a review of the task with the id that follows. */
export const SAVED_REVIEW_MARKER = "start the review of this task: ";

/**
 * A first mate that closes a task or starts its review on the captain's
 * words, by the id they name, and says one line once the command answered.
 * A reviewer the review starts stays at work.
 */
export const savedAsks: Scenario =
  () =>
  ({ isFirstmate, wantsStream, latestUserTail, hasToolResults }) => {
    if (!wantsStream) return undefined;
    if (!isFirstmate) return { held: true };
    if (hasToolResults) return undefined;
    const named = (marker: string) =>
      latestUserTail.split(marker)[1]?.match(/^[\w-]+/)?.[0] as string | undefined;
    const closes = named(SAVED_CLOSE_MARKER);
    if (closes)
      return {
        calls: [
          {
            name: "settle_task",
            args: {
              task_id: closes,
              mode: "done",
              why: "finished",
              evidence: "The export opens in a spreadsheet.",
              closing_sentence: "The export is done.",
            },
          },
        ],
      };
    const reviews = named(SAVED_REVIEW_MARKER);
    if (!reviews) return undefined;
    return {
      calls: [
        {
          name: "spawn_crewmate",
          args: {
            title: "Review the export",
            goal: "The export's change is reviewed.",
            user_words: "start the review",
            repo_id: "repo-ledger",
            shape: { review_of: reviews },
          },
        },
      ],
    };
  };
