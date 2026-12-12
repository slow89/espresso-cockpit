import { describe, expect, it } from "vitest";

import {
  axisSpec,
  fineStepAt,
  formatFieldValue,
  formatMachineHint,
  getMachineValue,
  listRulerTicks,
  nudgeByCoarseStep,
  offsetOnGrid,
  secondsSpec,
  stopAtVolumeSpec,
  tankPreheatSpec,
  temperatureSpec,
  volumeSpec,
  weightSpec,
  type FieldSpec,
} from "./profile-fields";

/** Where dragging far enough each way lands: the field's two limits. */
function limitsOf(spec: FieldSpec, from: number) {
  return [offsetOnGrid(spec, from, -100_000), offsetOnGrid(spec, from, 100_000)];
}

const pressure = axisSpec("pressure", "Target pressure");
const flow = axisSpec("flow", "Target flow");
const pressureExit = axisSpec("pressure", "Exit pressure", 0.1);
const flowCap = axisSpec("flow", "Max flow", 0.1);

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

describe("limits", () => {
  it.each([
    ["target pressure", pressure, 9, [0, 12]],
    ["target flow", flow, 2, [0, 15.9]],
    ["temperature", temperatureSpec, 93, [0, 105]],
    ["max time", secondsSpec, 30, [0, 127]],
    ["max volume", volumeSpec, 100, [0, 1023]],
    ["weight", weightSpec, 36, [0, 1000]],
    ["exit value", pressureExit, 3, [0.1, 12]],
    ["cap value", flowCap, 3, [0.1, 15.9]],
    ["tank preheat", tankPreheatSpec, 20, [0, 45]],
    ["stop at volume", stopAtVolumeSpec, 200, [0, 2000]],
  ] as const)("clamp %s to its range", (_name, spec, from, limits) => {
    expect(limitsOf(spec, from)).toEqual(limits);
  });

  it.each([
    ["target pressure", pressure, 9, 9.1, 9.5],
    ["target flow", flow, 2, 2.1, 2.5],
    ["temperature", temperatureSpec, 93, 93.5, 94],
    ["max volume", volumeSpec, 100, 101, 110],
    ["weight", weightSpec, 36, 36.1, 37],
    ["exit value", pressureExit, 3, 3.1, 3.5],
    ["tank preheat", tankPreheatSpec, 20, 21, 21],
    ["stop at volume", stopAtVolumeSpec, 200, 201, 210],
  ] as const)("move %s by its fine and coarse steps", (_name, spec, from, fine, coarse) => {
    expect(offsetOnGrid(spec, from, 1)).toBe(fine);
    expect(nudgeByCoarseStep(spec, from, 1)).toBe(coarse);
  });

  it("move max time in tenths below 12.75 s and whole seconds above", () => {
    expect(offsetOnGrid(secondsSpec, 5, 1)).toBe(5.1);
    expect(offsetOnGrid(secondsSpec, 12.6, 1)).toBe(12.7);
    expect(offsetOnGrid(secondsSpec, 12.7, 1)).toBe(13);
    expect(offsetOnGrid(secondsSpec, 13, 1)).toBe(14);
    expect(offsetOnGrid(secondsSpec, 13, -1)).toBe(12.7);
    expect(offsetOnGrid(secondsSpec, 13, -2)).toBe(12.6);
    expect(nudgeByCoarseStep(secondsSpec, 5, 1)).toBe(6);
    expect(nudgeByCoarseStep(secondsSpec, 12.5, 1)).toBe(13);
    expect(nudgeByCoarseStep(secondsSpec, 30, -1)).toBe(29);
    expect(fineStepAt(secondsSpec, 5)).toBe(0.1);
    expect(fineStepAt(secondsSpec, 30)).toBe(1);
  });

  it("start an exit, cap, or range one step above 0, so the ruler can't make 0", () => {
    expect(offsetOnGrid(pressureExit, 0.1, -1)).toBe(0.1);
    expect(nudgeByCoarseStep(pressureExit, 0.4, -1)).toBe(0.1);
    // A stored 0 snaps into range on the first tick, whichever way the ruler moves.
    expect(offsetOnGrid(pressureExit, 0, -1)).toBe(0.1);
    expect(offsetOnGrid(pressureExit, 0, 1)).toBe(0.1);
    expect(offsetOnGrid(pressureExit, 0, 2)).toBe(0.2);
  });

  it("snap a stored value past the limit to the limit on the first tick, then move from there", () => {
    expect(offsetOnGrid(pressure, 16, -1)).toBe(12);
    expect(offsetOnGrid(pressure, 16, -2)).toBe(11.9);
    expect(offsetOnGrid(pressure, 16, 1)).toBe(12);
    expect(offsetOnGrid(secondsSpec, 130, -1)).toBe(127);
    expect(offsetOnGrid(temperatureSpec, -1, 1)).toBe(0);
    expect(nudgeByCoarseStep(pressure, 16, -1)).toBe(12);
  });

  it("show Instant and Off at 0", () => {
    expect(formatFieldValue(secondsSpec, 0)).toBe("Instant");
    expect(formatFieldValue(volumeSpec, 0)).toBe("Off");
    expect(formatFieldValue(weightSpec, 0)).toBe("Off");
    expect(formatFieldValue(tankPreheatSpec, 0)).toBe("Off");
    expect(formatFieldValue(stopAtVolumeSpec, 0)).toBe("Off");
  });

  it("show max time to 0.1 s below 12.75 s and whole seconds above, unless stored finer", () => {
    expect(formatFieldValue(secondsSpec, 5)).toBe("5.0");
    expect(formatFieldValue(secondsSpec, 30)).toBe("30");
    expect(formatFieldValue(secondsSpec, 25.5)).toBe("25.5");
  });
});

