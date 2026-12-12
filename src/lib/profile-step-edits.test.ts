import { describe, expect, it } from "vitest";

import type { ProfileStep } from "./profile-step";
import { applyStepEdit, type StepEdit, type StepMemory } from "./profile-step-edits";

const rise = {
  exit: null,
  limiter: { range: 0.6, value: 3.5 },
  name: "Rise",
  pressure: 8.5,
  pump: "pressure",
  seconds: 6,
  temperature: 93,
  transition: "smooth",
  volume: 0,
  weight: null,
};
const fill = {
  exit: { condition: "over", type: "pressure", value: 3 },
  flow: 4,
  limiter: { range: 0.6, value: 9 },
  name: "Fill",
  pump: "flow",
  seconds: 12,
  temperature: 92,
};

/** Applies edits in turn, as the operator would, against the loaded `base`. */
function run(base: ProfileStep, edits: StepEdit[], memory: StepMemory = {}) {
  return edits.reduce((state, edit) => applyStepEdit(state.step, base, state.memory, edit), {
    memory,
    step: base,
  });
}

describe("switching pump mode", () => {
  it("starts a mode not yet used at 9.0 bar or 2.0 mL/s, with the cap Off", () => {
    expect(run(rise, [{ kind: "pump", pump: "flow" }]).step).toEqual({
      ...rise,
      flow: 2,
      limiter: null,
      pressure: undefined,
      pump: "flow",
    });
    expect(run(fill, [{ kind: "pump", pump: "pressure" }]).step).toMatchObject({
      limiter: null,
      pressure: 9,
      pump: "pressure",
    });
  });

  it("drops the other mode's target rather than keeping it on the Step", () => {
    expect(run(rise, [{ kind: "pump", pump: "flow" }]).step).not.toHaveProperty("pressure");
  });

  it("never carries a cap over to the other axis", () => {
    const { step } = run(fill, [{ kind: "pump", pump: "pressure" }]);

    expect(step.limiter).toBeNull();
  });

  it("restores the original pair exactly on switching back", () => {
    const { step } = run(rise, [
      { kind: "pump", pump: "flow" },
      { field: "target", kind: "value", value: 3 },
      { kind: "pump", pump: "pressure" },
    ]);

    expect(step).toEqual(rise);
  });

  it("keeps one pair per mode, each with its own cap", () => {
    const { step } = run(rise, [
      { kind: "pump", pump: "flow" },
      { field: "target", kind: "value", value: 3 },
      { kind: "limiter", on: true },
      { field: "cap", kind: "value", value: 6 },
      { kind: "pump", pump: "pressure" },
      { kind: "pump", pump: "flow" },
    ]);

    expect(step).toMatchObject({ flow: 3, limiter: { range: 0.6, value: 6 }, pump: "flow" });
  });

  it("leaves the exit and every other field alone", () => {
    const { step } = run(fill, [{ kind: "pump", pump: "pressure" }]);

    expect(step).toMatchObject({ exit: fill.exit, seconds: 12, temperature: 92 });
  });
});

describe("the limiter", () => {
  it("saves Off as null", () => {
    expect(run(rise, [{ kind: "limiter", on: false }]).step.limiter).toBeNull();
  });

  it("returns to its exact stored form when it was off as loaded", () => {
    const zeroed = { ...rise, limiter: { range: 0.6, value: 0 } };
    const { limiter: _limiter, ...missing } = rise;
    const toggle: StepEdit[] = [
      { kind: "limiter", on: true },
      { kind: "limiter", on: false },
    ];

    expect(run(zeroed, toggle).step).toEqual(zeroed);
    expect(run(missing, toggle).step).toEqual(missing);
    expect(run(missing, toggle).step).not.toHaveProperty("limiter");
  });

  it("starts at the lowest cap with a 0.6 range when nothing is remembered", () => {
    const off = { ...rise, limiter: null };

    expect(run(off, [{ kind: "limiter", on: true }]).step.limiter).toEqual({
      range: 0.6,
      value: 0.1,
    });
  });

  it("brings back the last cap when turned on again", () => {
    const { memory, step } = run(rise, [
      { field: "cap", kind: "value", value: 5 },
      { kind: "limiter", on: false },
      { kind: "limiter", on: true },
    ]);

    expect(step.limiter).toEqual({ range: 0.6, value: 5 });
    expect(memory.caps?.pressure).toEqual({ range: 0.6, value: 5 });
  });
});

