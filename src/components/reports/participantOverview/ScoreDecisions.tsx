"use client";

import React from 'react';
import { AlertTriangle } from 'lucide-react';

import { formatScore } from './scoring';
import { SCORE_SOURCE_LABEL } from './types';
import type { ChosenScore, OpenConflict, OverviewCompetency } from './types';

export interface ScoreDecisionsProps {
  competencies: OverviewCompetency[];
  conflicts: OpenConflict[];
  choices: ChosenScore[];
}

const formatDay = (iso: string | undefined): string => {
  const date = iso ? new Date(iso) : null;
  return date && !Number.isNaN(date.getTime())
    ? date.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })
    : '';
};

/**
 * Where the pre/post sheet and the app disagree: what still needs a choice,
 * and who made the choices already in force. Nothing shows when they agree.
 */
export default function ScoreDecisions({ competencies, conflicts, choices }: ScoreDecisionsProps) {
  if (conflicts.length === 0 && choices.length === 0) return null;

  const codeOf = (id: string, name: string) => competencies.find((c) => c.id === id)?.code ?? name;

  return (
    <div className="rounded-2xl border border-gray-200 bg-white p-6 shadow-sm">
      <h3 className="text-base font-bold text-black">Uploaded and app scores</h3>

      {conflicts.length > 0 && (
        <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950" role="status">
          <p className="flex items-start gap-2 font-semibold">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
            {conflicts.length === 1
              ? '1 score differs between the pre/post sheet and the app'
              : `${conflicts.length} scores differ between the pre/post sheet and the app`}
          </p>
          <ul className="mt-2 space-y-1 pl-6 tabular-nums">
            {conflicts.map((c) => (
              <li key={`${c.column}|${c.competencyId}`}>
                <span className="font-semibold">{codeOf(c.competencyId, c.competencyName)}</span> {c.column}:{' '}
                {formatScore(c.uploaded)} on the sheet, {formatScore(c.app)} from{' '}
                {SCORE_SOURCE_LABEL[c.appSource].toLowerCase()}. Showing {formatScore(c.shown)}.
              </li>
            ))}
          </ul>
          <p className="mt-2 pl-6">To choose which to keep, upload the pre/post sheet again.</p>
        </div>
      )}

      {choices.length > 0 && (
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[560px] border-collapse text-left text-sm">
            <caption className="pb-2 text-left text-sm text-gray-600">Scores an admin chose</caption>
            <thead>
              <tr className="border-b border-gray-200 text-xs font-semibold text-gray-500">
                <th scope="col" className="py-2 pr-4">Competency</th>
                <th scope="col" className="py-2 pr-4">Score</th>
                <th scope="col" className="py-2 pr-4">Kept</th>
                <th scope="col" className="py-2 pr-4">Instead of</th>
                <th scope="col" className="py-2">Chosen by</th>
              </tr>
            </thead>
            <tbody>
              {choices.map((c) => {
                const sheet = `${formatScore(c.uploaded)} · ${SCORE_SOURCE_LABEL.uploaded}`;
                const app = `${formatScore(c.app)} · ${SCORE_SOURCE_LABEL[c.appSource]}`;
                return (
                  <tr key={`${c.column}|${c.competencyId}`} className="border-b border-gray-100 last:border-0">
                    <td className="py-2 pr-4 font-semibold text-black">{codeOf(c.competencyId, c.competencyName)}</td>
                    <td className="py-2 pr-4 text-gray-700">{c.column}</td>
                    <td className="py-2 pr-4 tabular-nums text-black">{c.use === 'uploaded' ? sheet : app}</td>
                    <td className="py-2 pr-4 tabular-nums text-gray-600">{c.use === 'uploaded' ? app : sheet}</td>
                    <td className="py-2 text-gray-700">
                      {[c.byName || 'An admin', formatDay(c.at)].filter(Boolean).join(', ')}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
