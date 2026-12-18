import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useLocation, useSearchParams } from "react-router-dom";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  BookOpen,
  CalendarClock,
  ClipboardList,
  Layers,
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
import { SubjectExamAssignModal } from "@/components/SubjectExamAssignModal";
import { ListingSkeleton } from "@/components/tables/ListingSkeleton";
import { useAppSelector } from "../../redux/hooks";

/* ------------------------------------------------------------------ */
/* Types and helpers                                                   */
/* ------------------------------------------------------------------ */

type SubjectRow = {
  id: number;
  class_section_id: number;
  subject_type_id: number | null;
  subject_type_title: string | null;
  name: string;
  description: string | null;
  display_order: number | null;
  deleted_at?: string | null;
  class_id: number | null;
  class_name: string | null;
  section_id: number | null;
  section_name: string | null;
  stream_name: string | null;
  exam_assign_count: number;
  marks_count: number;
  routine_count: number;
};

type ClassSectionOption = {
  id: number;
  class_id: number;
  class_name: string;
  section_name: string;
  section_stream: string | null;
  teacher_name: string | null;
};

type SubjectType = { id: number; title: string };

type StatusFilter = "all" | "trash";

const LOAD_LIMIT = 500;

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
const normalize = (value: string) => value.trim().replace(/\s+/g, " ").toLowerCase();

const sectionLabel = (cs: { class_name: string | null; section_name: string | null; section_stream?: string | null; stream_name?: string | null }) => {
  const stream = cs.section_stream ?? cs.stream_name;
  return `${cs.class_name ?? "?"} · ${cs.section_name ?? "?"}${stream && stream.toLowerCase() !== (cs.section_name ?? "").toLowerCase() ? ` (${stream})` : ""}`;
};

const usageText = (s: SubjectRow) =>
  [
    s.exam_assign_count ? plural(s.exam_assign_count, "exam assignment") : "",
    s.marks_count ? `${s.marks_count} mark ${s.marks_count === 1 ? "entry" : "entries"}` : "",
    s.routine_count ? plural(s.routine_count, "timetable period") : "",
  ]
    .filter(Boolean)
    .join(", ");

const isUsed = (s: SubjectRow) => s.exam_assign_count + s.marks_count + s.routine_count > 0;

const TYPE_STYLES = ["bg-[#eef0fd] text-[#1a1d70]", "bg-amber-50 text-amber-800", "bg-emerald-50 text-emerald-700", "bg-violet-50 text-violet-700"];

/* ------------------------------------------------------------------ */
/* Page                                                                */
/* ------------------------------------------------------------------ */

