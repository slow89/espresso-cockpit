import type { Page } from "@playwright/test";

import { expect } from "./fixtures";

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
