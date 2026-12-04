import { describe, expect, it } from "vitest";

import type { WorkflowProfile } from "@/rest/types";

import { summarizeChanges } from "./profile-changes";

type Step = Record<string, unknown>;

function step(name: string, overrides: Step = {}): Step {
  return {
    flow: 2,
    name,
    pressure: 8.5,
    pump: "pressure",
    seconds: 20,
    temperature: 93,
    transition: "fast",
    sensor: "coffee",
    volume: 0,
    weight: 0,
    ...overrides,
  };
}

function profile(steps: Step[], overrides: Partial<WorkflowProfile> = {}): WorkflowProfile {
  return {
    author: "Decent",
    beverage_type: "espresso",
    notes: "Notes.",
    steps,
    tank_temperature: 0,
    target_volume: 0,
    target_volume_count_start: 0,
    target_weight: 36,
    title: "House",
    version: "2",
    ...overrides,
  };
}

describe("summarizing one Step's fields", () => {
  const cases: Array<{ after: Step; before?: Step; expected: string[]; name: string }> = [
    {
      name: "a pressure target",
      after: { pressure: 9 },
      expected: ["Pour · target 8.5 bar → 9 bar"],
    },
    {
      name: "a flow target",
      before: { flow: 2, pump: "flow" },
      after: { flow: 2.5, pump: "flow" },
      expected: ["Pour · target 2 mL/s → 2.5 mL/s"],
    },
    {
      name: "a pump change, as one line with both targets",
      after: { flow: 2, pump: "flow" },
      expected: ["Pour · pump pressure 8.5 bar → flow 2 mL/s"],
    },
    {
      name: "the inactive pump's target, which the machine doesn't run",
      after: { flow: 4 },
      expected: [],
    },
    {
      name: "a missing pump, which reads as pressure",
      before: { pump: undefined },
      after: { pump: "pressure" },
      expected: [],
    },
    {
      name: "a temperature on a single-Step profile",
      after: { temperature: 94 },
      expected: ["Pour · temperature 93 °C → 94 °C"],
    },
    {
      name: "a temperature stored with more decimals than the grid",
      before: { temperature: 92.3333 },
      after: { temperature: 92.5 },
      expected: ["Pour · temperature 92.333 °C → 92.5 °C"],
    },
    {
      name: "the sensor, with a missing one read as coffee",
      before: { sensor: undefined },
      after: { sensor: "water" },
      expected: ["Pour · sensor coffee → water"],
    },
    {
      name: "the transition",
      after: { transition: "smooth" },
      expected: ["Pour · transition fast → smooth"],
    },
    {
      name: "max time down to Instant",
      after: { seconds: 0 },
      expected: ["Pour · max time 20 s → Instant"],
    },
    {
      name: "max volume up from Off",
      after: { volume: 100 },
      expected: ["Pour · max volume Off → 100 mL"],
    },
    {
      name: "a weight exit up from a null one",
      before: { weight: null },
      after: { weight: 36.5 },
      expected: ["Pour · weight exit Off → 36.5 g"],
    },
    {
      name: "a weight exit stored as missing, null, and 0, which all read as Off",
      before: { weight: undefined },
      after: { weight: null },
      expected: [],
    },
    {
      name: "a move-on condition switched on",
      after: { exit: { condition: "over", type: "pressure", value: 4 } },
      expected: ["Pour · move on if Off → pressure over 4 bar"],
    },
    {
      name: "a move-on condition changed",
      before: { exit: { condition: "over", type: "pressure", value: 4 } },
      after: { exit: { condition: "under", type: "flow", value: 1.5 } },
      expected: ["Pour · move on if pressure over 4 bar → flow under 1.5 mL/s"],
    },
    {
      name: "a limiter switched on for a pressure Step",
      after: { limiter: { range: 0.6, value: 3 } },
      expected: ["Pour · limiter Off → max flow 3 mL/s"],
    },
    {
      name: "a limiter switched off on a flow Step",
      before: { flow: 2, limiter: { range: 1, value: 6 }, pump: "flow" },
      after: { flow: 2, limiter: null, pump: "flow" },
      expected: ["Pour · limiter max pressure 6 bar → Off"],
    },
    {
      name: "a limiter stored as missing, null, and value 0, which all read as Off",
      before: { limiter: { range: 0.6, value: 0 } },
      after: { limiter: null },
      expected: [],
    },
    {
      name: "a limiter range",
      before: { limiter: { range: 0.6, value: 3 } },
      after: { limiter: { range: 1, value: 3 } },
      expected: ["Pour · limiter range 0.6 mL/s → 1 mL/s"],
    },
    {
      name: "a limiter range across a pump change, which isn't compared",
      before: { limiter: { range: 0.6, value: 3 } },
      after: { flow: 2, limiter: { range: 1, value: 6 }, pump: "flow" },
      expected: [
        "Pour · pump pressure 8.5 bar → flow 2 mL/s",
        "Pour · limiter max flow 3 mL/s → max pressure 6 bar",
      ],
    },
    {
      name: "keys the summary doesn't know",
      after: { color: "red" },
      expected: [],
    },
  ];

  it.each(cases)("$name", ({ after, before = {}, expected }) => {
    expect(
      summarizeChanges(profile([step("Pour", before)]), profile([step("Pour", after)])),
    ).toEqual(expected);
  });
});

