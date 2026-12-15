import { describe, expect, it } from "vitest";

import type { ProfileRecord, WorkflowProfile } from "@/rest/types";

import {
  buildProfileHistory,
  describeGoingBack,
  formatHistoryDay,
  formatHistoryTime,
  resolveHistoryEntry,
  type ProfileHistory,
} from "./profile-history";
import { buildProfileLibrary, REVISION_MARKER_KEY } from "./profile-library";

// Offset-less, so they parse as local time and the date labels hold in any time zone.
const sep2 = "2026-09-02T08:10:00";
const oct5 = "2026-10-05T18:20:00";
const oct12 = "2026-10-12T07:40:00";
const oct13 = "2026-10-13T07:55:00";

function runs(temperature: number, overrides: Partial<WorkflowProfile> = {}): WorkflowProfile {
  return {
    beverage_type: "espresso",
    steps: [
      { name: "Fill", pressure: 3, temperature },
      { name: "Pour", pressure: 9, temperature },
    ],
    ...overrides,
  };
}

function record(id: string, overrides: Partial<ProfileRecord> = {}): ProfileRecord {
  return {
    createdAt: sep2,
    id,
    isDefault: false,
    metadata: {},
    profile: { ...runs(93), title: id },
    visibility: "visible",
    ...overrides,
  };
}

function bundled(id: string, filename: string, overrides: Partial<ProfileRecord> = {}) {
  return record(id, { isDefault: true, metadata: { filename, source: "bundled" }, ...overrides });
}

function revisionOf(parentId: string, id: string, overrides: Partial<ProfileRecord> = {}) {
  return record(id, {
    createdAt: oct12,
    metadata: { [REVISION_MARKER_KEY]: true },
    parentId,
    ...overrides,
  });
}

function historyOf(records: ProfileRecord[], recordId: string, manifest?: string[]) {
  const library = buildProfileLibrary(
    records,
    manifest ? manifest.map((filename) => ({ filename })) : null,
  );
  const history = buildProfileHistory(library, recordId);

  if (!history) {
    throw new Error(`No History for ${recordId}`);
  }

  return history;
}

function entryIds(history: ProfileHistory) {
  return history.entries.map((entry) => entry.record.id);
}

function entry(history: ProfileHistory, id: string) {
  const found = history.entries.find((candidate) => candidate.record.id === id);

  if (!found) {
    throw new Error(`No entry ${id}`);
  }

  return found;
}

/** A House profile: two saves, a trial branch, and a Fork of the first save. */
const house = [
  record("house-v1", {
    profile: { ...runs(92), title: "House" },
    visibility: "hidden",
  }),
  revisionOf("house-v1", "house-v2", { profile: { ...runs(93), title: "House" } }),
  revisionOf("house-v1", "house-trial", {
    createdAt: oct5,
    profile: {
      ...runs(92),
      steps: [...(runs(92).steps ?? []), { name: "Decline", pressure: 6, temperature: 92 }],
      title: "House",
    },
    visibility: "hidden",
  }),
  record("house-decaf", {
    createdAt: oct13,
    parentId: "house-v1",
    profile: { ...runs(93), title: "House decaf" },
  }),
];

