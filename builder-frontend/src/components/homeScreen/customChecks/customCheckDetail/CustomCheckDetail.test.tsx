// @vitest-environment jsdom

import { createMemoryHistory, MemoryRouter, Route } from "@solidjs/router";
import { createSignal } from "solid-js";
import { render } from "solid-js/web";
import { afterEach, describe, expect, it, vi } from "vitest";

import { getRelatedPublishedChecks } from "@/api/check";
import CustomCheckDetail from "./CustomCheckDetail";

type TestCheck = { id?: string; name?: string; dmnModel?: string };

const resource = vi.hoisted(() => ({
  state: undefined as
    | undefined
    | {
        check: () => TestCheck;
        loading: () => boolean;
        error: () => unknown;
      },
  loadedIds: [] as string[],
}));

const editor = vi.hoisted(() => ({
  // The model each mounted editor opened with, in mount order.
  openedWith: [] as (string | null | undefined)[],
  onDmnModelChange: undefined as undefined | ((xml: string) => void),
}));

vi.mock("./customCheckDetailResource", () => ({
  default: (checkId: () => string) => {
    // Record which check each editor instance loads.
    resource.loadedIds.push(checkId());
    return {
      eligibilityCheck: () => resource.state!.check(),
      actions: {},
      actionInProgress: () => false,
      initialLoadStatus: {
        loading: () => resource.state!.loading(),
        error: () => resource.state!.error(),
      },
    };
  },
}));
vi.mock("@/api/check", () => ({
  fetchCheck: vi.fn(),
  getRelatedPublishedChecks: vi.fn().mockResolvedValue([]),
}));
vi.mock("./KogitoDmnEditorView", () => ({
  default: (props: {
    dmnModelToLoad: () => string | null | undefined;
    onDmnModelChange: (xml: string) => void;
  }) => {
    // Like the real editor: read the model once on mount and report it back.
    const model = props.dmnModelToLoad();
    editor.openedWith.push(model);
    editor.onDmnModelChange = props.onDmnModelChange;
    props.onDmnModelChange(model ?? "");
    return null;
  },
}));
vi.mock("./checkTesting/EligibilityCheckTest", () => ({ default: () => null }));
vi.mock("./PublishCheck", () => ({ default: () => null }));
vi.mock("./ParametersConfiguration", () => ({ default: () => null }));

