import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { AlertTriangle, Eye, GraduationCap, Layers, LoaderCircle, Pencil, Plus, RotateCcw, Search, Trash2, Users } from "lucide-react";
import api from "@/lib/api";
import { Modal } from "@/components/common/Modal";
import { ConfirmModal } from "@/components/common/ConfirmModal";
import { Breadcrumb } from "@/components/common/Breadcrumb";
import { PageHeader } from "@/components/common/PageHeader";
import { StatusTabs, StatusTabOption } from "@/components/common/StatusTabs";
import { ListingSkeleton } from "@/components/tables/ListingSkeleton";
import useStream from "@/hooks/useStream";
import { useAppSelector } from "../../redux/hooks";

/* ------------------------------------------------------------------ */
/* Types and helpers                                                   */
/* ------------------------------------------------------------------ */

type StreamItem = {
  id: number;
  name: string;
  status: "active" | "inactive";
  created_at?: string;
  updated_at?: string;
  deleted_at?: string | null;
  sections: { id: number; name: string; status: string | null }[];
  classes: string[];
  student_count: number;
};

type StatusFilter = "all" | "active" | "inactive" | "trash";

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
const normalize = (value: string) => value.trim().replace(/\s+/g, " ").toLowerCase();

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

/* ------------------------------------------------------------------ */
/* Page                                                                */
/* ------------------------------------------------------------------ */

