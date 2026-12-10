import { useBeforeLeave, type BeforeLeaveEventArgs } from "@solidjs/router";
import { Accessor, onCleanup } from "solid-js";

// Navigation that only changes the query, such as switching ?tab=, stays on
// the page and keeps its state. A history delta (back/forward) has no target
// to check, so treat it as leaving.
const leavesPage = (e: BeforeLeaveEventArgs): boolean =>
  typeof e.to === "number" ||
  new URL(e.to, "http://localhost").pathname !== e.from.pathname;

/**
 * Asks before the user leaves the page while `isDirty()` is true: the browser's
 * own prompt on refresh or close, and a confirm dialog on navigation in the app.
 */
export default function useUnsavedChangesGuard(isDirty: Accessor<boolean>) {
  const onBeforeUnload = (e: BeforeUnloadEvent) => {
    if (!isDirty()) return;
    e.preventDefault();
    // Older browsers show the prompt only when returnValue is a non-empty
    // string. They show their own text, not this one.
    e.returnValue = "unsaved";
  };
  window.addEventListener("beforeunload", onBeforeUnload);
  onCleanup(() => window.removeEventListener("beforeunload", onBeforeUnload));

  useBeforeLeave((e) => {
    if (e.defaultPrevented || !isDirty() || !leavesPage(e)) return;
    // confirm() is synchronous, so cancel only on "no" and otherwise let the
    // navigation through. That avoids retry(), which mishandles back/forward.
    if (!window.confirm("You have unsaved changes. Leave without saving?")) {
      e.preventDefault();
    }
  });
}
