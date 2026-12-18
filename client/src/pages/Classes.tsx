import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
    BookOpen,
  Check,
  ChevronDown,

  Eye,
  GraduationCap,
  Layers,
  LoaderCircle,
  Lock,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  UserRound,
  Users,
  X,
} from "lucide-react";
import { toast } from "sonner";
import api from "@/lib/api";
import { Modal } from "@/components/common/Modal";
import { ConfirmModal } from "@/components/common/ConfirmModal";
import { Breadcrumb } from "@/components/common/Breadcrumb";
import { PageHeader } from "@/components/common/PageHeader";
import { StatusTabs, StatusTabOption } from "@/components/common/StatusTabs";
import { ListingSkeleton } from "@/components/tables/ListingSkeleton";
import useClass from "@/hooks/useClass";
import { useAppSelector } from "../../redux/hooks";

/* ------------------------------------------------------------------ */
/* Types                                                               */
/* ------------------------------------------------------------------ */

type ClassSection = {
  relation_id: number;
  id: number;
  name: string;
  stream: string | null;
  teacher_id: number | null;
  teacher_name: string | null;
  student_count: number;
  subject_count: number;
};

type ClassItem = {
  id: number;
  class_name: string;
  status: "active" | "inactive";
  description: string | null;
  display_order: number | null;
  sections: ClassSection[];
};

type MasterSection = { id: number; name: string; stream_id: number | string | null; status?: string };

type Stream = { id: number; name: string };

type NewSection = { name: string; stream_id: number | null };

const streamsOf = (item: ClassItem) => [...new Set(item.sections.map((s) => s.stream).filter((s): s is string => Boolean(s)))];

type StatusFilter = "all" | "active" | "inactive" | "trash";

const studentsIn = (item: ClassItem) => item.sections.reduce((sum, s) => sum + (s.student_count ?? 0), 0);
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
const sectionInUse = (s: ClassSection) => s.student_count > 0 || s.subject_count > 0;

/* ------------------------------------------------------------------ */
/* Page                                                                */
/* ------------------------------------------------------------------ */

