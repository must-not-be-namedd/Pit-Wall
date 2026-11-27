import React, { useMemo, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  FilePlus2,
  Search,
  Trash2,
} from 'lucide-react';
import { ensureAttemptSummary } from '../../shared/reconciliation';
import type { SavedExamAttempt } from '../../shared/types';

const PAGE_SIZE = 8;

export function HistoryScreen({
  attempts,
  loading,
  onOpenAttempt,
  onDeleteAttempt,
  onNewExam,
}: {
  attempts: SavedExamAttempt[];
  loading: boolean;
  onOpenAttempt: (attemptId: string) => void;
  onDeleteAttempt: (attemptId: string) => Promise<void>;
  onNewExam: () => void;
}) {
  const [subjectFilter, setSubjectFilter] = useState('All');
  const [searchQuery, setSearchQuery] = useState('');
  const [page, setPage] = useState(1);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const subjects = useMemo(() => {
    const set = new Set(attempts.map((a) => a.subject));
    return ['All', ...Array.from(set).sort()];
  }, [attempts]);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return attempts.filter((a) => {
      if (subjectFilter !== 'All' && a.subject !== subjectFilter) return false;
      if (q && !`${a.examName} ${a.subject} ${a.examType} ${a.examDate}`.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [attempts, subjectFilter, searchQuery]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageItems = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  return (
    <div className="space-y-6">
      {/* Filters Bar */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
        <div className="flex flex-1 items-center gap-3">
          <div className="relative flex-1 max-w-sm">
            <Search className="w-4 h-4 text-[#64748B] absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              aria-label="Search past exams"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setPage(1);
              }}
              placeholder="Search exam name, subject, or date…"
              className="w-full pl-10 pr-4 py-2 rounded-lg bg-[#0E1A30] border border-[#1E3254] text-sm text-white placeholder-[#64748B] focus:border-[#3B82F6] focus:outline-none"
            />
          </div>
          <select
            aria-label="Filter by subject"
            value={subjectFilter}
            onChange={(e) => {
              setSubjectFilter(e.target.value);
              setPage(1);
            }}
            className="px-3.5 py-2 rounded-lg bg-[#0E1A30] border border-[#1E3254] text-sm text-white focus:border-[#3B82F6] focus:outline-none"
          >
            {subjects.map((s) => (
              <option key={s} value={s}>
                {s === 'All' ? 'All Subjects' : s}
              </option>
            ))}
          </select>
        </div>

        <button
          type="button"
          onClick={onNewExam}
          className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-[#2D68BA] hover:bg-[#3B82F6] text-white text-sm font-semibold whitespace-nowrap shrink-0"
        >
          <FilePlus2 className="w-4 h-4" />
          New Exam
        </button>
      </div>

      {/* History Table (Matches Reference Screen 12) */}
      <div className="bg-[#0E1A30] border border-[#1E3254] rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-6 space-y-3">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="h-12 rounded-lg bg-[#081020] animate-pulse" />
            ))}
          </div>
        ) : pageItems.length === 0 ? (
          <div className="p-12 text-center space-y-3">
            <p className="text-sm font-medium text-white">
              {attempts.length === 0
                ? 'Your Race History archive is empty'
                : 'No examination attempts match your current filter'}
            </p>
            <p className="text-xs text-[#94A3B8] max-w-md mx-auto">
              Every completed paper analysis and manual marks entry is saved securely to your personal Firestore history and survives refresh and re-login.
            </p>
            {attempts.length === 0 && (
              <button
                type="button"
                onClick={onNewExam}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#2D68BA] hover:bg-[#3B82F6] text-white text-xs font-semibold"
              >
                <FilePlus2 className="w-4 h-4" />
                Analyse Your First Paper
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#1E3254] text-xs font-medium text-[#94A3B8] bg-[#0A1326]">
                  <th className="py-3.5 px-5">Exam</th>
                  <th className="py-3.5 px-4">Date</th>
                  <th className="py-3.5 px-4">Mode</th>
                  <th className="py-3.5 px-4 text-right">Score</th>
                  <th className="py-3.5 px-4 text-right">Performance</th>
                  <th className="py-3.5 px-5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1E3254] text-sm">
                {pageItems.map((att) => {
                  const summary = ensureAttemptSummary(att);
                  const confirming = confirmDeleteId === att.attemptId;
                  return (
                    <tr key={att.attemptId} className="hover:bg-[#12213C]/70 transition-colors">
                      <td className="py-3.5 px-5">
                        <button
                          type="button"
                          onClick={() => onOpenAttempt(att.attemptId)}
                          className="text-left group"
                        >
                          <div className="font-semibold text-white group-hover:text-[#3B82F6] transition-colors">
                            {att.examName}
                          </div>
                          <div className="text-xs text-[#94A3B8]">
                            {att.subject} · {att.examType} · {att.classLevel}
                          </div>
                        </button>
                      </td>
                      <td className="py-3.5 px-4 font-mono-tabular text-xs text-[#CBD5E1] whitespace-nowrap">
                        {att.examDate}
                      </td>
                      <td className="py-3.5 px-4 text-xs text-[#94A3B8] whitespace-nowrap">
                        {att.inputMode === 'manual' ? 'Manual Entry' : 'Paper Upload'}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono-tabular font-semibold text-white whitespace-nowrap">
                        {summary.marksObtained !== null
                          ? `${summary.marksObtained} / ${summary.maximumMarks}`
                          : `Unknown / ${summary.maximumMarks}`}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono-tabular font-bold text-[#F9C846] whitespace-nowrap">
                        {summary.percentage !== null ? (
                          <div className="inline-flex flex-col items-end gap-1">
                            <span>{summary.percentage}%</span>
                            <div className="w-16 h-1.5 rounded-full bg-[#081020] overflow-hidden">
                              <div
                                className={`h-full rounded-full ${
                                  summary.percentage >= 80
                                    ? 'bg-[#00A9A5]'
                                    : summary.percentage >= 60
                                    ? 'bg-[#3B82F6]'
                                    : 'bg-[#F9C846]'
                                }`}
                                style={{ width: `${Math.max(5, summary.percentage)}%` }}
                              />
                            </div>
                          </div>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td className="py-3.5 px-5 text-right whitespace-nowrap">
                        {confirming ? (
                          <div className="inline-flex items-center gap-2">
                            <button
                              type="button"
                              disabled={deletingId === att.attemptId}
                              onClick={async () => {
                                setDeletingId(att.attemptId);
                                try {
                                  await onDeleteAttempt(att.attemptId);
                                  setConfirmDeleteId(null);
                                } finally {
                                  setDeletingId(null);
                                }
                              }}
                              className="px-2.5 py-1 rounded bg-red-600 hover:bg-red-500 text-white text-xs font-semibold"
                            >
                              {deletingId === att.attemptId ? 'Deleting…' : 'Confirm'}
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="px-2 py-1 rounded bg-[#081020] text-[#94A3B8] text-xs"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <div className="inline-flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => onOpenAttempt(att.attemptId)}
                              className="px-3 py-1.5 rounded-lg bg-[#12213C] hover:bg-[#2D68BA] text-xs font-semibold text-white transition-colors"
                            >
                              Debrief
                            </button>
                            <button
                              type="button"
                              aria-label={`Delete ${att.examName}`}
                              onClick={() => setConfirmDeleteId(att.attemptId)}
                              className="p-1.5 rounded-lg text-[#64748B] hover:text-red-400 transition-colors"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* Pagination Footer */}
        {filtered.length > PAGE_SIZE && (
          <div className="px-5 py-3.5 border-t border-[#1E3254] flex items-center justify-between text-xs text-[#94A3B8]">
            <span>
              Showing {(safePage - 1) * PAGE_SIZE + 1}–{Math.min(safePage * PAGE_SIZE, filtered.length)} of{' '}
              {filtered.length} attempts
            </span>
            <div className="inline-flex items-center gap-2">
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                aria-label="Previous page"
                className="p-1.5 rounded-lg bg-[#081020] border border-[#1E3254] disabled:opacity-40"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <span className="font-mono-tabular">
                {safePage} / {totalPages}
              </span>
              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                aria-label="Next page"
                className="p-1.5 rounded-lg bg-[#081020] border border-[#1E3254] disabled:opacity-40"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
