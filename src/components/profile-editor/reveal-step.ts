/** Scrolls a Step's row in the list and its column in the chart into view, where they're hidden. */
export function revealStep(stepKey: string) {
  for (const target of ["step-row", "step-column"]) {
    document
      .querySelector(`[data-${target}="${stepKey}"]`)
      ?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }
}
