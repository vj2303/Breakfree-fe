import { SCORE_SOURCE_LABEL } from './types';
import type { AssessorRecord, CentreType, OverviewCompetency, ProgressMeasure, ProgressPoint, ScoreSource } from './types';

/** Sub-competencies with no rubric descriptors are scored 0–10. */
export const NUMERIC_SCORE_MAX = 10;

/** Competency names may be stored as "K3 - Boldly Innovate\t<description>". */
export function parseCompetencyName(
  fullName: string,
  index: number
): { code: string; label: string } {
  const title = (fullName || '').split('\t')[0].trim();
  const match = title.match(/^(K\s*\d+)\s*[-–:]?\s*(.*)$/i);
  if (match) {
    return {
      code: match[1].replace(/\s+/g, '').toUpperCase(),
      label: match[2].trim() || title,
    };
  }
  return { code: `K${index + 1}`, label: title };
}

export function shortSubCompetency(subComp: string): string {
  return subComp.split('\t')[0].trim() || subComp;
}

export function parseScoreKeyLevel(key: string): number {
  const n = parseInt(key.replace(/^score/i, ''), 10);
  return Number.isFinite(n) ? n : 0;
}

export function sortedScoreKeys(descriptions: Record<string, string>): string[] {
  return Object.keys(descriptions)
    .filter((key) => key.toLowerCase().startsWith('score'))
    .sort((a, b) => parseScoreKeyLevel(a) - parseScoreKeyLevel(b));
}

/**
 * Rubric descriptors arrive in either shape:
 *   descriptors[activityId][competencyId][subCompetency]
 *   descriptors[activityId]["activity-0"][competencyId][subCompetency]
 */
export function getScoreDescriptions(
  descriptors: Record<string, unknown> | null,
  activityId: string,
  competencyId: string,
  subCompetency: string
): Record<string, string> {
  const activityNode = descriptors?.[activityId];
  if (!activityNode || typeof activityNode !== 'object') return {};

  const direct = (activityNode as Record<string, any>)[competencyId]?.[subCompetency];
  if (direct && typeof direct === 'object') return direct as Record<string, string>;

  for (const nested of Object.values(activityNode as Record<string, any>)) {
    if (!nested || typeof nested !== 'object') continue;
    const hit = nested[competencyId]?.[subCompetency];
    if (hit && typeof hit === 'object') return hit as Record<string, string>;
  }
  return {};
}

/** Points available for one sub-competency: rubric levels, or 10 when it has no rubric. */
export function subCompetencyMax(
  descriptors: Record<string, unknown> | null,
  activityId: string,
  competencyId: string,
  subCompetency: string
): number {
  const keys = sortedScoreKeys(getScoreDescriptions(descriptors, activityId, competencyId, subCompetency));
  return keys.length > 0 ? keys.length : NUMERIC_SCORE_MAX;
}

/**
 * Max score for a competency in one activity — the mean of its sub-competency maxima, so a
 * competency scored on a 5-level rubric reads "5" however many sub-competencies it has.
 */
export function competencyMax(
  descriptors: Record<string, unknown> | null,
  activityId: string,
  competency: OverviewCompetency
): number {
  if (competency.subCompetencyNames.length === 0) return 0;
  const total = competency.subCompetencyNames.reduce(
    (sum, subComp) => sum + subCompetencyMax(descriptors, activityId, competency.id, subComp),
    0
  );
  return total / competency.subCompetencyNames.length;
}

/**
 * One assessor's score for a competency in one activity: the mean of the sub-competency
 * scores they recorded. `null` when they scored none of them.
 */
export function assessorCompetencyScore(
  assessor: AssessorRecord,
  activityId: string,
  competency: OverviewCompetency
): number | null {
  const scores = assessor.activityCompetencyScores?.[activityId]?.[competency.id];
  const selected = assessor.activitySelectedScoreKeys?.[activityId]?.[competency.id];
  if (!scores && !selected) return null;

  let sum = 0;
  let count = 0;
  competency.subCompetencyNames.forEach((subComp) => {
    const key = selected?.[subComp];
    const raw = scores?.[subComp];
    // The page saves 0 for a blank score, and reports leave blanks out.
    const value = key ? parseScoreKeyLevel(key) : typeof raw === 'number' && raw > 0 ? raw : null;
    if (value !== null && !Number.isNaN(value)) {
      sum += value;
      count += 1;
    }
  });

  return count > 0 ? sum / count : null;
}

