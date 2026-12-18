import EditorNavigation from "@/components/shared/EditorNavigation";
import {
  Accessor,
  createEffect,
  createResource,
  createSignal,
  Match,
  Show,
  Switch,
} from "solid-js";
import { useParams, useSearchParams } from "@solidjs/router";

import { clsx } from "clsx";
import toast from "solid-toast";

import Loading from "../../../Loading";
import KogitoDmnEditorView from "./KogitoDmnEditorView";
import EligibilityCheckTest from "./checkTesting/EligibilityCheckTest";
import PublishCheck from "./PublishCheck";

import { isDmnModelChanged } from "./dmnEditor";
import { loadPublication } from "./checkPublication";
import customCheckDetailResource from "./customCheckDetailResource";
import ParametersConfiguration from "./ParametersConfiguration";

import ErrorDisplayModal from "@/components/shared/ErrorModal";
import { NavbarProps } from "@/components/shared/BdtNavbar";
import useUnsavedChangesGuard from "@/components/shared/useUnsavedChangesGuard";

const screenModes = [
  "paramConfig",
  "dmnDefinition",
  "testing",
  "publish",
] as const;
type CheckDetailScreenMode = (typeof screenModes)[number];

const isScreenMode = (tab: unknown): tab is CheckDetailScreenMode =>
  screenModes.includes(tab as CheckDetailScreenMode);

// The router reuses the route component when only :checkId changes. Build a
// fresh editor per check so no state, such as unsaved DMN edits or a late
// editor update, carries from one check into another.

// Edits kept across tab switches: a consequence of reopening the DMN
// editor from the working copy (see dmnModelToLoad). That copy must never
// reach another check, and rebuilding per check guarantees it. Read
// params.checkId rather than destructuring it, which would read it only once.
const CustomCheckDetail = () => {
  const params = useParams();
  return (
    <Show when={params.checkId} keyed>
      {(checkId) => <CheckEditor checkId={checkId} />}
    </Show>
  );
};

