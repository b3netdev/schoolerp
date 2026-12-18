import { type FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  CalendarClock,
  Clock3,
  Coffee,
  Eye,
  LoaderCircle,
  Pencil,
  Plus,
  Printer,
  Trash2,
  UserX,
} from "lucide-react";
import { toast } from "sonner";

import api from "@/lib/api";
import { Modal } from "@/components/common/Modal";
import { Breadcrumb } from "@/components/common/Breadcrumb";
import { PageHeader } from "@/components/common/PageHeader";
import { useAppSelector } from "../../redux/hooks";

/* ------------------------------------------------------------------ */
/* Types and helpers                                                   */
/* ------------------------------------------------------------------ */

type DayOfWeek = 1 | 2 | 3 | 4 | 5 | 6;

type Routine = {
  id: number;
  class_id: number;
  class_name: string;
  section_id: number;
  section_name: string;
  subject_id: number;
  subject_name: string;
  teacher_id: number | null;
  teacher_name: string | null;
  teacher_active: boolean;
  teacher_code: string | null;
  day_of_week: DayOfWeek;
  start_time: string; // HH:MM
  end_time: string;
  room_number: string | null;
  remarks: string | null;
};

type ClassSection = {
  id: number;
  class_id: number;
  class_name: string;
  section_id: number;
  section_name: string;
  section_stream?: string | null;
  academic_year_id?: number;
  deleted_at?: string | null;
};

type ClassOption = { id: number; class_name: string; display_order?: number | null };
type SubjectOption = { id: number; name: string; class_section_id: number; display_order?: number | null };
type TeacherOption = { id: number; name: string; employee_code: string | null };

type Slot = { start: string; end: string; custom?: boolean };
type Row = { kind: "period"; slot: Slot; number: number } | { kind: "break"; start: string; end: string };

const DAYS: { value: DayOfWeek; label: string; short: string }[] = [
  { value: 1, label: "Monday", short: "Mon" },
  { value: 2, label: "Tuesday", short: "Tue" },
  { value: 3, label: "Wednesday", short: "Wed" },
  { value: 4, label: "Thursday", short: "Thu" },
  { value: 5, label: "Friday", short: "Fri" },
  { value: 6, label: "Saturday", short: "Sat" },
];

/** Used only when the session has no periods at all yet. */
const STARTER_SLOTS: Slot[] = [
  { start: "08:00", end: "08:45" },
  { start: "08:45", end: "09:30" },
  { start: "09:30", end: "10:15" },
  { start: "10:35", end: "11:20" },
  { start: "11:20", end: "12:05" },
  { start: "12:05", end: "12:50" },
];

