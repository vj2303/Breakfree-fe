/**
 * Which activities on an assessor's record are submitted.
 *
 * One record covers all of a participant's activities in a centre, so its own
 * status cannot say it: a submitted record can hold a draft of another activity.
 */

export interface SubmissionRecordLike {
  status?: string | null;
  /** `{ activityId: 'SUBMITTED' | 'DRAFT' }`. */
  activityStatuses?: unknown;
  activityCompetencyScores?: unknown;
  activitySelectedScoreKeys?: unknown;
}

const asRecord = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};

/** False on records saved before activities were submitted one by one. */
const tracksActivities = (score: SubmissionRecordLike | null | undefined): boolean =>
  Object.keys(asRecord(score?.activityStatuses)).length > 0;

/**
 * With no statuses, one Submit covered every activity, so the record's own
 * status stands for them all. The same goes for a server that does not send them.
 */
export function isActivitySubmitted(
  score: SubmissionRecordLike | null | undefined,
  activityId: string
): boolean {
  if (tracksActivities(score)) return asRecord(score?.activityStatuses)[activityId] === 'SUBMITTED';
  return score?.status === 'SUBMITTED' || score?.status === 'FINALIZED';
}

/** A mark above zero, or a level picked. The page once saved zeros for unscored activities. */
const isScored = (score: SubmissionRecordLike, activityId: string): boolean =>
  [score.activityCompetencyScores, score.activitySelectedScoreKeys].some((byActivity) =>
    Object.values(asRecord(asRecord(byActivity)[activityId])).some((bySub) =>
      Object.values(asRecord(bySub)).some((value) =>
        typeof value === 'number' ? value > 0 : typeof value === 'string' && value !== ''
      )
    )
  );

/**
 * The statuses to send when one activity is submitted, or changed after that.
 *
 * The server adds these to the ones it has. On a record that has none, naming
 * one activity alone would take the others out of the reports, so the ones
 * already submitted are named too.
 */
export function statusesToSend(
  saved: SubmissionRecordLike | null | undefined,
  activityId: string
): Record<string, 'SUBMITTED'> {
  const alreadySubmitted =
    saved && !tracksActivities(saved)
      ? Object.keys(asRecord(saved.activityCompetencyScores)).filter(
          (id) => isActivitySubmitted(saved, id) && isScored(saved, id)
        )
      : [];
  return Object.fromEntries([...alreadySubmitted, activityId].map((id) => [id, 'SUBMITTED' as const]));
}
