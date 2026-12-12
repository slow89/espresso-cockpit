import { describe, expect, it } from "vitest";

import type { WorkflowProfile } from "@/rest/types";

import {
  findBlockingProblem,
  flagStepField,
  getProfileFlagLevel,
  getStepFlagLevel,
  listProfileFlags,
} from "./profile-flags";

const step = {
  exit: null,
  limiter: null,
  name: "Pour",
  pressure: 9,
  pump: "pressure",
  seconds: 30,
  temperature: 93,
  volume: 0,
  weight: null,
};

function profile(overrides: Partial<WorkflowProfile> = {}): WorkflowProfile {
  return {
    beverage_type: "espresso",
    steps: [step],
    tank_temperature: 0,
    target_volume: 0,
    target_volume_count_start: 0,
    title: "House",
    ...overrides,
  };
}

describe("blocking values", () => {
  it.each([
    ["target", { pressure: 16 }, "Runs as 0 bar"],
    ["target", { pressure: -0.1 }, "Runs as 15.9375 bar"],
    ["target", { flow: 16, pump: "flow" }, "Runs as 0 mL/s"],
    ["temperature", { temperature: 130 }, "Runs as 2 °C"],
    ["temperature", { temperature: -1 }, "Runs as 127.5 °C"],
    ["volume", { volume: 1024 }, "Runs as Off"],
    ["seconds", { seconds: -1 }, "Runs as 119 s"],
    ["cap", { limiter: { range: 0.6, value: 16 } }, "Runs as 0 mL/s"],
    ["range", { limiter: { range: 16, value: 3 } }, "Runs as 0 mL/s"],
    ["exit", { exit: { condition: "over", type: "flow", value: 16 } }, "Runs as 0 mL/s"],
  ] as const)("flag %s %j with what would run", (field, patch, note) => {
    expect(flagStepField({ ...step, ...patch }, field)).toEqual({ level: "blocking", note });
  });

  it("start exactly at the wrap points", () => {
    expect(flagStepField({ ...step, pressure: 15.96 }, "target")?.level).toBe("warning");
    expect(flagStepField({ ...step, pressure: 15.97 }, "target")?.level).toBe("blocking");
    expect(flagStepField({ ...step, pressure: -0.09 }, "target")?.level).toBe("warning");
    expect(flagStepField({ ...step, pressure: -0.094 }, "target")?.level).toBe("blocking");
    expect(flagStepField({ ...step, temperature: 127.5 }, "temperature")?.level).toBe("warning");
    expect(flagStepField({ ...step, temperature: 127.75 }, "temperature")?.level).toBe("blocking");
    expect(flagStepField({ ...step, volume: 1023 }, "volume")).toBeNull();
    expect(flagStepField({ ...step, seconds: -0.01 }, "seconds")?.level).toBe("blocking");
  });

  it("ignore a limiter's range while the limiter is off", () => {
    expect(flagStepField({ ...step, limiter: { range: 16, value: 0 } }, "range")).toBeNull();
  });

  it("give the Step a red dot", () => {
    expect(getStepFlagLevel({ ...step, pressure: 13, temperature: 130 })).toBe("blocking");
  });

  it("block Save with the reason, naming the Step", () => {
    expect(findBlockingProblem(profile({ steps: [step, { ...step, pressure: 16 }] }))).toBe(
      "Pour's target pressure runs as 0 bar",
    );
    expect(
      findBlockingProblem(profile({ steps: [step, { ...step, name: "", volume: 1500 }] })),
    ).toBe("Step 2's max volume runs as 476 mL");
    expect(findBlockingProblem(profile())).toBeNull();
  });

  it("block more than 20 Steps", () => {
    const steps = Array.from({ length: 21 }, () => step);

    expect(findBlockingProblem(profile({ steps }))).toBe("a profile holds at most 20 Steps");
    expect(getProfileFlagLevel(profile({ steps }))).toBe("blocking");
    expect(findBlockingProblem(profile({ steps: steps.slice(1) }))).toBeNull();
  });
});

describe("warnings", () => {
  it.each([
    ["target", { pressure: 13 }, "Over 12 bar"],
    ["target", { flow: 15.95, pump: "flow" }, "Over 15.9 mL/s"],
    ["temperature", { temperature: 108 }, "Over 105 °C"],
    ["weight", { weight: 1200 }, "Over 1000 g"],
    ["seconds", { seconds: 130 }, "Over 127 s"],
    ["cap", { limiter: { range: 0.6, value: 0.05 } }, "Under 0.1 mL/s"],
  ] as const)("note %s %j outside the editor's range", (field, patch, note) => {
    expect(flagStepField({ ...step, ...patch }, field)).toEqual({ level: "warning", note });
  });

  it("say what an exit of 0 does", () => {
    const over = { ...step, exit: { condition: "over", type: "pressure", value: 0 } };
    const under = { ...step, exit: { condition: "under", type: "flow", value: 0 } };

    expect(flagStepField(over, "exit")).toEqual({ level: "warning", note: "Fires at once" });
    expect(flagStepField(under, "exit")).toEqual({ level: "warning", note: "Never fires" });
    expect(getStepFlagLevel(under)).toBe("warning");
  });

  it("allow saving", () => {
    expect(findBlockingProblem(profile({ steps: [{ ...step, pressure: 13 }] }))).toBeNull();
  });

  it("stay quiet for values in range, and for Off", () => {
    expect(getStepFlagLevel(step)).toBeNull();
    expect(flagStepField({ ...step, weight: 0 }, "weight")).toBeNull();
  });

  it("note a preinfusion boundary past the last Step", () => {
    expect(listProfileFlags(profile({ target_volume_count_start: 2 }))).toEqual([
      { flag: { level: "warning", note: "Preinfusion ends past the last Step" }, key: "boundary" },
    ]);
    expect(listProfileFlags(profile({ target_volume_count_start: 1 }))).toEqual([]);
    expect(listProfileFlags(profile({ target_volume_count_start: -1 }))[0]?.flag.note).toBe(
      "Preinfusion boundary is below 0",
    );
  });

  it("note a tank preheat or stop at volume outside its range", () => {
    expect(listProfileFlags(profile({ tank_temperature: 60, target_volume: 2500 }))).toEqual([
      { flag: { level: "warning", note: "Over 45 °C" }, key: "tank_temperature" },
      { flag: { level: "warning", note: "Over 2000 mL" }, key: "target_volume" },
    ]);
    expect(getProfileFlagLevel(profile({ tank_temperature: 60 }))).toBe("warning");
  });
});
