import { useEffect, useMemo, useState, type CSSProperties, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useSearchParams } from "react-router-dom";
import { CheckSquare, GraduationCap, IdCard, Loader2, Printer, Search, Square, Users } from "lucide-react";

import { Breadcrumb } from "@/components/common/Breadcrumb";
import { PageHeader } from "@/components/common/PageHeader";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import api from "@/lib/api";
import { getProfileImageUrl } from "@/lib/profileImage";
import "./idCards.css";

/* ------------------------------------------------------------------ */
/* Types                                                               */
/* ------------------------------------------------------------------ */

type Kind = "student" | "teacher";

type Section = { class_section_id: number; class_name: string; section_name: string; student_count: number };
type Session = { id: number; name: string; start_date: string; end_date: string } | null;
type School = Record<string, string>;

type StudentRow = {
  id: number;
  student_code: string | null;
  name: string;
  class_name: string | null;
  section_name: string | null;
  roll_no: number | null;
  photo: string | null;
  date_of_birth: string | null;
  blood_group: string | null;
  father_name: string | null;
  mother_name: string | null;
  guardian_name: string | null;
  phone: string | null;
  address: string | null;
};

type TeacherRow = {
  id: number;
  employee_code: string | null;
  name: string;
  phone: string | null;
  email: string | null;
  photo: string | null;
  date_of_birth: string | null;
  blood_group: string | null;
  specialization: string | null;
  qualification: string | null;
  joining_date: string | null;
  emergency_contact_phone: string | null;
  address: string | null;
};

/** What a card shows, the same shape for students and teachers. */
type CardData = {
  id: number;
  name: string;
  photo?: string;
  role: string;
  rows: [string, string][];
  holderAddress?: string;
  emergency?: string;
};

type Options = {
  color: string;
  validTill: string;
  showDob: boolean;
  showBlood: boolean;
  showPhone: boolean;
  showParent: boolean;
  printBack: boolean;
  guides: boolean;
};

const COLORS = ["#1a1d70", "#4a4ebd", "#0f766e", "#b91c1c", "#9a3412", "#334155"];
const OPTIONS_KEY = "idcard-options";
const PER_SHEET = 9;
const COLS = 3;

const defaultOptions = (): Options => ({
  color: COLORS[0],
  validTill: "",
  showDob: true,
  showBlood: true,
  showPhone: true,
  showParent: true,
  printBack: false,
  guides: true,
});

const loadOptions = (): Options => {
  try {
    const saved = JSON.parse(localStorage.getItem(OPTIONS_KEY) || "{}");
    // The valid-till date follows the session; don't keep an old one.
    return { ...defaultOptions(), ...saved, validTill: "" };
  } catch {
    return defaultOptions();
  }
};

const formatDate = (ymd?: string | null) => {
  if (!ymd) return "";
  const [y, m, d] = ymd.slice(0, 10).split("-").map(Number);
  if (!y || !m || !d) return ymd;
  return new Date(y, m - 1, d).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
};

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join("");

/** Light tint of a hex colour, for photo and panel backgrounds. */
const soft = (hex: string) => {
  const n = parseInt(hex.slice(1), 16);
  const mix = (c: number) => Math.round(c + (255 - c) * 0.9);
  return `rgb(${mix((n >> 16) & 255)} ${mix((n >> 8) & 255)} ${mix(n & 255)})`;
};

const toStudentCard = (s: StudentRow, o: Options): CardData => {
  const rows: [string, string][] = [["ID No", s.student_code || "—"]];
  rows.push(["Class", [s.class_name, s.section_name].filter(Boolean).join(" - ") || "—"]);
  if (s.roll_no != null) rows.push(["Roll No", String(s.roll_no)]);
  if (o.showParent) {
    const parent = s.father_name || s.mother_name || s.guardian_name;
    if (parent) rows.push([s.father_name ? "Father" : s.mother_name ? "Mother" : "Guardian", parent]);
  }
  if (o.showDob && s.date_of_birth) rows.push(["DOB", formatDate(s.date_of_birth)]);
  if (o.showBlood && s.blood_group) rows.push(["Blood", s.blood_group]);
  if (o.showPhone && s.phone) rows.push(["Phone", s.phone]);
  return {
    id: s.id,
    name: s.name,
    photo: getProfileImageUrl(s.photo),
    role: "Student",
    rows,
    holderAddress: s.address || undefined,
    emergency: s.phone || undefined,
  };
};

