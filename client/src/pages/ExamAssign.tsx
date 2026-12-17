import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  ClipboardList,
  Eye,
  LoaderCircle,
  Lock,
  Pencil,
  RotateCcw,
  Search,
  Sparkles,
  Trash2,
  UserCheck,
  Users,
} from "lucide-react";

import api from "@/lib/api";
import { Modal } from "@/components/common/Modal";
import { ConfirmModal } from "@/components/common/ConfirmModal";
import { Breadcrumb } from "@/components/common/Breadcrumb";
import { PageHeader } from "@/components/common/PageHeader";
import { StatusTabs, type StatusTabOption } from "@/components/common/StatusTabs";
import { ListingSkeleton } from "@/components/tables/ListingSkeleton";
import { useAppSelector } from "../../redux/hooks";

/* ------------------------------------------------------------------ */
/* Types and helpers                                                   */
/* ------------------------------------------------------------------ */

type Assignment = {
  id: number;
  teacher_id: number;
  teacher_name: string | null;
  employee_code: string | null;
  exam_id: number;
  exam_name: string | null;
  subject_id: number;
  subject_name: string | null;
  class_id: number | null;
  class_name: string | null;
  section_name: string | null;
  section_stream: string | null;
  assign_till: string | null;
  marks_count: number;
  deleted_at: string | null;
};

type ExamItem = {
  id: number;
  name: string;
  class_id: number | null;
  class_name: string | null;
  start_date: string | null;
  end_date: string | null;
  status: string | null;
};

type Teacher = { id: number; name: string; code: string | null };

type GridRow = {
  subject_id: number;
  subject_name: string;
  section_id: number;
  section_name: string;
  section_stream: string | null;
  assignment_id: number | null;
  teacher_id: number | null;
  teacher_name: string | null;
  assign_till: string | null;
  marks_count: number;
  timetable_teacher_id: number | null;
  timetable_teacher_name: string | null;
};

type View = "exams" | "assignments" | "trash";

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

const formatDate = (value?: string | null, withTime = false) => {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    ...(withTime ? { hour: "2-digit", minute: "2-digit" } : {}),
  });
};

