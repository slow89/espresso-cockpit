export function profileEditingBlocker(version: string | null) {
  const match = version?.match(/^(\d+)\.(\d+)\.\d+/);
  if (!match || Number(match[1]) > 0 || Number(match[2]) >= 8) return null;

  return `Profile editing needs Bridge 0.8.0 or newer · this one runs ${match[0]}`;
}
