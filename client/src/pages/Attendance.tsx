import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  CalendarDays,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  Loader2,
  Lock,
  RotateCcw,
  Save,
  Search,
  Trash2,
  Users,
  XCircle,
} from "lucide-react";

import api from "@/lib/api";
import { Breadcrumb } from "@/components/common/Breadcrumb";
import { PageHeader } from "@/components/common/PageHeader";
import { ConfirmModal } from "@/components/common/ConfirmModal";
import { getProfileImageUrl } from "@/lib/profileImage";
import { useAppSelector } from "../../redux/hooks";

const API = "/student-attendence";

type Status = "present" | "absent";

type SummaryClass = {
  class_section_id: number;
  class_id: number;
  class_name: string;
  section_name: string;
  enrolled: number;
  present: number;
  absent: number;
  marked: boolean;
  rate: number | null;
};

type Summary = {
  date: string;
  totals: {
    enrolled: number;
    present: number;
    absent: number;
    marked: number;
    unmarked: number;
    rate: number | null;
    sections_total: number;
    sections_marked: number;
  };
  by_class: SummaryClass[];
  allowed_class_section_ids: number[] | null;
};

type SheetStudent = {
  student_id: number;
  student_code: string;
  roll_no: number | null;
  first_name: string;
  last_name: string | null;
  gender: string | null;
  profile_image: string | null;
  attended: Status | null;
};

type Sheet = {
  header: {
    class_section_id: number;
    class_name: string;
    section_name: string;
    stream: string | null;
    class_teacher: string | null;
    session_start: string;
    session_end: string;
    marked_at: string | null;
    marked_by: string | null;
  };
  students: SheetStudent[];
  can_mark: boolean;
  read_only_reason: string | null;
};

const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const parseYmd = (v: string) => {
  const [y, m, d] = v.split("-").map(Number);
  return new Date(y, m - 1, d);
};
const shiftDay = (v: string, days: number) => {
  const d = parseYmd(v);
  d.setDate(d.getDate() + days);
  return ymd(d);
};
const longDate = (v: string) =>
  parseYmd(v).toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
const fullName = (s: SheetStudent) => [s.first_name, s.last_name].filter(Boolean).join(" ");
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