describe("summarizing profile fields", () => {
  const cases: Array<{
    after: Partial<WorkflowProfile>;
    before?: Partial<WorkflowProfile>;
    expected: string[];
    name: string;
  }> = [
    {
      name: "the beverage",
      after: { beverage_type: "pourover" },
      expected: ["Beverage Espresso → Pour-over"],
    },
    {
      name: "tank preheat up from Off",
      after: { tank_temperature: 40 },
      expected: ["Tank preheat Off → 40 °C"],
    },
    {
      name: "stop at volume up from a missing one",
      before: { target_volume: undefined },
      after: { target_volume: 250 },
      expected: ["Stop at volume Off → 250 mL"],
    },
    {
      name: "the preinfusion boundary",
      before: { target_volume_count_start: 1 },
      after: { target_volume_count_start: 2 },
      expected: ["Preinfusion Steps 1 → 2"],
    },
    {
      name: "title, author, notes, target weight, version, and unknown keys",
      after: {
        author: "Someone else",
        legacy_profile_type: "settings_2c",
        notes: "Rewritten notes.",
        target_weight: 40,
        title: "House renamed",
        version: "3",
      },
      expected: [],
    },
  ];

  it.each(cases)("$name", ({ after, before = {}, expected }) => {
    expect(
      summarizeChanges(profile([step("Pour")], before), profile([step("Pour")], after)),
    ).toEqual(expected);
  });
});

describe("summarizing Steps added, removed, renamed, and moved", () => {
  const cases: Array<{ after: Step[]; before: Step[]; expected: string[]; name: string }> = [
    {
      name: "nothing changed",
      before: [step("Fill"), step("Pour")],
      after: [step("Fill"), step("Pour")],
      expected: [],
    },
    {
      name: "a named Step added at the end",
      before: [step("Fill"), step("Pour")],
      after: [step("Fill"), step("Pour"), step("Decline")],
      expected: ["Added Step 3 Decline"],
    },
    {
      name: "a blank-named Step added at the end",
      before: [step(""), step("")],
      after: [step(""), step(""), step("")],
      expected: ["Added Step 3"],
    },
    {
      name: "a Step inserted in the middle, which moves nothing",
      before: [step("Fill"), step("Pour"), step("Decline")],
      after: [step("Fill"), step("Soak"), step("Pour"), step("Decline")],
      expected: ["Added Step 2 Soak"],
    },
    {
      name: "a named Step removed from the middle",
      before: [step("Fill"), step("Pour"), step("Decline")],
      after: [step("Fill"), step("Decline")],
      expected: ["Removed Step 2 Pour"],
    },
    {
      name: "a blank-named Step removed, matched by position",
      before: [step(""), step(""), step("")],
      after: [step(""), step("")],
      expected: ["Removed Step 3"],
    },
    {
      name: "a Step renamed in place",
      before: [step("Fill"), step("Pour")],
      after: [step("Soak"), step("Pour")],
      expected: ["Step 1 · name Fill → Soak"],
    },
    {
      name: "a blank name given one",
      before: [step(""), step("Pour")],
      after: [step("Fill"), step("Pour")],
      expected: ["Step 1 · name none → Fill"],
    },
    {
      name: "a Step moved to the front",
      before: [step("A"), step("B"), step("C"), step("D")],
      after: [step("D"), step("A"), step("B"), step("C")],
      expected: ["Moved D to Step 1"],
    },
    {
      name: "a reversal around a Step that kept its place",
      before: [step("A"), step("B"), step("C")],
      after: [step("C"), step("B"), step("A")],
      expected: ["Moved C to Step 1", "Moved A to Step 3"],
    },
    {
      name: "a duplicate name, matched to the first unused one",
      before: [step("Pour", { pressure: 8.5 }), step("Pour", { pressure: 9 })],
      after: [step("Pour", { pressure: 9 })],
      expected: ["Pour · target 8.5 bar → 9 bar", "Removed Step 2 Pour"],
    },
    {
      name: "blank names, which never match by name",
      before: [step("", { temperature: 92 }), step("Fill")],
      after: [step("Fill"), step("", { temperature: 92 })],
      expected: ["Added Step 2", "Removed Step 1"],
    },
    {
      name: "a field change on a blank-named Step, labelled by position",
      before: [step(""), step("")],
      after: [step(""), step("", { pressure: 9 })],
      expected: ["Step 2 · target 8.5 bar → 9 bar"],
    },
  ];

  it.each(cases)("$name", ({ after, before, expected }) => {
    expect(summarizeChanges(profile(before), profile(after))).toEqual(expected);
  });

  it.each([
    {
      name: "a Step moved by swapping two neighbours",
      before: [step("Fill"), step("Pour"), step("Decline")],
      after: [step("Fill"), step("Decline"), step("Pour")],
    },
  ])("reports $name as one move", ({ after, before }) => {
    const lines = summarizeChanges(profile(before), profile(after));

    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(/^Moved (Pour to Step 3|Decline to Step 2)$/);
  });

  it("never reports a Step that kept its position as moved", () => {
    const lines = summarizeChanges(
      profile([step("A"), step("B"), step("Hold"), step("C"), step("D")]),
      profile([step("C"), step("D"), step("Hold"), step("A"), step("B")]),
    );

    expect(lines).toHaveLength(2);
    expect(lines.join("\n")).not.toContain("Hold");
  });
});

