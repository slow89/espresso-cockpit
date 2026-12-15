import { describe, expect, it } from "vitest";

import type { ProfileRecord } from "@/rest/types";

import { buildProfileLibrary } from "./profile-library";
import { readImportResponse, replacementTitle, restoreBlocker } from "./profile-titles";

function profile(id: string, title = "House"): ProfileRecord {
  return { id, profile: { title }, visibility: "visible" };
}

const incoming = profile("incoming", " House ");
const holder = profile("holder", "HOUSE");
const removed = { ...profile("old"), visibility: "deleted" } as const;

describe.each(["imported", "restored"] as const)("%s titles", (suffix) => {
  it("skips occupied names regardless of whitespace or case and takes the first gap", () => {
    const records = [holder];
    for (let n = 1; n <= 3; n++) {
      const expected = `House (${suffix}${n === 1 ? "" : ` ${n}`})`;
      const library = buildProfileLibrary(
        [...records, profile("later", `House (${suffix} 4)`)],
        [],
      );
      expect(replacementTitle(library, incoming, suffix)).toBe(expected);
      records.push(profile(String(n), ` ${expected.toUpperCase()} `));
    }
  });

  it("ignores a removed holder, a hidden version and the row itself", () => {
    const library = buildProfileLibrary(
      [removed, { ...holder, visibility: "hidden" }, incoming],
      [],
    );
    expect(replacementTitle(library, incoming, suffix)).toBeNull();
  });
});

it("links the holder only when the record cannot be renamed", () => {
  const library = buildProfileLibrary([holder, removed], []);
  expect(restoreBlocker(library, removed)).toBeUndefined();
  expect(restoreBlocker(library, { ...removed, isDefault: true })).toBe(holder);
});

describe("the record returned by Visualizer", () => {
  const before = buildProfileLibrary([holder, removed], []);

  it("recognizes a pre-existing id even if the requested title differed", () => {
    expect(readImportResponse(before, holder).kind).toBe("existing");
  });

  it("recognizes Bundled records missing from the previous list", () => {
    expect(readImportResponse(before, { ...incoming, isDefault: true }).kind).toBe("existing");
  });

  it.each(["hidden", "deleted"] as const)("offers Restore for a %s match", (visibility) => {
    expect(readImportResponse(before, { ...incoming, visibility }).kind).toBe("removed");
  });

  it("renames only a genuinely new profile with a visible title holder", () => {
    expect(readImportResponse(before, incoming)).toMatchObject({
      kind: "added",
      rename: "House (imported)",
    });
    expect(readImportResponse(buildProfileLibrary([removed], []), incoming)).toMatchObject({
      kind: "added",
      rename: null,
    });
  });
});
