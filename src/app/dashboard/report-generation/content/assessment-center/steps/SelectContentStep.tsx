import React, { useState, useEffect, useRef, useMemo, useCallback } from "react";
import { Copy, Loader2, Trash2 } from "lucide-react";
import { useAssessmentForm } from '../create/context';
import type { ActivityPhase, CentreType } from '../create/context';
import BarsImportPanel from '../BarsImportPanel';
import { useAuth } from '@/context/AuthContext';
import { appendCopiedColumn, exercisesInBothPhases, removeColumn } from '@/lib/centreActivities';
import { API_BASE_URL_WITH_API } from '../../../../../../lib/apiConfig';
import {
  ACTIVITY_CATEGORIES,
  INBOX_CATEGORY,
  INTERACTION_ACTIVITY_TYPES_WITH_LEGACY,
  interactionTypeBadge,
} from '@/lib/activityTaxonomy';

const CENTRE_TYPES: { value: CentreType; label: string; hint: string }[] = [
  {
    value: 'ASSESSMENT',
    label: 'Assessment centre',
    hint: 'A one-time assessment. Each competency gets one score.',
  },
  {
    value: 'DEVELOPMENT',
    label: 'Development centre',
    hint: 'A pre-assessment, then training, then a post-assessment, all in this centre. Reports compare Pre and Post.',
  },
];

const PHASES: { value: ActivityPhase; label: string }[] = [
  { value: 'PRE', label: 'Pre' },
  { value: 'POST', label: 'Post' },
];

const activityTypes = ACTIVITY_CATEGORIES.map((category) => ({
  value: category.value as string,
  label: category.label,
}));

const interactiveActivityTypeFilters = [
  { value: "", label: "All Types" },
  ...INTERACTION_ACTIVITY_TYPES_WITH_LEGACY,
];

const getInteractiveActivityTypeLabel = (type?: string) => interactionTypeBadge(type);

const initialActivity = {
  activityType: "",
  activityContent: "",
  displayName: "",
  displayInstructions: "",
};

interface CaseStudy {
  id: string;
  name: string;
  interactiveActivityType?: string;
}

interface InboxActivity {
  id: string;
  name: string;
  interactiveActivityType?: string;
}

