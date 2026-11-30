import React from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "framer-motion";
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Database,
  ExternalLink,
  GitBranch,
  GitPullRequest,
  Lock,
  RefreshCw,
  ShieldCheck,
  Unlock,
  X,
} from "lucide-react";
import { useDialog } from "../../hooks/useDialog";
import { ThinkingOrb } from "@/components/ui/thinking-orb";

const STATUS_META = {
  ready: {
    label: "Ready",
    hint: "Indexed for RAG v2 hybrid retrieval and fact-sheet synthesis.",
    badgeClass: "border-emerald-200 bg-emerald-50 text-emerald-700",
    dotClass: "bg-emerald-500",
  },
  ingesting: {
    label: "Ingesting",
    hint: "Indexing source chunks, embeddings, and symbol graph in the background.",
    badgeClass: "border-sky-200 bg-sky-50 text-sky-700",
    dotClass: "bg-sky-500",
  },
  pending: {
    label: "Pending",
    hint: "Waiting for initial index. Legacy fallback runs safely until ready.",
    badgeClass: "border-amber-200 bg-amber-50 text-amber-700",
    dotClass: "bg-amber-500",
  },
  failed: {
    label: "Failed",
    hint: "Last indexing pass hit an error. Trigger Reindex to try again.",
    badgeClass: "border-rose-200 bg-rose-50 text-rose-700",
    dotClass: "bg-rose-500",
  },
};

