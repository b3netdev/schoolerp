import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardList,
  LoaderCircle,
  Lock,
  RotateCcw,
  Save,
  Search,
  UserX,
} from "lucide-react";

import api from "@/lib/api";
import { Breadcrumb } from "@/components/common/Breadcrumb";
import { PageHeader } from "@/components/common/PageHeader";
import { getProfileImageUrl } from "@/lib/profileImage";
import { useAppSelector } from "../../redux/hooks";

/* ------------------------------------------------------------------ */
/* Types and helpers                                                   */
/* ------------------------------------------------------------------ */

type Assignment = {
  id: number;
  teacher_name: string | null;
  exam_id: number;
  exam_name: string | null;
  subject_name: string | null;
  class_id: number | null;
  class_name: string | null;
  class_section_id: number | null;
  section_name: string | null;
  section_stream: string | null;
  assign_till: string | null;
  marks_count: number;
};

type SheetHeader = {
  id: number;
  teacher_name: string;
  exam_name: string;
  exam_status: string | null;
  full_mark: string | null;
  pass_mark: string | null;
  subject_name: string;
  class_name: string;
  section_name: string;
  section_stream: string | null;
  assign_till: string | null;
};

type SheetRow = {
  student_id: number;
  student_code: string | null;
  roll_no: number | null;
  first_name: string | null;
  last_name: string | null;
  profile_image: string | null;
  entry_id: number | null;
  mark_obtained: string | null;
  attendance_status: "present" | "absent" | null;
  remarks: string | null;
};

type Grade = { grade: string; range_from: number; range_to: number; remarks: string | null };

type Draft = { mark: string; absent: boolean; remarks: string };

type Sheet = {
  header: SheetHeader;
  permission: { can_edit: boolean; reason: string | null };
  grades: Grade[];
  rows: SheetRow[];
};

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

const sectionText = (name: string | null, stream: string | null) =>
  `${name ?? "?"}${stream && stream.toLowerCase() !== (name ?? "").toLowerCase() ? ` (${stream})` : ""}`;

const formatDate = (value?: string | null) =>
  value ? new Date(value).toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "—";

const deadlineState = (till: string | null) => {
  if (!till) return { label: "No deadline", tone: "bg-slate-100 text-slate-600", open: true };
  const ms = new Date(till).getTime() - Date.now();
  if (ms < 0) return { label: "Closed", tone: "bg-slate-100 text-slate-600", open: false };
  const days = Math.ceil(ms / 86_400_000);
  return days <= 3
    ? { label: `Closes in ${plural(days, "day")}`, tone: "bg-amber-50 text-amber-800", open: true }
    : { label: "Open", tone: "bg-emerald-50 text-emerald-700", open: true };
};

const fromRow = (row: SheetRow): Draft => ({
  mark: row.attendance_status === "absent" || row.mark_obtained === null ? "" : String(Number(row.mark_obtained)),
  absent: row.attendance_status === "absent",
  remarks: row.remarks ?? "",
});

const sameDraft = (a: Draft, b: Draft) =>
  a.absent === b.absent && a.remarks.trim() === b.remarks.trim() && (a.absent || Number(a.mark || "NaN") === Number(b.mark || "NaN") || (a.mark === "" && b.mark === ""));

const GRADE_TONES: Record<string, string> = {
  "A+": "bg-emerald-100 text-emerald-800",
  A: "bg-emerald-50 text-emerald-700",
  "B+": "bg-blue-100 text-blue-800",
  B: "bg-blue-50 text-blue-700",
  "C+": "bg-amber-100 text-amber-800",
  C: "bg-amber-50 text-amber-700",
  D: "bg-orange-50 text-orange-700",
  F: "bg-red-100 text-red-700",
};

/* ------------------------------------------------------------------ */
/* Page                                                                */
/* ------------------------------------------------------------------ */

