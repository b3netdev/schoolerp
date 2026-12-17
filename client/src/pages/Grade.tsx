import { FormEvent, useEffect, useMemo, useState } from "react";

import {
  AlertTriangle,
  Award,
  CheckCircle2,
  Copy,
  Info,
  Loader2,
  Pencil,
  Plus,
  RotateCcw,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";

import api from "@/lib/api";

/* ------------------------------------------------------------------ */
/* Types                                                               */
/* ------------------------------------------------------------------ */

interface ClassItem {
  id: number;
  class_name: string;
}

interface Grade {
  id: number;
  grade: string;
  class_id: number;
  class_name?: string;
  range_from: number | null;
  range_to: number | null;
  remarks: string | null;
  description: string | null;
  deleted_at: string | null;
}

interface GradeDraft {
  key: string;
  grade: string;
  range_from: string;
  range_to: string;
  remarks: string;
  description: string;
}

type DraftField = keyof Omit<GradeDraft, "key">;

type ConfirmAction =
  | { kind: "trash"; item: Grade }
  | { kind: "forever"; item: Grade };

/* ------------------------------------------------------------------ */
/* Constants & helpers                                                 */
/* ------------------------------------------------------------------ */

const GRADE_NAME_MAX = 10;

const createGradeDraft = (
  values: Partial<Omit<GradeDraft, "key">> = {},
): GradeDraft => ({
  key: crypto.randomUUID(),
  grade: "",
  range_from: "",
  range_to: "",
  remarks: "",
  description: "",
  ...values,
});

const TEMPLATES: {
  id: string;
  label: string;
  hint: string;
  rows: [string, number, number, string][];
}[] = [
  {
    id: "standard",
    label: "A+ to F",
    hint: "8 grades",
    rows: [
      ["A+", 90, 100, "Outstanding"],
      ["A", 80, 89, "Excellent"],
      ["B+", 70, 79, "Very good"],
      ["B", 60, 69, "Good"],
      ["C+", 50, 59, "Above average"],
      ["C", 40, 49, "Average"],
      ["D", 33, 39, "Pass"],
      ["F", 0, 32, "Fail"],
    ],
  },
  {
    id: "five",
    label: "A to E",
    hint: "5 grades",
    rows: [
      ["A", 80, 100, "Excellent"],
      ["B", 60, 79, "Good"],
      ["C", 40, 59, "Average"],
      ["D", 33, 39, "Pass"],
      ["E", 0, 32, "Fail"],
    ],
  },
  {
    id: "passfail",
    label: "Pass / Fail",
    hint: "2 grades",
    rows: [
      ["P", 33, 100, "Pass"],
      ["F", 0, 32, "Fail"],
    ],
  },
];

/** Badge / bar colours, assigned from the highest grade down. */
const GRADE_COLORS = [
  { badge: "bg-emerald-100 text-emerald-800 ring-emerald-200", bar: "bg-emerald-500" },
  { badge: "bg-teal-100 text-teal-800 ring-teal-200", bar: "bg-teal-500" },
  { badge: "bg-sky-100 text-sky-800 ring-sky-200", bar: "bg-sky-500" },
  { badge: "bg-indigo-100 text-indigo-800 ring-indigo-200", bar: "bg-indigo-500" },
  { badge: "bg-violet-100 text-violet-800 ring-violet-200", bar: "bg-violet-500" },
  { badge: "bg-amber-100 text-amber-800 ring-amber-200", bar: "bg-amber-500" },
  { badge: "bg-orange-100 text-orange-800 ring-orange-200", bar: "bg-orange-500" },
  { badge: "bg-rose-100 text-rose-800 ring-rose-200", bar: "bg-rose-500" },
];

const colorFor = (index: number) =>
  GRADE_COLORS[Math.min(index, GRADE_COLORS.length - 1)];

const formatRange = (from: number | null, to: number | null) => {
  if (from === null && to === null) return "No range set";
  if (from === null) return `Up to ${to}`;
  if (to === null) return `${from} and above`;
  return `${from} – ${to}`;
};

const parseWhole = (value: string): number | null | "invalid" => {
  if (value.trim() === "") return null;
  const n = Number(value);
  return Number.isInteger(n) && n >= 0 ? n : "invalid";
};

type Band = { label: string; from: number; to: number };

const rangesOverlap = (a: Band, b: Band) => a.from <= b.to && b.from <= a.to;

/** Gaps between bands (whole marks), within 0..top. */
const findGaps = (bands: Band[], top: number) => {
  const sorted = [...bands].sort((a, b) => a.from - b.from);
  const gaps: { from: number; to: number }[] = [];
  let cursor = 0;
  for (const band of sorted) {
    if (band.from > cursor) gaps.push({ from: cursor, to: band.from - 1 });
    cursor = Math.max(cursor, band.to + 1);
  }
  if (cursor <= top) gaps.push({ from: cursor, to: top });
  return gaps;
};

const inputClass = (hasError?: boolean) =>
  `h-10 w-full rounded-lg border bg-white px-3 text-sm text-slate-800 outline-none transition placeholder:text-slate-400 focus:ring-4 ${
    hasError
      ? "border-rose-300 focus:border-rose-400 focus:ring-rose-100"
      : "border-slate-300 focus:border-indigo-500 focus:ring-indigo-100"
  }`;

/* ------------------------------------------------------------------ */
/* Component                                                           */
/* ------------------------------------------------------------------ */

export default function GradeManagement() {
  const [classes, setClasses] = useState<ClassItem[]>([]);
  const [classesLoading, setClassesLoading] = useState(true);
  const [grades, setGrades] = useState<Grade[]>([]);
  const [classId, setClassId] = useState("");
  const [status, setStatus] = useState<"active" | "trash">("active");
  const [isLoading, setIsLoading] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  // Add modal
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [draftClassId, setDraftClassId] = useState("");
  const [drafts, setDrafts] = useState<GradeDraft[]>([]);
  const [targetExisting, setTargetExisting] = useState<Grade[]>([]);
  const [copyLoading, setCopyLoading] = useState(false);
  const [showAddErrors, setShowAddErrors] = useState(false);

  // Edit / confirm
  const [editItem, setEditItem] = useState<Grade | null>(null);
  const [showEditErrors, setShowEditErrors] = useState(false);
  const [confirm, setConfirm] = useState<ConfirmAction | null>(null);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [busyId, setBusyId] = useState<number | null>(null);

  const selectedClass = classes.find((c) => String(c.id) === classId);
  const draftClass = classes.find((c) => String(c.id) === draftClassId);

  /* ----------------------------- Loading ----------------------------- */

  const fetchGrades = async (forClassId: string, forStatus: "active" | "trash") => {
    const response = await api.get("/grade/get-grades", {
      params: { class_id: Number(forClassId), status: forStatus },
    });
    return (Array.isArray(response.data?.data) ? response.data.data : []) as Grade[];
  };

  useEffect(() => {
    const loadClasses = async () => {
      try {
        const response = await api.get("/class/get-classes", {
          params: { status: "active" },
        });
        const list: ClassItem[] = Array.isArray(response.data?.data) ? response.data.data : [];
        setClasses(list);
        // Open the first class straight away so there's something to see.
        setClassId((current) => current || (list[0] ? String(list[0].id) : ""));
      } catch {
        setClasses([]);
      } finally {
        setClassesLoading(false);
      }
    };
    void loadClasses();
  }, []);

  useEffect(() => {
    if (!classId) {
      setGrades([]);
      return;
    }
    let cancelled = false;
    setIsLoading(true);
    fetchGrades(classId, status)
      .then((list) => !cancelled && setGrades(list))
      .catch(() => !cancelled && setGrades([]))
      .finally(() => !cancelled && setIsLoading(false));
    return () => {
      cancelled = true;
    };
  }, [classId, status, reloadKey]);

  // Existing grades of the class we're adding to (for overlap / duplicate checks).
  useEffect(() => {
    if (!isAddOpen || !draftClassId) {
      setTargetExisting([]);
      return;
    }
    if (draftClassId === classId && status === "active") {
      setTargetExisting(grades);
      return;
    }
    let cancelled = false;
    fetchGrades(draftClassId, "active")
      .then((list) => !cancelled && setTargetExisting(list))
      .catch(() => !cancelled && setTargetExisting([]));
    return () => {
      cancelled = true;
    };
  }, [isAddOpen, draftClassId, classId, status, grades]);

  // Esc closes whichever dialog is open.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || isSubmitting) return;
      if (confirm) setConfirm(null);
      else if (editItem) setEditItem(null);
      else if (isAddOpen) setIsAddOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [confirm, editItem, isAddOpen, isSubmitting]);

  /* ------------------------------ Scale ------------------------------ */

  const scale = useMemo(() => {
    const bands: (Band & { index: number })[] = grades
      .map((g, index) => ({ label: g.grade, from: g.range_from ?? NaN, to: g.range_to ?? NaN, index }))
      .filter((b) => Number.isFinite(b.from) && Number.isFinite(b.to));
    const top = Math.max(100, ...bands.map((b) => b.to));
    const overlaps: string[] = [];
    for (let i = 0; i < bands.length; i++) {
      for (let j = i + 1; j < bands.length; j++) {
        if (rangesOverlap(bands[i], bands[j])) {
          overlaps.push(
            `${bands[i].label} (${bands[i].from}–${bands[i].to}) and ${bands[j].label} (${bands[j].from}–${bands[j].to})`,
          );
        }
      }
    }
    const gaps = bands.length ? findGaps(bands, top) : [];
    const missingRange = grades.filter((g) => g.range_from === null || g.range_to === null).map((g) => g.grade);
    return { bands, top, overlaps, gaps, missingRange };
  }, [grades]);

  /* ---------------------------- Add modal ---------------------------- */

  const openAddModal = (preset?: GradeDraft[]) => {
    setDraftClassId(classId);
    setDrafts(preset ?? [createGradeDraft()]);
    setShowAddErrors(false);
    setIsAddOpen(true);
  };

  const applyTemplate = (templateId: string) => {
    const template = TEMPLATES.find((t) => t.id === templateId);
    if (!template) return;
    setDrafts(
      template.rows.map(([grade, from, to, remarks]) =>
        createGradeDraft({ grade, range_from: String(from), range_to: String(to), remarks }),
      ),
    );
    setShowAddErrors(false);
  };

  const copyFromClass = async (sourceId: string) => {
    if (!sourceId) return;
    setCopyLoading(true);
    try {
      const source = await fetchGrades(sourceId, "active");
      setDrafts(
        source.length
          ? source.map((g) =>
              createGradeDraft({
                grade: g.grade,
                range_from: g.range_from === null ? "" : String(g.range_from),
                range_to: g.range_to === null ? "" : String(g.range_to),
                remarks: g.remarks ?? "",
                description: g.description ?? "",
              }),
            )
          : [createGradeDraft()],
      );
      setShowAddErrors(false);
    } catch {
      // API client already shows the error.
    } finally {
      setCopyLoading(false);
    }
  };

  const updateDraft = (key: string, field: DraftField, value: string) => {
    setDrafts((current) => current.map((item) => (item.key === key ? { ...item, [field]: value } : item)));
  };

  /** Per-row error messages for the add form. */
  const draftErrors = useMemo(() => {
    const errors: Record<string, string[]> = {};
    const push = (key: string, message: string) => {
      (errors[key] ??= []).push(message);
    };
    const existingNames = new Set(targetExisting.map((g) => g.grade.trim().toLowerCase()));
    const seen = new Map<string, string>();
    const bands: (Band & { key?: string })[] = targetExisting
      .filter((g) => g.range_from !== null && g.range_to !== null)
      .map((g) => ({ label: `existing ${g.grade}`, from: g.range_from as number, to: g.range_to as number }));

    for (const d of drafts) {
      const name = d.grade.trim();
      const lower = name.toLowerCase();
      if (!name) push(d.key, "Enter a grade name.");
      else if (name.length > GRADE_NAME_MAX) push(d.key, `Grade name can be at most ${GRADE_NAME_MAX} characters.`);
      else if (existingNames.has(lower)) push(d.key, `${name} already exists in this class.`);
      else if (seen.has(lower)) push(d.key, `${name} is listed twice.`);
      if (name) seen.set(lower, d.key);

      const from = parseWhole(d.range_from);
      const to = parseWhole(d.range_to);
      if (from === "invalid" || to === "invalid") {
        push(d.key, "Marks must be whole numbers, 0 or more.");
        continue;
      }
      if (from !== null && to !== null) {
        if (from > to) {
          push(d.key, "“From” can't be higher than “To”.");
          continue;
        }
        const mine = { label: name || "this row", from, to };
        const clash = bands.find((b) => rangesOverlap(b, mine));
        if (clash) push(d.key, `Marks overlap with ${clash.label} (${clash.from}–${clash.to}).`);
        bands.push({ ...mine, key: d.key });
      }
    }
    return errors;
  }, [drafts, targetExisting]);

  const addHasErrors = !draftClassId || Object.keys(draftErrors).length > 0;

  const submitBulkGrades = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setShowAddErrors(true);
    if (addHasErrors) return;

    try {
      setIsSubmitting(true);
      await api.post("/grade/add-grades-bulk", {
        class_id: Number(draftClassId),
        grades: drafts.map((item) => ({
          grade: item.grade.trim(),
          range_from: item.range_from.trim() ? Number(item.range_from) : null,
          range_to: item.range_to.trim() ? Number(item.range_to) : null,
          remarks: item.remarks.trim() || null,
          description: item.description.trim() || null,
        })),
      });
      setIsAddOpen(false);
      setClassId(draftClassId);
      setStatus("active");
      setReloadKey((k) => k + 1);
    } catch {
      // API client already shows the error.
    } finally {
      setIsSubmitting(false);
    }
  };

  /* ---------------------------- Edit modal --------------------------- */

  const editErrors = useMemo(() => {
    if (!editItem) return [];
    const errors: string[] = [];
    const name = editItem.grade.trim();
    if (!name) errors.push("Enter a grade name.");
    else if (name.length > GRADE_NAME_MAX) errors.push(`Grade name can be at most ${GRADE_NAME_MAX} characters.`);
    const others = grades.filter((g) => g.id !== editItem.id);
    if (name && others.some((g) => g.grade.trim().toLowerCase() === name.toLowerCase())) {
      errors.push(`${name} already exists in this class.`);
    }
    const { range_from: from, range_to: to } = editItem;
    if (from !== null && to !== null) {
      if (from > to) errors.push("“From” can't be higher than “To”.");
      else {
        const clash = others.find(
          (g) => g.range_from !== null && g.range_to !== null && rangesOverlap({ label: "", from, to }, { label: "", from: g.range_from, to: g.range_to }),
        );
        if (clash) errors.push(`Marks overlap with ${clash.grade} (${clash.range_from}–${clash.range_to}).`);
      }
    }
    return errors;
  }, [editItem, grades]);

  const setEditNumber = (field: "range_from" | "range_to", value: string) => {
    if (!editItem) return;
    const parsed = parseWhole(value);
    setEditItem({ ...editItem, [field]: parsed === "invalid" ? editItem[field] : parsed });
  };

  const submitEdit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!editItem) return;
    setShowEditErrors(true);
    if (editErrors.length) return;

    try {
      setIsSubmitting(true);
      await api.patch(`/grade/update-grade/${editItem.id}`, {
        grade: editItem.grade.trim(),
        class_id: editItem.class_id,
        range_from: editItem.range_from,
        range_to: editItem.range_to,
        remarks: editItem.remarks?.trim() || null,
        description: editItem.description?.trim() || null,
      });
      setEditItem(null);
      setReloadKey((k) => k + 1);
    } catch {
      // API client already shows the error.
    } finally {
      setIsSubmitting(false);
    }
  };

  /* --------------------------- Row actions --------------------------- */

  const runConfirm = async () => {
    if (!confirm) return;
    const { kind, item } = confirm;
    try {
      setIsSubmitting(true);
      await api.delete(kind === "trash" ? `/grade/delete-grade/${item.id}` : `/grade/hard-delete-grade/${item.id}`);
      setConfirm(null);
      setReloadKey((k) => k + 1);
    } catch {
      // API client already shows the error.
    } finally {
      setIsSubmitting(false);
    }
  };

  const restoreGrade = async (id: number) => {
    try {
      setBusyId(id);
      await api.patch(`/grade/restore-grade/${id}`);
      setReloadKey((k) => k + 1);
    } catch {
      // API client already shows the error.
    } finally {
      setBusyId(null);
    }
  };

  /* ------------------------------ Render ----------------------------- */

  const otherClasses = classes.filter((c) => String(c.id) !== classId);

  return (
    <div className="mx-auto w-full max-w-7xl space-y-5">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Grades</h1>
          <p className="mt-1 text-sm text-slate-500">
            Set the mark range for each grade, class by class.
          </p>
        </div>
        <button
          type="button"
          onClick={() => openAddModal()}
          disabled={!classes.length}
          className="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 text-sm font-semibold text-white shadow-sm shadow-indigo-600/30 transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Plus className="size-4" />
          Add grades
        </button>
      </div>

      {/* Class picker */}
      <div className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200/70">
        <p className="mb-2.5 text-xs font-semibold uppercase tracking-wider text-slate-400">Class</p>
        {classesLoading ? (
          <div className="flex gap-2">
            {Array.from({ length: 6 }).map((_, i) => (
              <span key={i} className="h-9 w-20 animate-pulse rounded-full bg-slate-100" />
            ))}
          </div>
        ) : classes.length === 0 ? (
          <p className="text-sm text-slate-500">No active classes yet. Add a class first, then set its grades.</p>
        ) : (
          <div className="flex flex-wrap gap-2" role="tablist" aria-label="Choose a class">
            {classes.map((item) => {
              const active = String(item.id) === classId;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setClassId(String(item.id))}
                  className={`h-9 rounded-full px-4 text-sm font-semibold transition ${
                    active
                      ? "bg-indigo-600 text-white shadow-sm shadow-indigo-600/30"
                      : "bg-slate-100 text-slate-600 hover:bg-indigo-50 hover:text-indigo-700"
                  }`}
                >
                  {item.class_name}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Grades card */}
      {classId && (
        <div className="overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-slate-200/70">
          <div className="flex flex-col gap-3 border-b border-slate-100 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                {selectedClass ? `Class ${selectedClass.class_name}` : "Grades"}
              </h2>
              <p className="text-xs text-slate-500">
                {status === "active"
                  ? isLoading
                    ? "Loading…"
                    : `${grades.length} grade${grades.length === 1 ? "" : "s"}`
                  : "Deleted grades can be restored or removed for good."}
              </p>
            </div>
            <div className="inline-flex rounded-xl bg-slate-100 p-1">
              {(["active", "trash"] as const).map((item) => (
                <button
                  key={item}
                  type="button"
                  onClick={() => setStatus(item)}
                  className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition ${
                    status === item ? "bg-white text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-700"
                  }`}
                >
                  {item === "active" ? "Active" : "Trash"}
                </button>
              ))}
            </div>
          </div>

          {/* Scale bar */}
          {status === "active" && !isLoading && scale.bands.length > 0 && (
            <div className="border-b border-slate-100 px-5 py-4">
              <div className="mb-2 flex items-center justify-between text-[11px] font-medium text-slate-400">
                <span>0 marks</span>
                <span>Grade scale</span>
                <span>{scale.top} marks</span>
              </div>
              <div className="relative h-7 w-full overflow-hidden rounded-lg bg-slate-100">
                {scale.bands.map((band) => (
                  <div
                    key={`${band.label}-${band.index}`}
                    title={`${band.label}: ${band.from}–${band.to}`}
                    className={`absolute inset-y-0 flex items-center justify-center border-x border-white/70 text-[11px] font-bold text-white ${colorFor(band.index).bar}`}
                    style={{
                      left: `${(band.from / (scale.top + 1)) * 100}%`,
                      width: `${((band.to - band.from + 1) / (scale.top + 1)) * 100}%`,
                    }}
                  >
                    <span className="truncate px-1">{band.label}</span>
                  </div>
                ))}
              </div>

              {scale.overlaps.length === 0 && scale.gaps.length === 0 && scale.missingRange.length === 0 ? (
                <p className="mt-2.5 inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700">
                  <CheckCircle2 className="size-3.5" /> Every mark from 0 to {scale.top} has exactly one grade.
                </p>
              ) : (
                <ul className="mt-2.5 space-y-1 text-xs">
                  {scale.overlaps.map((text) => (
                    <li key={text} className="flex items-start gap-1.5 text-rose-700">
                      <AlertTriangle className="mt-0.5 size-3.5 shrink-0" /> Overlap: {text}. Edit one so they don't share marks.
                    </li>
                  ))}
                  {scale.gaps.map((gap) => (
                    <li key={`${gap.from}-${gap.to}`} className="flex items-start gap-1.5 text-amber-700">
                      <Info className="mt-0.5 size-3.5 shrink-0" />
                      {gap.from === gap.to ? `Mark ${gap.from} has` : `Marks ${gap.from}–${gap.to} have`} no grade.
                    </li>
                  ))}
                  {scale.missingRange.length > 0 && (
                    <li className="flex items-start gap-1.5 text-amber-700">
                      <Info className="mt-0.5 size-3.5 shrink-0" />
                      No mark range set for {scale.missingRange.join(", ")}.
                    </li>
                  )}
                </ul>
              )}
            </div>
          )}

          {/* List */}
          {isLoading ? (
            <div className="divide-y divide-slate-100">
              {Array.from({ length: 4 }).map((_, i) => (
                <div key={i} className="flex items-center gap-4 px-5 py-4">
                  <span className="h-9 w-12 animate-pulse rounded-lg bg-slate-100" />
                  <span className="h-3 w-24 animate-pulse rounded bg-slate-100" />
                  <span className="h-3 flex-1 animate-pulse rounded bg-slate-100" />
                </div>
              ))}
            </div>
          ) : grades.length === 0 ? (
            status === "trash" ? (
              <div className="px-5 py-14 text-center">
                <Trash2 className="mx-auto size-8 text-slate-300" />
                <p className="mt-2 text-sm font-medium text-slate-600">Trash is empty</p>
                <p className="text-xs text-slate-400">Deleted grades for this class will show up here.</p>
              </div>
            ) : (
              <div className="px-5 py-12 text-center">
                <span className="mx-auto flex size-12 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-600">
                  <Award className="size-6" />
                </span>
                <p className="mt-3 text-sm font-semibold text-slate-800">
                  No grades for {selectedClass ? `Class ${selectedClass.class_name}` : "this class"} yet
                </p>
                <p className="mt-1 text-xs text-slate-500">Start from a ready-made scale, copy another class, or add your own.</p>
                <div className="mt-5 flex flex-wrap justify-center gap-2">
                  {TEMPLATES.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => {
                        openAddModal();
                        applyTemplate(t.id);
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs font-semibold text-indigo-700 transition hover:bg-indigo-100"
                    >
                      <Sparkles className="size-3.5" /> Use {t.label}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => openAddModal()}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-600 transition hover:bg-slate-50"
                  >
                    <Plus className="size-3.5" /> Add manually
                  </button>
                </div>
              </div>
            )
          ) : (
            <div className="overflow-x-auto">
              <table className="min-w-full text-left text-sm">
                <thead className="bg-slate-50/80 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  <tr>
                    <th className="px-5 py-3">Grade</th>
                    <th className="px-5 py-3">Marks</th>
                    <th className="px-5 py-3">Remarks</th>
                    <th className="px-5 py-3">Description</th>
                    <th className="px-5 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {grades.map((item, index) => {
                    const color = colorFor(index);
                    const hasRange = item.range_from !== null && item.range_to !== null;
                    return (
                      <tr key={item.id} className="transition hover:bg-slate-50/70">
                        <td className="px-5 py-3">
                          <span className={`inline-flex min-w-11 items-center justify-center rounded-lg px-2.5 py-1.5 text-sm font-bold ring-1 ${status === "trash" ? "bg-slate-100 text-slate-500 ring-slate-200" : color.badge}`}>
                            {item.grade}
                          </span>
                        </td>
                        <td className="px-5 py-3">
                          <p className={`font-semibold tabular-nums ${hasRange ? "text-slate-800" : "text-slate-400"}`}>
                            {formatRange(item.range_from, item.range_to)}
                          </p>
                          {hasRange && status === "active" && (
                            <div className="mt-1.5 h-1.5 w-32 overflow-hidden rounded-full bg-slate-100">
                              <div
                                className={`h-full rounded-full ${color.bar}`}
                                style={{
                                  marginLeft: `${((item.range_from as number) / (scale.top + 1)) * 100}%`,
                                  width: `${(((item.range_to as number) - (item.range_from as number) + 1) / (scale.top + 1)) * 100}%`,
                                }}
                              />
                            </div>
                          )}
                        </td>
                        <td className="px-5 py-3 text-slate-600">{item.remarks || <span className="text-slate-300">—</span>}</td>
                        <td className="max-w-xs px-5 py-3 text-slate-500">
                          <span className="line-clamp-2">{item.description || <span className="text-slate-300">—</span>}</span>
                        </td>
                        <td className="px-5 py-3">
                          <div className="flex justify-end gap-1.5">
                            {status === "active" ? (
                              <>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setShowEditErrors(false);
                                    setEditItem(item);
                                  }}
                                  className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-slate-600 ring-1 ring-slate-200 transition hover:bg-indigo-50 hover:text-indigo-700 hover:ring-indigo-200"
                                >
                                  <Pencil className="size-3.5" /> Edit
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirm({ kind: "trash", item })}
                                  aria-label={`Delete grade ${item.grade}`}
                                  title="Move to trash"
                                  className="inline-flex size-8 items-center justify-center rounded-lg text-slate-400 ring-1 ring-slate-200 transition hover:bg-rose-50 hover:text-rose-600 hover:ring-rose-200"
                                >
                                  <Trash2 className="size-3.5" />
                                </button>
                              </>
                            ) : (
                              <>
                                <button
                                  type="button"
                                  disabled={busyId === item.id}
                                  onClick={() => restoreGrade(item.id)}
                                  className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 px-2.5 py-1.5 text-xs font-semibold text-emerald-700 ring-1 ring-emerald-200 transition hover:bg-emerald-100 disabled:opacity-60"
                                >
                                  {busyId === item.id ? <Loader2 className="size-3.5 animate-spin" /> : <RotateCcw className="size-3.5" />}
                                  Restore
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirm({ kind: "forever", item })}
                                  className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-rose-600 ring-1 ring-rose-200 transition hover:bg-rose-50"
                                >
                                  <Trash2 className="size-3.5" /> Delete forever
                                </button>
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
          )}
        </div>
      )}

      {/* ============================ Add modal ============================ */}
      {isAddOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-[2px]"
          onMouseDown={(e) => e.target === e.currentTarget && !isSubmitting && setIsAddOpen(false)}
        >
          <form
            onSubmit={submitBulkGrades}
            role="dialog"
            aria-modal="true"
            aria-labelledby="add-grades-title"
            className="flex max-h-[calc(100vh-2rem)] w-full max-w-5xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl"
          >
            <div className="flex items-start justify-between gap-4 border-b border-slate-100 px-6 py-4">
              <div>
                <h2 id="add-grades-title" className="text-lg font-bold text-slate-900">
                  Add grades{draftClass ? ` to Class ${draftClass.class_name}` : ""}
                </h2>
                <p className="mt-0.5 text-sm text-slate-500">Add one row per grade. Marks are whole numbers.</p>
              </div>
              <button
                type="button"
                aria-label="Close"
                onClick={() => setIsAddOpen(false)}
                className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="size-5" />
              </button>
            </div>

            <div className="overflow-y-auto px-6 py-5">
              <div className="grid gap-4 md:grid-cols-[minmax(0,240px)_1fr]">
                <div>
                  <label htmlFor="draft-class" className="mb-1.5 block text-sm font-semibold text-slate-700">
                    Class <span className="text-rose-500">*</span>
                  </label>
                  <select
                    id="draft-class"
                    value={draftClassId}
                    onChange={(event) => setDraftClassId(event.target.value)}
                    className={inputClass(showAddErrors && !draftClassId)}
                  >
                    <option value="">Select class</option>
                    {classes.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.class_name}
                      </option>
                    ))}
                  </select>
                  {showAddErrors && !draftClassId && <p className="mt-1 text-xs text-rose-600">Choose a class.</p>}
                  {targetExisting.length > 0 && (
                    <p className="mt-1.5 text-xs text-slate-500">
                      Already has: {targetExisting.map((g) => g.grade).join(", ")}
                    </p>
                  )}
                </div>

                <div className="rounded-xl bg-slate-50 p-3">
                  <p className="mb-2 text-xs font-semibold text-slate-600">Quick start (replaces the rows below)</p>
                  <div className="flex flex-wrap items-center gap-2">
                    {TEMPLATES.map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => applyTemplate(t.id)}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-white px-3 py-1.5 text-xs font-semibold text-indigo-700 ring-1 ring-indigo-200 transition hover:bg-indigo-50"
                      >
                        <Sparkles className="size-3.5" />
                        {t.label}
                        <span className="font-normal text-slate-400">· {t.hint}</span>
                      </button>
                    ))}
                    {otherClasses.length > 0 && (
                      <label className="inline-flex items-center gap-1.5 rounded-lg bg-white px-2 py-1 text-xs font-semibold text-slate-600 ring-1 ring-slate-200">
                        {copyLoading ? <Loader2 className="size-3.5 animate-spin" /> : <Copy className="size-3.5" />}
                        <select
                          value=""
                          onChange={(e) => void copyFromClass(e.target.value)}
                          className="cursor-pointer bg-transparent py-0.5 pr-1 outline-none"
                          aria-label="Copy grades from another class"
                        >
                          <option value="">Copy from class…</option>
                          {classes
                            .filter((c) => String(c.id) !== draftClassId)
                            .map((c) => (
                              <option key={c.id} value={c.id}>
                                {c.class_name}
                              </option>
                            ))}
                        </select>
                      </label>
                    )}
                  </div>
                </div>
              </div>

              {/* Rows */}
              <div className="mt-5">
                <div className="hidden grid-cols-[110px_90px_90px_1fr_1.3fr_36px] gap-2 px-1 pb-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400 md:grid">
                  <span>Grade *</span>
                  <span>From</span>
                  <span>To</span>
                  <span>Remarks</span>
                  <span>Description</span>
                  <span />
                </div>

                <div className="space-y-2">
                  {drafts.map((item, index) => {
                    const rowErrors = showAddErrors ? draftErrors[item.key] : undefined;
                    return (
                      <div
                        key={item.key}
                        className={`rounded-xl border p-2 transition ${rowErrors ? "border-rose-200 bg-rose-50/40" : "border-slate-200 bg-white"}`}
                      >
                        <div className="grid grid-cols-2 gap-2 md:grid-cols-[110px_90px_90px_1fr_1.3fr_36px] md:items-center">
                          <input
                            value={item.grade}
                            maxLength={GRADE_NAME_MAX}
                            onChange={(e) => updateDraft(item.key, "grade", e.target.value)}
                            placeholder="e.g. A+"
                            aria-label={`Grade ${index + 1} name`}
                            className={`${inputClass(!!rowErrors && !item.grade.trim())} col-span-2 font-semibold md:col-span-1`}
                            autoFocus={index === drafts.length - 1 && drafts.length > 1 && !item.grade}
                          />
                          <input
                            type="number"
                            min={0}
                            step={1}
                            inputMode="numeric"
                            value={item.range_from}
                            onChange={(e) => updateDraft(item.key, "range_from", e.target.value)}
                            placeholder="From"
                            aria-label={`Grade ${index + 1} from marks`}
                            className={inputClass()}
                          />
                          <input
                            type="number"
                            min={0}
                            step={1}
                            inputMode="numeric"
                            value={item.range_to}
                            onChange={(e) => updateDraft(item.key, "range_to", e.target.value)}
                            placeholder="To"
                            aria-label={`Grade ${index + 1} to marks`}
                            className={inputClass()}
                          />
                          <input
                            value={item.remarks}
                            onChange={(e) => updateDraft(item.key, "remarks", e.target.value)}
                            placeholder="e.g. Excellent"
                            aria-label={`Grade ${index + 1} remarks`}
                            className={`${inputClass()} col-span-2 md:col-span-1`}
                          />
                          <input
                            value={item.description}
                            onChange={(e) => updateDraft(item.key, "description", e.target.value)}
                            placeholder="Optional note"
                            aria-label={`Grade ${index + 1} description`}
                            className={`${inputClass()} col-span-2 md:col-span-1`}
                          />
                          <button
                            type="button"
                            disabled={drafts.length === 1}
                            onClick={() => setDrafts((current) => current.filter((g) => g.key !== item.key))}
                            aria-label={`Remove grade row ${index + 1}`}
                            title="Remove row"
                            className="col-span-2 inline-flex h-9 items-center justify-center rounded-lg text-slate-400 transition hover:bg-rose-50 hover:text-rose-600 disabled:pointer-events-none disabled:opacity-30 md:col-span-1"
                          >
                            <Trash2 className="size-4" />
                          </button>
                        </div>
                        {rowErrors && (
                          <ul className="mt-1.5 space-y-0.5 px-1">
                            {rowErrors.map((msg) => (
                              <li key={msg} className="text-xs text-rose-600">
                                {msg}
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    );
                  })}
                </div>

                <button
                  type="button"
                  onClick={() => setDrafts((current) => [...current, createGradeDraft()])}
                  className="mt-3 inline-flex items-center gap-2 rounded-lg border border-dashed border-indigo-300 px-4 py-2 text-sm font-semibold text-indigo-700 transition hover:bg-indigo-50"
                >
                  <Plus className="size-4" />
                  Add another grade
                </button>
              </div>
            </div>

            <div className="flex items-center justify-between gap-3 border-t border-slate-100 bg-slate-50/60 px-6 py-4">
              <p className="text-xs text-slate-500">
                {drafts.length} grade{drafts.length === 1 ? "" : "s"} to add
                {showAddErrors && addHasErrors && <span className="ml-2 font-semibold text-rose-600">Fix the highlighted rows to continue.</span>}
              </p>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setIsAddOpen(false)}
                  className="rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-indigo-700 disabled:opacity-60"
                >
                  {isSubmitting && <Loader2 className="size-4 animate-spin" />}
                  Save {drafts.length} grade{drafts.length === 1 ? "" : "s"}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* ============================ Edit modal =========================== */}
      {editItem && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-[2px]"
          onMouseDown={(e) => e.target === e.currentTarget && !isSubmitting && setEditItem(null)}
        >
          <form
            onSubmit={submitEdit}
            role="dialog"
            aria-modal="true"
            aria-labelledby="edit-grade-title"
            className="w-full max-w-lg rounded-2xl bg-white shadow-2xl"
          >
            <div className="flex items-start justify-between border-b border-slate-100 px-6 py-4">
              <div>
                <h2 id="edit-grade-title" className="text-lg font-bold text-slate-900">
                  Edit grade
                </h2>
                {selectedClass && <p className="text-sm text-slate-500">Class {selectedClass.class_name}</p>}
              </div>
              <button
                type="button"
                aria-label="Close"
                onClick={() => setEditItem(null)}
                className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="size-5" />
              </button>
            </div>

            <div className="grid gap-4 px-6 py-5 sm:grid-cols-2">
              <div>
                <label htmlFor="edit-grade" className="mb-1.5 block text-sm font-semibold text-slate-700">
                  Grade <span className="text-rose-500">*</span>
                </label>
                <input
                  id="edit-grade"
                  value={editItem.grade}
                  maxLength={GRADE_NAME_MAX}
                  onChange={(e) => setEditItem({ ...editItem, grade: e.target.value })}
                  className={`${inputClass(showEditErrors && !editItem.grade.trim())} font-semibold`}
                  autoFocus
                />
              </div>
              <div>
                <label htmlFor="edit-remarks" className="mb-1.5 block text-sm font-semibold text-slate-700">
                  Remarks
                </label>
                <input
                  id="edit-remarks"
                  value={editItem.remarks ?? ""}
                  onChange={(e) => setEditItem({ ...editItem, remarks: e.target.value })}
                  placeholder="e.g. Excellent"
                  className={inputClass()}
                />
              </div>
              <div>
                <label htmlFor="edit-from" className="mb-1.5 block text-sm font-semibold text-slate-700">
                  Marks from
                </label>
                <input
                  id="edit-from"
                  type="number"
                  min={0}
                  step={1}
                  inputMode="numeric"
                  value={editItem.range_from ?? ""}
                  onChange={(e) => setEditNumber("range_from", e.target.value)}
                  className={inputClass()}
                />
              </div>
              <div>
                <label htmlFor="edit-to" className="mb-1.5 block text-sm font-semibold text-slate-700">
                  Marks to
                </label>
                <input
                  id="edit-to"
                  type="number"
                  min={0}
                  step={1}
                  inputMode="numeric"
                  value={editItem.range_to ?? ""}
                  onChange={(e) => setEditNumber("range_to", e.target.value)}
                  className={inputClass()}
                />
              </div>
              <div className="sm:col-span-2">
                <label htmlFor="edit-description" className="mb-1.5 block text-sm font-semibold text-slate-700">
                  Description
                </label>
                <textarea
                  id="edit-description"
                  value={editItem.description ?? ""}
                  onChange={(e) => setEditItem({ ...editItem, description: e.target.value })}
                  placeholder="Optional note"
                  className="min-h-20 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none transition focus:border-indigo-500 focus:ring-4 focus:ring-indigo-100"
                />
              </div>

              {showEditErrors && editErrors.length > 0 && (
                <ul className="space-y-0.5 rounded-lg bg-rose-50 px-3 py-2 sm:col-span-2">
                  {editErrors.map((msg) => (
                    <li key={msg} className="text-xs text-rose-700">
                      {msg}
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="flex justify-end gap-2 border-t border-slate-100 bg-slate-50/60 px-6 py-4">
              <button
                type="button"
                onClick={() => setEditItem(null)}
                className="rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSubmitting}
                className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-indigo-700 disabled:opacity-60"
              >
                {isSubmitting && <Loader2 className="size-4 animate-spin" />}
                Save changes
              </button>
            </div>
          </form>
        </div>
      )}

      {/* =========================== Confirm modal ========================= */}
      {confirm && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-[2px]"
          onMouseDown={(e) => e.target === e.currentTarget && !isSubmitting && setConfirm(null)}
        >
          <div role="alertdialog" aria-modal="true" aria-labelledby="confirm-title" className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-2xl">
            <span className={`flex size-11 items-center justify-center rounded-full ${confirm.kind === "forever" ? "bg-rose-100 text-rose-600" : "bg-amber-100 text-amber-600"}`}>
              {confirm.kind === "forever" ? <AlertTriangle className="size-5" /> : <Trash2 className="size-5" />}
            </span>
            <h2 id="confirm-title" className="mt-4 text-lg font-bold text-slate-900">
              {confirm.kind === "forever" ? `Delete ${confirm.item.grade} forever?` : `Move ${confirm.item.grade} to trash?`}
            </h2>
            <p className="mt-1 text-sm text-slate-500">
              {confirm.kind === "forever"
                ? "This can't be undone."
                : "You can restore it from the Trash tab at any time."}
            </p>
            <div className="mt-6 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirm(null)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-50"
                autoFocus
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isSubmitting}
                onClick={runConfirm}
                className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold text-white transition disabled:opacity-60 ${
                  confirm.kind === "forever" ? "bg-rose-600 hover:bg-rose-700" : "bg-amber-600 hover:bg-amber-700"
                }`}
              >
                {isSubmitting && <Loader2 className="size-4 animate-spin" />}
                {confirm.kind === "forever" ? "Delete forever" : "Move to trash"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
