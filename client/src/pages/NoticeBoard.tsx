import { type FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import { Eye, LoaderCircle, Megaphone, Pencil, Plus, RotateCcw, Search, Trash2 } from "lucide-react";
import DOMPurify from "dompurify";

import { RichTextEditor } from "@/components/RichTextEditor";
import { Modal } from "@/components/common/Modal";
import { ConfirmModal } from "@/components/common/ConfirmModal";
import { Breadcrumb } from "@/components/common/Breadcrumb";
import { PageHeader } from "@/components/common/PageHeader";
import { StatusTabs, type StatusTabOption } from "@/components/common/StatusTabs";
import { noticeApi, type Notice, type NoticeFor } from "@/lib/noticeApi";
import api from "@/lib/api";
import { useAppSelector } from "../../redux/hooks";

type ClassOption = { id: number; class_name: string; display_order?: number | null };
type Tab = "active" | "trash";
type AudienceFilter = "all" | NoticeFor;

const AUDIENCE: { value: NoticeFor; label: string; tone: string }[] = [
  { value: "student", label: "Students", tone: "bg-sky-50 text-sky-700" },
  { value: "teacher", label: "Teachers", tone: "bg-violet-50 text-violet-700" },
  { value: "admin", label: "Admins", tone: "bg-slate-100 text-slate-700" },
];

const plainText = (html: string) => {
  const div = document.createElement("div");
  div.innerHTML = DOMPurify.sanitize(html);
  return (div.textContent ?? "").replace(/\s+/g, " ").trim();
};

const fmtDate = (value: string) =>
  new Date(value).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });

const ago = (value: string) => {
  const days = Math.floor((Date.now() - new Date(value).getTime()) / 86_400_000);
  if (days <= 0) return "today";
  if (days === 1) return "yesterday";
  if (days < 30) return `${days} days ago`;
  const months = Math.floor(days / 30);
  return months < 12 ? `${months} month${months === 1 ? "" : "s"} ago` : `${Math.floor(months / 12)} year${months >= 24 ? "s" : ""} ago`;
};

const wasEdited = (n: Notice) => new Date(n.updated_at).getTime() - new Date(n.created_at).getTime() > 60_000;

