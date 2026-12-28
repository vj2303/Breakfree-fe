"use client";

import React, { useState, useEffect, useRef } from 'react';
import { Loader2, ArrowLeft } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/context/AuthContext';
import { downloadParticipantReportPdf } from '@/lib/reports/participantReportPdf';
import { toPlayableUrl } from '@/lib/mediaUrl';
import { aiScoringApi, type AiSuggestion } from '@/lib/aiScoringApi';

import {
  NUMERIC_SCORE_COMMENT_KEY,
  averageSubCompetencyScores,
  deriveProgressStatus,
  getActivityProgress,
  getCompetencyProgress,
  getCompetencyScoreTotals,
  getSortedScoreKeysFromDescriptions,
  getSubCompetencyScore,
  mergeActivitySubCompCommentsFromApi,
  mergeAssignmentSubCompCommentsFromApi,
  normalizeStoredToLevel,
  restoreActivity,
  sumScoreTotals,
  toPercent,
  withCentreActivities,
} from './lib/rubric';
import {
  createObservationId,
  observationsForSubCompetency,
  observationsFromSuggestions,
  parseStoredObservations,
  summarizeObservations,
} from './lib/observations';
import type { Observation, ObservationsByActivity } from './lib/observations';
import type {
  AssessorScore,
  ActivityWithSubmissions,
  EvaluationResponse,
  ParticipantDetails,
  ScoreLifecycleStatus,
  SubmissionRecord,
} from './lib/types';
import EvaluationResults from './components/EvaluationResults';
import EvidencePanel from './components/EvidencePanel';
import FinalSummaryModal from './components/FinalSummaryModal';
import type { FinalSummaryRow } from './components/FinalSummaryModal';
import ProgressSidebar from './components/ProgressSidebar';
import type { ProgressCompetency } from './components/ProgressSidebar';
import ScoringForm from './components/ScoringForm';
import type { ReportDescriptorState } from './components/ScoringForm';
import ActivityRail from './components/ActivityRail';
import type { RailActivity } from './components/ActivityRail';
import ScoringTopBar from './components/ScoringTopBar';
import type { TopBarActivity } from './components/ScoringTopBar';


/** One centre's scores and selected levels, both by activity. */
interface CentreScores {
  scores: Record<string, Record<string, Record<string, number>>>;
  selectedKeys: Record<string, Record<string, Record<string, string>>>;
}

interface ParticipantScoringProps {
  params: Promise<{ id: string; participantId: string }>;
}

const ACTIVITY_TYPE_LABELS: Record<string, string> = {
  GD: 'Group Discussion',
  GROUP_DISCUSSION: 'Group Discussion',
  ROLEPLAY: 'Role Play',
  ROLE_PLAY: 'Role Play',
  SIMULATION: 'Simulation',
  CASE_STUDY: 'Case Study',
  INBOX_ACTIVITY: 'Inbox Activity',
  INTERVIEW: 'Interview',
  PRESENTATION: 'Presentation',
};

/** "GROUP_DISCUSSION" -> "Group Discussion", for the activity picker subtitle. */
function readableActivityType(activityType: string, interactiveActivityType?: string): string {
  const raw = interactiveActivityType || activityType || '';
  if (!raw) return 'Activity';
  return (
    ACTIVITY_TYPE_LABELS[raw] ??
    raw
      .replace(/_/g, ' ')
      .toLowerCase()
      .replace(/\b\w/g, (c) => c.toUpperCase())
  );
}

function readableSubmissionType(submissionType?: string): string {
  switch (submissionType) {
    case 'VIDEO':
      return 'Video';
    case 'DOCUMENT':
      return 'Document';
    case 'TEXT':
      return 'Text';
    default:
      return 'Submission';
  }
}


