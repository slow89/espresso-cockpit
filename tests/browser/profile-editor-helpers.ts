import type { Page } from "@playwright/test";

import type { ProfileRecord, WorkflowProfile } from "../../src/rest/types";
import { expect } from "./fixtures";

const tickPx = 14;

export function libraryRow(page: Page, title: string) {
  return page.getByTestId("library-row").filter({
    has: page.getByText(title, { exact: true }),
  });
}

export function libraryDetail(page: Page) {
  return page.getByTestId("library-detail");
}

export function editor(page: Page) {
  return page.getByTestId("profile-editor");
}

export function messageStrip(page: Page) {
  return page.getByTestId("editor-message-strip");
}

export function button(page: Page, name: string | RegExp) {
  return page.getByRole("button", { exact: typeof name === "string", name });
}

export function titleButton(page: Page) {
  return editor(page).getByRole("button", { name: /^Edit title: / });
}

/** Selects the row, then taps the detail pane's Edit, or Resume while the row has the draft. */
export async function openEditor(page: Page, title: string, action: "Edit" | "Resume" = "Edit") {
  await libraryRow(page, title).click();
  await libraryDetail(page).getByRole("button", { exact: true, name: action }).click();
  await expect(page).toHaveURL(/\/workflows\/edit$/);
}

/** The panel shows the selected Step until Profile settings is picked in the left column. */
export async function showProfileSettings(page: Page) {
  await button(page, "Profile settings").click();
}

/** Opens the text sheet from `opener`, replaces its text, and taps Done. */
export async function editText(page: Page, opener: string | RegExp, text: string) {
  await editor(page).getByRole("button", { name: opener }).click();

  const sheet = page.getByRole("dialog");

  await sheet.getByRole("textbox").fill(text);
  await sheet.getByRole("button", { exact: true, name: "Done" }).click();
  await expect(sheet).toBeHidden();
}

export function stepRows(page: Page) {
  return page.getByTestId("step-row");
}

export function stepColumns(page: Page) {
  return page.getByTestId("step-chart").getByRole("button");
}

export function stepHeading(page: Page) {
  return editor(page).getByRole("button", { name: /^Step \d+ of \d+ ·/ });
}

/** A value tile, by its label. A toggle with the same words, such as Max flow, doesn't match. */
export function tile(page: Page, label: string) {
  return editor(page)
    .getByTestId("value-tile")
    .and(page.getByRole("button", { name: new RegExp(`^${label}`) }));
}

export function rulerValue(page: Page) {
  return page.getByTestId("ruler-value");
}

/** Drags the ruler's rail by whole ticks. Dragging left raises the value. */
export async function dragRuler(page: Page, ticksUp: number) {
  const box = await page.getByTestId("ruler-rail").boundingBox();

  if (!box) {
    throw new Error("The ruler isn't showing");
  }

  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;

  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x - ticksUp * tickPx, y, { steps: Math.abs(ticksUp) * 2 + 1 });
  await page.mouse.up();
}

export function profileOf(records: ProfileRecord[], id: string) {
  const record = records.find((entry) => entry.id === id);

  if (!record) {
    throw new Error(`The fake Bridge holds no ${id}`);
  }

  return record;
}

export function withStep(profile: WorkflowProfile, index: number, patch: Record<string, unknown>) {
  return {
    ...profile,
    steps: profile.steps?.map((step, position) =>
      position === index ? { ...step, ...patch } : step,
    ),
  };
}