describe("collapsing a temperature shift on every Step", () => {
  const cases: Array<{ after: Step[]; before: Step[]; expected: string[]; name: string }> = [
    {
      name: "every Step one degree warmer",
      before: [step("Fill", { temperature: 92 }), step("Pour", { temperature: 93 })],
      after: [step("Fill", { temperature: 93 }), step("Pour", { temperature: 94 })],
      expected: ["Every Step +1 °C"],
    },
    {
      name: "every Step half a degree cooler, ahead of other changes",
      before: [step("Fill", { temperature: 92 }), step("Pour", { temperature: 93 })],
      after: [
        step("Fill", { temperature: 91.5 }),
        step("Pour", { pressure: 9, temperature: 92.5 }),
      ],
      expected: ["Every Step −0.5 °C", "Pour · target 8.5 bar → 9 bar"],
    },
    {
      name: "every remaining Step warmer after a removal",
      before: [step("Fill"), step("Pour"), step("Decline")],
      after: [step("Fill", { temperature: 94 }), step("Pour", { temperature: 94 })],
      expected: ["Every Step +1 °C", "Removed Step 3 Decline"],
    },
    {
      name: "one Step shifted by a different amount",
      before: [step("Fill", { temperature: 92 }), step("Pour", { temperature: 93 })],
      after: [step("Fill", { temperature: 93 }), step("Pour", { temperature: 95 })],
      expected: ["Fill · temperature 92 °C → 93 °C", "Pour · temperature 93 °C → 95 °C"],
    },
    {
      name: "a single-Step profile",
      before: [step("Pour", { temperature: 93 })],
      after: [step("Pour", { temperature: 94 })],
      expected: ["Pour · temperature 93 °C → 94 °C"],
    },
    {
      name: "a shift alongside an added Step",
      before: [step("Fill", { temperature: 92 }), step("Pour", { temperature: 93 })],
      after: [
        step("Fill", { temperature: 93 }),
        step("Pour", { temperature: 94 }),
        step("Decline", { temperature: 94 }),
      ],
      expected: [
        "Fill · temperature 92 °C → 93 °C",
        "Pour · temperature 93 °C → 94 °C",
        "Added Step 3 Decline",
      ],
    },
  ];

  it.each(cases)("$name", ({ after, before, expected }) => {
    expect(summarizeChanges(profile(before), profile(after))).toEqual(expected);
  });
});

it("orders lines: the shift, then each Step in order, then removals, then profile fields", () => {
  const before = profile(
    [
      step("Fill", { temperature: 92 }),
      step("Pour", { temperature: 93 }),
      step("Decline", { temperature: 93 }),
      step("Drip", { temperature: 93 }),
    ],
    { tank_temperature: 0 },
  );
  const after = profile(
    [
      step("Soak", { temperature: 93 }),
      step("Pour", { pressure: 9, temperature: 94 }),
      step("Bloom", { temperature: 94 }),
    ],
    { tank_temperature: 40 },
  );

  expect(summarizeChanges(before, after)).toEqual([
    "Every Step +1 °C",
    "Step 1 · name Fill → Soak",
    "Pour · target 8.5 bar → 9 bar",
    "Step 3 · name Decline → Bloom",
    "Removed Step 4 Drip",
    "Tank preheat Off → 40 °C",
  ]);
});
