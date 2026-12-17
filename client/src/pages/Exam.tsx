import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import {
  AlertTriangle,
  CalendarDays,
  CheckCircle2,
  ClipboardList,
  Eye,
  LoaderCircle,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  UserCheck,
} from "lucide-react";

import api from "@/lib/api";
import { Modal } from "@/components/common/Modal";
import { ConfirmModal } from "@/components/common/ConfirmModal";
import { Breadcrumb } from "@/components/common/Breadcrumb";
import { PageHeader } from "@/components/common/PageHeader";
import { StatusTabs, type StatusTabOption } from "@/components/common/StatusTabs";
import { ListingSkeleton } from "@/components/tables/ListingSkeleton";
import { toast } from "sonner";
import { useAppSelector } from "../../redux/hooks";

/* ------------------------------------------------------------------ */
/* Types and helpers                                                   */
/* ------------------------------------------------------------------ */

type ExamStatus = "draft" | "published" | "completed" | "cancelled";
type MarkType = "number" | "letter";

type ExamItem = {
  id: number;
  name: string;
  exam_type: string;
  mark_type: MarkType;
  full_mark: string | null;
  pass_mark: string | null;
  grades: string | null;
  class_id: number;
  class_name: string;
  start_date: string; // YYYY-MM-DD
  end_date: string;
  status: ExamStatus;
  description: string | null;
  deleted_at?: string | null;
  subject_count?: number;
  assignment_count?: number;
  marks_count?: number;
};

type ClassOption = { id: number; class_name: string };

type Filter = "all" | ExamStatus | "trash";

const EXAM_TYPES = [
  { value: "term1", label: "Term 1", suggested: "First Term Examination" },
  { value: "term2", label: "Term 2", suggested: "Second Term Examination" },
  { value: "annual", label: "Annual", suggested: "Annual Examination" },
] as const;
const typeLabel = (t: string) => EXAM_TYPES.find((x) => x.value === t)?.label ?? t;

