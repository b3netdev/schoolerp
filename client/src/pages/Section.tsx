import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Eye,
  GitBranch,
  Layers,
  LoaderCircle,
  Pencil,
  Plus,
  Power,
  RotateCcw,
  Rows3,
  Search,
  Trash2,
  Users,
} from "lucide-react";
import api from "@/lib/api";
import { Modal } from "@/components/common/Modal";
import { ConfirmModal } from "@/components/common/ConfirmModal";
import { Breadcrumb } from "@/components/common/Breadcrumb";
import { PageHeader } from "@/components/common/PageHeader";
import { StatusTabs, type StatusTabOption } from "@/components/common/StatusTabs";
import { ListingSkeleton } from "@/components/tables/ListingSkeleton";
import useSection from "@/hooks/useSection";
import { useAppSelector } from "../../redux/hooks";

/* ------------------------------------------------------------------ */
/* Types and helpers                                                   */
/* ------------------------------------------------------------------ */

type SectionItem = {
  id: number;
  name: string;
  stream_id: number | null;
  stream_name: string | null;
  status: "active" | "inactive";
  description: string | null;
  display_order: number | null;
  created_at?: string;
  updated_at?: string;
  deleted_at?: string | null;
  classes: { class_name: string; student_count: number }[];
  student_count: number;
  link_count: number;
  sessions: string[];
  period_count: number;
};

type StreamOption = { id: number; name: string; status: string };
type ClassOption = { id: number; class_name: string; display_order?: number | null };
type StatusFilter = "all" | "active" | "inactive" | "trash";

const NAME_MAX = 30;
const DESCRIPTION_MAX = 255;

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
const normalize = (value: string) => value.trim().replace(/\s+/g, " ").toLowerCase();
const classLabel = (name: string) => (/^\d+$/.test(name) ? `Class ${name}` : name);

const formatDate = (value?: string | null) => {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "—"
    : date.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
};

const TONES = {
  indigo: "bg-[#eef0fd] text-[#1a1d70]",
  violet: "bg-violet-50 text-violet-700",
  emerald: "bg-emerald-50 text-emerald-700",
  slate: "bg-slate-100 text-slate-600",
} as const;

/** Why a section can't go to the trash (any session's class or a timetable period uses it). */
const trashBlock = (s: SectionItem) => {
  if (!s.link_count && !s.period_count) return "";
  const where = s.classes.length
    ? `${s.classes.map((c) => classLabel(c.class_name)).join(", ")} this session`
    : `classes in ${s.sessions.join(", ")}`;
  return `Used by ${where}${s.period_count ? ` and ${plural(s.period_count, "timetable period")}` : ""}. Mark it inactive instead.`;
};

/* ------------------------------------------------------------------ */
/* Page                                                                */
/* ------------------------------------------------------------------ */

