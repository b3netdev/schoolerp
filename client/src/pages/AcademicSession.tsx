import { useCallback, useEffect, useMemo, useState } from "react";
import {
  CalendarDays,
  CalendarRange,
  CheckCircle2,
  Eye,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Star,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { FormModal, FieldDef, FormValues } from "@/components/common/FormModal";
import { ConfirmModal } from "@/components/common/ConfirmModal";
import { Modal } from "@/components/common/Modal";
import { Breadcrumb } from "@/components/common/Breadcrumb";
import { PageHeader } from "@/components/common/PageHeader";
import { StatusTabs, StatusTabOption } from "@/components/common/StatusTabs";
import { ListingSkeleton } from "@/components/tables/ListingSkeleton";
import useAcademicSession from "@/hooks/useAcademicSession";

/* ------------------------------------------------------------------ */
/* Types & helpers                                                     */
/* ------------------------------------------------------------------ */

type Session = {
  id: number;
  name: string;
  start: string; // YYYY-MM-DD
  end: string; // YYYY-MM-DD
  status: "active" | "inactive";
  isDefault: boolean;
  description: string;
};

type StatusFilter = "all" | "active" | "inactive" | "trash";

const DAY_MS = 24 * 60 * 60 * 1000;

const pad = (n: number) => String(n).padStart(2, "0");

/**
 * The API may send a plain date ("2026-04-01") or a timestamp the server built
 * from a local-midnight Date ("2026-03-31T18:30:00.000Z"). Reading the timestamp
 * with local getters gives back the intended calendar day in both cases.
 */
function toYmd(value: unknown): string {
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const date = new Date(String(value ?? ""));
  if (Number.isNaN(date.getTime())) return "";
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** Local-midnight Date for a YYYY-MM-DD string. */
function ymdToDate(ymd: string): Date {
  const [y, m, d] = ymd.split("-").map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

function todayYmd(): string {
  return toYmd(new Date());
}

function formatDate(ymd: string): string {
  if (!ymd) return "-";
  return ymdToDate(ymd).toLocaleDateString(undefined, {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

function durationLabel(start: string, end: string): string {
  if (!start || !end) return "-";
  const days = Math.round((ymdToDate(end).getTime() - ymdToDate(start).getTime()) / DAY_MS) + 1;
  const months = Math.round(days / 30.44);
  return months >= 1 ? `${months} month${months === 1 ? "" : "s"}` : `${days} day${days === 1 ? "" : "s"}`;
}

type Phase = "upcoming" | "running" | "completed";

function phaseOf(session: Session, today: string): Phase {
  if (today < session.start) return "upcoming";
  if (today > session.end) return "completed";
  return "running";
}

/** Share of the session that has passed (0–100), plus days left. */
function progressOf(session: Session, today: string): { percent: number; daysLeft: number } {
  const start = ymdToDate(session.start).getTime();
  const end = ymdToDate(session.end).getTime();
  const now = ymdToDate(today).getTime();
  const total = Math.max(1, end - start);
  const percent = Math.min(100, Math.max(0, ((now - start) / total) * 100));
  const daysLeft = Math.max(0, Math.round((end - now) / DAY_MS));
  return { percent, daysLeft };
}

function normalize(raw: Record<string, unknown>): Session {
  return {
    id: Number(raw.id),
    name: String(raw.name ?? ""),
    start: toYmd(raw.start_date),
    end: toYmd(raw.end_date),
    status: raw.status === "inactive" ? "inactive" : "active",
    isDefault: raw.default_session === true || raw.default_session === "true",
    description: String(raw.description ?? ""),
  };
}

/** Suggests the next session after the latest one (same length, starting the day after). */
function suggestNext(sessions: Session[]): FormValues {
  const latest = [...sessions].sort((a, b) => b.end.localeCompare(a.end))[0];
  if (!latest) {
    const year = new Date().getFullYear();
    return {
      name: `${year}-${year + 1}`,
      start_date: `${year}-04-01`,
      end_date: `${year + 1}-03-31`,
      status: "active",
      default_session: false,
      description: "",
    };
  }

  const start = ymdToDate(latest.end);
  start.setDate(start.getDate() + 1);
  const lengthMs = ymdToDate(latest.end).getTime() - ymdToDate(latest.start).getTime();
  const end = new Date(start.getTime() + lengthMs);
  const startYmd = toYmd(start);
  const endYmd = toYmd(end);

  return {
    name: `${start.getFullYear()}-${end.getFullYear()}`,
    start_date: startYmd,
    end_date: endYmd,
    status: "active",
    default_session: false,
    description: "",
  };
}

const fields: FieldDef[] = [
  { key: "name", label: "Session Name", required: true, placeholder: "e.g. 2026-2027" },
  {
    key: "status",
    label: "Status",
    type: "select",
    options: [
      { label: "Active", value: "active" },
      { label: "Inactive", value: "inactive" },
    ],
  },
  { key: "start_date", label: "Start Date", required: true, type: "date" },
  { key: "end_date", label: "End Date", required: true, type: "date" },
  {
    key: "default_session",
    label: "Make this the default session (used when people log in)",
    type: "checkbox",
    options: [{ label: "Yes", value: true }],
  },
  {
    key: "description",
    label: "Description",
    placeholder: "Optional notes about this session",
    type: "textarea",
  },
];

/** Returns an error message, or null when the form values are fine. */
function validateForm(values: FormValues): string | null {
  const name = String(values.name ?? "").trim();
  const start = String(values.start_date ?? "");
  const end = String(values.end_date ?? "");
  if (!name) return "Session name is required";
  if (!start || !end) return "Start and end dates are required";
  if (end <= start) return "End date must be after the start date";
  if (values.default_session === true && values.status === "inactive") {
    return "The default session must be active";
  }
  return null;
}

/* ------------------------------------------------------------------ */
/* Page                                                                */
/* ------------------------------------------------------------------ */

const AcademicSession = () => {
  const {
    getAcademicSessions,
    addAcademicSession,
    updateAcademicSession,
    deleteAcademicSession,
    restoreAcademicSession,
    permanentDeleteAcademicSession,
    setDefaultAcademicSession,
  } = useAcademicSession();

  const [sessions, setSessions] = useState<Session[]>([]);
  const [trash, setTrash] = useState<Session[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [saving, setSaving] = useState(false);

  const [addOpen, setAddOpen] = useState(false);
  const [editItem, setEditItem] = useState<Session | null>(null);
  const [viewItem, setViewItem] = useState<Session | null>(null);
  const [deleteItem, setDeleteItem] = useState<Session | null>(null);
  const [restoreItem, setRestoreItem] = useState<Session | null>(null);
  const [permanentDeleteItem, setPermanentDeleteItem] = useState<Session | null>(null);
  const [defaultItem, setDefaultItem] = useState<Session | null>(null);

  const today = todayYmd();

  const load = useCallback(async () => {
    setIsLoading(true);
    try {
      const [live, trashed] = await Promise.all([
        getAcademicSessions("all"),
        getAcademicSessions("trash"),
      ]);
      const toList = (response: unknown) => {
        const data = (response as { data?: unknown })?.data;
        return Array.isArray(data) ? (data as Record<string, unknown>[]).map(normalize) : [];
      };
      setSessions(toList(live).sort((a, b) => b.start.localeCompare(a.start)));
      setTrash(toList(trashed).sort((a, b) => b.start.localeCompare(a.start)));
    } finally {
      setIsLoading(false);
    }
  }, [getAcademicSessions]);

  useEffect(() => {
    void load();
  }, [load]);

  const defaultSession = sessions.find((session) => session.isDefault) ?? null;
  const activeCount = sessions.filter((session) => session.status === "active").length;

  const statusTabs: StatusTabOption<StatusFilter>[] = [
    { value: "all", label: "All", count: sessions.length },
    { value: "active", label: "Active", count: activeCount },
    { value: "inactive", label: "Inactive", count: sessions.length - activeCount },
    { value: "trash", label: "Trash", count: trash.length },
  ];

  const visible = useMemo(() => {
    const source =
      statusFilter === "trash"
        ? trash
        : statusFilter === "all"
          ? sessions
          : sessions.filter((session) => session.status === statusFilter);
    const keyword = search.trim().toLowerCase();
    if (!keyword) return source;
    return source.filter(
      (session) =>
        session.name.toLowerCase().includes(keyword) ||
        session.description.toLowerCase().includes(keyword),
    );
  }, [sessions, trash, statusFilter, search]);

  /* ---------------------------- actions ---------------------------- */

  const toPayload = (values: FormValues) => ({
    name: String(values.name ?? "").trim(),
    start_date: String(values.start_date ?? ""),
    end_date: String(values.end_date ?? ""),
    status: String(values.status || "active"),
    default_session: values.default_session === true,
    description: String(values.description ?? "").trim(),
  });

  const handleAdd = async (values: FormValues) => {
    const error = validateForm(values);
    if (error) return void toast.error(error);

    setSaving(true);
    try {
      const result = await addAcademicSession(toPayload(values));
      if (result?.success) {
        setAddOpen(false);
        await load();
      }
    } finally {
      setSaving(false);
    }
  };

  const handleEdit = async (values: FormValues) => {
    if (!editItem) return;
    const error = validateForm(values);
    if (error) return void toast.error(error);

    setSaving(true);
    try {
      const payload = toPayload(values);
      const result = await updateAcademicSession({
        id: editItem.id,
        ...payload,
        // Only send the flag when turning it on; it is switched off by picking another default.
        default_session: payload.default_session && !editItem.isDefault ? true : undefined,
      });
      if (result?.success) {
        setEditItem(null);
        await load();
      }
    } finally {
      setSaving(false);
    }
  };

  const runAndReload = async (work: () => Promise<unknown>, close: () => void) => {
    const result = await work();
    close();
    if (result) await load();
  };

  const editInitialValues: FormValues | undefined = editItem
    ? {
        name: editItem.name,
        start_date: editItem.start,
        end_date: editItem.end,
        status: editItem.status,
        default_session: editItem.isDefault,
        description: editItem.description,
      }
    : undefined;

  const addInitialValues = useMemo(() => suggestNext(sessions), [sessions]);

  /* ----------------------------- render ---------------------------- */

  return (
    <div>
      <Breadcrumb items={[{ label: "Academic Sessions" }]} />

      <PageHeader
        title="Academic Sessions"
        description="Each school year is a session. The default session is the one everyone works in after logging in."
        action={
          <button
            onClick={() => setAddOpen(true)}
            className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-opacity hover:opacity-90"
            data-testid="add-academic-session-btn"
            type="button"
          >
            <Plus className="h-4 w-4" />
            Add Session
          </button>
        }
      />

      {/* Current default session */}
      {!isLoading && (
        <DefaultSessionCard
          session={defaultSession}
          today={today}
          onAdd={() => setAddOpen(true)}
        />
      )}

      <div className="overflow-hidden rounded-xl border border-border bg-card">
        <div className="flex flex-col gap-3 border-b border-border p-4 lg:flex-row lg:items-center lg:gap-6">
          <div className="relative w-full lg:max-w-sm">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <input
              type="search"
              placeholder="Search sessions..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="h-9 w-full rounded-lg bg-muted pl-9 pr-4 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/30"
              data-testid="academic-sessions-search"
            />
          </div>

          <StatusTabs
            options={statusTabs}
            value={statusFilter}
            onChange={setStatusFilter}
            disabled={isLoading}
            className="lg:ml-auto"
          />
        </div>

        {isLoading ? (
          <div className="px-6">
            <ListingSkeleton columns={5} rows={3} />
          </div>
        ) : visible.length === 0 ? (
          <EmptyState
            message={
              search
                ? `No sessions match "${search}".`
                : statusFilter === "trash"
                  ? "Trash is empty."
                  : "No academic sessions yet."
            }
            onAdd={statusFilter !== "trash" && !search ? () => setAddOpen(true) : undefined}
          />
        ) : (
          <ul className="divide-y divide-border">
            {visible.map((session) => (
              <SessionRow
                key={session.id}
                session={session}
                today={today}
                inTrash={statusFilter === "trash"}
                onView={() => setViewItem(session)}
                onEdit={() => setEditItem(session)}
                onMakeDefault={() => setDefaultItem(session)}
                onDelete={() => setDeleteItem(session)}
                onRestore={() => setRestoreItem(session)}
                onPermanentDelete={() => setPermanentDeleteItem(session)}
              />
            ))}
          </ul>
        )}

        <div className="border-t border-border px-6 py-3 text-sm text-muted-foreground">
          Showing {visible.length} of {statusFilter === "trash" ? trash.length : sessions.length} sessions
        </div>
      </div>

      {/* Add / edit */}
      <FormModal
        isOpen={addOpen}
        onClose={() => setAddOpen(false)}
        onSubmit={handleAdd}
        title="Add Academic Session"
        fields={fields}
        initialValues={addInitialValues}
        submitLabel="Add Session"
        isSubmitting={saving}
      />

      <FormModal
        isOpen={!!editItem}
        onClose={() => setEditItem(null)}
        onSubmit={handleEdit}
        title="Edit Academic Session"
        fields={fields}
        initialValues={editInitialValues}
        submitLabel="Save Changes"
        isSubmitting={saving}
      />

      {/* View */}
      <Modal isOpen={!!viewItem} onClose={() => setViewItem(null)} title="Academic Session" size="lg">
        {viewItem && (
          <SessionDetails
            session={viewItem}
            today={today}
            inTrash={trash.some((item) => item.id === viewItem.id)}
            onEdit={() => {
              setEditItem(viewItem);
              setViewItem(null);
            }}
            onMakeDefault={() => {
              setDefaultItem(viewItem);
              setViewItem(null);
            }}
          />
        )}
      </Modal>

      {/* Confirmations */}
      <ConfirmModal
        isOpen={!!defaultItem}
        onClose={() => setDefaultItem(null)}
        onConfirm={() =>
          runAndReload(
            () => setDefaultAcademicSession(defaultItem!.id),
            () => setDefaultItem(null),
          )
        }
        title="Make Default Session"
        description={`Make "${defaultItem?.name ?? ""}" the default session? Everyone will work in this session the next time they log in.${
          defaultSession ? ` "${defaultSession.name}" will no longer be the default.` : ""
        }`}
        confirmLabel="Make Default"
      />

      <ConfirmModal
        isOpen={!!deleteItem}
        onClose={() => setDeleteItem(null)}
        onConfirm={() =>
          runAndReload(
            () => deleteAcademicSession(deleteItem!.id),
            () => setDeleteItem(null),
          )
        }
        title="Move Session to Trash"
        description={`Move "${deleteItem?.name ?? ""}" to the trash? You can restore it from the Trash tab later.`}
        confirmLabel="Move to Trash"
      />

      <ConfirmModal
        isOpen={!!restoreItem}
        onClose={() => setRestoreItem(null)}
        onConfirm={() =>
          runAndReload(
            () => restoreAcademicSession(restoreItem!.id),
            () => setRestoreItem(null),
          )
        }
        title="Restore Session"
        description={`Restore "${restoreItem?.name ?? ""}"? It comes back with its previous status, but not as the default session.`}
        confirmLabel="Restore"
      />

      <ConfirmModal
        isOpen={!!permanentDeleteItem}
        onClose={() => setPermanentDeleteItem(null)}
        onConfirm={() =>
          runAndReload(
            () => permanentDeleteAcademicSession(permanentDeleteItem!.id),
            () => setPermanentDeleteItem(null),
          )
        }
        title="Permanently Delete Session"
        description={`Permanently delete "${permanentDeleteItem?.name ?? ""}"? This cannot be undone. Sessions that still have classes, students, exams or other records cannot be deleted.`}
        confirmLabel="Delete Permanently"
        variant="danger"
      />
    </div>
  );
};

export default AcademicSession;

/* ------------------------------------------------------------------ */
/* Pieces                                                              */
/* ------------------------------------------------------------------ */

const PHASE_STYLES: Record<Phase, { label: string; className: string }> = {
  running: { label: "In progress", className: "bg-emerald-50 text-emerald-700 ring-emerald-200" },
  upcoming: { label: "Upcoming", className: "bg-sky-50 text-sky-700 ring-sky-200" },
  completed: { label: "Completed", className: "bg-slate-100 text-slate-600 ring-slate-200" },
};

function Chip({ className, children }: { className: string; children: React.ReactNode }) {
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ${className}`}>
      {children}
    </span>
  );
}

function StatusChip({ status }: { status: Session["status"] }) {
  return status === "active" ? (
    <Chip className="bg-emerald-50 text-emerald-700 ring-emerald-200">Active</Chip>
  ) : (
    <Chip className="bg-slate-100 text-slate-600 ring-slate-200">Inactive</Chip>
  );
}

function DefaultSessionCard({
  session,
  today,
  onAdd,
}: {
  session: Session | null;
  today: string;
  onAdd: () => void;
}) {
  if (!session) {
    return (
      <div className="mb-5 flex flex-col gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800 sm:flex-row sm:items-center sm:justify-between">
        <p>
          <span className="font-semibold">No default session is set.</span> Nobody can log in until one
          session is marked as the default.
        </p>
        <button
          type="button"
          onClick={onAdd}
          className="shrink-0 rounded-lg bg-amber-600 px-3 py-1.5 font-medium text-white hover:bg-amber-700"
        >
          Add a session
        </button>
      </div>
    );
  }

  const phase = phaseOf(session, today);
  const { percent, daysLeft } = progressOf(session, today);

  return (
    <div className="mb-5 overflow-hidden rounded-xl bg-gradient-to-r from-[#1a1d70] via-[#272b88] to-[#383dab] p-5 text-white shadow-lg shadow-[#1a1d70]/20">
      <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
        <div className="flex items-center gap-4">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-white/15">
            <CalendarRange className="h-6 w-6" />
          </div>
          <div>
            <p className="text-xs font-medium uppercase tracking-wider text-white/70">Default session</p>
            <h2 className="text-xl font-bold">{session.name}</h2>
            <p className="text-sm text-white/80">
              {formatDate(session.start)} – {formatDate(session.end)} · {durationLabel(session.start, session.end)}
            </p>
          </div>
        </div>

        <div className="w-full md:max-w-xs">
          <div className="mb-1.5 flex items-center justify-between text-xs text-white/80">
            <span>
              {phase === "running"
                ? `${Math.round(percent)}% complete`
                : phase === "upcoming"
                  ? "Not started yet"
                  : "Session has ended"}
            </span>
            <span>
              {phase === "running"
                ? `${daysLeft} day${daysLeft === 1 ? "" : "s"} left`
                : phase === "upcoming"
                  ? `Starts ${formatDate(session.start)}`
                  : `Ended ${formatDate(session.end)}`}
            </span>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-white/20">
            <div className="h-full rounded-full bg-[#ff9a5c]" style={{ width: `${percent}%` }} />
          </div>
          {phase === "completed" && (
            <p className="mt-2 text-xs text-[#ffd2b3]">
              This session is over. Add the next session and make it the default.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}

function IconButton({
  title,
  onClick,
  className = "",
  children,
}: {
  title: string;
  onClick: () => void;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      onClick={onClick}
      className={`inline-flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground ${className}`}
    >
      {children}
    </button>
  );
}

function SessionRow({
  session,
  today,
  inTrash,
  onView,
  onEdit,
  onMakeDefault,
  onDelete,
  onRestore,
  onPermanentDelete,
}: {
  session: Session;
  today: string;
  inTrash: boolean;
  onView: () => void;
  onEdit: () => void;
  onMakeDefault: () => void;
  onDelete: () => void;
  onRestore: () => void;
  onPermanentDelete: () => void;
}) {
  const phase = phaseOf(session, today);
  const { percent } = progressOf(session, today);
  const phaseStyle = PHASE_STYLES[phase];
  const canDelete = !session.isDefault && session.status === "inactive";

  return (
    <li
      className={`flex flex-col gap-3 px-5 py-4 transition-colors hover:bg-muted/30 md:flex-row md:items-center md:gap-6 ${
        session.isDefault ? "bg-[#eef0fd]/60" : ""
      }`}
    >
      {/* Name & chips */}
      <div className="flex min-w-0 items-center gap-3 md:w-72">
        <div
          className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${
            session.isDefault ? "bg-[#1a1d70] text-white" : "bg-muted text-muted-foreground"
          }`}
        >
          <CalendarDays className="h-5 w-5" />
        </div>
        <div className="min-w-0">
          <button
            type="button"
            onClick={onView}
            className="truncate text-left text-sm font-semibold text-foreground hover:underline"
          >
            {session.name}
          </button>
          <div className="mt-1 flex flex-wrap gap-1.5">
            {session.isDefault && (
              <Chip className="bg-[#1a1d70] text-white ring-[#1a1d70]">
                <Star className="h-3 w-3 fill-current" /> Default
              </Chip>
            )}
            <StatusChip status={session.status} />
            {!inTrash && <Chip className={phaseStyle.className}>{phaseStyle.label}</Chip>}
          </div>
        </div>
      </div>

      {/* Period & progress */}
      <div className="min-w-0 flex-1">
        <p className="text-sm text-foreground">
          {formatDate(session.start)} <span className="text-muted-foreground">→</span> {formatDate(session.end)}
        </p>
        <div className="mt-1.5 flex items-center gap-2">
          <div className="h-1.5 w-full max-w-56 overflow-hidden rounded-full bg-muted">
            <div
              className={`h-full rounded-full ${
                phase === "completed" ? "bg-slate-400" : "bg-[#4a4ebd]"
              }`}
              style={{ width: `${percent}%` }}
            />
          </div>
          <span className="shrink-0 text-xs text-muted-foreground">
            {durationLabel(session.start, session.end)}
          </span>
        </div>
      </div>

      {/* Actions */}
      <div className="flex shrink-0 items-center gap-1">
        {inTrash ? (
          <>
            <IconButton title="Restore" onClick={onRestore} className="hover:text-emerald-600">
              <RotateCcw className="h-4 w-4" />
            </IconButton>
            <IconButton title="Delete permanently" onClick={onPermanentDelete} className="hover:bg-red-50 hover:text-red-600">
              <Trash2 className="h-4 w-4" />
            </IconButton>
          </>
        ) : (
          <>
            {!session.isDefault && session.status === "active" && (
              <button
                type="button"
                onClick={onMakeDefault}
                className="mr-1 inline-flex items-center gap-1.5 rounded-lg border border-border px-2.5 py-1 text-xs font-medium text-foreground transition-colors hover:border-[#1a1d70] hover:text-[#1a1d70]"
              >
                <Star className="h-3.5 w-3.5" /> Make default
              </button>
            )}
            <IconButton title="View" onClick={onView}>
              <Eye className="h-4 w-4" />
            </IconButton>
            <IconButton title="Edit" onClick={onEdit}>
              <Pencil className="h-4 w-4" />
            </IconButton>
            <IconButton
              title={
                session.isDefault
                  ? "The default session cannot be deleted"
                  : session.status === "active"
                    ? "Set the session to inactive before deleting it"
                    : "Move to trash"
              }
              onClick={canDelete ? onDelete : () => {}}
              className={canDelete ? "hover:bg-red-50 hover:text-red-600" : "cursor-not-allowed opacity-40 hover:bg-transparent"}
            >
              <Trash2 className="h-4 w-4" />
            </IconButton>
          </>
        )}
      </div>
    </li>
  );
}

function SessionDetails({
  session,
  today,
  inTrash,
  onEdit,
  onMakeDefault,
}: {
  session: Session;
  today: string;
  inTrash: boolean;
  onEdit: () => void;
  onMakeDefault: () => void;
}) {
  const phase = phaseOf(session, today);
  const { percent, daysLeft } = progressOf(session, today);

  return (
    <div className="space-y-5 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="mr-1 text-lg font-semibold text-foreground">{session.name}</h3>
        {session.isDefault && (
          <Chip className="bg-[#1a1d70] text-white ring-[#1a1d70]">
            <Star className="h-3 w-3 fill-current" /> Default
          </Chip>
        )}
        <StatusChip status={session.status} />
        {inTrash ? (
          <Chip className="bg-red-50 text-red-700 ring-red-200">In trash</Chip>
        ) : (
          <Chip className={PHASE_STYLES[phase].className}>{PHASE_STYLES[phase].label}</Chip>
        )}
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Detail label="Start date" value={formatDate(session.start)} />
        <Detail label="End date" value={formatDate(session.end)} />
        <Detail label="Length" value={durationLabel(session.start, session.end)} />
      </div>

      <div className="rounded-lg bg-muted/40 p-3">
        <div className="mb-1.5 flex justify-between text-xs text-muted-foreground">
          <span>Progress</span>
          <span>
            {phase === "running"
              ? `${Math.round(percent)}% · ${daysLeft} day${daysLeft === 1 ? "" : "s"} left`
              : phase === "upcoming"
                ? "Not started"
                : "Completed"}
          </span>
        </div>
        <div className="h-2 overflow-hidden rounded-full bg-muted">
          <div className="h-full rounded-full bg-[#4a4ebd]" style={{ width: `${percent}%` }} />
        </div>
      </div>

      <div>
        <p className="mb-1 text-xs font-medium uppercase tracking-wide text-muted-foreground">Description</p>
        <p className="whitespace-pre-wrap rounded-lg bg-muted/40 px-3 py-2 text-foreground">
          {session.description || "No description provided"}
        </p>
      </div>

      {!inTrash && (
        <div className="flex justify-end gap-2 border-t border-border pt-4">
          {!session.isDefault && session.status === "active" && (
            <button
              type="button"
              onClick={onMakeDefault}
              className="inline-flex items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 font-medium text-foreground hover:bg-muted"
            >
              <CheckCircle2 className="h-4 w-4" /> Make default
            </button>
          )}
          <button
            type="button"
            onClick={onEdit}
            className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-1.5 font-medium text-primary-foreground hover:opacity-90"
          >
            <Pencil className="h-4 w-4" /> Edit
          </button>
        </div>
      )}
    </div>
  );
}

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="mb-1 text-xs font-medium uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className="rounded-lg bg-muted/40 px-3 py-2 font-medium text-foreground">{value}</p>
    </div>
  );
}

function EmptyState({ message, onAdd }: { message: string; onAdd?: () => void }) {
  return (
    <div className="flex flex-col items-center gap-3 px-6 py-12 text-center">
      <div className="flex h-12 w-12 items-center justify-center rounded-full bg-muted">
        <CalendarRange className="h-6 w-6 text-muted-foreground" />
      </div>
      <p className="text-sm text-muted-foreground">{message}</p>
      {onAdd && (
        <button
          type="button"
          onClick={onAdd}
          className="inline-flex items-center gap-2 rounded-lg bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground hover:opacity-90"
        >
          <Plus className="h-4 w-4" /> Add Session
        </button>
      )}
    </div>
  );
}