describe("CustomCheckDetail", () => {
  let dispose: (() => void) | undefined;

  afterEach(() => {
    vi.mocked(getRelatedPublishedChecks).mockClear();
    editor.openedWith = [];
    resource.loadedIds = [];
    vi.restoreAllMocks();
    dispose?.();
    document.body.replaceChildren();
  });

  function mount(url = "/custom-checks/example") {
    const [check, setCheck] = createSignal<TestCheck>({});
    const [loading, setLoading] = createSignal(true);
    const [error, setError] = createSignal<unknown>();
    resource.state = { check, loading, error };

    const history = createMemoryHistory();
    history.set({ value: url, replace: true });
    const container = document.body.appendChild(document.createElement("div"));
    dispose = render(
      () => (
        <MemoryRouter history={history}>
          <Route path="/custom-checks/:checkId" component={CustomCheckDetail} />
        </MemoryRouter>
      ),
      container,
    );
    const currentCrumb = () =>
      container.querySelector(".breadcrumb-current")?.textContent;
    const openSection = (key: string) =>
      container
        .querySelector<HTMLElement>(`[data-testid="editor-section-${key}"]`)!
        .click();
    return {
      container,
      currentCrumb,
      openSection,
      history,
      setCheck,
      setLoading,
      setError,
    };
  }

  it("shows the check name once loaded, even while refetching", () => {
    const { currentCrumb, setCheck, setLoading } = mount();
    expect(currentCrumb()).toBe("Loading check…");
    setCheck({ id: "example", name: "Income limit" });
    setLoading(false);
    expect(currentCrumb()).toBe("Income limit");
    setLoading(true);
    expect(currentCrumb()).toBe("Income limit");
  });

  it("stops showing the loading label when the check fails to load", () => {
    const { currentCrumb, setLoading, setError } = mount();
    setError(new Error("Not found"));
    setLoading(false);
    expect(currentCrumb()).toBe("Check unavailable");
  });

  it("opens the Publish section from the rename review link", () => {
    const { container } = mount("/custom-checks/example?tab=publish");
    expect(
      container
        .querySelector('[data-testid="editor-section-publish"]')
        ?.getAttribute("aria-current"),
    ).toBe("true");
  });

  it("keeps the open section in the URL", async () => {
    const { container, history, openSection, setCheck, setLoading } = mount(
      "/custom-checks/example?tab=publish",
    );
    setCheck({ id: "example", name: "Income limit" });
    setLoading(false);
    const isCurrent = (key: string) =>
      container
        .querySelector(`[data-testid="editor-section-${key}"]`)
        ?.getAttribute("aria-current") === "true";

    openSection("testing");
    await vi.waitFor(() =>
      expect(history.get()).toBe("/custom-checks/example?tab=testing"),
    );
    expect(isCurrent("testing")).toBe(true);

    openSection("paramConfig");
    await vi.waitFor(() =>
      expect(history.get()).toBe("/custom-checks/example"),
    );

    history.set({ value: "/custom-checks/example?tab=dmnDefinition" });
    await vi.waitFor(() => expect(isCurrent("dmnDefinition")).toBe(true));
  });

  it("loads publication status once, when the Publish section first opens", async () => {
    const { openSection, setCheck, setLoading } = mount();
    setCheck({ id: "example", name: "Income limit" });
    setLoading(false);

    expect(getRelatedPublishedChecks).not.toHaveBeenCalled();
    openSection("publish");
    await vi.waitFor(() =>
      expect(getRelatedPublishedChecks).toHaveBeenCalledExactlyOnceWith(
        "example",
      ),
    );
    openSection("testing");
    openSection("publish");
    await new Promise((resolve) => setTimeout(resolve));
    expect(getRelatedPublishedChecks).toHaveBeenCalledOnce();
  });

  describe("DMN editor", () => {
    const openDmnTab = async () => {
      const mounted = mount("/custom-checks/example?tab=dmnDefinition");
      mounted.setCheck({ id: "example", name: "Income", dmnModel: "<saved/>" });
      mounted.setLoading(false);
      await vi.waitFor(() => expect(editor.openedWith).toHaveLength(1));

      const navigateToOtherCheck = async () => {
        mounted.setLoading(true);
        mounted.history.set({
          value: "/custom-checks/other?tab=dmnDefinition",
        });
        await vi.waitFor(() =>
          expect(resource.loadedIds).toEqual(["example", "other"]),
        );
      };
      const loadOtherCheck = async () => {
        mounted.setCheck({ id: "other", name: "Age", dmnModel: "<other/>" });
        mounted.setLoading(false);
        await vi.waitFor(() => expect(editor.openedWith).toHaveLength(2));
      };
      return { ...mounted, navigateToOtherCheck, loadOtherCheck };
    };

    it("opens with the saved model", async () => {
      await openDmnTab();
      expect(editor.openedWith).toEqual(["<saved/>"]);
    });

    it("keeps unsaved edits when switching tabs", async () => {
      const { history, openSection } = await openDmnTab();
      editor.onDmnModelChange!("<edited/>");

      openSection("testing");
      await vi.waitFor(() =>
        expect(history.get()).toBe("/custom-checks/example?tab=testing"),
      );
      openSection("dmnDefinition");

      await vi.waitFor(() => expect(editor.openedWith).toHaveLength(2));
      expect(editor.openedWith[1]).toBe("<edited/>");
    });

    it("drops unsaved edits when another check opens", async () => {
      const { navigateToOtherCheck, loadOtherCheck } = await openDmnTab();
      editor.onDmnModelChange!("<edited/>");

      await navigateToOtherCheck();
      await loadOtherCheck();

      expect(editor.openedWith[1]).toBe("<other/>");
    });

    it("ignores a late update from the previous check's editor", async () => {
      const { navigateToOtherCheck, loadOtherCheck } = await openDmnTab();
      const previousEditorChange = editor.onDmnModelChange!;

      await navigateToOtherCheck();
      // The old editor's getContent() resolves after the new check opened.
      previousEditorChange("<late/>");
      await loadOtherCheck();

      expect(editor.openedWith[1]).toBe("<other/>");
    });

    it("asks before leaving with unsaved edits, but not when switching tabs", async () => {
      const { history, openSection } = await openDmnTab();
      const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
      editor.onDmnModelChange!("<edited/>");

      openSection("testing");
      await vi.waitFor(() =>
        expect(history.get()).toBe("/custom-checks/example?tab=testing"),
      );
      expect(confirm).not.toHaveBeenCalled();

      document
        .querySelector<HTMLAnchorElement>('a[href="/custom-checks"]')!
        .click();
      expect(confirm).toHaveBeenCalledOnce();
      expect(history.get()).toBe("/custom-checks/example?tab=testing");
    });
  });
});
