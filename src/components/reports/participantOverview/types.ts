/** Shared shapes for the admin-side Participant Overview. */

export interface OverviewParticipant {
  id: string;
  userCode: string;
  name: string;
  email: string;
  designation: string;
  contactNo?: string;
  managerName: string;
}

export interface OverviewAssessmentCenter {
  id: string;
  name: string;
  displayName?: string;
}

/** One row of the Assessment Completion Status table. */
export interface CompletionRow {
  activityId: string;
  name: string;
  description: string;
  activityType: string;
  /** Minutes, when the activity carries a duration. */
  durationMinutes: number | null;
  /** Assessors who have started or submitted a score for this activity. */
  assessors: string[];
  isSubmitted: boolean;
  completedAt: string | null;
}

/** A competency as shown in the key and the scoring table. */
export interface OverviewCompetency {
  id: string;
  /** "K1", "K2", … — parsed from the name when present, otherwise positional. */
  code: string;
  /** Name without the K-code prefix. */
  label: string;
  /** Full name as stored. */
  fullName: string;
  subCompetencyNames: string[];
}

export interface OverviewActivity {
  activityId: string;
  name: string;
  description: string;
  activityType: string;
  competencyIds: string[];
  /** Development centres: the half it runs in. Null where the centre has no halves. */
  phase?: 'PRE' | 'POST' | null;
}

export interface AssessorRecord {
  id: string;
  name: string;
  email: string;
  status: 'DRAFT' | 'SUBMITTED' | 'FINALIZED';
  /** activityId -> competencyId -> subCompetency -> score */
  activityCompetencyScores: Record<string, Record<string, Record<string, number>>>;
  /** activityId -> competencyId -> subCompetency -> scoreKey */
  activitySelectedScoreKeys: Record<string, Record<string, Record<string, string>>>;
  /** activityId -> competencyId -> subCompetency -> scoreKey -> comment */
  activitySubCompetencyComments: Record<
    string,
    Record<string, Record<string, Record<string, string>>>
  >;
  activityComments: Record<string, string>;
  overallComments: string;
}

/** One competency's point in the three progress charts. */
export interface ProgressPoint {
  code: string;
  competencyName: string;
  preReadiness: number | null;
  preApplication: number | null;
  postReadiness: number | null;
  postApplication: number | null;
  readinessDelta: number | null;
  applicationDelta: number | null;
  /** Where each figure came from, when the server says (BREAK-57). */
  sources?: Partial<Record<ProgressMeasure, ScoreSource>>;
}

export type ProgressMeasure = 'preReadiness' | 'preApplication' | 'postReadiness' | 'postApplication';

/** The origin of one score: the assessors' marking, the readiness upload, or the pre/post sheet. */
export type ScoreSource = 'assessor' | 'readiness-upload' | 'uploaded';

/**
 * How a centre's scores are laid out (BREAK-57): one score per competency, Pre
 * and Post in the same centre, or (LINKED) an older Post centre still compared
 * with the separate Pre centre it was linked to.
 */
export type CentreType = 'ASSESSMENT' | 'DEVELOPMENT' | 'LINKED';

/** A score where the pre/post sheet and the app disagree and nobody has chosen. */
export interface OpenConflict {
  competencyId: string;
  competencyName: string;
  /** "Pre - Application", "Readiness", … */
  column: string;
  uploaded: number;
  app: number;
  appSource: ScoreSource;
  /** The figure the screens show meanwhile. */
  shown: number;
}

/** A score an admin chose between the sheet and the app. */
export interface ChosenScore {
  competencyId: string;
  competencyName: string;
  column: string;
  use: 'uploaded' | 'app';
  uploaded: number;
  app: number;
  appSource: ScoreSource;
  byName: string | null;
  at?: string;
}

export const SCORE_SOURCE_LABEL: Record<ScoreSource, string> = {
  assessor: 'Assessor scores',
  'readiness-upload': 'Readiness upload',
  uploaded: 'Pre/post sheet',
};
