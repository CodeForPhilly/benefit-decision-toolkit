// @vitest-environment jsdom

import { createSignal } from "solid-js";
import { render } from "solid-js/web";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import App from "./App";

const auth = vi.hoisted(() => ({}) as Record<string, any>);

vi.mock("@/context/AuthContext", () => ({ useAuth: () => auth }));

// Stands in for the check editor: a field that is unsaved once it has text.
vi.mock(
  "@/components/homeScreen/customChecks/customCheckDetail/CustomCheckDetail",
  async () => {
    const { default: useUnsavedChangesGuard } =
      await import("@/components/shared/useUnsavedChangesGuard");
    return {
      default: () => {
        const [text, setText] = createSignal("");
        useUnsavedChangesGuard(() => text() !== "");
        return (
          <input
            data-testid="editor"
            onInput={(e) => setText(e.currentTarget.value)}
          />
        );
      },
    };
  },
);
vi.mock("@/components/homeScreen/customChecks/CustomChecksList", () => ({
  default: () => <div>Check list</div>,
}));
vi.mock("@/components/homeScreen/ScreenersList", () => ({
  default: () => <div>Screener list</div>,
}));
vi.mock("@/components/screenerEditor/ScreenerEditor", () => ({
  default: () => null,
}));
vi.mock("@/components/screener/Screener", () => ({ default: () => null }));
vi.mock("@/components/shared/ComponentLibrary", () => ({
  ComponentLibrary: () => null,
}));
vi.mock("@/components/Header/ExportExampleScreener", () => ({
  ExportExampleScreener: () => null,
}));

describe("signing out", () => {
  const signedInUser = { email: "editor@example.test", displayName: "Editor" };
  let dispose: (() => void) | undefined;

  beforeEach(() => {
    const [user, setUser] = createSignal<typeof signedInUser | null>(
      signedInUser,
    );
    Object.assign(auth, {
      user,
      isAuthLoading: () => false,
      isProvisioningAccount: () => false,
      login: vi.fn(async () => setUser(signedInUser)),
      logout: vi.fn(async () => setUser(null)),
    });
    vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  });

  afterEach(() => {
    dispose?.();
    dispose = undefined;
    document.body.replaceChildren();
    vi.restoreAllMocks();
  });

  function mount(path: string) {
    window.history.pushState(null, "", path);
    const container = document.body.appendChild(document.createElement("div"));
    dispose = render(() => <App />, container);
    return container;
  }

  const path = () => window.location.pathname;

  // Lets any wrongly started sign-out or navigation finish.
  const settle = () => new Promise((resolve) => setTimeout(resolve, 50));

  const clickButton = (container: HTMLElement, text: string) =>
    Array.from(container.querySelectorAll("button"))
      .find((button) => button.textContent?.includes(text))!
      .click();

  function signOut(container: HTMLElement) {
    container
      .querySelector<HTMLButtonElement>('button[aria-label="Account menu"]')!
      .click();
    clickButton(container, "Logout");
  }

  const editor = (container: HTMLElement) =>
    container.querySelector<HTMLInputElement>('[data-testid="editor"]');

  function edit(container: HTMLElement) {
    const input = editor(container)!;
    input.value = "unsaved edit";
    input.dispatchEvent(new InputEvent("input", { bubbles: true }));
    return input;
  }

  const expectSignedOut = (container: HTMLElement) =>
    vi.waitFor(() => {
      expect(auth.logout).toHaveBeenCalledOnce();
      expect(path()).toBe("/login");
      expect(container.textContent).toContain("Sign In");
      expect(container.querySelector("header")).toBeNull();
    });

  it("keeps the user signed in with their edits when they cancel", async () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    const container = mount("/custom-checks/example");
    const input = edit(container);

    signOut(container);
    await settle();

    expect(confirm).toHaveBeenCalledOnce();
    expect(auth.logout).not.toHaveBeenCalled();
    expect(path()).toBe("/custom-checks/example");
    expect(editor(container)).toBe(input);
    expect(input.value).toBe("unsaved edit");
  });

  it("signs out once the user confirms leaving", async () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
    const container = mount("/custom-checks/example");
    edit(container);

    signOut(container);

    await expectSignedOut(container);
    expect(confirm).toHaveBeenCalledOnce();
  });

  it.each(["/custom-checks/example", "/screeners", "/login"])(
    "signs out from %s without asking when nothing is unsaved",
    async (from) => {
      const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
      const container = mount(from);

      signOut(container);

      await expectSignedOut(container);
      expect(confirm).not.toHaveBeenCalled();
    },
  );

  it("does not return to the page the user signed out from on Back", async () => {
    window.history.pushState(null, "", "/custom-checks");
    const container = mount("/custom-checks/example");
    signOut(container);
    await expectSignedOut(container);

    window.history.back();

    await vi.waitFor(() => expect(path()).toBe("/custom-checks"));
    await settle();
    expect(auth.logout).toHaveBeenCalledOnce();
  });

  it("lets a signed-out visitor who opens /logout sign in", async () => {
    await auth.logout();
    auth.logout.mockClear();
    const container = mount("/logout");
    await expectSignedOut(container);

    clickButton(container, "Sign In");

    await vi.waitFor(() => expect(path()).toBe("/screeners"));
    await settle();
    expect(container.textContent).toContain("Screener list");
    expect(auth.logout).toHaveBeenCalledOnce();
  });

  it("still leaves /logout when signing out fails", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    auth.logout.mockRejectedValue(new Error("offline"));
    const container = mount("/screeners");

    signOut(container);

    await vi.waitFor(() => expect(path()).toBe("/login"));
    expect(error).toHaveBeenCalledWith("Sign-out failed", expect.any(Error));
  });
});