const hhmm = (t: string) => t.slice(0, 5);
const minutes = (t: string) => {
  const [h, m] = t.split(":").map(Number);
  return h * 60 + m;
};
const fmt12 = (t: string) => {
  const [h, m] = t.split(":").map(Number);
  const suffix = h >= 12 ? "PM" : "AM";
  return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${suffix}`;
};
const span = (a: string, b: string) => `${fmt12(a)} – ${fmt12(b)}`;
const duration = (a: string, b: string) => {
  if (!a || !b) return "";
  const total = minutes(b) - minutes(a);
  if (total <= 0) return "End must be after start";
  return `${Math.floor(total / 60) ? `${Math.floor(total / 60)}h ` : ""}${total % 60 ? `${total % 60}m` : ""}`.trim();
};
const overlaps = (a1: string, a2: string, b1: string, b2: string) => minutes(a1) < minutes(b2) && minutes(a2) > minutes(b1);
const slotKey = (s: { start: string; end: string }) => `${s.start}-${s.end}`;
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** Periods sorted by time with breaks inferred from gaps of 5+ minutes. */
const buildRows = (slots: Slot[]): Row[] => {
  const sorted = [...slots].sort((a, b) => minutes(a.start) - minutes(b.start) || minutes(a.end) - minutes(b.end));
  const rows: Row[] = [];
  let number = 0;
  sorted.forEach((slot, index) => {
    const prev = sorted[index - 1];
    if (prev && minutes(slot.start) - minutes(prev.end) >= 5) {
      rows.push({ kind: "break", start: prev.end, end: slot.start });
    }
    rows.push({ kind: "period", slot, number: ++number });
  });
  return rows;
};

const escapeHtml = (value: string | null | undefined) =>
  (value ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#039;");

/* ------------------------------------------------------------------ */
/* Page                                                                */
/* ------------------------------------------------------------------ */

export default function Timetable() {
  const isAdmin = useAppSelector((state) => state.auth.user?.role) === "admin";
  const session = useAppSelector(
    (state) => (state as { academicYear?: { selectedAcademicYear?: { id?: number; name?: string } | null } }).academicYear?.selectedAcademicYear,
  );

  const [classes, setClasses] = useState<ClassOption[]>([]);
  const [classSections, setClassSections] = useState<ClassSection[]>([]);
  const [subjects, setSubjects] = useState<SubjectOption[]>([]);
  const [teachers, setTeachers] = useState<TeacherOption[]>([]);
  const [all, setAll] = useState<Routine[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const [classId, setClassId] = useState(() => sessionStorage.getItem("selectedClassId") ?? "");
  const [sectionId, setSectionId] = useState(() => sessionStorage.getItem("selectedSectionId") ?? "");
  const [customSlots, setCustomSlots] = useState<Slot[]>([]);

  const [cell, setCell] = useState<{ day: DayOfWeek; slot: Slot; routine: Routine | null } | null>(null);
  const [slotModal, setSlotModal] = useState<{ mode: "add" } | { mode: "edit"; slot: Slot } | null>(null);
  const [studentView, setStudentView] = useState(false);

  const loadRoutines = useCallback(async () => {
    const res = await api.get("/routine/get-routines");
    setAll(Array.isArray(res.data?.data) ? res.data.data : []);
  }, []);

  const loadAll = useCallback(async () => {
    setIsLoading(true);
    try {
      const [cls, cs, subs, tch] = await Promise.all([
        api.get("/class/get-classes", { params: { status: "active" } }),
        api.get("/class-section/get-class-section-relations", { params: { status: "active" } }),
        api.get("/subjects/get-subjects", { params: { status: "all", page: 1, limit: 500 } }),
        isAdmin ? api.get("/routine/teacher-options") : Promise.resolve(null),
        loadRoutines(),
      ]);
      setClasses(Array.isArray(cls.data?.data) ? cls.data.data : []);
      // The list holds every session: keep only the selected one.
      setClassSections(
        (Array.isArray(cs.data?.data) ? cs.data.data : []).filter(
          (r: ClassSection) => !r.deleted_at && (!session?.id || Number(r.academic_year_id) === Number(session.id)),
        ),
      );
      const subPayload = subs.data?.data;
      setSubjects(Array.isArray(subPayload) ? subPayload : Array.isArray(subPayload?.subjects) ? subPayload.subjects : []);
      setTeachers(Array.isArray(tch?.data?.data) ? tch!.data.data : []);
    } catch (error) {
      console.error("Failed to load timetable:", error);
    } finally {
      setIsLoading(false);
    }
  }, [isAdmin, loadRoutines, session?.id]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const refresh = async () => {
    setIsRefreshing(true);
    try {
      await loadRoutines();
    } catch {
      // API client shows the reason.
    } finally {
      setIsRefreshing(false);
    }
  };

  /* ---------- selection ---------- */

  const classOrder = useMemo(() => new Map(classes.map((c, i) => [Number(c.id), c.display_order ?? i])), [classes]);
  const classOptions = useMemo(() => {
    const ids = new Map<number, string>();
    for (const cs of classSections) ids.set(Number(cs.class_id), cs.class_name);
    return [...ids.entries()]
      .map(([id, name]) => ({ id, name }))
      .sort((a, b) => (classOrder.get(a.id) ?? 999) - (classOrder.get(b.id) ?? 999) || a.name.localeCompare(b.name));
  }, [classSections, classOrder]);

  const sectionOptions = useMemo(
    () =>
      classSections
        .filter((cs) => String(cs.class_id) === classId)
        .sort((a, b) => a.section_name.localeCompare(b.section_name)),
    [classSections, classId],
  );

  // Drop a remembered class/section that no longer exists in this session.
  useEffect(() => {
    if (isLoading) return;
    if (classId && !classOptions.some((c) => String(c.id) === classId)) {
      setClassId("");
      setSectionId("");
      return;
    }
    if (sectionId && !sectionOptions.some((s) => String(s.section_id) === sectionId)) {
      setSectionId(sectionOptions.length === 1 ? String(sectionOptions[0].section_id) : "");
    }
  }, [isLoading, classId, sectionId, classOptions, sectionOptions]);

  useEffect(() => {
    sessionStorage.setItem("selectedClassId", classId);
    sessionStorage.setItem("selectedSectionId", sectionId);
  }, [classId, sectionId]);

  const current = sectionOptions.find((s) => String(s.section_id) === sectionId) ?? null;
  const title = current ? `${current.class_name} · Section ${current.section_name}` : "";

  const routines = useMemo(
    () => (current ? all.filter((r) => r.class_id === Number(current.class_id) && r.section_id === Number(current.section_id)) : []),
    [all, current],
  );

  const classSubjects = useMemo(
    () =>
      current
        ? subjects
            .filter((s) => Number(s.class_section_id) === Number(current.id))
            .sort((a, b) => (a.display_order ?? 0) - (b.display_order ?? 0))
        : [],
    [subjects, current],
  );

  /* ---------- rows: the school's bell schedule ---------- */

  const rows = useMemo(() => {
    const map = new Map<string, Slot>();
    const schoolWide = all.length ? all : [];
    for (const r of schoolWide) map.set(slotKey({ start: r.start_time, end: r.end_time }), { start: hhmm(r.start_time), end: hhmm(r.end_time) });
    if (!map.size) for (const s of STARTER_SLOTS) map.set(slotKey(s), s);
    for (const s of customSlots) if (!map.has(slotKey(s))) map.set(slotKey(s), s);
    return buildRows([...map.values()]);
  }, [all, customSlots]);

  const at = (day: DayOfWeek, slot: Slot) =>
    routines.find((r) => r.day_of_week === day && hhmm(r.start_time) === slot.start && hhmm(r.end_time) === slot.end) ?? null;

  /* ---------- stats for the selected class ---------- */

  const stats = useMemo(() => {
    const perSubject = new Map<number, number>();
    for (const r of routines) perSubject.set(r.subject_id, (perSubject.get(r.subject_id) ?? 0) + 1);
    const inactive = routines.filter((r) => r.teacher_id && !r.teacher_active).length;
    const noTeacher = routines.filter((r) => !r.teacher_id).length;
    const unscheduled = classSubjects.filter((s) => !perSubject.has(Number(s.id)));
    return { perSubject, inactive, noTeacher, unscheduled };
  }, [routines, classSubjects]);

  /* ---------- actions ---------- */

  const changeRowTime = async (slot: Slot, start: string, end: string) => {
    const affected = routines.filter((r) => hhmm(r.start_time) === slot.start && hhmm(r.end_time) === slot.end);
    let ok = 0;
    for (const r of affected) {
      try {
        await api.post(`/routine/update-routine/${r.id}`, { start_time: start, end_time: end }, { skipSuccessToast: true });
        ok++;
      } catch {
        // API client shows the reason for that day.
      }
    }
    if (ok) toast.success(`Moved ${plural(ok, "period")} to ${span(start, end)}.`);
    await refresh();
  };

  const printRoutine = () => {
    if (!current) return;
    const body = rows
      .map((row) => {
        if (row.kind === "break") {
          return `<tr><td class="time">Break<br><small>${span(row.start, row.end)}</small></td><td colspan="${DAYS.length}" class="break">Break</td></tr>`;
        }
        const cells = DAYS.map((d) => {
          const r = at(d.value, row.slot);
          if (!r) return `<td class="empty">—</td>`;
          return `<td><b>${escapeHtml(r.subject_name)}</b><br>${escapeHtml(r.teacher_name || "Teacher TBA")}${
            r.room_number ? `<br><small>Room ${escapeHtml(r.room_number)}</small>` : ""
          }</td>`;
        }).join("");
        return `<tr><td class="time">Period ${row.number}<br><small>${span(row.slot.start, row.slot.end)}</small></td>${cells}</tr>`;
      })
      .join("");
    const html = `<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(title)} Routine</title>
      <style>@page{size:A4 landscape;margin:12mm}body{font-family:Arial,Helvetica,sans-serif;color:#111827}
      h1{margin:0;font-size:20px;text-align:center}p.sub{text-align:center;color:#475569;font-size:12px;margin:4px 0 14px}
      table{width:100%;border-collapse:collapse;table-layout:fixed;font-size:11px}
      th{background:#1a1d70;color:#fff;padding:8px;border:1px solid #1a1d70}
      td{border:1px solid #e5e7eb;padding:6px;vertical-align:top;text-align:center}
      td.time{background:#f8fafc;text-align:left;width:110px;font-weight:700}td.time small{font-weight:400;color:#475569}
      td.break{background:#fff7ed;color:#b45309;font-weight:700}td.empty{color:#9ca3af}b{color:#1a1d70}</style></head>
      <body><h1>${escapeHtml(title)}</h1><p class="sub">Weekly class routine · ${escapeHtml(session?.name || "")}</p>
      <table><thead><tr><th>Time</th>${DAYS.map((d) => `<th>${d.label}</th>`).join("")}</tr></thead><tbody>${body}</tbody></table></body></html>`;
    const iframe = document.createElement("iframe");
    Object.assign(iframe.style, { position: "fixed", right: "0", bottom: "0", width: "0", height: "0", border: "0" });
    iframe.srcdoc = html;
    document.body.appendChild(iframe);
    iframe.onload = () => {
      iframe.contentWindow?.focus();
      setTimeout(() => iframe.contentWindow?.print(), 250);
      setTimeout(() => iframe.remove(), 1500);
    };
  };

  /* ---------- render ---------- */

  const selectClass =
    "h-10 w-full rounded-lg border border-border bg-background px-3 text-sm focus:outline-none focus:ring-2 focus:ring-primary/30 disabled:opacity-60";

  return (
    <div>
      <Breadcrumb items={[{ label: "Academics" }, { label: "Class Routine" }]} />
      <PageHeader
        title="Class Routine"
        description={
          isAdmin
            ? "Weekly timetable for each class and section. Click a cell to add or change a period."
            : "Weekly timetable for each class and section."
        }
        action={
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setStudentView(true)}
              disabled={!current}
              className="inline-flex items-center gap-2 rounded-lg border border-border bg-card px-3 py-2 text-sm font-medium text-foreground hover:bg-muted disabled:opacity-50"
            >
              <Eye className="h-4 w-4" /> Student View
            </button>
            <button
              type="button"
              onClick={printRoutine}
              disabled={!current}
              className="inline-flex items-center gap-2 rounded-lg bg-primary px-3 py-2 text-sm font-medium text-primary-foreground hover:opacity-90 disabled:opacity-50"
            >
              <Printer className="h-4 w-4" /> Print / PDF
            </button>
          </div>
        }
      />

      <div className="mb-5 grid gap-3 rounded-xl border border-border bg-card p-4 sm:grid-cols-2">
        <label className="text-sm font-medium text-foreground">
          <span className="mb-1.5 block">Class</span>
          <select
            value={classId}
            disabled={isLoading}
            onChange={(e) => {
              setClassId(e.target.value);
              const secs = classSections.filter((cs) => String(cs.class_id) === e.target.value);
              setSectionId(secs.length === 1 ? String(secs[0].section_id) : "");
            }}
            className={selectClass}
          >
            <option value="">Select a class</option>
            {classOptions.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm font-medium text-foreground">
          <span className="mb-1.5 block">Section</span>
          <select value={sectionId} disabled={!classId || isLoading} onChange={(e) => setSectionId(e.target.value)} className={selectClass}>
            <option value="">{classId ? "Select a section" : "Choose a class first"}</option>
            {sectionOptions.map((s) => {
              const count = all.filter((r) => r.class_id === Number(s.class_id) && r.section_id === Number(s.section_id)).length;
              return (
                <option key={s.id} value={s.section_id}>
                  Section {s.section_name}
                  {s.section_stream ? ` (${s.section_stream})` : ""} · {count ? plural(count, "period") : "no routine yet"}
                </option>
              );
            })}
          </select>
        </label>
      </div>

      {isLoading ? (
        <div className="grid min-h-72 place-items-center rounded-xl border border-border bg-card text-sm text-muted-foreground">
          <span className="inline-flex items-center gap-2">
            <LoaderCircle className="h-4 w-4 animate-spin" /> Loading routine…
          </span>
        </div>
      ) : !current ? (
        <div className="grid min-h-72 place-items-center rounded-xl border border-dashed border-border bg-card p-8 text-center">
          <div>
            <CalendarClock className="mx-auto h-9 w-9 text-primary" />
            <h2 className="mt-3 font-semibold text-foreground">Select a class and section</h2>
            <p className="mt-1 text-sm text-muted-foreground">The weekly routine appears here.</p>
          </div>
        </div>
      ) : (
        <>
          {/* Summary for this class */}
          <div className="mb-4 rounded-xl border border-border bg-card p-4">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
              <span className="font-semibold text-foreground">{title}</span>
              <span className="text-muted-foreground">{plural(routines.length, "period")} a week</span>
              {stats.inactive > 0 && (
                <span className="inline-flex items-center gap-1 text-amber-700">
                  <UserX className="h-4 w-4" /> {plural(stats.inactive, "period")} with a teacher who is no longer active
                </span>
              )}
              {stats.noTeacher > 0 && <span className="text-amber-700">{plural(stats.noTeacher, "period")} without a teacher</span>}
              {isRefreshing && <LoaderCircle className="h-4 w-4 animate-spin text-muted-foreground" />}
            </div>
            {classSubjects.length > 0 && (
              <div className="mt-3 flex flex-wrap gap-1.5">
                {classSubjects.map((s) => {
                  const n = stats.perSubject.get(Number(s.id)) ?? 0;
                  return (
                    <span
                      key={s.id}
                      className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${n ? "bg-[#eef0fd] text-[#1a1d70]" : "bg-amber-50 text-amber-700"}`}
                      title={n ? `${plural(n, "period")} a week` : "Not in the routine yet"}
                    >
                      {s.name} · {n ? `${n}/wk` : "not scheduled"}
                    </span>
                  );
                })}
              </div>
            )}
            {classSubjects.length === 0 && (
              <p className="mt-2 text-xs text-amber-700">This class has no subjects yet. Add them on the Subjects page first.</p>
            )}
          </div>

          <div className="overflow-hidden rounded-xl border border-border bg-card">
            {isAdmin && (
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-2.5">
                <p className="text-xs text-muted-foreground">
                  Rows are the school's period times, shared by every class. Breaks are the gaps between periods.
                </p>
                <button
                  type="button"
                  onClick={() => setSlotModal({ mode: "add" })}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-xs font-medium text-foreground hover:bg-muted"
                >
                  <Plus className="h-3.5 w-3.5" /> Add period time
                </button>
              </div>
            )}
            <div className="overflow-x-auto">
              <table className="w-full min-w-[960px] border-collapse text-left text-sm">
                <thead>
                  <tr className="bg-muted/50 text-xs uppercase tracking-wide text-muted-foreground">
                    <th className="w-40 border-b border-border px-4 py-2.5 font-semibold">Time</th>
                    {DAYS.map((d) => (
                      <th key={d.value} className="border-b border-l border-border px-3 py-2.5 text-center font-semibold">
                        {d.label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => {
                    if (row.kind === "break") {
                      return (
                        <tr key={`break-${row.start}`}>
                          <td className="border-b border-border bg-amber-50/60 px-4 py-1.5 text-xs font-medium text-amber-700">
                            <span className="inline-flex items-center gap-1">
                              <Coffee className="h-3.5 w-3.5" /> Break
                            </span>
                            <span className="ml-1 text-amber-700/80">{span(row.start, row.end)}</span>
                          </td>
                          <td colSpan={DAYS.length} className="border-b border-l border-border bg-amber-50/60" />
                        </tr>
                      );
                    }
                    const { slot } = row;
                    const ownCount = routines.filter((r) => hhmm(r.start_time) === slot.start && hhmm(r.end_time) === slot.end).length;
                    const schoolCount = all.filter((r) => hhmm(r.start_time) === slot.start && hhmm(r.end_time) === slot.end).length;
                    return (
                      <tr key={slotKey(slot)} className="align-top">
                        <td className="border-b border-border px-4 py-2.5">
                          <div className="flex items-start justify-between gap-1">
                            <div>
                              <p className="font-semibold text-foreground">Period {row.number}</p>
                              <p className="text-xs text-muted-foreground">{span(slot.start, slot.end)}</p>
                              <p className="text-[11px] text-muted-foreground">{duration(slot.start, slot.end)}</p>
                            </div>
                            {isAdmin && (
                              <div className="flex">
                                {ownCount > 0 && (
                                  <button
                                    type="button"
                                    title={`Change the time of this row for ${title}`}
                                    onClick={() => setSlotModal({ mode: "edit", slot })}
                                    className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                                  >
                                    <Pencil className="h-3.5 w-3.5" />
                                  </button>
                                )}
                                {slot.custom && schoolCount === 0 && (
                                  <button
                                    type="button"
                                    title="Remove this empty row"
                                    onClick={() => setCustomSlots((list) => list.filter((s) => slotKey(s) !== slotKey(slot)))}
                                    className="rounded p-1 text-muted-foreground hover:bg-red-50 hover:text-red-600"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </button>
                                )}
                              </div>
                            )}
                          </div>
                        </td>
                        {DAYS.map((d) => {
                          const r = at(d.value, slot);
                          const content = r ? (
                            <>
                              <p className="font-semibold text-[#1a1d70]">{r.subject_name}</p>
                              {r.teacher_id && !r.teacher_active ? (
                                <p className="mt-1 inline-flex items-center gap-1 text-xs font-medium text-amber-700">
                                  <UserX className="h-3 w-3" /> {r.teacher_name ?? "Teacher"} (left)
                                </p>
                              ) : (
                                <p className={`mt-1 text-xs ${r.teacher_name ? "text-foreground" : "text-amber-700"}`}>
                                  {r.teacher_name ?? "No teacher"}
                                </p>
                              )}
                              {r.room_number && <p className="text-[11px] text-muted-foreground">Room {r.room_number}</p>}
                            </>
                          ) : (
                            <span className="text-xs text-muted-foreground">{isAdmin ? "+ Add" : "—"}</span>
                          );
                          const tone = r
                            ? r.teacher_id && !r.teacher_active
                              ? "bg-amber-50 ring-1 ring-amber-200"
                              : "bg-[#eef0fd]"
                            : "border border-dashed border-border";
                          return (
                            <td key={d.value} className="border-b border-l border-border p-1.5">
                              {isAdmin ? (
                                <button
                                  type="button"
                                  onClick={() => setCell({ day: d.value, slot, routine: r })}
                                  className={`min-h-20 w-full rounded-lg p-2 text-left transition hover:ring-2 hover:ring-[#4a4ebd]/40 ${tone} ${
                                    r ? "" : "grid place-items-center"
                                  }`}
                                >
                                  {content}
                                </button>
                              ) : (
                                <div className={`min-h-20 w-full rounded-lg p-2 ${tone} ${r ? "" : "grid place-items-center"}`}>{content}</div>
                              )}
                            </td>
                          );
                        })}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {cell && current && (
        <PeriodForm
          cell={cell}
          classSection={current}
          title={title}
          slots={rows.filter((r): r is Extract<Row, { kind: "period" }> => r.kind === "period").map((r) => r.slot)}
          subjects={classSubjects}
          teachers={teachers}
          all={all}
          onClose={() => setCell(null)}
          onSaved={async () => {
            setCell(null);
            await refresh();
          }}
        />
      )}

      {slotModal && (
        <SlotModal
          initial={slotModal.mode === "edit" ? slotModal.slot : null}
          title={title}
          affected={
            slotModal.mode === "edit"
              ? routines.filter((r) => hhmm(r.start_time) === slotModal.slot.start && hhmm(r.end_time) === slotModal.slot.end).length
              : 0
          }
          onClose={() => setSlotModal(null)}
          onSave={async (start, end) => {
            if (slotModal.mode === "add") {
              setCustomSlots((list) => [...list, { start, end, custom: true }]);
              setSlotModal(null);
            } else {
              const slot = slotModal.slot;
              setSlotModal(null);
              await changeRowTime(slot, start, end);
            }
          }}
        />
      )}

      <Modal isOpen={studentView && !!current} onClose={() => setStudentView(false)} title={`${title} · Weekly routine`} size="xl">
        <div className="overflow-x-auto">
          {routines.length === 0 ? (
            <p className="py-10 text-center text-sm text-muted-foreground">No routine for this class and section yet.</p>
          ) : (
            <table className="w-full min-w-[760px] border-collapse text-sm">
              <thead>
                <tr className="bg-[#1a1d70] text-xs uppercase text-white">
                  <th className="px-3 py-2 text-left">Time</th>
                  {DAYS.map((d) => (
                    <th key={d.value} className="px-2 py-2">
                      {d.short}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((row) =>
                  row.kind === "break" ? (
                    <tr key={`b-${row.start}`}>
                      <td className="border border-border bg-amber-50 px-3 py-1 text-xs font-medium text-amber-700">Break</td>
                      <td colSpan={DAYS.length} className="border border-border bg-amber-50 text-center text-xs text-amber-700">
                        {span(row.start, row.end)}
                      </td>
                    </tr>
                  ) : (
                    <tr key={slotKey(row.slot)}>
                      <td className="border border-border bg-muted/30 px-3 py-2">
                        <p className="font-semibold">Period {row.number}</p>
                        <p className="text-xs text-muted-foreground">{span(row.slot.start, row.slot.end)}</p>
                      </td>
                      {DAYS.map((d) => {
                        const r = at(d.value, row.slot);
                        return (
                          <td key={d.value} className="border border-border p-2 text-center">
                            {r ? (
                              <>
                                <p className="font-semibold text-[#1a1d70]">{r.subject_name}</p>
                                <p className="text-xs">{r.teacher_name || "Teacher TBA"}</p>
                                {r.room_number && <p className="text-[11px] text-muted-foreground">Room {r.room_number}</p>}
                              </>
                            ) : (
                              <span className="text-muted-foreground">—</span>
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  ),
                )}
              </tbody>
            </table>
          )}
        </div>
      </Modal>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Period form                                                         */
/* ------------------------------------------------------------------ */

function PeriodForm({
  cell,
  classSection,
  title,
  slots,
  subjects,
  teachers,
  all,
  onClose,
  onSaved,
}: {
  cell: { day: DayOfWeek; slot: Slot; routine: Routine | null };
  classSection: ClassSection;
  title: string;
  slots: Slot[];
  subjects: SubjectOption[];
  teachers: TeacherOption[];
  all: Routine[];
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const r = cell.routine;
  const [day, setDay] = useState<DayOfWeek>(r?.day_of_week ?? cell.day);
  const [start, setStart] = useState(r ? hhmm(r.start_time) : cell.slot.start);
  const [end, setEnd] = useState(r ? hhmm(r.end_time) : cell.slot.end);
  const [subjectId, setSubjectId] = useState(r ? String(r.subject_id) : "");
  const [teacherId, setTeacherId] = useState(r?.teacher_id ? String(r.teacher_id) : "");
  const [room, setRoom] = useState(r?.room_number ?? "");
  const [remarks, setRemarks] = useState(r?.remarks ?? "");
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState("");

  const validTime = Boolean(start && end && minutes(end) > minutes(start));
  const others = useMemo(() => all.filter((x) => x.id !== r?.id && x.day_of_week === day && validTime && overlaps(x.start_time, x.end_time, start, end)), [all, r, day, start, end, validTime]);

  const classClash = others.find((x) => x.class_id === Number(classSection.class_id) && x.section_id === Number(classSection.section_id));
  const busy = useMemo(() => {
    const map = new Map<number, Routine>();
    for (const x of others) if (x.teacher_id) map.set(x.teacher_id, x);
    return map;
  }, [others]);
  const roomClash = room.trim() ? others.find((x) => x.room_number && x.room_number.trim().toLowerCase() === room.trim().toLowerCase()) : undefined;

  const subjectName = subjects.find((s) => String(s.id) === subjectId)?.name ?? "";

  // Teachers who already teach this subject here, or a subject with the same name elsewhere.
  const { here, elsewhere } = useMemo(() => {
    const hereIds = new Set<number>();
    const elseIds = new Set<number>();
    for (const x of all) {
      if (!x.teacher_id || !x.teacher_active) continue;
      if (String(x.subject_id) === subjectId) hereIds.add(x.teacher_id);
      else if (subjectName && x.subject_name.toLowerCase() === subjectName.toLowerCase()) elseIds.add(x.teacher_id);
    }
    for (const id of hereIds) elseIds.delete(id);
    return { here: hereIds, elsewhere: elseIds };
  }, [all, subjectId, subjectName]);

  const groups = [
    { label: `Teaches ${subjectName || "this subject"} in ${title}`, list: teachers.filter((t) => here.has(t.id)) },
    { label: `Teaches ${subjectName || "this subject"} in other classes`, list: teachers.filter((t) => elsewhere.has(t.id)) },
    { label: "Other teachers", list: teachers.filter((t) => !here.has(t.id) && !elsewhere.has(t.id)) },
  ].filter((g) => g.list.length > 0);

  const currentTeacherMissing = r?.teacher_id && !teachers.some((t) => t.id === r.teacher_id);
  const teacherClash = teacherId ? busy.get(Number(teacherId)) : undefined;

  const blockReason = !subjectId
    ? "Choose a subject."
    : !validTime
      ? "End time must be after start time."
      : classClash
        ? `${title} already has ${classClash.subject_name} at ${span(hhmm(classClash.start_time), hhmm(classClash.end_time))}.`
        : teacherClash
          ? `${teacherClash.teacher_name} is busy with ${teacherClash.class_name}-${teacherClash.section_name} then.`
          : room.trim().length > 50
            ? "Room must be within 50 characters."
            : "";

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (blockReason) {
      setError(blockReason);
      return;
    }
    setError("");
    setSaving(true);
    const payload = {
      class_id: Number(classSection.class_id),
      section_id: Number(classSection.section_id),
      subject_id: Number(subjectId),
      teacher_id: teacherId ? Number(teacherId) : null,
      day_of_week: day,
      start_time: start,
      end_time: end,
      room_number: room.trim() || null,
      remarks: remarks.trim() || null,
    };
    try {
      if (r) await api.post(`/routine/update-routine/${r.id}`, payload);
      else await api.post("/routine/add-routine", payload);
      await onSaved();
    } catch {
      // API client shows the reason; keep the form open.
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!r) return;
    setSaving(true);
    try {
      await api.delete(`/routine/delete-routine/${r.id}`, { skipSuccessToast: true });
      toast.success(`${r.subject_name} removed from ${DAYS[r.day_of_week - 1].label}.`, {
        action: {
          label: "Undo",
          onClick: () => {
            void api.patch(`/routine/restore-routine/${r.id}`, {}, { skipSuccessToast: true }).then(onSaved).catch(() => undefined);
          },
        },
      });
      await onSaved();
    } catch {
      setSaving(false);
    }
  };

  const input =
    "h-10 w-full rounded-lg border border-border bg-background px-3 text-sm focus:outline-none focus:ring-2 focus:ring-primary/30";

  return (
    <Modal isOpen onClose={saving ? () => {} : onClose} title={r ? "Edit period" : "Add period"} size="md">
      <form onSubmit={submit} className="space-y-4">
        <p className="-mt-2 text-sm text-muted-foreground">{title}</p>

        <div className="grid gap-3 sm:grid-cols-3">
          <label className="block text-sm font-medium">
            <span className="mb-1.5 block">Day</span>
            <select value={day} onChange={(e) => setDay(Number(e.target.value) as DayOfWeek)} className={input}>
              {DAYS.map((d) => (
                <option key={d.value} value={d.value}>
                  {d.label}
                </option>
              ))}
            </select>
          </label>
          <label className="block text-sm font-medium">
            <span className="mb-1.5 block">Start</span>
            <input type="time" value={start} onChange={(e) => setStart(e.target.value)} className={input} />
          </label>
          <label className="block text-sm font-medium">
            <span className="mb-1.5 block">End</span>
            <input type="time" value={end} onChange={(e) => setEnd(e.target.value)} className={input} />
          </label>
        </div>
        <div className="-mt-2 flex flex-wrap items-center gap-1.5 text-xs">
          <span className={validTime ? "text-muted-foreground" : "text-red-600"}>{duration(start, end)}</span>
          <span className="text-muted-foreground">· Period times:</span>
          {slots.map((s) => (
            <button
              key={slotKey(s)}
              type="button"
              onClick={() => {
                setStart(s.start);
                setEnd(s.end);
              }}
              className={`rounded-full border px-2 py-0.5 ${
                s.start === start && s.end === end ? "border-[#1a1d70] bg-[#1a1d70] text-white" : "border-border hover:bg-muted"
              }`}
            >
              {s.start}
            </button>
          ))}
        </div>

        <label className="block text-sm font-medium">
          <span className="mb-1.5 block">
            Subject <span className="text-red-500">*</span>
          </span>
          <select value={subjectId} onChange={(e) => setSubjectId(e.target.value)} className={input}>
            <option value="">Select subject</option>
            {subjects.map((s) => {
              const n = all.filter((x) => x.subject_id === Number(s.id)).length;
              return (
                <option key={s.id} value={s.id}>
                  {s.name} {n ? `· ${n}/wk` : "· not scheduled"}
                </option>
              );
            })}
          </select>
        </label>

        <label className="block text-sm font-medium">
          <span className="mb-1.5 block">Teacher</span>
          <select value={teacherId} onChange={(e) => setTeacherId(e.target.value)} className={input}>
            <option value="">No teacher yet</option>
            {currentTeacherMissing && (
              <option value={String(r!.teacher_id)}>{r!.teacher_name ?? "Former teacher"} (no longer active)</option>
            )}
            {groups.map((g) => (
              <optgroup key={g.label} label={g.label}>
                {g.list.map((t) => {
                  const clash = busy.get(t.id);
                  return (
                    <option key={t.id} value={t.id} disabled={Boolean(clash) && String(t.id) !== teacherId}>
                      {t.name}
                      {t.employee_code ? ` (${t.employee_code})` : ""}
                      {clash ? ` — busy: ${clash.class_name}-${clash.section_name}` : ""}
                    </option>
                  );
                })}
              </optgroup>
            ))}
          </select>
          {currentTeacherMissing && String(r!.teacher_id) === teacherId && (
            <span className="mt-1 flex items-center gap-1 text-xs text-amber-700">
              <UserX className="h-3.5 w-3.5" /> This teacher is no longer active. Pick someone else.
            </span>
          )}
        </label>

        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block text-sm font-medium">
            <span className="mb-1.5 block">Room</span>
            <input value={room} onChange={(e) => setRoom(e.target.value)} maxLength={50} placeholder="e.g. 204" className={input} />
          </label>
          <label className="block text-sm font-medium">
            <span className="mb-1.5 block">Remarks</span>
            <input value={remarks} onChange={(e) => setRemarks(e.target.value)} maxLength={500} placeholder="Optional" className={input} />
          </label>
        </div>
        {roomClash && (
          <p className="flex items-center gap-1 text-xs text-amber-700">
            <AlertTriangle className="h-3.5 w-3.5" /> Room {roomClash.room_number} is also used by {roomClash.class_name}-{roomClash.section_name} (
            {roomClash.subject_name}) at this time.
          </p>
        )}

        {(error || blockReason) && subjectId && (
          <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error || blockReason}</p>
        )}

        <div className="flex items-center justify-between gap-3 border-t border-border pt-4">
          <div>
            {r &&
              (confirmDelete ? (
                <span className="flex items-center gap-2 text-sm">
                  <span className="text-muted-foreground">Remove this period?</span>
                  <button type="button" onClick={remove} disabled={saving} className="font-semibold text-red-600 hover:underline">
                    Yes, remove
                  </button>
                  <button type="button" onClick={() => setConfirmDelete(false)} className="text-muted-foreground hover:underline">
                    No
                  </button>
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmDelete(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-sm font-medium text-red-600 hover:bg-red-50"
                >
                  <Trash2 className="h-4 w-4" /> Remove
                </button>
              ))}
          </div>
          <div className="flex gap-3">
            <button
              type="button"
              onClick={onClose}
              disabled={saving}
              className="rounded-lg border border-border px-4 py-2 text-sm font-medium hover:bg-muted disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving || Boolean(blockReason)}
              title={blockReason || undefined}
              className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:opacity-90 disabled:opacity-50"
            >
              {saving && <LoaderCircle className="h-4 w-4 animate-spin" />}
              {r ? "Save" : "Add period"}
            </button>
          </div>
        </div>
      </form>
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
/* Add / change a period time                                          */
/* ------------------------------------------------------------------ */

function SlotModal({
  initial,
  title,
  affected,
  onClose,
  onSave,
}: {
  initial: Slot | null;
  title: string;
  affected: number;
  onClose: () => void;
  onSave: (start: string, end: string) => Promise<void>;
}) {
  const [start, setStart] = useState(initial?.start ?? "");
  const [end, setEnd] = useState(initial?.end ?? "");
  const valid = Boolean(start && end && minutes(end) > minutes(start));
  const unchanged = Boolean(initial && initial.start === start && initial.end === end);
  const input =
    "h-10 w-full rounded-lg border border-border bg-background px-3 text-sm focus:outline-none focus:ring-2 focus:ring-primary/30";

  return (
    <Modal isOpen onClose={onClose} title={initial ? "Change period time" : "Add period time"} size="sm">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (valid && !unchanged) void onSave(start, end);
        }}
        className="space-y-4"
      >
        <div className="grid grid-cols-2 gap-3">
          <label className="block text-sm font-medium">
            <span className="mb-1.5 block">Start</span>
            <input type="time" value={start} onChange={(e) => setStart(e.target.value)} className={input} autoFocus />
          </label>
          <label className="block text-sm font-medium">
            <span className="mb-1.5 block">End</span>
            <input type="time" value={end} onChange={(e) => setEnd(e.target.value)} className={input} />
          </label>
        </div>
        <p className={`text-xs ${start && end && !valid ? "text-red-600" : "text-muted-foreground"}`}>
          {start && end ? duration(start, end) : ""}
        </p>
        <p className="flex gap-1.5 text-xs text-muted-foreground">
          <Clock3 className="h-3.5 w-3.5 shrink-0" />
          {initial
            ? `Moves ${plural(affected, "period")} of ${title} in this row to the new time. Other classes are not changed.`
            : "Adds an empty row. It is kept once a period is added to it."}
        </p>
        <div className="flex justify-end gap-3 border-t border-border pt-4">
          <button type="button" onClick={onClose} className="rounded-lg border border-border px-4 py-2 text-sm font-medium hover:bg-muted">
            Cancel
          </button>
          <button
            type="submit"
            disabled={!valid || unchanged}
            className="rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:opacity-90 disabled:opacity-50"
          >
            {initial ? "Move periods" : "Add row"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