const toTeacherCard = (t: TeacherRow, o: Options): CardData => {
  const rows: [string, string][] = [["Emp ID", t.employee_code || "—"]];
  if (t.specialization) rows.push(["Subject", t.specialization]);
  if (o.showDob && t.date_of_birth) rows.push(["DOB", formatDate(t.date_of_birth)]);
  if (o.showBlood && t.blood_group) rows.push(["Blood", t.blood_group]);
  if (o.showPhone && t.phone) rows.push(["Phone", t.phone]);
  return {
    id: t.id,
    name: t.name,
    photo: getProfileImageUrl(t.photo),
    role: "Staff",
    rows,
    holderAddress: t.address || undefined,
    emergency: t.emergency_contact_phone || t.phone || undefined,
  };
};

/* ------------------------------------------------------------------ */
/* Card                                                                */
/* ------------------------------------------------------------------ */

function CardFront({ card, school, options, validLabel }: { card: CardData; school: School; options: Options; validLabel: string }) {
  const logo = getProfileImageUrl(school.school_logo);
  const schoolLine = [school.school_city || school.school_address, school.school_phone && `Ph: ${school.school_phone}`]
    .filter(Boolean)
    .join(" · ");
  return (
    <div className="idc-card" style={{ "--idc": options.color, "--idc-soft": soft(options.color) } as CSSProperties}>
      <div className="idc-head">
        {logo && <img className="idc-logo" src={logo} alt="" />}
        <div className="idc-school">
          <div className="idc-school-name">{school.school_name || "School name"}</div>
          {schoolLine && <div className="idc-school-line">{schoolLine}</div>}
        </div>
      </div>
      {card.photo ? <img className="idc-photo" src={card.photo} alt="" /> : <div className="idc-photo">{initials(card.name)}</div>}
      <div className="idc-name">{card.name}</div>
      <div className="idc-role">{card.role}</div>
      <dl className="idc-rows">
        {card.rows.map(([label, value]) => (
          <div key={label} style={{ display: "contents" }}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <div className="idc-foot">
        <div className="idc-valid">
          {validLabel && (
            <>
              Valid till
              <strong>{validLabel}</strong>
            </>
          )}
        </div>
        <div className="idc-sign">
          <div style={{ height: "4mm" }} />
          <div className="idc-sign-line">Principal</div>
        </div>
      </div>
      <div className="idc-strip" />
    </div>
  );
}

function CardBack({ card, school, options, session }: { card: CardData; school: School; options: Options; session: Session }) {
  const address = [school.school_address, school.school_city, school.school_state, school.school_pincode].filter(Boolean).join(", ");
  return (
    <div className="idc-card idc-back" style={{ "--idc": options.color, "--idc-soft": soft(options.color) } as CSSProperties}>
      <div className="idc-back-title">Holder details</div>
      {card.holderAddress && (
        <p>
          <span className="idc-muted">Address: </span>
          {card.holderAddress}
        </p>
      )}
      {card.emergency && (
        <p>
          <span className="idc-muted">Emergency: </span>
          <strong>{card.emergency}</strong>
        </p>
      )}
      {session && (
        <p>
          <span className="idc-muted">Session: </span>
          {session.name}
        </p>
      )}
      <div className="idc-back-title" style={{ marginTop: "1mm" }}>
        Instructions
      </div>
      <p className="idc-muted">This card belongs to the school. Carry it at all times on school premises and show it when asked.</p>
      <div className="idc-back-return">
        <p className="idc-muted">If found, please return to</p>
        <strong>{school.school_name || "the school"}</strong>
        {address && <p>{address}</p>}
        {school.school_phone && <p>Ph: {school.school_phone}</p>}
        {(school.school_email || school.school_website) && <p className="idc-muted">{school.school_email || school.school_website}</p>}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Page                                                                */
/* ------------------------------------------------------------------ */

export default function IdCards() {
  const [params] = useSearchParams();
  const linkKind: Kind = params.get("type") === "teacher" ? "teacher" : "student";
  const linkIds = (params.get("ids") || "")
    .split(",")
    .map(Number)
    .filter((n) => Number.isInteger(n) && n > 0);

  const [kind, setKind] = useState<Kind>(linkKind);
  const [options, setOptions] = useState<Options>(loadOptions);
  const [school, setSchool] = useState<School>({});
  const [session, setSession] = useState<Session>(null);
  const [sections, setSections] = useState<Section[]>([]);
  const [sectionId, setSectionId] = useState<string>("");
  const [students, setStudents] = useState<StudentRow[]>([]);
  const [teachers, setTeachers] = useState<TeacherRow[] | null>(null);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(false);
  const [printing, setPrinting] = useState(false);

  const setOption = <K extends keyof Options>(key: K, value: Options[K]) => setOptions((prev) => ({ ...prev, [key]: value }));

  useEffect(() => {
    const { validTill: _drop, ...rest } = options;
    localStorage.setItem(OPTIONS_KEY, JSON.stringify(rest));
  }, [options]);

  // School details, sections and session.
  useEffect(() => {
    api
      .get("/id-cards/options", { skipSuccessToast: true })
      .then((response) => {
        const data = response.data?.data;
        if (!data) return;
        setSchool(data.school ?? {});
        setSession(data.session ?? null);
        setSections(data.sections ?? []);
        setOptions((prev) => (prev.validTill ? prev : { ...prev, validTill: data.session?.end_date ?? "" }));
      })
      .catch(() => {});
  }, []);

  // Opened from a link with ids (e.g. "ID card" on the Students page).
  useEffect(() => {
    if (!linkIds.length || linkKind !== "student") return;
    setLoading(true);
    api
      .get("/id-cards/students", { params: { ids: linkIds.join(",") }, skipSuccessToast: true })
      .then((response) => {
        const rows: StudentRow[] = response.data?.data ?? [];
        setStudents(rows);
        setSelected(new Set(rows.map((r) => r.id)));
      })
      .catch(() => {})
      .finally(() => setLoading(false));
    // Only for the link the page was opened with.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const loadSection = (id: string) => {
    setSectionId(id);
    setSearch("");
    if (!id) return;
    setLoading(true);
    api
      .get("/id-cards/students", { params: { class_section_id: id }, skipSuccessToast: true })
      .then((response) => {
        const rows: StudentRow[] = response.data?.data ?? [];
        setStudents(rows);
        setSelected(new Set(rows.map((r) => r.id)));
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  };

  const loadTeachers = () => {
    setLoading(true);
    const ids = linkKind === "teacher" && linkIds.length ? linkIds.join(",") : undefined;
    api
      .get("/id-cards/teachers", { params: ids ? { ids } : undefined, skipSuccessToast: true })
      .then((response) => {
        const rows: TeacherRow[] = response.data?.data ?? [];
        setTeachers(rows);
        setSelected(new Set(rows.map((r) => r.id)));
      })
      .catch(() => setTeachers([]))
      .finally(() => setLoading(false));
  };

  const switchKind = (next: Kind) => {
    if (next === kind) return;
    setKind(next);
    setSearch("");
    if (next === "teacher") {
      if (teachers) setSelected(new Set(teachers.map((t) => t.id)));
      else loadTeachers();
    } else {
      setSelected(new Set(students.map((s) => s.id)));
    }
  };

  useEffect(() => {
    if (linkKind === "teacher") loadTeachers();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* People list */
  const people = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (kind === "student") {
      return students
        .filter((s) => !term || [s.name, s.student_code, s.roll_no].some((v) => String(v ?? "").toLowerCase().includes(term)))
        .map((s) => ({ id: s.id, name: s.name, sub: [s.roll_no != null && `Roll ${s.roll_no}`, s.student_code].filter(Boolean).join(" · "), photo: s.photo }));
    }
    return (teachers ?? [])
      .filter((t) => !term || [t.name, t.employee_code, t.specialization].some((v) => String(v ?? "").toLowerCase().includes(term)))
      .map((t) => ({ id: t.id, name: t.name, sub: [t.employee_code, t.specialization].filter(Boolean).join(" · "), photo: t.photo }));
  }, [kind, students, teachers, search]);

  const allShownSelected = people.length > 0 && people.every((p) => selected.has(p.id));
  const toggleAllShown = () =>
    setSelected((prev) => {
      const next = new Set(prev);
      for (const p of people) {
        if (allShownSelected) next.delete(p.id);
        else next.add(p.id);
      }
      return next;
    });
  const toggle = (id: number) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  /* Cards in list order */
  const cards: CardData[] = useMemo(() => {
    if (kind === "student") return students.filter((s) => selected.has(s.id)).map((s) => toStudentCard(s, options));
    return (teachers ?? []).filter((t) => selected.has(t.id)).map((t) => toTeacherCard(t, options));
  }, [kind, students, teachers, selected, options]);

  const validLabel = formatDate(options.validTill);
  const sheets = useMemo(() => {
    const out: CardData[][] = [];
    for (let i = 0; i < cards.length; i += PER_SHEET) out.push(cards.slice(i, i + PER_SHEET));
    return out;
  }, [cards]);
  const missingPhotos = cards.filter((c) => !c.photo).length;
  const schoolMissing = !school.school_name;

  const print = async () => {
    if (!cards.length) return;
    setPrinting(true);
    document.body.classList.add("idc-printing");
    // Let the print sheet render, then wait for photos and logos (at most 8 s).
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const images = Array.from(document.querySelectorAll<HTMLImageElement>(".idc-print-root img"));
    await Promise.race([
      Promise.all(
        images.map((img) =>
          img.complete
            ? Promise.resolve()
            : new Promise<void>((resolve) => {
                img.addEventListener("load", () => resolve(), { once: true });
                img.addEventListener("error", () => resolve(), { once: true });
              }),
        ),
      ),
      new Promise((r) => setTimeout(r, 8000)),
    ]);
    const done = () => {
      document.body.classList.remove("idc-printing");
      setPrinting(false);
      window.removeEventListener("afterprint", done);
    };
    window.addEventListener("afterprint", done);
    window.print();
    // Some browsers don't fire afterprint.
    setTimeout(done, 1000);
  };

  const sectionLabel = (s: Section) => `${s.class_name} - ${s.section_name}`;

  return (
    <div>
      <Breadcrumb items={[{ label: "People" }, { label: "ID Cards" }]} />
      <PageHeader
        title="ID Cards"
        description="Choose students or teachers, check the preview, then print on A4 (9 cards a page, real ID card size)."
        action={
          <button
            type="button"
            onClick={print}
            disabled={!cards.length || printing}
            className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:opacity-90 disabled:opacity-50"
          >
            {printing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Printer className="h-4 w-4" />}
            {cards.length ? `Print ${cards.length} card${cards.length === 1 ? "" : "s"}` : "Print"}
          </button>
        }
      />

      <div className="grid gap-6 xl:grid-cols-[340px_1fr]">
        {/* ---------- Left: who + options ---------- */}
        <div className="space-y-4">
          <div className="rounded-xl border border-border bg-card p-4">
            <div className="mb-4 grid grid-cols-2 gap-1 rounded-lg bg-muted p-1">
              {(
                [
                  ["student", "Students", <GraduationCap key="s" className="h-4 w-4" />],
                  ["teacher", "Teachers", <Users key="t" className="h-4 w-4" />],
                ] as [Kind, string, ReactNode][]
              ).map(([value, label, icon]) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => switchKind(value)}
                  className={`inline-flex items-center justify-center gap-2 rounded-md py-1.5 text-sm font-medium transition ${
                    kind === value ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {icon}
                  {label}
                </button>
              ))}
            </div>

            {kind === "student" && (
              <div className="mb-3">
                <label className="mb-1.5 block text-sm font-medium text-foreground">Class and section</label>
                <Select value={sectionId || undefined} onValueChange={loadSection}>
                  <SelectTrigger className="w-full rounded-lg border-border bg-background text-sm">
                    <SelectValue placeholder={linkIds.length && linkKind === "student" && !sectionId ? "Students from the link" : "Choose a section"} />
                  </SelectTrigger>
                  <SelectContent className="max-h-72">
                    {sections.map((s) => (
                      <SelectItem key={s.class_section_id} value={String(s.class_section_id)}>
                        {sectionLabel(s)} · {s.student_count} students
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {session && <p className="mt-1 text-xs text-muted-foreground">Students enrolled in {session.name}.</p>}
              </div>
            )}

            <div className="relative mb-2">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={kind === "student" ? "Search name, code or roll..." : "Search name, code or subject..."}
                className="h-9 w-full rounded-lg border border-border bg-background pl-9 pr-3 text-sm focus:outline-none focus:ring-2 focus:ring-primary/30"
              />
            </div>

            <div className="mb-2 flex items-center justify-between text-xs">
              <button type="button" onClick={toggleAllShown} disabled={!people.length} className="inline-flex items-center gap-1.5 font-medium text-primary disabled:opacity-40">
                {allShownSelected ? <CheckSquare className="h-4 w-4" /> : <Square className="h-4 w-4" />}
                {allShownSelected ? "Clear" : "Select all"}
                {search && " shown"}
              </button>
              <span className="text-muted-foreground">{selected.size} selected</span>
            </div>

            <div className="max-h-[420px] overflow-y-auto rounded-lg border border-border">
              {loading ? (
                <div className="flex items-center justify-center gap-2 py-10 text-sm text-muted-foreground">
                  <Loader2 className="h-4 w-4 animate-spin" /> Loading...
                </div>
              ) : people.length ? (
                people.map((p) => (
                  <label key={p.id} className="flex cursor-pointer items-center gap-3 border-b border-border px-3 py-2 last:border-b-0 hover:bg-muted/50">
                    <input type="checkbox" checked={selected.has(p.id)} onChange={() => toggle(p.id)} className="h-4 w-4 accent-[#4a4ebd]" />
                    {p.photo ? (
                      <img src={getProfileImageUrl(p.photo)} alt="" className="h-8 w-8 rounded-full object-cover" />
                    ) : (
                      <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[#eef0fd] text-xs font-bold text-[#1a1d70]">{initials(p.name)}</span>
                    )}
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-medium text-foreground">{p.name}</span>
                      {p.sub && <span className="block truncate text-xs text-muted-foreground">{p.sub}</span>}
                    </span>
                  </label>
                ))
              ) : (
                <p className="px-4 py-10 text-center text-sm text-muted-foreground">
                  {kind === "student" && !sectionId && !students.length ? "Choose a class and section to list its students." : search ? "No one matches your search." : "No one to show."}
                </p>
              )}
            </div>
          </div>

          <div className="rounded-xl border border-border bg-card p-4">
            <p className="mb-3 text-sm font-semibold text-foreground">Card options</p>

            <p className="mb-1.5 text-xs font-medium text-muted-foreground">Colour</p>
            <div className="mb-4 flex flex-wrap gap-2">
              {COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  aria-label={`Colour ${c}`}
                  aria-pressed={options.color === c}
                  onClick={() => setOption("color", c)}
                  className={`h-7 w-7 rounded-full border-2 transition ${options.color === c ? "scale-110 border-foreground" : "border-transparent"}`}
                  style={{ background: c }}
                />
              ))}
            </div>

            <label className="mb-1.5 block text-xs font-medium text-muted-foreground" htmlFor="idc-valid">
              Valid till
            </label>
            <input
              id="idc-valid"
              type="date"
              value={options.validTill}
              onChange={(e) => setOption("validTill", e.target.value)}
              className="mb-1 h-9 w-full rounded-lg border border-border bg-background px-3 text-sm"
            />
            <p className="mb-4 text-xs text-muted-foreground">Starts at the session's end date. Clear it to leave it off.</p>

            <p className="mb-1.5 text-xs font-medium text-muted-foreground">Show on the front</p>
            <div className="mb-4 grid grid-cols-2 gap-2 text-sm">
              {(
                [
                  ["showDob", "Date of birth"],
                  ["showBlood", "Blood group"],
                  ["showPhone", "Phone"],
                  ...(kind === "student" ? [["showParent", "Parent name"]] : []),
                ] as [keyof Options, string][]
              ).map(([key, label]) => (
                <label key={key} className="flex items-center gap-2">
                  <input type="checkbox" checked={Boolean(options[key])} onChange={(e) => setOption(key, e.target.checked as never)} className="h-4 w-4 accent-[#4a4ebd]" />
                  {label}
                </label>
              ))}
            </div>

            <p className="mb-1.5 text-xs font-medium text-muted-foreground">Printing</p>
            <div className="space-y-2 text-sm">
              <label className="flex items-start gap-2">
                <input type="checkbox" checked={options.printBack} onChange={(e) => setOption("printBack", e.target.checked)} className="mt-0.5 h-4 w-4 accent-[#4a4ebd]" />
                <span>
                  Print the back side
                  <span className="block text-xs text-muted-foreground">Each front page is followed by its back page, mirrored for double-sided printing (flip on long edge).</span>
                </span>
              </label>
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={options.guides} onChange={(e) => setOption("guides", e.target.checked)} className="h-4 w-4 accent-[#4a4ebd]" />
                Dashed cutting lines
              </label>
            </div>
          </div>
        </div>

        {/* ---------- Right: preview ---------- */}
        <div className="rounded-xl border border-border bg-card p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm font-semibold text-foreground">
              Preview
              {cards.length > 0 && (
                <span className="ml-2 font-normal text-muted-foreground">
                  {cards.length} card{cards.length === 1 ? "" : "s"} · {sheets.length} A4 page{sheets.length === 1 ? "" : "s"}
                  {options.printBack && ` (+${sheets.length} back)`}
                </span>
              )}
            </p>
            {missingPhotos > 0 && <span className="rounded-full bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-700">{missingPhotos} without a photo: initials are shown</span>}
          </div>

          {schoolMissing && (
            <p className="mb-3 rounded-lg bg-amber-50 p-3 text-xs text-amber-800">Add the school name, logo, address and phone in Settings → School Profile; they're printed on every card.</p>
          )}

          {cards.length ? (
            <div className="flex flex-wrap gap-5 rounded-lg bg-muted/40 p-4">
              {cards.slice(0, 60).map((card) => (
                <div key={card.id} className="flex gap-2">
                  <CardFront card={card} school={school} options={options} validLabel={validLabel} />
                  {options.printBack && <CardBack card={card} school={school} options={options} session={session} />}
                </div>
              ))}
              {cards.length > 60 && <p className="w-full text-center text-sm text-muted-foreground">Showing 60 of {cards.length}. All of them print.</p>}
            </div>
          ) : (
            <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-border py-20 text-center">
              <IdCard className="mb-3 h-10 w-10 text-muted-foreground/50" />
              <p className="text-sm font-medium text-foreground">No cards yet</p>
              <p className="mt-1 text-sm text-muted-foreground">{kind === "student" ? "Choose a section and tick the students." : "Tick the teachers to print."}</p>
            </div>
          )}
        </div>
      </div>

      {/* Print-only sheets, outside the app layout */}
      {printing &&
        createPortal(
          <div className={`idc-print-root ${options.guides ? "idc-guides" : ""}`}>
            {sheets.map((sheet, i) => (
              <PrintPair key={i} sheet={sheet} school={school} options={options} session={session} validLabel={validLabel} />
            ))}
          </div>,
          document.body,
        )}
    </div>
  );
}

function PrintPair({ sheet, school, options, session, validLabel }: { sheet: CardData[]; school: School; options: Options; session: Session; validLabel: string }) {
  // Back page: each row reversed so a card's back lands behind its front when flipped on the long edge.
  const backs: (CardData | null)[] = [];
  for (let r = 0; r < Math.ceil(sheet.length / COLS); r++) {
    const row: (CardData | null)[] = sheet.slice(r * COLS, r * COLS + COLS);
    while (row.length < COLS) row.push(null);
    backs.push(...row.reverse());
  }
  return (
    <>
      <div className="idc-sheet">
        {sheet.map((card) => (
          <CardFront key={card.id} card={card} school={school} options={options} validLabel={validLabel} />
        ))}
      </div>
      {options.printBack && (
        <div className="idc-sheet">
          {backs.map((card, i) => (card ? <CardBack key={card.id} card={card} school={school} options={options} session={session} /> : <div key={`blank-${i}`} className="idc-blank" />))}
        </div>
      )}
    </>
  );
}