const STATUS: Record<ExamStatus, { label: string; tone: string; hint: string }> = {
  draft: { label: "Draft", tone: "bg-slate-100 text-slate-700", hint: "Being planned; not shown to students yet." },
  published: { label: "Published", tone: "bg-[#eef0fd] text-[#1a1d70]", hint: "Schedule is announced." },
  completed: { label: "Completed", tone: "bg-emerald-50 text-emerald-700", hint: "Exam is over." },
  cancelled: { label: "Cancelled", tone: "bg-red-50 text-red-700", hint: "Will not take place." },
};

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : /(s|sh|ch|x)$/.test(word) ? "es" : "s"}`;

/** Dates come as YYYY-MM-DD; parse as local dates so the day never shifts. */
const parseYmd = (value: string) => {
  const [y, m, d] = value.slice(0, 10).split("-").map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
};
const fmt = (value?: string | null) =>
  value ? parseYmd(value).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "—";
const fmtRange = (a: string, b: string) => {
  const s = parseYmd(a);
  const e = parseYmd(b);
  const sameYear = s.getFullYear() === e.getFullYear();
  const left = s.toLocaleDateString("en-IN", { day: "numeric", month: "short", ...(sameYear ? {} : { year: "numeric" }) });
  return `${left} – ${fmt(b)}`;
};
const toYmd = (value?: string | null) => {
  if (!value) return "";
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

const timing = (exam: { start_date: string; end_date: string; status: ExamStatus }) => {
  if (exam.status === "cancelled") return { label: "Cancelled", tone: "text-red-600" };
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const s = parseYmd(exam.start_date);
  const e = parseYmd(exam.end_date);
  if (today < s) {
    const days = Math.round((s.getTime() - today.getTime()) / 86_400_000);
    return { label: days === 1 ? "Starts tomorrow" : `Starts in ${days} days`, tone: "text-[#1a1d70]" };
  }
  if (today <= e) return { label: "In progress", tone: "text-amber-700" };
  return { label: "Finished", tone: "text-muted-foreground" };
};

/* ------------------------------------------------------------------ */
/* Page                                                                */
/* ------------------------------------------------------------------ */

export default function Exam() {
  const location = useLocation();
  const portalBase = location.pathname.replace(/\/exam\/?$/, "");
  const isAdmin = useAppSelector((state) => state.auth.user?.role) === "admin";
  const session = useAppSelector(
    (state) =>
      (state as { academicYear?: { selectedAcademicYear?: { name?: string; start_date?: string; end_date?: string } | null } })
        .academicYear?.selectedAcademicYear,
  );

  const [exams, setExams] = useState<ExamItem[]>([]);
  const [trash, setTrash] = useState<ExamItem[]>([]);
  const [classes, setClasses] = useState<ClassOption[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  const [filter, setFilter] = useState<Filter>("all");
  const [search, setSearch] = useState("");
  const [classFilter, setClassFilter] = useState("");

  const [formState, setFormState] = useState<{ item: ExamItem | null; preset?: Partial<ExamItem> } | null>(null);
  const [viewItem, setViewItem] = useState<ExamItem | null>(null);
  const [deleteItem, setDeleteItem] = useState<ExamItem | null>(null);
  const [restoreItem, setRestoreItem] = useState<ExamItem | null>(null);
  const [permanentDeleteItem, setPermanentDeleteItem] = useState<ExamItem | null>(null);
  const [groupStatus, setGroupStatus] = useState<{ key: string; items: ExamItem[]; status: ExamStatus } | null>(null);

  const load = useCallback(async () => {
    setIsLoading(true);
    try {
      const [live, trashed, classList] = await Promise.all([
        api.post("/exam/get-exams?status=all", {}),
        api.post("/exam/get-exams?status=trash", {}),
        api.get("/class/get-classes", { params: { status: "active" } }),
      ]);
      setExams(Array.isArray(live.data?.data) ? live.data.data : []);
      setTrash(Array.isArray(trashed.data?.data) ? trashed.data.data : []);
      setClasses(Array.isArray(classList.data?.data) ? classList.data.data : []);
    } catch (error) {
      console.error("Failed to load exams:", error);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const counts = useMemo(() => {
    const c: Record<string, number> = { all: exams.length, trash: trash.length };
    for (const e of exams) c[e.status] = (c[e.status] ?? 0) + 1;
    return c;
  }, [exams, trash]);

  const tabs: StatusTabOption<Filter>[] = [
    { value: "all", label: "All", count: counts.all },
    { value: "draft", label: "Draft", count: counts.draft ?? 0 },
    { value: "published", label: "Published", count: counts.published ?? 0 },
    { value: "completed", label: "Completed", count: counts.completed ?? 0 },
    { value: "cancelled", label: "Cancelled", count: counts.cancelled ?? 0 },
    { value: "trash", label: "Trash", count: counts.trash },
  ];

  const visible = useMemo(() => {
    const base = filter === "trash" ? trash : filter === "all" ? exams : exams.filter((e) => e.status === filter);
    const keyword = search.trim().toLowerCase();
    return base.filter(
      (e) =>
        (!classFilter || String(e.class_id) === classFilter) &&
        (!keyword || `${e.name} ${e.class_name} ${typeLabel(e.exam_type)}`.toLowerCase().includes(keyword)),
    );
  }, [exams, trash, filter, search, classFilter]);

  // One group per exam round: same name, type and dates across classes.
  const groups = useMemo(() => {
    const map = new Map<string, ExamItem[]>();
    for (const e of visible) {
      const key = `${e.exam_type}|${e.name}|${e.start_date}|${e.end_date}`;
      map.set(key, [...(map.get(key) ?? []), e]);
    }
    return [...map.entries()].map(([key, items]) => ({ key, items, first: items[0] }));
  }, [visible]);

  const totals = useMemo(() => {
    const live = exams.filter((e) => e.status !== "cancelled");
    const upcoming = live.filter((e) => timing(e).label.startsWith("Starts")).length;
    const ongoing = live.filter((e) => timing(e).label === "In progress").length;
    const noTeachers = live.filter((e) => (e.subject_count ?? 0) > (e.assignment_count ?? 0)).length;
    return { total: exams.length, upcoming, ongoing, noTeachers };
  }, [exams]);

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

  const applyGroupStatus = async () => {
    if (!groupStatus) return;
    const targets = groupStatus.items.filter((e) => e.status !== groupStatus.status);
    let ok = 0;
    for (const exam of targets) {
      try {
        await api.post(`/exam/update-exam/${exam.id}`, { status: groupStatus.status }, { skipSuccessToast: true });
        ok++;
      } catch {
        // API client shows the reason for that class.
      }
    }
    if (ok) toast.success(`${plural(ok, "class")} set to ${STATUS[groupStatus.status].label}.`);
    setGroupStatus(null);
    await load();
  };

  const inTrash = filter === "trash";

  return (
    <div>
      <Breadcrumb items={[{ label: "Exams & Results" }, { label: "Exams" }]} />

      <PageHeader
        title="Exams"
        description={`Exam schedule for each class${session?.name ? ` in session ${session.name}` : ""}. Create one exam for many classes at once.`}
        action={
          isAdmin ? (
            <button
              type="button"
              onClick={() => setFormState({ item: null })}
              className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-opacity hover:opacity-90"
            >
              <Plus className="h-4 w-4" />
              Create Exam
            </button>
          ) : undefined
        }
      />

      {!isLoading && (
        <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
          <SummaryTile icon={<ClipboardList className="h-5 w-5" />} label="Exams this session" value={totals.total} tone="bg-[#eef0fd] text-[#1a1d70]" />
          <SummaryTile icon={<CalendarDays className="h-5 w-5" />} label="Upcoming" value={totals.upcoming} tone="bg-violet-50 text-violet-700" />
          <SummaryTile icon={<AlertTriangle className="h-5 w-5" />} label="In progress" value={totals.ongoing} tone="bg-amber-50 text-amber-700" />
          <SummaryTile
            icon={<UserCheck className="h-5 w-5" />}
            label="Missing exam teachers"
            value={totals.noTeachers}
            tone={totals.noTeachers ? "bg-amber-50 text-amber-700" : "bg-emerald-50 text-emerald-700"}
          />
        </div>
      )}

      <div className="overflow-hidden rounded-xl border border-border bg-card">
        <div className="flex flex-col gap-3 border-b border-border p-4 xl:flex-row xl:items-center xl:gap-4">
          <div className="relative w-full xl:max-w-xs">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <input
              type="search"
              placeholder="Search exam or class..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="h-9 w-full rounded-lg bg-muted pl-9 pr-4 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/30"
            />
          </div>
          <select
            value={classFilter}
            onChange={(e) => setClassFilter(e.target.value)}
            aria-label="Filter by class"
            className="h-9 rounded-lg border border-border bg-background px-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/30"
          >
            <option value="">All classes</option>
            {classes.map((c) => (
              <option key={c.id} value={c.id}>
                {c.class_name}
              </option>
            ))}
          </select>
          <StatusTabs options={tabs} value={filter} onChange={setFilter} disabled={isLoading} className="xl:ml-auto" />
        </div>

        {isLoading ? (
          <div className="px-6">
            <ListingSkeleton columns={6} rows={8} />
          </div>
        ) : groups.length === 0 ? (
          <div className="flex flex-col items-center gap-3 px-6 py-12 text-center text-sm text-muted-foreground">
            <ClipboardList className="h-8 w-8" />
            {search || classFilter ? "No exams match the filters." : inTrash ? "Trash is empty." : "No exams here yet."}
            {isAdmin && !inTrash && !search && !classFilter && (
              <button type="button" onClick={() => setFormState({ item: null })} className="font-medium text-primary hover:underline">
                Create the first exam
              </button>
            )}
          </div>
        ) : (
          <div className="divide-y divide-border">
            {groups.map(({ key, items, first }) => {
              const t = timing(first);
              const missingClasses = classes.filter((c) => !exams.some((e) => e.class_id === c.id && e.exam_type === first.exam_type));
              return (
                <section key={key}>
                  <header className="flex flex-wrap items-center gap-x-3 gap-y-1 bg-muted/40 px-5 py-2.5">
                    <h3 className="text-sm font-semibold text-foreground">{first.name}</h3>
                    <span className="rounded-md bg-background px-1.5 py-0.5 text-[11px] font-semibold text-muted-foreground">
                      {typeLabel(first.exam_type)}
                    </span>
                    <span className="text-xs text-muted-foreground">{fmtRange(first.start_date, first.end_date)}</span>
                    {!inTrash && <span className={`text-xs font-medium ${t.tone}`}>· {t.label}</span>}
                    <span className="text-xs text-muted-foreground">· {plural(items.length, "class")}</span>
                    {isAdmin && !inTrash && (
                      <div className="ml-auto flex items-center gap-2">
                        {missingClasses.length > 0 && (
                          <button
                            type="button"
                            onClick={() =>
                              setFormState({
                                item: null,
                                preset: { ...first, id: 0 },
                              })
                            }
                            className="text-xs font-medium text-primary hover:underline"
                            title={`Not yet created for: ${missingClasses.map((c) => c.class_name).join(", ")}`}
                          >
                            + Add {plural(missingClasses.length, "more class")}
                          </button>
                        )}
                        <select
                          value=""
                          onChange={(e) => e.target.value && setGroupStatus({ key, items, status: e.target.value as ExamStatus })}
                          aria-label="Set status for every class"
                          className="h-7 rounded-md border border-border bg-background px-1.5 text-xs"
                        >
                          <option value="">Set status for all…</option>
                          {(Object.keys(STATUS) as ExamStatus[]).map((s) => (
                            <option key={s} value={s}>
                              {STATUS[s].label}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                  </header>

                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm">
                      <tbody className="divide-y divide-border/60">
                        {items.map((exam) => {
                          const subjects = exam.subject_count ?? 0;
                          const assigned = exam.assignment_count ?? 0;
                          const used = assigned + (exam.marks_count ?? 0) > 0;
                          return (
                            <tr key={exam.id} className="hover:bg-muted/30">
                              <td className="w-40 px-5 py-2.5 font-medium text-foreground">{exam.class_name}</td>
                              <td className="w-28 px-3 py-2.5">
                                <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${STATUS[exam.status]?.tone}`}>
                                  {STATUS[exam.status]?.label ?? exam.status}
                                </span>
                              </td>
                              <td className="w-32 px-3 py-2.5 text-xs text-muted-foreground">
                                {exam.mark_type === "number" ? `Full ${Number(exam.full_mark)} · Pass ${Number(exam.pass_mark)}` : `Grades ${exam.grades}`}
                              </td>
                              <td className="px-3 py-2.5 text-xs">
                                {subjects === 0 ? (
                                  <span className="text-muted-foreground">No subjects in class</span>
                                ) : assigned >= subjects ? (
                                  <span className="inline-flex items-center gap-1 text-emerald-700">
                                    <CheckCircle2 className="h-3.5 w-3.5" /> All {subjects} subjects have a teacher
                                  </span>
                                ) : (
                                  <Link
                                    to={`${portalBase}/exam-assign`}
                                    className="inline-flex items-center gap-1 text-amber-700 hover:underline"
                                  >
                                    <AlertTriangle className="h-3.5 w-3.5" /> {assigned}/{subjects} subjects have a teacher
                                  </Link>
                                )}
                              </td>
                              <td className="w-24 px-3 py-2.5 text-right text-xs text-muted-foreground">{exam.marks_count ?? 0} marks</td>
                              <td className="w-36 px-5 py-2.5">
                                <div className="flex justify-end gap-0.5">
                                  {inTrash ? (
                                    isAdmin && (
                                      <>
                                        <IconButton title="Restore" onClick={() => setRestoreItem(exam)} className="enabled:hover:text-emerald-600">
                                          <RotateCcw className="h-4 w-4" />
                                        </IconButton>
                                        <IconButton
                                          title="Delete permanently"
                                          onClick={() => setPermanentDeleteItem(exam)}
                                          className="enabled:hover:bg-red-50 enabled:hover:text-red-600"
                                        >
                                          <Trash2 className="h-4 w-4" />
                                        </IconButton>
                                      </>
                                    )
                                  ) : (
                                    <>
                                      <IconButton title="View" onClick={() => setViewItem(exam)}>
                                        <Eye className="h-4 w-4" />
                                      </IconButton>
                                      {isAdmin && (
                                        <>
                                          <IconButton title="Edit" onClick={() => setFormState({ item: exam })}>
                                            <Pencil className="h-4 w-4" />
                                          </IconButton>
                                          <IconButton
                                            title={
                                              used
                                                ? `Has ${plural(assigned, "teacher assignment")} and ${plural(exam.marks_count ?? 0, "mark")}. Mark it cancelled instead.`
                                                : "Move to trash"
                                            }
                                            onClick={() => setDeleteItem(exam)}
                                            disabled={used}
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
                  </div>
                </section>
              );
            })}
          </div>
        )}

        <div className="border-t border-border px-6 py-3 text-sm text-muted-foreground">
          Showing {visible.length} of {inTrash ? trash.length : exams.length} exams in {plural(groups.length, "exam round")}
        </div>
      </div>

      {formState && (
        <ExamFormModal
          item={formState.item}
          preset={formState.preset}
          classes={classes}
          exams={exams}
          sessionStart={toYmd(session?.start_date)}
          sessionEnd={toYmd(session?.end_date)}
          onClose={() => setFormState(null)}
          onSaved={async () => {
            setFormState(null);
            await load();
          }}
        />
      )}

      <Modal isOpen={!!viewItem} onClose={() => setViewItem(null)} title="Exam Details">
        {viewItem && <ExamDetails exam={viewItem} portalBase={portalBase} />}
      </Modal>

      <ConfirmModal
        isOpen={!!groupStatus}
        onClose={() => setGroupStatus(null)}
        onConfirm={applyGroupStatus}
        title="Change status for every class"
        description={
          groupStatus
            ? `Set "${groupStatus.items[0].name}" to ${STATUS[groupStatus.status].label} for ${plural(
                groupStatus.items.filter((e) => e.status !== groupStatus.status).length,
                "class",
              )}? ${STATUS[groupStatus.status].hint}`
            : ""
        }
        confirmLabel="Apply"
      />

      <ConfirmModal
        isOpen={!!deleteItem}
        onClose={() => setDeleteItem(null)}
        onConfirm={() => runAndReload(() => api.delete(`/exam/delete-exam/${deleteItem!.id}`), () => setDeleteItem(null))}
        title="Move exam to trash"
        description={`Move "${deleteItem?.name ?? ""}" for ${deleteItem?.class_name ?? ""} to the trash? You can restore it later.`}
        confirmLabel="Move to Trash"
      />

      <ConfirmModal
        isOpen={!!restoreItem}
        onClose={() => setRestoreItem(null)}
        onConfirm={() => runAndReload(() => api.patch(`/exam/restore-exam/${restoreItem!.id}`), () => setRestoreItem(null))}
        title="Restore exam"
        description={`Restore "${restoreItem?.name ?? ""}" for ${restoreItem?.class_name ?? ""}?`}
        confirmLabel="Restore"
      />

      <ConfirmModal
        isOpen={!!permanentDeleteItem}
        onClose={() => setPermanentDeleteItem(null)}
        onConfirm={() =>
          runAndReload(() => api.delete(`/exam/hard-delete-exam/${permanentDeleteItem!.id}`), () => setPermanentDeleteItem(null))
        }
        title="Delete exam permanently"
        description={`Permanently delete "${permanentDeleteItem?.name ?? ""}" for ${permanentDeleteItem?.class_name ?? ""}? This cannot be undone.`}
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