export default function Attendance() {
  const isAdmin = useAppSelector((state) => state.auth.user?.role) === "admin";
  const session = useAppSelector(
    (state) => (state as { academicYear?: { selectedAcademicYear?: { id?: number } | null } }).academicYear?.selectedAcademicYear,
  );

  const today = useMemo(() => ymd(new Date()), []);
  const [date, setDate] = useState(today);
  const [classSectionId, setClassSectionId] = useState<number | null>(() => {
    const saved = Number(sessionStorage.getItem("attendanceClassSectionId"));
    return Number.isInteger(saved) && saved > 0 ? saved : null;
  });

  const [summary, setSummary] = useState<Summary | null>(null);
  const [summaryLoading, setSummaryLoading] = useState(true);
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [sheetLoading, setSheetLoading] = useState(false);
  /** Which "classSectionId|date" the shown sheet belongs to. */
  const [sheetFor, setSheetFor] = useState("");
  const sheetRequest = useRef(0);
  const sheetRef = useRef<HTMLDivElement>(null);

  const [marks, setMarks] = useState<Record<number, Status>>({});
  const [search, setSearch] = useState("");
  const [onlyAbsent, setOnlyAbsent] = useState(false);
  const [saving, setSaving] = useState(false);
  const [pendingSwitch, setPendingSwitch] = useState<{ date: string; classSectionId: number | null } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  /* ---------- loading ---------- */

  const loadSummary = useCallback(async (forDate: string) => {
    setSummaryLoading(true);
    try {
      const res = await api.get(`${API}/summary`, { params: { date: forDate, days: 1 } });
      setSummary(res.data?.data ?? null);
    } catch {
      setSummary(null);
    } finally {
      setSummaryLoading(false);
    }
  }, []);

  const loadSheet = useCallback(async (id: number, forDate: string) => {
    const request = ++sheetRequest.current;
    setSheetLoading(true);
    try {
      const res = await api.get(`${API}/sheet/${id}`, { params: { date: forDate }, skipErrorToast: true });
      if (request !== sheetRequest.current) return; // a newer section/date was picked meanwhile
      const data: Sheet = res.data?.data;
      setSheet(data);
      setSheetFor(`${id}|${forDate}`);
      const next: Record<number, Status> = {};
      for (const s of data.students) if (s.attended) next[s.student_id] = s.attended;
      setMarks(next);
    } catch {
      if (request !== sheetRequest.current) return;
      // Class-section not in this session (e.g. remembered from another year).
      setSheet(null);
      setSheetFor("");
      setClassSectionId(null);
    } finally {
      if (request === sheetRequest.current) setSheetLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSummary(date);
  }, [date, loadSummary, session?.id]);

  useEffect(() => {
    setSearch("");
    setOnlyAbsent(false);
    if (classSectionId) {
      sessionStorage.setItem("attendanceClassSectionId", String(classSectionId));
      void loadSheet(classSectionId, date);
    } else {
      setSheet(null);
      setMarks({});
    }
  }, [classSectionId, date, loadSheet, session?.id]);

  /* ---------- derived ---------- */

  // Loading a different section or day: hide the old sheet so it isn't mistaken for the new one.
  // (A reload of the same sheet after saving keeps it on screen.)
  const switching = sheetLoading && !!classSectionId && sheetFor !== `${classSectionId}|${date}`;

  const classLabel = (id: number | null) => {
    const c = summary?.by_class?.find((x) => x.class_section_id === id);
    return c ? `${c.class_name} · Section ${c.section_name}` : "";
  };

  const saved = useMemo(() => {
    const map: Record<number, Status> = {};
    for (const s of sheet?.students ?? []) if (s.attended) map[s.student_id] = s.attended;
    return map;
  }, [sheet]);

  const dirty = useMemo(() => {
    const ids = new Set([...Object.keys(saved), ...Object.keys(marks)]);
    for (const id of ids) if (saved[Number(id)] !== marks[Number(id)]) return true;
    return false;
  }, [saved, marks]);

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const students = sheet?.students ?? [];
  const present = students.filter((s) => marks[s.student_id] === "present").length;
  const absent = students.filter((s) => marks[s.student_id] === "absent").length;
  const unmarked = students.length - present - absent;
  const alreadySaved = Object.keys(saved).length > 0;

  const visible = useMemo(() => {
    const keyword = search.trim().toLowerCase();
    return students.filter(
      (s) =>
        (!onlyAbsent || marks[s.student_id] === "absent") &&
        (!keyword ||
          (/^\d+$/.test(keyword) && String(s.roll_no ?? "") === keyword) ||
          `${fullName(s)} ${s.student_code}`.toLowerCase().includes(keyword)),
    );
  }, [students, search, onlyAbsent, marks]);

  const allowed = summary?.allowed_class_section_ids ? new Set(summary.allowed_class_section_ids) : null;
  const classes = useMemo(() => {
    const groups = new Map<string, SummaryClass[]>();
    for (const c of summary?.by_class ?? []) groups.set(c.class_name, [...(groups.get(c.class_name) ?? []), c]);
    return [...groups.entries()];
  }, [summary]);

  const weeklyOff = useAppSelector((state) => {
    const row = state.settings.settings.find((s) => s.key === "weekly_off_days");
    return String(row ? row.value ?? "" : "sunday");
  });
  const DAY_NAMES = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
  const dayName = DAY_NAMES[parseYmd(date).getDay()];
  const isWeeklyOff = weeklyOff.split(",").map((d) => d.trim()).includes(dayName);
  const readOnly = !sheet?.can_mark;

  /* ---------- actions ---------- */

  const go = (next: { date?: string; classSectionId?: number | null }) => {
    const target = { date: next.date ?? date, classSectionId: next.classSectionId !== undefined ? next.classSectionId : classSectionId };
    if (target.date === date && target.classSectionId === classSectionId) return;
    if (dirty) {
      setPendingSwitch(target);
      return;
    }
    setDate(target.date);
    setClassSectionId(target.classSectionId);
  };

  const markAll = (status: Status) => {
    const next: Record<number, Status> = {};
    for (const s of students) next[s.student_id] = status;
    setMarks(next);
  };

  const save = async () => {
    if (!sheet || unmarked > 0) return;
    setSaving(true);
    try {
      await api.post(`${API}/submit-attendence`, {
        class_section_id: sheet.header.class_section_id,
        attendance_date: date,
        attendance: students.map((s) => ({ student_id: s.student_id, attended: marks[s.student_id] })),
      });
      await Promise.all([loadSheet(sheet.header.class_section_id, date), loadSummary(date)]);
    } catch {
      // API client shows the reason; keep the marks on screen.
    } finally {
      setSaving(false);
    }
  };

  const deleteDay = async () => {
    if (!sheet) return;
    try {
      await api.delete(`${API}/class/${sheet.header.class_section_id}`, { params: { date } });
      await Promise.all([loadSheet(sheet.header.class_section_id, date), loadSummary(date)]);
    } catch {
      // API client shows the reason.
    } finally {
      setConfirmDelete(false);
    }
  };

  /* ---------- render ---------- */

  return (
    <div className="pb-24">
      <Breadcrumb items={[{ label: "Attendance" }]} />
      <PageHeader title="Student Attendance" description="Pick a day and a class, mark each student present or absent, then save." />

      {/* Date bar */}
      <div className="mb-4 flex flex-wrap items-center gap-2 rounded-xl border border-border bg-card p-3">
        <button
          type="button"
          onClick={() => go({ date: shiftDay(date, -1) })}
          className="rounded-lg border border-border p-2 hover:bg-muted"
          aria-label="Previous day"
        >
          <ChevronLeft className="h-4 w-4" />
        </button>
        <label className="relative">
          <CalendarDays className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <input
            type="date"
            value={date}
            max={today}
            onChange={(e) => e.target.value && go({ date: e.target.value })}
            className="h-9 rounded-lg border border-border bg-background pl-9 pr-3 text-sm focus:outline-none focus:ring-2 focus:ring-primary/30"
          />
        </label>
        <button
          type="button"
          onClick={() => go({ date: shiftDay(date, 1) })}
          disabled={date >= today}
          className="rounded-lg border border-border p-2 hover:bg-muted disabled:opacity-40"
          aria-label="Next day"
        >
          <ChevronRight className="h-4 w-4" />
        </button>
        {date !== today && (
          <button type="button" onClick={() => go({ date: today })} className="text-sm font-medium text-primary hover:underline">
            Today
          </button>
        )}
        <span className="text-sm font-medium text-foreground">{longDate(date)}</span>
        {isWeeklyOff && (
          <span
            className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-700"
            title="Set in Settings → Academic"
          >
            <AlertTriangle className="h-3.5 w-3.5" /> Weekly off ({dayName.charAt(0).toUpperCase() + dayName.slice(1)})
          </span>
        )}
      </div>

      {/* School overview */}
      <DayOverview
        summary={summary}
        loading={summaryLoading}
        classes={classes}
        allowed={allowed}
        selectedId={classSectionId}
        loadingId={switching ? classSectionId : null}
        onPick={(id) => {
          go({ classSectionId: id });
          requestAnimationFrame(() => sheetRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
        }}
      />
      <div ref={sheetRef} className="scroll-mt-20" />

      {/* Sheet */}
      {!classSectionId ? (
        <div className="grid min-h-60 place-items-center rounded-xl border border-dashed border-border bg-card p-8 text-center">
          <div>
            <ClipboardCheck className="mx-auto h-9 w-9 text-primary" />
            <h2 className="mt-3 font-semibold text-foreground">Pick a class above</h2>
            <p className="mt-1 text-sm text-muted-foreground">Amber sections still need attendance for this day.</p>
          </div>
        </div>
      ) : switching || (sheetLoading && !sheet) ? (
        <SheetLoader label={classLabel(classSectionId)} />
      ) : sheet ? (
        <div className="overflow-hidden rounded-xl border border-border bg-card">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border p-4">
            <div>
              <h2 className="text-lg font-semibold text-foreground">
                {sheet.header.class_name} · Section {sheet.header.section_name}
                {sheet.header.stream && <span className="ml-2 text-sm font-normal text-muted-foreground">({sheet.header.stream})</span>}
              </h2>
              <p className="text-sm text-muted-foreground">
                Class teacher: {sheet.header.class_teacher ?? "not set"} · {plural(students.length, "student")}
              </p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {sheet.header.marked_at
                  ? `Saved by ${sheet.header.marked_by ?? "someone"} at ${sheet.header.marked_at.slice(11)}${
                      sheet.header.marked_at.slice(0, 10) !== date ? ` on ${sheet.header.marked_at.slice(0, 10)}` : ""
                    }`
                  : "Not saved for this day yet"}
              </p>
            </div>
            <div className="flex flex-wrap gap-4 text-center text-sm">
              <Stat label="Present" value={present} tone="text-emerald-700" />
              <Stat label="Absent" value={absent} tone="text-rose-700" />
              <Stat label="Not marked" value={unmarked} tone={unmarked ? "text-amber-700" : "text-muted-foreground"} />
              <Stat label="Attendance" value={students.length && !unmarked ? `${Math.round((present / students.length) * 100)}%` : "—"} tone="text-foreground" />
            </div>
          </div>

          {readOnly && (
            <div className="flex items-center gap-2 border-b border-border bg-muted/40 px-4 py-2 text-sm text-muted-foreground">
              <Lock className="h-4 w-4" /> View only: {sheet.read_only_reason}
            </div>
          )}

          {students.length === 0 ? (
            <div className="flex min-h-48 flex-col items-center justify-center gap-2 p-6 text-center text-sm text-muted-foreground">
              <Users className="h-8 w-8" />
              No active students are enrolled in this section this session.
            </div>
          ) : (
            <>
              <div className="flex flex-col gap-3 border-b border-border p-3 lg:flex-row lg:items-center">
                <div className="relative w-full lg:max-w-xs">
                  <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                  <input
                    type="search"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search name, code or roll no..."
                    className="h-9 w-full rounded-lg bg-muted pl-9 pr-4 text-sm focus:outline-none focus:ring-2 focus:ring-primary/30"
                  />
                </div>
                <label className="flex items-center gap-2 text-sm text-muted-foreground">
                  <input type="checkbox" checked={onlyAbsent} onChange={(e) => setOnlyAbsent(e.target.checked)} /> Show absent only
                </label>
                {!readOnly && (
                  <div className="flex flex-wrap gap-2 lg:ml-auto">
                    <button
                      type="button"
                      onClick={() => markAll("present")}
                      className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 px-3 text-sm font-medium text-emerald-700 hover:bg-emerald-100"
                    >
                      <CheckCircle2 className="h-4 w-4" /> All present
                    </button>
                    <button
                      type="button"
                      onClick={() => setMarks(saved)}
                      disabled={!dirty}
                      className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border px-3 text-sm font-medium text-muted-foreground hover:bg-muted disabled:opacity-40"
                    >
                      <RotateCcw className="h-4 w-4" /> Undo changes
                    </button>
                    {alreadySaved && (
                      <button
                        type="button"
                        onClick={() => setConfirmDelete(true)}
                        className="inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-sm font-medium text-red-600 hover:bg-red-50"
                      >
                        <Trash2 className="h-4 w-4" /> Delete this day
                      </button>
                    )}
                  </div>
                )}
              </div>

              <ul className="divide-y divide-border">
                {visible.map((s) => {
                  const status = marks[s.student_id];
                  const changed = saved[s.student_id] !== status;
                  const photo = getProfileImageUrl(s.profile_image);
                  return (
                    <li
                      key={s.student_id}
                      className={`flex flex-wrap items-center gap-3 px-4 py-2.5 ${status === "absent" ? "bg-rose-50/50" : ""}`}
                    >
                      <span
                        className="w-11 shrink-0 text-center text-sm font-semibold tabular-nums text-[#1a1d70]"
                        title={s.roll_no ? `Roll ${s.roll_no}` : "No roll number"}
                      >
                        <span className="block text-[9px] font-medium uppercase leading-none text-muted-foreground">Roll</span>
                        {s.roll_no ?? "—"}
                      </span>
                      {photo ? (
                        <img src={photo} alt="" className="h-9 w-9 rounded-full object-cover" />
                      ) : (
                        <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[#eef0fd] text-sm font-semibold text-[#1a1d70]">
                          {s.first_name.charAt(0).toUpperCase()}
                        </span>
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium text-foreground">
                          {fullName(s)}
                          {changed && <span className="ml-2 text-[11px] font-normal text-amber-700">changed</span>}
                        </p>
                        <p className="text-xs text-muted-foreground">{s.student_code}</p>
                      </div>
                      <div className="flex gap-1.5">
                        {(["present", "absent"] as Status[]).map((option) => {
                          const on = status === option;
                          const Icon = option === "present" ? CheckCircle2 : XCircle;
                          const onTone = option === "present" ? "border-emerald-500 bg-emerald-500 text-white" : "border-rose-500 bg-rose-500 text-white";
                          const offTone =
                            option === "present"
                              ? "hover:border-emerald-400 hover:text-emerald-700"
                              : "hover:border-rose-400 hover:text-rose-700";
                          return (
                            <button
                              key={option}
                              type="button"
                              aria-pressed={on}
                              disabled={readOnly}
                              onClick={() => setMarks((m) => ({ ...m, [s.student_id]: option }))}
                              className={`inline-flex h-9 w-24 items-center justify-center gap-1.5 rounded-lg border text-sm font-medium transition disabled:cursor-not-allowed ${
                                on ? onTone : `border-border bg-background text-muted-foreground ${readOnly ? "" : offTone}`
                              }`}
                            >
                              <Icon className="h-4 w-4" />
                              {option === "present" ? "Present" : "Absent"}
                            </button>
                          );
                        })}
                      </div>
                    </li>
                  );
                })}
                {visible.length === 0 && (
                  <li className="p-6 text-center text-sm text-muted-foreground">{onlyAbsent ? "No one is marked absent." : "No student matches the search."}</li>
                )}
              </ul>
            </>
          )}
        </div>
      ) : null}

      {/* Save bar */}
      {sheet && !readOnly && students.length > 0 && (dirty || !alreadySaved) && (
        <div className="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-card/95 px-4 py-3 shadow-lg backdrop-blur lg:left-64">
          <div className="mx-auto flex max-w-5xl items-center justify-between gap-3">
            <p className="text-sm text-foreground">
              {unmarked > 0 ? (
                <span className="text-amber-700">{plural(unmarked, "student")} still to mark</span>
              ) : (
                <>
                  {present} present, {absent} absent · <span className="text-muted-foreground">{alreadySaved ? "unsaved changes" : "not saved yet"}</span>
                </>
              )}
            </p>
            <button
              type="button"
              onClick={() => void save()}
              disabled={saving || unmarked > 0}
              className="inline-flex h-10 items-center gap-2 rounded-lg bg-primary px-5 text-sm font-medium text-primary-foreground hover:opacity-90 disabled:opacity-50"
            >
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
              {alreadySaved ? "Save changes" : "Save attendance"}
            </button>
          </div>
        </div>
      )}

      <ConfirmModal
        isOpen={!!pendingSwitch}
        onClose={() => setPendingSwitch(null)}
        onConfirm={() => {
          if (pendingSwitch) {
            setMarks(saved);
            setDate(pendingSwitch.date);
            setClassSectionId(pendingSwitch.classSectionId);
          }
          setPendingSwitch(null);
        }}
        title="Discard unsaved attendance?"
        description="You have marks on this sheet that are not saved. Leave without saving?"
        confirmLabel="Discard"
        variant="danger"
      />

      <ConfirmModal
        isOpen={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        onConfirm={deleteDay}
        title="Delete this day's attendance"
        description={
          sheet
            ? `Remove all saved attendance for ${sheet.header.class_name}-${sheet.header.section_name} on ${longDate(date)}? ${
                isAdmin ? "" : "Only do this if it was taken by mistake."
              }`
            : ""
        }
        confirmLabel="Delete"
        variant="danger"
      />
    </div>
  );
}

type OverviewFilter = "all" | "todo" | "done";

function DayOverview({
  summary,
  loading,
  classes,
  allowed,
  selectedId,
  loadingId,
  onPick,
}: {
  summary: Summary | null;
  loading: boolean;
  classes: [string, SummaryClass[]][];
  allowed: Set<number> | null;
  selectedId: number | null;
  loadingId: number | null;
  onPick: (id: number) => void;
}) {
  const [filter, setFilter] = useState<OverviewFilter>("all");
  const [collapsed, setCollapsed] = useState(() => sessionStorage.getItem("attendanceOverviewCollapsed") === "1");

  useEffect(() => {
    sessionStorage.setItem("attendanceOverviewCollapsed", collapsed ? "1" : "0");
  }, [collapsed]);

  if (loading && !summary) {
    return (
      <div className="mb-4 flex items-center gap-2 rounded-xl border border-border bg-card p-4 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" /> Loading classes…
      </div>
    );
  }
  if (!summary) {
    return <div className="mb-4 rounded-xl border border-border bg-card p-4 text-sm text-muted-foreground">Could not load the class list.</div>;
  }

  const mine = (c: SummaryClass) => !allowed || allowed.has(c.class_section_id);
  const withStudents = summary.by_class.filter((c) => c.enrolled > 0 && mine(c));
  const done = withStudents.filter((c) => c.marked);
  const todo = withStudents.filter((c) => !c.marked);
  const pct = withStudents.length ? Math.round((done.length / withStudents.length) * 100) : 0;
  const studentsLeft = todo.reduce((sum, c) => sum + c.enrolled, 0);

  // Next section still to mark, after the one that is open (wraps around).
  const order = summary.by_class.filter((c) => c.enrolled > 0 && mine(c)).map((c) => c.class_section_id);
  const start = selectedId ? order.indexOf(selectedId) : -1;
  const nextTodo = [...order.slice(start + 1), ...order.slice(0, start + 1)].find((id) => todo.some((c) => c.class_section_id === id));

  const shown = classes
    .map(([name, sections]) => [
      name,
      sections.filter((c) => (filter === "all" ? true : filter === "done" ? c.marked && c.enrolled > 0 : !c.marked && c.enrolled > 0)),
    ] as [string, SummaryClass[]])
    .filter(([, sections]) => sections.length > 0);

  const tabs: { value: OverviewFilter; label: string; count: number }[] = [
    { value: "all", label: "All", count: summary.by_class.length },
    { value: "todo", label: "Needs attendance", count: todo.length },
    { value: "done", label: "Done", count: done.length },
  ];

  return (
    <div className="mb-4 overflow-hidden rounded-xl border border-border bg-card">
      {/* Progress + numbers */}
      <div className="flex flex-col gap-4 p-4 lg:flex-row lg:items-center">
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline justify-between gap-3">
            <p className="text-sm font-semibold text-foreground">
              {done.length} of {withStudents.length} sections marked
              {allowed && <span className="ml-1 font-normal text-muted-foreground">(your classes)</span>}
            </p>
            <span className="text-xs text-muted-foreground">{pct}%</span>
          </div>
          <div className="mt-2 h-2 overflow-hidden rounded-full bg-muted">
            <div className={`h-full rounded-full ${pct === 100 ? "bg-emerald-500" : "bg-[#4a4ebd]"}`} style={{ width: `${pct}%` }} />
          </div>
          <p className="mt-1.5 text-xs text-muted-foreground">
            {todo.length === 0
              ? "Every section is done for this day."
              : `${plural(todo.length, "section")} left · ${plural(studentsLeft, "student")} still to mark`}
          </p>
        </div>

        <div className="grid grid-cols-3 gap-2 sm:gap-3">
          <MiniTile label="Present" value={summary.totals.present} tone="bg-emerald-50 text-emerald-700" />
          <MiniTile label="Absent" value={summary.totals.absent} tone="bg-rose-50 text-rose-700" />
          <MiniTile label="Attendance" value={summary.totals.rate === null ? "—" : `${summary.totals.rate}%`} tone="bg-[#eef0fd] text-[#1a1d70]" />
        </div>

        <div className="flex gap-2 lg:flex-col">
          {nextTodo && (
            <button
              type="button"
              onClick={() => onPick(nextTodo)}
              className="inline-flex h-9 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg bg-primary px-3 text-sm font-medium text-primary-foreground hover:opacity-90"
            >
              Next unmarked <ChevronRight className="h-4 w-4" />
            </button>
          )}
          <button
            type="button"
            onClick={() => setCollapsed((v) => !v)}
            className="inline-flex h-9 items-center justify-center gap-1 whitespace-nowrap rounded-lg border border-border px-3 text-sm font-medium text-muted-foreground hover:bg-muted"
          >
            {collapsed ? "Show classes" : "Hide classes"}
          </button>
        </div>
      </div>

      {!collapsed && (
        <div className="border-t border-border bg-muted/20 p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex rounded-lg border border-border bg-card p-0.5">
              {tabs.map((t) => (
                <button
                  key={t.value}
                  type="button"
                  onClick={() => setFilter(t.value)}
                  className={`rounded-md px-3 py-1 text-xs font-medium ${
                    filter === t.value ? "bg-[#1a1d70] text-white" : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {t.label} <span className="opacity-70">{t.count}</span>
                </button>
              ))}
            </div>
            <div className="flex items-center gap-3 text-[11px] text-muted-foreground">
              <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-emerald-500" /> Done</span>
              <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-amber-400" /> Needs attendance</span>
              <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-slate-300" /> No students</span>
            </div>
          </div>

          {shown.length === 0 ? (
            <p className="py-4 text-center text-sm text-muted-foreground">
              {filter === "todo" ? "Nothing left to mark for this day. 🎉" : "No sections marked yet for this day."}
            </p>
          ) : (
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6">
              {shown.map(([className, sections]) => {
                const all = classes.find(([n]) => n === className)?.[1] ?? sections;
                const classDone = all.filter((c) => c.marked && c.enrolled > 0).length;
                const classTotal = all.filter((c) => c.enrolled > 0).length;
                return (
                  <div key={className} className="rounded-lg border border-border bg-card p-2.5">
                    <div className="mb-1.5 flex items-baseline justify-between gap-1">
                      <span className="truncate text-sm font-semibold text-foreground">{className}</span>
                      {classTotal > 0 && (
                        <span className={`text-[11px] ${classDone === classTotal ? "text-emerald-700" : "text-muted-foreground"}`}>
                          {classDone}/{classTotal}
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-1">
                      {sections.map((c) => {
                        const selected = c.class_section_id === selectedId;
                        const canOpen = mine(c);
                        const tone =
                          c.enrolled === 0
                            ? "border-slate-200 bg-slate-50 text-slate-500"
                            : c.marked
                              ? "border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100"
                              : "border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100";
                        return (
                          <button
                            key={c.class_section_id}
                            type="button"
                            onClick={() => onPick(c.class_section_id)}
                            title={
                              c.enrolled === 0
                                ? "No students in this section"
                                : c.marked
                                  ? `${c.present} present, ${c.absent} absent of ${c.enrolled}`
                                  : `Needs attendance · ${plural(c.enrolled, "student")}`
                            }
                            className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs font-semibold transition ${tone} ${
                              selected ? "ring-2 ring-[#1a1d70] ring-offset-1" : ""
                            } ${canOpen ? "" : "opacity-40"}`}
                          >
                            <span className="max-w-[90px] truncate">{c.section_name}</span>
                            {c.class_section_id === loadingId ? (
                              <Loader2 className="h-3 w-3 animate-spin" aria-label="Loading" />
                            ) : (
                              <span className="font-normal">
                                {c.enrolled === 0 ? "—" : c.marked ? `✓ ${Math.round(c.rate ?? 0)}%` : "Mark"}
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function MiniTile({ label, value, tone }: { label: string; value: number | string; tone: string }) {
  return (
    <div className={`min-w-[84px] rounded-lg px-3 py-2 text-center ${tone}`}>
      <p className="text-lg font-bold leading-tight">{value}</p>
      <p className="text-[11px] opacity-80">{label}</p>
    </div>
  );
}

function SheetLoader({ label }: { label: string }) {
  return (
    <div className="overflow-hidden rounded-xl border border-border bg-card" aria-busy="true" aria-live="polite">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border p-4">
        <div className="flex items-center gap-2 text-sm font-medium text-foreground">
          <Loader2 className="h-5 w-5 animate-spin text-primary" />
          Loading students{label ? ` of ${label}` : ""}…
        </div>
        <div className="flex gap-4">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="space-y-1.5">
              <div className="h-5 w-10 animate-pulse rounded bg-muted" />
              <div className="h-3 w-14 animate-pulse rounded bg-muted" />
            </div>
          ))}
        </div>
      </div>
      <ul className="divide-y divide-border">
        {Array.from({ length: 6 }, (_, i) => (
          <li key={i} className="flex items-center gap-3 px-4 py-3">
            <div className="h-9 w-9 animate-pulse rounded-full bg-muted" />
            <div className="flex-1 space-y-1.5">
              <div className="h-3.5 animate-pulse rounded bg-muted" style={{ width: `${40 - (i % 3) * 8}%` }} />
              <div className="h-3 w-20 animate-pulse rounded bg-muted" />
            </div>
            <div className="h-8 w-40 animate-pulse rounded-lg bg-muted" />
          </li>
        ))}
      </ul>
    </div>
  );
}

function Stat({ label, value, tone }: { label: string; value: number | string; tone: string }) {
  return (
    <div>
      <p className={`text-xl font-bold leading-tight ${tone}`}>{value}</p>
      <p className="text-[11px] text-muted-foreground">{label}</p>
    </div>
  );
}
