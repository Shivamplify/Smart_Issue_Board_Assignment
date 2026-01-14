"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  addDoc,
  collection,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  updateDoc,
  doc
} from "firebase/firestore";
import { signOut } from "firebase/auth";
import { auth, db } from "@/firebase/config";
import { useAuthState } from "@/firebase/useAuthState";

type Priority = "Low" | "Medium" | "High";
type Status = "Open" | "In Progress" | "Done";

export interface Issue {
  id: string;
  title: string;
  description: string;
  priority: Priority;
  status: Status;
  assignedTo: string;
  createdAt: Date | null;
  createdBy: string;
}

interface FirestoreIssue {
  title: string;
  description: string;
  priority: Priority;
  status: Status;
  assignedTo: string;
  createdAt: unknown;
  createdBy: string;
}

const priorityOptions: Priority[] = ["Low", "Medium", "High"];
const statusOptions: Status[] = ["Open", "In Progress", "Done"];

function normalize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((t) => t.length > 2);
}

function similarityScore(a: string, b: string): number {
  const tokensA = new Set(normalize(a));
  const tokensB = new Set(normalize(b));
  if (!tokensA.size || !tokensB.size) return 0;
  let overlap = 0;
  tokensA.forEach((token) => {
    if (tokensB.has(token)) overlap += 1;
  });
  return overlap / Math.min(tokensA.size, tokensB.size);
}