const Sections = () => {
  const { getSection } = useSection();
  const location = useLocation();
  const portalBase = location.pathname.replace(/\/section\/?$/, "");
  const sessionName = useAppSelector(
    (state) => (state as { academicYear?: { selectedAcademicYear?: { name?: string } | null } }).academicYear?.selectedAcademicYear?.name,
  );

  const [sections, setSections] = useState<SectionItem[]>([]);
  const [trash, setTrash] = useState<SectionItem[]>([]);
    const [streams, setStreams] = useState<StreamOption[]>([]);
  const [classList, setClassList] = useState<ClassOption[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [busyId, setBusyId] = useState<number | null>(null);

  const [search, setSearch] = useState("");
    const [streamFilter, setStreamFilter] = useState("");
  /** Class name; "none" = sections no class uses this session. */
  const [classFilter, setClassFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");

  const [formItem, setFormItem] = useState<SectionItem | "new" | null>(null);
  const [viewItem, setViewItem] = useState<SectionItem | null>(null);
  const [toggleItem, setToggleItem] = useState<SectionItem | null>(null);
  const [deleteItem, setDeleteItem] = useState<SectionItem | null>(null);
  const [restoreItem, setRestoreItem] = useState<SectionItem | null>(null);
  const [permanentDeleteItem, setPermanentDeleteItem] = useState<SectionItem | null>(null);

  const load = useCallback(async () => {
    try {
            const [live, trashed, streamList, classesRes] = await Promise.all([
        api.get("/section/overview", { params: { status: "all" } }),
        api.get("/section/overview", { params: { status: "trash" } }),
        api.get("/stream/get-streams", { params: { status: "all" } }),
        api.get("/class/get-classes", { params: { status: "all" } }),
      ]);
      setClassList(Array.isArray(classesRes.data?.data) ? classesRes.data.data : []);
      setSections(Array.isArray(live.data?.data) ? live.data.data : []);
      setTrash(Array.isArray(trashed.data?.data) ? trashed.data.data : []);
      setStreams(Array.isArray(streamList.data?.data) ? streamList.data.data : []);
    } catch (error) {
      console.error("Failed to load sections:", error);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  // Keep the shared redux list (used by other pages) in step.
  const reload = async () => {
    await Promise.all([load(), getSection("all")]);
  };

  const runAndReload = async (work: () => Promise<unknown>, close: () => void) => {
    try {
      await work();
      await reload();
    } catch {
      // The API client already shows the server's message.
    } finally {
      close();
    }
  };

  const statusTabs: StatusTabOption<StatusFilter>[] = [
    { value: "all", label: "All", count: sections.length },
    { value: "active", label: "Active", count: sections.filter((s) => s.status === "active").length },
    { value: "inactive", label: "Inactive", count: sections.filter((s) => s.status === "inactive").length },
    { value: "trash", label: "Trash", count: trash.length },
  ];

  const visible = useMemo(() => {
    const base =
      statusFilter === "trash" ? trash : statusFilter === "all" ? sections : sections.filter((s) => s.status === statusFilter);
    const keyword = search.trim().toLowerCase();
    return base.filter((s) => {
      if (streamFilter === "none" && s.stream_id) return false;
            if (streamFilter && streamFilter !== "none" && String(s.stream_id) !== streamFilter) return false;
      if (classFilter === "none" && s.classes.length) return false;
      if (classFilter && classFilter !== "none" && !s.classes.some((c) => c.class_name === classFilter)) return false;
      if (!keyword) return true;
      return (
        s.name.toLowerCase().includes(keyword) ||
        (s.stream_name ?? "").toLowerCase().includes(keyword) ||
        (s.description ?? "").toLowerCase().includes(keyword) ||
        s.classes.some((c) => classLabel(c.class_name).toLowerCase().includes(keyword))
      );
    });
    }, [sections, trash, statusFilter, search, streamFilter, classFilter]);

  const totals = useMemo(
    () => ({
      sections: sections.length,
      active: sections.filter((s) => s.status === "active").length,
      inUse: sections.filter((s) => s.classes.length > 0).length,
      students: sections.reduce((sum, s) => sum + s.student_count, 0),
    }),
    [sections],
  );

    // Classes that use at least one section this session, in class order.
  const classOptions = useMemo(() => {
    const used = new Map<string, number>();
    for (const sec of sections) for (const c of sec.classes) used.set(c.class_name, (used.get(c.class_name) ?? 0) + 1);
    const order = new Map(classList.map((c, i) => [c.class_name, c.display_order ?? 1000 + i]));
    return [...used.entries()]
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => (order.get(a.name) ?? 9999) - (order.get(b.name) ?? 9999) || a.name.localeCompare(b.name));
  }, [sections, classList]);
  const unusedCount = sections.filter((sec) => sec.classes.length === 0).length;

  // Order arrows only make sense on the full, unfiltered list.
    const canReorder = statusFilter === "all" && !search.trim() && !streamFilter && !classFilter;
  const ordered = sections; // server sends display order, then id

  /**
   * Swap display order with the neighbour. Order numbers are unique (trash
   * included), so park this one on a free number first, then swap.
   */
  const move = async (item: SectionItem, direction: -1 | 1) => {
    const index = ordered.findIndex((s) => s.id === item.id);
    const other = ordered[index + direction];
    if (!other) return;
    const all = [...sections, ...trash];
    const spare = Math.max(0, ...all.map((s) => s.display_order ?? 0)) + 1;
    const mine = item.display_order ?? spare + 1;
    const theirs = other.display_order ?? spare + 2;
    setBusyId(item.id);
    try {
      const quiet = { skipSuccessToast: true } as const;
      await api.post("/section/update-section", { id: item.id, display_order: spare }, quiet);
      await api.post("/section/update-section", { id: other.id, display_order: mine }, quiet);
      await api.post("/section/update-section", { id: item.id, display_order: theirs }, quiet);
    } catch {
      // API client shows the reason; reload shows the real order.
    } finally {
      await reload();
      setBusyId(null);
    }
  };

  const streamName = (id: string) =>
    id === "none" ? "No stream" : (streams.find((s) => String(s.id) === id)?.name ?? "Stream");

  return (
    <div>
      <Breadcrumb items={[{ label: "Academics" }, { label: "Sections" }]} />

      <PageHeader
        title="Sections"
        description="The master list of section names (A, B, Science…). Link a section to a class for a session on the Classes page. The order here is the order sections appear everywhere."
        action={
          <button
            type="button"
            onClick={() => setFormItem("new")}
            className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-opacity hover:opacity-90"
            data-testid="add-section-btn"
          >
            <Plus className="h-4 w-4" />
            Add Section
          </button>
        }
      />

      {!isLoading && (
        <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
          <SummaryTile icon={<Rows3 className="h-5 w-5" />} label="Sections" value={totals.sections} tone="indigo" />
          <SummaryTile icon={<Rows3 className="h-5 w-5" />} label="Active sections" value={totals.active} tone="emerald" />
          <SummaryTile
            icon={<Layers className="h-5 w-5" />}
            label={`Used by classes${sessionName ? ` in ${sessionName}` : " this session"}`}
            value={totals.inUse}
            tone="violet"
          />
          <SummaryTile
            icon={<Users className="h-5 w-5" />}
            label={`Students${sessionName ? ` in ${sessionName}` : " this session"}`}
            value={totals.students}
            tone="slate"
          />
        </div>
      )}

      <div className="overflow-hidden rounded-xl border border-border bg-card">
        <div className="flex flex-col gap-3 border-b border-border p-4 lg:flex-row lg:items-center lg:gap-4">
          <div className="relative w-full lg:max-w-xs">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <input
              type="search"
              placeholder="Search section, stream or class..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="h-9 w-full rounded-lg bg-muted pl-9 pr-4 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/30"
              data-testid="sections-search"
            />
          </div>
          <select
            value={streamFilter}
            onChange={(e) => setStreamFilter(e.target.value)}
            aria-label="Filter by stream"
            className="h-9 rounded-lg border border-border bg-background px-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/30"
          >
            <option value="">All streams</option>
            <option value="none">No stream (general)</option>
            {streams.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
                {s.status === "inactive" ? " (inactive)" : ""}
              </option>
            ))}
          </select>
                    <select
            value={classFilter}
            onChange={(e) => setClassFilter(e.target.value)}
            aria-label="Filter by class"
            title={`Sections each class uses${sessionName ? ` in ${sessionName}` : " this session"}`}
            className="h-9 rounded-lg border border-border bg-background px-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/30"
          >
            <option value="">All classes</option>
            {classOptions.map((c) => (
              <option key={c.name} value={c.name}>
                {classLabel(c.name)} ({plural(c.count, "section")})
              </option>
            ))}
            <option value="none">Not used by any class ({unusedCount})</option>
          </select>
          {(search || streamFilter || classFilter) && (
            <button
              type="button"
              onClick={() => {
                setSearch("");
                setStreamFilter("");
                setClassFilter("");
              }}
              className="text-sm text-muted-foreground hover:text-foreground hover:underline"
            >
              Clear
            </button>
          )}
          <StatusTabs options={statusTabs} value={statusFilter} onChange={setStatusFilter} disabled={isLoading} className="lg:ml-auto" />
        </div>

        {isLoading ? (
          <div className="px-6">
            <ListingSkeleton columns={5} rows={5} />
          </div>
        ) : visible.length === 0 ? (
          <div className="flex flex-col items-center gap-3 px-6 py-12 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-full bg-muted">
              <Rows3 className="h-6 w-6 text-muted-foreground" />
            </div>
            <p className="text-sm text-muted-foreground">
                            {search || streamFilter || classFilter
                ? `No sections match${search ? ` "${search}"` : ""}${streamFilter ? ` in ${streamName(streamFilter)}` : ""}${
                    classFilter === "none" ? " among unused sections" : classFilter ? ` for ${classLabel(classFilter)}` : ""
                  }.`
                : statusFilter === "trash"
                  ? "Trash is empty."
                  : "No sections here yet."}
            </p>
                        {!search && !streamFilter && !classFilter && statusFilter !== "trash" && (
              <button type="button" onClick={() => setFormItem("new")} className="text-sm font-medium text-primary hover:underline">
                Add the first section
              </button>
            )}
          </div>
        ) : (
          <ul className="divide-y divide-border">
            {visible.map((item) => {
              const index = ordered.findIndex((s) => s.id === item.id);
              return (
                <SectionRow
                  key={item.id}
                  item={item}
                  inTrash={statusFilter === "trash"}
                  busy={busyId === item.id}
                  canMoveUp={canReorder && index > 0 && busyId === null}
                  canMoveDown={canReorder && index >= 0 && index < ordered.length - 1 && busyId === null}
                  onMove={(direction) => move(item, direction)}
                  onView={() => setViewItem(item)}
                  onEdit={() => setFormItem(item)}
                  onToggle={() => setToggleItem(item)}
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
            Showing {visible.length} of {statusFilter === "trash" ? trash.length : sections.length} sections
          </span>
          {statusFilter !== "trash" && !canReorder && sections.length > 1 && (
            <span className="text-xs">Clear the search and filters, and choose the All tab, to change the order with the arrows.</span>
          )}
        </div>
      </div>

      {formItem && (
        <SectionFormModal
          item={formItem === "new" ? null : formItem}
          existing={[...sections, ...trash]}
          streams={streams}
          sessionName={sessionName}
          onClose={() => setFormItem(null)}
          onSaved={async () => {
            setFormItem(null);
            await reload();
          }}
        />
      )}

      <Modal isOpen={!!viewItem} onClose={() => setViewItem(null)} title="Section Details" size="lg">
        {viewItem && (
          <SectionDetails
            item={viewItem}
            sessionName={sessionName}
            classesPage={`${portalBase}/classes`}
            onEdit={
              viewItem.deleted_at
                ? undefined
                : () => {
                    const item = viewItem;
                    setViewItem(null);
                    setFormItem(item);
                  }
            }
          />
        )}
      </Modal>

      <ConfirmModal
        isOpen={!!toggleItem}
        onClose={() => setToggleItem(null)}
        onConfirm={() =>
          runAndReload(
            () =>
              api.post("/section/update-section", {
                id: toggleItem!.id,
                status: toggleItem!.status === "active" ? "inactive" : "active",
              }),
            () => setToggleItem(null),
          )
        }
        title={toggleItem?.status === "active" ? "Mark section inactive" : "Make section active"}
        description={
          toggleItem?.status === "active"
            ? `Mark "${toggleItem?.name ?? ""}" inactive? It won't be offered when linking sections to classes. Past sessions keep it.`
            : `Make "${toggleItem?.name ?? ""}" active again? It will be offered when linking sections to classes.`
        }
        confirmLabel={toggleItem?.status === "active" ? "Mark Inactive" : "Make Active"}
      />

      <ConfirmModal
        isOpen={!!deleteItem}
        onClose={() => setDeleteItem(null)}
        onConfirm={() => runAndReload(() => api.delete(`/section/delete-section/${deleteItem!.id}`), () => setDeleteItem(null))}
        title="Move section to trash"
        description={`Move "${deleteItem?.name ?? ""}" to the trash? You can restore it later from the Trash tab.`}
        confirmLabel="Move to Trash"
      />

      <ConfirmModal
        isOpen={!!restoreItem}
        onClose={() => setRestoreItem(null)}
        onConfirm={() => runAndReload(() => api.patch(`/section/restore-section/${restoreItem!.id}`), () => setRestoreItem(null))}
        title="Restore section"
        description={`Restore "${restoreItem?.name ?? ""}"? It will appear in the section lists again.`}
        confirmLabel="Restore"
      />

      <ConfirmModal
        isOpen={!!permanentDeleteItem}
        onClose={() => setPermanentDeleteItem(null)}
        onConfirm={() =>
          runAndReload(() => api.delete(`/section/hard-delete-section/${permanentDeleteItem!.id}`), () => setPermanentDeleteItem(null))
        }
        title="Delete section permanently"
        description={`Permanently delete "${permanentDeleteItem?.name ?? ""}"? This cannot be undone.`}
        confirmLabel="Delete Permanently"
        variant="danger"
      />
    </div>
  );
};

/* ------------------------------------------------------------------ */
/* Pieces                                                              */
/* ------------------------------------------------------------------ */

function SummaryTile({ icon, label, value, tone }: { icon: React.ReactNode; label: string; value: number; tone: keyof typeof TONES }) {
  return (
    <div className="flex items-center gap-3 rounded-xl border border-border bg-card p-3.5">
      <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${TONES[tone]}`}>{icon}</div>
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

function StatusChip({ status }: { status: string }) {
  return (
    <span
      className={`rounded-full px-2 py-0.5 text-[11px] font-semibold capitalize ${
        status === "active" ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-600"
      }`}
    >
      {status}
    </span>
  );
}

function StreamChip({ name }: { name: string | null }) {
  return name ? (
    <span className="inline-flex items-center gap-1 rounded-md border border-violet-200 bg-violet-50/50 px-1.5 py-0.5 text-[11px] font-medium text-violet-800">
      <GitBranch className="h-3 w-3" />
      {name}
    </span>
  ) : (
    <span className="text-[11px] text-muted-foreground">No stream</span>
  );
}

function SectionRow({
  item,
  inTrash,
  busy,
  canMoveUp,
  canMoveDown,
  onMove,
  onView,
  onEdit,
  onToggle,
  onDelete,
  onRestore,
  onPermanentDelete,
}: {
  item: SectionItem;
  inTrash: boolean;
  busy: boolean;
  canMoveUp: boolean;
  canMoveDown: boolean;
  onMove: (direction: -1 | 1) => void;
  onView: () => void;
  onEdit: () => void;
  onToggle: () => void;
  onDelete: () => void;
  onRestore: () => void;
  onPermanentDelete: () => void;
}) {
  const block = trashBlock(item);
  const usedNow = item.classes.length > 0;
  const shown = item.classes.slice(0, 6);

  return (
    <li className="flex flex-col gap-3 px-5 py-3.5 transition-colors hover:bg-muted/30 md:flex-row md:items-center md:gap-5">
      <div className="flex min-w-0 items-center gap-3 md:w-60">
        <span
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#eef0fd] text-sm font-bold text-[#1a1d70]"
          title={item.display_order ? `Display order ${item.display_order}` : "No display order"}
        >
          {busy ? <LoaderCircle className="h-4 w-4 animate-spin" /> : (item.display_order ?? "—")}
        </span>
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={onView} className="truncate text-left text-sm font-semibold text-foreground hover:underline">
              {item.name}
            </button>
            {!inTrash && <StatusChip status={item.status} />}
          </div>
          <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
            <StreamChip name={item.stream_name} />
            {inTrash && <span className="text-[11px] text-muted-foreground">Deleted {formatDate(item.deleted_at)}</span>}
          </div>
        </div>
      </div>

      <div className="min-w-0 flex-1 space-y-1 text-xs">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-muted-foreground">This session:</span>
          {usedNow ? (
            <>
              {shown.map((c) => (
                <span key={c.class_name} className="rounded-md border border-border bg-background px-1.5 py-0.5 font-medium text-foreground">
                  {classLabel(c.class_name)}
                  <span className="ml-1 font-normal text-muted-foreground">{c.student_count}</span>
                </span>
              ))}
              {item.classes.length > shown.length && (
                <span className="text-muted-foreground">+{item.classes.length - shown.length} more</span>
              )}
            </>
          ) : (
            <span className="text-muted-foreground">not used by any class</span>
          )}
        </div>
        <p className="text-muted-foreground">
          {item.sessions.length ? `Used in ${plural(item.sessions.length, "session")}` : "Never used"}
          {item.period_count ? ` · ${plural(item.period_count, "timetable period")}` : ""}
          {item.description ? ` · ${item.description}` : ""}
        </p>
      </div>

      <div className="flex items-center gap-1.5 text-sm text-muted-foreground md:w-28 md:justify-end">
        <Users className="h-4 w-4" />
        <span className="font-semibold text-foreground">{item.student_count}</span> students
      </div>

      <div className="flex shrink-0 items-center gap-0.5">
        {inTrash ? (
          <>
            <IconButton title="Restore" onClick={onRestore} className="enabled:hover:text-emerald-600">
              <RotateCcw className="h-4 w-4" />
            </IconButton>
            <IconButton
              title={block ? `Still referenced: ${block}` : "Delete permanently"}
              onClick={onPermanentDelete}
              disabled={Boolean(block)}
              className="enabled:hover:bg-red-50 enabled:hover:text-red-600"
            >
              <Trash2 className="h-4 w-4" />
            </IconButton>
          </>
        ) : (
          <>
            <IconButton title="Move up" onClick={() => onMove(-1)} disabled={!canMoveUp}>
              <ArrowUp className="h-4 w-4" />
            </IconButton>
            <IconButton title="Move down" onClick={() => onMove(1)} disabled={!canMoveDown}>
              <ArrowDown className="h-4 w-4" />
            </IconButton>
            <IconButton title="View" onClick={onView}>
              <Eye className="h-4 w-4" />
            </IconButton>
            <IconButton title="Edit" onClick={onEdit}>
              <Pencil className="h-4 w-4" />
            </IconButton>
            <IconButton
              title={
                item.status === "active"
                  ? usedNow
                    ? `Used by ${item.classes.map((c) => classLabel(c.class_name)).join(", ")} this session; remove it from those classes first`
                    : "Mark inactive"
                  : "Make active"
              }
              onClick={onToggle}
              disabled={item.status === "active" && usedNow}
              className={item.status === "active" ? "enabled:hover:text-amber-600" : "text-emerald-600 enabled:hover:text-emerald-700"}
            >
              <Power className="h-4 w-4" />
            </IconButton>
            <IconButton
              title={block || "Move to trash"}
              onClick={onDelete}
              disabled={Boolean(block)}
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

function SectionDetails({
  item,
  sessionName,
  classesPage,
  onEdit,
}: {
  item: SectionItem;
  sessionName?: string;
  classesPage: string;
  onEdit?: () => void;
}) {
  return (
    <div className="space-y-5 text-sm">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#eef0fd] text-base font-bold text-[#1a1d70]">
            {item.name.slice(0, 3)}
          </span>
          <div>
            <h3 className="text-lg font-semibold text-foreground">Section {item.name}</h3>
            <p className="text-xs text-muted-foreground">
              Display order {item.display_order ?? "not set"} · Added {formatDate(item.created_at)} · Updated {formatDate(item.updated_at)}
            </p>
          </div>
        </div>
        <StatusChip status={item.deleted_at ? "trashed" : item.status} />
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          ["Classes this session", item.classes.length],
          ["Students this session", item.student_count],
          ["Sessions used", item.sessions.length],
          ["Timetable periods", item.period_count],
        ].map(([label, value]) => (
          <div key={label} className="rounded-xl bg-muted/50 p-3">
            <p className="text-xl font-bold text-foreground">{value}</p>
            <p className="text-xs text-muted-foreground">{label}</p>
          </div>
        ))}
      </div>

      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2">
        <dt className="text-muted-foreground">Stream</dt>
        <dd>
          <StreamChip name={item.stream_name} />
        </dd>
        <dt className="text-muted-foreground">Description</dt>
        <dd className="text-foreground">{item.description || "—"}</dd>
        <dt className="text-muted-foreground">Sessions</dt>
        <dd className="text-foreground">{item.sessions.length ? item.sessions.join(", ") : "Not used in any session yet"}</dd>
      </dl>

      <div>
        <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          Classes {sessionName ? `in ${sessionName}` : "this session"}
        </p>
        {item.classes.length ? (
          <div className="flex flex-wrap gap-1.5">
            {item.classes.map((c) => (
              <span key={c.class_name} className="rounded-lg border border-border bg-background px-2.5 py-1 font-medium text-foreground">
                {classLabel(c.class_name)} <span className="font-normal text-muted-foreground">· {plural(c.student_count, "student")}</span>
              </span>
            ))}
          </div>
        ) : (
          <p className="text-muted-foreground">Not used by any class this session.</p>
        )}
      </div>

      {item.status === "inactive" && !item.deleted_at && (
        <p className="flex items-start gap-2 rounded-lg bg-amber-50 p-3 text-xs text-amber-800">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          Inactive sections aren't offered when linking sections to classes. Past sessions keep them.
        </p>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-4">
        <Link to={classesPage} className="text-sm font-medium text-primary underline-offset-2 hover:underline">
          Link to classes on the Classes page →
        </Link>
        {onEdit && (
          <button
            type="button"
            onClick={onEdit}
            className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:opacity-90"
          >
            <Pencil className="h-4 w-4" /> Edit section
          </button>
        )}
      </div>
    </div>
  );
}

function SectionFormModal({
  item,
  existing,
  streams,
  sessionName,
  onClose,
  onSaved,
}: {
  item: SectionItem | null;
  existing: SectionItem[];
  streams: StreamOption[];
  sessionName?: string;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const isEdit = Boolean(item);
  const [name, setName] = useState(item?.name ?? "");
  const [streamId, setStreamId] = useState(item?.stream_id ? String(item.stream_id) : "");
  const [status, setStatus] = useState<"active" | "inactive">(item?.status ?? "active");
  const [order, setOrder] = useState(item?.display_order ? String(item.display_order) : "");
  const [description, setDescription] = useState(item?.description ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const nextOrder = Math.max(0, ...existing.map((s) => s.display_order ?? 0)) + 1;

  // Live checks, with full details of the section that clashes.
  const duplicate = useMemo(() => {
    const value = normalize(name);
    if (!value) return null;
    return existing.find((s) => s.id !== item?.id && normalize(s.name) === value) ?? null;
  }, [name, existing, item]);

  const orderNumber = order.trim() === "" ? null : Number(order);
  const orderInvalid = orderNumber !== null && (!Number.isInteger(orderNumber) || orderNumber < 1 || orderNumber > 9999);
  const orderClash =
    orderNumber !== null && !orderInvalid ? (existing.find((s) => s.id !== item?.id && s.display_order === orderNumber) ?? null) : null;

  // Active streams, plus the current one even if it has since gone inactive.
  const streamChoices = streams.filter((s) => s.status === "active" || String(s.id) === streamId);
  const usedNow = Boolean(item && item.classes.length);
  const deactivateBlocked = isEdit && item?.status === "active" && status === "inactive" && usedNow;

  const unchanged =
    isEdit &&
    item &&
    name.trim().replace(/\s+/g, " ") === item.name &&
    streamId === (item.stream_id ? String(item.stream_id) : "") &&
    status === item.status &&
    order.trim() === (item.display_order ? String(item.display_order) : "") &&
    description.trim() === (item.description ?? "");

  const problem = !name.trim()
    ? "Section name is required."
    : duplicate
      ? duplicate.deleted_at
        ? `"${duplicate.name}" is in the trash. Restore it from the Trash tab instead of adding it again.`
        : `A section named "${duplicate.name}" already exists.`
      : orderInvalid
        ? "Display order must be a whole number from 1 to 9999."
        : orderClash
          ? `Display order ${orderNumber} is already used by "${orderClash.name}".`
          : deactivateBlocked
            ? "This section is used by classes this session, so it must stay active."
            : "";

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (problem) {
      setError(problem);
      return;
    }
    setError("");
    setSaving(true);
    const payload = {
      name: name.trim().replace(/\s+/g, " "),
      stream_id: streamId || null,
      status,
      description: description.trim(),
      ...(order.trim() ? { display_order: Number(order) } : {}),
    };
    try {
      if (isEdit && item) await api.post("/section/update-section", { id: item.id, ...payload });
      else await api.post("/section/add-section", payload);
      await onSaved();
    } catch {
      // The API client shows the server's message; keep the form open so nothing is lost.
    } finally {
      setSaving(false);
    }
  };

  const inputClass =
    "h-10 w-full rounded-lg border border-border bg-background px-3 text-sm focus:outline-none focus:ring-2 focus:ring-primary/30";

  return (
    <Modal isOpen onClose={saving ? () => {} : onClose} title={isEdit ? `Edit Section ${item?.name}` : "Add Section"}>
      <form onSubmit={handleSubmit} className="space-y-4">
        <label className="block">
          <span className="mb-1.5 flex justify-between text-sm font-medium text-foreground">
            <span>
              Section name <span className="text-red-500">*</span>
            </span>
            <span className="text-xs font-normal text-muted-foreground">
              {name.length}/{NAME_MAX}
            </span>
          </span>
          <input
            autoFocus
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              setError("");
            }}
            placeholder="e.g. A, B, Rose, Science"
            maxLength={NAME_MAX}
            className={inputClass}
          />
        </label>

        {duplicate && (
          <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800" role="status">
            <p className="mb-2 flex items-center gap-1.5 font-semibold">
              <AlertTriangle className="h-3.5 w-3.5" />
              Section "{duplicate.name}" already exists
            </p>
            <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
              <dt className="opacity-70">Status</dt>
              <dd className="font-medium capitalize">{duplicate.deleted_at ? "In trash" : duplicate.status}</dd>
              <dt className="opacity-70">Stream</dt>
              <dd className="font-medium">{duplicate.stream_name ?? "No stream"}</dd>
              <dt className="opacity-70">Display order</dt>
              <dd className="font-medium">{duplicate.display_order ?? "—"}</dd>
              <dt className="opacity-70">Classes</dt>
              <dd className="font-medium">
                {duplicate.classes.length
                  ? duplicate.classes.map((c) => classLabel(c.class_name)).join(", ")
                  : `None ${sessionName ? `in ${sessionName}` : "this session"}`}
              </dd>
            </dl>
            <p className="mt-2">
              {duplicate.deleted_at ? "Restore it from the Trash tab instead." : "Use a different name, or edit the existing section."}
            </p>
          </div>
        )}

        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block">
            <span className="mb-1.5 block text-sm font-medium text-foreground">Stream</span>
            <select value={streamId} onChange={(e) => setStreamId(e.target.value)} className={inputClass}>
              <option value="">No stream (general section)</option>
              {streamChoices.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                  {s.status === "inactive" ? " (inactive)" : ""}
                </option>
              ))}
            </select>
            <span className="mt-1 block text-xs text-muted-foreground">Usually only for class 11–12 sections.</span>
          </label>

          <label className="block">
            <span className="mb-1.5 block text-sm font-medium text-foreground">Display order</span>
            <input
              type="number"
              min={1}
              max={9999}
              value={order}
              onChange={(e) => {
                setOrder(e.target.value);
                setError("");
              }}
              placeholder={isEdit ? "Not set" : `Next free: ${nextOrder}`}
              aria-invalid={orderInvalid || Boolean(orderClash)}
              className={`${inputClass} ${orderInvalid || orderClash ? "border-red-400" : ""}`}
            />
            <span className={`mt-1 block text-xs ${orderClash || orderInvalid ? "text-red-600" : "text-muted-foreground"}`}>
              {orderInvalid
                ? "Whole number from 1 to 9999."
                : orderClash
                  ? `Already used by "${orderClash.name}"${orderClash.deleted_at ? " (in trash)" : ""}.`
                  : isEdit
                    ? "Leave as is to keep the place in the list."
                    : `Leave empty to put it last (${nextOrder}).`}
            </span>
          </label>
        </div>

        <label className="block">
          <span className="mb-1.5 block text-sm font-medium text-foreground">Status</span>
          <select value={status} onChange={(e) => setStatus(e.target.value as "active" | "inactive")} className={inputClass}>
            <option value="active">Active — offered when linking sections to classes</option>
            <option value="inactive" disabled={isEdit && item?.status === "active" && usedNow}>
              Inactive — hidden when linking{isEdit && item?.status === "active" && usedNow ? " (in use this session)" : ""}
            </option>
          </select>
        </label>

        <label className="block">
          <span className="mb-1.5 flex justify-between text-sm font-medium text-foreground">
            <span>Description</span>
            <span className="text-xs font-normal text-muted-foreground">
              {description.length}/{DESCRIPTION_MAX}
            </span>
          </span>
          <textarea
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            maxLength={DESCRIPTION_MAX}
            rows={2}
            placeholder="Optional note, e.g. Morning shift"
            className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/30"
          />
        </label>

        {isEdit && item && item.classes.length > 0 && (
          <p className="rounded-lg bg-muted/50 p-3 text-xs text-muted-foreground">
            Used by {item.classes.map((c) => classLabel(c.class_name)).join(", ")} {sessionName ? `in ${sessionName}` : "this session"}. A new
            name shows everywhere this section appears, past sessions included.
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
            disabled={saving || Boolean(problem) || Boolean(unchanged)}
            title={problem || (unchanged ? "Nothing changed" : undefined)}
            className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:opacity-90 disabled:opacity-50"
          >
            {saving && <LoaderCircle className="h-4 w-4 animate-spin" />}
            {isEdit ? "Save Changes" : "Add Section"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

export default Sections;
