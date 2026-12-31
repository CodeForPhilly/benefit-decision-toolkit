import { createSignal } from "solid-js";

/** The edit state that ScreenerEditor owns and passes to FormEditorView. */
export function createFormEditorState() {
  const [isUnsaved, setIsUnsaved] = createSignal(false);
  const [schemaRevision, setSchemaRevision] = createSignal(0);
  return { isUnsaved, setIsUnsaved, schemaRevision, setSchemaRevision };
}
