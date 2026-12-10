'use client';

import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { ClipboardCheck } from 'lucide-react';

/** An uploaded score that would replace an earlier uploaded one (from the upload's 409 answer). */
export interface PrePostConflict {
  row?: number;
  participant: string;
  competency: string;
  column: string;
  /** null when the stored value is not a number (edited by hand). */
  currentValue: number | null;
  newValue: number;
}

/** A score where the sheet and the app disagree (from the upload's 409 answer, BREAK-57). */
export interface AppConflict {
  participantId: string;
  row?: number;
  participant: string;
  competency: string;
  column: string;
  uploadedValue: number;
  appValue: number;
  appSource: 'assessor' | 'readiness-upload' | 'uploaded';
}

export interface ScoreChoiceInput {
  participantId: string;
  competency: string;
  column: string;
  use: 'uploaded' | 'app';
  /** The two figures the admin saw; the choice holds only for them. */
  uploaded: number;
  app: number;
}

interface PrePostReviewDialogProps {
  assessmentCenterName: string;
  /** Disagreements if the file replaces earlier uploaded scores (or there are none to replace). */
  appConflicts: AppConflict[];
  /** Disagreements if the earlier uploaded scores are kept instead. */
  appConflictsIfKept?: AppConflict[];
  /** Earlier uploaded scores this file would replace. */
  overwrites: PrePostConflict[];
  /** Scores that fill an empty slot; saved whatever is chosen. */
  newValues: number;
  busy: boolean;
  onSave: (choices: ScoreChoiceInput[], overwrite: 'overwrite' | 'skip' | undefined) => void;
  onCancel: () => void;
}

const APP_SOURCE_LABEL: Record<AppConflict['appSource'], string> = {
  assessor: 'Assessor scores',
  'readiness-upload': 'Readiness upload',
  uploaded: 'Earlier upload',
};

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
const keyOf = (c: AppConflict) =>
  `${c.participantId}|${c.competency}|${c.column}|${c.uploadedValue}|${c.appValue}`;
/** "K1 - Operational Excellence" reads as K1 in a dense table; the full name is in the title. */
const shortCompetency = (name: string) => name.split(/\s+-\s+/)[0] || name;

/**
 * Shown when an upload needs decisions before anything is saved (BREAK-57):
 * scores where the sheet and the app disagree, and earlier uploaded scores the
 * file would replace. New scores and scores that match need no decision.
 */
