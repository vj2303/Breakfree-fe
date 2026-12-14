/**
 * Rules for a centre's activities while it is being set up (BREAK-57).
 */

/**
 * Adds an activity's column to the competency grid (rows = competencies,
 * columns = activities) with the same ticks as `copyOf`. The grid can be
 * narrower than the activity list, because an activity gets its column only
 * when the matrix step opens, so it is widened first: without that the new
 * column would land on the activity added before it.
 */
export function appendCopiedColumn(matrix: boolean[][], activityCount: number, copyOf: number): boolean[][] {
  return matrix.map((row) => [
    ...Array.from({ length: activityCount }, (_, i) => row[i] ?? false),
    row[copyOf] ?? false,
  ]);
}

/** Drops an activity's column, so the ticks of those after it stay with them. */
export function removeColumn(matrix: boolean[][], index: number): boolean[][] {
  return matrix.map((row) => row.filter((_, i) => i !== index));
}

/**
 * Exercises tagged both Pre and Post. Scores are filed by exercise, so the two
 * halves would share every mark; the Post one has to be a copy.
 */
export function exercisesInBothPhases(
  activities: Array<{ activityContent?: string; phase?: 'PRE' | 'POST' }>
): Set<string> {
  const firstPhase = new Map<string, string>();
  const clashes = new Set<string>();
  activities.forEach(({ activityContent, phase }) => {
    if (!activityContent) return;
    const tag = phase ?? 'PRE';
    const seen = firstPhase.get(activityContent);
    if (seen === undefined) firstPhase.set(activityContent, tag);
    else if (seen !== tag) clashes.add(activityContent);
  });
  return clashes;
}