export default function BoardPage() {
  const { user, loading } = useAuthState();
  const router = useRouter();

  const [issues, setIssues] = useState<Issue[]>([]);
  const [form, setForm] = useState({
    title: "",
    description: "",
    priority: "Medium" as Priority,
    status: "Open" as Status,
    assignedTo: ""
  });
  const [filterStatus, setFilterStatus] = useState<Status | "All">("All");
  const [filterPriority, setFilterPriority] = useState<Priority | "All">("All");
  const [creating, setCreating] = useState(false);
  const [creatingError, setCreatingError] = useState<string | null>(null);
  const [similarWarning, setSimilarWarning] = useState<{
    message: string;
    matches: Issue[];
  } | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);

  useEffect(() => {
    if (!loading && !user) {
      router.replace("/login");
    }
  }, [loading, user, router]);

  useEffect(() => {
    const q = query(
      collection(db, "issues"),
      orderBy("createdAt", "desc")
    );
    const unsub = onSnapshot(q, (snapshot) => {
      const nextIssues: Issue[] = snapshot.docs.map((d) => {
        const data = d.data() as FirestoreIssue;
        return {
          id: d.id,
          title: data.title,
          description: data.description,
          priority: data.priority,
          status: data.status,
          assignedTo: data.assignedTo,
          createdAt:
            data.createdAt && typeof data.createdAt === "object" &&
            "toDate" in (data.createdAt as any)
              ? (data.createdAt as any).toDate()
              : null,
          createdBy: data.createdBy
        };
      });
      setIssues(nextIssues);
    });

    return () => unsub();
  }, []);

  const filteredIssues = useMemo(() => {
    return issues.filter((issue) => {
      if (filterStatus !== "All" && issue.status !== filterStatus) return false;
      if (filterPriority !== "All" && issue.priority !== filterPriority)
        return false;
      return true;
    });
  }, [issues, filterStatus, filterPriority]);

  const similarIssues = useMemo(() => {
    if (!form.title && !form.description) return [];
    const THRESHOLD = 0.5;
    return issues
      .map((issue) => {
        const titleScore = similarityScore(form.title, issue.title);
        const descScore = similarityScore(form.description, issue.description);
        const combined = Math.max(titleScore, descScore);
        return { issue, score: combined };
      })
      .filter((item) => item.score >= THRESHOLD)
      .sort((a, b) => b.score - a.score)
      .slice(0, 5)
      .map((item) => item.issue);
  }, [form.title, form.description, issues]);

  useEffect(() => {
    if (similarIssues.length > 0 && (form.title || form.description)) {
      setSimilarWarning({
        message:
          "We found existing issues that look similar. Please make sure you are not creating a duplicate.",
        matches: similarIssues
      });
    } else {
      setSimilarWarning(null);
    }
  }, [similarIssues, form.title, form.description]);

  const handleCreate = async () => {
    if (!user) return;
    setCreating(true);
    setCreatingError(null);
    try {
      await addDoc(collection(db, "issues"), {
        title: form.title.trim(),
        description: form.description.trim(),
        priority: form.priority,
        status: form.status,
        assignedTo: form.assignedTo.trim() || user.email || "",
        createdAt: serverTimestamp(),
        createdBy: user.email || "unknown"
      });
      setForm({
        title: "",
        description: "",
        priority: "Medium",
        status: "Open",
        assignedTo: ""
      });
      setSimilarWarning(null);
    } catch (err: unknown) {
      const message =
        err instanceof Error
          ? err.message
          : "Failed to create issue. Please try again.";
      setCreatingError(message);
    } finally {
      setCreating(false);
    }
  };

  const handleStatusChange = async (issue: Issue, nextStatus: Status) => {
    setStatusError(null);
    if (issue.status === "Open" && nextStatus === "Done") {
      setStatusError(
        "Issues must pass through \"In Progress\" before they can be marked as \"Done\"."
      );
      return;
    }
    try {
      await updateDoc(doc(db, "issues", issue.id), {
        status: nextStatus
      });
    } catch (err: unknown) {
      const message =
        err instanceof Error
          ? err.message
          : "Failed to update status. Please try again.";
      setStatusError(message);
    }
  };

  const handleLogout = async () => {
    await signOut(auth);
    router.replace("/login");
  };

  if (loading || !user) {
    return (
      <main className="flex min-h-screen items-center justify-center">
        <div className="card">
          <p>Checking your session...</p>
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-screen px-4 py-6">
      <div className="mx-auto" style={{ maxWidth: 1100 }}>
        <header className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between mb-6">
          <div>
            <h1 className="text-2xl font-semibold">Smart Issue Board</h1>
            <p className="text-sm text-slate-600">
              Logged in as <span className="font-medium">{user.email}</span>
            </p>
          </div>
          <button
            type="button"
            className="btn btn-secondary text-sm"
            onClick={handleLogout}
          >
            Log out
          </button>
        </header>

        <section className="grid gap-6 md:grid-cols-[minmax(0,1.1fr)_minmax(0,1.4fr)]">
          <div className="card">
            <h2 className="text-lg font-semibold mb-3">Create new issue</h2>
            <div className="space-y-3">
              <div>
                <label className="block text-sm font-medium mb-1">
                  Title
                </label>
                <input
                  className="input"
                  value={form.title}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, title: e.target.value }))
                  }
                  placeholder="Summarize the problem in one sentence"
                />
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">
                  Description
                </label>
                <textarea
                  className="input"
                  rows={4}
                  value={form.description}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, description: e.target.value }))
                  }
                  placeholder="Add more context, steps to reproduce, expected vs actual, etc."
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-sm font-medium mb-1">
                    Priority
                  </label>
                  <select
                    className="input"
                    value={form.priority}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        priority: e.target.value as Priority
                      }))
                    }
                  >
                    {priorityOptions.map((p) => (
                      <option key={p} value={p}>
                        {p}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-sm font-medium mb-1">
                    Status
                  </label>
                  <select
                    className="input"
                    value={form.status}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        status: e.target.value as Status
                      }))
                    }
                  >
                    {statusOptions.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">
                  Assigned to
                </label>
                <input
                  className="input"
                  value={form.assignedTo}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, assignedTo: e.target.value }))
                  }
                  placeholder="Assignee name or email (defaults to you)"
                />
              </div>

              {similarWarning && (
                <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm">
                  <p className="font-medium mb-1 text-amber-900">
                    Possible duplicate issues detected
                  </p>
                  <p className="mb-2 text-amber-800">
                    {similarWarning.message}
                  </p>
                  <ul className="space-y-1 max-h-40 overflow-y-auto">
                    {similarWarning.matches.map((issue) => (
                      <li
                        key={issue.id}
                        className="border border-amber-200 rounded-md px-2 py-1 bg-white"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-medium text-xs line-clamp-1">
                            {issue.title}
                          </span>
                          <span className="badge badge-open text-[10px]">
                            {issue.status}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-600 line-clamp-2 mt-1">
                          {issue.description}
                        </p>
                      </li>
                    ))}
                  </ul>
                  <p className="mt-2 text-amber-900">
                    If this is still a different problem, you can go ahead and
                    create it anyway.
                  </p>
                </div>
              )}

              {creatingError && (
                <p className="text-sm text-red-600" role="alert">
                  {creatingError}
                </p>
              )}

              <button
                type="button"
                className="btn btn-primary w-full"
                onClick={handleCreate}
                disabled={creating || !form.title.trim()}
              >
                {creating ? "Creating..." : "Create issue"}
              </button>
            </div>
          </div>

          <div className="card">
            <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between mb-4">
              <h2 className="text-lg font-semibold">All issues</h2>
              <div className="flex flex-wrap gap-2 text-sm">
                <select
                  className="input"
                  value={filterStatus}
                  onChange={(e) =>
                    setFilterStatus(e.target.value as Status | "All")
                  }
                  style={{ maxWidth: 170 }}
                >
                  <option value="All">All statuses</option>
                  {statusOptions.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
                <select
                  className="input"
                  value={filterPriority}
                  onChange={(e) =>
                    setFilterPriority(e.target.value as Priority | "All")
                  }
                  style={{ maxWidth: 170 }}
                >
                  <option value="All">All priorities</option>
                  {priorityOptions.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {statusError && (
              <p className="mb-3 text-sm text-red-600" role="alert">
                {statusError}
              </p>
            )}

            {filteredIssues.length === 0 ? (
              <p className="text-sm text-slate-600">
                No issues yet. Create your first one on the left.
              </p>
            ) : (
              <div className="space-y-3 max-h-[540px] overflow-y-auto pr-1">
                {filteredIssues.map((issue) => (
                  <article
                    key={issue.id}
                    className="border border-slate-200 rounded-lg p-3 bg-white shadow-sm"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <h3 className="font-medium mb-1">{issue.title}</h3>
                        <p className="text-sm text-slate-700 mb-2 line-clamp-3 whitespace-pre-wrap">
                          {issue.description}
                        </p>
                        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
                          <span>
                            Assigned to{" "}
                            <span className="font-medium">
                              {issue.assignedTo || "Unassigned"}
                            </span>
                          </span>
                          <span>•</span>
                          <span>
                            Created by{" "}
                            <span className="font-medium">
                              {issue.createdBy}
                            </span>
                          </span>
                          {issue.createdAt && (
                            <>
                              <span>•</span>
                              <span>
                                {issue.createdAt.toLocaleString(undefined, {
                                  dateStyle: "short",
                                  timeStyle: "short"
                                })}
                              </span>
                            </>
                          )}
                        </div>
                      </div>
                      <div className="flex flex-col items-end gap-2 text-xs min-w-[120px]">
                        <span
                          className={`badge ${
                            issue.priority === "Low"
                              ? "badge-low"
                              : issue.priority === "Medium"
                              ? "badge-medium"
                              : "badge-high"
                          }`}
                        >
                          {issue.priority}
                        </span>
                        <select
                          className="input text-xs"
                          value={issue.status}
                          onChange={(e) =>
                            handleStatusChange(
                              issue,
                              e.target.value as Status
                            )
                          }
                        >
                          {statusOptions.map((s) => (
                            <option key={s} value={s}>
                              {s}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </div>
        </section>
      </div>
    </main>
  );
}