function ExamDetails({ exam, portalBase }: { exam: ExamItem; portalBase: string }) {
  const t = timing(exam);
  const rows: [string, React.ReactNode][] = [
    ["Class", exam.class_name],
    ["Type", typeLabel(exam.exam_type)],
    ["Dates", fmtRange(exam.start_date, exam.end_date)],
    ["Timing", <span className={t.tone}>{t.label}</span>],
    ["Status", STATUS[exam.status]?.label ?? exam.status],
    ["Marks", exam.mark_type === "number" ? `Full ${Number(exam.full_mark)}, pass ${Number(exam.pass_mark)}` : `Grades: ${exam.grades}`],
    ["Exam teachers", `${exam.assignment_count ?? 0} of ${exam.subject_count ?? 0} subjects`],
    ["Marks entered", String(exam.marks_count ?? 0)],
  ];
  return (
    <div className="space-y-4 text-sm">
      <div>
        <h3 className="text-lg font-semibold text-foreground">{exam.name}</h3>
        {exam.description && <p className="text-muted-foreground">{exam.description}</p>}
      </div>
      <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {rows.map(([label, value]) => (
          <div key={label} className="rounded-lg bg-muted/40 p-3">
            <dt className="text-xs text-muted-foreground">{label}</dt>
            <dd className="mt-0.5 font-medium text-foreground">{value}</dd>
          </div>
        ))}
      </dl>
      <div className="flex gap-4 border-t border-border pt-3">
        <Link to={`${portalBase}/exam-assign`} className="font-medium text-primary hover:underline">
          Assign exam teachers →
        </Link>
        <Link to={`${portalBase}/marks-entry`} className="font-medium text-primary hover:underline">
          Marks entry →
        </Link>
      </div>
    </div>
  );
}

