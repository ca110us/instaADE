import { act, cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import fixture from "./fixtures/state.json";
import { stepText } from "./NextSteps";
import type { AppState, NextStepView } from "./types";

const invoke = vi.fn();
vi.mock("@tauri-apps/api/core", () => ({ invoke: (...a: unknown[]) => invoke(...a), isTauri: () => true }));
vi.mock("./hero/HeroCube", () => ({ HeroCube: () => null }));
let emit: (s: AppState) => void = () => {};
vi.mock("@tauri-apps/api/event", () => ({
  listen: (name: string, cb: (e: { payload: unknown }) => void) => {
    if (name === "state") emit = (s) => cb({ payload: s });
    return Promise.resolve(() => {});
  },
}));

import App from "./App";

afterEach(() => {
  cleanup();
  invoke.mockReset();
  vi.restoreAllMocks();
});

const orca: NextStepView = { sandboxId: "e", ade: "orca", alias: "instabox-dev-1", address: null };
const paseo: NextStepView = { sandboxId: "a", ade: "paseo", alias: "instabox-dev-1", address: "ssh://instabox-dev-1" };
const paradev: NextStepView = { sandboxId: "f", ade: "paradev", alias: null, address: null };

function show(nextSteps: NextStepView[]) {
  const state: AppState = { ...(structuredClone(fixture) as AppState), progress: null, oldApp: null, error: null, update: null, t3Switch: null, nextSteps };
  invoke.mockImplementation((cmd: string) => {
    if (cmd === "get_state") return Promise.resolve(state);
    if (cmd === "agent_status") return Promise.resolve(false);
    return Promise.resolve();
  });
  render(<App />);
  return state;
}

const rowOf = (name: string) => screen.getByText(name).closest("li") as HTMLElement;

test("next steps: Orca's names the host, Sync and how to get a removed host back", () => {
  expect(stepText(orca)).toEqual({
    title: "Connect instabox-dev-1 in Orca",
    steps: [
      "In Orca, open Settings, then SSH Hosts.",
      "Click Sync ~/.ssh/config. instabox-dev-1 then shows under From ~/.ssh/config.",
      "Click Connect on instabox-dev-1.",
      "Once instabox-dev-1 shows as connected, click Add project and add /data/home on it.",
    ],
    note: "Not listed after Sync? Open the ... menu next to Add host and choose Restore removed hosts.",
    copy: { label: "Copy host name", text: "instabox-dev-1" },
  });
});

test("next steps: Paseo's says where to add the host, by the address it copies", () => {
  expect(stepText(paseo)).toEqual({
    title: "Add instabox-dev-1 in Paseo",
    steps: [
      "Finish or skip Paseo's setup if it shows one.",
      "In Paseo, open Settings, click Switch host, then Add host and Remote SSH.",
      "Enter ssh://instabox-dev-1 as the SSH host and click Connect.",
    ],
    note: "Paseo keeps the host, so you add it once.",
    copy: { label: "Copy address", text: "ssh://instabox-dev-1" },
  });
});

test("next steps: Paradev's names the sandbox's own buttons and copies nothing, since the address holds a token", () => {
  expect(stepText(paradev)).toEqual({
    title: "Set up the host in Paradev",
    steps: [
      "In Paradev, click Set up a host over SSH.",
      "Paste the SSH address InstaADE copied. It leaves the clipboard after a minute.",
      "Once Paradev shows the host, click Connect or Install Paradev on this sandbox again.",
    ],
    note: "Clipboard empty? Connect or Install Paradev copies the address again.",
    copy: null,
  });
  // No ADE without a next step has words for one.
  for (const ade of ["t3", "cmux", "herdr"] as const) expect(stepText({ ...paradev, ade })).toBeNull();
});

test("next steps: each shows on its own row, in plain short sentences", async () => {
  show([paseo, paradev]);
  const a = await within(await screen.findByText("name-a").then(() => rowOf("name-a"))).findByRole("region", { name: "Add instabox-dev-1 in Paseo" });
  expect(within(a).getAllByRole("listitem").map((li) => li.textContent)).toEqual(stepText(paseo)!.steps);
  expect(within(rowOf("name-f")).getByRole("region", { name: "Set up the host in Paradev" })).toBeTruthy();
  expect(within(rowOf("name-e")).queryByRole("region")).toBeNull();
  // Not a live region: its text does not interrupt a screen reader each time the state comes.
  expect(a.getAttribute("role")).toBeNull();
  for (const step of [orca, paseo, paradev]) {
    const words = JSON.stringify(stepText(step));
    expect(words).not.toMatch(/[—;]/);
  }
});

test("next steps: Done asks the back end to take the step off, in the list and in the details", async () => {
  const state = show([paseo]);
  await screen.findByText("name-a");
  await userEvent.click(screen.getByText("name-a"));
  const block = screen.getByRole("region", { name: "Add instabox-dev-1 in Paseo" });
  await userEvent.click(within(block).getByRole("button", { name: "Done" }));
  expect(invoke).toHaveBeenCalledWith("dismiss_next_step", { id: "a", ade: "paseo" });
  act(() => emit({ ...state, nextSteps: [] }));
  expect(screen.queryByRole("region", { name: "Add instabox-dev-1 in Paseo" })).toBeNull();
});

test("next steps: Copy copies what the user types in the app, and says why when it cannot", async () => {
  const user = userEvent.setup();
  show([paseo]);
  const block = within(await screen.findByRole("region", { name: "Add instabox-dev-1 in Paseo" }));
  // It reads only "Copy", so the block's buttons stay on one row; its name says what it copies.
  expect(block.getByRole("button", { name: "Copy address" }).textContent).toBe("Copy");
  await user.click(block.getByRole("button", { name: "Copy address" }));
  expect(await block.findByRole("button", { name: "Copied" })).toBeTruthy();
  expect(await navigator.clipboard.readText()).toBe("ssh://instabox-dev-1");
  vi.spyOn(navigator.clipboard, "writeText").mockRejectedValue(new Error("Clipboard access was denied"));
  await user.click(block.getByRole("button", { name: "Copied" }));
  expect((await block.findByRole("alert")).textContent).toBe("Clipboard access was denied");
  expect(block.getByRole("button", { name: "Copy address" })).toBeTruthy();
});

test("next steps: a new one scrolls into view, and going back to the list does not scroll again", async () => {
  const scroll = vi.fn();
  Element.prototype.scrollIntoView = scroll;
  const state = show([]);
  await screen.findByText("name-a");
  expect(scroll).not.toHaveBeenCalled();
  act(() => emit({ ...state, nextSteps: [paradev] }));
  expect(scroll).toHaveBeenCalledTimes(1);
  expect(scroll.mock.contexts[0]).toBe(screen.getByRole("region", { name: "Set up the host in Paradev" }));
  await userEvent.click(screen.getByText("name-a"));
  await userEvent.click(screen.getByRole("button", { name: "Back to sandboxes" }));
  act(() => emit({ ...state, nextSteps: [paradev] }));
  expect(scroll).toHaveBeenCalledTimes(1);
});


test("next steps: Escape hides the popover, unless an open menu takes it first", async () => {
  show([paseo]);
  await screen.findByText("name-a");
  await userEvent.keyboard("{Escape}");
  expect(invoke.mock.calls.filter((c) => c[0] === "hide_popover")).toHaveLength(1);
  await userEvent.click(screen.getByRole("button", { name: "More actions for name-a" }));
  await userEvent.keyboard("{Escape}");
  expect(screen.queryByRole("menu")).toBeNull();
  expect(invoke.mock.calls.filter((c) => c[0] === "hide_popover")).toHaveLength(1);
});

test("next steps: leaving the screen that shows a step lets the popover hide on blur again", async () => {
  show([paseo]);
  const released = () => invoke.mock.calls.filter((c) => c[0] === "release_popover").length;
  await screen.findByText("name-a");
  // The details of its sandbox show the step too: the hold stays.
  await userEvent.click(screen.getByText("name-a"));
  await userEvent.click(screen.getByRole("button", { name: "Back to sandboxes" }));
  expect(released()).toBe(0);
  // Settings and another sandbox's details show no step.
  await userEvent.click(screen.getByRole("button", { name: "Settings" }));
  expect(released()).toBe(1);
  await userEvent.click(screen.getByRole("button", { name: "Back to sandboxes" }));
  await userEvent.click(screen.getByText("name-e"));
  expect(released()).toBe(2);
});

test("next steps: Open brings the ADE's app to the front, and the step stays", async () => {
  show([paseo, paradev]);
  const a = within(await screen.findByRole("region", { name: "Add instabox-dev-1 in Paseo" }));
  await userEvent.click(a.getByRole("button", { name: "Open Paseo" }));
  expect(invoke).toHaveBeenCalledWith("open_next_step_app", { ade: "paseo" });
  const f = within(screen.getByRole("region", { name: "Set up the host in Paradev" }));
  await userEvent.click(f.getByRole("button", { name: "Open Paradev" }));
  expect(invoke).toHaveBeenCalledWith("open_next_step_app", { ade: "paradev" });
  expect(invoke.mock.calls.filter((c) => c[0] === "dismiss_next_step")).toHaveLength(0);
});
