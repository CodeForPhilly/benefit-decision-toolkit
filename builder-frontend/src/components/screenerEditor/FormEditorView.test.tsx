// @vitest-environment jsdom

import { createSignal, Show } from "solid-js";
import { render } from "solid-js/web";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createFormEditorState } from "@/testing/formEditorState";

const editor = vi.hoisted(() => ({
  importSchema: vi.fn(async () => {}),
  saveSchema: vi.fn(),
  destroy: vi.fn(),
  handlers: {} as Record<string, (event: any) => void>,
  screeningResults: { showEditorSamples: vi.fn() },
}));
const params = vi.hoisted(() => ({ screenerId: "screener-1" }));
vi.mock("@solidjs/router", () => ({ useParams: () => params }));
vi.mock("@bpmn-io/form-js-editor", () => ({
  FormEditor: class {
    importSchema = editor.importSchema;
    saveSchema = editor.saveSchema;
    destroy = editor.destroy;
    on(event: string, handler: (event: any) => void) {
      editor.handlers[event] = handler;
    }
    get(name: string) {
      if (name === "screeningResults") return editor.screeningResults;
      if (name === "formFields")
        return {
          get: (type: string) => ({
            config: { keyed: ["yes_no", "textfield"].includes(type) },
          }),
        };
      return {
        on: vi.fn(),
        fire: vi.fn(),
        editFormField: vi.fn(),
        setOptions: vi.fn(),
      };
    }
  },
}));
vi.mock("./formJsExtensions/customFormFields", () => ({ default: {} }));
vi.mock(
  "./formJsExtensions/customKeyDropdown/customKeyDropdownProvider",
  () => ({ customKeyModule: {} }),
);
vi.mock("@/api/screener", () => ({
  draftFormSchema: vi.fn(),
  saveFormSchema: vi.fn(),
  fetchFormPaths: vi.fn(),
}));

import {
  draftFormSchema,
  saveFormSchema,
  fetchFormPaths,
} from "@/api/screener";
import FormEditorView from "./FormEditorView";

