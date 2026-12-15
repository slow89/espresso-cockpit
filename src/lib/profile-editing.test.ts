import { expect, test } from "vitest";

import { profileEditingBlocker } from "./profile-editing";

test.each(["0.0.0", "0.7.11", "0.7.999+42"])("blocks authoring on %s", (version) => {
  expect(profileEditingBlocker(version)).toBe(
    `Profile editing needs Bridge 0.8.0 or newer · this one runs ${version.split("+")[0]}`,
  );
});

test.each(["0.8.0", "0.8.8+2900", "0.9.0-beta.1", "0.10.0", "1.0.0", "0.7", "dev", null])(
  "allows authoring on supported or unknown version %s",
  (version) => expect(profileEditingBlocker(version)).toBeNull(),
);