const SelectContentStep: React.FC = () => {
  const context = useAssessmentForm();
  if (!context) {
    throw new Error('SelectContentStep must be used within AssessmentFormContext');
  }
  const { formData, updateFormData } = context;

  const { token } = useAuth();

  // Basic assessment center fields - use formData directly to prevent circular updates
  const [contentOptions, setContentOptions] = useState<{ [key: string]: { value: string; label: string; interactiveActivityType?: string }[] }>({});
  const [loading] = useState(false);
  const [error, setError] = useState("");
  // Track filter per activity row
  const [activityFilters, setActivityFilters] = useState<{ [key: number]: string }>({});

  // Use refs to prevent infinite loops
  // const isUpdatingFormData = useRef(false);

  // Memoize activity types to prevent unnecessary re-renders
  const activityTypesString = useMemo(() => {
    return formData.activities?.map(a => a.activityType).filter(Boolean).sort().join(',') || '';
  }, [formData.activities]);

  // Track which activity types are currently being fetched to prevent duplicates
  const fetchingTypes = useRef<Set<string>>(new Set());

  // Log when step is saved/next is clicked
  useEffect(() => {
    const handleStepSave = () => {
      try {
        const currentActivities = formData.activities || [];
        const mapped = currentActivities.map((a, i) => ({
          activityType: a.activityType,
          activityId: a.activityContent,
          displayOrder: i + 1,
          displayName: a.displayName,
          displayInstructions: a.displayInstructions,
        }));
        console.log('=== SELECT CONTENT STEP SAVED ===');
        console.log('Current activities:', mapped);
        console.log('Step validation:', {
          hasActivities: currentActivities.length > 0,
          allTypesSelected: currentActivities.every(a => a.activityType),
          allContentSelected: currentActivities.every(a => a.activityContent),
          allNamesFilled: currentActivities.every(a => a.displayName),
          allInstructionsFilled: currentActivities.every(a => a.displayInstructions)
        });
      } catch {}
    };

    // Listen for step save events
    window.addEventListener('step-save', handleStepSave);
    return () => window.removeEventListener('step-save', handleStepSave);
  }, [formData.activities]);

  // Fetch content options when activity types change - only run when necessary
  useEffect(() => {
    // Only run if we have activities and a token
    const currentActivities = formData.activities || [];
    if (currentActivities.length === 0 || !token) return;

    const fetchContent = async (type: string) => {
      // Prevent duplicate requests for the same type
      if (fetchingTypes.current.has(type)) {
        console.log(`[SelectContentStep] Already fetching for type: ${type}`);
        return;
      }

      // Don't fetch if already have options for this type
      if (contentOptions[type] && contentOptions[type].length > 0) {
        console.log(`[SelectContentStep] Already have options for type: ${type}`);
        return;
      }

      fetchingTypes.current.add(type);
      console.log(`[SelectContentStep] Starting fetch for type: ${type}`);

      try {
        let url = "";
        if (type === "case-study") {
          url = `${API_BASE_URL_WITH_API}/case-studies?page=1&limit=10`;
        } else if (type === "inbox-activity") {
          url = `${API_BASE_URL_WITH_API}/inbox-activities?page=1&limit=10`;
        } else {
          setContentOptions((prev) => ({ ...prev, [type]: [] }));
          fetchingTypes.current.delete(type);
          return;
        }

        const res = await fetch(url, {
          headers: {
            Authorization: token ? `Bearer ${token}` : '',
          },
        });
        const data = await res.json();
        let options: { value: string; label: string; interactiveActivityType?: string }[] = [];
        if (type === "case-study" && data?.data?.caseStudies) {
          options = data.data.caseStudies.map((cs: CaseStudy) => ({ 
            value: cs.id, 
            label: cs.name,
            interactiveActivityType: cs.interactiveActivityType 
          }));
        } else if (type === "inbox-activity" && data?.data?.inboxActivities) {
          options = data.data.inboxActivities.map((ia: InboxActivity) => ({ 
            value: ia.id, 
            label: ia.name,
            interactiveActivityType: ia.interactiveActivityType
          }));
        }
        setContentOptions((prev) => ({ ...prev, [type]: options }));
        console.log(`[SelectContentStep] Successfully fetched ${options.length} options for ${type}`);
      } catch (error) {
        console.error(`[SelectContentStep] Error fetching ${type}:`, error);
        setError("Failed to fetch content options");
      } finally {
        fetchingTypes.current.delete(type);
      }
    };

    // Get unique activity types that need fetching
    const uniqueTypes = [...new Set(currentActivities.map(a => a.activityType).filter(Boolean))];
    const typesToFetch = uniqueTypes.filter(type => !contentOptions[type]);

    console.log(`[SelectContentStep] Current activity types: [${activityTypesString}]`);
    console.log(`[SelectContentStep] Types to fetch: [${typesToFetch.join(', ')}]`);

    // Fetch content for each unique activity type that hasn't been fetched yet
    if (typesToFetch.length > 0) {
      typesToFetch.forEach(fetchContent);
    }

    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activityTypesString, token, formData.activities]); // Depend on formData.activities

  // Fetch activity details when activity content is selected
  // const fetchActivityDetails = useCallback(async (activityId: string, activityType: string) => {
  //   if (!activityId || !token || loading) {
  //     console.log(`[SelectContentStep] Skipping fetchActivityDetails: activityId=${activityId}, token=${!!token}, loading=${loading}`);
  //     return;
  //   }

  //   console.log(`[SelectContentStep] Fetching activity details for ${activityType}/${activityId}`);
  //   try {
  //     setLoading(true);
  //     const endpoint = activityType === 'case-study'
  //       ? `${API_BASE_URL_WITH_API}/case-studies/${activityId}`
  //       : `${API_BASE_URL_WITH_API}/inbox-activities/${activityId}`;

  //     const response = await fetch(endpoint, {
  //       headers: {
  //         'Authorization': `Bearer ${token}`,
  //         'Content-Type': 'application/json',
  //       },
  //     });

  //     if (response.ok) {
  //       const result = await response.json();
  //       if (result.success && result.data) {
  //         console.log(`[SelectContentStep] Fetched activity details:`, result.data);
  //         // Don't auto-populate any fields - let user enter manually
  //       }
  //     } else {
  //       console.error(`[SelectContentStep] Failed to fetch activity details: ${response.status}`);
  //     }
  //   } catch (error) {
  //     console.error('Error fetching activity details:', error);
  //   } finally {
  //     setLoading(false);
  //   }
  // }, [token, loading]);

  const handleAdd = useCallback(() => {
    const newActivities = [...(formData.activities || []), { ...initialActivity }];
    console.log('[SelectContentStep] Adding new activity:', newActivities);
    updateFormData('activities', newActivities);
  }, [formData.activities, updateFormData]);

  const centreType: CentreType = formData.centreType === 'DEVELOPMENT' ? 'DEVELOPMENT' : 'ASSESSMENT';
  const isDevelopment = centreType === 'DEVELOPMENT';
  const [duplicating, setDuplicating] = useState<number | null>(null);

  const setPhase = useCallback((idx: number, phase: ActivityPhase) => {
    const next = [...(formData.activities || [])];
    if (!next[idx]) return;
    next[idx] = { ...next[idx], phase };
    updateFormData('activities', next);
  }, [formData.activities, updateFormData]);

  /**
   * Runs the same exercise after training: copies it (submissions and marks
   * name an activity by its exercise, so the two halves need separate
   * exercises), adds the copy tagged Post, and gives it the original's
   * competencies and rubric so nothing is set up twice.
   */
  const handleDuplicateAsPost = useCallback(async (idx: number) => {
    const source = formData.activities?.[idx];
    if (!source?.activityContent) return;
    const path = source.activityType === INBOX_CATEGORY ? 'inbox-activities' : 'case-studies';
    setDuplicating(idx);
    setError('');
    try {
      const res = await fetch(`${API_BASE_URL_WITH_API}/${path}/${source.activityContent}/duplicate`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ suffix: 'Post' }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.data?.id) throw new Error(json?.message || `The server answered ${res.status}.`);
      const copy = json.data as { id: string; name: string };

      const sourceOption = (contentOptions[source.activityType] || []).find(o => o.value === source.activityContent);
      setContentOptions(prev => ({
        ...prev,
        [source.activityType]: [
          ...(prev[source.activityType] || []),
          { value: copy.id, label: copy.name, interactiveActivityType: sourceOption?.interactiveActivityType },
        ],
      }));

      const activities = formData.activities || [];
      updateFormData('activities', [
        ...activities,
        {
          ...source,
          id: copy.id,
          name: copy.name,
          activityContent: copy.id,
          displayName: source.displayName ? `${source.displayName} (Post)` : copy.name,
          phase: 'POST' as ActivityPhase,
        },
      ]);
      // The copy is the last column of the competency grid: tick the same
      // competencies as the original.
      if (Array.isArray(formData.matrix) && formData.matrix.length > 0) {
        updateFormData('matrix', appendCopiedColumn(formData.matrix, activities.length, idx));
      }
      const rubric = formData.descriptors?.[source.activityContent];
      if (rubric) {
        updateFormData('descriptors', { ...(formData.descriptors || {}), [copy.id]: rubric });
      }
    } catch (e) {
      setError(`Could not duplicate the activity as Post. ${e instanceof Error ? e.message : ''} Try again.`.trim());
    } finally {
      setDuplicating(null);
    }
  }, [contentOptions, formData.activities, formData.descriptors, formData.matrix, token, updateFormData]);

  const handleRemove = useCallback((idx: number) => {
    const newActivities = (formData.activities || []).filter((_, i) => i !== idx);
    console.log('[SelectContentStep] Removing activity at index:', idx);
    updateFormData('activities', newActivities);
    if (Array.isArray(formData.matrix) && formData.matrix.length > 0) {
      updateFormData('matrix', removeColumn(formData.matrix, idx));
    }
  }, [formData.activities, formData.matrix, updateFormData]);

  const inBothPhases = useMemo(
    () => (isDevelopment ? exercisesInBothPhases(formData.activities || []) : new Set<string>()),
    [isDevelopment, formData.activities]
  );

  return (
    <div>
      <h2 className="text-xl font-bold text-gray-900 mb-5">Assessment Center Details</h2>

      <BarsImportPanel />
      
      {/* Basic Assessment Center Information */}
      <div className="mb-6 p-5 bg-gradient-to-r from-gray-50 to-gray-100 rounded-lg border border-gray-200">
        <h3 className="text-base font-semibold text-gray-900 mb-3">Basic Information</h3>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-sm font-medium mb-1.5 text-gray-700">Assessment Center Name</label>
            <input
              type="text"
              value={formData.name || ''}
              onChange={(e) => {
                console.log('[SelectContentStep] Name changed:', e.target.value);
                updateFormData('name', e.target.value);
              }}
              placeholder="Enter assessment center name"
              className="w-full px-3 py-2 border border-gray-300 rounded-lg text-gray-900 bg-white focus:outline-none focus:ring-2 focus:ring-gray-900 focus:border-transparent transition-all"
            />
          </div>
        </div>

        <fieldset className="mt-5">
          <legend className="block text-sm font-medium mb-1.5 text-gray-700">Centre type</legend>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {CENTRE_TYPES.map(option => {
              const selected = centreType === option.value;
              return (
                <label
                  key={option.value}
                  className={`flex cursor-pointer items-start gap-3 rounded-lg border bg-white px-4 py-3 transition-colors focus-within:ring-2 focus-within:ring-gray-900 ${
                    selected ? 'border-gray-900' : 'border-gray-300 hover:border-gray-400'
                  }`}
                >
                  <input
                    type="radio"
                    name="centre-type"
                    value={option.value}
                    checked={selected}
                    onChange={() => updateFormData('centreType', option.value)}
                    className="mt-1 h-4 w-4 accent-gray-900"
                  />
                  <span>
                    <span className="block text-sm font-semibold text-gray-900">{option.label}</span>
                    <span className="block text-sm text-gray-600 mt-0.5">{option.hint}</span>
                  </span>
                </label>
              );
            })}
          </div>
          {formData.savedCentreType && formData.savedCentreType !== centreType && (
            <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900" role="status">
              {centreType === 'DEVELOPMENT'
                ? 'This centre was saved as an assessment centre. Once it is a development centre, its scores are shown as Pre and Post, '
                : 'This centre was saved as a development centre. Once it is an assessment centre, it shows one score per competency and no Pre or Post, '}
              and any choices made between uploaded and app scores are asked for again at the next upload.
            </p>
          )}
        </fieldset>
      </div>

      <h2 className="text-xl font-bold text-gray-900 mb-1">Select Activity and Content</h2>
      <p className="text-sm text-gray-600 mb-5">
        {isDevelopment
          ? 'Tag each activity Pre (before training) or Post (after training). To run the same exercise twice, duplicate it as Post.'
          : 'Choose the activities participants complete.'}
      </p>
      {error && (
        <div className="mb-4 p-3 bg-red-50 border border-red-200 text-red-700 rounded-lg text-sm">
          {error}
        </div>
      )}
      <div className="flex flex-col gap-4">
        {(formData.activities || []).map((activity, idx) => (
          <div key={idx} className="p-4 bg-gray-50 rounded-lg border border-gray-200">
            <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
              <div>
                <label className="block text-sm font-medium mb-1.5 text-gray-700 flex items-center gap-1">
                  Select Activity
                  <span className="text-gray-400 text-xs cursor-help" title="Choose the type of activity">?</span>
                </label>
                <select
                  value={activity.activityType || ''}
                  onChange={e => {
                    console.log(`[SelectContentStep] Activity type changed for idx ${idx}:`, e.target.value);
                    const newActivities = [...(formData.activities || [])];
                    if (newActivities[idx]) {
                      newActivities[idx] = { ...newActivities[idx], activityType: e.target.value, activityContent: '' };
                      updateFormData('activities', newActivities);
                    }
                  }}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg text-gray-900 bg-white focus:outline-none focus:ring-2 focus:ring-gray-900 focus:border-transparent transition-all"
                >
                  <option value="">Select Type</option>
                  {activityTypes.map(opt => (
                    <option key={opt.value} value={opt.value}>{opt.label}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium mb-1.5 text-gray-700 flex items-center gap-1">
                  Select Activity Content
                  <span className="text-gray-400 text-xs cursor-help" title="Choose the specific content">?</span>
                </label>
                {/* Filter dropdown for Interaction Activities */}
                {activity.activityType === 'case-study' && (
                  <div className="mb-2">
                    <select
                      value={activityFilters[idx] || ''}
                      onChange={e => {
                        console.log(`[SelectContentStep] Filter changed for idx ${idx}:`, e.target.value);
                        setActivityFilters(prev => ({ ...prev, [idx]: e.target.value }));
                      }}
                      className="w-full px-3 py-1.5 border border-gray-200 rounded-md text-sm text-gray-700 bg-gray-50 focus:outline-none focus:ring-1 focus:ring-gray-400 focus:border-transparent transition-all"
                    >
                      {interactiveActivityTypeFilters.map(filter => (
                        <option key={filter.value} value={filter.value}>{filter.label}</option>
                      ))}
                    </select>
                  </div>
                )}
                <select
                  value={activity.activityContent || ''}
                  onChange={e => {
                    console.log(`[SelectContentStep] Activity content changed for idx ${idx}:`, e.target.value);
                    const newActivities = [...(formData.activities || [])];
                    if (newActivities[idx]) {
                      // Also persist interactiveActivityType from the picked option,
                      // so downstream steps (ParticipantAssessorManagementStep) can
                      // show the interaction sub-type label correctly.
                      const opts = contentOptions[activity.activityType] || [];
                      const picked = opts.find(o => o.value === e.target.value);
                      newActivities[idx] = {
                        ...newActivities[idx],
                        activityContent: e.target.value,
                        interactiveActivityType: picked?.interactiveActivityType,
                      };
                      updateFormData('activities', newActivities);
                    }
                  }}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg text-gray-900 bg-white focus:outline-none focus:ring-2 focus:ring-gray-900 focus:border-transparent transition-all disabled:bg-gray-100 disabled:cursor-not-allowed"
                  disabled={!activity.activityType || loading}
                >
                  <option value="">Select Content</option>
                  {(() => {
                    const allOptions = contentOptions[activity.activityType] || [];
                    const currentFilter = activityFilters[idx] || '';
                    
                    // Filter options based on activity type filter
                    const filteredOptions = allOptions.filter(opt => {
                      // Apply filter only for case-study (Interaction Activities)
                      if (activity.activityType !== 'case-study') return true;
                      if (!currentFilter) return true;
                      return opt.interactiveActivityType === currentFilter;
                    });
                    
                    // Always include the currently selected option even if it doesn't match the filter
                    const selectedOption = allOptions.find(opt => opt.value === activity.activityContent);
                    const selectedNotInFiltered = selectedOption && !filteredOptions.some(opt => opt.value === activity.activityContent);
                    
                    // Combine: selected option (if not in filtered) + filtered options
                    const displayOptions = selectedNotInFiltered 
                      ? [selectedOption, ...filteredOptions]
                      : filteredOptions;
                    
                    return displayOptions.map(opt => {
                      const typeLabel = getInteractiveActivityTypeLabel(opt.interactiveActivityType);
                      return (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}{typeLabel ? ` [${typeLabel.label}]` : ''}
                        </option>
                      );
                    });
                  })()}
                </select>
                {/* Show selected activity type badge */}
                {activity.activityContent && activity.activityType === 'case-study' && (() => {
                  const selectedOpt = (contentOptions[activity.activityType] || []).find(opt => opt.value === activity.activityContent);
                  const typeLabel = getInteractiveActivityTypeLabel(selectedOpt?.interactiveActivityType);
                  if (typeLabel) {
                    return (
                      <div className="mt-1.5">
                        <span className={`inline-flex items-center px-2 py-0.5 rounded text-xs font-medium border ${typeLabel.color}`}>
                          {typeLabel.label}
                        </span>
                      </div>
                    );
                  }
                  return null;
                })()}
              </div>
              <div>
                <label className="block text-sm font-medium mb-1.5 text-gray-700 flex items-center gap-1">
                  Display Name
                  <span className="text-gray-400 text-xs cursor-help" title="Name shown to participants">?</span>
                </label>
                <input
                  type="text"
                  value={activity.displayName || ''}
                  onChange={e => {
                    console.log(`[SelectContentStep] Display name changed for idx ${idx}:`, e.target.value);
                    const newActivities = [...(formData.activities || [])];
                    if (newActivities[idx]) {
                      newActivities[idx] = { ...newActivities[idx], displayName: e.target.value };
                      updateFormData('activities', newActivities);
                    }
                  }}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg text-gray-900 bg-white focus:outline-none focus:ring-2 focus:ring-gray-900 focus:border-transparent transition-all"
                  placeholder="Enter display name"
                />
              </div>
              <div className="flex gap-2 items-end">
                <div className="flex-1">
                  <label className="block text-sm font-medium mb-1.5 text-gray-700">Display Instructions</label>
                  <input
                    type="text"
                    value={activity.displayInstructions || ''}
                    onChange={e => {
                      console.log(`[SelectContentStep] Display instructions changed for idx ${idx}:`, e.target.value);
                      const newActivities = [...(formData.activities || [])];
                      if (newActivities[idx]) {
                        newActivities[idx] = { ...newActivities[idx], displayInstructions: e.target.value };
                        updateFormData('activities', newActivities);
                      }
                    }}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg text-gray-900 bg-white focus:outline-none focus:ring-2 focus:ring-gray-900 focus:border-transparent transition-all"
                    placeholder="Enter instructions"
                  />
                </div>
                {(formData.activities || []).length > 1 && (
                  <button
                    type="button"
                    onClick={() => handleRemove(idx)}
                    className="ml-2 text-red-600 flex items-center gap-1 px-3 py-2 rounded-lg hover:bg-red-50 transition-colors border border-red-200"
                  >
                    <Trash2 className="w-4 h-4" />
                    <span className="text-sm">Remove</span>
                  </button>
                )}
              </div>
            </div>
            {isDevelopment && (
              <div className="mt-4 flex flex-wrap items-center gap-3 border-t border-gray-200 pt-3">
                <span id={`phase-label-${idx}`} className="text-sm font-medium text-gray-700">Runs</span>
                <div role="radiogroup" aria-labelledby={`phase-label-${idx}`} className="inline-flex rounded-lg border border-gray-300 bg-white p-0.5">
                  {PHASES.map(option => {
                    const selected = (activity.phase ?? 'PRE') === option.value;
                    return (
                      <button
                        key={option.value}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        onClick={() => setPhase(idx, option.value)}
                        className={`rounded-md px-3 py-1 text-sm font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-gray-900 ${
                          selected ? 'bg-gray-900 text-white' : 'text-gray-700 hover:bg-gray-100'
                        }`}
                      >
                        {option.label === 'Pre' ? 'Pre · before training' : 'Post · after training'}
                      </button>
                    );
                  })}
                </div>
                {(activity.phase ?? 'PRE') === 'PRE' && activity.activityContent && (
                  <button
                    type="button"
                    onClick={() => handleDuplicateAsPost(idx)}
                    disabled={duplicating !== null}
                    className="ml-auto inline-flex items-center gap-1.5 rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-sm font-medium text-gray-700 transition-colors hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-60 focus:outline-none focus-visible:ring-2 focus-visible:ring-gray-900"
                  >
                    {duplicating === idx ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Copy className="h-4 w-4" aria-hidden />}
                    {duplicating === idx ? 'Duplicating…' : 'Duplicate as Post'}
                  </button>
                )}
              </div>
            )}
            {activity.activityContent && inBothPhases.has(activity.activityContent) && (
              <p className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800" role="alert">
                This exercise is tagged both Pre and Post, so both would share one set of scores. Remove the Post one,
                then use Duplicate as Post on the other.
              </p>
            )}
          </div>
        ))}
      </div>
      <div className="flex justify-center mt-6">
        <button
          type="button"
          onClick={handleAdd}
          className="flex items-center gap-2 px-6 py-3 rounded-lg border-2 border-dashed border-gray-300 text-gray-600 font-medium bg-white hover:bg-gray-50 hover:border-gray-400 transition-all"
        >
          <span className="text-xl">+</span>
          <span>Add New Activity</span>
        </button>
      </div>
    </div>
  );
};

export default SelectContentStep;