import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { AlertTriangle, BookOpen, Layers, LoaderCircle, Pencil, Plus, RotateCcw, Search, Tags, Trash2 } from "lucide-react";

import api from "@/lib/api";
import { Modal } from "@/components/common/Modal";
import { ConfirmModal } from "@/components/common/ConfirmModal";
import { Breadcrumb } from "@/components/common/Breadcrumb";
import { PageHeader } from "@/components/common/PageHeader";
import { StatusTabs, type StatusTabOption } from "@/components/common/StatusTabs";
import { ListingSkeleton } from "@/components/tables/ListingSkeleton";
import { useAppSelector } from "../../redux/hooks";

interface SubjectTypeItem {
  id: number;
  title: string;
  created_at: string;
  deleted_at: string | null;
  subject_count?: number;
  session_subject_count?: number;
  classes?: string[];
}

type Filter = "active" | "trash";

const API = "/subject-type";
const SUGGESTIONS = ["Compulsory / Core", "Optional / Elective", "Additional Subject", "Co-curricular", "Practical / Lab"];

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
const normal = (s: string) => s.trim().replace(/\s+/g, " ").toLowerCase();

export default function SubjectType() {
  const location = useLocation();
  const portalBase = location.pathname.replace(/\/subject-types\/?$/, "");
  const isAdmin = useAppSelector((state) => state.auth.user?.role) === "admin";

  const [active, setActive] = useState<SubjectTypeItem[]>([]);
  const [trash, setTrash] = useState<SubjectTypeItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [filter, setFilter] = useState<Filter>("active");
  const [search, setSearch] = useState("");

  const [formItem, setFormItem] = useState<SubjectTypeItem | "new" | null>(null);
  const [deleteItem, setDeleteItem] = useState<SubjectTypeItem | null>(null);
  const [restoreItem, setRestoreItem] = useState<SubjectTypeItem | null>(null);
  const [permanentDeleteItem, setPermanentDeleteItem] = useState<SubjectTypeItem | null>(null);

  const load = useCallback(async () => {
    setIsLoading(true);
    try {
      const [live, trashed] = await Promise.all([
        api.get(`${API}/get-subject-types`, { params: { status: "active" } }),
        api.get(`${API}/get-subject-types`, { params: { status: "trash" } }),
      ]);
      setActive(Array.isArray(live.data?.data) ? live.data.data : []);
      setTrash(Array.isArray(trashed.data?.data) ? trashed.data.data : []);
    } catch (error) {
      console.error("Failed to load subject types:", error);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const tabs: StatusTabOption<Filter>[] = [
    { value: "active", label: "Active", count: active.length },
    { value: "trash", label: "Trash", count: trash.length },
  ];

  const list = filter === "trash" ? trash : active;
  const visible = useMemo(() => {
    const keyword = normal(search);
    return keyword ? list.filter((t) => t.title.toLowerCase().includes(keyword)) : list;
  }, [list, search]);

  const totals = useMemo(() => {
    const used = active.reduce((sum, t) => sum + (t.session_subject_count ?? 0), 0);
    const unused = active.filter((t) => (t.subject_count ?? 0) === 0).length;
    return { used, unused };
  }, [active]);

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

  const inTrash = filter === "trash";

  return (
    <div>
      <Breadcrumb items={[{ label: "Academics" }, { label: "Subject Types" }]} />

      <PageHeader
        title="Subject Types"
        description="Groups for subjects, such as compulsory or optional. Each subject on the Subjects page can have one type."
        action={
          isAdmin ? (
            <button
              type="button"
              onClick={() => setFormItem("new")}
              className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-opacity hover:opacity-90"
            >
              <Plus className="h-4 w-4" />
              Add Subject Type
            </button>
          ) : undefined
        }
      />

      {!isLoading && (
        <div className="mb-5 grid grid-cols-1 gap-3 sm:grid-cols-3">
          <SummaryTile icon={<Tags className="h-5 w-5" />} label="Subject types" value={active.length} tone="bg-[#eef0fd] text-[#1a1d70]" />
          <SummaryTile icon={<BookOpen className="h-5 w-5" />} label="Subjects with a type this session" value={totals.used} tone="bg-emerald-50 text-emerald-700" />
          <SummaryTile
            icon={<Layers className="h-5 w-5" />}
            label="Types not used by any subject"
            value={totals.unused}
            tone={totals.unused ? "bg-amber-50 text-amber-700" : "bg-slate-100 text-slate-600"}
          />
        </div>
      )}

      <div className="overflow-hidden rounded-xl border border-border bg-card">
        <div className="flex flex-col gap-3 border-b border-border p-4 sm:flex-row sm:items-center">
          <div className="relative w-full sm:max-w-xs">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <input
              type="search"
              placeholder="Search subject types..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="h-9 w-full rounded-lg bg-muted pl-9 pr-4 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/30"
            />
          </div>
          <StatusTabs options={tabs} value={filter} onChange={setFilter} disabled={isLoading} className="sm:ml-auto" />
        </div>

        {isLoading ? (
          <div className="px-6">
            <ListingSkeleton columns={4} rows={4} />
          </div>
        ) : visible.length === 0 ? (
          <div className="flex flex-col items-center gap-3 px-6 py-12 text-center text-sm text-muted-foreground">
            <Tags className="h-8 w-8" />
            {search ? "No subject types match your search." : inTrash ? "Trash is empty." : "No subject types yet."}
            {isAdmin && !inTrash && !search && (
              <button type="button" onClick={() => setFormItem("new")} className="font-medium text-primary hover:underline">
                Add the first subject type
              </button>
            )}
          </div>
        ) : (
          <ul className="divide-y divide-border">
            {visible.map((item) => {
              const total = item.subject_count ?? 0;
              const session = item.session_subject_count ?? 0;
              const classes = item.classes ?? [];
              return (
                <li key={item.id} className="flex flex-col gap-2 px-5 py-3.5 sm:flex-row sm:items-center sm:gap-4">
                  <div className="min-w-0 flex-1">
                    <p className="font-medium text-foreground">{item.title}</p>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {inTrash ? (
                        `In trash since ${new Date(item.deleted_at ?? item.created_at).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}`
                      ) : total === 0 ? (
                        "Not used by any subject yet"
                      ) : (
                        <>
                          {plural(session, "subject")} this session
                          {classes.length > 0 && (
                            <span title={classes.join(", ")}>
                              {" "}
                              · {classes.length <= 4 ? classes.join(", ") : `${classes.slice(0, 4).join(", ")} +${classes.length - 4} more`}
                            </span>
                          )}
                          {total > session && <span> · {total - session} in other sessions</span>}
                        </>
                      )}
                    </p>
                  </div>

                  {!inTrash && total > 0 && (
                    <Link to={`${portalBase}/subjects?type=${item.id}`} className="text-xs font-medium text-primary hover:underline">
                      View subjects →
                    </Link>
                  )}

                  {isAdmin && (
                    <div className="flex gap-0.5">
                      {inTrash ? (
                        <>
                          <IconButton title="Restore" onClick={() => setRestoreItem(item)} className="enabled:hover:text-emerald-600">
                            <RotateCcw className="h-4 w-4" />
                          </IconButton>
                          <IconButton
                            title="Delete permanently"
                            onClick={() => setPermanentDeleteItem(item)}
                            className="enabled:hover:bg-red-50 enabled:hover:text-red-600"
                          >
                            <Trash2 className="h-4 w-4" />
                          </IconButton>
                        </>
                      ) : (
                        <>
                          <IconButton title="Rename" onClick={() => setFormItem(item)}>
                            <Pencil className="h-4 w-4" />
                          </IconButton>
                          <IconButton
                            title={
                              total > 0
                                ? `${plural(total, "subject")} use this type. Give them another type on the Subjects page first.`
                                : "Move to trash"
                            }
                            disabled={total > 0}
                            onClick={() => setDeleteItem(item)}
                            className="enabled:hover:bg-red-50 enabled:hover:text-red-600"
                          >
                            <Trash2 className="h-4 w-4" />
                          </IconButton>
                        </>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}

        <div className="border-t border-border px-6 py-3 text-sm text-muted-foreground">
          Showing {visible.length} of {list.length} subject types
        </div>
      </div>

      {formItem && (
        <SubjectTypeForm
          item={formItem === "new" ? null : formItem}
          active={active}
          trash={trash}
          onClose={() => setFormItem(null)}
          onRestore={(item) => {
            setFormItem(null);
            setRestoreItem(item);
          }}
          onSaved={async () => {
            setFormItem(null);
            await load();
          }}
        />
      )}

      <ConfirmModal
        isOpen={!!deleteItem}
        onClose={() => setDeleteItem(null)}
        onConfirm={() => runAndReload(() => api.delete(`${API}/delete-subject-type/${deleteItem!.id}`), () => setDeleteItem(null))}
        title="Move subject type to trash"
        description={`Move "${deleteItem?.title ?? ""}" to the trash? You can restore it later.`}
        confirmLabel="Move to Trash"
      />

      <ConfirmModal
        isOpen={!!restoreItem}
        onClose={() => setRestoreItem(null)}
        onConfirm={() => runAndReload(() => api.patch(`${API}/restore-subject-type/${restoreItem!.id}`), () => setRestoreItem(null))}
        title="Restore subject type"
        description={`Restore "${restoreItem?.title ?? ""}"? It will be available again when adding subjects.`}
        confirmLabel="Restore"
      />

      <ConfirmModal
        isOpen={!!permanentDeleteItem}
        onClose={() => setPermanentDeleteItem(null)}
        onConfirm={() =>
          runAndReload(() => api.delete(`${API}/hard-delete-subject-type/${permanentDeleteItem!.id}`), () => setPermanentDeleteItem(null))
        }
        title="Delete subject type permanently"
        description={`Permanently delete "${permanentDeleteItem?.title ?? ""}"? This cannot be undone.`}
        confirmLabel="Delete Permanently"
        variant="danger"
      />
    </div>
  );
}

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

function SubjectTypeForm({
  item,
  active,
  trash,
  onClose,
  onRestore,
  onSaved,
}: {
  item: SubjectTypeItem | null;
  active: SubjectTypeItem[];
  trash: SubjectTypeItem[];
  onClose: () => void;
  onRestore: (item: SubjectTypeItem) => void;
  onSaved: () => Promise<void>;
}) {
  const [title, setTitle] = useState(item?.title ?? "");
  const [saving, setSaving] = useState(false);

  const clean = title.trim().replace(/\s+/g, " ");
  const activeMatch = active.find((t) => t.id !== item?.id && normal(t.title) === normal(clean));
  const trashMatch = trash.find((t) => t.id !== item?.id && normal(t.title) === normal(clean));
  const unchanged = Boolean(item && clean === item.title);
  const tooLong = clean.length > 100;
  const blocked = !clean || tooLong || Boolean(activeMatch) || Boolean(trashMatch) || unchanged;

  const suggestions = SUGGESTIONS.filter(
    (s) => !active.some((t) => normal(t.title) === normal(s)) && !trash.some((t) => normal(t.title) === normal(s)),
  );

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (blocked) return;
    setSaving(true);
    try {
      if (item) await api.patch(`${API}/update-subject-type/${item.id}`, { title: clean });
      else await api.post(`${API}/add-subject-type`, { title: clean });
      await onSaved();
    } catch {
      // API client shows the reason; keep the form open.
    } finally {
      setSaving(false);
    }
  };

  const used = item?.subject_count ?? 0;

  return (
    <Modal isOpen onClose={saving ? () => {} : onClose} title={item ? "Rename Subject Type" : "Add Subject Type"} size="sm">
      <form onSubmit={submit} className="space-y-4">
        <label className="block">
          <span className="mb-1.5 block text-sm font-medium text-foreground">
            Title <span className="text-red-500">*</span>
          </span>
          <input
            autoFocus
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            maxLength={120}
            placeholder="e.g. Compulsory / Core"
            className="h-10 w-full rounded-lg border border-border bg-background px-3 text-sm focus:outline-none focus:ring-2 focus:ring-primary/30"
          />
          <span className={`mt-1 block text-right text-xs ${tooLong ? "text-red-600" : "text-muted-foreground"}`}>{clean.length}/100</span>
        </label>

        {!item && suggestions.length > 0 && !clean && (
          <div>
            <p className="mb-1.5 text-xs text-muted-foreground">Common types:</p>
            <div className="flex flex-wrap gap-1.5">
              {suggestions.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setTitle(s)}
                  className="rounded-full border border-border px-2.5 py-1 text-xs text-foreground hover:border-[#4a4ebd] hover:bg-[#eef0fd]"
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
        )}

        {activeMatch && (
          <div className="flex gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>
              "{activeMatch.title}" already exists and is used by {plural(activeMatch.subject_count ?? 0, "subject")}.
            </span>
          </div>
        )}
        {trashMatch && !activeMatch && (
          <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span className="flex-1">"{trashMatch.title}" is in the trash.</span>
            {!item && (
              <button type="button" onClick={() => onRestore(trashMatch)} className="font-semibold text-[#1a1d70] hover:underline">
                Restore it
              </button>
            )}
          </div>
        )}
        {item && used > 0 && !activeMatch && !trashMatch && (
          <p className="text-xs text-muted-foreground">The new name will show on all {plural(used, "subject")} that use this type.</p>
        )}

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
            disabled={saving || blocked}
            className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:opacity-90 disabled:opacity-50"
          >
            {saving && <LoaderCircle className="h-4 w-4 animate-spin" />}
            {item ? "Save" : "Add Subject Type"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
