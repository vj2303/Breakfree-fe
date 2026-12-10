'use client';

import React, { useEffect, useId, useRef, useState } from 'react';
import { AlertTriangle } from 'lucide-react';

/** One uploaded score that would replace an earlier one (from the upload's 409 answer). */
export interface PrePostConflict {
  row?: number;
  participant: string;
  competency: string;
  column: string;
  /** null when the stored value is not a number (edited by hand). */
  currentValue: number | null;
  newValue: number;
  currentSource: 'uploaded' | 'assessor';
}

interface PrePostOverwriteDialogProps {
  assessmentCenterName: string;
  conflicts: PrePostConflict[];
  /** Scores in the file that fill an empty slot; saved whichever choice is made. */
  newValues: number;
  /** Application scores in the file that will not be used because assessors scored them. */
  assessorKept: number;
  busy: boolean;
  onOverwrite: () => void;
  onSkip: () => void;
  onCancel: () => void;
}

const SOURCE_LABEL: Record<PrePostConflict['currentSource'], string> = {
  uploaded: 'Uploaded',
  assessor: 'Assessor rating',
};

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/**
 * Shown before an upload replaces existing scores (BREAK-54). Nothing has been
 * saved at this point. Every score that would change is listed, and replacing
 * them needs an explicit tick; the admin can instead save only the new scores,
 * or cancel.
 */
const PrePostOverwriteDialog: React.FC<PrePostOverwriteDialogProps> = ({
  assessmentCenterName,
  conflicts,
  newValues,
  assessorKept,
  busy,
  onOverwrite,
  onSkip,
  onCancel,
}) => {
  const [understood, setUnderstood] = useState(false);
  const dialogRef = useRef<HTMLDivElement>(null);
  const checkboxRef = useRef<HTMLInputElement>(null);
  const titleId = useId();
  const descriptionId = useId();
  // Latest props for the key handler, so the effect below runs once only and
  // never moves focus while a request is in flight.
  const latest = useRef({ busy, onCancel });
  latest.current = { busy, onCancel };

  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    checkboxRef.current?.focus();

    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !latest.current.busy) {
        latest.current.onCancel();
        return;
      }
      // Keep Tab inside the dialog: the page behind it is not reachable.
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
      // Back to where the admin was, if that is still on the page.
      if (opener && document.contains(opener)) opener.focus();
    };
  }, []);

  // Every control is disabled while saving; keep focus on the dialog rather
  // than letting it fall to the page behind.
  useEffect(() => {
    if (busy && dialogRef.current && !dialogRef.current.contains(document.activeElement)) {
      dialogRef.current.focus();
    }
  }, [busy]);

  const count = conflicts.length;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
      <div
        ref={dialogRef}
        tabIndex={-1}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        className="flex max-h-[90vh] w-full max-w-3xl flex-col outline-none overflow-hidden rounded-xl border-2 border-red-600 bg-white shadow-xl"
      >
        <div className="flex items-start gap-3 bg-red-600 px-5 py-4 text-white">
          <AlertTriangle className="mt-0.5 h-6 w-6 shrink-0" aria-hidden="true" />
          <div>
            <h2 id={titleId} className="text-lg font-semibold">
              This will permanently replace {plural(count, 'existing score')}.
            </h2>
            <p className="text-sm text-red-50">This cannot be undone. Nothing has been saved yet.</p>
          </div>
        </div>

        <div className="space-y-3 overflow-y-auto px-5 py-4">
          <p id={descriptionId} className="text-sm text-gray-700">
            The file for <span className="font-medium text-gray-900">{assessmentCenterName}</span> has
            different values for these scores.
            {newValues > 0 && ` Its ${plural(newValues, 'new score')} will be saved whichever you choose.`}
          </p>
          {assessorKept > 0 && (
            <p className="text-sm text-gray-700">
              {plural(assessorKept, 'Application score')} in the file will not be used, because assessors have
              already scored {assessorKept === 1 ? 'that competency' : 'those competencies'}. Assessor scores always stand.
            </p>
          )}

          <div className="overflow-x-auto rounded-lg border border-red-200">
            <table className="w-full text-left text-sm">
              <thead className="bg-red-50 text-xs uppercase tracking-wide text-red-800">
                <tr>
                  <th scope="col" className="px-3 py-2 font-medium">Row</th>
                  <th scope="col" className="px-3 py-2 font-medium">Participant</th>
                  <th scope="col" className="px-3 py-2 font-medium">Competency</th>
                  <th scope="col" className="px-3 py-2 font-medium">Column</th>
                  <th scope="col" className="px-3 py-2 font-medium">Current → New</th>
                  <th scope="col" className="px-3 py-2 font-medium">Current from</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-red-100">
                {conflicts.map((conflict, index) => (
                  <tr key={`${conflict.participant}-${conflict.competency}-${conflict.column}-${index}`}>
                    <td className="px-3 py-2 tabular-nums text-gray-500">{conflict.row ?? '—'}</td>
                    <td className="max-w-[14rem] truncate px-3 py-2 text-gray-900" title={conflict.participant}>
                      {conflict.participant}
                    </td>
                    <td className="px-3 py-2 text-gray-900">{conflict.competency}</td>
                    <td className="whitespace-nowrap px-3 py-2 text-gray-700">{conflict.column}</td>
                    <td className="whitespace-nowrap px-3 py-2 tabular-nums">
                      {conflict.currentValue === null ? (
                        <span className="text-gray-500 italic">not a number</span>
                      ) : (
                        <span className="text-gray-500 line-through">{conflict.currentValue}</span>
                      )}
                      <span className="px-1 text-gray-400" aria-label="replaced by">→</span>
                      <span className="font-semibold text-red-700">{conflict.newValue}</span>
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 text-gray-700">
                      {SOURCE_LABEL[conflict.currentSource]}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <label className="flex cursor-pointer items-start gap-2 rounded-lg bg-red-50 p-3 text-sm text-red-900">
            <input
              ref={checkboxRef}
              type="checkbox"
              checked={understood}
              onChange={(event) => setUnderstood(event.target.checked)}
              disabled={busy}
              className="mt-0.5 h-4 w-4 accent-red-600"
            />
            <span>I understand existing scores will be replaced. Every replacement is recorded.</span>
          </label>
        </div>

        <div className="flex flex-col-reverse gap-2 border-t border-gray-200 px-5 py-4 sm:flex-row sm:justify-end">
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
            onClick={onSkip}
            disabled={busy}
            className="rounded-lg border border-gray-900 px-4 py-2 text-sm font-medium text-gray-900 hover:bg-gray-100 disabled:opacity-50"
          >
            Skip overwrites — save only new scores
          </button>
          <button
            type="button"
            onClick={onOverwrite}
            disabled={!understood || busy}
            className="rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:cursor-not-allowed disabled:bg-red-300"
          >
            {busy ? 'Saving…' : `Overwrite ${plural(count, 'score')}`}
          </button>
        </div>
      </div>
    </div>
  );
};

export default PrePostOverwriteDialog;