/** yyyy-MM-ddTHH:mm in local time, for <input type="datetime-local">. */
const toLocalInput = (value?: string | null) => {
  if (!value) return "";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

/** End of the day, a week after the exam ends: a sensible default marks deadline. */
const suggestDeadline = (exam?: ExamItem | null) => {
  const base = exam?.end_date ? new Date(exam.end_date) : new Date();
  base.setDate(base.getDate() + 7);
  base.setHours(23, 59, 0, 0);
  if (base < new Date()) {
    const soon = new Date();
    soon.setDate(soon.getDate() + 7);
    soon.setHours(23, 59, 0, 0);
    return toLocalInput(soon.toISOString());
  }
  return toLocalInput(base.toISOString());
};

const deadlineState = (till: string | null): { label: string; tone: string } => {
  if (!till) return { label: "No deadline", tone: "bg-slate-100 text-slate-600" };
  const ms = new Date(till).getTime() - Date.now();
  if (ms < 0) return { label: `Closed ${formatDate(till)}`, tone: "bg-slate-100 text-slate-600" };
  const days = Math.ceil(ms / 86_400_000);
  return days <= 3
    ? { label: `Closes in ${plural(days, "day")}`, tone: "bg-amber-50 text-amber-800" }
    : { label: `Open till ${formatDate(till)}`, tone: "bg-emerald-50 text-emerald-700" };
};

const sectionText = (name: string | null, stream: string | null) =>
  `${name ?? "?"}${stream && stream.toLowerCase() !== (name ?? "").toLowerCase() ? ` (${stream})` : ""}`;

const STATUS_STYLES: Record<string, string> = {
  draft: "bg-slate-100 text-slate-600",
  published: "bg-[#eef0fd] text-[#1a1d70]",
  completed: "bg-emerald-50 text-emerald-700",
  cancelled: "bg-red-50 text-red-700",
};

/* ------------------------------------------------------------------ */
/* Page                                                                */
/* ------------------------------------------------------------------ */

export default function ExamAssign() {
  const isAdmin = useAppSelector((state) => state.auth.user?.role) === "admin";
  const sessionName = useAppSelector(
    (state) => (state as { academicYear?: { selectedAcademicYear?: { name?: string } | null } }).academicYear?.selectedAcademicYear?.name,
  );

  const [view, setView] = useState<View>("exams");
  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [trash, setTrash] = useState<Assignment[]>([]);
  const [exams, setExams] = useState<ExamItem[]>([]);
  const [subjectCounts, setSubjectCounts] = useState<Map<number, number>>(new Map());
  const [teachers, setTeachers] = useState<Teacher[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  const [search, setSearch] = useState("");
  const [classFilter, setClassFilter] = useState("");
  const [deadlineFilter, setDeadlineFilter] = useState<"" | "open" | "closed">("");

  const [gridExam, setGridExam] = useState<ExamItem | null>(null);
  const [editItem, setEditItem] = useState<Assignment | null>(null);
  const [viewItem, setViewItem] = useState<Assignment | null>(null);
  const [deleteItem, setDeleteItem] = useState<Assignment | null>(null);
  const [restoreItem, setRestoreItem] = useState<Assignment | null>(null);
  const [permanentDeleteItem, setPermanentDeleteItem] = useState<Assignment | null>(null);

  const load = useCallback(async () => {
    setIsLoading(true);
    try {
      const [live, trashed, examList, teacherList, subjectList] = await Promise.all([
        api.get("/exam-assign", { params: { status: "all" } }),
        api.get("/exam-assign", { params: { status: "trash" } }),
        api.post("/exam/get-exams?status=all", {}),
        api.get("/teacher/get-teachers", { params: { status: "active", page: 1, limit: 1000 } }),
        api.get("/subjects/get-subjects", { params: { status: "all", page: 1, limit: 500 } }),
      ]);
      setAssignments(live.data?.data ?? []);
      setTrash(trashed.data?.data ?? []);
      setExams(Array.isArray(examList.data?.data) ? examList.data.data : []);

      const tData = teacherList.data?.data;
      const tRows: Record<string, unknown>[] = Array.isArray(tData) ? tData : Array.isArray(tData?.teachers) ? tData.teachers : [];
      setTeachers(
        tRows
          .map((t) => ({
            id: Number(t.id),
            name: `${String(t.first_name ?? "")} ${String(t.last_name ?? "")}`.trim(),
            code: (t.employee_code as string | null) ?? null,
          }))
          .sort((a, b) => a.name.localeCompare(b.name)),
      );

      // Subjects per class: how many papers each exam needs.
      const counts = new Map<number, number>();
      for (const s of (subjectList.data?.data?.subjects ?? []) as { class_id: number | null }[]) {
        if (s.class_id) counts.set(Number(s.class_id), (counts.get(Number(s.class_id)) ?? 0) + 1);
      }
      setSubjectCounts(counts);
    } catch (error) {
      console.error("Failed to load exam assignments:", error);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  /* Exams with progress ------------------------------------------------ */
  const examRows = useMemo(() => {
    const byExam = new Map<number, Assignment[]>();
    for (const a of assignments) byExam.set(a.exam_id, [...(byExam.get(a.exam_id) ?? []), a]);
    return exams.map((exam) => {
      const list = byExam.get(exam.id) ?? [];
      const needed = exam.class_id ? subjectCounts.get(Number(exam.class_id)) ?? 0 : 0;
      const open = list.filter((a) => !a.assign_till || new Date(a.assign_till) > new Date()).length;
      return {
        exam,
        assigned: list.length,
        needed,
        open,
        marks: list.reduce((sum, a) => sum + a.marks_count, 0),
        teachers: new Set(list.map((a) => a.teacher_id)).size,
      };
    });
  }, [exams, assignments, subjectCounts]);

  const classOptions = useMemo(
    () =>
      Array.from(new Map(exams.filter((e) => e.class_id).map((e) => [String(e.class_id), e.class_name ?? ""])).entries()).map(([id, name]) => ({
        id,
        name,
      })),
    [exams],
  );

  const keyword = search.trim().toLowerCase();

  const visibleExams = useMemo(
    () =>
      examRows.filter(
        (r) =>
          (!classFilter || String(r.exam.class_id) === classFilter) &&
          (!keyword || `${r.exam.name} ${r.exam.class_name ?? ""}`.toLowerCase().includes(keyword)),
      ),
    [examRows, classFilter, keyword],
  );

  const filterAssignments = useCallback(
    (list: Assignment[]) =>
      list.filter((a) => {
        if (classFilter && String(a.class_id) !== classFilter) return false;
        if (deadlineFilter) {
          const closed = Boolean(a.assign_till && new Date(a.assign_till) < new Date());
          if (deadlineFilter === "open" && closed) return false;
          if (deadlineFilter === "closed" && !closed) return false;
        }
        if (!keyword) return true;
        return [a.teacher_name, a.employee_code, a.exam_name, a.subject_name, a.class_name, a.section_name].some((v) =>
          (v ?? "").toLowerCase().includes(keyword),
        );
      }),
    [classFilter, deadlineFilter, keyword],
  );

  const visibleAssignments = useMemo(() => filterAssignments(assignments), [assignments, filterAssignments]);
  const visibleTrash = useMemo(() => filterAssignments(trash), [trash, filterAssignments]);

  const totals = useMemo(() => {
    const incomplete = examRows.filter((r) => r.needed > 0 && r.assigned < r.needed && r.exam.status !== "cancelled").length;
    return {
      assignments: assignments.length,
      open: assignments.filter((a) => !a.assign_till || new Date(a.assign_till) > new Date()).length,
      incomplete,
      teachers: new Set(assignments.map((a) => a.teacher_id)).size,
    };
  }, [assignments, examRows]);

  const tabs: StatusTabOption<View>[] = [
    { value: "exams", label: "By exam", count: exams.length },
    { value: "assignments", label: "All assignments", count: assignments.length },
    { value: "trash", label: "Trash", count: trash.length },
  ];

  const runAndReload = async (work: () => Promise<unknown>, close: () => void) => {
    try {
      await work();
      await load();
    } catch {
      // API client shows the reason.
    } finally {
      close();
    }
  };

  return (
    <div>
      <Breadcrumb items={[{ label: "Exam Assignment" }]} />

      <PageHeader
        title="Exam Assignment"
        description={`Choose which teacher enters marks for each subject of an exam${sessionName ? ` (${sessionName})` : ""}. Teachers can enter marks only for their assigned subjects, until the deadline.`}
      />

      {!isLoading && (
        <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
          <SummaryTile icon={<ClipboardList className="h-5 w-5" />} label="Assignments" value={totals.assignments} tone="bg-[#eef0fd] text-[#1a1d70]" />
          <SummaryTile icon={<CalendarClock className="h-5 w-5" />} label="Open for marks entry" value={totals.open} tone="bg-emerald-50 text-emerald-700" />
          <SummaryTile
            icon={<AlertTriangle className="h-5 w-5" />}
            label="Exams missing teachers"
            value={totals.incomplete}
            tone={totals.incomplete ? "bg-amber-50 text-amber-700" : "bg-slate-100 text-slate-600"}
          />
          <SummaryTile icon={<Users className="h-5 w-5" />} label="Teachers assigned" value={totals.teachers} tone="bg-violet-50 text-violet-700" />
        </div>
      )}

      <div className="overflow-hidden rounded-xl border border-border bg-card">
        <div className="flex flex-col gap-3 border-b border-border p-4 xl:flex-row xl:items-center xl:gap-4">
          <div className="relative w-full xl:max-w-xs">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <input
              type="search"
              placeholder={view === "exams" ? "Search exam or class..." : "Search teacher, subject, exam, class..."}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="h-9 w-full rounded-lg bg-muted pl-9 pr-4 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/30"
            />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={classFilter}
              onChange={(e) => setClassFilter(e.target.value)}
              aria-label="Filter by class"
              className="h-9 rounded-lg border border-border bg-background px-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/30"
            >
              <option value="">All classes</option>
              {classOptions.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            {view !== "exams" && (
              <select
                value={deadlineFilter}
                onChange={(e) => setDeadlineFilter(e.target.value as "" | "open" | "closed")}
                aria-label="Filter by deadline"
                className="h-9 rounded-lg border border-border bg-background px-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/30"
              >
                <option value="">Any deadline</option>
                <option value="open">Open</option>
                <option value="closed">Closed</option>
              </select>
            )}
          </div>
          <StatusTabs options={tabs} value={view} onChange={setView} disabled={isLoading} className="xl:ml-auto" />
        </div>

        {isLoading ? (
          <div className="px-6">
            <ListingSkeleton columns={5} rows={8} />
          </div>
        ) : view === "exams" ? (
          visibleExams.length === 0 ? (
            <EmptyState text={keyword || classFilter ? "No exams match the filters." : "No exams in this session yet. Create exams first."} />
          ) : (
            <ul className="divide-y divide-border">
              {visibleExams.map(({ exam, assigned, needed, open, marks, teachers: teacherCount }) => {
                const missing = Math.max(0, needed - assigned);
                const pct = needed ? Math.round((Math.min(assigned, needed) / needed) * 100) : 0;
                return (
                  <li key={exam.id} className="flex flex-col gap-3 px-5 py-3.5 transition-colors hover:bg-muted/30 lg:flex-row lg:items-center lg:gap-5">
                    <div className="min-w-0 lg:w-72">
                      <div className="flex items-center gap-2">
                        <p className="truncate text-sm font-semibold text-foreground">{exam.name}</p>
                        {exam.status && (
                          <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold capitalize ${STATUS_STYLES[exam.status] ?? STATUS_STYLES.draft}`}>
                            {exam.status}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-muted-foreground">
                        {exam.class_name ?? "No class"} · {formatDate(exam.start_date)} – {formatDate(exam.end_date)}
                      </p>
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="mb-1 flex items-center justify-between text-xs">
                        <span className={missing ? "font-medium text-amber-700" : "font-medium text-emerald-700"}>
                          {needed === 0
                            ? "No subjects in this class"
                            : missing
                              ? `${assigned} of ${needed} subjects assigned · ${missing} missing`
                              : `All ${needed} subjects assigned`}
                        </span>
                        <span className="text-muted-foreground">
                          {plural(teacherCount, "teacher")} · {marks} marks · {open} open
                        </span>
                      </div>
                      <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                        <div className={`h-full rounded-full ${missing ? "bg-amber-500" : "bg-emerald-500"}`} style={{ width: `${pct}%` }} />
                      </div>
                    </div>

                    {isAdmin && (
                      <button
                        type="button"
                        onClick={() => setGridExam(exam)}
                        disabled={!exam.class_id || needed === 0}
                        className="inline-flex shrink-0 items-center gap-2 rounded-lg border border-border px-3 py-1.5 text-sm font-medium text-foreground hover:border-[#4a4ebd] hover:text-[#1a1d70] disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        <UserCheck className="h-4 w-4" />
                        {assigned ? "Manage teachers" : "Assign teachers"}
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          )
        ) : (
          <AssignmentList
            items={view === "trash" ? visibleTrash : visibleAssignments}
            inTrash={view === "trash"}
            isAdmin={isAdmin}
            emptyText={
              view === "trash" ? "Trash is empty." : keyword || classFilter || deadlineFilter ? "No assignments match the filters." : "No assignments yet."
            }
            onView={setViewItem}
            onEdit={setEditItem}
            onDelete={setDeleteItem}
            onRestore={setRestoreItem}
            onPermanentDelete={setPermanentDeleteItem}
          />
        )}

        <div className="border-t border-border px-6 py-3 text-sm text-muted-foreground">
          {view === "exams"
            ? `Showing ${visibleExams.length} of ${exams.length} exams`
            : `Showing ${(view === "trash" ? visibleTrash : visibleAssignments).length} of ${(view === "trash" ? trash : assignments).length} assignments`}
        </div>
      </div>

      {gridExam && (
        <ExamGridModal
          exam={gridExam}
          teachers={teachers}
          onClose={() => setGridExam(null)}
          onSaved={async () => {
            setGridExam(null);
            await load();
          }}
        />
      )}

      {editItem && (
        <EditAssignmentModal
          item={editItem}
          teachers={teachers}
          onClose={() => setEditItem(null)}
          onSaved={async () => {
            setEditItem(null);
            await load();
          }}
        />
      )}

      <Modal isOpen={!!viewItem} onClose={() => setViewItem(null)} title="Assignment Details">
        {viewItem && <AssignmentDetails item={viewItem} />}
      </Modal>

      <ConfirmModal
        isOpen={!!deleteItem}
        onClose={() => setDeleteItem(null)}
        onConfirm={() => runAndReload(() => api.delete(`/exam-assign/${deleteItem!.id}`), () => setDeleteItem(null))}
        title="Remove assignment"
        description={`Remove ${deleteItem?.teacher_name ?? ""} from ${deleteItem?.subject_name ?? ""} (${deleteItem?.class_name ?? ""} ${deleteItem?.section_name ?? ""}) for "${deleteItem?.exam_name ?? ""}"? It goes to the trash.`}
        confirmLabel="Move to Trash"
      />

      <ConfirmModal
        isOpen={!!restoreItem}
        onClose={() => setRestoreItem(null)}
        onConfirm={() => runAndReload(() => api.patch(`/exam-assign/${restoreItem!.id}/restore`), () => setRestoreItem(null))}
        title="Restore assignment"
        description={`Restore ${restoreItem?.teacher_name ?? ""} for ${restoreItem?.subject_name ?? ""} ("${restoreItem?.exam_name ?? ""}")?`}
        confirmLabel="Restore"
      />

      <ConfirmModal
        isOpen={!!permanentDeleteItem}
        onClose={() => setPermanentDeleteItem(null)}
        onConfirm={() =>
          runAndReload(() => api.delete(`/exam-assign/${permanentDeleteItem!.id}/hard-delete`), () => setPermanentDeleteItem(null))
        }
        title="Delete permanently"
        description="Permanently delete this assignment? This cannot be undone."
        confirmLabel="Delete Permanently"
        variant="danger"
      />
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Pieces                                                              */
/* ------------------------------------------------------------------ */

function SummaryTile({ icon, label, value, tone }: { icon: React.ReactNode; label: string; value: number; tone: string }) {
  return (
    <div className="flex items-center gap-3 rounded-xl border border-border bg-card p-3.5">
      <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${tone}`}>{icon}</div>
      <div className="min-w-0">
        <p className="text-xl font-bold leading-tight text-foreground">{value}</p>
        <p className="truncate text-xs text-muted-foreground">{label}</p>
      </div>
    </div>
  );
}

function IconButton({
  title,
  onClick,
  disabled = false,
  className = "",
  children,
}: {
  title: string;
  onClick: () => void;
  disabled?: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      onClick={disabled ? undefined : onClick}
      disabled={disabled}
      className={`inline-flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground transition-colors enabled:hover:bg-muted enabled:hover:text-foreground disabled:cursor-not-allowed disabled:opacity-35 ${className}`}
    >
      {children}
    </button>
  );
}

function EmptyState({ text }: { text: string }) {
  return (
    <div className="flex flex-col items-center gap-3 px-6 py-12 text-center">
      <div className="flex h-12 w-12 items-center justify-center rounded-full bg-muted">
        <ClipboardList className="h-6 w-6 text-muted-foreground" />
      </div>
      <p className="text-sm text-muted-foreground">{text}</p>
    </div>
  );
}

function AssignmentList({
  items,
  inTrash,
  isAdmin,
  emptyText,
  onView,
  onEdit,
  onDelete,
  onRestore,
  onPermanentDelete,
}: {
  items: Assignment[];
  inTrash: boolean;
  isAdmin: boolean;
  emptyText: string;
  onView: (a: Assignment) => void;
  onEdit: (a: Assignment) => void;
  onDelete: (a: Assignment) => void;
  onRestore: (a: Assignment) => void;
  onPermanentDelete: (a: Assignment) => void;
}) {
  const [limit, setLimit] = useState(100);
  if (items.length === 0) return <EmptyState text={emptyText} />;

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-sm">
        <thead className="bg-muted/50 text-xs uppercase tracking-wide text-muted-foreground">
          <tr>
            <th className="px-5 py-2.5 font-medium">Class &amp; section</th>
            <th className="px-3 py-2.5 font-medium">Subject</th>
            <th className="px-3 py-2.5 font-medium">Exam</th>
            <th className="px-3 py-2.5 font-medium">Teacher</th>
            <th className="px-3 py-2.5 font-medium">Marks entry</th>
            <th className="px-3 py-2.5 text-right font-medium">Marks</th>
            <th className="px-5 py-2.5" />
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {items.slice(0, limit).map((a) => {
            const deadline = deadlineState(a.assign_till);
            return (
              <tr key={a.id} className="hover:bg-muted/30">
                <td className="whitespace-nowrap px-5 py-2.5">
                  <span className="font-medium text-foreground">{a.class_name}</span>{" "}
                  <span className="text-muted-foreground">· {sectionText(a.section_name, a.section_stream)}</span>
                </td>
                <td className="px-3 py-2.5 font-medium text-foreground">{a.subject_name}</td>
                <td className="px-3 py-2.5 text-muted-foreground">{a.exam_name}</td>
                <td className="px-3 py-2.5">
                  <span className="text-foreground">{a.teacher_name?.trim()}</span>
                  {a.employee_code && <span className="ml-1 text-xs text-muted-foreground">{a.employee_code}</span>}
                </td>
                <td className="px-3 py-2.5">
                  <span className={`whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold ${deadline.tone}`}>{deadline.label}</span>
                </td>
                <td className="px-3 py-2.5 text-right text-foreground">{a.marks_count}</td>
                <td className="px-5 py-2.5">
                  <div className="flex justify-end gap-0.5">
                    {inTrash ? (
                      isAdmin && (
                        <>
                          <IconButton title="Restore" onClick={() => onRestore(a)} className="enabled:hover:text-emerald-600">
                            <RotateCcw className="h-4 w-4" />
                          </IconButton>
                          <IconButton
                            title={a.marks_count ? "Marks are still linked; can't delete permanently" : "Delete permanently"}
                            onClick={() => onPermanentDelete(a)}
                            disabled={a.marks_count > 0}
                            className="enabled:hover:bg-red-50 enabled:hover:text-red-600"
                          >
                            <Trash2 className="h-4 w-4" />
                          </IconButton>
                        </>
                      )
                    ) : (
                      <>
                        <IconButton title="View" onClick={() => onView(a)}>
                          <Eye className="h-4 w-4" />
                        </IconButton>
                        {isAdmin && (
                          <>
                            <IconButton title="Change teacher or deadline" onClick={() => onEdit(a)}>
                              <Pencil className="h-4 w-4" />
                            </IconButton>
                            <IconButton
                              title={a.marks_count ? `Has ${plural(a.marks_count, "mark")}. Change the teacher instead.` : "Remove"}
                              onClick={() => onDelete(a)}
                              disabled={a.marks_count > 0}
                              className="enabled:hover:bg-red-50 enabled:hover:text-red-600"
                            >
                              <Trash2 className="h-4 w-4" />
                            </IconButton>
                          </>
                        )}
                      </>
                    )}
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {items.length > limit && (
        <div className="border-t border-border p-3 text-center">
          <button type="button" onClick={() => setLimit((n) => n + 200)} className="text-sm font-medium text-primary hover:underline">
            Show more ({items.length - limit} left)
          </button>
        </div>
      )}
    </div>
  );
}

function AssignmentDetails({ item }: { item: Assignment }) {
  const deadline = deadlineState(item.assign_till);
  const rows: [string, React.ReactNode][] = [
    ["Teacher", `${item.teacher_name?.trim() ?? "—"}${item.employee_code ? ` (${item.employee_code})` : ""}`],
    ["Exam", item.exam_name ?? "—"],
    ["Class & section", `${item.class_name ?? "—"} · ${sectionText(item.section_name, item.section_stream)}`],
    ["Subject", item.subject_name ?? "—"],
    ["Marks entry", <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${deadline.tone}`}>{deadline.label}</span>],
    ["Deadline", formatDate(item.assign_till, true)],
    ["Marks entered", String(item.marks_count)],
  ];
  return (
    <dl className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-2">
      {rows.map(([label, value]) => (
        <div key={label} className="rounded-lg bg-muted/40 p-3">
          <dt className="text-xs text-muted-foreground">{label}</dt>
          <dd className="mt-0.5 font-medium text-foreground">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function TeacherSelect({
  value,
  teachers,
  onChange,
  disabled,
  allowEmpty = true,
}: {
  value: number | null;
  teachers: Teacher[];
  onChange: (id: number | null) => void;
  disabled?: boolean;
  allowEmpty?: boolean;
}) {
  return (
    <select
      value={value ?? ""}
      onChange={(e) => onChange(e.target.value ? Number(e.target.value) : null)}
      disabled={disabled}
      className="h-9 w-full rounded-lg border border-border bg-background px-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/30 disabled:opacity-60"
    >
      {allowEmpty && <option value="">Not assigned</option>}
      {teachers.map((t) => (
        <option key={t.id} value={t.id}>
          {t.name}
          {t.code ? ` (${t.code})` : ""}
        </option>
      ))}
    </select>
  );
}

/** Assign the teacher of every subject of one exam in one go. */
function ExamGridModal({
  exam,
  teachers,
  onClose,
  onSaved,
}: {
  exam: ExamItem;
  teachers: Teacher[];
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [rows, setRows] = useState<GridRow[]>([]);
  const [choice, setChoice] = useState<Map<number, number | null>>(new Map());
  const [deadline, setDeadline] = useState("");
  const [applyDeadline, setApplyDeadline] = useState(true);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const result = await api.get(`/exam-assign/exam/${exam.id}/grid`);
        if (!alive) return;
        const list: GridRow[] = result.data?.data?.subjects ?? [];
        setRows(list);
        setChoice(new Map(list.map((r) => [r.subject_id, r.teacher_id])));
        const existing = list.find((r) => r.assign_till)?.assign_till;
        setDeadline(existing ? toLocalInput(existing) : suggestDeadline(exam));
        setApplyDeadline(!list.some((r) => r.assignment_id));
      } catch {
        // API client shows the reason.
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, [exam]);

  const sections = useMemo(() => {
    const map = new Map<number, { name: string; stream: string | null; rows: GridRow[] }>();
    for (const r of rows) {
      const entry = map.get(r.section_id) ?? { name: r.section_name, stream: r.section_stream, rows: [] };
      entry.rows.push(r);
      map.set(r.section_id, entry);
    }
    return [...map.values()];
  }, [rows]);

  const changed = rows.filter((r) => (choice.get(r.subject_id) ?? null) !== (r.teacher_id ?? null));
  const unassigned = rows.filter((r) => !choice.get(r.subject_id)).length;
  const suggestable = rows.filter((r) => !choice.get(r.subject_id) && r.timetable_teacher_id).length;

  const setTeacher = (subjectId: number, teacherId: number | null) =>
    setChoice((prev) => new Map(prev).set(subjectId, teacherId));

  const fillFromTimetable = () =>
    setChoice((prev) => {
      const next = new Map(prev);
      for (const r of rows) if (!next.get(r.subject_id) && r.timetable_teacher_id) next.set(r.subject_id, r.timetable_teacher_id);
      return next;
    });

  const save = async () => {
    // With "apply deadline" every subject that has a teacher is sent so the deadline reaches all of them.
    const toSend = applyDeadline ? rows.filter((r) => choice.get(r.subject_id) || r.assignment_id) : changed;
    if (toSend.length === 0) {
      onClose();
      return;
    }
    setSaving(true);
    try {
      await api.post("/exam-assign/exam-grid", {
        exam_id: exam.id,
        // Sent as typed (local time): the column has no time zone, like the existing deadlines.
        ...(applyDeadline ? { assign_till: deadline || null } : {}),
        items: toSend.map((r) => ({ subject_id: r.subject_id, teacher_id: choice.get(r.subject_id) ?? null })),
      });
      await onSaved();
    } catch {
      // API client shows the reason; keep the modal open.
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal isOpen onClose={saving ? () => {} : onClose} title={`${exam.name} · ${exam.class_name ?? ""}`} size="xl">
      {loading ? (
        <div className="flex items-center justify-center gap-2 py-12 text-sm text-muted-foreground">
          <LoaderCircle className="h-4 w-4 animate-spin" /> Loading subjects...
        </div>
      ) : rows.length === 0 ? (
        <EmptyState text="This class has no subjects this session. Add them on the Subjects page." />
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-end gap-3 rounded-xl bg-muted/40 p-3">
            <label className="block">
              <span className="mb-1 block text-xs font-medium text-muted-foreground">Marks entry deadline</span>
              <input
                type="datetime-local"
                value={deadline}
                onChange={(e) => setDeadline(e.target.value)}
                className="h-9 rounded-lg border border-border bg-background px-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/30"
              />
            </label>
            <label className="flex items-center gap-2 pb-2 text-sm text-foreground">
              <input type="checkbox" checked={applyDeadline} onChange={(e) => setApplyDeadline(e.target.checked)} />
              Apply to all subjects
            </label>
            <div className="ml-auto flex items-center gap-3 pb-1 text-xs text-muted-foreground">
              <span>
                Exam: {formatDate(exam.start_date)} – {formatDate(exam.end_date)}
              </span>
              {suggestable > 0 && (
                <button
                  type="button"
                  onClick={fillFromTimetable}
                  className="inline-flex items-center gap-1 rounded-md bg-[#eef0fd] px-2 py-1 font-medium text-[#1a1d70] hover:bg-[#e0e3fb]"
                >
                  <Sparkles className="h-3.5 w-3.5" /> Fill {suggestable} from timetable
                </button>
              )}
            </div>
          </div>

          <div className="max-h-[55vh] space-y-4 overflow-y-auto pr-1">
            {sections.map((sec) => (
              <div key={sec.name} className="overflow-hidden rounded-xl border border-border">
                <div className="bg-muted/50 px-4 py-2 text-sm font-semibold text-foreground">
                  Section {sectionText(sec.name, sec.stream)}
                </div>
                <ul className="divide-y divide-border">
                  {sec.rows.map((r) => {
                    const selected = choice.get(r.subject_id) ?? null;
                    const locked = r.marks_count > 0;
                    const isChanged = selected !== (r.teacher_id ?? null);
                    return (
                      <li key={r.subject_id} className={`grid grid-cols-1 items-center gap-2 px-4 py-2 sm:grid-cols-[1fr_16rem] ${isChanged ? "bg-amber-50/40" : ""}`}>
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-foreground">
                            {r.subject_name}
                            {isChanged && <span className="ml-2 text-[11px] font-semibold text-amber-700">changed</span>}
                          </p>
                          <p className="text-xs text-muted-foreground">
                            {r.timetable_teacher_name ? `Teaches it: ${r.timetable_teacher_name}` : "Not in the timetable"}
                            {locked && (
                              <span className="ml-2 inline-flex items-center gap-1 text-slate-600">
                                <Lock className="h-3 w-3" /> {r.marks_count} marks entered
                              </span>
                            )}
                          </p>
                        </div>
                        <TeacherSelect
                          value={selected}
                          teachers={teachers}
                          onChange={(id) => setTeacher(r.subject_id, id)}
                          allowEmpty={!locked}
                        />
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
            <p className="text-sm text-muted-foreground">
              {unassigned ? (
                <span className="inline-flex items-center gap-1 text-amber-700">
                  <AlertTriangle className="h-4 w-4" /> {plural(unassigned, "subject")} without a teacher
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 text-emerald-700">
                  <CheckCircle2 className="h-4 w-4" /> Every subject has a teacher
                </span>
              )}
              {changed.length > 0 && ` · ${plural(changed.length, "change")}`}
            </p>
            <div className="flex gap-3">
              <button
                type="button"
                onClick={onClose}
                disabled={saving}
                className="rounded-lg border border-border px-4 py-2 text-sm font-medium text-foreground hover:bg-muted disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={save}
                disabled={saving || (changed.length === 0 && !applyDeadline)}
                className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:opacity-90 disabled:opacity-50"
              >
                {saving && <LoaderCircle className="h-4 w-4 animate-spin" />}
                Save
              </button>
            </div>
          </div>
        </div>
      )}
    </Modal>
  );
}

function EditAssignmentModal({
  item,
  teachers,
  onClose,
  onSaved,
}: {
  item: Assignment;
  teachers: Teacher[];
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [teacherId, setTeacherId] = useState<number | null>(item.teacher_id);
  const [deadline, setDeadline] = useState(toLocalInput(item.assign_till));
  const [saving, setSaving] = useState(false);

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!teacherId) return;
    setSaving(true);
    try {
      await api.patch(`/exam-assign/${item.id}`, {
        teacher_id: teacherId,
        assign_till: deadline || null, // local time, as typed
      });
      await onSaved();
    } catch {
      // API client shows the reason.
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal isOpen onClose={saving ? () => {} : onClose} title="Change teacher or deadline">
      <form onSubmit={save} className="space-y-4">
        <div className="rounded-lg bg-muted/40 p-3 text-sm">
          <p className="font-medium text-foreground">
            {item.subject_name} · {item.class_name} {sectionText(item.section_name, item.section_stream)}
          </p>
          <p className="text-xs text-muted-foreground">
            {item.exam_name} · {plural(item.marks_count, "mark")} entered
          </p>
        </div>
        <label className="block">
          <span className="mb-1.5 block text-sm font-medium text-foreground">Teacher</span>
          <TeacherSelect value={teacherId} teachers={teachers} onChange={setTeacherId} allowEmpty={false} />
          {item.marks_count > 0 && (
            <span className="mt-1 block text-xs text-muted-foreground">Marks already entered stay as they are; the new teacher can edit them.</span>
          )}
        </label>
        <label className="block">
          <span className="mb-1.5 block text-sm font-medium text-foreground">Marks entry deadline</span>
          <input
            type="datetime-local"
            value={deadline}
            onChange={(e) => setDeadline(e.target.value)}
            className="h-10 w-full rounded-lg border border-border bg-background px-3 text-sm focus:outline-none focus:ring-2 focus:ring-primary/30"
          />
          <span className="mt-1 block text-xs text-muted-foreground">Leave empty for no deadline. Set a later date to reopen marks entry.</span>
        </label>
        <div className="flex justify-end gap-3 border-t border-border pt-4">
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className="rounded-lg border border-border px-4 py-2 text-sm font-medium text-foreground hover:bg-muted disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving || !teacherId}
            className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:opacity-90 disabled:opacity-50"
          >
            {saving && <LoaderCircle className="h-4 w-4 animate-spin" />}
            Save Changes
          </button>
        </div>
      </form>
    </Modal>
  );
}
