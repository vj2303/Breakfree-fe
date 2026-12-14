/**
 * Where each figure in the competency table came from, and who produced it.
 *
 * The table shows one averaged number per competency, which tells you nothing
 * about whether it came off an uploaded sheet or out of an assessor's BARS
 * rating. These shapes carry that provenance alongside the number so the row
 * can be opened and read back to its source.
 */

/** How the pre/post pair for one participant was arrived at. */
export type PrePostSource = 'uploaded' | 'inferred' | null;

export interface TraceAssessorEntry {
  assessorName: string;
  /** DRAFT / SUBMITTED / FINALIZED / NOT_STARTED. */
  status: string;
  submittedAt: string | null;
  /** This assessor's own average for the competency, across what they scored. */
  score: number | null;
  /** Development centres: their average over the Pre activities; `score` is then Post. */
  preScore?: number | null;
}

/** Whether this assessor marked the competency, in either half. */
export const hasMarked = (entry: TraceAssessorEntry): boolean =>
  entry.score !== null || (entry.preScore ?? null) !== null;

export interface TraceParticipantEntry {
  participantName: string;
  /** Observed behaviour — the mean of the assessors' BARS ratings. */
  application: number | null;
  /** Knowledge — from the uploaded SJT / readiness sheet. */
  readiness: number | null;
  /** Development centres (BREAK-57): the Pre figures, shown before the Post ones above. */
  preApplication?: number | null;
  preReadiness?: number | null;
  prePostSource: PrePostSource;
  assessors: TraceAssessorEntry[];
}

export interface CompetencyTrace {
  competencyId: string;
  participants: TraceParticipantEntry[];
}

/** A score of 0 on a 1–5 scale means "nothing recorded", not "scored zero". */
export const scoreOrNull = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null;

/** How many participants in a trace carry each kind of evidence. */
export function summariseTrace(trace: CompetencyTrace | undefined) {
  const participants = trace?.participants ?? [];
  const assessorNames = new Set<string>();
  participants.forEach((entry) =>
    entry.assessors.forEach((assessor) => {
      if (hasMarked(assessor)) assessorNames.add(assessor.assessorName);
    })
  );

  return {
    participantCount: participants.length,
    // A development centre's Pre figure counts as much as its Post one.
    withApplication: participants.filter(
      (entry) => entry.application !== null || (entry.preApplication ?? null) !== null
    ).length,
    withReadiness: participants.filter(
      (entry) => entry.readiness !== null || (entry.preReadiness ?? null) !== null
    ).length,
    uploadedPrePost: participants.filter((entry) => entry.prePostSource === 'uploaded').length,
    inferredPrePost: participants.filter((entry) => entry.prePostSource === 'inferred').length,
    assessorNames: Array.from(assessorNames).sort(),
  };
}
