/** Which tours this browser has finished or skipped (a per-viewer convenience). */
const SEEN_KEY = 'mh_tours_seen';

export function markTourSeen(id: string): void {
  try {
    const seen = new Set<string>(JSON.parse(localStorage.getItem(SEEN_KEY) ?? '[]') as string[]);
    seen.add(id);
    localStorage.setItem(SEEN_KEY, JSON.stringify([...seen]));
  } catch {
    // Not remembered; the tour may offer itself again.
  }
}

export function tourSeen(id: string): boolean {
  try {
    return (JSON.parse(localStorage.getItem(SEEN_KEY) ?? '[]') as string[]).includes(id);
  } catch {
    return false;
  }
}