/** Mean of an assessor's per-activity scores for a competency, across every activity given. */
export function assessorCompetencyAverage(
  assessor: AssessorRecord,
  activityIds: string[],
  competency: OverviewCompetency
): number | null {
  const values = activityIds
    .map((activityId) => assessorCompetencyScore(assessor, activityId, competency))
    .filter((v): v is number => v !== null);
  if (values.length === 0) return null;
  return values.reduce((a, b) => a + b, 0) / values.length;
}

export function mean(values: Array<number | null>): number | null {
  const present = values.filter((v): v is number => v !== null && !Number.isNaN(v));
  if (present.length === 0) return null;
  return present.reduce((a, b) => a + b, 0) / present.length;
}

/**
 * The one rounding rule for every figure on screen.
 *
 * `toFixed` rounds on the binary value, so 3.45 and 4.05 went opposite ways
 * and a column of displayed numbers did not add up to the displayed total.
 * Scaling with a one-ULP nudge makes it half-up for every input.
 */
export function roundToDisplay(value: number, digits = 1): number {
  const factor = 10 ** digits;
  return Math.round(value * factor * (1 + Number.EPSILON)) / factor;
}

export function formatScore(value: number | null, digits = 1): string {
  if (value === null || Number.isNaN(value)) return '—';
  return roundToDisplay(value, digits).toFixed(digits);
}

/** Every comment an assessor left on a competency in one activity, keyed by sub-competency. */
export function assessorCompetencyComments(
  assessor: AssessorRecord,
  activityId: string,
  competency: OverviewCompetency
): Array<{ subCompetency: string; comment: string }> {
  const byScoreKey = assessor.activitySubCompetencyComments?.[activityId]?.[competency.id];
  const selected = assessor.activitySelectedScoreKeys?.[activityId]?.[competency.id];
  if (!byScoreKey) return [];

  const out: Array<{ subCompetency: string; comment: string }> = [];
  competency.subCompetencyNames.forEach((subComp) => {
    const comments = byScoreKey[subComp];
    if (!comments) return;
    // Prefer the note tied to the level the assessor picked; fall back to any note present.
    const key = selected?.[subComp];
    const comment =
      (key && comments[key]) ||
      Object.values(comments).find((c) => typeof c === 'string' && c.trim().length > 0);
    if (comment && comment.trim()) {
      out.push({ subCompetency: shortSubCompetency(subComp), comment: comment.trim() });
    }
  });
  return out;
}

/** Palette for the K-code badges, cycled by competency index. */
const BADGE_STYLES = [
  'bg-violet-100 text-violet-700',
  'bg-orange-100 text-orange-700',
  'bg-emerald-100 text-emerald-700',
  'bg-sky-100 text-sky-700',
  'bg-rose-100 text-rose-700',
  'bg-amber-100 text-amber-700',
  'bg-indigo-100 text-indigo-700',
  'bg-teal-100 text-teal-700',
] as const;

export function badgeStyle(index: number): string {
  return BADGE_STYLES[index % BADGE_STYLES.length];
}