export default function NoticeBoard() {
  const isAdmin = useAppSelector((state) => state.auth.user?.role) === "admin";
  const sessionId = useAppSelector(
    (state) => (state as { academicYear?: { selectedAcademicYear?: { id?: number } | null } }).academicYear?.selectedAcademicYear?.id,
  );

  const [classes, setClasses] = useState<ClassOption[]>([]);
  const [active, setActive] = useState<Notice[]>([]);
  const [trash, setTrash] = useState<Notice[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  const [tab, setTab] = useState<Tab>("active");
  const [search, setSearch] = useState("");
  const [audience, setAudience] = useState<AudienceFilter>("all");
  const [classFilter, setClassFilter] = useState("");

  const [formItem, setFormItem] = useState<Notice | "new" | null>(null);
  const [viewItem, setViewItem] = useState<Notice | null>(null);
  const [deleteItem, setDeleteItem] = useState<Notice | null>(null);
  const [restoreItem, setRestoreItem] = useState<Notice | null>(null);
  const [permanentItem, setPermanentItem] = useState<Notice | null>(null);

  const load = useCallback(async () => {
    setIsLoading(true);
    try {
      const [live, trashed, cls] = await Promise.all([
        noticeApi.getAll({ status: "active" }),
        isAdmin ? noticeApi.getAll({ status: "trash" }) : Promise.resolve(null),
        api.get("/class/get-classes", { params: { status: "active" } }),
      ]);
      setActive(Array.isArray(live.data?.data) ? live.data.data : []);
      setTrash(Array.isArray(trashed?.data?.data) ? trashed!.data.data : []);
      setClasses(
        (Array.isArray(cls.data?.data) ? (cls.data.data as ClassOption[]) : []).sort(
          (a, b) => (a.display_order ?? 999) - (b.display_order ?? 999),
        ),
      );
    } catch (error) {
      console.error("Failed to load notices:", error);
    } finally {
      setIsLoading(false);
    }
  }, [isAdmin]);

  useEffect(() => {
    void load();
  }, [load, sessionId]);

  /** "All classes" when the list is empty or covers every class. */
  const classSummary = useCallback(
    (n: Notice) => {
      if (!n.class_ids.length || (classes.length > 0 && classes.every((c) => n.class_ids.includes(c.id)))) return "All classes";
      const names = n.class_names?.length ? n.class_names : n.class_ids.map(String);
      return names.length <= 4 ? names.join(", ") : `${names.slice(0, 4).join(", ")} +${names.length - 4} more`;
    },
    [classes],
  );

  const list = tab === "trash" ? trash : active;
  const visible = useMemo(() => {
    const keyword = search.trim().toLowerCase();
    return list.filter((n) => {
      if (audience !== "all" && !n.notice_for.includes(audience)) return false;
      if (classFilter && n.class_ids.length && !n.class_ids.includes(Number(classFilter))) return false;
      if (keyword && !`${n.title} ${plainText(n.description)}`.toLowerCase().includes(keyword)) return false;
      return true;
    });
  }, [list, search, audience, classFilter]);

  const tabs: StatusTabOption<Tab>[] = [
    { value: "active", label: "Notices", count: active.length },
    ...(isAdmin ? [{ value: "trash" as Tab, label: "Trash", count: trash.length }] : []),
  ];

  const run = async (work: () => Promise<unknown>, close: () => void) => {
    try {
      await work();
      await load();
    } catch {
      // API client shows the reason.
    } finally {
      close();
    }
  };

  const filtering = Boolean(search.trim() || audience !== "all" || classFilter);

  return (
    <div>
      <Breadcrumb items={[{ label: "Administration" }, { label: "Notice Board" }]} />
      <PageHeader
        title="Notice Board"
        description={isAdmin ? "Post announcements for students, teachers or admins of this session." : "Announcements for teachers this session."}
        action={
          isAdmin ? (
            <button
              type="button"
              onClick={() => setFormItem("new")}
              className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:opacity-90"
            >
              <Plus className="h-4 w-4" /> Post Notice
            </button>
          ) : undefined
        }
      />

      <div className="overflow-hidden rounded-xl border border-border bg-card">
        <div className="flex flex-col gap-3 border-b border-border p-4 xl:flex-row xl:items-center">
          <div className="relative w-full xl:max-w-xs">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search title or text..."
              className="h-9 w-full rounded-lg bg-muted pl-9 pr-4 text-sm focus:outline-none focus:ring-2 focus:ring-primary/30"
            />
          </div>
          {isAdmin && (
            <div className="inline-flex rounded-lg border border-border p-0.5">
              {(["all", ...AUDIENCE.map((a) => a.value)] as AudienceFilter[]).map((value) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => setAudience(value)}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium ${
                    audience === value ? "bg-[#1a1d70] text-white" : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {value === "all" ? "Everyone" : AUDIENCE.find((a) => a.value === value)?.label}
                </button>
              ))}
            </div>
          )}
          <select
            value={classFilter}
            onChange={(e) => setClassFilter(e.target.value)}
            aria-label="Filter by class"
            className="h-9 rounded-lg border border-border bg-background px-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/30"
          >
            <option value="">All classes</option>
            {classes.map((c) => (
              <option key={c.id} value={c.id}>
                {c.class_name}
              </option>
            ))}
          </select>
          {filtering && (
            <button
              type="button"
              onClick={() => {
                setSearch("");
                setAudience("all");
                setClassFilter("");
              }}
              className="text-sm text-muted-foreground hover:text-foreground hover:underline"
            >
              Clear
            </button>
          )}
          <StatusTabs options={tabs} value={tab} onChange={setTab} disabled={isLoading} className="xl:ml-auto" />
        </div>

        {isLoading ? (
          <div className="flex items-center justify-center gap-2 p-12 text-sm text-muted-foreground">
            <LoaderCircle className="h-5 w-5 animate-spin" /> Loading notices…
          </div>
        ) : visible.length === 0 ? (
          <div className="flex flex-col items-center gap-3 p-12 text-center text-sm text-muted-foreground">
            <Megaphone className="h-9 w-9" />
            {filtering ? "No notices match the filters." : tab === "trash" ? "Trash is empty." : "No notices posted this session yet."}
            {isAdmin && tab === "active" && !filtering && (
              <button type="button" onClick={() => setFormItem("new")} className="font-medium text-primary hover:underline">
                Post the first notice
              </button>
            )}
          </div>
        ) : (
          <ul className="divide-y divide-border">
            {visible.map((n) => (
              <li key={n.id} className="flex gap-4 px-5 py-4 hover:bg-muted/30">
                <div className="hidden w-14 shrink-0 flex-col items-center rounded-lg bg-[#eef0fd] py-1.5 text-[#1a1d70] sm:flex">
                  <span className="text-lg font-bold leading-none">{new Date(n.created_at).getDate()}</span>
                  <span className="text-[10px] font-semibold uppercase">
                    {new Date(n.created_at).toLocaleDateString("en-IN", { month: "short" })}
                  </span>
                </div>
                <button type="button" onClick={() => setViewItem(n)} className="min-w-0 flex-1 text-left">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-semibold text-foreground">{n.title}</span>
                    {AUDIENCE.filter((a) => n.notice_for.includes(a.value)).map((a) => (
                      <span key={a.value} className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${a.tone}`}>
                        {a.label}
                      </span>
                    ))}
                  </div>
                  <p className="mt-1 line-clamp-2 text-sm text-muted-foreground">{plainText(n.description)}</p>
                  <p className="mt-1.5 text-xs text-muted-foreground">
                    {n.notice_for.includes("student") && <>{classSummary(n)} · </>}
                    {fmtDate(n.created_at)} ({ago(n.created_at)}) · by {n.posted_by_name || "Admin"}
                    {wasEdited(n) && <> · edited {ago(n.updated_at)}</>}
                  </p>
                </button>
                <div className="flex shrink-0 items-start gap-0.5">
                  {tab === "trash" ? (
                    <>
                      <IconButton title="Restore" onClick={() => setRestoreItem(n)}>
                        <RotateCcw className="h-4 w-4" />
                      </IconButton>
                      <IconButton title="Delete permanently" danger onClick={() => setPermanentItem(n)}>
                        <Trash2 className="h-4 w-4" />
                      </IconButton>
                    </>
                  ) : (
                    <>
                      <IconButton title="View" onClick={() => setViewItem(n)}>
                        <Eye className="h-4 w-4" />
                      </IconButton>
                      {isAdmin && (
                        <>
                          <IconButton title="Edit" onClick={() => setFormItem(n)}>
                            <Pencil className="h-4 w-4" />
                          </IconButton>
                          <IconButton title="Move to trash" danger onClick={() => setDeleteItem(n)}>
                            <Trash2 className="h-4 w-4" />
                          </IconButton>
                        </>
                      )}
                    </>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}

        <div className="border-t border-border px-6 py-3 text-sm text-muted-foreground">
          Showing {visible.length} of {list.length} notices
        </div>
      </div>

      {formItem && (
        <NoticeForm
          item={formItem === "new" ? null : formItem}
          classes={classes}
          onClose={() => setFormItem(null)}
          onSaved={async () => {
            setFormItem(null);
            await load();
          }}
        />
      )}

      <Modal isOpen={!!viewItem} onClose={() => setViewItem(null)} title={viewItem?.title ?? ""} size="lg">
        {viewItem && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
              {AUDIENCE.filter((a) => viewItem.notice_for.includes(a.value)).map((a) => (
                <span key={a.value} className={`rounded-full px-2 py-0.5 font-medium ${a.tone}`}>
                  {a.label}
                </span>
              ))}
              {viewItem.notice_for.includes("student") && <span>· {classSummary(viewItem)}</span>}
            </div>
            <div
              className="prose prose-sm max-w-none rounded-lg border border-border bg-muted/20 p-4 text-foreground"
              dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(viewItem.description) }}
            />
            <p className="text-xs text-muted-foreground">
              Posted {fmtDate(viewItem.created_at)} by {viewItem.posted_by_name || "Admin"}
              {wasEdited(viewItem) && ` · last edited ${fmtDate(viewItem.updated_at)}`}
            </p>
            {isAdmin && !viewItem.deleted_at && (
              <div className="flex justify-end border-t border-border pt-4">
                <button
                  type="button"
                  onClick={() => {
                    setFormItem(viewItem);
                    setViewItem(null);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-border px-3 py-2 text-sm font-medium hover:bg-muted"
                >
                  <Pencil className="h-4 w-4" /> Edit
                </button>
              </div>
            )}
          </div>
        )}
      </Modal>

      <ConfirmModal
        isOpen={!!deleteItem}
        onClose={() => setDeleteItem(null)}
        onConfirm={() => run(() => noticeApi.remove(deleteItem!.id), () => setDeleteItem(null))}
        title="Move notice to trash"
        description={`Move "${deleteItem?.title ?? ""}" to the trash? It will no longer be shown. You can restore it later.`}
        confirmLabel="Move to Trash"
      />
      <ConfirmModal
        isOpen={!!restoreItem}
        onClose={() => setRestoreItem(null)}
        onConfirm={() => run(() => noticeApi.restore(restoreItem!.id), () => setRestoreItem(null))}
        title="Restore notice"
        description={`Restore "${restoreItem?.title ?? ""}"? It will be shown again.`}
        confirmLabel="Restore"
      />
      <ConfirmModal
        isOpen={!!permanentItem}
        onClose={() => setPermanentItem(null)}
        onConfirm={() => run(() => noticeApi.hardDelete(permanentItem!.id), () => setPermanentItem(null))}
        title="Delete notice permanently"
        description={`Permanently delete "${permanentItem?.title ?? ""}"? This cannot be undone.`}
        confirmLabel="Delete Permanently"
        variant="danger"
      />
    </div>
  );
}

function IconButton({
  title,
  onClick,
  danger = false,
  children,
}: {
  title: string;
  onClick: () => void;
  danger?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      onClick={onClick}
      className={`inline-flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground transition-colors ${
        danger ? "hover:bg-red-50 hover:text-red-600" : "hover:bg-muted hover:text-foreground"
      }`}
    >
      {children}
    </button>
  );
}

function NoticeForm({
  item,
  classes,
  onClose,
  onSaved,
}: {
  item: Notice | null;
  classes: ClassOption[];
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const coversAll = (ids: number[]) => !ids.length || (classes.length > 0 && classes.every((c) => ids.includes(c.id)));
  const [audience, setAudience] = useState<NoticeFor[]>(item?.notice_for ?? ["student", "teacher"]);
  const [allClasses, setAllClasses] = useState(item ? coversAll(item.class_ids) : true);
  const [classIds, setClassIds] = useState<number[]>(item && !coversAll(item.class_ids) ? item.class_ids : []);
  const [title, setTitle] = useState(item?.title ?? "");
  const [description, setDescription] = useState(item?.description ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const forStudents = audience.includes("student");

  const toggleAudience = (value: NoticeFor) =>
    setAudience((list) => (list.includes(value) ? list.filter((v) => v !== value) : [...list, value]));
  const toggleClass = (id: number) => setClassIds((list) => (list.includes(id) ? list.filter((v) => v !== id) : [...list, id]));

  const problem = !audience.length
    ? "Choose who should see this notice."
    : !title.trim()
      ? "Title is required."
      : !plainText(description)
        ? "Write the notice text."
        : forStudents && !allClasses && !classIds.length
          ? "Pick at least one class, or choose All classes."
          : "";

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (problem) {
      setError(problem);
      return;
    }
    setError("");
    setSaving(true);
    const payload = {
      notice_for: audience,
      title: title.trim(),
      description: description.trim(),
      // Empty means every class (also used for staff-only notices).
      class_ids: forStudents && !allClasses ? classIds : [],
    };
    try {
      if (item) await noticeApi.update(item.id, payload);
      else await noticeApi.create(payload);
      await onSaved();
    } catch {
      // API client shows the reason; keep the form open.
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal isOpen onClose={saving ? () => {} : onClose} title={item ? "Edit Notice" : "Post Notice"} size="lg">
      <form onSubmit={submit} className="space-y-5">
        <div>
          <span className="mb-1.5 block text-sm font-medium">
            Who should see it? <span className="text-red-500">*</span>
          </span>
          <div className="flex flex-wrap gap-2">
            {AUDIENCE.map((a) => {
              const on = audience.includes(a.value);
              return (
                <button
                  key={a.value}
                  type="button"
                  onClick={() => toggleAudience(a.value)}
                  aria-pressed={on}
                  className={`rounded-lg border px-3 py-1.5 text-sm font-medium transition ${
                    on ? "border-[#1a1d70] bg-[#1a1d70] text-white" : "border-border hover:border-[#4a4ebd]"
                  }`}
                >
                  {on ? "✓ " : ""}
                  {a.label}
                </button>
              );
            })}
          </div>
        </div>

        {forStudents && (
          <div>
            <span className="mb-1.5 block text-sm font-medium">Which students?</span>
            <div className="mb-2 flex gap-4 text-sm">
              <label className="flex items-center gap-1.5">
                <input type="radio" checked={allClasses} onChange={() => setAllClasses(true)} /> All classes
              </label>
              <label className="flex items-center gap-1.5">
                <input type="radio" checked={!allClasses} onChange={() => setAllClasses(false)} /> Selected classes
              </label>
            </div>
            {!allClasses && (
              <div className="flex flex-wrap gap-1.5">
                {classes.map((c) => {
                  const on = classIds.includes(c.id);
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => toggleClass(c.id)}
                      className={`rounded-md border px-2.5 py-1 text-xs font-medium ${
                        on ? "border-[#1a1d70] bg-[#1a1d70] text-white" : "border-border hover:border-[#4a4ebd]"
                      }`}
                    >
                      {c.class_name}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}

        <label className="block text-sm font-medium">
          <span className="mb-1.5 flex justify-between">
            <span>
              Title <span className="text-red-500">*</span>
            </span>
            <span className="text-xs font-normal text-muted-foreground">{title.length}/100</span>
          </span>
          <input
            value={title}
            maxLength={100}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="e.g. School closed on Monday for Durga Puja"
            className="h-10 w-full rounded-lg border border-border bg-background px-3 text-sm font-normal focus:outline-none focus:ring-2 focus:ring-primary/30"
          />
        </label>

        <div className="text-sm font-medium">
          <span className="mb-1.5 block">
            Notice text <span className="text-red-500">*</span>
          </span>
          <RichTextEditor value={description} onChange={setDescription} placeholder="Write the details..." />
        </div>

        {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}

        <div className="flex justify-end gap-3 border-t border-border pt-4">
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
            disabled={saving}
            className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:opacity-90 disabled:opacity-50"
          >
            {saving && <LoaderCircle className="h-4 w-4 animate-spin" />}
            {item ? "Save changes" : "Post notice"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
