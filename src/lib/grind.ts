export function parseGrind(text: string) {
  const input = text.trim().replace(",", ".");
  if (!input) return null;
  if (
    !/^(?:\d+\.?\d?|\.\d)$/.test(input) ||
    !Number.isSafeInteger(Math.round(Number(input) * 10))
  ) {
    return undefined;
  }
  return Number(input).toFixed(1);
}

export function grindLabel(value?: string | null) {
  return parseGrind(value ?? "") ?? (value?.trim() || "Unknown");
}