const PrePostReviewDialog: React.FC<PrePostReviewDialogProps> = ({
  assessmentCenterName,
  appConflicts: ifReplaced,
  appConflictsIfKept,
  overwrites,
  newValues,
  busy,
  onSave,
  onCancel,
}) => {
  const [picks, setPicks] = useState<Record<string, 'uploaded' | 'app'>>({});
  const [overwrite, setOverwrite] = useState<'overwrite' | 'skip' | null>(overwrites.length > 0 ? null : 'skip');
  const dialogRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const descriptionId = useId();
  const latest = useRef({ busy, onCancel });
  latest.current = { busy, onCancel };

  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    dialogRef.current?.querySelector<HTMLElement>('button:not([disabled])')?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !latest.current.busy) {
        latest.current.onCancel();
        return;
      }
      if (event.key !== 'Tab' || !dialogRef.current) return;
      const focusable = Array.from(
        dialogRef.current.querySelectorAll<HTMLElement>('button:not([disabled]), input:not([disabled])')
      );
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const inside = dialogRef.current.contains(document.activeElement);
      if (event.shiftKey && (document.activeElement === first || !inside)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (document.activeElement === last || !inside)) {
        event.preventDefault();
        first.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      if (opener && document.contains(opener)) opener.focus();
    };
  }, []);

  // Which figures disagree depends on whether earlier uploads are replaced, so
  // the disagreements are listed once that is answered.
  const askOverwriteFirst = overwrites.length > 0 && overwrite === null;
  const appConflicts = askOverwriteFirst
    ? []
    : overwrite === 'skip' && appConflictsIfKept
      ? appConflictsIfKept
      : ifReplaced;
  const decided = appConflicts.filter((c) => picks[keyOf(c)]).length;
  const remaining = appConflicts.length - decided;
  const ready = remaining === 0 && overwrite !== null;
  const setAll = (use: 'uploaded' | 'app') =>
    setPicks(Object.fromEntries(appConflicts.map((c) => [keyOf(c), use])));

  const heading = useMemo(() => {
    const parts = [
      appConflicts.length > 0 ? `${plural(appConflicts.length, 'score')} ${appConflicts.length === 1 ? 'differs' : 'differ'} from the app` : '',
      askOverwriteFirst && (ifReplaced.length > 0 || (appConflictsIfKept?.length ?? 0) > 0)
        ? 'some scores differ from the app'
        : '',
      overwrites.length > 0 ? `${plural(overwrites.length, 'earlier upload')} would be replaced` : '',
    ].filter(Boolean);
    return parts.join(' · ');
  }, [appConflicts.length, askOverwriteFirst, ifReplaced.length, appConflictsIfKept, overwrites.length]);

  const save = () => {
    if (!ready) return;
    onSave(
      appConflicts.map((c) => ({
        participantId: c.participantId,
        competency: c.competency,
        column: c.column,
        use: picks[keyOf(c)] as 'uploaded' | 'app',
        uploaded: c.uploadedValue,
        app: c.appValue,
      })),
      overwrites.length > 0 ? (overwrite as 'overwrite' | 'skip') : undefined
    );
  };

  const choiceButton = (selected: boolean) =>
    `inline-flex min-w-[7.5rem] flex-col items-start rounded-md px-3 py-1.5 text-left transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-gray-900 disabled:opacity-50 ${
      selected ? 'bg-gray-900 text-white' : 'text-gray-800 hover:bg-gray-100'
    }`;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
      <div
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl bg-white shadow-xl outline-none"
      >
        <div className="flex items-start gap-3 border-b border-gray-200 px-6 py-5">
          <ClipboardCheck className="mt-0.5 h-6 w-6 shrink-0 text-gray-900" aria-hidden="true" />
          <div>
            <h2 id={titleId} className="text-lg font-semibold text-gray-900">
              Review before saving
            </h2>
            <p id={descriptionId} className="mt-0.5 text-sm text-gray-600">
              {assessmentCenterName}: {heading}. Nothing has been saved yet.
              {newValues > 0 && ` The file's ${plural(newValues, 'new score')} will be saved as well.`}
            </p>
          </div>
        </div>

        <div className="space-y-6 overflow-y-auto px-6 py-5">
          {overwrites.length > 0 && (
            <section aria-labelledby={`${titleId}-over`}>
              <h3 id={`${titleId}-over`} className="text-sm font-semibold text-gray-900">
                Replace earlier uploaded scores?
              </h3>
              <p className="mb-3 text-sm text-gray-600">
                This file has different values for {plural(overwrites.length, 'score')} uploaded before. A replacement
                is recorded in the change log.
              </p>
              <div className="mb-3 overflow-x-auto rounded-lg border border-gray-200">
                <table className="w-full text-left text-sm">
                  <thead className="bg-gray-50 text-xs font-medium text-gray-600">
                    <tr>
                      <th scope="col" className="px-3 py-2">Row</th>
                      <th scope="col" className="px-3 py-2">Participant</th>
                      <th scope="col" className="px-3 py-2">Competency</th>
                      <th scope="col" className="px-3 py-2">Score</th>
                      <th scope="col" className="px-3 py-2">Earlier → In this file</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {overwrites.map((o, i) => (
                      <tr key={`${o.participant}-${o.competency}-${o.column}-${i}`}>
                        <td className="px-3 py-2 tabular-nums text-gray-500">{o.row ?? '—'}</td>
                        <td className="max-w-[14rem] truncate px-3 py-2 text-gray-900" title={o.participant}>
                          {o.participant}
                        </td>
                        <td className="px-3 py-2 text-gray-900" title={o.competency}>{shortCompetency(o.competency)}</td>
                        <td className="whitespace-nowrap px-3 py-2 text-gray-700">{o.column}</td>
                        <td className="whitespace-nowrap px-3 py-2 tabular-nums">
                          <span className="text-gray-500">{o.currentValue ?? 'not a number'}</span>
                          <span className="px-1 text-gray-400" aria-label="replaced by">→</span>
                          <span className="font-semibold text-gray-900">{o.newValue}</span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div role="radiogroup" aria-labelledby={`${titleId}-over`} className="flex flex-col gap-2 sm:flex-row">
                {([
                  ['overwrite', 'Replace them with this file'],
                  ['skip', 'Keep the earlier scores'],
                ] as const).map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    role="radio"
                    aria-checked={overwrite === value}
                    onClick={() => setOverwrite(value)}
                    disabled={busy}
                    className={`rounded-lg border px-4 py-2 text-sm font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-gray-900 disabled:opacity-50 ${
                      overwrite === value
                        ? 'border-gray-900 bg-gray-900 text-white'
                        : 'border-gray-300 text-gray-800 hover:bg-gray-50'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </section>
          )}
          {appConflicts.length > 0 && (
            <section aria-labelledby={`${titleId}-app`}>
              <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
                <div>
                  <h3 id={`${titleId}-app`} className="text-sm font-semibold text-gray-900">
                    Choose which score to keep
                  </h3>
                  <p className="text-sm text-gray-600">
                    Every screen and report will use the score you choose. You are asked again only if either
                    number changes later.
                  </p>
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setAll('uploaded')}
                    disabled={busy}
                    className="rounded-lg border border-gray-300 px-3 py-1.5 text-sm font-medium text-gray-800 hover:bg-gray-50 disabled:opacity-50"
                  >
                    Use all from sheet
                  </button>
                  <button
                    type="button"
                    onClick={() => setAll('app')}
                    disabled={busy}
                    className="rounded-lg border border-gray-300 px-3 py-1.5 text-sm font-medium text-gray-800 hover:bg-gray-50 disabled:opacity-50"
                  >
                    Keep all app scores
                  </button>
                </div>
              </div>

              <div className="overflow-x-auto rounded-lg border border-gray-200">
                <table className="w-full text-left text-sm">
                  <thead className="bg-gray-50 text-xs font-medium text-gray-600">
                    <tr>
                      <th scope="col" className="px-3 py-2">Row</th>
                      <th scope="col" className="px-3 py-2">Participant</th>
                      <th scope="col" className="px-3 py-2">Competency</th>
                      <th scope="col" className="px-3 py-2">Score</th>
                      <th scope="col" className="px-3 py-2">Keep</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {appConflicts.map((c) => {
                      const key = keyOf(c);
                      const pick = picks[key];
                      return (
                        <tr key={key} className={pick ? '' : 'bg-amber-50/40'}>
                          <td className="px-3 py-2 tabular-nums text-gray-500">{c.row ?? '—'}</td>
                          <td className="max-w-[14rem] truncate px-3 py-2 text-gray-900" title={c.participant}>
                            {c.participant}
                          </td>
                          <td className="px-3 py-2 text-gray-900" title={c.competency}>
                            {shortCompetency(c.competency)}
                          </td>
                          <td className="whitespace-nowrap px-3 py-2 text-gray-700">{c.column}</td>
                          <td className="px-3 py-2">
                            <div
                              role="radiogroup"
                              aria-label={`${c.participant}, ${c.competency}, ${c.column}`}
                              className="inline-flex gap-1 rounded-lg border border-gray-300 bg-white p-0.5"
                            >
                              <button
                                type="button"
                                role="radio"
                                aria-checked={pick === 'uploaded'}
                                onClick={() => setPicks((p) => ({ ...p, [key]: 'uploaded' }))}
                                disabled={busy}
                                className={choiceButton(pick === 'uploaded')}
                              >
                                <span className="text-base font-semibold tabular-nums">{c.uploadedValue}</span>
                                <span className={`text-xs ${pick === 'uploaded' ? 'text-gray-200' : 'text-gray-500'}`}>
                                  From sheet
                                </span>
                              </button>
                              <button
                                type="button"
                                role="radio"
                                aria-checked={pick === 'app'}
                                onClick={() => setPicks((p) => ({ ...p, [key]: 'app' }))}
                                disabled={busy}
                                className={choiceButton(pick === 'app')}
                              >
                                <span className="text-base font-semibold tabular-nums">{c.appValue}</span>
                                <span className={`text-xs ${pick === 'app' ? 'text-gray-200' : 'text-gray-500'}`}>
                                  {APP_SOURCE_LABEL[c.appSource]}
                                </span>
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>
          )}

        </div>

        <div className="flex flex-col-reverse items-stretch gap-3 border-t border-gray-200 px-6 py-4 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm text-gray-600" aria-live="polite">
            {askOverwriteFirst
              ? 'Choose whether to replace earlier scores'
              : remaining > 0
                ? `${plural(remaining, 'score')} still to choose`
                : 'Ready to save'}
          </p>
          <div className="flex flex-col-reverse gap-2 sm:flex-row">
            <button
              type="button"
              onClick={onCancel}
              disabled={busy}
              className="rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50"
            >
              Cancel upload
            </button>
            <button
              type="button"
              onClick={save}
              disabled={!ready || busy}
              className="rounded-lg bg-gray-900 px-4 py-2 text-sm font-semibold text-white hover:bg-gray-800 disabled:cursor-not-allowed disabled:bg-gray-300"
            >
              {busy ? 'Saving…' : 'Save scores'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default PrePostReviewDialog;