export default function MarksEntry() {
  const role = useAppSelector((state) => state.auth.user?.role);
  const isTeacher = role === "teacher";
  const [params, setParams] = useSearchParams();
  const selectedId = Number(params.get("assignment")) || null;

  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [loadingList, setLoadingList] = useState(true);
  const [classId, setClassId] = useState("");
  const [sectionId, setSectionId] = useState("");
  const [examId, setExamId] = useState("");

  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [drafts, setDrafts] = useState<Map<number, Draft>>(new Map());
  const [loadingSheet, setLoadingSheet] = useState(false);
  const [saving, setSaving] = useState(false);
  const [justSaved, setJustSaved] = useState(false);
  const [studentSearch, setStudentSearch] = useState("");
  const markInputs = useRef<Map<number, HTMLInputElement>>(new Map());

  /* Assignments (admins get all, teachers only their own) --------------- */
  const loadAssignments = useCallback(async () => {
    setLoadingList(true);
    try {
      const result = await api.get("/exam-assign", { params: { status: "all" } });
      setAssignments(result.data?.data ?? []);
    } catch {
      setAssignments([]);
    } finally {
      setLoadingList(false);
    }
  }, []);

  useEffect(() => {
    void loadAssignments();
  }, [loadAssignments]);

  const classes = useMemo(
    () => Array.from(new Map(assignments.map((a) => [String(a.class_id), a.class_name ?? ""])).entries()).map(([id, name]) => ({ id, name })),
    [assignments],
  );
  const sections = useMemo(
    () =>
      Array.from(
        new Map(
          assignments
            .filter((a) => String(a.class_id) === classId)
            .map((a) => [String(a.class_section_id), sectionText(a.section_name, a.section_stream)]),
        ).entries(),
      ).map(([id, name]) => ({ id, name })),
    [assignments, classId],
  );
  const examsForSection = useMemo(
    () =>
      Array.from(
        new Map(
          assignments.filter((a) => String(a.class_section_id) === sectionId).map((a) => [String(a.exam_id), a.exam_name ?? ""]),
        ).entries(),
      ).map(([id, name]) => ({ id, name })),
    [assignments, sectionId],
  );
  const subjectCards = useMemo(
    () => assignments.filter((a) => String(a.class_section_id) === sectionId && String(a.exam_id) === examId),
    [assignments, sectionId, examId],
  );

  // Pre-select the pickers from the open sheet (e.g. after a reload with ?assignment=).
  useEffect(() => {
    if (!selectedId || assignments.length === 0) return;
    const a = assignments.find((x) => x.id === selectedId);
    if (!a) return;
    setClassId(String(a.class_id));
    setSectionId(String(a.class_section_id));
    setExamId(String(a.exam_id));
  }, [selectedId, assignments]);

  // Pick the first option automatically when there is only one choice.
  useEffect(() => {
    if (!classId && classes.length === 1) setClassId(classes[0].id);
  }, [classId, classes]);
  useEffect(() => {
    if (classId && !sectionId && sections.length === 1) setSectionId(sections[0].id);
  }, [classId, sectionId, sections]);
  useEffect(() => {
    if (sectionId && !examId && examsForSection.length > 0) setExamId(examsForSection[examsForSection.length - 1].id);
  }, [sectionId, examId, examsForSection]);

  /* Sheet --------------------------------------------------------------- */
  const loadSheet = useCallback(async (assignmentId: number) => {
    setLoadingSheet(true);
    try {
      const result = await api.get(`/marks-entry/sheet/${assignmentId}`);
      const data: Sheet = result.data?.data;
      setSheet(data);
      setDrafts(new Map(data.rows.map((r) => [r.student_id, fromRow(r)])));
    } catch {
      setSheet(null);
      setDrafts(new Map());
    } finally {
      setLoadingSheet(false);
    }
  }, []);

  useEffect(() => {
    setStudentSearch("");
    if (selectedId) void loadSheet(selectedId);
    else {
      setSheet(null);
      setDrafts(new Map());
    }
  }, [selectedId, loadSheet]);

  const fullMark = sheet?.header.full_mark ? Number(sheet.header.full_mark) : 100;
  const passMark = sheet?.header.pass_mark ? Number(sheet.header.pass_mark) : Math.ceil(fullMark * 0.33);
  const canEdit = Boolean(sheet?.permission.can_edit);

  const original = useMemo(() => new Map((sheet?.rows ?? []).map((r) => [r.student_id, fromRow(r)])), [sheet]);

  const errors = useMemo(() => {
    const map = new Map<number, string>();
    for (const [id, d] of drafts) {
      if (d.absent || d.mark === "") continue;
      const n = Number(d.mark);
      if (!Number.isFinite(n) || n < 0) map.set(id, "Not a valid mark");
      else if (n > fullMark) map.set(id, `Max ${fullMark}`);
      else if (Math.round(n * 100) !== n * 100) map.set(id, "2 decimals max");
    }
    return map;
  }, [drafts, fullMark]);

  const changedIds = useMemo(
    () => [...drafts.entries()].filter(([id, d]) => !sameDraft(d, original.get(id) ?? { mark: "", absent: false, remarks: "" })).map(([id]) => id),
    [drafts, original],
  );
  const dirty = changedIds.length > 0;

  // Warn before leaving the page with unsaved marks.
  useEffect(() => {
    if (!dirty) return;
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [dirty]);

  const openAssignment = (id: number | null) => {
    if (dirty && !window.confirm(`You have ${plural(changedIds.length, "unsaved change")}. Leave without saving?`)) return;
    const next = new URLSearchParams(params);
    if (id) next.set("assignment", String(id));
    else next.delete("assignment");
    setParams(next, { replace: true });
  };

  const gradeFor = useCallback(
    (mark: number) => {
      const pct = (mark / fullMark) * 100;
      return sheet?.grades.find((g) => pct >= Number(g.range_from) - 0.0001 && pct < Number(g.range_to) + 1) ?? null;
    },
    [sheet, fullMark],
  );

  const stats = useMemo(() => {
    const values: number[] = [];
    let absent = 0;
    let entered = 0;
    for (const d of drafts.values()) {
      if (d.absent) {
        absent++;
        entered++;
      } else if (d.mark !== "" && Number.isFinite(Number(d.mark))) {
        values.push(Number(d.mark));
        entered++;
      }
    }
    const avg = values.length ? values.reduce((s, v) => s + v, 0) / values.length : null;
    return {
      total: drafts.size,
      entered,
      absent,
      avg,
      high: values.length ? Math.max(...values) : null,
      low: values.length ? Math.min(...values) : null,
      passed: values.filter((v) => v >= passMark).length,
      present: values.length,
    };
  }, [drafts, passMark]);

  const update = (id: number, change: Partial<Draft>) => {
    setJustSaved(false);
    setDrafts((prev) => {
      const next = new Map(prev);
      const current = next.get(id) ?? { mark: "", absent: false, remarks: "" };
      next.set(id, { ...current, ...change });
      return next;
    });
  };

  const visibleRows = useMemo(() => {
    const keyword = studentSearch.trim().toLowerCase();
    const rows = sheet?.rows ?? [];
        return keyword
      ? rows.filter(
          (r) =>
            (/^\d+$/.test(keyword) && String(r.roll_no ?? "") === keyword) ||
            `${r.first_name ?? ""} ${r.last_name ?? ""} ${r.student_code ?? ""}`.toLowerCase().includes(keyword),
        )
      : rows;
  }, [sheet, studentSearch]);

  const focusNext = (studentId: number) => {
    const index = visibleRows.findIndex((r) => r.student_id === studentId);
    for (let i = index + 1; i < visibleRows.length; i++) {
      const input = markInputs.current.get(visibleRows[i].student_id);
      if (input && !input.disabled) {
        input.focus();
        input.select();
        return;
      }
    }
  };

  const save = async () => {
    if (!sheet || !dirty || errors.size) return;
    setSaving(true);
    try {
      await api.put(`/marks-entry/sheet/${sheet.header.id}`, {
        rows: changedIds.map((id) => {
          const d = drafts.get(id)!;
          return {
            student_id: id,
            attendance_status: d.absent ? "absent" : "present",
            mark_obtained: d.absent || d.mark === "" ? null : Number(d.mark),
            remarks: d.remarks.trim() || null,
          };
        }),
      });
      await loadSheet(sheet.header.id);
      void loadAssignments(); // refresh mark counts
      setJustSaved(true);
      window.setTimeout(() => setJustSaved(false), 3000);
    } catch {
      // API client shows the reason; drafts are kept.
    } finally {
      setSaving(false);
    }
  };

  const discard = () => setDrafts(new Map(original));

  const markAllPresentEmpty = () => {
    // Nothing to fill automatically; just focus the first empty mark.
    const first = visibleRows.find((r) => {
      const d = drafts.get(r.student_id);
      return d && !d.absent && d.mark === "";
    });
    if (first) markInputs.current.get(first.student_id)?.focus();
  };

  const header = sheet?.header;
  const deadline = header ? deadlineState(header.assign_till) : null;

  return (
    <div className="pb-24">
      <Breadcrumb items={[{ label: "Exams & Results" }, { label: "Marks Entry" }]} />

      <PageHeader
        title="Marks Entry"
        description={
          isTeacher
            ? "Enter marks for the subjects assigned to you. Saved marks can be changed until the deadline."
            : "Enter or correct marks for any exam and subject. Teachers see only their own assignments."
        }
      />

      {/* Picker ---------------------------------------------------------- */}
      <div className="mb-5 rounded-xl border border-border bg-card p-4">
        {loadingList ? (
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <LoaderCircle className="h-4 w-4 animate-spin" /> Loading your exam assignments...
          </div>
        ) : assignments.length === 0 ? (
          <div className="flex items-center gap-3 text-sm text-muted-foreground">
            <ClipboardList className="h-5 w-5" />
            {isTeacher
              ? "No exam is assigned to you this session. Ask the admin to assign you on the Exam Assign page."
              : "No exam assignments this session yet. Assign teachers on the Exam Assign page first."}
          </div>
        ) : (
          <>
            <div className="grid gap-3 sm:grid-cols-3">
              <PickerSelect
                label="Class"
                value={classId}
                onChange={(v) => {
                  setClassId(v);
                  setSectionId("");
                  setExamId("");
                }}
                options={classes}
                placeholder="Choose class"
              />
              <PickerSelect
                label="Section"
                value={sectionId}
                onChange={(v) => {
                  setSectionId(v);
                  setExamId("");
                }}
                options={sections}
                placeholder={classId ? "Choose section" : "Choose class first"}
                disabled={!classId}
              />
              <PickerSelect
                label="Exam"
                value={examId}
                onChange={setExamId}
                options={examsForSection}
                placeholder={sectionId ? "Choose exam" : "Choose section first"}
                disabled={!sectionId}
              />
            </div>

            {subjectCards.length > 0 && (
              <div className="mt-4">
                <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Subject</p>
                <div className="flex flex-wrap gap-2">
                  {subjectCards.map((a) => {
                    const active = a.id === selectedId;
                    const state = deadlineState(a.assign_till);
                    return (
                      <button
                        key={a.id}
                        type="button"
                        onClick={() => openAssignment(a.id)}
                        className={`rounded-lg border px-3 py-2 text-left transition-colors ${
                          active ? "border-[#1a1d70] bg-[#1a1d70] text-white" : "border-border bg-background hover:border-[#4a4ebd]"
                        }`}
                      >
                        <span className="block text-sm font-semibold">{a.subject_name}</span>
                        <span className={`block text-[11px] ${active ? "text-white/75" : "text-muted-foreground"}`}>
                          {a.marks_count} marks · {state.open ? state.label : "Closed"}
                          {!isTeacher && a.teacher_name ? ` · ${a.teacher_name.trim()}` : ""}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {/* Sheet ----------------------------------------------------------- */}
      {loadingSheet ? (
        <div className="flex items-center justify-center gap-2 rounded-xl border border-border bg-card py-16 text-sm text-muted-foreground">
          <LoaderCircle className="h-4 w-4 animate-spin" /> Loading students...
        </div>
      ) : !sheet || !header ? (
        selectedId ? null : (
          <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-border py-14 text-center text-sm text-muted-foreground">
            <ClipboardList className="h-8 w-8" />
            Choose a class, section, exam and subject to start entering marks.
          </div>
        )
      ) : (
        <>
          <div className="mb-4 flex flex-col gap-3 rounded-xl border border-border bg-card p-4 lg:flex-row lg:items-center">
            <div className="min-w-0 flex-1">
              <h2 className="text-lg font-semibold text-foreground">
                {header.subject_name} · {header.class_name} {sectionText(header.section_name, header.section_stream)}
              </h2>
              <p className="text-sm text-muted-foreground">
                {header.exam_name} · Full mark {fullMark} · Pass mark {passMark}
                {!isTeacher && ` · Teacher: ${header.teacher_name}`}
              </p>
            </div>
            {deadline && (
              <span className={`self-start rounded-full px-2.5 py-1 text-xs font-semibold lg:self-center ${deadline.tone}`} title={formatDate(header.assign_till)}>
                {deadline.label}
                {header.assign_till ? ` · ${formatDate(header.assign_till)}` : ""}
              </span>
            )}
          </div>

          {!canEdit && (
            <div className="mb-4 flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
              <Lock className="h-4 w-4 shrink-0" />
              {sheet.permission.reason ?? "These marks are read-only."}
            </div>
          )}

          <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
            <Stat label="Entered" value={`${stats.entered}/${stats.total}`} />
            <Stat label="Absent" value={stats.absent} />
            <Stat label="Average" value={stats.avg === null ? "—" : stats.avg.toFixed(1)} />
            <Stat label="Highest" value={stats.high ?? "—"} />
            <Stat label="Lowest" value={stats.low ?? "—"} />
            <Stat label="Passed" value={stats.present ? `${stats.passed}/${stats.present}` : "—"} />
          </div>

          <div className="overflow-hidden rounded-xl border border-border bg-card">
            <div className="flex flex-wrap items-center gap-3 border-b border-border p-3">
              <div className="relative w-full sm:max-w-xs">
                <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <input
                  type="search"
                  value={studentSearch}
                  onChange={(e) => setStudentSearch(e.target.value)}
                  placeholder="Find student by name, code or roll..."
                  className="h-9 w-full rounded-lg bg-muted pl-9 pr-3 text-sm focus:outline-none focus:ring-2 focus:ring-primary/30"
                />
              </div>
              {canEdit && stats.entered < stats.total && (
                <button type="button" onClick={markAllPresentEmpty} className="text-sm font-medium text-primary hover:underline">
                  Go to first empty mark ({stats.total - stats.entered} left)
                </button>
              )}
              <span className="ml-auto text-xs text-muted-foreground">Tip: press Enter to jump to the next student.</span>
            </div>

            {sheet.rows.length === 0 ? (
              <div className="flex flex-col items-center gap-2 py-12 text-sm text-muted-foreground">
                <UserX className="h-6 w-6" /> No students are enrolled in this section this session.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="bg-muted/50 text-xs uppercase tracking-wide text-muted-foreground">
                    <tr>
                      <th className="w-14 px-4 py-2.5 font-medium">Roll</th>
                      <th className="px-3 py-2.5 font-medium">Student</th>
                      <th className="px-3 py-2.5 text-center font-medium">Absent</th>
                      <th className="px-3 py-2.5 font-medium">Marks / {fullMark}</th>
                      <th className="px-3 py-2.5 font-medium">Grade</th>
                      <th className="px-3 py-2.5 font-medium">Remarks</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                                        {visibleRows.map((r) => {
                      const d = drafts.get(r.student_id) ?? { mark: "", absent: false, remarks: "" };
                      const err = errors.get(r.student_id);
                      const changed = changedIds.includes(r.student_id);
                      const value = d.mark === "" ? null : Number(d.mark);
                      const grade = !d.absent && value !== null && !err ? gradeFor(value) : null;
                      const failed = !d.absent && value !== null && !err && value < passMark;
                      const name = `${r.first_name ?? ""} ${r.last_name ?? ""}`.trim() || "Unnamed student";
                      const photo = getProfileImageUrl(r.profile_image);
                      return (
                        <tr key={r.student_id} className={changed ? "bg-amber-50/50" : d.absent ? "bg-muted/30" : ""}>
                          <td
                            className="px-4 py-2 text-sm font-semibold tabular-nums text-[#1a1d70]"
                            title={r.roll_no ? `Roll ${r.roll_no}` : "No roll number"}
                          >
                            {r.roll_no ?? "—"}
                          </td>
                          <td className="px-3 py-2">
                            <div className="flex items-center gap-2.5">
                              {photo ? (
                                <img src={photo} alt="" className="h-8 w-8 rounded-full object-cover" />
                              ) : (
                                <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[#eef0fd] text-xs font-semibold text-[#1a1d70]">
                                  {name
                                    .split(" ")
                                    .slice(0, 2)
                                    .map((p) => p[0])
                                    .join("")
                                    .toUpperCase()}
                                </span>
                              )}
                              <div className="min-w-0">
                                <p className="truncate font-medium text-foreground">{name}</p>
                                <p className="text-xs text-muted-foreground">{r.student_code}</p>
                              </div>
                            </div>
                          </td>
                          <td className="px-3 py-2 text-center">
                            <input
                              type="checkbox"
                              checked={d.absent}
                              disabled={!canEdit}
                              onChange={(e) => update(r.student_id, { absent: e.target.checked, mark: e.target.checked ? "" : d.mark })}
                              aria-label={`${name} absent`}
                              className="h-4 w-4 accent-[#1a1d70]"
                            />
                          </td>
                          <td className="px-3 py-2">
                            <input
                              ref={(el) => {
                                if (el) markInputs.current.set(r.student_id, el);
                                else markInputs.current.delete(r.student_id);
                              }}
                              type="number"
                              inputMode="decimal"
                              min={0}
                              max={fullMark}
                              step="0.5"
                              value={d.absent ? "" : d.mark}
                              placeholder={d.absent ? "Absent" : "—"}
                              disabled={!canEdit || d.absent}
                              onChange={(e) => update(r.student_id, { mark: e.target.value })}
                              onKeyDown={(e) => {
                                if (e.key === "Enter") {
                                  e.preventDefault();
                                  focusNext(r.student_id);
                                }
                              }}
                              onWheel={(e) => (e.target as HTMLInputElement).blur()}
                              aria-label={`${name} marks`}
                              aria-invalid={Boolean(err)}
                              className={`h-9 w-24 rounded-lg border px-2 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-primary/30 disabled:bg-muted/50 ${
                                err ? "border-red-400 bg-red-50 text-red-700" : failed ? "border-red-200 text-red-700" : "border-border"
                              }`}
                            />
                            {err && <p className="mt-0.5 text-[11px] text-red-600">{err}</p>}
                          </td>
                          <td className="px-3 py-2">
                            {d.absent ? (
                              <span className="text-xs font-medium text-slate-500">AB</span>
                            ) : grade ? (
                              <span
                                className={`rounded-md px-2 py-0.5 text-xs font-bold ${GRADE_TONES[grade.grade] ?? "bg-muted text-foreground"}`}
                                title={grade.remarks ?? undefined}
                              >
                                {grade.grade}
                              </span>
                            ) : failed ? (
                              <span className="text-xs font-semibold text-red-600">Fail</span>
                            ) : (
                              <span className="text-xs text-muted-foreground">—</span>
                            )}
                          </td>
                          <td className="px-3 py-2">
                            <input
                              value={d.remarks}
                              onChange={(e) => update(r.student_id, { remarks: e.target.value })}
                              disabled={!canEdit}
                              maxLength={255}
                              placeholder="Optional"
                              className="h-9 w-full min-w-40 rounded-lg border border-border bg-background px-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/30 disabled:bg-muted/50"
                            />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Sticky save bar */}
          {canEdit && (
            <div className="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-card/95 backdrop-blur lg:left-64">
              <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-3 px-6 py-3">
                <span className="text-sm">
                  {errors.size ? (
                    <span className="inline-flex items-center gap-1 text-red-600">
                      <AlertTriangle className="h-4 w-4" /> Fix {plural(errors.size, "mark")} before saving
                    </span>
                  ) : dirty ? (
                    <span className="font-medium text-amber-700">{plural(changedIds.length, "unsaved change")}</span>
                  ) : justSaved ? (
                    <span className="inline-flex items-center gap-1 text-emerald-700">
                      <CheckCircle2 className="h-4 w-4" /> All marks saved
                    </span>
                  ) : (
                    <span className="text-muted-foreground">No unsaved changes</span>
                  )}
                </span>
                <div className="ml-auto flex gap-2">
                  <button
                    type="button"
                    onClick={discard}
                    disabled={!dirty || saving}
                    className="inline-flex items-center gap-2 rounded-lg border border-border px-4 py-2 text-sm font-medium text-foreground hover:bg-muted disabled:opacity-50"
                  >
                    <RotateCcw className="h-4 w-4" /> Discard
                  </button>
                  <button
                    type="button"
                    onClick={save}
                    disabled={!dirty || saving || errors.size > 0}
                    className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:opacity-90 disabled:opacity-50"
                  >
                    {saving ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                    {saving ? "Saving..." : "Save marks"}
                  </button>
                </div>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Pieces                                                              */
/* ------------------------------------------------------------------ */

function PickerSelect({
  label,
  value,
  onChange,
  options,
  placeholder,
  disabled,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: { id: string; name: string }[];
  placeholder: string;
  disabled?: boolean;
}) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-muted-foreground">{label}</span>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        disabled={disabled}
        className="h-10 w-full rounded-lg border border-border bg-background px-3 text-sm focus:outline-none focus:ring-2 focus:ring-primary/30 disabled:cursor-not-allowed disabled:opacity-60"
      >
        <option value="">{placeholder}</option>
        {options.map((o) => (
          <option key={o.id} value={o.id}>
            {o.name}
          </option>
        ))}
      </select>
    </label>
  );
}

function Stat({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-border bg-card p-3">
      <p className="text-lg font-bold text-foreground">{value}</p>
      <p className="text-xs text-muted-foreground">{label}</p>
    </div>
  );
}