// Split out so the keyed Show above can rebuild it: a component's setup runs
// only once, so starting over per check needs a separate child. Everything
// that must reset per check, including the working copy, lives here.
const CheckEditor = (props: { checkId: string }) => {
  const [searchParams, setSearchParams] = useSearchParams();

  // The DMN editor's working copy. The editor reopens from it (see
  // dmnModelToLoad), so it is the only copy of unsaved edits. Keep it here,
  // above the tabs, where it outlives each tab switch but not the check.
  const [currentDmnModel, setCurrentDmnModel] = createSignal<string>("");
  // The URL holds the open tab so reloads, links, and history keep it.
  const screenMode = (): CheckDetailScreenMode =>
    isScreenMode(searchParams.tab) ? searchParams.tab : "paramConfig";
  const setScreenMode = (mode: CheckDetailScreenMode) =>
    setSearchParams(
      { tab: mode === "paramConfig" ? undefined : mode },
      { replace: true },
    );

  const [validationErrors, setValidationErrors] = createSignal<string[]>([]);
  const [showingErrorModal, setShowingErrorModal] =
    createSignal<boolean>(false);

  // The id is a prop because CheckEditor was split out for the per-check
  // rebuild. It never changes during this editor's life.
  const { eligibilityCheck, actions, actionInProgress, initialLoadStatus } =
    customCheckDetailResource(() => props.checkId);

  // Load the publication status when the Publish tab first opens and keep it
  // across tab switches. Publishing refetches it.
  const [publicationRequested, setPublicationRequested] = createSignal(false);
  createEffect(() => {
    if (screenMode() === "publish") setPublicationRequested(true);
  });
  const [publication, { refetch: refetchPublication }] = createResource(
    () => publicationRequested() && eligibilityCheck().id,
    loadPublication,
  );

  const hasDmnModelChanged = (): boolean => {
    return isDmnModelChanged(eligibilityCheck().dmnModel, currentDmnModel());
  };

  // The model is empty until the DMN editor has opened, and an unopened
  // editor has no edits to lose.
  const hasUnsavedDmnChanges = (): boolean =>
    currentDmnModel() !== "" && hasDmnModelChanged();
  // Warning before leaving: connects the shared guard to the
  // unsaved-edits check above. Passing the function lets the guard ask at the
  // moment the user leaves. Each per-check rebuild gets its own guard.
  useUnsavedChangesGuard(hasUnsavedDmnChanges);

  const validateDmnModel = async (dmnString: string) => {
    const errors: string[] = await actions.validateDmnModel(dmnString);
    setValidationErrors(errors);
    if (errors.length > 0) {
      setShowingErrorModal(true);
    } else {
      toast.success("No validation errors found in DMN model.");
    }
  };

  // The store keeps the loaded check during refetches, so show its name
  // whenever there is one and fall back only while nothing has loaded yet.
  const checkLabel = () => {
    if (eligibilityCheck().id !== undefined) return eligibilityCheck().name;
    return initialLoadStatus.error() ? "Check unavailable" : "Loading check…";
  };

  const navbarDefs: Accessor<NavbarProps> = () => {
    return {
      tabDefs: [
        {
          key: "paramConfig",
          label: "Parameter Configuration",
          onClick: () => setScreenMode("paramConfig"),
        },
        {
          key: "dmnDefinition",
          label: "DMN Definition",
          onClick: () => setScreenMode("dmnDefinition"),
        },
        {
          key: "testing",
          label: "Testing",
          onClick: () => setScreenMode("testing"),
        },
        {
          key: "publish",
          label: "Publish",
          onClick: () => setScreenMode("publish"),
        },
      ],
      activeTabKey: () => screenMode(),
    };
  };

  return (
    <div class="h-screen flex flex-col">
      <Show when={initialLoadStatus.loading() || actionInProgress()}>
        <Loading />
      </Show>

      <EditorNavigation
        navProps={navbarDefs}
        items={[
          { label: "Custom Checks", href: "/custom-checks" },
          { label: checkLabel() },
        ]}
      />
      <Show
        when={
          eligibilityCheck().id !== undefined && !initialLoadStatus.loading()
        }
      >
        <Switch>
          <Match when={screenMode() === "paramConfig"}>
            <ParametersConfiguration
              eligibilityCheck={eligibilityCheck}
              addParameter={actions.addParameter}
              editParameter={actions.updateParameter}
              removeParameter={actions.removeParameter}
            />
          </Match>
          <Match when={screenMode() === "dmnDefinition"}>
            <>
              <div class="flex space-x-4 px-4 py-3 border-b-2 border-gray-200">
                <div
                  class="btn-default btn-blue"
                  onClick={() => validateDmnModel(currentDmnModel())}
                >
                  Validate Current DMN
                </div>
                <div
                  class={clsx(
                    "btn-default",
                    { "btn-blue": !hasDmnModelChanged() },
                    { "btn-yellow": hasDmnModelChanged() },
                  )}
                  onClick={() => actions.saveDmnModel(currentDmnModel())}
                >
                  Save Changes
                </div>
              </div>
              {/* Edits kept across tab switches:
                  Switching tabs destroys this editor, and reopening it with
                  the saved model overwrote the working copy. Reopen from the
                  working copy, and from the saved model only the first time.
                  Because of this, the working copy must stay with one check:
                  see the keyed Show in CustomCheckDetail. */}
              <KogitoDmnEditorView
                dmnModelToLoad={() =>
                  currentDmnModel() || eligibilityCheck().dmnModel
                }
                onDmnModelChange={setCurrentDmnModel}
              />
            </>
          </Match>
          <Match when={screenMode() === "testing"}>
            <EligibilityCheckTest
              eligibilityCheck={eligibilityCheck}
              testEligibility={actions.testEligibility}
            />
          </Match>
          <Match when={screenMode() === "publish"}>
            <PublishCheck
              eligibilityCheck={eligibilityCheck}
              publishCheck={actions.publishCheck}
              hasUnsavedDmnChanges={hasUnsavedDmnChanges}
              saveDmnChanges={() => actions.saveDmnModel(currentDmnModel())}
              publication={publication}
              refetchPublication={refetchPublication}
            />
          </Match>
        </Switch>
      </Show>
      <Show when={showingErrorModal()}>
        <ErrorDisplayModal
          title={"DMN Validation Errors"}
          errors={validationErrors()}
          closeModal={() => setShowingErrorModal(false)}
        />
      </Show>
    </div>
  );
};

export default CustomCheckDetail;