export function initials(name: string): string {
  const parts = (name || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

const ACTIVITY_TYPE_LABELS: Record<string, string> = {
  GD: 'Group Discussion',
  GROUP_DISCUSSION: 'Group Discussion',
  ROLEPLAY: 'Role Play',
  ROLE_PLAY: 'Role Play',
  SIMULATION: 'Simulation',
  CASE_STUDY: 'Case Study',
  INBOX_ACTIVITY: 'Inbox Exercise',
  INTERVIEW: 'Interview',
  PRESENTATION: 'Presentation',
};

export function readableActivityType(activityType: string): string {
  const key = (activityType || '').toUpperCase().replace(/-/g, '_');
  if (!key) return 'Activity';
  return (
    ACTIVITY_TYPE_LABELS[key] ??
    key
      .replace(/_/g, ' ')
      .toLowerCase()
      .replace(/\b\w/g, (c) => c.toUpperCase())
  );
}

export function formatDateTime(iso: string | null): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString(undefined, {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

/** "10 – 20 Mar 2026" from the first and last completion timestamps. */
export function formatDateRange(dates: string[]): string {
  const valid = dates
    .map((d) => new Date(d))
    .filter((d) => !Number.isNaN(d.getTime()))
    .sort((a, b) => a.getTime() - b.getTime());
  if (valid.length === 0) return '—';

  const first = valid[0];
  const last = valid[valid.length - 1];
  const monthYear = (d: Date) =>
    d.toLocaleDateString(undefined, { month: 'short', year: 'numeric' });

  if (first.getTime() === last.getTime()) {
    return `${first.getDate()} ${monthYear(first)}`;
  }
  if (monthYear(first) === monthYear(last)) {
    return `${first.getDate()} – ${last.getDate()} ${monthYear(first)}`;
  }
  return `${first.getDate()} ${monthYear(first)} – ${last.getDate()} ${monthYear(last)}`;
}

/**
 * Maps one participant's `pre-post-assessment` and `application-readiness` rows onto the
 * four series the progress charts draw, plus the two deltas.
 *
 * Shared by the participant overview and the cohort-level insights screen so both read the
 * backend the same way — change the field pairing here and every chart follows.
 */
export function buildProgressPoints(
  competencies: OverviewCompetency[],
  prePost: Array<Record<string, unknown>>,
  readiness: Array<Record<string, unknown>>,
  /**
   * Set when the server knows the centre's type (BREAK-57). Its pre/post
   * figures are then the chosen values, each read from the right activities,
   * and nothing falls back to the all-activity averages.
   */
  centreType?: CentreType | null
): ProgressPoint[] {
  const prePostById = new Map(prePost.map((row) => [row.competencyId as string, row]));
  const readinessById = new Map(readiness.map((row) => [row.competencyId as string, row]));

  /**
   * Both endpoints return 0 where nothing was recorded, and the scales start
   * at 1 — so a 0 is an absent score, not a low one. Reading it as a score is
   * what pulled a competency scored 3.5 and 3.4 down to 0.9: the participants
   * with nothing recorded were averaged in as zeros.
   */
  const score = (value: unknown): number | null =>
    typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null;

  const delta = (post: number | null, pre: number | null): number | null =>
    post === null || pre === null ? null : Number((post - pre).toFixed(2));

  return competencies.map((competency) => {
    const pp = prePostById.get(competency.id) || {};
    const ar = readinessById.get(competency.id) || {};

    /**
     * Readiness and Application are separate instruments, so each column is
     * read from its own source and nothing is derived from the other.
     *
     * Readiness    — the uploaded psychometric / SJT sheet. Pre and Post are
     *                its own two columns; with no pre/post sheet uploaded, the
     *                single readiness snapshot is the current (post) figure and
     *                there is no baseline.
     * Application  — the assessors' BARS marking. A pre figure exists only when
     *                there were two distinct submissions.
     *
     * Previously Pre Readiness was back-calculated as `postReadiness -
     * improvement`, which collapsed to the Pre Application value, and Post
     * Readiness fell back to an assessor BARS average — so a Readiness column
     * showed another participant's assessor ratings.
     */
    const fallback = !centreType;
    const preReadiness = score(pp.preReadiness);
    const postReadiness = score(pp.postReadiness) ?? (fallback ? score(ar.readiness) : null);
    const preApplication = score(pp.preApplication);
    const postApplication = score(pp.postApplication) ?? (fallback ? score(ar.applicationAverage) : null);

    const sourceOf = (value: unknown): ScoreSource | undefined =>
      value === 'assessor' || value === 'readiness-upload' || value === 'uploaded' ? value : undefined;
    const sources: ProgressPoint['sources'] = centreType
      ? {
          preReadiness: preReadiness === null ? undefined : sourceOf(pp.preReadinessSource),
          preApplication: preApplication === null ? undefined : sourceOf(pp.preApplicationSource),
          postReadiness: postReadiness === null ? undefined : sourceOf(pp.postReadinessSource),
          postApplication: postApplication === null ? undefined : sourceOf(pp.postApplicationSource),
        }
      : undefined;

    return {
      code: competency.code,
      competencyName: competency.label,
      preReadiness,
      preApplication,
      postReadiness,
      postApplication,
      readinessDelta: delta(postReadiness, preReadiness),
      applicationDelta: delta(postApplication, preApplication),
      sources,
    };
  });
}

/** How to lay the scores out, from what the pre-post-assessment answer says, or null for an older server. */
export function centreTypeFrom(prePostData: unknown): CentreType | null {
  const data = prePostData as { centreType?: unknown; comparison?: unknown } | null;
  if (data?.centreType === 'ASSESSMENT') return data.comparison === true ? 'LINKED' : 'ASSESSMENT';
  return data?.centreType === 'DEVELOPMENT' ? 'DEVELOPMENT' : null;
}

/** "Assessor scores · Pre/post sheet": the distinct sources behind one measure across points. */
export function sourcesSummary(points: ProgressPoint[], measures: ProgressMeasure[]): string {
  const found = new Set<ScoreSource>();
  points.forEach((point) =>
    measures.forEach((measure) => {
      const source = point.sources?.[measure];
      if (source) found.add(source);
    })
  );
  return Array.from(found)
    .map((source) => SCORE_SOURCE_LABEL[source])
    .join(' · ');
}
