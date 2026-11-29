/** Parses the job output; null when it is not the list the agent sends (shown as unknown). */
export function parsePackages(output: string | null): Array<{ packageName: string; versionCode: string | null }> | null {
  if (!output) return null;
  try {
    const parsed: unknown = JSON.parse(output);
    return Array.isArray(parsed) ? (parsed as Array<{ packageName: string; versionCode: string | null }>) : null;
  } catch {
    return null;
  }
}