export default function Subjects() {
  const location = useLocation();
  const portalBase = location.pathname.replace(/\/subjects\/?$/, "");
  const role = useAppSelector((state) => state.auth.user?.role);
  const isAdmin = role === "admin";
  const sessionName = useAppSelector(
    (state) => (state as { academicYear?: { selectedAcademicYear?: { name?: string } | null } }).academicYear?.selectedAcademicYear?.name,
  );

  const [subjects, setSubjects] = useState<SubjectRow[]>([]);
  const [trash, setTrash] = useState<SubjectRow[]>([]);
  const [total, setTotal] = useState(0);
  const [classSections, setClassSections] = useState<ClassSectionOption[]>([]);
  const [subjectTypes, setSubjectTypes] = useState<SubjectType[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [moving, setMoving] = useState(false);

  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [search, setSearch] = useState("");
  // "View subjects" on Subject Types links here with ?type=<id>: show that type across all classes.
  const [searchParams, setSearchParams] = useSearchParams();
  const typeFromUrl = searchParams.get("type") ?? "";
  const [classFilter, setClassFilter] = useState(() =>
    typeFromUrl ? "" : sessionStorage.getItem("selectedSubjectClassId") ?? "",
  );
  const [typeFilter, setTypeFilterState] = useState(typeFromUrl);
  const setTypeFilter = (value: string) => {
    setTypeFilterState(value);
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (value) next.set("type", value);
        else next.delete("type");
        return next;
      },
      { replace: true },
    );
  };

  useEffect(() => {
    if (typeFromUrl !== typeFilter) setTypeFilterState(typeFromUrl);
    // Only react to the URL changing (e.g. back/forward or a new link).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [typeFromUrl]);

    const [formState, setFormState] = useState<{ item: SubjectRow | null; classSectionId?: number } | null>(null);
  /** Subject just added/edited: scroll to it and highlight it for a moment. */
  const [focusTarget, setFocusTarget] = useState<{ classSectionId: number; subjectId: number | null; name: string } | null>(null);
  const [highlightId, setHighlightId] = useState<number | null>(null);
  const [assignItem, setAssignItem] = useState<SubjectRow | null>(null);
  const [deleteItem, setDeleteItem] = useState<SubjectRow | null>(null);
  const [restoreItem, setRestoreItem] = useState<SubjectRow | null>(null);
  const [permanentDeleteItem, setPermanentDeleteItem] = useState<SubjectRow | null>(null);

  /** quiet: refresh in place (no skeleton), so the page keeps its scroll position. */
  const load = useCallback(async (quiet = false) => {
    if (!quiet) setIsLoading(true);
    try {
      const [live, trashed, relations, types] = await Promise.all([
        api.get("/subjects/get-subjects", { params: { status: "all", page: 1, limit: LOAD_LIMIT } }),
        api.get("/subjects/get-subjects", { params: { status: "trash", page: 1, limit: LOAD_LIMIT } }),
        api.get("/class-section/get-class-section-relations", { params: { status: "all" } }),
        api.get("/subject-type/get-subject-types", { params: { status: "active" } }).catch(() => null),
      ]);
      setSubjects(live.data?.data?.subjects ?? []);
      setTotal(Number(live.data?.data?.total ?? 0));
      setTrash(trashed.data?.data?.subjects ?? []);

      const rel = Array.isArray(relations.data?.data) ? relations.data.data : [];
      setClassSections(
        rel
          .filter((r: { deleted_at?: string | null }) => !r.deleted_at)
          .map((r: Record<string, unknown>) => ({
            id: Number(r.id),
            class_id: Number(r.class_id),
            class_name: String(r.class_name ?? ""),
            section_name: String(r.section_name ?? ""),
            section_stream: (r.section_stream as string | null) ?? null,
            teacher_name: (r.teacher_name as string | null) || null,
          })),
      );

      const typeData = types?.data?.data;
      const typeList = Array.isArray(typeData) ? typeData : Array.isArray(typeData?.subjectTypes) ? typeData.subjectTypes : [];
      setSubjectTypes(typeList.map((t: SubjectType) => ({ id: Number(t.id), title: t.title })));
    } catch (error) {
      console.error("Failed to load subjects:", error);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const classOptions = useMemo(
    () => Array.from(new Map(classSections.map((cs) => [cs.class_id, cs.class_name])).entries()).map(([id, name]) => ({ id, name })),
    [classSections],
  );

  const typeIndex = useMemo(() => new Map(subjectTypes.map((t, i) => [t.id, i])), [subjectTypes]);

  const matches = useCallback(
    (s: SubjectRow) => {
      if (classFilter && String(s.class_id) !== classFilter) return false;
      if (typeFilter === "none" && s.subject_type_id) return false;
      if (typeFilter && typeFilter !== "none" && String(s.subject_type_id) !== typeFilter) return false;
      const keyword = search.trim().toLowerCase();
      if (!keyword) return true;
      return [s.name, s.subject_type_title, s.class_name, s.section_name, s.stream_name, s.description].some((v) =>
        (v ?? "").toLowerCase().includes(keyword),
      );
    },
    [classFilter, typeFilter, search],
  );

  // Every class-section of the session, with its subjects in order.
  const groups = useMemo(() => {
    const bySection = new Map<number, SubjectRow[]>();
    for (const s of subjects) bySection.set(s.class_section_id, [...(bySection.get(s.class_section_id) ?? []), s]);
    const filtering = Boolean(search.trim() || typeFilter);
    return classSections
      .filter((cs) => !classFilter || String(cs.class_id) === classFilter)
      .map((cs) => {
        const all = bySection.get(cs.id) ?? [];
        return { cs, all, shown: all.filter(matches) };
      })
      .filter((g) => g.shown.length > 0 || !filtering);
  }, [subjects, classSections, classFilter, search, typeFilter, matches]);

    const visibleTrash = useMemo(() => trash.filter(matches), [trash, matches]);

  // Bring the saved subject into view once the reloaded list has rendered it.
  useEffect(() => {
    if (!focusTarget || isLoading) return;
    const subject =
      subjects.find((x) => focusTarget.subjectId !== null && x.id === focusTarget.subjectId) ??
      subjects.find((x) => x.class_section_id === focusTarget.classSectionId && x.name.toLowerCase() === focusTarget.name.toLowerCase());
    const frame = requestAnimationFrame(() => {
      const el =
        (subject && document.querySelector(`[data-subject-id="${subject.id}"]`)) ||
        document.querySelector(`[data-section-id="${focusTarget.classSectionId}"]`);
      el?.scrollIntoView({ behavior: "smooth", block: "center" });
      if (subject) setHighlightId(subject.id);
      setFocusTarget(null);
    });
    return () => cancelAnimationFrame(frame);
  }, [focusTarget, isLoading, subjects, groups]);

  useEffect(() => {
    if (highlightId === null) return;
    const timer = window.setTimeout(() => setHighlightId(null), 2500);
    return () => window.clearTimeout(timer);
  }, [highlightId]);

  const totals = useMemo(() => {
    const withSubjects = new Set(subjects.map((s) => s.class_section_id));
    return {
      subjects: subjects.length,
      sections: classSections.length,
      empty: classSections.filter((cs) => !withSubjects.has(cs.id)).length,
      notAssigned: subjects.filter((s) => s.exam_assign_count === 0).length,
    };
  }, [subjects, classSections]);

  const statusTabs: StatusTabOption<StatusFilter>[] = [
    { value: "all", label: "Subjects", count: subjects.length },
    { value: "trash", label: "Trash", count: trash.length },
  ];

  const move = async (subject: SubjectRow, direction: "up" | "down") => {
    setMoving(true);
    try {
      await api.post(`/subjects/move-subject/${subject.id}`, { direction }, { skipSuccessToast: true });
      await load(true);
    } catch {
      // API client shows the reason.
    } finally {
      setMoving(false);
    }
  };

  const runAndReload = async (work: () => Promise<unknown>, close: () => void) => {
    try {
      await work();
      await load(true);
    } catch {
      // API client shows the reason.
    } finally {
      close();
    }
  };

  const showingCount = statusFilter === "trash" ? visibleTrash.length : groups.reduce((sum, g) => sum + g.shown.length, 0);

  return (
    <div>
      <Breadcrumb items={[{ label: "Subjects" }]} />

      <PageHeader
        title="Subjects"
        description={`Subjects taught in each class & section${sessionName ? ` for session ${sessionName}` : " this session"}.`}
        action={
          isAdmin ? (
            <button
              type="button"
              onClick={() => setFormState({ item: null })}
              className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-opacity hover:opacity-90"
            >
              <Plus className="h-4 w-4" />
              Add Subject
            </button>
          ) : undefined
        }
      />

      {!isLoading && (
        <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
          <SummaryTile icon={<BookOpen className="h-5 w-5" />} label="Subjects this session" value={totals.subjects} tone="bg-[#eef0fd] text-[#1a1d70]" />
          <SummaryTile icon={<Layers className="h-5 w-5" />} label="Class & sections" value={totals.sections} tone="bg-violet-50 text-violet-700" />
          <SummaryTile
            icon={<AlertTriangle className="h-5 w-5" />}
            label="Sections without subjects"
            value={totals.empty}
            tone={totals.empty ? "bg-amber-50 text-amber-700" : "bg-slate-100 text-slate-600"}
          />
          <SummaryTile
            icon={<UserCheck className="h-5 w-5" />}
            label="Subjects with no exam teacher"
            value={totals.notAssigned}
            tone={totals.notAssigned ? "bg-amber-50 text-amber-700" : "bg-emerald-50 text-emerald-700"}
          />
        </div>
      )}

      {total > LOAD_LIMIT && (
        <p className="mb-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-800">
          Showing the first {LOAD_LIMIT} of {total} subjects. Pick a class to narrow the list.
        </p>
      )}

      <div className="overflow-hidden rounded-xl border border-border bg-card">
        <div className="flex flex-col gap-3 border-b border-border p-4 xl:flex-row xl:items-center xl:gap-4">
          <div className="relative w-full xl:max-w-xs">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <input
              type="search"
              placeholder="Search subject, class, section or type..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="h-9 w-full rounded-lg bg-muted pl-9 pr-4 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/30"
            />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={classFilter}
              onChange={(e) => {
                setClassFilter(e.target.value);
                sessionStorage.setItem("selectedSubjectClassId", e.target.value);
              }}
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
            <select
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value)}
              aria-label="Filter by subject type"
              className="h-9 rounded-lg border border-border bg-background px-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/30"
            >
              <option value="">All types</option>
              {subjectTypes.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.title}
                </option>
              ))}
              <option value="none">No type</option>
            </select>
          </div>
          <StatusTabs options={statusTabs} value={statusFilter} onChange={setStatusFilter} disabled={isLoading} className="xl:ml-auto" />
        </div>

        {isLoading ? (
          <div className="px-6">
            <ListingSkeleton columns={5} rows={8} />
          </div>
        ) : statusFilter === "trash" ? (
          visibleTrash.length === 0 ? (
            <EmptyState text={search || classFilter || typeFilter ? "No trashed subjects match the filters." : "Trash is empty."} />
          ) : (
            <ul className="divide-y divide-border">
              {visibleTrash.map((s) => (
                <li key={s.id} className="flex flex-wrap items-center gap-3 px-5 py-3">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-foreground">{s.name}</p>
                    <p className="text-xs text-muted-foreground">{s.class_name ? sectionLabel(s) : "Class & section removed"}</p>
                  </div>
                  {isAdmin && (
                    <div className="flex items-center gap-0.5">
                      <IconButton title="Restore" onClick={() => setRestoreItem(s)} className="enabled:hover:text-emerald-600">
                        <RotateCcw className="h-4 w-4" />
                      </IconButton>
                      <IconButton
                        title="Delete permanently"
                        onClick={() => setPermanentDeleteItem(s)}
                        className="enabled:hover:bg-red-50 enabled:hover:text-red-600"
                      >
                        <Trash2 className="h-4 w-4" />
                      </IconButton>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )
        ) : groups.length === 0 ? (
          <EmptyState
            text={search || typeFilter ? "No subjects match the filters." : "No class & sections in this session yet. Set them up on the Classes page first."}
          />
        ) : (
          <div className="divide-y divide-border">
            {groups.map(({ cs, all, shown }) => (
                            <section key={cs.id} data-section-id={cs.id} className="scroll-mt-24">
                <header className="flex flex-wrap items-center gap-2 bg-muted/40 px-5 py-2.5">
                  <h3 className="text-sm font-semibold text-foreground">{sectionLabel(cs)}</h3>
                  <span className="text-xs text-muted-foreground">
                    {plural(all.length, "subject")}
                    {cs.teacher_name ? ` · Class teacher: ${cs.teacher_name}` : ""}
                  </span>
                  {isAdmin && (
                    <button
                      type="button"
                      onClick={() => setFormState({ item: null, classSectionId: cs.id })}
                      className="ml-auto inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-primary hover:bg-primary/10"
                    >
                      <Plus className="h-3.5 w-3.5" /> Add subject here
                    </button>
                  )}
                </header>

                {all.length === 0 ? (
                  <p className="flex items-center gap-2 px-5 py-3 text-xs text-amber-700">
                    <AlertTriangle className="h-3.5 w-3.5" /> No subjects yet.
                  </p>
                ) : (
                  <ul className="divide-y divide-border/60">
                    {shown.map((s) => {
                      const index = all.findIndex((x) => x.id === s.id);
                      const used = isUsed(s);
                      const canReorder = isAdmin && !search.trim() && !typeFilter && !moving;
                      return (
                                                <li
                          key={s.id}
                          data-subject-id={s.id}
                          className={`flex flex-col gap-2 px-5 py-2.5 transition-colors duration-700 md:flex-row md:items-center md:gap-4 ${
                            highlightId === s.id ? "bg-emerald-50 ring-2 ring-inset ring-emerald-300" : "hover:bg-muted/30"
                          }`}
                        >
                          <div className="flex min-w-0 items-center gap-3 md:w-72">
                            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-muted text-xs font-semibold text-muted-foreground">
                              {index + 1}
                            </span>
                            <div className="min-w-0">
                              <p className="truncate text-sm font-semibold text-foreground">{s.name}</p>
                              {s.description && <p className="truncate text-xs text-muted-foreground">{s.description}</p>}
                            </div>
                          </div>

                          <div className="md:w-44">
                            {s.subject_type_title ? (
                              <span
                                className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                                  TYPE_STYLES[(typeIndex.get(Number(s.subject_type_id)) ?? 0) % TYPE_STYLES.length]
                                }`}
                              >
                                {s.subject_type_title}
                              </span>
                            ) : (
                              <span className="text-xs text-muted-foreground">No type</span>
                            )}
                          </div>

                          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-3 text-xs text-muted-foreground">
                            <span
                              className={`inline-flex items-center gap-1 ${s.exam_assign_count ? "" : "text-amber-700"}`}
                              title="Teachers assigned to enter marks for this subject"
                            >
                              <UserCheck className="h-3.5 w-3.5" />
                              {s.exam_assign_count ? plural(s.exam_assign_count, "exam assignment") : "No exam teacher"}
                            </span>
                            <span className="inline-flex items-center gap-1" title="Marks entered">
                              <ClipboardList className="h-3.5 w-3.5" />
                              {s.marks_count} marks
                            </span>
                            <span className="inline-flex items-center gap-1" title="Periods per week in the timetable">
                              <CalendarClock className="h-3.5 w-3.5" />
                              {plural(s.routine_count, "period")}
                            </span>
                          </div>

                          {isAdmin && (
                            <div className="flex shrink-0 items-center gap-0.5">
                              <IconButton title="Move up" onClick={() => move(s, "up")} disabled={!canReorder || index === 0}>
                                <ArrowUp className="h-4 w-4" />
                              </IconButton>
                              <IconButton title="Move down" onClick={() => move(s, "down")} disabled={!canReorder || index === all.length - 1}>
                                <ArrowDown className="h-4 w-4" />
                              </IconButton>
                              <IconButton title="Assign exam teacher" onClick={() => setAssignItem(s)}>
                                <UserCheck className="h-4 w-4" />
                              </IconButton>
                              <IconButton title="Edit" onClick={() => setFormState({ item: s })}>
                                <Pencil className="h-4 w-4" />
                              </IconButton>
                              <IconButton
                                title={used ? `Has ${usageText(s)}. Remove those first.` : "Move to trash"}
                                onClick={() => setDeleteItem(s)}
                                disabled={used}
                                className="enabled:hover:bg-red-50 enabled:hover:text-red-600"
                              >
                                <Trash2 className="h-4 w-4" />
                              </IconButton>
                            </div>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>
            ))}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border px-6 py-3 text-sm text-muted-foreground">
          <span>
            Showing {showingCount} of {statusFilter === "trash" ? trash.length : subjects.length} subjects
          </span>
          {isAdmin && statusFilter === "all" && (
            <span className="text-xs">
              Arrows set the order subjects appear in marksheets and lists. Exam teachers are managed on{" "}
              <Link to={`${portalBase}/exam-assign`} className="text-primary hover:underline">
                Exam Assign
              </Link>
              .
            </span>
          )}
        </div>
      </div>

      {formState && (
        <SubjectFormModal
          item={formState.item}
          presetClassSectionId={formState.classSectionId}
          classSections={classSections}
          subjectTypes={subjectTypes}
          subjects={subjects}
          onClose={() => setFormState(null)}
                    onSaved={async (saved) => {
            setFormState(null);
            // Make sure the saved subject isn't hidden by the current tab or filters.
            setStatusFilter("all");
            const cs = classSections.find((x) => x.id === saved.class_section_id);
            if (classFilter && cs && String(cs.class_id) !== classFilter) setClassFilter(String(cs.class_id));
            const typeOk = !typeFilter || (typeFilter === "none" ? !saved.subject_type_id : String(saved.subject_type_id) === typeFilter);
            if (!typeOk) setTypeFilter("");
            if (search.trim() && !saved.name.toLowerCase().includes(search.trim().toLowerCase())) setSearch("");
            await load(true);
            setFocusTarget({ classSectionId: saved.class_section_id, subjectId: saved.id, name: saved.name });
          }}
        />
      )}

      <SubjectExamAssignModal
        isOpen={Boolean(assignItem)}
        subject={assignItem}
        classId={assignItem?.class_id ?? null}
        onClose={() => setAssignItem(null)}
        onSuccess={() => {
          setAssignItem(null);
          void load(true);
        }}
      />

      <ConfirmModal
        isOpen={!!deleteItem}
        onClose={() => setDeleteItem(null)}
        onConfirm={() => runAndReload(() => api.delete(`/subjects/delete-subject/${deleteItem!.id}`), () => setDeleteItem(null))}
        title="Move subject to trash"
        description={`Move "${deleteItem?.name ?? ""}" (${deleteItem ? sectionLabel(deleteItem) : ""}) to the trash? You can restore it later.`}
        confirmLabel="Move to Trash"
      />

      <ConfirmModal
        isOpen={!!restoreItem}
        onClose={() => setRestoreItem(null)}
        onConfirm={() => runAndReload(() => api.post(`/subjects/restore-subject/${restoreItem!.id}`), () => setRestoreItem(null))}
        title="Restore subject"
        description={`Restore "${restoreItem?.name ?? ""}" to ${restoreItem ? sectionLabel(restoreItem) : "its class"}?`}
        confirmLabel="Restore"
      />

      <ConfirmModal
        isOpen={!!permanentDeleteItem}
        onClose={() => setPermanentDeleteItem(null)}
        onConfirm={() =>
          runAndReload(() => api.delete(`/subjects/permanent-delete-subject/${permanentDeleteItem!.id}`), () => setPermanentDeleteItem(null))
        }
        title="Delete subject permanently"
        description={`Permanently delete "${permanentDeleteItem?.name ?? ""}"? This cannot be undone.`}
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
        <BookOpen className="h-6 w-6 text-muted-foreground" />
      </div>
      <p className="text-sm text-muted-foreground">{text}</p>
    </div>
  );
}

function SubjectFormModal({
  item,
  presetClassSectionId,
  classSections,
  subjectTypes,
  subjects,
  onClose,
  onSaved,
}: {
  item: SubjectRow | null;
  presetClassSectionId?: number;
  classSections: ClassSectionOption[];
  subjectTypes: SubjectType[];
  subjects: SubjectRow[];
  onClose: () => void;
    onSaved: (saved: { id: number | null; class_section_id: number; name: string; subject_type_id: number | null }) => Promise<void>;
}) {
  const isEdit = Boolean(item);
  const [classSectionId, setClassSectionId] = useState(String(item?.class_section_id ?? presetClassSectionId ?? ""));
  const [name, setName] = useState(item?.name ?? "");
  const [typeId, setTypeId] = useState(item?.subject_type_id ? String(item.subject_type_id) : "");
  const [description, setDescription] = useState(item?.description ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const locked = Boolean(item && isUsed(item));

  // Classes grouped for the select.
  const grouped = useMemo(() => {
    const map = new Map<string, ClassSectionOption[]>();
    for (const cs of classSections) map.set(cs.class_name, [...(map.get(cs.class_name) ?? []), cs]);
    return [...map.entries()];
  }, [classSections]);

  const selectedClassSection = classSections.find((cs) => String(cs.id) === classSectionId);
  const siblings = useMemo(
    () => subjects.filter((s) => String(s.class_section_id) === classSectionId && s.id !== item?.id),
    [subjects, classSectionId, item],
  );
  const duplicate = useMemo(() => {
    const value = normalize(name);
    return value ? siblings.find((s) => normalize(s.name) === value) ?? null : null;
  }, [name, siblings]);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    const cleanName = name.trim().replace(/\s+/g, " ");
    if (!classSectionId) return setError("Choose a class & section.");
    if (!cleanName) return setError("Subject name is required.");
    if (duplicate) return setError(`${selectedClassSection ? sectionLabel(selectedClassSection) : "This class"} already has "${duplicate.name}".`);

    setError("");
    setSaving(true);
    const payload = {
      class_section_id: Number(classSectionId),
      name: cleanName,
      subject_type_id: typeId ? Number(typeId) : null,
      description: description.trim() || null,
    };
    try {
            let savedId: number | null = item?.id ?? null;
      if (isEdit && item) {
        await api.post(`/subjects/update-subject/${item.id}`, payload);
      } else {
        const res = await api.post("/subjects/add-subject", payload);
        savedId = Number(res.data?.data?.id) || null;
      }
      await onSaved({ id: savedId, class_section_id: payload.class_section_id, name: payload.name, subject_type_id: payload.subject_type_id });
    } catch {
      // API client shows the reason; keep the form open.
    } finally {
      setSaving(false);
    }
  };

  const inputClass =
    "h-10 w-full rounded-lg border border-border bg-background px-3 text-sm focus:outline-none focus:ring-2 focus:ring-primary/30 disabled:cursor-not-allowed disabled:opacity-60";

  return (
    <Modal isOpen onClose={saving ? () => {} : onClose} title={isEdit ? `Edit ${item?.name}` : "Add Subject"}>
      <form onSubmit={handleSubmit} className="space-y-4">
        <label className="block">
          <span className="mb-1.5 block text-sm font-medium text-foreground">
            Class &amp; section <span className="text-red-500">*</span>
          </span>
          <select
            value={classSectionId}
            onChange={(e) => {
              setClassSectionId(e.target.value);
              setError("");
            }}
            disabled={locked}
            className={inputClass}
          >
            <option value="">Choose class &amp; section</option>
            {grouped.map(([className, list]) => (
              <optgroup key={className} label={className}>
                {list.map((cs) => (
                  <option key={cs.id} value={cs.id}>
                    {sectionLabel(cs)}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
          {locked && item && (
            <span className="mt-1 block text-xs text-muted-foreground">
              Locked: this subject already has {usageText(item)}.
            </span>
          )}
        </label>

        <label className="block">
          <span className="mb-1.5 block text-sm font-medium text-foreground">
            Subject name <span className="text-red-500">*</span>
          </span>
          <input
            autoFocus
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              setError("");
            }}
            maxLength={100}
            placeholder="e.g. Mathematics"
            className={inputClass}
          />
        </label>

        {duplicate && (
          <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800" role="status">
            <p className="mb-1.5 flex items-center gap-1.5 font-semibold">
              <AlertTriangle className="h-3.5 w-3.5" />
              "{duplicate.name}" already exists in {selectedClassSection ? sectionLabel(selectedClassSection) : "this class"}
            </p>
            <p>
              Type: {duplicate.subject_type_title ?? "none"} · {usageText(duplicate) || "not used yet"}
            </p>
          </div>
        )}

        {selectedClassSection && siblings.length > 0 && !duplicate && (
          <p className="text-xs text-muted-foreground">
            Already in {sectionLabel(selectedClassSection)}: {siblings.map((s) => s.name).join(", ")}
          </p>
        )}

        <label className="block">
          <span className="mb-1.5 block text-sm font-medium text-foreground">Subject type</span>
          <select value={typeId} onChange={(e) => setTypeId(e.target.value)} className={inputClass}>
            <option value="">No type</option>
            {subjectTypes.map((t) => (
              <option key={t.id} value={t.id}>
                {t.title}
              </option>
            ))}
          </select>
        </label>

        <label className="block">
          <span className="mb-1.5 block text-sm font-medium text-foreground">Description</span>
          <textarea
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            maxLength={500}
            rows={2}
            placeholder="Optional"
            className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/30"
          />
        </label>

        {error && <p className="text-sm text-red-600">{error}</p>}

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
            disabled={saving || Boolean(duplicate)}
            className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:opacity-90 disabled:opacity-50"
          >
            {saving && <LoaderCircle className="h-4 w-4 animate-spin" />}
            {isEdit ? "Save Changes" : "Add Subject"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