describe("building a profile's History", () => {
  it("lists every Revision, branches included, newest first by createdAt", () => {
    const history = historyOf(house, "house-v2");

    expect(entryIds(history)).toEqual(["house-v2", "house-trial", "house-v1"]);
    expect(history.title).toBe("House");
  });

  it("keeps createdAt order after a title edit moved updatedAt", () => {
    const history = historyOf(
      [
        record("a", { updatedAt: "2026-12-01T08:00:00", visibility: "hidden" }),
        revisionOf("a", "b", { profile: runs(94), updatedAt: oct12 }),
      ],
      "b",
    );

    expect(entryIds(history)).toEqual(["b", "a"]);
  });

  it("reads the same History from any of its versions", () => {
    expect(entryIds(historyOf(house, "house-v1"))).toEqual(entryIds(historyOf(house, "house-v2")));
    expect(entryIds(historyOf(house, "house-trial"))).toEqual(
      entryIds(historyOf(house, "house-v2")),
    );
  });

  it("summarizes each save against the version it was saved from", () => {
    const history = historyOf(house, "house-v2");

    expect(entry(history, "house-v2").changes).toEqual(["Every Step +1 °C"]);
    expect(entry(history, "house-v2").summary).toBe("Every Step +1 °C");
    expect(entry(history, "house-trial").changes).toEqual(["Added Step 3 Decline"]);
    expect(entry(history, "house-v1").changes).toEqual([]);
    expect(entry(history, "house-v1").summary).toBe("First version");
  });

  it("adds a count when a save changed more than one thing", () => {
    const history = historyOf(
      [
        record("a", { visibility: "hidden" }),
        revisionOf("a", "b", { profile: runs(94, { tank_temperature: 40 }) }),
      ],
      "b",
    );

    expect(entry(history, "b").summary).toBe("Every Step +1 °C +1 more");
  });

  it("says when a save changed nothing the machine runs", () => {
    const history = historyOf(
      [
        record("a", { visibility: "hidden" }),
        revisionOf("a", "b", { profile: { ...runs(93), notes: "Only the notes." } }),
      ],
      "b",
    );

    expect(entry(history, "b").summary).toBe("No change to what the machine runs");
  });

  it("is null for a record that isn't in the library", () => {
    expect(buildProfileHistory(buildProfileLibrary(house, null), "gone")).toBeNull();
  });
});

describe("copies", () => {
  it("lists a Fork under the version it was copied from, and nowhere else", () => {
    const history = historyOf(house, "house-v2");

    expect(entry(history, "house-v1").copies).toEqual([
      { isRemoved: false, record: house[3], title: "House decaf" },
    ]);
    expect(entry(history, "house-v2").copies).toEqual([]);
    expect(entryIds(history)).not.toContain("house-decaf");
  });

  it("names a revised Fork by its visible version, and flags a removed one", () => {
    const revisedFork = revisionOf("fork", "fork-v2", {
      createdAt: oct13,
      profile: { ...runs(95), title: "Decaf, revised" },
    });
    const history = historyOf(
      [
        record("a"),
        record("fork", { createdAt: oct5, parentId: "a", visibility: "hidden" }),
        revisedFork,
        record("gone-fork", { createdAt: oct12, parentId: "a", visibility: "deleted" }),
      ],
      "a",
    );

    expect(entry(history, "a").copies).toEqual([
      { isRemoved: false, record: revisedFork, title: "Decaf, revised" },
      { isRemoved: true, record: expect.objectContaining({ id: "gone-fork" }), title: "gone-fork" },
    ]);
  });

  it("leaves out Bridge links between Bundled records", () => {
    const history = historyOf(
      [
        bundled("gentle-v1", "gentle.json", { createdAt: sep2, visibility: "hidden" }),
        bundled("gentle-v2", "gentle.json", { createdAt: oct5, parentId: "gentle-v1" }),
        revisionOf("gentle-v1", "gentle-mine", { profile: runs(94) }),
      ],
      "gentle-mine",
      ["gentle.json"],
    );

    expect(entryIds(history)).toEqual(["gentle-mine", "gentle-v1"]);
    expect(entry(history, "gentle-v1").copies).toEqual([]);
  });
});

