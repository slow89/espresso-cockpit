import { describe, expect, it } from "vitest";

import {
  formatFieldValue,
  formatMachineHint,
  formatStepCaption,
  formatStepGoal,
  getMachineValue,
  getStepName,
  listRulerTicks,
  nudgeByCoarseStep,
  offsetOnGrid,
  readStepValue,
  stepFieldSpec,
  temperatureSpec,
  writeStepValue,
} from "./profile-fields";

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
  name: "Fill",
  pump: "flow",
  seconds: 25,
  temperature: 92,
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

describe("grid rounding", () => {
  it("stores a ruler edit at its grid step with no float noise", () => {
    expect(offsetOnGrid(pressure, 9, 1)).toBe(9.1);
    expect(offsetOnGrid(pressure, 0.2, 1)).toBe(0.3);
    expect(offsetOnGrid(pressure, 0.7, 3)).toBe(1);
    expect(offsetOnGrid(pressure, 8.5, -6)).toBe(7.9);
    expect(offsetOnGrid(temperatureSpec, 93, 3)).toBe(94.5);
  });

  it("leaves the value untouched until it moves a whole tick", () => {
    expect(offsetOnGrid(pressure, 9.125, 0)).toBe(9.125);
  });

  it("snaps an off-grid value to the neighbouring grid value in the direction of travel", () => {
    expect(offsetOnGrid(temperatureSpec, 92.3, 1)).toBe(92.5);
    expect(offsetOnGrid(temperatureSpec, 92.3, -1)).toBe(92);
    expect(offsetOnGrid(pressure, 9.125, 1)).toBe(9.2);
    expect(offsetOnGrid(pressure, 9.125, -2)).toBe(9);
  });

  it("clamps at the field's limits", () => {
    expect(offsetOnGrid(pressure, 11.8, 5)).toBe(12);
    expect(offsetOnGrid(pressure, 0.2, -5)).toBe(0);
    expect(offsetOnGrid(flow, 15.5, 9)).toBe(15.9);
    expect(offsetOnGrid(temperatureSpec, 104, 10)).toBe(105);
  });

  it("brings a stored value from outside the range back in once the ruler moves it", () => {
    expect(offsetOnGrid(pressure, 13, -1)).toBe(12);
    expect(offsetOnGrid(temperatureSpec, 108, -1)).toBe(105);
  });

  it("moves the ruler's ends by the coarse step", () => {
    expect(nudgeByCoarseStep(pressure, 9.1, 1)).toBe(9.6);
    expect(nudgeByCoarseStep(pressure, 9.1, -1)).toBe(8.6);
    expect(nudgeByCoarseStep(temperatureSpec, 92.3, 1)).toBe(93);
    expect(nudgeByCoarseStep(pressure, 11.8, 1)).toBe(12);
  });
});

describe("display", () => {
  it("uses the field's precision for grid values", () => {
    expect(formatFieldValue(pressure, 9)).toBe("9.0");
    expect(formatFieldValue(pressure, 9.1)).toBe("9.1");
    expect(formatFieldValue(temperatureSpec, 92.5)).toBe("92.5");
  });

  it("shows a stored value's real decimals, up to 3", () => {
    expect(formatFieldValue(pressure, 9.125)).toBe("9.125");
    expect(formatFieldValue(temperatureSpec, 92.25)).toBe("92.25");
    expect(formatFieldValue(flow, 0.0625)).toBe("0.063");
    expect(formatFieldValue(flow, 2.123456)).toBe("2.123");
  });

  it("shows the zero label where 0 means off", () => {
    expect(formatFieldValue({ ...pressure, zeroLabel: "Off" }, 0)).toBe("Off");
  });
});

describe("machine hints", () => {
  it("say what the DE1 would run when it differs from what's shown", () => {
    expect(getMachineValue(pressure, 9.1)).toBe(9.125);
    expect(formatMachineHint(9.125)).toBe("machine 9.125");
    expect(getMachineValue(temperatureSpec, 92.3)).toBe(92.5);
    expect(getMachineValue(flow, 0.05)).toBe(0.0625);
    expect(getMachineValue(flow, 0.03)).toBe(0);
  });

  it("round sixteenths and halves half up", () => {
    expect(getMachineValue(pressure, 1 / 32)).toBe(0.0625);
    expect(getMachineValue(temperatureSpec, 92.25)).toBe(92.5);
  });

  it("stay quiet when the machine runs the value as shown", () => {
    expect(getMachineValue(pressure, 9)).toBeNull();
    expect(getMachineValue(pressure, 9.125)).toBeNull();
    expect(getMachineValue(pressure, 8.5)).toBeNull();
    expect(getMachineValue(temperatureSpec, 93.5)).toBeNull();
    expect(getMachineValue({ ...pressure, encode: undefined }, 9.1)).toBeNull();
  });
});

describe("ruler ticks", () => {
  it("label nice multiples of the coarse step at least 70px apart, dropping the .0", () => {
    const pressureLabels = listRulerTicks(pressure, 9, 10).flatMap((tick) => tick.label ?? []);
    const temperatureLabels = listRulerTicks(temperatureSpec, 93, 20).flatMap(
      (tick) => tick.label ?? [],
    );

    expect(pressureLabels).toEqual(["8", "8.5", "9", "9.5", "10"]);
    expect(temperatureLabels).toEqual(["85", "90", "95", "100"]);
  });

  it("tier ticks: tall for labels, medium for coarse steps, short for fine steps", () => {
    const tiers = listRulerTicks(temperatureSpec, 95, 4).map((tick) => [tick.value, tick.tier]);

    expect(tiers).toEqual([
      [93, "coarse"],
      [93.5, "fine"],
      [94, "coarse"],
      [94.5, "fine"],
      [95, "label"],
      [95.5, "fine"],
      [96, "coarse"],
      [96.5, "fine"],
      [97, "coarse"],
    ]);
  });

  it("place one tick every 14px, with an off-grid value between ticks", () => {
    expect(listRulerTicks(pressure, 9, 1).map((tick) => tick.offsetPx)).toEqual([-14, 0, 14]);
    expect(listRulerTicks(pressure, 9.125, 0)[0]).toMatchObject({ offsetPx: -3.5, value: 9.1 });
  });

  it("mark ticks past the limits as out of range", () => {
    const ticks = listRulerTicks(pressure, 0.1, 2);

    expect(ticks.map((tick) => [tick.value, tick.inRange])).toEqual([
      [-0.1, false],
      [0, true],
      [0.1, true],
      [0.2, true],
      [0.3, true],
    ]);
  });
});
