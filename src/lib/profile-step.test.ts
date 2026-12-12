import { describe, expect, it } from "vitest";

import {
  formatStepCaption,
  formatStepGoal,
  getStepName,
  isStepFieldShown,
  readStepValue,
  stepFieldSpec,
  writeStepValue,
} from "./profile-step";

const pressureStep = {
  exit: null,
  limiter: null,
  name: "Pour",
  pressure: 8.5,
  pump: "pressure",
  seconds: 6,
  temperature: 93,
  transition: "smooth",
};
const flowStep = {
  exit: { condition: "over", type: "pressure", value: 3 },
  flow: 4,
  limiter: { range: 0.6, value: 9 },
  name: "Fill",
  pump: "flow",
  seconds: 25,
  temperature: 92,
  volume: 100,
  weight: 4,
};
const pressure = stepFieldSpec(pressureStep, "target");
const flow = stepFieldSpec(flowStep, "target");

describe("Step fields", () => {
  it("bind the target to the Step's pump mode", () => {
    expect(pressure).toMatchObject({ label: "Target pressure", max: 12, unit: "bar" });
    expect(flow).toMatchObject({ label: "Target flow", max: 15.9, unit: "mL/s" });
    expect(readStepValue(flowStep, "target")).toBe(4);
    expect(writeStepValue(flowStep, "target", 4.5)).toEqual({ ...flowStep, flow: 4.5 });
  });

  it("read a pressure Step when the pump mode is missing", () => {
    expect(readStepValue({ flow: 2, pressure: 6 }, "target")).toBe(6);
  });

  it("show a blank name as Step N without writing it", () => {
    expect(getStepName({ name: "  " }, 2)).toBe("Step 3");
    expect(getStepName({}, 0)).toBe("Step 1");
    expect(getStepName(flowStep, 0)).toBe("Fill");
  });

  it("put the goal in short for the Step list", () => {
    expect(formatStepGoal(flowStep)).toBe("F 4.0 mL/s");
    expect(formatStepGoal(pressureStep)).toBe("P 8.5 bar");
  });

  it("caption the goal and how the Step ends for the chart", () => {
    expect(formatStepCaption(flowStep)).toBe("F4 P>3");
    expect(formatStepCaption(pressureStep)).toBe("P8.5 6s");
    expect(
      formatStepCaption({ ...flowStep, exit: { condition: "under", type: "flow", value: 1.25 } }),
    ).toBe("F4 F<1.25");
  });
});

describe("every Step field", () => {
  it("reads each value from where the Bridge stores it", () => {
    expect(readStepValue(flowStep, "cap")).toBe(9);
    expect(readStepValue(flowStep, "range")).toBe(0.6);
    expect(readStepValue(flowStep, "exit")).toBe(3);
    expect(readStepValue(flowStep, "seconds")).toBe(25);
    expect(readStepValue(flowStep, "volume")).toBe(100);
    expect(readStepValue(flowStep, "weight")).toBe(4);
    expect(readStepValue(pressureStep, "weight")).toBe(0);
  });

  it("caps the axis the Step doesn't control", () => {
    expect(stepFieldSpec(pressureStep, "cap")).toMatchObject({ label: "Max flow", max: 15.9 });
    expect(stepFieldSpec(flowStep, "cap")).toMatchObject({ label: "Max pressure", max: 12 });
    expect(stepFieldSpec(flowStep, "range")).toMatchObject({ min: 0.1, unit: "bar" });
    expect(stepFieldSpec(flowStep, "exit")).toMatchObject({ label: "Exit pressure", min: 0.1 });
  });

  it("shows the cap, range, and exit value only while they're on", () => {
    expect(isStepFieldShown(pressureStep, "cap")).toBe(false);
    expect(isStepFieldShown(pressureStep, "exit")).toBe(false);
    expect(isStepFieldShown(flowStep, "range")).toBe(true);
    expect(isStepFieldShown(flowStep, "exit")).toBe(true);
    expect(isStepFieldShown({ ...flowStep, limiter: { range: 0.6, value: 0 } }, "cap")).toBe(false);
    expect(isStepFieldShown(pressureStep, "weight")).toBe(true);
  });

  it("writes a nested value into its limiter or exit, and nothing while they're off", () => {
    expect(writeStepValue(flowStep, "cap", 8).limiter).toEqual({ range: 0.6, value: 8 });
    expect(writeStepValue(flowStep, "range", 1).limiter).toEqual({ range: 1, value: 9 });
    expect(writeStepValue(flowStep, "exit", 2.5).exit).toEqual({
      condition: "over",
      type: "pressure",
      value: 2.5,
    });
    expect(writeStepValue(pressureStep, "exit", 2)).toBe(pressureStep);
  });
});