const AssessmentDetail = ({ params }: ParticipantScoringProps) => {
  const { participantId } = React.use(params);
  const router = useRouter();
  const { assessorId, token, profileLoading } = useAuth();
  // After a refresh the login is still being looked up when this page first renders.
  const signInPending = profileLoading && (!assessorId || !token);
  const [participantDetails, setParticipantDetails] = useState<ParticipantDetails | null>(null);
  const [participantLoading, setLoading] = useState(true);
  /** The participant could not be loaded: there is nothing to show, so this replaces the page. */
  const [loadError, setLoadError] = useState<string | null>(null);
  /** An action failed. Shown on the page, which keeps the assessor's unsaved work. */
  const [error, setError] = useState<string | null>(null);
  const [isGenerating, setIsGenerating] = useState(false);
  const [isEvaluating, setIsEvaluating] = useState(false);
  const [evaluationData, setEvaluationData] = useState<EvaluationResponse | null>(null);
  // Removed unused averageScore state
  const [comments, setComments] = useState<Record<string, string>>({}); // assignmentId -> comments
  const [activityComments, setActivityComments] = useState<Record<string, string>>({}); // activityId -> comments
  /** activity -> competency -> subComp -> scoreKey (score1 | __numeric | …) -> comment */
  const [activitySubCompComments, setActivitySubCompComments] = useState<
    Record<string, Record<string, Record<string, Record<string, string>>>>
  >({});
  /** assignment -> competency -> subComp -> scoreKey -> comment */
  const [assignmentSubCompComments, setAssignmentSubCompComments] = useState<
    Record<string, Record<string, Record<string, Record<string, string>>>>
  >({});
  const [competencyScores, setCompetencyScores] = useState<Record<string, Record<string, Record<string, number>>>>({}); // assignmentId -> competencyId -> subCompetency -> score
  const [activityCompetencyScores, setActivityCompetencyScores] = useState<Record<string, Record<string, Record<string, number>>>>({}); // activityId -> competencyId -> subCompetency -> score
  const [isSubmittingScore, setIsSubmittingScore] = useState(false);
  const [scoreStatus, setScoreStatus] = useState<Record<string, 'DRAFT' | 'SUBMITTED' | 'FINALIZED'>>({}); // assignmentId -> status
  /** activityId -> 'SUBMITTED'. An activity missing here is still a draft. */
  const [activityStatuses, setActivityStatuses] = useState<Record<string, 'SUBMITTED'>>({});
  const [selectedActivityId, setSelectedActivityId] = useState<string | null>(null);
  const [selectedAssignmentId, setSelectedAssignmentId] = useState<string | null>(null);
  const [assessmentCenterId, setAssessmentCenterId] = useState<string | null>(null);
  // AI scoring: `activityId -> "competencyId::subCompetency" -> suggestion`.
  const [aiSuggestions, setAiSuggestions] = useState<Record<string, Record<string, AiSuggestion>>>({});
  const [aiDismissed, setAiDismissed] = useState<Record<string, boolean>>({});
  const [aiRunning, setAiRunning] = useState(false);
  const [aiWarnings, setAiWarnings] = useState<string[]>([]);
  const [aiError, setAiError] = useState<string | null>(null);
  const [descriptors, setDescriptors] = useState<Record<string, Record<string, Record<string, Record<string, string>>>>>({}); // activityId -> competencyId -> subCompetency -> scoreKey -> description
  // activityId -> competencies toggled for that activity in the assessment-center config.
  // Lets the UI render all selected competencies even when rubric descriptors for some competencies are missing.
  const [activityCompetencyMap, setActivityCompetencyMap] = useState<
    Record<string, Array<{ id: string; competencyName: string; subCompetencyNames: string[] }>>
  >({});
  /**
   * Scores and levels of the centres not on screen, by centre. The page holds
   * one set per activity, and the same activity can be in two centres.
   */
  const centreScores = useRef<Record<string, CentreScores>>({});
  /** True once the centres' rubrics have been fetched, or could not be. */
  const [centreDetailsLoaded, setCentreDetailsLoaded] = useState(false);
  const loading =
    participantLoading || (!!participantDetails?.data?.assignments && !centreDetailsLoaded);
  const [competencyAverages, setCompetencyAverages] = useState<Record<string, Record<string, number>>>({}); // assignmentId -> competencyId -> average
  const [activitySelectedScoreKeys, setActivitySelectedScoreKeys] = useState<Record<string, Record<string, Record<string, string>>>>({}); // activityId -> competencyId -> subCompetency -> scoreKey
  const [assignmentSelectedScoreKeys, setAssignmentSelectedScoreKeys] = useState<Record<string, Record<string, Record<string, string>>>>({}); // assignmentId -> competencyId -> subCompetency -> scoreKey
  const [editMode, setEditMode] = useState(false); // Whether in edit mode
  const [editReason, setEditReason] = useState(''); // Reason for editing

  // Scoring navigation — UI only, never persisted.
  const [activeCompetencyId, setActiveCompetencyId] = useState<string | null>(null);
  const [activeSubCompIndex, setActiveSubCompIndex] = useState(0);
  const [activeSubmissionId, setActiveSubmissionId] = useState<string | null>(null);
  const [summaryOpen, setSummaryOpen] = useState(false);
  const [draftStatus, setDraftStatus] = useState<'DRAFT' | 'SUBMITTED' | null>(null);

  /** Observations against the evidence, from the assessor and from AI suggestions. */
  const [observations, setObservations] = useState<ObservationsByActivity>({});
  /**
   * Report descriptor overrides, keyed `activityId|competencyId|subCompetency`.
   * UI only: with no override the text mirrors the selected rubric descriptor.
   */
  const [reportDescriptors, setReportDescriptors] = useState<
    Record<string, { text: string; include: boolean; edited: boolean }>
  >({});

  useEffect(() => {
    setActiveCompetencyId(null);
    setActiveSubCompIndex(0);
    setActiveSubmissionId(null);
  }, [selectedActivityId]);

  // Get assessmentCenterId and edit mode from URL query params
  useEffect(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      const centerId = params.get('assessmentCenterId');
      setAssessmentCenterId(centerId);
      const mode = params.get('mode');
      setEditMode(mode === 'edit');
    }
  }, []);

  useEffect(() => {
    const fetchParticipantDetails = async () => {
      if (signInPending) return;
      if (!assessorId || !token) {
        setLoadError('Assessor ID or token not available');
        setLoading(false);
        return;
      }

      try {
        setLoading(true);
        setLoadError(null);
        const response = await fetch(`/api/assessors/${assessorId}/participants/${participantId}`, {
          method: 'GET',
          headers: {
            'Authorization': `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
        });

        const result = await response.json();

        if (result.success) {
          setParticipantDetails(result);
        } else {
          setLoadError(result.message || 'Failed to fetch participant details');
        }
      } catch (err) {
        console.error('Error fetching participant details:', err);
        setLoadError('An error occurred while fetching participant details');
      } finally {
        setLoading(false);
      }
    };

    fetchParticipantDetails();
  }, [assessorId, token, participantId, signInPending]);

  // Fetch assessment center descriptors when participant details are loaded
  useEffect(() => {
    const fetchAllDescriptors = async () => {
      if (!participantDetails?.data.assignments || !token) return;
      
      // Fetch descriptors for all unique assessment centers
      const uniqueAssessmentCenters = new Map<string, string>();
      participantDetails.data.assignments.forEach(assignment => {
        uniqueAssessmentCenters.set(assignment.assessmentCenter.id, assignment.assessmentCenter.id);
      });
      
      try {
        // Fetch descriptors for all assessment centers in parallel
        const descriptorPromises = Array.from(uniqueAssessmentCenters.values()).map(async (centerId) => {
          try {
            const response = await fetch(`/api/assessment-centers/${centerId}`, {
              method: 'GET',
              headers: {
                'Authorization': `Bearer ${token}`,
                'Content-Type': 'application/json',
              },
            });
            
            const result = await response.json();
            
            if (result.success && result.data) {
              return {
                centerId,
                descriptors: result.data.descriptors || {},
                competencies: result.data.competencies || [],
                activities: result.data.activities || [],
              };
            }
            return null;
          } catch (err) {
            console.error(`Error fetching descriptors for center ${centerId}:`, err);
            return null;
          }
        });
        
        const results = await Promise.all(descriptorPromises);
        
        // Merge all descriptors into a single object + build activity -> competencies map
        const allDescriptors: Record<string, Record<string, Record<string, Record<string, string>>>> = {};
        const activityCompetencyAccumulator: Record<
          string,
          Array<{ id: string; competencyName: string; subCompetencyNames: string[] }>
        > = {};

        results.forEach(result => {
          if (result && result.descriptors) {
            Object.assign(allDescriptors, result.descriptors);
          }

          if (result && result.competencies && result.activities) {
            const competencyById = new Map<string, { id: string; competencyName: string; subCompetencyNames: string[] }>();
            (result.competencies as Array<any>).forEach((c) => {
              if (c && typeof c.id === 'string') {
                competencyById.set(c.id, {
                  id: c.id,
                  competencyName: c.competencyName,
                  subCompetencyNames: c.subCompetencyNames || [],
                });
              }
            });

            (result.activities as Array<any>).forEach((a) => {
              const activityId = a?.activityId;
              const competencyLibraryId = a?.competencyLibraryId;
              if (typeof activityId !== 'string' || typeof competencyLibraryId !== 'string') return;

              const comp = competencyById.get(competencyLibraryId);
              if (!comp) return;

              if (!activityCompetencyAccumulator[activityId]) {
                activityCompetencyAccumulator[activityId] = [];
              }

              const already = activityCompetencyAccumulator[activityId].some((x) => x.id === comp.id);
              if (!already) activityCompetencyAccumulator[activityId].push(comp);
            });
          }
        });

        setDescriptors(allDescriptors);
        setActivityCompetencyMap(activityCompetencyAccumulator);
      } catch (err) {
        console.error('Error fetching descriptors:', err);
      } finally {
        setCentreDetailsLoaded(true);
      }
    };
    
    fetchAllDescriptors();
  }, [participantDetails, token]);

  // Helper function to get the correct competency for an activity based on descriptors
  const getCompetencyForActivity = (activityId: string, availableCompetencies: Array<{ id: string; competencyName: string; subCompetencyNames: string[] }>) => {
    // Check descriptors to find which competency is assigned to this activity
    const activityDescriptors = descriptors[activityId];
    if (activityDescriptors) {
      // Find the competency that has descriptors for this activity
      for (const competency of availableCompetencies) {
        if (activityDescriptors[competency.id]) {
          return competency;
        }
      }
    }
    // Fallback to first available competency if no descriptors found
    return availableCompetencies[0] || null;
  };

  // Some activities can have multiple competencies.
  // This returns all competencies that exist in `descriptors[activityId]` (plus the activity's own `competency`, if present).
  const getCompetenciesForActivity = (
    activityId: string,
    activityCompetency: { id: string; competencyName: string; subCompetencyNames: string[] } | undefined,
    availableCompetencies: Array<{ id: string; competencyName: string; subCompetencyNames: string[] }>
  ) => {
    const out: Array<{ id: string; competencyName: string; subCompetencyNames: string[] }> = [];
    const seen = new Set<string>();

    // Primary: show all competencies toggled for this activity in the assessment-center config.
    const mapped = activityCompetencyMap[activityId];
    if (mapped && mapped.length > 0) return mapped;

    if (activityCompetency?.id) {
      out.push(activityCompetency);
      seen.add(activityCompetency.id);
    }

    const activityDescriptors = descriptors[activityId];
    if (activityDescriptors) {
      for (const competency of availableCompetencies) {
        if (activityDescriptors[competency.id] && !seen.has(competency.id)) {
          out.push(competency);
          seen.add(competency.id);
        }
      }
    }

    if (out.length > 0) return out;
    const fallback = getCompetencyForActivity(activityId, availableCompetencies);
    return fallback ? [fallback] : [];
  };

  // Score descriptions for one competency/sub-competency of ONE activity:
  // descriptors[activityId][competencyId][subCompetency] = { score1..scoreN }.
  // Only this activity's own rubric is ever used. An activity with no rubric
  // returns {}, which the caller renders as a plain score — never another
  // exercise's anchors, which is impossible to spot as wrong while scoring.
  const getScoreDescriptions = (activityId: string, competencyId: string, subCompetency: string): Record<string, string> => {
    const activityNode = descriptors[activityId];
    if (!activityNode || typeof activityNode !== 'object') return {};
    const own = (activityNode as any)[competencyId]?.[subCompetency];
    return own && typeof own === 'object' ? (own as Record<string, string>) : {};
  };

  /**
   * `{activityId: {competencyId: {subCompetency: {text, include, edited}}}}`
   * for saving. Only entries the assessor touched are stored; the rest can be
   * rebuilt from the rubric level they selected.
   */
  const buildReportDescriptorsForSave = () => {
    const out: Record<string, Record<string, Record<string, { text: string; include: boolean; edited: boolean }>>> = {};
    Object.entries(reportDescriptors).forEach(([key, value]) => {
      if (!value) return;
      // Keys are `activityId|competencyId|subCompetency`; the sub-competency
      // is the remainder, since its text can contain separators.
      const [activityId, competencyId, ...rest] = key.split('|');
      const subCompetency = rest.join('|');
      if (!activityId || !competencyId || !subCompetency) return;
      out[activityId] = out[activityId] || {};
      out[activityId][competencyId] = out[activityId][competencyId] || {};
      out[activityId][competencyId][subCompetency] = {
        text: value.text ?? '',
        include: value.include !== false,
        edited: !!value.edited,
      };
    });
    return out;
  };

  // ---- AI-assisted scoring -------------------------------------------------
  // The model proposes a level per sub-competency; nothing is scored until the
  // assessor presses "Use this".
  const aiKey = (competencyId: string, subComp: string) => `${competencyId}::${subComp}`;

  const aiSuggestionFor = (activityId: string, competencyId: string, subComp: string): AiSuggestion | null => {
    const key = aiKey(competencyId, subComp);
    if (aiDismissed[`${activityId}::${key}`]) return null;
    return aiSuggestions[activityId]?.[key] ?? null;
  };

  const storeSuggestions = (activityId: string, list: AiSuggestion[]) => {
    setAiSuggestions(prev => ({
      ...prev,
      [activityId]: list.reduce<Record<string, AiSuggestion>>((acc, item) => {
        acc[aiKey(item.competencyId, item.subCompetency)] = item;
        return acc;
      }, {}),
    }));

    // Each suggestion's evidence quote is a statement taken from the
    // submission and already tied to a sub-competency — an observation in all
    // but name. Surfacing them here is what fills "Relevant observations" and
    // the Observation Summary; the assessor's own notes are left untouched.
    setObservations(prev => ({
      ...prev,
      [activityId]: observationsFromSuggestions(activityId, list, prev[activityId] || []),
    }));
  };

  const loadAiSuggestions = async (activityId: string) => {
    if (!token || !participantId || !activityId) return;
    try {
      storeSuggestions(activityId, await aiScoringApi.list(token, participantId, activityId));
    } catch {
      // Nothing stored yet, or the endpoint is unavailable — the button still works.
    }
  };

  const runAiSuggestions = async (activityId: string) => {
    if (!token || !participantId || !assessmentCenterId || !activityId) return;
    setAiRunning(true);
    setAiError(null);
    setAiWarnings([]);
    try {
      const result = await aiScoringApi.suggest(token, {
        participantId,
        assessmentCenterId,
        activityId,
      });
      storeSuggestions(activityId, result.suggestions);
      setAiWarnings(result.warnings || []);
      // A fresh run replaces earlier dismissals for this activity.
      setAiDismissed(prev => {
        const next = { ...prev };
        Object.keys(next).forEach(k => {
          if (k.startsWith(`${activityId}::`)) delete next[k];
        });
        return next;
      });
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Could not generate suggestions');
    } finally {
      setAiRunning(false);
    }
  };

  /** Tells the backend what the assessor settled on, for AI-vs-assessor agreement. */
  const recordAiOutcome = async (activityId: string) => {
    if (!token || !participantId || !activityId) return;
    const selected = activitySelectedScoreKeys[activityId];
    if (!selected || Object.keys(selected).length === 0) return;
    if (!aiSuggestions[activityId] || Object.keys(aiSuggestions[activityId]).length === 0) return;
    try {
      await aiScoringApi.recordOutcome(token, { participantId, activityId, selectedScoreKeys: selected });
    } catch {
      // Analytics only — never block a score submission on it.
    }
  };

  const getFirstActivityIdWithRubric = (
    assignment: NonNullable<ParticipantDetails['data']['assignments'][number]>,
    competencyId: string,
    subComp: string
  ): string | null => {
    for (const act of assignment.activities) {
      const d = getScoreDescriptions(act.activityId, competencyId, subComp);
      if (getSortedScoreKeysFromDescriptions(d).length > 0) return act.activityId;
    }
    return null;
  };

  // Pull any previously generated suggestions for the activity in view, so a
  // reload does not cost another model run.
  useEffect(() => {
    if (!selectedActivityId) return;
    loadAiSuggestions(selectedActivityId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedActivityId, participantId, token]);

  // Fill in what was saved, once, when the participant and their centres have loaded.
  // The page shows its spinner until then, so this never replaces the assessor's own entries.
  useEffect(() => {
    if (participantDetails?.data.assignments && centreDetailsLoaded) {
      const initialScores: Record<string, Record<string, Record<string, number>>> = {};
      const initialActivityScores: Record<string, Record<string, Record<string, number>>> = {};
      const initialSelectedKeys: Record<string, Record<string, Record<string, string>>> = {};
      centreScores.current = {};
      const initialStatus: Record<string, 'DRAFT' | 'SUBMITTED' | 'FINALIZED'> = {};
      // The centre in the address, or the first one.
      const targetAssignment =
        participantDetails.data.assignments.find(
          a => a.assessmentCenter.id === assessmentCenterId
        ) ?? participantDetails.data.assignments[0];
      
      // Initialize scores for each assignment
      const initialActivityComments: Record<string, string> = {};
      const initialActivitySubComp: Record<string, Record<string, Record<string, Record<string, string>>>> = {};
      const initialAssignmentSubComp: Record<string, Record<string, Record<string, Record<string, string>>>> = {};

      participantDetails.data.assignments.forEach(assignment => {
        const assignmentId = assignment.assignmentId;
        initialScores[assignmentId] = {};
        const assessorScore = assignment.assessorScore as AssessorScore | null;
        initialStatus[assignmentId] = assessorScore?.status || 'DRAFT';
        
        // Load existing scores if available
        if (assessorScore) {
          const existingScores = assessorScore.competencyScores || {};
          Object.keys(existingScores).forEach(competencyId => {
            initialScores[assignmentId][competencyId] = {};
            Object.keys(existingScores[competencyId]).forEach(subComp => {
              initialScores[assignmentId][competencyId][subComp] = existingScores[competencyId][subComp];
            });
          });
          // Load existing comments
          if (assessorScore.overallComments) {
            setComments(prev => ({
              ...prev,
              [assignmentId]: assessorScore.overallComments || ''
            }));
          }
          // Load existing activity comments
          if (assessorScore.activityComments) {
            Object.keys(assessorScore.activityComments).forEach(activityId => {
              initialActivityComments[activityId] = assessorScore.activityComments![activityId];
            });
          }
          if (assessorScore.activitySubCompetencyComments) {
            const parsed = JSON.parse(
              JSON.stringify(assessorScore.activitySubCompetencyComments)
            ) as Record<string, Record<string, Record<string, unknown>>>;
            const merged = mergeActivitySubCompCommentsFromApi(parsed);
            Object.entries(merged).forEach(([aid, compMap]) => {
              if (!initialActivitySubComp[aid]) initialActivitySubComp[aid] = {};
              Object.entries(compMap).forEach(([cid, subMap]) => {
                if (!initialActivitySubComp[aid][cid]) initialActivitySubComp[aid][cid] = {};
                Object.entries(subMap).forEach(([sub, skMap]) => {
                  initialActivitySubComp[aid][cid][sub] = {
                    ...initialActivitySubComp[aid][cid][sub],
                    ...skMap
                  };
                });
              });
            });
          }
          if (assessorScore.assignmentSubCompetencyComments) {
            const parsed = JSON.parse(
              JSON.stringify(assessorScore.assignmentSubCompetencyComments)
            ) as Record<string, Record<string, unknown>>;
            initialAssignmentSubComp[assignmentId] = {
              ...initialAssignmentSubComp[assignmentId],
              ...mergeAssignmentSubCompCommentsFromApi(parsed)
            };
          }
          // Load competency averages if available
          if (assessorScore.competencyAverages) {
            console.log('Loading competencyAverages from API for assignment:', assignmentId, assessorScore.competencyAverages);
            setCompetencyAverages(prev => ({
              ...prev,
              [assignmentId]: assessorScore.competencyAverages || {}
            }));
          } else {
            console.log('No competencyAverages in API response for assignment:', assignmentId);
          }
          // Observations were saved with the score but never read back, so
          // reopening a submission showed an empty Observation Summary and
          // "No observations mapped" on every sub-competency.
          if (assessorScore.observations) {
            const restored = parseStoredObservations(assessorScore.observations);
            if (Object.keys(restored).length > 0) {
              setObservations(prev => ({ ...restored, ...prev }));
            }
          }
          // Which activities have actually been submitted. A record saved
          // before per-activity submission has no map; back then one Submit
          // covered everything, so the row's own status stands for them all.
          if (assessorScore.activityStatuses && typeof assessorScore.activityStatuses === 'object') {
            const incoming = assessorScore.activityStatuses as Record<string, string>;
            const submitted: Record<string, 'SUBMITTED'> = {};
            Object.entries(incoming).forEach(([activityId, value]) => {
              if (value === 'SUBMITTED') submitted[activityId] = 'SUBMITTED';
            });
            setActivityStatuses(prev => ({ ...prev, ...submitted }));
          } else if (assessorScore.status === 'SUBMITTED' || assessorScore.status === 'FINALIZED') {
            const legacy: Record<string, 'SUBMITTED'> = {};
            Object.keys(assessorScore.activityCompetencyScores || {}).forEach(activityId => {
              legacy[activityId] = 'SUBMITTED';
            });
            setActivityStatuses(prev => ({ ...prev, ...legacy }));
          }
          // Load assignment selected score keys if available
          if (assessorScore.assignmentSelectedScoreKeys) {
            setAssignmentSelectedScoreKeys(prev => ({
              ...prev,
              [assignmentId]: assessorScore.assignmentSelectedScoreKeys || {}
            }));
          }
        }
        
        // Initialize default scores for competencies not yet scored
        assignment.competencies.forEach(competency => {
          if (!initialScores[assignmentId][competency.id]) {
            initialScores[assignmentId][competency.id] = {};
          }
        competency.subCompetencyNames.forEach(subComp => {
            if (!initialScores[assignmentId][competency.id][subComp]) {
              initialScores[assignmentId][competency.id][subComp] = 0; // Default score
            }
        });
        competency.subCompetencyNames.forEach(subComp => {
            const rubricActivityId = getFirstActivityIdWithRubric(assignment, competency.id, subComp);
            if (!rubricActivityId) return;
            const keys = getSortedScoreKeysFromDescriptions(
              getScoreDescriptions(rubricActivityId, competency.id, subComp)
            );
            if (keys.length === 0) return;
            const v = initialScores[assignmentId][competency.id][subComp];
            initialScores[assignmentId][competency.id][subComp] = normalizeStoredToLevel(v ?? 0, keys.length);
        });
      });

        // Restore what was saved for each activity, with 0 for rows not scored yet.
        // A participant in two groups can have two assignments in one centre, sharing one record.
        const centre = (centreScores.current[assignment.assessmentCenter.id] ??= {
          scores: {},
          selectedKeys: {},
        });
        assignment.activities.forEach(({ activityId, competency }) => {
          const { scores, selectedKeys } = restoreActivity(
            assessorScore?.activityCompetencyScores?.[activityId],
            assessorScore?.activitySelectedScoreKeys?.[activityId],
            // Another centre with this activity has been scored too, so its levels may be here.
            participantDetails.data.assignments.some(
              a =>
                a.assessmentCenter.id !== assignment.assessmentCenter.id &&
                !!a.assessorScore &&
                a.activities.some(x => x.activityId === activityId)
            )
          );
          getCompetenciesForActivity(activityId, competency, assignment.competencies).forEach(
            ({ id, subCompetencyNames }) => {
              const unscored = Object.fromEntries(subCompetencyNames.map(subComp => [subComp, 0]));
              scores[id] = { ...unscored, ...scores[id] };
            }
          );
          centre.scores[activityId] = scores;
          centre.selectedKeys[activityId] = selectedKeys;
        });
        Object.assign(initialActivityScores, centre.scores);
        Object.assign(initialSelectedKeys, centre.selectedKeys);
      });

      // The same activity can be in two centres. The centre being scored wins.
      const target = targetAssignment && centreScores.current[targetAssignment.assessmentCenter.id];
      Object.assign(initialActivityScores, target?.scores);
      Object.assign(initialSelectedKeys, target?.selectedKeys);

      setCompetencyScores(initialScores);
      setActivityCompetencyScores(initialActivityScores);
      setActivitySelectedScoreKeys(initialSelectedKeys);
      setActivityComments(initialActivityComments);
      setActivitySubCompComments(initialActivitySubComp);
      setAssignmentSubCompComments(initialAssignmentSubComp);
      setScoreStatus(initialStatus);
      
      if (targetAssignment) {
        setSelectedAssignmentId(targetAssignment.assignmentId);
        if (targetAssignment.activities.length > 0) {
          setSelectedActivityId(targetAssignment.activities[0].activityId);
        }
      }
    }
  }, [participantDetails, assessmentCenterId, centreDetailsLoaded]);

  /** The assessor's activities in a centre, across every group the participant is in. */
  const activityIdsInCentre = (centreId: string) =>
    (participantDetails?.data.assignments ?? [])
      .filter(a => a.assessmentCenter.id === centreId)
      .flatMap(a => a.activities.map(x => x.activityId));

  /** Shows another centre, setting aside this one's scores, saved or not, for when it is shown again. */
  const selectCentre = (assignment: ParticipantDetails['data']['assignments'][number]) => {
    const current = participantDetails?.data.assignments.find(
      a => a.assignmentId === selectedAssignmentId
    );
    if (current) {
      const centreId = current.assessmentCenter.id;
      const ids = activityIdsInCentre(centreId);
      centreScores.current[centreId] = {
        scores: withCentreActivities(null, activityCompetencyScores, ids),
        selectedKeys: withCentreActivities(null, activitySelectedScoreKeys, ids),
      };
    }
    const next = centreScores.current[assignment.assessmentCenter.id];
    setActivityCompetencyScores(prev => ({ ...prev, ...next?.scores }));
    setActivitySelectedScoreKeys(prev => ({ ...prev, ...next?.selectedKeys }));
    setSelectedAssignmentId(assignment.assignmentId);
    if (assignment.activities.length > 0) {
      setSelectedActivityId(assignment.activities[0].activityId);
    }
  };

  const updateCompetencyScore = (assignmentId: string, competencyId: string, subCompetency: string, score: number) => {
    setCompetencyScores(prev => ({
      ...prev,
      [assignmentId]: {
        ...prev[assignmentId] || {},
      [competencyId]: {
          ...(prev[assignmentId]?.[competencyId] || {}),
        [subCompetency]: score
        }
      }
    }));
  };

  const updateActivityCompetencyScore = (activityId: string, competencyId: string, subCompetency: string, score: number, scoreKey?: string) => {
    console.log('updateActivityCompetencyScore called:', { activityId, competencyId, subCompetency, score, scoreKey });
    setActivityCompetencyScores(prev => ({
      ...prev,
      [activityId]: {
        ...prev[activityId] || {},
      [competencyId]: {
          ...(prev[activityId]?.[competencyId] || {}),
        [subCompetency]: score
        }
      }
    }));
    if (scoreKey) {
      console.log('Setting activitySelectedScoreKey:', { activityId, competencyId, subCompetency, scoreKey });
      setActivitySelectedScoreKeys(prev => ({
        ...prev,
        [activityId]: {
          ...(prev[activityId] || {}),
          [competencyId]: {
            ...(prev[activityId]?.[competencyId] || {}),
            [subCompetency]: scoreKey
          }
        }
      }));
    } else {
      console.log('No scoreKey provided for:', { activityId, competencyId, subCompetency });
    }
  };

  const setActivitySubCompComment = (
    activityId: string,
    competencyId: string,
    subComp: string,
    scoreKey: string,
    text: string
  ) => {
    setActivitySubCompComments(prev => ({
      ...prev,
      [activityId]: {
        ...prev[activityId],
        [competencyId]: {
          ...prev[activityId]?.[competencyId],
          [subComp]: {
            ...(prev[activityId]?.[competencyId]?.[subComp] || {}),
            [scoreKey]: text
          }
        }
      }
    }));
  };

  const setAssignmentSubCompComment = (
    assignmentId: string,
    competencyId: string,
    subComp: string,
    scoreKey: string,
    text: string
  ) => {
    setAssignmentSubCompComments(prev => ({
      ...prev,
      [assignmentId]: {
        ...prev[assignmentId],
        [competencyId]: {
          ...prev[assignmentId]?.[competencyId],
          [subComp]: {
            ...(prev[assignmentId]?.[competencyId]?.[subComp] || {}),
            [scoreKey]: text
          }
        }
      }
    }));
  };

  const handleSelectLevel = (
    activityId: string,
    competencyId: string,
    subComp: string,
    level: number,
    scoreKey: string
  ) => {
    // Carry a note typed before any level was picked over to the level now chosen,
    // but never overwrite a note that level already has.
    const existing = activitySubCompComments[activityId]?.[competencyId]?.[subComp];
    const pending = existing?.[NUMERIC_SCORE_COMMENT_KEY];
    if (pending && !existing?.[scoreKey]) {
      setActivitySubCompComment(activityId, competencyId, subComp, scoreKey, pending);
    }
    updateActivityCompetencyScore(activityId, competencyId, subComp, level, scoreKey);
  };

  const handleNumericChange = (
    activityId: string,
    competencyId: string,
    subComp: string,
    score: number
  ) => {
    updateActivityCompetencyScore(activityId, competencyId, subComp, score);
  };

  /** Notes key off the selected level; with nothing selected yet they land on the
   *  numeric key and get carried over by handleSelectLevel. */
  const handleNoteChange = (
    activityId: string,
    competencyId: string,
    subComp: string,
    value: string
  ) => {
    const scoreKey =
      activitySelectedScoreKeys[activityId]?.[competencyId]?.[subComp] ??
      NUMERIC_SCORE_COMMENT_KEY;
    setActivitySubCompComment(activityId, competencyId, subComp, scoreKey, value);
  };

  // ---------------------------------------------------------------------------
  // Observations — client-side only, so nothing below touches the score payload.
  // ---------------------------------------------------------------------------

  const addObservation = (
    activityId: string,
    text: string,
    timeSec: number | null,
    mapping: { competencyId: string; subCompetency: string } | null
  ) => {
    const observation: Observation = {
      id: createObservationId(),
      activityId,
      timeSec,
      text,
      competencyId: mapping?.competencyId ?? null,
      subCompetency: mapping?.subCompetency ?? null,
      createdAt: Date.now(),
      source: 'assessor',
    };
    setObservations((prev) => ({
      ...prev,
      [activityId]: [...(prev[activityId] || []), observation],
    }));
  };

  const editObservation = (activityId: string, observationId: string, text: string) => {
    setObservations((prev) => ({
      ...prev,
      [activityId]: (prev[activityId] || []).map((o) =>
        o.id === observationId ? { ...o, text } : o
      ),
    }));
  };

  const deleteObservation = (activityId: string, observationId: string) => {
    setObservations((prev) => ({
      ...prev,
      [activityId]: (prev[activityId] || []).filter((o) => o.id !== observationId),
    }));
  };

  const mapObservation = (
    activityId: string,
    observationId: string,
    mapping: { competencyId: string; subCompetency: string }
  ) => {
    setObservations((prev) => ({
      ...prev,
      [activityId]: (prev[activityId] || []).map((o) =>
        o.id === observationId
          ? { ...o, competencyId: mapping.competencyId, subCompetency: mapping.subCompetency }
          : o
      ),
    }));
  };

  const reportDescriptorKey = (activityId: string, competencyId: string, subComp: string) =>
    `${activityId}|${competencyId}|${subComp}`;

  const setReportDescriptor = (
    key: string,
    patch: Partial<{ text: string; include: boolean; edited: boolean }>
  ) => {
    setReportDescriptors((prev) => {
      const current = prev[key] ?? { text: '', include: true, edited: false };
      return { ...prev, [key]: { ...current, ...patch } };
    });
  };

  /** Competency progress for one activity in an assignment. */
  const activityProgressFor = (assignmentId: string, activityId: string) => {
    const assignment = participantDetails?.data?.assignments.find(
      a => a.assignmentId === assignmentId
    );
    const activity = assignment?.activities.find(a => a.activityId === activityId);
    if (!assignment || !activity) return { scored: 0, total: 0 };
    return getActivityProgress(
      getCompetenciesForActivity(activity.activityId, activity.competency, assignment.competencies),
      activitySelectedScoreKeys[activity.activityId],
      activityCompetencyScores[activity.activityId]
    );
  };

  const submitScores = async (assignmentId: string, status: 'DRAFT' | 'SUBMITTED') => {
    setError(null);

    if (!participantDetails?.data || !assessorId || !token) {
      setError('Missing required data for score submission');
      return;
    }

    // Submitting files only the activity on screen. Everything else stays a
    // draft the assessor can still come back to, so one click can no longer
    // file activities nobody has scored.
    const assignmentForSubmit = participantDetails.data.assignments.find(
      a => a.assignmentId === assignmentId
    );
    const submittingActivity = assignmentForSubmit?.activities.find(
      a => a.activityId === selectedActivityId
    );

    if (status === 'SUBMITTED') {
      if (!submittingActivity) {
        setError('Choose an activity before submitting.');
        return;
      }

      const activityName =
        submittingActivity.displayName || submittingActivity.activityDetail.name;
      const { scored, total } = activityProgressFor(assignmentId, submittingActivity.activityId);

      // An unscored competency is "not yet scored", never a zero, so it is
      // not filed at all — the assessor is told what is still missing.
      if (total > 0 && scored < total) {
        setError(
          `"${activityName}" has ${total - scored} of ${total} competencies still unscored. ` +
            'Score them, or use Save Draft to come back to it.'
        );
        return;
      }

      const remaining = (assignmentForSubmit?.activities || [])
        .filter(a => a.activityId !== submittingActivity.activityId)
        .filter(a => activityStatuses[a.activityId] !== 'SUBMITTED')
        .map(a => a.displayName || a.activityDetail.name);

      const ok = window.confirm(
        `Submit "${activityName}" for ${participantDetails.data.participant.name}?\n\n` +
          `This files ${scored} of ${total} competencies for this activity only. ` +
          'You will not be able to edit it afterwards.' +
          (remaining.length > 0
            ? `\n\nStill to score, and NOT submitted by this: \n${remaining
                .map(n => `  • ${n}`)
                .join('\n')}`
            : '\n\nThis is the last activity for this participant.')
      );
      if (!ok) return;
    }

    setIsSubmittingScore(true);
    setDraftStatus(status);

    try {
      const assignment = participantDetails.data.assignments.find(a => a.assignmentId === assignmentId);
      if (!assignment) {
        throw new Error('No assignment data available');
      }

      // Calculate competency-level averages
      const competencyAverages: Record<string, number> = {};
      console.log('Calculating competencyAverages for assignment:', assignmentId);
      console.log('activityCompetencyScores:', activityCompetencyScores);
      assignment.competencies.forEach(competency => {
        let sum = 0;
        let count = 0;
        assignment.activities.forEach(activity => {
          const assignedCompetencies = getCompetenciesForActivity(
            activity.activityId,
            activity.competency,
            assignment.competencies
          );
          const isCompetencyAssigned = assignedCompetencies.some(c => c.id === competency.id);
          if (isCompetencyAssigned) {
            const avg = averageSubCompetencyScores(
              competency.subCompetencyNames,
              activityCompetencyScores[activity.activityId]?.[competency.id]
            );
            console.log(`Competency ${competency.id} (${competency.competencyName}), Activity ${activity.activityId}, avg:`, avg);
            if (avg !== null) {
              sum += avg;
              count++;
            }
          }
        });
        if (count > 0) {
          competencyAverages[competency.id] = sum / count;
          console.log(`Final average for competency ${competency.id}:`, competencyAverages[competency.id]);
        } else {
          console.log(`No scores for competency ${competency.id}`);
        }
      });
      console.log('Final competencyAverages object:', competencyAverages);

      const savedRecord = assignment.assessorScore as AssessorScore | null;
      const centreActivityIds = activityIdsInCentre(assignment.assessmentCenter.id);

      const payload = {
        participantId: participantDetails.data.participant.id,
        assessorId: assessorId,
        assessmentCenterId: assignment.assessmentCenter.id,
        competencyScores: competencyScores[assignmentId] || {},
        activityCompetencyScores: withCentreActivities(
          savedRecord?.activityCompetencyScores,
          activityCompetencyScores,
          centreActivityIds
        ),
        activityComments: activityComments, // Include per-activity comments
        activitySubCompetencyComments: activitySubCompComments,
        assignmentSubCompetencyComments: assignmentSubCompComments[assignmentId] || {},
        overallComments: comments[assignmentId] || '',
        competencyAverages: competencyAverages, // Include competency-level averages
        // Descriptors as the assessor left them (edited wording included) and
        // the notes they captured, so the report can quote the assessor rather
        // than only the rubric's stock text. Both used to be lost on close.
        reportDescriptors: buildReportDescriptorsForSave(),
        observations,
        // Only the activity being submitted changes state; the server merges
        // this into whatever was submitted before.
        activityStatuses:
          status === 'SUBMITTED' && submittingActivity
            ? { [submittingActivity.activityId]: 'SUBMITTED' as const }
            : undefined,
        activitySelectedScoreKeys: withCentreActivities(
          savedRecord?.activitySelectedScoreKeys,
          activitySelectedScoreKeys,
          centreActivityIds
        ),
        assignmentSelectedScoreKeys: assignmentSelectedScoreKeys[assignmentId] || {}, // Include selected tick marks for assignment
        editReason: editMode ? editReason : undefined, // Include edit reason if in edit mode
        status: status
      };

      console.log('Submitting scores payload:', payload);

      // POST will auto-create or auto-update existing scores
      const response = await fetch('/api/assessors/scores', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      });

      const result = await response.json();
      console.log('API response after score submission:', result);

      if (result.success) {
        // Record what the assessor settled on against any AI suggestion, so
        // agreement can be measured later. Never blocks the submission.
        await Promise.all(
          Object.keys(aiSuggestions).map(activityId => recordAiOutcome(activityId))
        );
        setScoreStatus(prev => ({ ...prev, [assignmentId]: status }));

        if (status === 'DRAFT') {
          alert(`Scores saved as draft for ${assignment.assessmentCenter.displayName}!`);
          router.push('/assessor/assess');
        } else if (submittingActivity) {
          const submittedId = submittingActivity.activityId;
          setActivityStatuses(prev => ({ ...prev, [submittedId]: 'SUBMITTED' }));

          // Stay on the participant while they still have activities to score,
          // and move to the next one — being bounced to the list after each
          // activity is what made it tempting to submit everything at once.
          const nextActivity = (assignment.activities || []).find(
            a => a.activityId !== submittedId && activityStatuses[a.activityId] !== 'SUBMITTED'
          );

          if (nextActivity) {
            const nextName = nextActivity.displayName || nextActivity.activityDetail.name;
            alert(
              `"${submittingActivity.displayName || submittingActivity.activityDetail.name}" submitted.\n\n` +
                `Next: ${nextName}.`
            );
            setSelectedActivityId(nextActivity.activityId);
          } else {
            alert(
              `All activities submitted for ${participantDetails.data.participant.name}.`
            );
            router.push('/assessor/assess');
          }
        }
      } else {
        throw new Error(result.message || 'Failed to submit scores');
      }
    } catch (err) {
      console.error('Error submitting scores:', err);
      const reason = err instanceof Error ? err.message : 'unknown error';
      setError(
        `${status === 'DRAFT' ? 'Your draft was not saved' : 'Your scores were not submitted'} (${reason}). ` +
          'Your work is still on this page. Please try again.'
      );
    } finally {
      setIsSubmittingScore(false);
      setDraftStatus(null);
    }
  };

  const generateReport = async () => {
    setIsGenerating(true);
    setError(null);
    
    try {
      if (!participantDetails?.data || !assessorId || !token) {
        throw new Error('Missing required data for report generation');
      }

      const assignment = participantDetails.data.assignments[0];
      if (!assignment) {
        throw new Error('No assignment data available');
      }

      console.log('Generating PDF report...');
      
      // Call the report generation API with actual data
      const reportResponse = await fetch('/api/report-structures/generate-from-assessment-center', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          participantId: participantDetails.data.participant.id,
          assessorId: assessorId,
          assessmentCenterId: assignment.assessmentCenter.id,
          reportTemplateName: assignment.assessmentCenter.reportTemplateName,
          reportTemplateType: assignment.assessmentCenter.reportTemplateType,
        }),
      });

      if (!reportResponse.ok) {
        const errorData = await reportResponse.json().catch(() => ({ message: 'Failed to generate report' }));
        throw new Error(errorData.message || `Failed to generate report: ${reportResponse.status}`);
      }

      // This endpoint returns report *content* as JSON, not a PDF binary — the previous
      // `.blob()` wrote the raw API envelope to disk. Render it with the same builder the
      // admin download uses so both produce an identical document.
      const reportResult = await reportResponse.json();

      if (!reportResult.success || !reportResult.data) {
        throw new Error(reportResult.message || 'Failed to generate report');
      }

      const centerName =
        reportResult.data.assessmentCenter?.name ||
        reportResult.data.assessmentCenter?.displayName ||
        assignment.assessmentCenter.displayName ||
        assignment.assessmentCenter.name ||
        '';

      downloadParticipantReportPdf({
        reportContent: reportResult.data.reportContent,
        participantName:
          reportResult.data.participant?.name || participantDetails.data.participant.name,
        participantEmail:
          reportResult.data.participant?.email || participantDetails.data.participant.email,
        assessmentCenterName: centerName || 'N/A',
        assessmentCenterFileNamePart: centerName,
        reportName:
          reportResult.data.reportStructure?.reportName ||
          assignment.assessmentCenter.reportTemplateName ||
          'Report',
      });

      console.log('PDF report downloaded successfully');

    } catch (err) {
      const reason = err instanceof Error ? err.message : 'unknown error';
      setError(`The report was not generated (${reason}). Please try again.`);
      console.error('Error generating report:', err);
    } finally {
      setIsGenerating(false);
    }
  };

  const evaluateInterview = async () => {
    setIsEvaluating(true);
    setError(null);
    
    try {
      // Create a FormData object to send the video file
      const formData = new FormData();
      
      // Get the first video submission from activities
      const videoActivity = participantDetails?.data.assignments[0]?.activities.find(
        a => Boolean(a.submission) && (a.submission as { submissionType?: string })?.submissionType === 'VIDEO'
      );
      
      if (!videoActivity || !videoActivity.submission) {
        throw new Error('No video submission found for evaluation');
      }
      
      const submission = videoActivity.submission as { fileUrl?: string; fileName?: string };
      
      if (!submission.fileUrl) {
        throw new Error('Video file URL not available');
      }
      
      console.log('Fetching video file for evaluation from:', submission.fileUrl);
      
      // Fetch the video file from the submission URL
      const response = await fetch(toPlayableUrl(submission.fileUrl));
      
      if (!response.ok) {
        throw new Error(`Failed to fetch video file: ${response.status} ${response.statusText}`);
      }
      
      const videoBlob = await response.blob();
      console.log('Video blob size:', videoBlob.size, 'bytes');
      console.log('Video blob type:', videoBlob.type);
      
      // Create a proper File object with the correct name and type
      const videoFile = new File([videoBlob], submission.fileName || 'video.mp4', { 
        type: videoBlob.type || 'video/mp4',
        lastModified: Date.now()
      });
      
      console.log('Created video file:', videoFile.name, videoFile.size, 'bytes');
      
      // Append the video file to FormData
      formData.append('video', videoFile);
      
      console.log('FormData entries:');
      for (const pair of formData.entries()) {
        console.log(pair[0], pair[1]);
      }

      console.log('Making API call for evaluation...');
      
      // Use environment variable for API URL or default to localhost
      const evaluationApiUrl = process.env.NEXT_PUBLIC_EVALUATION_API_URL || 'http://127.0.0.1:5001/evaluate-interview';
      
      // Make the API call with proper headers
      const apiResponse = await fetch(evaluationApiUrl, {
        method: 'POST',
        body: formData,
        // Don't set Content-Type header - let the browser set it with boundary for FormData
      });

      console.log('API Response status:', apiResponse.status);

      if (!apiResponse.ok) {
        const errorText = await apiResponse.text();
        throw new Error(`API call failed: ${apiResponse.status} ${apiResponse.statusText} - ${errorText}`);
      }

      const result: EvaluationResponse = await apiResponse.json();
      console.log('API Response:', result);
      setEvaluationData(result);
      
    } catch (err) {
      setError(err instanceof Error ? err.message : 'An error occurred while evaluating the interview');
      console.error('Error evaluating interview:', err);
    } finally {
      setIsEvaluating(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center">
        <div className="text-center">
          <Loader2 className="h-8 w-8 animate-spin text-gray-700 mx-auto mb-3" />
          <p className="text-sm text-gray-600">Loading participant details...</p>
        </div>
      </div>
    );
  }

  if (loadError || !participantDetails || !participantDetails.data) {
    return (
      <div className="min-h-screen bg-gray-50 p-6">
        <div className="max-w-6xl mx-auto bg-white rounded-lg shadow-sm border border-gray-200 p-6">
          <h1 className="text-xl font-semibold mb-3 text-black">Error Loading Participant</h1>
          <p className="text-sm text-red-600 mb-4">{loadError || 'Invalid participant data received'}</p>
          <button
            onClick={() => router.back()}
            className="flex items-center gap-2 text-gray-700 hover:text-black text-sm"
          >
            <ArrowLeft size={16} />
            Go Back
          </button>
        </div>
      </div>
    );
  }

  return (
    // Fills the assessor shell's full-bleed main area so each column scrolls on its own.
    <div className="flex h-full min-h-[560px] flex-col overflow-hidden bg-gray-50">
      <div className="flex min-h-0 flex-1 flex-col">
        {/* Only show assignment selector if assessmentCenterId not provided and multiple assignments exist */}
        {!assessmentCenterId && participantDetails.data.assignments.length > 1 && (
          <div className="m-4 rounded-xl border border-gray-200 bg-white p-3 shadow-sm">
            <h3 className="text-sm font-semibold mb-2 text-black">Select Assessment Center</h3>
            <div className="flex gap-2 flex-wrap">
              {participantDetails.data.assignments.map((assignment) => (
                <button
                  key={assignment.assignmentId}
                  onClick={() => selectCentre(assignment)}
                  className={`px-3 py-1.5 rounded text-xs font-medium transition-colors ${
                    selectedAssignmentId === assignment.assignmentId
                      ? 'bg-black text-white'
                      : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
                  }`}
                >
                  {assignment.assessmentCenter.displayName}
                  <span className="ml-1.5 text-xs opacity-75">
                    ({assignment.submissionCount}/{assignment.totalActivities})
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Two-column layout */}
        {selectedAssignmentId && (() => {
          const selectedAssignment = participantDetails.data.assignments.find(
            a => a.assignmentId === selectedAssignmentId
          );
          
          if (!selectedAssignment) return null;

          const selectedActivity = selectedActivityId
            ? selectedAssignment.activities.find((a) => a.activityId === selectedActivityId)
            : undefined;

          // Some activities carry more than one competency.
          const activityCompetencies = selectedActivity
            ? getCompetenciesForActivity(
                selectedActivity.activityId,
                selectedActivity.competency,
                selectedAssignment.competencies
              )
            : [];
          const activeCompetencyIndex = Math.max(
            0,
            activityCompetencies.findIndex((c) => c.id === activeCompetencyId)
          );
          const activeCompetency = activityCompetencies[activeCompetencyIndex] ?? null;

          // Sorted copy — the state array must not be mutated during render.
          // One pass feeds both the header dropdown and the activity rail, so
          // the two cannot show different progress for the same activity.
          const railActivities: RailActivity[] = [...selectedAssignment.activities]
            .sort((a, b) => a.displayOrder - b.displayOrder)
            .map((activity) => {
              const competencies = getCompetenciesForActivity(
                activity.activityId,
                activity.competency,
                selectedAssignment.competencies
              );
              const { scored, total } = getActivityProgress(
                competencies,
                activitySelectedScoreKeys[activity.activityId],
                activityCompetencyScores[activity.activityId]
              );
              return {
                activityId: activity.activityId,
                label: activity.displayName || activity.activityDetail.name,
                typeLabel: readableActivityType(
                  activity.activityType,
                  activity.activityDetail.interactiveActivityType
                ),
                scored,
                total,
                submitted: activityStatuses[activity.activityId] === 'SUBMITTED',
              };
            });

          const activityOptions: TopBarActivity[] = railActivities.map((activity) => ({
            activityId: activity.activityId,
            label: activity.label,
            sublabel: `${activity.typeLabel} · ${activity.scored}/${activity.total} competencies scored`,
          }));

          const selectedActivityWithSubs = selectedActivity as ActivityWithSubmissions | undefined;
          // Fall back to the single `submission` when the API omitted `allSubmissions`, so an
          // activity can't read "Submitted" in the rail and "No submissions yet" here.
          const evidenceSubmissions: SubmissionRecord[] =
            selectedActivityWithSubs?.allSubmissions &&
            selectedActivityWithSubs.allSubmissions.length > 0
              ? (selectedActivityWithSubs.allSubmissions as SubmissionRecord[])
              : selectedActivity?.submission
                ? [selectedActivity.submission as SubmissionRecord]
                : [];

          const assignmentProgress = getActivityProgress(
            activityCompetencies,
            selectedActivity ? activitySelectedScoreKeys[selectedActivity.activityId] : undefined,
            selectedActivity ? activityCompetencyScores[selectedActivity.activityId] : undefined
          );
          // Status now belongs to the activity on screen, not the whole
          // assignment: submitting one must not lock the others. FINALIZED is
          // an admin action over the entire record, so it still locks everything.
          const assignmentFinalized = scoreStatus[selectedAssignmentId] === 'FINALIZED';
          const selectedActivitySubmitted =
            !!selectedActivityId && activityStatuses[selectedActivityId] === 'SUBMITTED';

          const lifecycleStatus: ScoreLifecycleStatus = assignmentFinalized
            ? 'FINALIZED'
            : selectedActivitySubmitted
              ? 'SUBMITTED'
              : 'DRAFT';

          const isScoringDisabled = (assignmentFinalized || selectedActivitySubmitted) && !editMode;

          // Next walks sub-competencies, then rolls into the next competency.
          const advanceSubCompetency = () => {
            if (!activeCompetency) return;
            const lastSub = activeCompetency.subCompetencyNames.length - 1;
            if (activeSubCompIndex < lastSub) {
              setActiveSubCompIndex(activeSubCompIndex + 1);
              return;
            }
            const nextCompetency = activityCompetencies[activeCompetencyIndex + 1];
            if (nextCompetency) {
              setActiveCompetencyId(nextCompetency.id);
              setActiveSubCompIndex(0);
            }
          };
          const isFinalSubCompetency =
            !!activeCompetency &&
            activeCompetencyIndex === activityCompetencies.length - 1 &&
            activeSubCompIndex === activeCompetency.subCompetencyNames.length - 1;
          const nextSubCompetencyLabel =
            activeCompetency &&
            activeSubCompIndex < activeCompetency.subCompetencyNames.length - 1
              ? 'Next Sub-Competency'
              : 'Next Competency';

          // ---- Scoring form + right rail figures (all derived from existing state) ----
          const activityId = selectedActivity?.activityId ?? '';
          const selectedKeysForActivity = selectedActivity
            ? activitySelectedScoreKeys[activityId]
            : undefined;
          const scoresForActivity = selectedActivity
            ? activityCompetencyScores[activityId]
            : undefined;

          const descriptionsFor = (competencyId: string) => (subComp: string) =>
            selectedActivity ? getScoreDescriptions(activityId, competencyId, subComp) : {};

          const competencyTotals = activityCompetencies.map((competency) => ({
            competency,
            totals: getCompetencyScoreTotals(
              competency,
              descriptionsFor(competency.id),
              selectedKeysForActivity?.[competency.id],
              scoresForActivity?.[competency.id]
            ),
          }));
          const overallTotals = sumScoreTotals(competencyTotals.map((c) => c.totals));
          const overallScore = toPercent(overallTotals.value, overallTotals.max);
          const subCompetencyProgress =
            overallTotals.total > 0 ? (overallTotals.scored / overallTotals.total) * 100 : 0;

          const progressCompetencies: ProgressCompetency[] = competencyTotals.map(
            ({ competency, totals }) => ({
              id: competency.id,
              name: competency.competencyName.split('\t')[0] || competency.competencyName,
              value: totals.value,
              max: totals.max,
            })
          );

          // ---- Observations (UI-only state) ----
          const activityObservations = selectedActivity ? observations[activityId] || [] : [];
          const observationSummary = summarizeObservations(activityObservations);
          const activeSubCompetency =
            activeCompetency?.subCompetencyNames[activeSubCompIndex] ?? null;
          const activeMapping =
            activeCompetency && activeSubCompetency
              ? { competencyId: activeCompetency.id, subCompetency: activeSubCompetency }
              : null;
          const activeMappingLabel = activeMapping
            ? `${activeCompetencyIndex + 1}.${activeSubCompIndex + 1} ${
                activeSubCompetency!.split('\t')[0] || activeSubCompetency
              }`
            : null;
          const observationLabels = (observation: Observation) => {
            if (!observation.competencyId || !observation.subCompetency) return null;
            const competency = activityCompetencies.find((c) => c.id === observation.competencyId);
            if (!competency) return null;
            return {
              competency: competency.competencyName.split('\t')[0] || competency.competencyName,
              subCompetency:
                observation.subCompetency.split('\t')[0] || observation.subCompetency,
            };
          };

          // ---- Report descriptors (UI-only; defaults to the selected rubric descriptor) ----
          const reportDescriptorFor = (subComp: string): ReportDescriptorState => {
            if (!selectedActivity || !activeCompetency) {
              return { text: '', include: true, edited: false };
            }
            const key = reportDescriptorKey(activityId, activeCompetency.id, subComp);
            const stored = reportDescriptors[key];
            const scoreKey = selectedKeysForActivity?.[activeCompetency.id]?.[subComp];
            const generated = scoreKey
              ? getScoreDescriptions(activityId, activeCompetency.id, subComp)[scoreKey] || ''
              : '';
            if (!stored) return { text: generated, include: true, edited: false };
            return {
              text: stored.edited ? stored.text : generated,
              include: stored.include,
              edited: stored.edited,
            };
          };

          // ---- Evidence header details ----
          const activeSubmission =
            evidenceSubmissions.find((s) => s.id === activeSubmissionId) ?? evidenceSubmissions[0];
          const submissionStamp = activeSubmission?.submittedAt || activeSubmission?.createdAt;
          const submissionDate = submissionStamp ? new Date(submissionStamp) : null;
          const submissionLabel = activeSubmission
            ? `${readableSubmissionType(activeSubmission.submissionType)}${
                evidenceSubmissions.length > 1 ? ` (${evidenceSubmissions.length})` : ''
              }`
            : 'Not submitted';
          const submissionSubLabel = activeSubmission
            ? submissionDate && !Number.isNaN(submissionDate.getTime())
              ? `Submitted ${submissionDate.toLocaleString()}`
              : activeSubmission.fileName || '—'
            : 'Awaiting participant submission';

          // ---- Final summary modal rows ----
          const storedAverages = competencyAverages[selectedAssignmentId] || {};
          const summaryRows: FinalSummaryRow[] = selectedAssignment.competencies.map(
            (competency) => {
              const [name, ...descriptionParts] = competency.competencyName.split('\t');
              const carryingActivities = selectedAssignment.activities.filter((activity) =>
                getCompetenciesForActivity(
                  activity.activityId,
                  activity.competency,
                  selectedAssignment.competencies
                ).some((c) => c.id === competency.id)
              );

              // The marks on screen are the source of truth, not the stored
              // roll-up. That roll-up was written by an earlier version that
              // divided by every sub-competency in the competency and counted
              // an unscored one as nought, so a competency an exercise does not
              // assess pulled the rating down — and the figure here disagreed
              // with the one the report showed. Recomputing keeps the two in
              // step and corrects submissions saved before the fix. The stored
              // value is only used if nothing was scored locally.
              let sum = 0;
              let count = 0;
              carryingActivities.forEach((activity) => {
                const avg = averageSubCompetencyScores(
                  competency.subCompetencyNames,
                  activityCompetencyScores[activity.activityId]?.[competency.id]
                );
                if (avg !== null) {
                  sum += avg;
                  count++;
                }
              });
              const average: number | null =
                count > 0 ? sum / count : (storedAverages[competency.id] ?? null);

              // Points available per sub-competency, so the bar scales to the rubric in use.
              const maxes = competency.subCompetencyNames.map((subComp) => {
                const rubricActivityId =
                  getFirstActivityIdWithRubric(selectedAssignment, competency.id, subComp) ??
                  carryingActivities[0]?.activityId;
                const descriptions = rubricActivityId
                  ? getScoreDescriptions(rubricActivityId, competency.id, subComp)
                  : {};
                return getSubCompetencyScore(descriptions, undefined, undefined).max;
              });
              const max =
                maxes.length > 0 ? maxes.reduce((a, b) => a + b, 0) / maxes.length : 0;

              const complete =
                carryingActivities.length > 0 &&
                carryingActivities.every(
                  (activity) =>
                    getCompetencyProgress(
                      competency,
                      activitySelectedScoreKeys[activity.activityId],
                      activityCompetencyScores[activity.activityId]
                    ).complete
                );

              return {
                id: competency.id,
                name: name || competency.competencyName,
                description: descriptionParts.join(' ').trim(),
                complete,
                activityCount: carryingActivities.length,
                average,
                max,
              };
            }
          );

          return (
        <div className="flex min-h-0 flex-1 flex-col">
                <ScoringTopBar
                  centerName={
                    selectedAssignment.assessmentCenter.displayName ||
                    selectedAssignment.assessmentCenter.name
                  }
                  assessorName={participantDetails.data.assessor?.name || ''}
                  participantName={participantDetails.data.participant.name}
                  participantId={participantDetails.data.participant.id}
                  activities={activityOptions}
                  selectedActivityId={selectedActivityId}
                  onSelectActivity={setSelectedActivityId}
                  activityTitle={
                    selectedActivity
                      ? selectedActivity.displayName || selectedActivity.activityDetail.name
                      : ''
                  }
                  activityTypeLabel={
                    selectedActivity
                      ? `Type: ${readableActivityType(
                          selectedActivity.activityType,
                          selectedActivity.activityDetail.interactiveActivityType
                        )}`
                      : 'Select an activity'
                  }
                  submissionLabel={submissionLabel}
                  submissionSubLabel={submissionSubLabel}
                  lifecycleStatus={lifecycleStatus}
                  progressStatus={deriveProgressStatus(
                    assignmentProgress.scored,
                    assignmentProgress.total
                  )}
                  scoredCompetencies={assignmentProgress.scored}
                  totalCompetencies={assignmentProgress.total}
                  readOnly={isScoringDisabled}
                  editMode={editMode}
                  editReason={editReason}
                  onEditReasonChange={setEditReason}
                  isSubmitting={isSubmittingScore && draftStatus === 'SUBMITTED'}
                  isSavingDraft={isSubmittingScore && draftStatus === 'DRAFT'}
                  onBack={() => router.back()}
                  onSaveDraft={() => submitScores(selectedAssignmentId, 'DRAFT')}
                  onSubmit={() => submitScores(selectedAssignmentId, 'SUBMITTED')}
                />

                <ActivityRail
                  activities={railActivities}
                  selectedActivityId={selectedActivityId}
                  onSelectActivity={setSelectedActivityId}
                  lifecycleStatus={lifecycleStatus}
                  participantName={participantDetails.data.participant.name}
                />

                {error && (
                  <div role="alert" className="border-b border-red-200 bg-red-50 px-4 py-2.5">
                    <p className="text-xs text-red-800">{error}</p>
                  </div>
                )}

                {/* Evidence · Scoring form · Progress */}
                <div className="scrollbar-thin flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4 xl:flex-row xl:items-stretch xl:overflow-hidden">
                  {/* Evidence + observations */}
                  <div className="flex min-h-[420px] w-full flex-col xl:min-h-0 xl:w-[36%] xl:flex-shrink-0">
                    {selectedActivity ? (
                      <EvidencePanel
                        activityLabel={
                          selectedActivity.displayName || selectedActivity.activityDetail.name
                        }
                        activityType={selectedActivity.activityType}
                        submissions={evidenceSubmissions}
                        activeSubmissionId={activeSubmissionId}
                        onSelectSubmission={setActiveSubmissionId}
                        observations={activityObservations}
                        disabled={isScoringDisabled}
                        activeMappingLabel={activeMappingLabel}
                        labelsFor={observationLabels}
                        onAddObservation={(text, timeSec, mapToActive) =>
                          addObservation(
                            activityId,
                            text,
                            timeSec,
                            mapToActive ? activeMapping : null
                          )
                        }
                        onEditObservation={(id, text) => editObservation(activityId, id, text)}
                        onDeleteObservation={(id) => deleteObservation(activityId, id)}
                        onMapObservationToActive={(id) => {
                          if (activeMapping) mapObservation(activityId, id, activeMapping);
                        }}
                      />
                    ) : (
                      <div className="rounded-xl border border-gray-200 bg-white p-6 text-center text-sm text-gray-500">
                        Select an activity to review its evidence.
                      </div>
                    )}
                  </div>

                  {/* Scoring form */}
                  <div className="flex min-h-[420px] min-w-0 flex-1 flex-col xl:min-h-0">
                    {selectedActivity && !isScoringDisabled && (
                      <div className="mb-2 rounded-lg border border-violet-200 bg-white p-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="text-xs text-gray-600">
                            Let AI read the submission and propose a level for each sub-competency. You decide.
                          </p>
                          <button
                            type="button"
                            onClick={() => runAiSuggestions(activityId)}
                            disabled={aiRunning}
                            className="rounded-md bg-violet-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-violet-700 disabled:opacity-60"
                          >
                            {aiRunning ? 'Reading the submission…' : 'AI suggest scores'}
                          </button>
                        </div>
                        {aiRunning && (
                          <p className="mt-1.5 text-xs text-gray-500">
                            This takes around half a minute for a full activity.
                          </p>
                        )}
                        {aiError && <p className="mt-1.5 text-xs font-medium text-red-600">{aiError}</p>}
                        {aiWarnings.map((warning) => (
                          <p key={warning} className="mt-1.5 text-xs font-medium text-amber-700">
                            {warning}
                          </p>
                        ))}
                      </div>
                    )}
                    {activeCompetency && selectedActivity ? (
                      <ScoringForm
                        competency={activeCompetency}
                        competencyIndex={activeCompetencyIndex}
                        competencyCount={activityCompetencies.length}
                        activeSubCompIndex={activeSubCompIndex}
                        onActiveSubCompChange={setActiveSubCompIndex}
                        scoreDescriptionsFor={descriptionsFor(activeCompetency.id)}
                        scores={scoresForActivity?.[activeCompetency.id]}
                        selectedKeys={selectedKeysForActivity?.[activeCompetency.id]}
                        notes={activitySubCompComments[activityId]?.[activeCompetency.id]}
                        disabled={isScoringDisabled}
                        observationsFor={(sub) =>
                          observationsForSubCompetency(
                            activityObservations,
                            activeCompetency.id,
                            sub
                          )
                        }
                        aiSuggestionFor={(sub) => aiSuggestionFor(activityId, activeCompetency.id, sub)}
                        onUseSuggestion={(sub, level, scoreKey) =>
                          handleSelectLevel(activityId, activeCompetency.id, sub, level, scoreKey)
                        }
                        onDismissSuggestion={(sub) =>
                          setAiDismissed(prev => ({
                            ...prev,
                            [`${activityId}::${activeCompetency.id}::${sub}`]: true,
                          }))
                        }
                        reportDescriptorFor={reportDescriptorFor}
                        onReportDescriptorChange={(sub, text) =>
                          setReportDescriptor(
                            reportDescriptorKey(activityId, activeCompetency.id, sub),
                            { text, edited: true }
                          )
                        }
                        onReportDescriptorReset={(sub) =>
                          setReportDescriptor(
                            reportDescriptorKey(activityId, activeCompetency.id, sub),
                            { text: '', edited: false }
                          )
                        }
                        onReportDescriptorIncludeChange={(sub, include) =>
                          setReportDescriptor(
                            reportDescriptorKey(activityId, activeCompetency.id, sub),
                            { include }
                          )
                        }
                        onSelectLevel={(sub, level, scoreKey) =>
                          handleSelectLevel(activityId, activeCompetency.id, sub, level, scoreKey)
                        }
                        onNumericChange={(sub, score) =>
                          handleNumericChange(activityId, activeCompetency.id, sub, score)
                        }
                        onNoteChange={(sub, value) =>
                          handleNoteChange(activityId, activeCompetency.id, sub, value)
                        }
                        onNext={advanceSubCompetency}
                        nextLabel={nextSubCompetencyLabel}
                        nextDisabled={isFinalSubCompetency}
                      />
                    ) : (
                      <div className="rounded-xl border border-gray-200 bg-white p-6 text-center text-sm text-gray-500">
                        No competencies are configured for this activity.
                      </div>
                    )}
                  </div>

                  {/* Overall progress */}
                  <div className="flex min-h-[360px] w-full flex-col xl:min-h-0 xl:w-72 xl:flex-shrink-0">
                    <ProgressSidebar
                      progressPercent={subCompetencyProgress}
                      overallScore={overallScore}
                      competencies={progressCompetencies}
                      activeCompetencyId={activeCompetency?.id ?? null}
                      onSelectCompetency={(id) => {
                        setActiveCompetencyId(id);
                        setActiveSubCompIndex(0);
                      }}
                      observationSummary={observationSummary}
                      onViewFinalSummary={() => setSummaryOpen(true)}
                      isGenerating={isGenerating}
                      isEvaluating={isEvaluating}
                      onGenerateReport={generateReport}
                      onEvaluate={evaluateInterview}
                    />
                  </div>
                </div>

                {evaluationData && (
                  <div className="scrollbar-thin max-h-[40vh] flex-shrink-0 overflow-y-auto border-t border-gray-200 bg-gray-50 px-4 pb-4">
                    <EvaluationResults data={evaluationData} />
                  </div>
                )}

                <FinalSummaryModal
                  open={summaryOpen}
                  participantName={participantDetails.data.participant.name}
                  rows={summaryRows}
                  isGenerating={isGenerating}
                  error={error}
                  onClose={() => setSummaryOpen(false)}
                  onGenerateReport={generateReport}
                />
        </div>
          );
        })()}
      </div>
    </div>
  );
};

export default AssessmentDetail;