function formatLastIngested(value) {
  if (!value) return null;
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatRichnessScore(score) {
  if (typeof score !== "number" || !Number.isFinite(score)) return null;
  const pct = score <= 1 ? Math.round(score * 100) : Math.round(score);
  return `${Math.max(0, Math.min(100, pct))}%`;
}

const RepoDetailModal = ({
  open,
  onClose,
  repo,
  isActive,
  ingestStatus,
  lastIngestedAt,
  contextRichnessScore,
  isReindexing,
  reindexError,
  reindexSuccess,
  onReindex,
}) => {
  useDialog(open, onClose);

  const statusKey =
    typeof ingestStatus === "string" ? ingestStatus.toLowerCase() : null;
  const statusInfo = statusKey ? STATUS_META[statusKey] || null : null;
  const isIngesting = statusKey === "ingesting";
  const formattedTime = formatLastIngested(lastIngestedAt);
  const formattedScore = formatRichnessScore(contextRichnessScore);
  const hasTelemetry =
    Boolean(statusInfo) || Boolean(formattedTime) || Boolean(formattedScore);

  const reindexDisabled = !isActive || isIngesting || isReindexing;
  const githubUrl = `https://github.com/${repo.full_name}`;

  return createPortal(
    <AnimatePresence>
      {open && (
        <>
          <motion.div
            key="repo-detail-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            onClick={onClose}
            className="fixed inset-0 z-60 bg-slate-900/50 backdrop-blur-sm"
            aria-hidden
          />

          <motion.div
            key="repo-detail-wrapper"
            initial={{ opacity: 0, scale: 0.96, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 12 }}
            transition={{ duration: 0.22, ease: "easeOut" }}
            className="fixed inset-0 z-[63] flex items-center justify-center p-4"
            onClick={onClose}
          >
            <motion.div
              role="dialog"
              aria-modal="true"
              aria-labelledby="repo-detail-title"
              className="rounded-panel-lg shadow-overlay relative max-h-[90dvh] w-full max-w-xl overflow-y-auto border border-slate-200 bg-white p-6 sm:p-8"
              onClick={(e) => e.stopPropagation()}
            >
              <button
                type="button"
                onClick={onClose}
                className="rounded-control absolute top-4 right-4 cursor-pointer p-1.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-600"
                aria-label="Close repository details"
              >
                <X size={18} />
              </button>

              {/* Header */}
              <div className="mb-5 flex items-start gap-3 pr-8">
                <div className="flex size-10 shrink-0 items-center justify-center rounded-2xl border border-blue-100 bg-blue-50/80 text-blue-600">
                  <GitBranch size={18} />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="mb-1 flex flex-wrap items-center gap-2">
                    <span className="font-mono text-[10px] font-black tracking-[0.22em] text-slate-400 uppercase">
                      Repository Index
                    </span>
                    <span
                      className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold ${
                        repo.private
                          ? "border-slate-200 bg-slate-100 text-slate-700"
                          : "border-blue-100 bg-blue-50 text-blue-700"
                      }`}
                    >
                      {repo.private ? <Lock size={10} /> : <Unlock size={10} />}
                      {repo.private ? "Private" : "Public"}
                    </span>
                  </div>
                  <h2
                    id="repo-detail-title"
                    className="truncate text-xl font-black tracking-tight text-slate-900 uppercase"
                  >
                    {repo.name}
                  </h2>
                  <div className="mt-1 flex flex-wrap items-center gap-2 font-mono text-xs text-slate-500">
                    <span className="truncate">{repo.full_name}</span>
                    <span className="text-slate-300">•</span>
                    <span>{repo.default_branch || "main"}</span>
                    <a
                      href={githubUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 font-sans text-xs font-semibold text-blue-600 hover:text-blue-700 hover:underline"
                    >
                      GitHub
                      <ExternalLink size={11} />
                    </a>
                  </div>
                </div>
              </div>

              {/* Index Status & Telemetry */}
              <div className="rounded-tile mb-4 border border-slate-200 bg-slate-50/70 p-4">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Database size={15} className="text-slate-500" />
                    <span className="font-mono text-[10px] font-black tracking-[0.22em] text-slate-500 uppercase">
                      RAG v2 Index Status
                    </span>
                  </div>

                  {isIngesting ? (
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-sky-200 bg-sky-50 px-2.5 py-0.5 text-xs font-bold text-sky-700">
                      <ThinkingOrb
                        preset="working"
                        showLabel={false}
                        tone="ghost"
                        size="sm"
                        className="h-auto p-0 text-current [--orb-size:0.75rem]"
                      />
                      Ingesting
                    </span>
                  ) : statusInfo ? (
                    <span
                      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-bold ${statusInfo.badgeClass}`}
                    >
                      <span
                        className={`h-1.5 w-1.5 rounded-full ${statusInfo.dotClass}`}
                      />
                      {statusInfo.label}
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-2.5 py-0.5 text-xs font-semibold text-slate-500">
                      <span className="h-1.5 w-1.5 rounded-full bg-slate-300" />
                      Unavailable
                    </span>
                  )}
                </div>

                <p className="mb-3 text-xs leading-relaxed text-slate-600">
                  {statusInfo
                    ? statusInfo.hint
                    : hasTelemetry
                      ? "Partial index telemetry reported by the server."
                      : "Index status fields are not yet included in the repository list payload. Use Reindex while active to refresh the vector and symbol index."}
                </p>

                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <div className="rounded-control border border-slate-200/80 bg-white px-3 py-2.5">
                    <p className="mb-1 flex items-center gap-1.5 font-mono text-[10px] font-bold tracking-[0.18em] text-slate-400 uppercase">
                      <Clock size={11} />
                      Last Ingested
                    </p>
                    <p
                      className={`text-xs font-semibold ${
                        formattedTime ? "text-slate-800" : "text-slate-400"
                      }`}
                    >
                      {formattedTime || "Not recorded yet"}
                    </p>
                  </div>

                  <div className="rounded-control border border-slate-200/80 bg-white px-3 py-2.5">
                    <p className="mb-1 flex items-center gap-1.5 font-mono text-[10px] font-bold tracking-[0.18em] text-slate-400 uppercase">
                      <ShieldCheck size={11} />
                      Context Richness
                    </p>
                    <p
                      className={`text-xs font-semibold ${
                        formattedScore ? "text-slate-800" : "text-slate-400"
                      }`}
                    >
                      {formattedScore || "Not computed yet"}
                    </p>
                  </div>
                </div>
              </div>

              {/* Delivery Note */}
              <div className="rounded-tile mb-4 border border-blue-100 bg-blue-50/50 p-4">
                <div className="mb-1 flex items-center gap-2 text-xs font-bold text-blue-900">
                  <GitPullRequest size={14} className="text-blue-600" />
                  How updates are delivered
                </div>
                <p className="text-xs leading-relaxed text-slate-600">
                  When PR mode is enabled (default in production), PushDoc
                  verifies generated changes against deterministic gates and
                  opens a pull request on{" "}
                  <span className="font-mono text-[11px] text-slate-700">
                    pushdoc/readme
                  </span>{" "}
                  tagged{" "}
                  <span className="font-mono text-[11px] text-slate-700">
                    [skip ci]
                  </span>{" "}
                  so you can review every edit before merging.
                </p>
              </div>

              {/* Empty / Loading / Error / Success feedback for Reindex */}
              {!isActive && (
                <div className="rounded-control mb-4 border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-600">
                  Enable updates on this repository card first to unlock manual
                  reindexing.
                </div>
              )}

              {reindexError && (
                <div
                  role="alert"
                  className="rounded-control mb-4 flex items-start gap-2 border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700"
                >
                  <AlertCircle size={15} className="mt-0.5 shrink-0" />
                  <span>{reindexError}</span>
                </div>
              )}

              {reindexSuccess && !reindexError && (
                <div
                  role="status"
                  className="rounded-control mb-4 flex items-start gap-2 border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-700"
                >
                  <CheckCircle2 size={15} className="mt-0.5 shrink-0" />
                  <span>{reindexSuccess}</span>
                </div>
              )}

              {/* Actions */}
              <div className="flex flex-col gap-3 sm:flex-row">
                <button
                  type="button"
                  onClick={onReindex}
                  disabled={reindexDisabled}
                  className="rounded-action bg-primary inline-flex flex-1 cursor-pointer items-center justify-center gap-2 px-4 py-3 text-sm font-bold text-white shadow-lg shadow-blue-500/20 transition-colors hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {isReindexing ? (
                    <>
                      <ThinkingOrb
                        preset="working"
                        showLabel={false}
                        tone="ghost"
                        size="sm"
                        className="h-auto p-0 text-current [--orb-size:1rem]"
                      />
                      <span>Queueing reindex…</span>
                    </>
                  ) : isIngesting ? (
                    <>
                      <RefreshCw size={15} className="animate-spin" />
                      <span>Ingesting…</span>
                    </>
                  ) : (
                    <>
                      <RefreshCw size={15} />
                      <span>Reindex</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-action cursor-pointer border border-slate-200 bg-slate-50 px-5 py-3 text-sm font-bold text-slate-600 transition-colors hover:bg-slate-100"
                >
                  Close
                </button>
              </div>
            </motion.div>
          </motion.div>
        </>
      )}
    </AnimatePresence>,
    document.body,
  );
};

export default RepoDetailModal;