describe("AI form drafting", () => {
  let dispose: (() => void) | undefined;
  const draft = {
    type: "default",
    components: [{ id: "question", type: "yes_no", key: "custom.resident" }],
  };

  beforeEach(() => {
    vi.clearAllMocks();
    params.screenerId = "screener-1";
    vi.mocked(fetchFormPaths).mockResolvedValue({
      paths: [{ path: "custom.resident", type: "boolean" }],
    });
    vi.mocked(draftFormSchema).mockResolvedValue(draft);
    editor.saveSchema.mockReturnValue(draft);
  });
  afterEach(() => {
    dispose?.();
    document.body.replaceChildren();
  });

  async function mount(initial?: any) {
    const [schema, setSchema] = createSignal(initial);
    const [isOpen, setIsOpen] = createSignal(true);
    const editState = createFormEditorState();
    const container = document.body.appendChild(document.createElement("div"));
    dispose = render(
      () => (
        <Show when={isOpen()}>
          <FormEditorView
            formSchema={schema}
            setFormSchema={setSchema}
            {...editState}
          />
        </Show>
      ),
      container,
    );
    await vi.waitFor(() => expect(fetchFormPaths).toHaveBeenCalled());
    const button = () =>
      Array.from(container.querySelectorAll("button")).find((button) =>
        /Draft/.test(button.textContent ?? ""),
      );
    const save = () =>
      container.querySelector<HTMLButtonElement>(
        '[data-testid="form-editor-save-button"]',
      )!;
    // ScreenerEditor unmounts the view on another tab but keeps its state.
    const { isUnsaved } = editState;
    return { container, schema, button, save, isUnsaved, setIsOpen };
  }

  it("imports a draft for review, prevents duplicate requests, and saves only on Save", async () => {
    let resolve!: (schema: any) => void;
    vi.mocked(draftFormSchema).mockReturnValue(
      new Promise((done) => {
        resolve = done;
      }),
    );
    const { container, schema, button } = await mount();
    await vi.waitFor(() => expect(button()?.disabled).toBe(false));
    button()!.click();
    expect(button()?.disabled).toBe(true);
    button()!.click();
    expect(draftFormSchema).toHaveBeenCalledOnce();
    resolve(draft);
    await vi.waitFor(() => expect(schema()).toEqual(draft));
    expect(editor.importSchema).toHaveBeenLastCalledWith(draft);
    expect(button()).toBeUndefined();
    expect(saveFormSchema).not.toHaveBeenCalled();
    container
      .querySelector<HTMLButtonElement>(
        '[data-testid="form-editor-save-button"]',
      )!
      .click();
    await vi.waitFor(() =>
      expect(saveFormSchema).toHaveBeenCalledWith("screener-1", draft),
    );
  });

  it("shows a retryable error and preserves the blank form", async () => {
    vi.mocked(draftFormSchema).mockRejectedValue(
      new Error("Gemini unavailable"),
    );
    const { container, schema, button } = await mount({ components: [] });
    await vi.waitFor(() => expect(button()?.disabled).toBe(false));
    button()!.click();
    await vi.waitFor(() =>
      expect(container.querySelector('[role="alert"]')?.textContent).toBe(
        "Gemini unavailable",
      ),
    );
    expect(schema()).toEqual({ components: [] });
    expect(button()?.disabled).toBe(false);
  });

  it("reports failed form saves without discarding edits and clears the error on retry", async () => {
    vi.mocked(saveFormSchema)
      .mockRejectedValueOnce(new Error("Storage failed"))
      .mockResolvedValueOnce(undefined);
    const { container, schema } = await mount(draft);
    const save = () =>
      container.querySelector<HTMLButtonElement>(
        '[data-testid="form-editor-save-button"]',
      )!;
    save().click();
    await vi.waitFor(() =>
      expect(container.querySelector('[role="alert"]')?.textContent).toContain(
        "Could not save the form",
      ),
    );
    expect(schema()).toEqual(draft);
    expect(save().className).toContain("btn-yellow");
    save().click();
    await vi.waitFor(() => expect(save().className).toContain("btn-blue"));
    expect(container.querySelector('[role="alert"]')).toBeNull();
  });

  it("prevents duplicate form saves and keeps edits made during a save unsaved", async () => {
    let finishSave!: () => void;
    vi.mocked(saveFormSchema).mockReturnValueOnce(
      new Promise<void>((resolve) => {
        finishSave = resolve;
      }),
    );
    const { container } = await mount(draft);
    editor.handlers.changed({ schema: draft });
    const saveButton = () =>
      container.querySelector<HTMLButtonElement>(
        '[data-testid="form-editor-save-button"]',
      )!;
    saveButton().click();
    expect(saveButton().disabled).toBe(true);
    saveButton().click();
    expect(saveFormSchema).toHaveBeenCalledTimes(1);
    const newer = {
      ...draft,
      components: [...draft.components, { id: "next", type: "next_steps" }],
    };
    editor.handlers.changed({ schema: newer });
    finishSave();
    await vi.waitFor(() => expect(saveButton().disabled).toBe(false));
    expect(saveButton().className).toContain("btn-yellow");
  });

  describe("a save that finishes after switching tabs", () => {
    async function saveAndSwitchTab() {
      let finishSave!: () => void;
      let failSave!: (error: Error) => void;
      vi.mocked(saveFormSchema).mockReturnValueOnce(
        new Promise<void>((resolve, reject) => {
          finishSave = resolve;
          failSave = reject;
        }),
      );
      const mounted = await mount(draft);
      editor.handlers.changed({ schema: draft });
      mounted.save().click();
      mounted.setIsOpen(false);
      expect(mounted.isUnsaved()).toBe(true);
      return { ...mounted, finishSave, failSave };
    }
    const settle = () => new Promise((resolve) => setTimeout(resolve));

    it("marks the form saved", async () => {
      const { finishSave, isUnsaved, setIsOpen, save } =
        await saveAndSwitchTab();
      finishSave();
      await vi.waitFor(() => expect(isUnsaved()).toBe(false));
      setIsOpen(true);
      expect(save().className).toContain("btn-blue");
    });

    it("keeps newer edits unsaved", async () => {
      const { finishSave, isUnsaved, setIsOpen, save } =
        await saveAndSwitchTab();
      setIsOpen(true);
      // form-js edits its schema in place, so this is the same object.
      editor.handlers.changed({ schema: draft });
      finishSave();
      await settle();
      expect(isUnsaved()).toBe(true);
      expect(save().className).toContain("btn-yellow");
    });

    it("keeps the form unsaved when the save fails", async () => {
      const { failSave, isUnsaved } = await saveAndSwitchTab();
      failSave(new Error("Storage failed"));
      await settle();
      expect(isUnsaved()).toBe(true);
    });
  });

  it("does not mark another screener unsaved when a save fails late", async () => {
    let failSave!: (error: Error) => void;
    vi.mocked(saveFormSchema).mockReturnValueOnce(
      new Promise<void>((_, reject) => {
        failSave = reject;
      }),
    );
    const { save, isUnsaved, setIsOpen } = await mount(draft);
    save().click();
    setIsOpen(false);
    params.screenerId = "screener-2";
    failSave(new Error("Storage failed"));
    await new Promise((resolve) => setTimeout(resolve));
    expect(isUnsaved()).toBe(false);
  });

  it("does not offer drafting on an existing form", async () => {
    expect((await mount(draft)).button()).toBeUndefined();
  });

  it("does not overwrite questions added during generation", async () => {
    let resolve!: (schema: any) => void;
    vi.mocked(draftFormSchema).mockReturnValue(
      new Promise((done) => {
        resolve = done;
      }),
    );
    const { container, schema, button } = await mount();
    await vi.waitFor(() => expect(button()?.disabled).toBe(false));
    button()!.click();
    const edited = { components: [{ type: "textfield", key: "myQuestion" }] };
    editor.handlers.changed({ schema: edited });
    resolve(draft);
    await vi.waitFor(() =>
      expect(container.querySelector('[role="alert"]')?.textContent).toContain(
        "form changed",
      ),
    );
    expect(schema()).toEqual(edited);
    expect(editor.importSchema).not.toHaveBeenCalledWith(draft);
  });

  it("disables drafting when no checks provide input paths", async () => {
    vi.mocked(fetchFormPaths).mockResolvedValue({ paths: [] });
    const { container, button } = await mount();
    expect(button()?.disabled).toBe(true);
    expect(container.textContent).toContain(
      "Add benefits with configured checks",
    );
  });

  it("rejects drafts with missing or unmapped questions before importing them", async () => {
    const incomplete = {
      ...draft,
      components: [{ id: "question", type: "yes_no", key: "Field_draft_0" }],
    };
    vi.mocked(draftFormSchema).mockResolvedValue(incomplete);
    const { container, schema, button } = await mount({ components: [] });
    await vi.waitFor(() => expect(button()?.disabled).toBe(false));
    button()!.click();
    await vi.waitFor(() =>
      expect(container.querySelector('[role="alert"]')?.textContent).toContain(
        "every question must be connected",
      ),
    );
    expect(schema()).toEqual({ components: [] });
    expect(editor.importSchema).not.toHaveBeenCalledWith(incomplete);
    expect(saveFormSchema).not.toHaveBeenCalled();
  });

  it("rejects keys lost during import and restores the previous blank form", async () => {
    editor.saveSchema.mockReturnValue({
      ...draft,
      components: [{ id: "question", type: "yes_no", key: "Field_draft_0" }],
    });
    const previous = { components: [] };
    const { container, schema, button } = await mount(previous);
    await vi.waitFor(() => expect(button()?.disabled).toBe(false));
    button()!.click();
    await vi.waitFor(() =>
      expect(container.querySelector('[role="alert"]')?.textContent).toContain(
        "every question must be connected",
      ),
    );
    expect(editor.importSchema).toHaveBeenLastCalledWith(previous);
    expect(schema()).toEqual(previous);
    expect(saveFormSchema).not.toHaveBeenCalled();
    expect(button()?.disabled).toBe(false);
  });
});