const Streams = () => {
  const { getStreams } = useStream();
  const location = useLocation();
  const sectionPage = location.pathname.replace(/\/streams\/?$/, "/section");
  const sessionName = useAppSelector(
    (state) => (state as { academicYear?: { selectedAcademicYear?: { name?: string } | null } }).academicYear?.selectedAcademicYear?.name,
  );

  const [streams, setStreams] = useState<StreamItem[]>([]);
  const [trash, setTrash] = useState<StreamItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");

  const [formItem, setFormItem] = useState<StreamItem | "new" | null>(null);
  const [viewItem, setViewItem] = useState<StreamItem | null>(null);
  const [deleteItem, setDeleteItem] = useState<StreamItem | null>(null);
  const [restoreItem, setRestoreItem] = useState<StreamItem | null>(null);
  const [permanentDeleteItem, setPermanentDeleteItem] = useState<StreamItem | null>(null);

  const load = useCallback(async () => {
    setIsLoading(true);
    try {
      const [live, trashed] = await Promise.all([
        api.get("/stream/overview", { params: { status: "all" } }),
        api.get("/stream/overview", { params: { status: "trash" } }),
      ]);
      setStreams(Array.isArray(live.data?.data) ? live.data.data : []);
      setTrash(Array.isArray(trashed.data?.data) ? trashed.data.data : []);
    } catch (error) {
      console.error("Failed to load streams:", error);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  // Keep the shared redux list (used by the Sections page) in step.
  const reload = async () => {
    await Promise.all([load(), getStreams("all")]);
  };

  const statusTabs: StatusTabOption<StatusFilter>[] = [
    { value: "all", label: "All", count: streams.length },
    { value: "active", label: "Active", count: streams.filter((s) => s.status === "active").length },
    { value: "inactive", label: "Inactive", count: streams.filter((s) => s.status === "inactive").length },
    { value: "trash", label: "Trash", count: trash.length },
  ];

  const visible = useMemo(() => {
    const base =
      statusFilter === "trash" ? trash : statusFilter === "all" ? streams : streams.filter((s) => s.status === statusFilter);
    const keyword = search.trim().toLowerCase();
    if (!keyword) return base;
    return base.filter(
      (s) =>
        s.name.toLowerCase().includes(keyword) ||
        s.sections.some((sec) => sec.name.toLowerCase().includes(keyword)) ||
        s.classes.some((c) => c.toLowerCase().includes(keyword)),
    );
  }, [streams, trash, statusFilter, search]);

  const totals = useMemo(
    () => ({
      streams: streams.length,
      active: streams.filter((s) => s.status === "active").length,
      sections: streams.reduce((sum, s) => sum + s.sections.length, 0),
      students: streams.reduce((sum, s) => sum + s.student_count, 0),
    }),
    [streams],
  );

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

  return (
    <div>
      <Breadcrumb items={[{ label: "Streams" }]} />

      <PageHeader
        title="Streams"
        description="Streams such as Science, Commerce and Humanities group the senior sections (usually classes 11 and 12). Link a stream to a section on the Sections page."
        action={
          <button
            type="button"
            onClick={() => setFormItem("new")}
            className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-opacity hover:opacity-90"
            data-testid="add-stream-btn"
          >
            <Plus className="h-4 w-4" />
            Add Stream
          </button>
        }
      />

      {!isLoading && (
        <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
          <SummaryTile icon={<GraduationCap className="h-5 w-5" />} label="Streams" value={totals.streams} tone="indigo" />
          <SummaryTile icon={<GraduationCap className="h-5 w-5" />} label="Active streams" value={totals.active} tone="emerald" />
          <SummaryTile icon={<Layers className="h-5 w-5" />} label="Sections linked" value={totals.sections} tone="violet" />
          <SummaryTile
            icon={<Users className="h-5 w-5" />}
            label={`Students${sessionName ? ` in ${sessionName}` : " this session"}`}
            value={totals.students}
            tone="slate"
          />
        </div>
      )}

      <div className="overflow-hidden rounded-xl border border-border bg-card">
        <div className="flex flex-col gap-3 border-b border-border p-4 lg:flex-row lg:items-center lg:gap-6">
          <div className="relative w-full lg:max-w-sm">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <input
              type="search"
              placeholder="Search stream, section or class..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="h-9 w-full rounded-lg bg-muted pl-9 pr-4 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/30"
              data-testid="streams-search"
            />
          </div>
          <StatusTabs options={statusTabs} value={statusFilter} onChange={setStatusFilter} disabled={isLoading} className="lg:ml-auto" />
        </div>

        {isLoading ? (
          <div className="px-6">
            <ListingSkeleton columns={4} rows={4} />
          </div>
        ) : visible.length === 0 ? (
          <div className="flex flex-col items-center gap-3 px-6 py-12 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-full bg-muted">
              <GraduationCap className="h-6 w-6 text-muted-foreground" />
            </div>
            <p className="text-sm text-muted-foreground">
              {search ? `No streams match "${search}".` : statusFilter === "trash" ? "Trash is empty." : "No streams here yet."}
            </p>
            {!search && statusFilter !== "trash" && (
              <button type="button" onClick={() => setFormItem("new")} className="text-sm font-medium text-primary hover:underline">
                Add the first stream
              </button>
            )}
          </div>
        ) : (
          <ul className="divide-y divide-border">
            {visible.map((item) => (
              <StreamRow
                key={item.id}
                item={item}
                inTrash={statusFilter === "trash"}
                onView={() => setViewItem(item)}
                onEdit={() => setFormItem(item)}
                onDelete={() => setDeleteItem(item)}
                onRestore={() => setRestoreItem(item)}
                onPermanentDelete={() => setPermanentDeleteItem(item)}
              />
            ))}
          </ul>
        )}

        <div className="border-t border-border px-6 py-3 text-sm text-muted-foreground">
          Showing {visible.length} of {statusFilter === "trash" ? trash.length : streams.length} streams
        </div>
      </div>

      {formItem && (
        <StreamFormModal
          item={formItem === "new" ? null : formItem}
          existing={[...streams, ...trash]}
          onClose={() => setFormItem(null)}
          onSaved={async () => {
            setFormItem(null);
            await reload();
          }}
        />
      )}

      <Modal isOpen={!!viewItem} onClose={() => setViewItem(null)} title="Stream Details" size="lg">
        {viewItem && (
          <StreamDetails
            item={viewItem}
            sectionPage={sectionPage}
            onEdit={
              statusFilter === "trash"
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
        isOpen={!!deleteItem}
        onClose={() => setDeleteItem(null)}
        onConfirm={() => runAndReload(() => api.delete(`/stream/delete-stream/${deleteItem!.id}`), () => setDeleteItem(null))}
        title="Move stream to trash"
        description={`Move "${deleteItem?.name ?? ""}" to the trash? You can restore it later from the Trash tab.`}
        confirmLabel="Move to Trash"
      />

      <ConfirmModal
        isOpen={!!restoreItem}
        onClose={() => setRestoreItem(null)}
        onConfirm={() => runAndReload(() => api.patch(`/stream/restore-stream/${restoreItem!.id}`), () => setRestoreItem(null))}
        title="Restore stream"
        description={`Restore "${restoreItem?.name ?? ""}"? It will appear in the stream lists again.`}
        confirmLabel="Restore"
      />

      <ConfirmModal
        isOpen={!!permanentDeleteItem}
        onClose={() => setPermanentDeleteItem(null)}
        onConfirm={() =>
          runAndReload(() => api.delete(`/stream/hard-delete-stream/${permanentDeleteItem!.id}`), () => setPermanentDeleteItem(null))
        }
        title="Delete stream permanently"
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

function StreamRow({
  item,
  inTrash,
  onView,
  onEdit,
  onDelete,
  onRestore,
  onPermanentDelete,
}: {
  item: StreamItem;
  inTrash: boolean;
  onView: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onRestore: () => void;
  onPermanentDelete: () => void;
}) {
  const inUse = item.sections.length > 0;

  return (
    <li className="flex flex-col gap-3 px-5 py-3.5 transition-colors hover:bg-muted/30 md:flex-row md:items-center md:gap-5">
      <div className="flex min-w-0 items-center gap-3 md:w-56">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-violet-50 text-violet-700">
          <GraduationCap className="h-4 w-4" />
        </span>
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <button type="button" onClick={onView} className="truncate text-left text-sm font-semibold text-foreground hover:underline">
              {item.name}
            </button>
            {!inTrash && <StatusChip status={item.status} />}
          </div>
          <p className="truncate text-xs text-muted-foreground">
            {inTrash ? `Deleted ${formatDate(item.deleted_at)}` : `Added ${formatDate(item.created_at)}`}
          </p>
        </div>
      </div>

      {/* Where it is used */}
      <div className="min-w-0 flex-1 space-y-1 text-xs">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-muted-foreground">Sections:</span>
          {item.sections.length ? (
            item.sections.map((s) => (
              <span key={s.id} className="rounded-md border border-violet-200 bg-violet-50/50 px-1.5 py-0.5 font-medium text-violet-800">
                {s.name}
              </span>
            ))
          ) : (
            <span className="text-muted-foreground">none</span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-muted-foreground">Classes this session:</span>
          <span className="font-medium text-foreground">{item.classes.length ? item.classes.join(", ") : "none"}</span>
        </div>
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
              title={inUse ? "Still linked to sections; can't delete permanently" : "Delete permanently"}
              onClick={onPermanentDelete}
              disabled={inUse}
              className="enabled:hover:bg-red-50 enabled:hover:text-red-600"
            >
              <Trash2 className="h-4 w-4" />
            </IconButton>
          </>
        ) : (
          <>
            <IconButton title="View" onClick={onView}>
              <Eye className="h-4 w-4" />
            </IconButton>
            <IconButton title="Edit" onClick={onEdit}>
              <Pencil className="h-4 w-4" />
            </IconButton>
            <IconButton
              title={
                inUse
                  ? `Used by ${plural(item.sections.length, "section")}. Change their stream first, or mark this stream inactive.`
                  : "Move to trash"
              }
              onClick={onDelete}
              disabled={inUse}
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

function StreamDetails({ item, sectionPage, onEdit }: { item: StreamItem; sectionPage: string; onEdit?: () => void }) {
  return (
    <div className="space-y-5 text-sm">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-violet-50 text-violet-700">
            <GraduationCap className="h-5 w-5" />
          </span>
          <div>
            <h3 className="text-lg font-semibold text-foreground">{item.name}</h3>
            <p className="text-xs text-muted-foreground">
              Added {formatDate(item.created_at)} · Updated {formatDate(item.updated_at)}
            </p>
          </div>
        </div>
        <StatusChip status={item.deleted_at ? "trashed" : item.status} />
      </div>

      <div className="grid grid-cols-3 gap-3">
        {[
          ["Sections", item.sections.length],
          ["Classes this session", item.classes.length],
          ["Students this session", item.student_count],
        ].map(([label, value]) => (
          <div key={label} className="rounded-xl bg-muted/50 p-3">
            <p className="text-xl font-bold text-foreground">{value}</p>
            <p className="text-xs text-muted-foreground">{label}</p>
          </div>
        ))}
      </div>

      <div>
        <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Sections using this stream</p>
        {item.sections.length ? (
          <div className="flex flex-wrap gap-1.5">
            {item.sections.map((s) => (
              <span key={s.id} className="inline-flex items-center gap-1.5 rounded-lg border border-violet-200 bg-violet-50/50 px-2.5 py-1 font-medium text-violet-800">
                {s.name}
                {s.status === "inactive" && <span className="text-[11px] text-slate-500">(inactive)</span>}
              </span>
            ))}
          </div>
        ) : (
          <p className="text-muted-foreground">No section uses this stream yet.</p>
        )}
      </div>

      <div>
        <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Classes this session</p>
        <p className="text-foreground">{item.classes.length ? item.classes.join(", ") : "Not used by any class this session."}</p>
      </div>

      {item.status === "inactive" && !item.deleted_at && (
        <p className="flex items-start gap-2 rounded-lg bg-amber-50 p-3 text-xs text-amber-800">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          Inactive streams can't be chosen for new sections. Existing sections keep it.
        </p>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-4">
        <Link to={sectionPage} className="text-sm font-medium text-primary underline-offset-2 hover:underline">
          Manage sections →
        </Link>
        {onEdit && (
          <button
            type="button"
            onClick={onEdit}
            className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:opacity-90"
          >
            <Pencil className="h-4 w-4" /> Edit stream
          </button>
        )}
      </div>
    </div>
  );
}

function StreamFormModal({
  item,
  existing,
  onClose,
  onSaved,
}: {
  item: StreamItem | null;
  existing: StreamItem[];
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const isEdit = Boolean(item);
  const [name, setName] = useState(item?.name ?? "");
  const [status, setStatus] = useState<"active" | "inactive">(item?.status ?? "active");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  // Live duplicate check, with full details of the stream that already has the name.
  const duplicate = useMemo(() => {
    const value = normalize(name);
    if (!value) return null;
    return existing.find((s) => s.id !== item?.id && normalize(s.name) === value) ?? null;
  }, [name, existing, item]);

  const unchanged = isEdit && item && normalize(name) === normalize(item.name) && name.trim() === item.name && status === item.status;

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    const clean = name.trim().replace(/\s+/g, " ");
    if (!clean) {
      setError("Stream name is required.");
      return;
    }
    if (duplicate) {
      setError(
        duplicate.deleted_at
          ? `"${duplicate.name}" is in the trash. Restore it from the Trash tab instead of creating it again.`
          : `A stream named "${duplicate.name}" already exists.`,
      );
      return;
    }

    setError("");
    setSaving(true);
    try {
      if (isEdit && item) {
        await api.post("/stream/update-stream", { id: item.id, name: clean, status });
      } else {
        await api.post("/stream/add-stream", { name: clean, status });
      }
      await onSaved();
    } catch {
      // The API client shows the server's message; keep the form open so nothing is lost.
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal isOpen onClose={saving ? () => {} : onClose} title={isEdit ? `Edit ${item?.name}` : "Add Stream"}>
      <form onSubmit={handleSubmit} className="space-y-4">
        <label className="block">
          <span className="mb-1.5 block text-sm font-medium text-foreground">
            Stream name <span className="text-red-500">*</span>
          </span>
          <input
            autoFocus
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              setError("");
            }}
            placeholder="e.g. Science, Commerce, Humanities"
            maxLength={50}
            className="h-10 w-full rounded-lg border border-border bg-background px-3 text-sm focus:outline-none focus:ring-2 focus:ring-primary/30"
          />
        </label>

        {duplicate && (
          <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800" role="status">
            <p className="mb-2 flex items-center gap-1.5 font-semibold">
              <AlertTriangle className="h-3.5 w-3.5" />
              Stream "{duplicate.name}" already exists
            </p>
            <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
              <dt className="opacity-70">Status</dt>
              <dd className="font-medium capitalize">{duplicate.deleted_at ? "In trash" : duplicate.status}</dd>
              <dt className="opacity-70">Sections</dt>
              <dd className="font-medium">{duplicate.sections.length ? duplicate.sections.map((s) => s.name).join(", ") : "None"}</dd>
              <dt className="opacity-70">Classes</dt>
              <dd className="font-medium">{duplicate.classes.length ? duplicate.classes.join(", ") : "None this session"}</dd>
            </dl>
            <p className="mt-2">
              {duplicate.deleted_at ? "Restore it from the Trash tab instead." : "Use a different name, or edit the existing stream."}
            </p>
          </div>
        )}

        <label className="block">
          <span className="mb-1.5 block text-sm font-medium text-foreground">Status</span>
          <select
            value={status}
            onChange={(e) => setStatus(e.target.value as "active" | "inactive")}
            className="h-10 w-full rounded-lg border border-border bg-background px-3 text-sm focus:outline-none focus:ring-2 focus:ring-primary/30"
          >
            <option value="active">Active — can be chosen for sections</option>
            <option value="inactive">Inactive — hidden when choosing a stream</option>
          </select>
        </label>

        {isEdit && item && item.sections.length > 0 && (
          <p className="rounded-lg bg-muted/50 p-3 text-xs text-muted-foreground">
            Used by {plural(item.sections.length, "section")} ({item.sections.map((s) => s.name).join(", ")}). A new name shows
            everywhere these sections appear.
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
            disabled={saving || Boolean(duplicate) || !name.trim() || Boolean(unchanged)}
            className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:opacity-90 disabled:opacity-50"
          >
            {saving && <LoaderCircle className="h-4 w-4 animate-spin" />}
            {isEdit ? "Save Changes" : "Add Stream"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

export default Streams;