function ExamFormModal({
  item,
  preset,
  classes,
  exams,
  sessionStart,
  sessionEnd,
  onClose,
  onSaved,
}: {
  item: ExamItem | null;
  preset?: Partial<ExamItem>;
  classes: ClassOption[];
  exams: ExamItem[];
  sessionStart: string;
  sessionEnd: string;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const isEdit = Boolean(item);
  const src = item ?? preset;
  const [name, setName] = useState(src?.name ?? "");
  const [examType, setExamType] = useState(src?.exam_type ?? "");
  const [classIds, setClassIds] = useState<Set<number>>(() => new Set(item ? [item.class_id] : []));
  const [startDate, setStartDate] = useState(toYmd(src?.start_date));
  const [endDate, setEndDate] = useState(toYmd(src?.end_date));
  const [markType, setMarkType] = useState<MarkType>(src?.mark_type ?? "number");
  const [fullMark, setFullMark] = useState(src?.full_mark ? String(Number(src.full_mark)) : "100");
  const [passMark, setPassMark] = useState(src?.pass_mark ? String(Number(src.pass_mark)) : "33");
  const [grades, setGrades] = useState(src?.grades ?? "A+,A,B+,B,C+,C,D,F");
  const [status, setStatus] = useState<ExamStatus>(item?.status ?? "draft");
  const [description, setDescription] = useState(item?.description ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const used = Boolean(item && ((item.assignment_count ?? 0) + (item.marks_count ?? 0) > 0));
  const hasMarks = Boolean(item && (item.marks_count ?? 0) > 0);

  // Classes that already have an exam of this type (can't get another).
  const taken = useMemo(() => {
    const map = new Map<number, string>();
    for (const e of exams) if (e.exam_type === examType && e.id !== item?.id) map.set(e.class_id, e.name);
    return map;
  }, [exams, examType, item]);

  // Drop classes that became unavailable when the type changed.
  useEffect(() => {
    if (isEdit) return;
    setClassIds((prev) => new Set([...prev].filter((id) => !taken.has(id))));
  }, [taken, isEdit]);

  const available = classes.filter((c) => !taken.has(c.id));

  const toggleClass = (id: number) => {
    if (isEdit) {
      setClassIds(new Set([id]));
      return;
    }
    setClassIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const onTypeChange = (value: string) => {
    const wasSuggested = EXAM_TYPES.some((t) => t.suggested === name) || !name.trim();
    setExamType(value);
    const suggestion = EXAM_TYPES.find((t) => t.value === value)?.suggested;
    if (suggestion && wasSuggested) setName(suggestion);
  };

  const onFullMarkChange = (value: string) => {
    const oldSuggested = String(Math.ceil(Number(fullMark) * 0.33));
    setFullMark(value);
    if (passMark === oldSuggested && Number(value) > 0) setPassMark(String(Math.ceil(Number(value) * 0.33)));
  };

  const validate = (): string | null => {
    if (!examType) return "Choose the exam type.";
    if (!name.trim()) return "Exam name is required.";
    if (classIds.size === 0) return "Choose at least one class.";
    if (!startDate || !endDate) return "Start and end dates are required.";
    if (startDate > endDate) return "End date can't be before the start date.";
    if (sessionStart && sessionEnd && (startDate < sessionStart || endDate > sessionEnd)) {
      return `Dates must be inside the session (${fmt(sessionStart)} – ${fmt(sessionEnd)}).`;
    }
    if (markType === "number") {
      const f = Number(fullMark);
      const p = Number(passMark);
      if (!(f > 0)) return "Full mark must be more than 0.";
      if (!(p > 0) || p > f) return "Pass mark must be more than 0 and not above the full mark.";
    } else if (!grades.trim()) return "List the grades, e.g. A,B,C,D.";
    return null;
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    const problem = validate();
    if (problem) {
      setError(problem);
      return;
    }
    setError("");
    setSaving(true);
    const payload = {
      name: name.trim(),
      exam_type: examType,
      mark_type: markType,
      full_mark: markType === "number" ? fullMark : null,
      pass_mark: markType === "number" ? passMark : null,
      grades: markType === "letter" ? grades.trim() : null,
      start_date: startDate,
      end_date: endDate,
      status,
      description: description.trim() || null,
    };
    try {
      if (isEdit && item) {
        await api.post(`/exam/update-exam/${item.id}`, { ...payload, class_id: [...classIds][0] });
      } else {
        await api.post("/exam/add-exam", { ...payload, class_ids: [...classIds] });
      }
      await onSaved();
    } catch {
      // API client shows the reason; keep the form open.
    } finally {
      setSaving(false);
    }
  };

  const input =
    "h-10 w-full rounded-lg border border-border bg-background px-3 text-sm focus:outline-none focus:ring-2 focus:ring-primary/30 disabled:cursor-not-allowed disabled:opacity-60";

  return (
    <Modal isOpen onClose={saving ? () => {} : onClose} title={isEdit ? `Edit ${item?.name} · ${item?.class_name}` : "Create Exam"} size="lg">
      <form onSubmit={handleSubmit} className="space-y-5">
        <div className="grid gap-4 sm:grid-cols-3">
          <label className="block">
            <span className="mb-1.5 block text-sm font-medium text-foreground">
              Type <span className="text-red-500">*</span>
            </span>
            <select value={examType} onChange={(e) => onTypeChange(e.target.value)} className={input}>
              <option value="">Choose type</option>
              {EXAM_TYPES.map((t) => (
                <option key={t.value} value={t.value}>
                  {t.label}
                </option>
              ))}
            </select>
          </label>
          <label className="block sm:col-span-2">
            <span className="mb-1.5 block text-sm font-medium text-foreground">
              Exam name <span className="text-red-500">*</span>
            </span>
            <input value={name} onChange={(e) => setName(e.target.value)} maxLength={100} placeholder="e.g. First Term Examination" className={input} />
          </label>
        </div>

        <div>
          <div className="mb-2 flex items-baseline justify-between">
            <span className="text-sm font-medium text-foreground">
              {isEdit ? "Class" : "Classes"} <span className="text-red-500">*</span>
            </span>
            {!isEdit && examType && (
              <span className="flex gap-3 text-xs">
                <button type="button" onClick={() => setClassIds(new Set(available.map((c) => c.id)))} className="font-medium text-primary hover:underline">
                  Select all ({available.length})
                </button>
                <button type="button" onClick={() => setClassIds(new Set())} className="text-muted-foreground hover:underline">
                  Clear
                </button>
              </span>
            )}
          </div>
          {!examType ? (
            <p className="text-xs text-muted-foreground">Choose the exam type first.</p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {classes.map((c) => {
                const selected = classIds.has(c.id);
                const takenBy = taken.get(c.id);
                const locked = isEdit && used && c.id !== item?.class_id;
                return (
                  <button
                    key={c.id}
                    type="button"
                    disabled={Boolean(takenBy) || locked}
                    onClick={() => toggleClass(c.id)}
                    title={takenBy ? `Already has ${typeLabel(examType)}: ${takenBy}` : locked ? "Class can't change: this exam has teachers or marks" : undefined}
                    className={`rounded-lg border px-3 py-1.5 text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
                      selected ? "border-[#1a1d70] bg-[#1a1d70] text-white" : "border-border bg-background text-foreground hover:border-[#4a4ebd]"
                    }`}
                  >
                    {c.class_name}
                  </button>
                );
              })}
            </div>
          )}
          {!isEdit && examType && taken.size > 0 && (
            <p className="mt-2 text-xs text-muted-foreground">
              Greyed-out classes already have a {typeLabel(examType)} exam this session.
            </p>
          )}
        </div>

        <div className="grid gap-4 sm:grid-cols-3">
          <label className="block">
            <span className="mb-1.5 block text-sm font-medium text-foreground">
              Start date <span className="text-red-500">*</span>
            </span>
            <input
              type="date"
              value={startDate}
              min={sessionStart || undefined}
              max={sessionEnd || undefined}
              onChange={(e) => {
                setStartDate(e.target.value);
                if (!endDate || endDate < e.target.value) setEndDate(e.target.value);
              }}
              className={input}
            />
          </label>
          <label className="block">
            <span className="mb-1.5 block text-sm font-medium text-foreground">
              End date <span className="text-red-500">*</span>
            </span>
            <input
              type="date"
              value={endDate}
              min={startDate || sessionStart || undefined}
              max={sessionEnd || undefined}
              onChange={(e) => setEndDate(e.target.value)}
              className={input}
            />
          </label>
          <label className="block">
            <span className="mb-1.5 block text-sm font-medium text-foreground">Status</span>
            <select value={status} onChange={(e) => setStatus(e.target.value as ExamStatus)} className={input}>
              {(Object.keys(STATUS) as ExamStatus[]).map((s) => (
                <option key={s} value={s}>
                  {STATUS[s].label}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="rounded-xl border border-border p-4">
          <div className="mb-3 flex items-center gap-4 text-sm">
            <span className="font-medium text-foreground">Marks</span>
            {(["number", "letter"] as MarkType[]).map((m) => (
              <label key={m} className={`flex items-center gap-1.5 ${hasMarks ? "opacity-60" : ""}`}>
                <input type="radio" name="mark_type" checked={markType === m} disabled={hasMarks} onChange={() => setMarkType(m)} />
                {m === "number" ? "Numbers" : "Letter grades"}
              </label>
            ))}
          </div>
          {markType === "number" ? (
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="block">
                <span className="mb-1.5 block text-xs font-medium text-muted-foreground">Full mark</span>
                <input type="number" min={1} step="0.5" value={fullMark} onChange={(e) => onFullMarkChange(e.target.value)} className={input} />
              </label>
              <label className="block">
                <span className="mb-1.5 block text-xs font-medium text-muted-foreground">Pass mark</span>
                <input type="number" min={0} step="0.5" value={passMark} onChange={(e) => setPassMark(e.target.value)} className={input} />
              </label>
            </div>
          ) : (
            <label className="block">
              <span className="mb-1.5 block text-xs font-medium text-muted-foreground">Grades, best first, separated by commas</span>
              <input value={grades} onChange={(e) => setGrades(e.target.value)} className={input} />
              <span className="mt-1 flex items-center gap-1 text-xs text-amber-700">
                <AlertTriangle className="h-3.5 w-3.5" /> Marks Entry currently takes numbers only; letter-grade exams can't have marks entered yet.
              </span>
            </label>
          )}
          {hasMarks && <p className="mt-2 text-xs text-muted-foreground">Marks are already entered, so the mark type is locked and the full mark can't go below the highest mark.</p>}
        </div>

        <label className="block">
          <span className="mb-1.5 block text-sm font-medium text-foreground">Description</span>
          <textarea
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            maxLength={1000}
            rows={2}
            placeholder="Optional, e.g. syllabus or instructions"
            className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/30"
          />
        </label>

        {error && <p className="text-sm text-red-600">{error}</p>}

        <div className="flex items-center justify-between gap-3 border-t border-border pt-4">
          <span className="text-xs text-muted-foreground">
            {!isEdit && classIds.size > 0 && `Creates ${plural(classIds.size, "exam")}, one per class.`}
          </span>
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
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:opacity-90 disabled:opacity-50"
            >
              {saving && <LoaderCircle className="h-4 w-4 animate-spin" />}
              {isEdit ? "Save Changes" : classIds.size > 1 ? `Create for ${classIds.size} classes` : "Create Exam"}
            </button>
          </div>
        </div>
      </form>
    </Modal>
  );
}