describe("the exit", () => {
  it("omits exit when Off, never writing 0", () => {
    const { step } = run(fill, [{ kind: "exit", type: null }]);

    expect(step).not.toHaveProperty("exit");
  });

  it("returns to its exact stored form when it was off as loaded", () => {
    const toggle: StepEdit[] = [
      { kind: "exit", type: "flow" },
      { kind: "exit", type: null },
    ];

    expect(run(rise, toggle).step).toEqual(rise);
    expect(run(rise, toggle).step).toHaveProperty("exit", null);
  });

  it("starts a new exit one step above 0", () => {
    expect(run(rise, [{ kind: "exit", type: "flow" }]).step.exit).toEqual({
      condition: "over",
      type: "flow",
      value: 0.1,
    });
  });

  it("brings back the last value after Off, and per type when switching", () => {
    const off = run(fill, [
      { condition: "under", kind: "exit-condition" },
      { kind: "exit", type: null },
      { kind: "exit", type: "pressure" },
    ]);

    expect(off.step.exit).toEqual({ condition: "under", type: "pressure", value: 3 });

    const switched = run(fill, [
      { kind: "exit", type: "flow" },
      { field: "exit", kind: "value", value: 1.5 },
      { kind: "exit", type: "pressure" },
    ]);

    expect(switched.step.exit).toEqual(fill.exit);
    expect(switched.memory.exits?.flow).toEqual({ condition: "over", value: 1.5 });
  });

  it("brings back a stored 0 exactly, so undoing leaves no change", () => {
    const zero = { ...fill, exit: { condition: "under", type: "flow", value: 0 } };

    expect(
      run(zero, [
        { kind: "exit", type: null },
        { kind: "exit", type: "flow" },
      ]).step,
    ).toEqual(zero);
  });
});

describe("ruler edits", () => {
  it("save weight Off as null", () => {
    const weighed = { ...fill, weight: 36 };

    expect(run(weighed, [{ field: "weight", kind: "value", value: 0 }]).step.weight).toBeNull();
  });

  it("restore the stored form when a value moves back, even one that wasn't there", () => {
    const { weight: _weight, ...unweighed } = rise;
    const { step } = run(unweighed, [
      { field: "weight", kind: "value", value: 2 },
      { field: "weight", kind: "value", value: 0 },
    ]);

    expect(step).toEqual(unweighed);
  });

  it("restore a stored off-grid value when moved back to it", () => {
    const offGrid = { ...rise, temperature: 92.3 };

    expect(
      run(offGrid, [
        { field: "temperature", kind: "value", value: 92.5 },
        { field: "temperature", kind: "value", value: 92.3 },
      ]).step,
    ).toEqual(offGrid);
  });

  it("change only the value moved", () => {
    expect(run(rise, [{ field: "seconds", kind: "value", value: 7 }]).step).toEqual({
      ...rise,
      seconds: 7,
    });
  });
});

describe("sensor and transition", () => {
  it("write the choice, and restore a missing key when chosen back", () => {
    const { sensor: _sensor, transition: _transition, ...bare } = { ...rise, sensor: "coffee" };
    const water = run(bare, [{ kind: "sensor", sensor: "water" }]);

    expect(water.step.sensor).toBe("water");
    expect(
      run(bare, [
        { kind: "sensor", sensor: "water" },
        { kind: "sensor", sensor: "coffee" },
      ]).step,
    ).toEqual(bare);
    expect(run(bare, [{ kind: "transition", transition: "smooth" }]).step.transition).toBe(
      "smooth",
    );
  });
});
