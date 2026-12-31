/**
 * Readying one element of a page for what a crewmate types in it
 * (docs/task-browser.md, "Input actions"): the focus in it, and what it
 * holds selected for the new text to replace.
 */

/** One element of a page, over the session of the document that holds it. */
export type PageElement = {
  /** The engine's own focus, which it refuses to an element that takes none. */
  focus(): Promise<unknown>;
  /** Runs a function in the page with the element as its `this`, and gives what it answers. */
  call(functionDeclaration: string): Promise<unknown>;
};

/**
 * Select what a field holds, so the text typed next replaces it. With all of
 * a frame's text selected, the engine selects the frame itself in an editor
 * around it and gives that editor the focus, where typing would replace the
 * frame: the text is deleted in place instead and the frame takes the focus
 * back, which it does only through its window, since its document still counts
 * the field as focused.
 */
// i18n-exempt: a script the page runs, no words of its own
const SELECT_ALL = `function () {
  if (typeof this.select === "function") { this.select(); return; }
  const focused = document.hasFocus();
  const range = document.createRange();
  range.selectNodeContents(this);
  const selection = getSelection();
  selection.removeAllRanges();
  selection.addRange(range);
  if (!focused || document.hasFocus()) return;
  document.execCommand("delete");
  window.focus();
  this.focus();
}`;

/**
 * Focus the editor an editable part sits in, with the caret at the part's
 * end: the engine focuses an editor whole, never a part of it. Answers
 * whether the part's editor has the focus now.
 */
// i18n-exempt: a script the page runs, no words of its own
const FOCUS_IN_EDITOR = `function () {
  if (!this.isContentEditable) return false;
  let editor = this;
  while (editor.parentElement && editor.parentElement.isContentEditable) editor = editor.parentElement;
  if (editor === this) return false;
  editor.focus();
  if (editor.getRootNode().activeElement !== editor) return false;
  const selection = getSelection();
  selection.selectAllChildren(this);
  selection.collapseToEnd();
  return true;
}`;

/** Focuses an element and, with `selectAll`, readies it so that typed text takes the place of what it holds. */
export async function focusElement(
  element: PageElement,
  options?: { selectAll?: boolean },
): Promise<void> {
  try {
    await element.focus();
  } catch (error) {
    // Only for text: a key pressed on a button there would be typed into the editor.
    if (!options?.selectAll || (await element.call(FOCUS_IN_EDITOR)) !== true) throw error;
  }
  if (options?.selectAll) await element.call(SELECT_ALL);
}
