// @vitest-environment jsdom

import {
  createMemoryHistory,
  MemoryRouter,
  Navigator,
  Route,
  useNavigate,
} from "@solidjs/router";
import { createSignal } from "solid-js";
import { render } from "solid-js/web";
import { afterEach, describe, expect, it, vi } from "vitest";

import useUnsavedChangesGuard from "./useUnsavedChangesGuard";

describe("useUnsavedChangesGuard", () => {
  let dispose: (() => void) | undefined;

  afterEach(() => {
    dispose?.();
    dispose = undefined;
    document.body.replaceChildren();
    vi.restoreAllMocks();
  });

  function mount(dirty: boolean) {
    const [isDirty, setDirty] = createSignal(dirty);
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    const history = createMemoryHistory();
    history.set({ value: "/editor", replace: true });
    // Navigate the way the app does; the memory history's own set() skips
    // leave listeners.
    let navigate!: Navigator;
    const Editor = () => {
      useUnsavedChangesGuard(isDirty);
      navigate = useNavigate();
      return null;
    };
    dispose = render(
      () => (
        <MemoryRouter history={history}>
          <Route path="/editor" component={Editor} />
          <Route path="/elsewhere" component={() => null} />
        </MemoryRouter>
      ),
      document.body.appendChild(document.createElement("div")),
    );
    return { confirm, history, navigate, setDirty };
  }

  const unload = () => {
    const event = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(event);
    return event;
  };

  it("asks before leaving the page with unsaved changes", async () => {
    const { confirm, history, navigate } = mount(true);

    navigate("/elsewhere");
    expect(confirm).toHaveBeenCalledOnce();
    expect(history.get()).toBe("/editor");

    confirm.mockReturnValue(true);
    navigate("/elsewhere");
    await vi.waitFor(() => expect(history.get()).toBe("/elsewhere"));
  });

  it("does not ask when only the query changes", async () => {
    const { confirm, history, navigate } = mount(true);
    navigate("?tab=testing");
    await vi.waitFor(() => expect(history.get()).toBe("/editor?tab=testing"));
    expect(confirm).not.toHaveBeenCalled();
  });

  it("does not ask when nothing is unsaved", async () => {
    const { confirm, history, navigate } = mount(false);
    navigate("/elsewhere");
    await vi.waitFor(() => expect(history.get()).toBe("/elsewhere"));
    expect(confirm).not.toHaveBeenCalled();
  });

  it("blocks refresh and close only while changes are unsaved", () => {
    const { setDirty } = mount(true);
    expect(unload().defaultPrevented).toBe(true);
    setDirty(false);
    expect(unload().defaultPrevented).toBe(false);
  });

  it("stops blocking refresh and close once the page is gone", () => {
    mount(true);
    dispose!();
    dispose = undefined;
    expect(unload().defaultPrevented).toBe(false);
  });
});