describe("the origin", () => {
  const cases: Array<{
    expected: { label: string; sourceId: string | null };
    name: string;
    records: ProfileRecord[];
    subject: string;
  }> = [
    {
      name: "a profile created here",
      records: house,
      subject: "house-v2",
      expected: { label: "Created 2 Sep", sourceId: null },
    },
    {
      name: "a Fork, named by the visible version of the profile it came from",
      records: house,
      subject: "house-decaf",
      expected: { label: "Copied from House, version of 2 Sep", sourceId: "house-v1" },
    },
    {
      name: "a Revision of a Bundled Profile",
      records: [
        bundled("londonium", "londonium.json", {
          profile: { ...runs(93), title: "Londonium" },
          visibility: "hidden",
        }),
        revisionOf("londonium", "mine", { profile: runs(94) }),
      ],
      subject: "mine",
      expected: { label: "Bundled with the Bridge as Londonium", sourceId: null },
    },
    {
      name: "a Bundled record linked to an older one by the Bridge",
      records: [
        bundled("old", "a.json", { visibility: "hidden" }),
        bundled("new", "a.json", {
          createdAt: oct5,
          parentId: "old",
          profile: { ...runs(93), title: "New" },
        }),
      ],
      subject: "new",
      expected: { label: "Bundled with the Bridge as New", sourceId: null },
    },
  ];

  it.each(cases)("$name", ({ expected, records, subject }) => {
    const { origin } = historyOf(records, subject, ["londonium.json", "a.json"]);

    expect({ label: origin.label, sourceId: origin.source?.id ?? null }).toEqual(expected);
  });
});

describe("guards against corrupt lineage", () => {
  it("ends the walk at a record that names itself as its parent", () => {
    const history = historyOf([revisionOf("self", "self")], "self");

    expect(entryIds(history)).toEqual(["self"]);
    expect(history.entries[0].summary).toBe("First version");
    expect(history.origin.label).toBe("Created 12 Oct");
  });

  it("doesn't call a self-parented Fork a copy of itself", () => {
    const history = historyOf([record("self", { parentId: "self" })], "self");

    expect(history.entries[0].copies).toEqual([]);
    expect(history.origin.label).toBe("Created 2 Sep");
  });

  it("ends the walk on a two-record cycle", () => {
    const history = historyOf(
      [
        revisionOf("b", "a", { createdAt: sep2, visibility: "hidden" }),
        revisionOf("a", "b", { profile: runs(94) }),
      ],
      "b",
    );

    expect(entryIds(history)).toEqual(["b", "a"]);
  });

  it("ends the walk at a missing parent", () => {
    const history = historyOf([revisionOf("gone", "orphan")], "orphan");

    expect(entryIds(history)).toEqual(["orphan"]);
    expect(history.entries[0].summary).toBe("First version");
    expect(history.origin.label).toBe("Created 12 Oct");
  });
});

describe("badges", () => {
  it("marks the current, Bundled, Retired, and Removed versions, in that order", () => {
    const history = historyOf(
      [
        bundled("gentle-v1", "gentle.json", { visibility: "hidden" }),
        bundled("gentle-v2", "gentle.json", { createdAt: oct5, parentId: "gentle-v1" }),
        revisionOf("gentle-v1", "mine-v1", {
          createdAt: oct5,
          profile: runs(94),
          visibility: "deleted",
        }),
        revisionOf("mine-v1", "mine-v2", { profile: runs(95) }),
      ],
      "mine-v2",
      ["gentle.json"],
    );

    expect(history.entries.map(({ badges, record: { id } }) => [id, badges])).toEqual([
      ["mine-v2", ["Current"]],
      ["mine-v1", ["Removed"]],
      ["gentle-v1", ["Bundled", "Retired"]],
    ]);
    expect(entry(history, "gentle-v1").summary).toBe("Bundled original");
  });

  it("gives a superseded version none", () => {
    expect(entry(historyOf(house, "house-v2"), "house-v1").badges).toEqual([]);
  });

  it("marks a visible Bundled original as current and Bundled", () => {
    const history = historyOf([bundled("b", "b.json")], "b", ["b.json"]);

    expect(history.entries[0].badges).toEqual(["Current", "Bundled"]);
  });
});