const Classes = () => {
  const { addclass, updateclass, deleteclass, restoreclass, hardDeleteclass, getClasses } = useClass();
  const location = useLocation();
  const classSectionPage = location.pathname.replace(/\/classes\/?$/, "/class-section-relation");

  const sessionName = useAppSelector(
    (state) => (state as { academicYear?: { selectedAcademicYear?: { name?: string } | null } }).academicYear?.selectedAcademicYear?.name,
  );

  const [classes, setClasses] = useState<ClassItem[]>([]);
  const [trash, setTrash] = useState<ClassItem[]>([]);
  const [masterSections, setMasterSections] = useState<MasterSection[]>([]);
  const [streams, setStreams] = useState<Stream[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [reordering, setReordering] = useState(false);

  const [formItem, setFormItem] = useState<ClassItem | "new" | null>(null);
  const [viewItem, setViewItem] = useState<ClassItem | null>(null);
  const [deleteItem, setDeleteItem] = useState<ClassItem | null>(null);
  const [restoreItem, setRestoreItem] = useState<ClassItem | null>(null);
  const [permanentDeleteItem, setPermanentDeleteItem] = useState<ClassItem | null>(null);

  // Which classes use each section this session (for the "already exists" details in the form).
  const sectionUsage = useMemo(() => {
    const map = new Map<number, string[]>();
    for (const c of classes) {
      for (const s of c.sections) map.set(s.id, [...(map.get(s.id) ?? []), c.class_name]);
    }
    return map;
  }, [classes]);

  const load = useCallback(async () => {
    setIsLoading(true);
    try {
      const [live, trashed, sections, streamList] = await Promise.all([
        api.get("/class/overview", { params: { status: "all" } }),
        api.get("/class/overview", { params: { status: "trash" } }),
        api.get("/section/get-sections", { params: { status: "active" } }),
        api.get("/stream/get-streams", { params: { status: "active" } }).catch(() => null),
      ]);
      setStreams(Array.isArray(streamList?.data?.data) ? streamList.data.data.map((st: Stream) => ({ id: Number(st.id), name: st.name })) : []);
      setClasses(Array.isArray(live.data?.data) ? live.data.data : []);
      setTrash(Array.isArray(trashed.data?.data) ? trashed.data.data : []);
      setMasterSections(Array.isArray(sections.data?.data) ? sections.data.data : []);
    } catch (error) {
      console.error("Failed to load classes:", error);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  /** Reload this page and the shared class list other pages use. */
  const reload = async () => {
    await Promise.all([load(), getClasses("all")]);
  };

  const activeCount = classes.filter((c) => c.status === "active").length;
  const statusTabs: StatusTabOption<StatusFilter>[] = [
    { value: "all", label: "All", count: classes.length },
    { value: "active", label: "Active", count: activeCount },
    { value: "inactive", label: "Inactive", count: classes.length - activeCount },
    { value: "trash", label: "Trash", count: trash.length },
  ];

  const visible = useMemo(() => {
    const source =
      statusFilter === "trash" ? trash : statusFilter === "all" ? classes : classes.filter((c) => c.status === statusFilter);
    const keyword = search.trim().toLowerCase();
    if (!keyword) return source;
    return source.filter(
      (c) =>
        c.class_name.toLowerCase().includes(keyword) ||
        (c.description ?? "").toLowerCase().includes(keyword) ||
        c.sections.some(
          (s) =>
            s.name.toLowerCase().includes(keyword) ||
            (s.stream ?? "").toLowerCase().includes(keyword) ||
            (s.teacher_name ?? "").toLowerCase().includes(keyword),
        ),
    );
  }, [classes, trash, statusFilter, search]);

  const totals = useMemo(() => {
    const sections = classes.flatMap((c) => c.sections);
    return {
      classes: classes.length,
      sections: sections.length,
      students: sections.reduce((sum, s) => sum + s.student_count, 0),
      noTeacher: sections.filter((s) => !s.teacher_id).length,
    };
  }, [classes]);

  // Reordering only makes sense on the full, unfiltered list.
  const canReorder = statusFilter === "all" && !search.trim();

  const move = async (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= classes.length) return;
    const next = [...classes];
    [next[index], next[target]] = [next[target], next[index]];
    setClasses(next); // optimistic
    setReordering(true);
    try {
      await api.post("/class/reorder", { ids: next.map((c) => c.id) }, { skipSuccessToast: true });
      await getClasses("all");
    } catch {
      await load(); // put back the real order
    } finally {
      setReordering(false);
    }
  };

  const confirmAndReload = async (work: () => Promise<boolean>, close: () => void) => {
    const ok = await work();
    close();
    if (ok) await reload();
  };

  return (
    <div>
      <Breadcrumb items={[{ label: "Classes" }]} />

      <PageHeader
        title="Classes"
        description={`Classes and their sections${sessionName ? ` for session ${sessionName}` : " for the current session"}. Students, subjects and class teachers are counted per section.`}
        action={
          <button
            type="button"
            onClick={() => setFormItem("new")}
            className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-opacity hover:opacity-90"
            data-testid="add-class-btn"
          >
            <Plus className="h-4 w-4" />
            Add Class
          </button>
        }
      />

      {/* Summary */}
      {!isLoading && (
        <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
          <SummaryTile icon={<GraduationCap className="h-5 w-5" />} label="Classes" value={totals.classes} tone="indigo" />
          <SummaryTile icon={<Layers className="h-5 w-5" />} label="Sections" value={totals.sections} tone="violet" />
          <SummaryTile icon={<Users className="h-5 w-5" />} label="Students enrolled" value={totals.students} tone="emerald" />
          <SummaryTile
            icon={<UserRound className="h-5 w-5" />}
            label="Sections without class teacher"
            value={totals.noTeacher}
            tone={totals.noTeacher ? "amber" : "slate"}
            action={
              totals.noTeacher ? (
                <Link to={classSectionPage} className="text-xs font-medium text-amber-700 underline-offset-2 hover:underline">
                  Assign now →
                </Link>
              ) : undefined
            }
          />
        </div>
      )}

      <div className="overflow-hidden rounded-xl border border-border bg-card">
        <div className="flex flex-col gap-3 border-b border-border p-4 lg:flex-row lg:items-center lg:gap-6">
          <div className="relative w-full lg:max-w-sm">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <input
              type="search"
              placeholder="Search class, section or class teacher..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="h-9 w-full rounded-lg bg-muted pl-9 pr-4 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/30"
              data-testid="classes-search"
            />
          </div>
          <StatusTabs options={statusTabs} value={statusFilter} onChange={setStatusFilter} disabled={isLoading} className="lg:ml-auto" />
        </div>

        {isLoading ? (
          <div className="px-6">
            <ListingSkeleton columns={5} rows={6} />
          </div>
        ) : visible.length === 0 ? (
          <div className="flex flex-col items-center gap-3 px-6 py-12 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-full bg-muted">
              <GraduationCap className="h-6 w-6 text-muted-foreground" />
            </div>
            <p className="text-sm text-muted-foreground">
              {search ? `No classes match "${search}".` : statusFilter === "trash" ? "Trash is empty." : "No classes yet."}
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-border">
            {visible.map((item) => {
              const index = classes.findIndex((c) => c.id === item.id);
              return (
                <ClassRow
                  key={item.id}
                  item={item}
                  inTrash={statusFilter === "trash"}
                  position={item.display_order ?? index + 1}
                  canMoveUp={canReorder && index > 0 && !reordering}
                  canMoveDown={canReorder && index < classes.length - 1 && !reordering}
                  onMoveUp={() => move(index, -1)}
                  onMoveDown={() => move(index, 1)}
                  onView={() => setViewItem(item)}
                  onEdit={() => setFormItem(item)}
                  onDelete={() => setDeleteItem(item)}
                  onRestore={() => setRestoreItem(item)}
                  onPermanentDelete={() => setPermanentDeleteItem(item)}
                />
              );
            })}
          </ul>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border px-6 py-3 text-sm text-muted-foreground">
          <span>
            Showing {visible.length} of {statusFilter === "trash" ? trash.length : classes.length} classes
          </span>
          {canReorder && classes.length > 1 && <span className="text-xs">Use the arrows to change the order classes appear in across the app.</span>}
        </div>
      </div>

      {formItem && (
        <ClassFormModal
          item={formItem === "new" ? null : formItem}
          masterSections={masterSections}
          streams={streams}
          sectionUsage={sectionUsage}
          onClose={() => setFormItem(null)}
          onSaved={async () => {
            setFormItem(null);
            await reload();
          }}
          save={{ addclass, updateclass }}
        />
      )}

      <Modal isOpen={!!viewItem} onClose={() => setViewItem(null)} title="Class Details" size="lg">
        {viewItem && (
          <ClassDetails
            item={viewItem}
            classSectionPage={classSectionPage}
            onEdit={
              trash.some((t) => t.id === viewItem.id)
                ? undefined
                : () => {
                    setFormItem(viewItem);
                    setViewItem(null);
                  }
            }
          />
        )}
      </Modal>

      <ConfirmModal
        isOpen={!!deleteItem}
        onClose={() => setDeleteItem(null)}
        onConfirm={() => confirmAndReload(() => deleteclass(deleteItem!.id), () => setDeleteItem(null))}
        title="Move Class to Trash"
        description={`Move "${deleteItem?.class_name ?? ""}" to the trash? It will be hidden everywhere until you restore it from the Trash tab.`}
        confirmLabel="Move to Trash"
      />
      <ConfirmModal
        isOpen={!!restoreItem}
        onClose={() => setRestoreItem(null)}
        onConfirm={() => confirmAndReload(() => restoreclass(restoreItem!.id), () => setRestoreItem(null))}
        title="Restore Class"
        description={`Restore "${restoreItem?.class_name ?? ""}"?`}
        confirmLabel="Restore"
      />
      <ConfirmModal
        isOpen={!!permanentDeleteItem}
        onClose={() => setPermanentDeleteItem(null)}
        onConfirm={() => confirmAndReload(() => hardDeleteclass(permanentDeleteItem!.id), () => setPermanentDeleteItem(null))}
        title="Permanently Delete Class"
        description={`Permanently delete "${permanentDeleteItem?.class_name ?? ""}"? This cannot be undone. Classes that still have sections, students, exams or timetable entries in any session cannot be deleted.`}
        confirmLabel="Delete Permanently"
        variant="danger"
      />
    </div>
  );
};

export default Classes;

/* ------------------------------------------------------------------ */
/* Pieces                                                              */
/* ------------------------------------------------------------------ */

const TONES = {
  indigo: "bg-[#eef0fd] text-[#1a1d70]",
  violet: "bg-[#f2f3fe] text-[#2d319c]",
  emerald: "bg-emerald-50 text-emerald-700",
  amber: "bg-amber-50 text-amber-700",
  slate: "bg-slate-100 text-slate-600",
} as const;

function SummaryTile({
  icon,
  label,
  value,
  tone,
  action,
}: {
  icon: React.ReactNode;
  label: string;
  value: number;
  tone: keyof typeof TONES;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex items-center gap-3 rounded-xl border border-border bg-card p-3.5">
      <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${TONES[tone]}`}>{icon}</div>
      <div className="min-w-0">
        <p className="text-xl font-bold leading-tight text-foreground">{value}</p>
        <p className="truncate text-xs text-muted-foreground">{label}</p>
        {action}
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

function StreamTag({ name, inverted = false }: { name: string; inverted?: boolean }) {
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${
        inverted ? "bg-white/15 text-white" : "bg-violet-50 text-violet-700"
      }`}
    >
      <GraduationCap className="h-3 w-3" />
      {name}
    </span>
  );
}

function SectionChip({ section }: { section: ClassSection }) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-lg border px-2 py-1 text-xs ${
        section.stream ? "border-violet-200 bg-violet-50/40" : "border-border bg-background"
      }`}
      title={`${section.stream ? `Stream: ${section.stream} · ` : ""}${section.teacher_name ? `Class teacher: ${section.teacher_name}` : "No class teacher"} · ${plural(section.subject_count, "subject")}`}
    >
      <span className="font-semibold text-foreground">{section.name}</span>
      {section.stream && section.stream.toLowerCase() !== section.name.toLowerCase() && (
        <span className="font-medium text-violet-700">{section.stream}</span>
      )}
      <span className="text-muted-foreground">{section.student_count}</span>
      {!section.teacher_id && <AlertTriangle className="h-3 w-3 text-amber-500" aria-label="No class teacher" />}
    </span>
  );
}

function ClassRow({
  item,
  inTrash,
  position,
  canMoveUp,
  canMoveDown,
  onMoveUp,
  onMoveDown,
  onView,
  onEdit,
  onDelete,
  onRestore,
  onPermanentDelete,
}: {
  item: ClassItem;
  inTrash: boolean;
  position: number;
  canMoveUp: boolean;
  canMoveDown: boolean;
  onMoveUp: () => void;
  onMoveDown: () => void;
  onView: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onRestore: () => void;
  onPermanentDelete: () => void;
}) {
  const students = studentsIn(item);
  const canDelete = students === 0;
  const classStreams = streamsOf(item);

  return (
    <li className="flex flex-col gap-3 px-5 py-3.5 transition-colors hover:bg-muted/30 md:flex-row md:items-center md:gap-5">
      {/* Order + name */}
      <div className="flex min-w-0 items-center gap-3 md:w-64">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#eef0fd] text-sm font-bold text-[#1a1d70]">
          {position}
        </span>
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <button type="button" onClick={onView} className="truncate text-left text-sm font-semibold text-foreground hover:underline">
              {item.class_name}
            </button>
            {item.status === "inactive" && (
              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600">Inactive</span>
            )}
          </div>
          {classStreams.length ? (
            <div className="mt-1 flex flex-wrap gap-1" title="Streams in this class">
              {classStreams.map((st) => (
                <StreamTag key={st} name={st} />
              ))}
            </div>
          ) : (
            <p className="truncate text-xs text-muted-foreground">{item.description || "No description"}</p>
          )}
        </div>
      </div>

      {/* Sections */}
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
        {item.sections.length ? (
          item.sections.map((s) => <SectionChip key={s.relation_id} section={s} />)
        ) : (
          <span className="text-xs text-muted-foreground">{inTrash ? "—" : "No sections this session"}</span>
        )}
      </div>

      {/* Students */}
      <div className="flex items-center gap-1.5 text-sm text-muted-foreground md:w-28 md:justify-end">
        <Users className="h-4 w-4" />
        <span className="font-semibold text-foreground">{students}</span> students
      </div>

      {/* Actions */}
      <div className="flex shrink-0 items-center gap-0.5">
        {inTrash ? (
          <>
            <IconButton title="Restore" onClick={onRestore} className="enabled:hover:text-emerald-600">
              <RotateCcw className="h-4 w-4" />
            </IconButton>
            <IconButton title="Delete permanently" onClick={onPermanentDelete} className="enabled:hover:bg-red-50 enabled:hover:text-red-600">
              <Trash2 className="h-4 w-4" />
            </IconButton>
          </>
        ) : (
          <>
            <IconButton title="Move up" onClick={onMoveUp} disabled={!canMoveUp}>
              <ArrowUp className="h-4 w-4" />
            </IconButton>
            <IconButton title="Move down" onClick={onMoveDown} disabled={!canMoveDown}>
              <ArrowDown className="h-4 w-4" />
            </IconButton>
            <IconButton title="View" onClick={onView}>
              <Eye className="h-4 w-4" />
            </IconButton>
            <IconButton title="Edit" onClick={onEdit}>
              <Pencil className="h-4 w-4" />
            </IconButton>
            <IconButton
              title={canDelete ? "Move to trash" : `Has ${plural(students, "student")} this session; move them first`}
              onClick={onDelete}
              disabled={!canDelete}
              className="enabled:hover:bg-red-50 enabled:hover:text-red-600"
            >
              <Trash2 className="h-4 w-4" />
            </IconButton>
          </>
        )}
      </div>
    </li>
  );
}

function ClassDetails({
  item,
  classSectionPage,
  onEdit,
}: {
  item: ClassItem;
  classSectionPage: string;
  onEdit?: () => void;
}) {
  const students = studentsIn(item);
  const subjects = item.sections.reduce((sum, s) => sum + s.subject_count, 0);

  return (
    <div className="space-y-5 text-sm">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-lg font-semibold text-foreground">{item.class_name}</h3>
          <p className="text-muted-foreground">{item.description || "No description"}</p>
        </div>
        <span
          className={`rounded-full px-2.5 py-0.5 text-xs font-semibold capitalize ${
            item.status === "active" ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-600"
          }`}
        >
          {item.status}
        </span>
      </div>

      <div className="grid grid-cols-3 gap-3">
        <Stat label="Sections" value={item.sections.length} />
        <Stat label="Students" value={students} />
        <Stat label="Subjects" value={subjects} />
      </div>

      <div className="overflow-hidden rounded-xl border border-border">
        <table className="w-full text-left">
          <thead className="bg-muted/50 text-xs uppercase tracking-wide text-muted-foreground">
            <tr>
              <th className="px-4 py-2.5 font-medium">Section</th>
              <th className="px-4 py-2.5 font-medium">Stream</th>
              <th className="px-4 py-2.5 font-medium">Class teacher</th>
              <th className="px-4 py-2.5 text-right font-medium">Students</th>
              <th className="px-4 py-2.5 text-right font-medium">Subjects</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {item.sections.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-4 py-6 text-center text-muted-foreground">
                  No sections in this session yet.
                </td>
              </tr>
            ) : (
              item.sections.map((s) => (
                <tr key={s.relation_id}>
                  <td className="px-4 py-2.5">
                    <span className="font-semibold text-foreground">{s.name}</span>
                  </td>
                  <td className="px-4 py-2.5">
                    {s.stream ? <StreamTag name={s.stream} /> : <span className="text-muted-foreground">General</span>}
                  </td>
                  <td className="px-4 py-2.5">
                    {s.teacher_name ?? (
                      <span className="inline-flex items-center gap-1 text-amber-700">
                        <AlertTriangle className="h-3.5 w-3.5" /> Not assigned
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-2.5 text-right font-medium text-foreground">{s.student_count}</td>
                  <td className="px-4 py-2.5 text-right text-muted-foreground">{s.subject_count}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-4">
        <Link to={classSectionPage} className="text-sm font-medium text-primary underline-offset-2 hover:underline">
          Manage class teachers →
        </Link>
        {onEdit && (
          <button
            type="button"
            onClick={onEdit}
            className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-1.5 font-medium text-primary-foreground hover:opacity-90"
          >
            <Pencil className="h-4 w-4" /> Edit Class
          </button>
        )}
      </div>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-lg bg-muted/40 px-3 py-2.5">
      <p className="text-lg font-bold text-foreground">{value}</p>
      <p className="text-xs text-muted-foreground">{label}</p>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Add / edit form                                                     */
/* ------------------------------------------------------------------ */

type SaveFns = Pick<ReturnType<typeof useClass>, "addclass" | "updateclass">;

function ClassFormModal({
  item,
  masterSections,
  streams,
  sectionUsage,
  onClose,
  onSaved,
  save,
}: {
  item: ClassItem | null;
  masterSections: MasterSection[];
  streams: Stream[];
  sectionUsage: Map<number, string[]>;
  onClose: () => void;
  onSaved: () => Promise<void>;
  save: SaveFns;
}) {
  const isEdit = Boolean(item);
  const [name, setName] = useState(item?.class_name ?? "");
  const [status, setStatus] = useState<"active" | "inactive">(item?.status ?? "active");
  const [description, setDescription] = useState(item?.description ?? "");
  // Section ids that should be attached after saving.
  const [selectedIds, setSelectedIds] = useState<Set<number>>(() => new Set(item?.sections.map((s) => s.id) ?? []));
  // New section names typed by the user (created or reused by name on the server).
  const [newSections, setNewSections] = useState<NewSection[]>([]);
  const [newName, setNewName] = useState("");
  const [newStreamId, setNewStreamId] = useState<string>("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const existingById = useMemo(() => new Map((item?.sections ?? []).map((s) => [s.id, s])), [item]);

  // Master sections plus any attached section that is no longer in the active master list.
  const streamName = useMemo(() => new Map(streams.map((st) => [st.id, st.name])), [streams]);
  const choices = useMemo(() => {
    const map = new Map<number, { id: number; name: string; streamId: number | null; stream: string | null }>();
    for (const s of masterSections) {
      const streamId = s.stream_id ? Number(s.stream_id) : null;
      map.set(Number(s.id), { id: Number(s.id), name: s.name, streamId, stream: streamId ? streamName.get(streamId) ?? null : null });
    }
    for (const s of item?.sections ?? []) {
      if (!map.has(s.id)) map.set(s.id, { id: s.id, name: s.name, streamId: null, stream: s.stream });
    }
    // General sections (A, B, ...) first, then stream sections.
    return [...map.values()].sort((a, b) => Number(Boolean(a.stream)) - Number(Boolean(b.stream)));
  }, [masterSections, item, streamName]);

  const toggle = (id: number) => {
    const existing = existingById.get(id);
    if (existing && selectedIds.has(id) && sectionInUse(existing)) {
      toast.error(
        `Section ${existing.name} has ${plural(existing.student_count, "student")} and ${plural(existing.subject_count, "subject")}. Move them before removing it.`,
      );
      return;
    }
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  // Live check of the typed name against existing and pending sections.
  const nameCheck = useMemo(() => {
    const value = newName.trim().toLowerCase();
    if (!value) return null;
    const pending = newSections.find((n) => n.name.toLowerCase() === value);
    if (pending) return { kind: "pending" as const, pending };
    const match = choices.find((c) => c.name.trim().toLowerCase() === value);
    if (!match) return null;
    const chosenStream = newStreamId ? Number(newStreamId) : null;
    const streamConflict = chosenStream !== null && chosenStream !== match.streamId;
    return {
      kind: "existing" as const,
      match,
      streamConflict,
      chosenStreamName: chosenStream ? streamName.get(chosenStream) ?? "the selected stream" : null,
      usedIn: sectionUsage.get(match.id) ?? [],
      alreadySelected: selectedIds.has(match.id),
    };
  }, [newName, newStreamId, newSections, choices, streamName, sectionUsage, selectedIds]);

  const addNewName = () => {
    const value = newName.trim();
    if (!value) return;

    if (nameCheck?.kind === "pending") {
      toast.error(`Section "${nameCheck.pending.name}" is already in the list to be created.`);
      return;
    }

    if (nameCheck?.kind === "existing") {
      const { match, streamConflict, chosenStreamName, alreadySelected } = nameCheck;
      const label = `${match.name} (${match.stream ? `${match.stream} stream` : "no stream"})`;
      if (streamConflict) {
        toast.error(
          `Section ${label} already exists, so it can't be created again with ${chosenStreamName}. Use another name (e.g. "${match.name} ${chosenStreamName}") or change its stream on the Sections page.`,
        );
        return;
      }
      if (alreadySelected) {
        toast.info(`Section ${label} is already selected for this class.`);
      } else {
        setSelectedIds((prev) => new Set(prev).add(match.id));
        toast.success(`Section ${label} already exists, so it was selected instead of creating a new one.`);
      }
      setNewName("");
      setNewStreamId("");
      return;
    }

    setNewSections((prev) => [...prev, { name: value, stream_id: newStreamId ? Number(newStreamId) : null }]);
    setNewName("");
    setNewStreamId("");
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    const className = name.trim();
    if (!className) {
      setError("Class name is required.");
      return;
    }
    setError("");
    setSaving(true);

    try {
      const toAdd = [
        ...[...selectedIds].filter((id) => !existingById.has(id)).map((id) => ({ id })),
        ...newSections.map((n) => ({ name: n.name, ...(n.stream_id ? { stream_id: n.stream_id } : {}) })),
      ];
      const toRemove = [...existingById.keys()].filter((id) => !selectedIds.has(id));

      if (isEdit && item) {
        const ok = await save.updateclass({
          id: item.id,
          class_name: className,
          status,
          description: description.trim(),
          ...(toAdd.length ? { sections: toAdd } : {}),
        });
        if (!ok) return;

        for (const sectionId of toRemove) {
          try {
            await api.delete(`/class/remove-section/${item.id}/${sectionId}`, { skipSuccessToast: true });
          } catch {
            // The API client shows why (e.g. students still in the section); keep going.
          }
        }
      } else {
        const ok = await save.addclass({
          class_name: className,
          status,
          description: description.trim(),
          sections: toAdd,
        });
        if (!ok) return;
      }

      await onSaved();
    } finally {
      setSaving(false);
    }
  };

  const selectedCount = selectedIds.size + newSections.length;

  return (
    <Modal isOpen onClose={saving ? () => {} : onClose} title={isEdit ? `Edit ${item?.class_name}` : "Add Class"} size="lg">
      <form onSubmit={handleSubmit} className="space-y-5">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <label className="block sm:col-span-2">
            <span className="mb-1.5 block text-sm font-medium text-foreground">
              Class name <span className="text-red-500">*</span>
            </span>
            <input
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Class 6, LKG"
              maxLength={50}
              className="h-10 w-full rounded-lg border border-border bg-background px-3 text-sm focus:outline-none focus:ring-2 focus:ring-primary/30"
            />
          </label>
          <label className="block">
            <span className="mb-1.5 block text-sm font-medium text-foreground">Status</span>
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value as "active" | "inactive")}
              className="h-10 w-full rounded-lg border border-border bg-background px-3 text-sm focus:outline-none focus:ring-2 focus:ring-primary/30"
            >
              <option value="active">Active</option>
              <option value="inactive">Inactive</option>
            </select>
          </label>
          <label className="block sm:col-span-3">
            <span className="mb-1.5 block text-sm font-medium text-foreground">Description</span>
            <input
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Optional, e.g. Upper primary section"
              className="h-10 w-full rounded-lg border border-border bg-background px-3 text-sm focus:outline-none focus:ring-2 focus:ring-primary/30"
            />
          </label>
        </div>

        <div>
          <div className="mb-2 flex items-baseline justify-between">
            <span className="text-sm font-medium text-foreground">Sections this session</span>
            <span className="text-xs text-muted-foreground">{selectedCount} selected</span>
          </div>
          <p className="mb-2 text-xs text-muted-foreground">
            Open the list and tick the sections for this class. Stream sections (Science, Commerce…) are for classes 11–12. Sections that
            already have students or subjects are locked.
          </p>

          <SectionMultiSelect
            choices={choices}
            selectedIds={selectedIds}
            existingById={existingById}
            onToggle={toggle}
            onSetMany={(ids, on) =>
              setSelectedIds((prev) => {
                const next = new Set(prev);
                for (const id of ids) {
                  const existing = existingById.get(id);
                  if (!on && existing && sectionInUse(existing)) continue; // locked stays
                  if (on) next.add(id);
                  else next.delete(id);
                }
                return next;
              })
            }
            newSections={newSections}
            streamName={streamName}
            onRemoveNew={(name) => setNewSections((prev) => prev.filter((x) => x.name !== name))}
          />

          <div className="mt-3 flex gap-2">
            <input
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  addNewName();
                }
              }}
              placeholder="New section name, e.g. C"
              maxLength={30}
              className="h-9 min-w-0 flex-1 rounded-lg border border-border bg-background px-3 text-sm focus:outline-none focus:ring-2 focus:ring-primary/30"
            />
            <select
              value={newStreamId}
              onChange={(e) => setNewStreamId(e.target.value)}
              aria-label="Stream for the new section"
              className="h-9 w-40 rounded-lg border border-border bg-background px-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/30"
            >
              <option value="">No stream</option>
              {streams.map((st) => (
                <option key={st.id} value={st.id}>
                  {st.name}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={addNewName}
              disabled={!newName.trim() || Boolean(nameCheck?.kind === "existing" && nameCheck.streamConflict)}
              className="rounded-lg border border-border px-3 text-sm font-medium text-foreground hover:bg-muted disabled:opacity-50"
            >
              {nameCheck?.kind === "existing" && !nameCheck.streamConflict && !nameCheck.alreadySelected ? "Select it" : "Add section"}
            </button>
          </div>

          {nameCheck?.kind === "pending" && (
            <p className="mt-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
              "{nameCheck.pending.name}" is already in the list of new sections above.
            </p>
          )}

          {nameCheck?.kind === "existing" && (
            <div
              className={`mt-2 rounded-lg border p-3 text-xs ${
                nameCheck.streamConflict ? "border-red-200 bg-red-50 text-red-800" : "border-amber-200 bg-amber-50 text-amber-900"
              }`}
              role="status"
            >
              <p className="mb-2 flex items-center gap-1.5 font-semibold">
                <AlertTriangle className="h-3.5 w-3.5" />
                Section "{nameCheck.match.name}" already exists
              </p>
              <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
                <dt className="opacity-70">Name</dt>
                <dd className="font-medium">{nameCheck.match.name}</dd>
                <dt className="opacity-70">Stream</dt>
                <dd className="font-medium">{nameCheck.match.stream ?? "No stream (general)"}</dd>
                <dt className="opacity-70">Used by</dt>
                <dd className="font-medium">
                  {nameCheck.usedIn.length ? nameCheck.usedIn.join(", ") : "No class this session"}
                </dd>
                <dt className="opacity-70">This class</dt>
                <dd className="font-medium">{nameCheck.alreadySelected ? "Already selected" : "Not selected"}</dd>
              </dl>
              <p className="mt-2">
                {nameCheck.streamConflict
                  ? `It belongs to ${nameCheck.match.stream ?? "no stream"}, not ${nameCheck.chosenStreamName}. A section can have only one stream: pick ${nameCheck.match.stream ?? "\"No stream\""} to use it, type a different name (e.g. "${nameCheck.match.name} ${nameCheck.chosenStreamName}"), or change its stream on the Sections page.`
                  : nameCheck.alreadySelected
                    ? "Nothing to add."
                    : `Click "Select it" to add the existing section to this class. A duplicate will not be created.`}
              </p>
            </div>
          )}
        </div>

        {isEdit && (
          <p className="flex items-start gap-2 rounded-lg bg-muted/50 p-3 text-xs text-muted-foreground">
            <BookOpen className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            Class teachers are assigned on the Class &amp; Section page. Subjects are managed on the Subjects page.
          </p>
        )}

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
            disabled={saving}
            className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:opacity-90 disabled:opacity-60"
          >
            {saving && <LoaderCircle className="h-4 w-4 animate-spin" />}
            {saving ? "Saving..." : isEdit ? "Save Changes" : "Add Class"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

type SectionChoice = { id: number; name: string; streamId: number | null; stream: string | null };

/** Dropdown multi-select for a class's sections: chosen ones show as chips; the list has search and checkboxes. */
function SectionMultiSelect({
  choices,
  selectedIds,
  existingById,
  onToggle,
  onSetMany,
  newSections,
  streamName,
  onRemoveNew,
}: {
  choices: SectionChoice[];
  selectedIds: Set<number>;
  existingById: Map<number, ClassSection>;
  onToggle: (id: number) => void;
  onSetMany: (ids: number[], on: boolean) => void;
  newSections: NewSection[];
  streamName: Map<number, string>;
  onRemoveNew: (name: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const boxRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  // Close on a click outside or Escape.
  useEffect(() => {
    if (!open) return;
    const onClick = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", onClick);
    document.addEventListener("keydown", onKey, true);
    requestAnimationFrame(() => searchRef.current?.focus());
    return () => {
      document.removeEventListener("mousedown", onClick);
      document.removeEventListener("keydown", onKey, true);
    };
  }, [open]);

  const isLocked = (id: number) => {
    const existing = existingById.get(id);
    return Boolean(existing && sectionInUse(existing));
  };

  const keyword = query.trim().toLowerCase();
  const filtered = choices.filter(
    (c) => !keyword || c.name.toLowerCase().includes(keyword) || (c.stream ?? "").toLowerCase().includes(keyword),
  );
  const groups = [
    { label: "General sections", items: filtered.filter((c) => !c.stream) },
    { label: "Stream sections (classes 11–12)", items: filtered.filter((c) => c.stream) },
  ].filter((g) => g.items.length);

  const selected = choices.filter((c) => selectedIds.has(c.id));
  const total = selected.length + newSections.length;

  return (
    <div ref={boxRef} className="relative">
      {/* Trigger: chosen sections as chips */}
      <div
        role="button"
        tabIndex={0}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " " || e.key === "ArrowDown") {
            e.preventDefault();
            setOpen(true);
          }
        }}
        className={`flex min-h-10 w-full cursor-pointer flex-wrap items-center gap-1.5 rounded-lg border bg-background px-2 py-1.5 text-sm transition ${
          open ? "border-[#4a4ebd] ring-2 ring-primary/30" : "border-border hover:border-[#4a4ebd]"
        }`}
      >
        {total === 0 && <span className="px-1 text-muted-foreground">Select sections…</span>}
        {selected.map((c) => {
          const locked = isLocked(c.id);
          const existing = existingById.get(c.id);
          return (
            <span
              key={c.id}
              className="inline-flex items-center gap-1 rounded-md bg-[#1a1d70] px-2 py-0.5 text-xs font-medium text-white"
              title={locked ? `${plural(existing!.student_count, "student")}, ${plural(existing!.subject_count, "subject")}: can't remove` : undefined}
            >
              {locked && <Lock className="h-3 w-3" />}
              {c.name}
              {c.stream && c.stream.toLowerCase() !== c.name.toLowerCase() && <span className="text-white/75">({c.stream})</span>}
              {existing && <span className="text-white/70">· {existing.student_count}</span>}
              {!locked && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onToggle(c.id);
                  }}
                  aria-label={`Remove ${c.name}`}
                  className="ml-0.5 rounded hover:bg-white/20"
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </span>
          );
        })}
        {newSections.map((n) => (
          <span
            key={`new-${n.name}`}
            className="inline-flex items-center gap-1 rounded-md border border-dashed border-[#1a1d70] bg-[#eef0fd] px-2 py-0.5 text-xs font-medium text-[#1a1d70]"
          >
            {n.name}
            {n.stream_id && <span className="text-violet-700">({streamName.get(n.stream_id) ?? "Stream"})</span>}
            <span className="opacity-70">new</span>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onRemoveNew(n.name);
              }}
              aria-label={`Remove ${n.name}`}
            >
              <X className="h-3 w-3" />
            </button>
          </span>
        ))}
        <ChevronDown className={`ml-auto h-4 w-4 shrink-0 text-muted-foreground transition ${open ? "rotate-180" : ""}`} />
      </div>

      {open && (
        <div className="absolute left-0 right-0 z-30 mt-1 overflow-hidden rounded-lg border border-border bg-card shadow-lg" role="listbox" aria-multiselectable>
          <div className="flex items-center gap-2 border-b border-border p-2">
            <div className="relative flex-1">
              <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
              <input
                ref={searchRef}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") e.preventDefault();
                }}
                placeholder="Search section or stream..."
                className="h-8 w-full rounded-md bg-muted pl-8 pr-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/30"
              />
            </div>
            <button
              type="button"
              onClick={() => onSetMany(filtered.map((c) => c.id), true)}
              className="whitespace-nowrap text-xs font-medium text-primary hover:underline"
            >
              Select all
            </button>
            <button
              type="button"
              onClick={() => onSetMany(filtered.map((c) => c.id), false)}
              className="whitespace-nowrap text-xs font-medium text-muted-foreground hover:text-foreground hover:underline"
            >
              Clear
            </button>
          </div>

          <div className="max-h-64 overflow-y-auto py-1">
            {groups.length === 0 ? (
              <p className="px-3 py-4 text-center text-sm text-muted-foreground">
                {keyword ? `No section matches "${query}". Add it as a new section below.` : "No sections yet. Add one below."}
              </p>
            ) : (
              groups.map((g) => (
                <div key={g.label}>
                  <p className="px-3 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{g.label}</p>
                  {g.items.map((c) => {
                    const checked = selectedIds.has(c.id);
                    const locked = checked && isLocked(c.id);
                    const existing = existingById.get(c.id);
                    return (
                      <label
                        key={c.id}
                        role="option"
                        aria-selected={checked}
                        title={locked ? "Has students or subjects: move them before removing" : undefined}
                        className={`flex items-center gap-2.5 px-3 py-1.5 text-sm ${locked ? "cursor-not-allowed" : "cursor-pointer hover:bg-muted/60"}`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          disabled={locked}
                          onChange={() => onToggle(c.id)}
                          className="h-4 w-4 accent-[#1a1d70]"
                        />
                        <span className="font-medium text-foreground">{c.name}</span>
                        {c.stream && (
                          <span className="inline-flex items-center gap-1 text-xs text-violet-700">
                            <GraduationCap className="h-3.5 w-3.5" />
                            {c.stream}
                          </span>
                        )}
                        <span className="ml-auto text-xs text-muted-foreground">
                          {locked ? (
                            <span className="inline-flex items-center gap-1">
                              <Lock className="h-3 w-3" /> {plural(existing!.student_count, "student")}
                            </span>
                          ) : existing ? (
                            plural(existing.student_count, "student")
                          ) : null}
                        </span>
                      </label>
                    );
                  })}
                </div>
              ))
            )}
          </div>

          <div className="flex items-center justify-between border-t border-border px-3 py-2 text-xs text-muted-foreground">
            <span>{plural(total, "section")} selected</span>
            <button type="button" onClick={() => setOpen(false)} className="font-medium text-primary hover:underline">
              Done
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