describe("what the DE1 runs", () => {
  it("wraps pressure and flow from 15.97 up and from -0.094 down, as the Bridge encodes them", () => {
    expect(pressure.wraps?.(15.96)).toBe(false);
    expect(pressure.wraps?.(15.97)).toBe(true);
    expect(pressure.encode?.(16)).toBe(0);
    expect(pressure.encode?.(17)).toBe(1);
    expect(pressure.wraps?.(-0.09)).toBe(false);
    expect(pressure.wraps?.(-0.094)).toBe(true);
    expect(pressure.encode?.(-0.1)).toBe(15.9375);
    expect(flow.wraps?.(13)).toBe(false);
  });

  it("wraps temperatures from 127.75 up, and any negative one", () => {
    expect(temperatureSpec.wraps?.(127.5)).toBe(false);
    expect(temperatureSpec.wraps?.(127.75)).toBe(true);
    expect(temperatureSpec.encode?.(130)).toBe(2);
    expect(temperatureSpec.wraps?.(-0.1)).toBe(true);
    expect(temperatureSpec.encode?.(-1)).toBe(127.5);
    expect(temperatureSpec.wraps?.(108)).toBe(false);
  });

  it("wraps volumes from 1024 up, which runs as no limit", () => {
    expect(volumeSpec.wraps?.(1023.9)).toBe(false);
    expect(volumeSpec.wraps?.(1024)).toBe(true);
    expect(volumeSpec.encode?.(1024)).toBe(0);
    expect(volumeSpec.encode?.(1500)).toBe(476);
    expect(volumeSpec.encode?.(36.9)).toBe(36);
  });

  it("clamps max time at 127 s, but wraps a negative one", () => {
    expect(secondsSpec.wraps?.(130)).toBe(false);
    expect(secondsSpec.encode?.(130)).toBe(127);
    expect(secondsSpec.encode?.(12.75)).toBe(13);
    expect(secondsSpec.encode?.(5.25)).toBe(5.3);
    expect(secondsSpec.wraps?.(-1)).toBe(true);
    expect(secondsSpec.encode?.(-1)).toBe(119);
  });

  it("can't wrap a weight, a tank preheat, or a stop at volume", () => {
    expect(weightSpec.wraps).toBeUndefined();
    expect(tankPreheatSpec.wraps).toBeUndefined();
    expect(stopAtVolumeSpec.wraps).toBeUndefined();
    expect(getMachineValue(tankPreheatSpec, 40.5)).toBe(41);
    expect(getMachineValue(weightSpec, 36.05)).toBeNull();
  });
});