describe("the current version", () => {
  it("is the opened record when it's visible", () => {
    const records = [record("a"), revisionOf("a", "b", { profile: runs(94) })];

    expect(historyOf(records, "a").current?.id).toBe("a");
    expect(historyOf(records, "b").current?.id).toBe("b");
  });

  it("is the newest visible version when the opened record is hidden", () => {
    expect(historyOf(house, "house-v1").current?.id).toBe("house-v2");
  });

  it("keeps the removed title and compares against it even if a newer version exists", () => {
    const history = historyOf(
      [
        record("a", { visibility: "deleted" }),
        revisionOf("a", "b", { profile: { ...runs(94), title: "Newest" }, visibility: "hidden" }),
      ],
      "a",
    );

    expect(history.current).toBeNull();
    expect(history.title).toBe("a");
    expect(describeGoingBack(history, entry(history, "b"))).toEqual(["Every Step +1 °C"]);
  });
});

describe("going back", () => {
  it("isn't offered on the current version, or when nothing is current", () => {
    const history = historyOf(house, "house-v2");
    const removed = historyOf([record("a", { visibility: "deleted" })], "a");

    expect(describeGoingBack(history, entry(history, "house-v2"))).toBeNull();
    expect(describeGoingBack(removed, removed.entries[0])).toBeNull();
  });

  it("lists what would change from the current version", () => {
    const history = historyOf(house, "house-v2");

    expect(describeGoingBack(history, entry(history, "house-v1"))).toEqual(["Every Step −1 °C"]);
    expect(describeGoingBack(history, entry(history, "house-trial"))).toEqual([
      "Fill · temperature 93 °C → 92 °C",
      "Pour · temperature 93 °C → 92 °C",
      "Added Step 3 Decline",
    ]);
  });

  it("says nothing would change when a version runs the same", () => {
    const history = historyOf(
      [record("a", { visibility: "hidden" }), revisionOf("a", "b", { profile: runs(93) })],
      "b",
    );

    expect(describeGoingBack(history, entry(history, "a"))).toEqual([]);
  });

  it("adds the title and notes a Bundled original can't take from the current version", () => {
    const history = historyOf(
      [
        bundled("original", "o.json", {
          profile: { ...runs(93), notes: "Decent's notes.", title: "Blooming" },
          visibility: "hidden",
        }),
        revisionOf("original", "mine", {
          profile: { ...runs(94), notes: "My notes.", title: "Blooming mine" },
        }),
      ],
      "mine",
      ["o.json"],
    );

    expect(describeGoingBack(history, entry(history, "original"))).toEqual([
      "Title Blooming mine → Blooming",
      "Notes change to the Bundled notes",
      "Every Step −1 °C",
    ]);
  });

  it("adds no title or notes line when a Bundled original already matches", () => {
    const history = historyOf(
      [
        bundled("original", "o.json", { profile: runs(93), visibility: "hidden" }),
        revisionOf("original", "mine", { profile: runs(94) }),
      ],
      "mine",
      ["o.json"],
    );

    expect(describeGoingBack(history, entry(history, "original"))).toEqual(["Every Step −1 °C"]);
  });
});

describe("the selected entry", () => {
  it("is the operator's pick, else the current version, else the newest", () => {
    const history = historyOf(house, "house-v2");
    const removed = historyOf(
      [record("a", { visibility: "deleted" }), revisionOf("a", "b", { visibility: "deleted" })],
      "a",
    );

    expect(resolveHistoryEntry(history, "house-v1").record.id).toBe("house-v1");
    expect(resolveHistoryEntry(history, "house-decaf").record.id).toBe("house-v2");
    expect(resolveHistoryEntry(removed, "gone").record.id).toBe("b");
  });
});

describe("dates", () => {
  it.each([
    { expected: { day: "2 Sep", time: "2 Sep, 08:10" }, iso: sep2 },
    { expected: { day: "12 Oct", time: "12 Oct, 07:40" }, iso: oct12 },
    { expected: { day: "Unknown date", time: "Unknown date" }, iso: null },
    { expected: { day: "Unknown date", time: "Unknown date" }, iso: "not a date" },
  ])("formats $iso", ({ expected, iso }) => {
    expect({ day: formatHistoryDay(iso), time: formatHistoryTime(iso) }).toEqual(expected);
  });
});
