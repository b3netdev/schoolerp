import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent, type ReactNode } from "react";
import {
  Bell,
  CalendarDays,
  GraduationCap,
  ImagePlus,
  Info,
  Loader2,
  RotateCcw,
  Save,
  School,
  Shield,
  Trash2,
  Users,
} from "lucide-react";

import { Breadcrumb } from "@/components/common/Breadcrumb";
import { PageHeader } from "@/components/common/PageHeader";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import useSettings from "@/hooks/useSettngs";
import api from "@/lib/api";
import { getProfileImageUrl } from "@/lib/profileImage";
import { useAppDispatch } from "../../redux/hooks";
import { updateSettings as updateSettingsInStore, type Setting } from "../../redux/slicers/settingsSlicer";

/* ------------------------------------------------------------------ */
/* Definitions (the server checks the same rules)                      */
/* ------------------------------------------------------------------ */


type GroupId = "general" | "academic" | "users" | "students" | "security" | "notifications";
type FieldType = "text" | "email" | "url" | "number" | "textarea" | "select" | "timezone" | "days";

type FieldDef = {
  key: string;
  name: string;
  group: GroupId;
  type: FieldType;
  section?: string;
  help?: string;
  placeholder?: string;
  options?: { label: string; value: string }[];
  min?: number;
  max?: number;
  maxLength?: number;
  required?: boolean;
  /** Extra check; return a message when the value is wrong. */
  check?: (value: string, all: Record<string, string>) => string | null;
  /** Full width on wide screens. */
  wide?: boolean;
  /** Shown only when this returns true. */
  visible?: (all: Record<string, string>) => boolean;
  /** Value used when the setting was never saved. */
  defaultValue?: string;
};

const DAYS = [
  { value: "monday", label: "Mon" },
  { value: "tuesday", label: "Tue" },
  { value: "wednesday", label: "Wed" },
  { value: "thursday", label: "Thu" },
  { value: "friday", label: "Fri" },
  { value: "saturday", label: "Sat" },
  { value: "sunday", label: "Sun" },
];

const pattern = (re: RegExp, message: string) => (value: string) => (value && !re.test(value.trim()) ? message : null);

const GROUPS: { id: GroupId; label: string; icon: ReactNode; description: string }[] = [
  { id: "general", label: "School Profile", icon: <School className="h-4 w-4" />, description: "Name, contact details and registration numbers. Used in the sidebar and on report cards and certificates." },
  { id: "academic", label: "Academic", icon: <CalendarDays className="h-4 w-4" />, description: "Working days and attendance rules." },
  { id: "users", label: "Staff", icon: <Users className="h-4 w-4" />, description: "How employee codes are made for new teachers." },
  { id: "students", label: "Students", icon: <GraduationCap className="h-4 w-4" />, description: "How student codes and roll numbers are given." },
  { id: "security", label: "Security", icon: <Shield className="h-4 w-4" />, description: "Password rules for admins, teachers and students." },
  { id: "notifications", label: "Notifications", icon: <Bell className="h-4 w-4" />, description: "Email and SMS switches." },
];

const FIELDS: FieldDef[] = [
  /* School profile */
  { key: "school_name", name: "School name", group: "general", type: "text", section: "School", required: true, maxLength: 150, wide: true, placeholder: "e.g. Sunrise Public School" },
  { key: "school_short_name", name: "Short name", group: "general", type: "text", section: "School", maxLength: 20, placeholder: "e.g. SPS", help: "For small spaces, like the browser tab." },
  { key: "principal_name", name: "Principal", group: "general", type: "text", section: "School", maxLength: 100, help: "Printed on report cards." },
  {
    key: "school_board",
    name: "Board",
    group: "general",
    type: "select",
    section: "Registration",
    options: ["CBSE", "CISCE", "State Board", "IB", "Cambridge", "Other"].map((v) => ({ label: v === "CISCE" ? "CISCE (ICSE / ISC)" : v, value: v })),
  },
  { key: "school_affiliation_no", name: "Affiliation number", group: "general", type: "text", section: "Registration", maxLength: 30 },
  {
    key: "school_udise_code",
    name: "UDISE code",
    group: "general",
    type: "text",
    section: "Registration",
    maxLength: 11,
    placeholder: "11 digits",
    check: pattern(/^[0-9]{11}$/, "UDISE code must be 11 digits."),
  },
  { key: "school_established_year", name: "Year established", group: "general", type: "number", section: "Registration", min: 1800, max: new Date().getFullYear() },
  {
    key: "school_phone",
    name: "Phone",
    group: "general",
    type: "text",
    section: "Contact",
    maxLength: 20,
    check: pattern(/^\+?[0-9][0-9\s-]{6,18}$/, "Enter a valid phone number."),
  },
  { key: "school_email", name: "Email", group: "general", type: "email", section: "Contact", maxLength: 150, check: pattern(/^[^\s@]+@[^\s@]+\.[^\s@]+$/, "Enter a valid email address.") },
  {
    key: "school_website",
    name: "Website",
    group: "general",
    type: "url",
    section: "Contact",
    maxLength: 200,
    placeholder: "https://",
    check: pattern(/^https?:\/\/[^\s.]+\.[^\s]+$/i, "Website must start with http:// or https://."),
  },
  { key: "timezone", name: "Time zone", group: "general", type: "timezone", section: "Contact" },
  { key: "school_address", name: "Address", group: "general", type: "textarea", section: "Address", maxLength: 500, wide: true },
  { key: "school_city", name: "City", group: "general", type: "text", section: "Address", maxLength: 60 },
  { key: "school_state", name: "State", group: "general", type: "text", section: "Address", maxLength: 60 },
  { key: "school_pincode", name: "PIN code", group: "general", type: "text", section: "Address", maxLength: 6, check: pattern(/^[1-9][0-9]{5}$/, "PIN code must be 6 digits.") },

  /* Academic */
  {
    key: "weekly_off_days",
    name: "Weekly off days",
    group: "academic",
    type: "days",
    section: "Working days",
    wide: true,
    defaultValue: "sunday",
    help: "The Attendance page warns when you open one of these days.",
    check: (v) => (v.split(",").filter(Boolean).length >= 7 ? "At least one day must be a working day." : null),
  },
  {
    key: "teacher_attendance_edit_days",
    name: "Teachers can change attendance for",
    group: "academic",
    type: "number",
    section: "Attendance",
    min: 0,
    max: 365,
    placeholder: "No limit",
    help: "Days back from today. 0 = today only. Leave empty for no limit. Admins can always change any day.",
  },

  /* Staff */
  {
    key: "employee_code_generated_by",
    name: "Employee code",
    group: "users",
    type: "select",
    required: true,
    options: [
      { label: "Automatic (prefix + number)", value: "auto" },
      { label: "Manual (typed for each teacher)", value: "manual" },
    ],
  },
  {
    key: "employee_code_prefix",
    name: "Employee code prefix",
    group: "users",
    type: "text",
    maxLength: 6,
    placeholder: "e.g. EMP",
    help: "Letters and digits only.",
    check: (v, all) =>
      !v.trim() && all.employee_code_generated_by === "auto"
        ? "A prefix is needed for automatic codes."
        : pattern(/^[A-Za-z0-9]+$/, "Letters and digits only.")(v),
  },
  {
    key: "employee_code_length",
    name: "Employee code length",
    group: "users",
    type: "number",
    required: true,
    min: 3,
    max: 10,
    help: "Total characters, prefix included.",
  },

  /* Students */
  {
    key: "student_code_generated_by",
    name: "Student code",
    group: "students",
    type: "select",
    section: "Student code",
    required: true,
    options: [
      { label: "Automatic (prefix + number)", value: "auto" },
      { label: "Manual (typed for each student)", value: "manual" },
    ],
  },
  {
    key: "student_code_prefix",
    name: "Student code prefix",
    group: "students",
    type: "text",
    section: "Student code",
    maxLength: 6,
    placeholder: "e.g. ST",
    help: "Letters and digits only.",
    check: (v, all) =>
      !v.trim() && all.student_code_generated_by === "auto"
        ? "A prefix is needed for automatic codes."
        : pattern(/^[A-Za-z0-9]+$/, "Letters and digits only.")(v),
  },
  { key: "student_code_length", name: "Student code length", group: "students", type: "number", section: "Student code", required: true, min: 3, max: 10, help: "Total characters, prefix included." },
  {
    key: "roll_number_mode",
    name: "Roll number on enrolment",
    group: "students",
    type: "select",
    section: "Roll number",
    defaultValue: "auto",
    options: [
      { label: "Automatic (next free roll in the section)", value: "auto" },
      { label: "Manual (admin types it)", value: "manual" },
    ],
    help: "Either way you can change a roll, or renumber a section A–Z, on the Student Class page.",
  },

  /* Security */
  {
    key: "password_min_length",
    name: "Minimum password length",
    group: "security",
    type: "number",
    min: 6,
    max: 32,
    defaultValue: "6",
    help: "Checked whenever a password is set: new students and teachers, password changes and Excel uploads. Existing passwords keep working.",
  },

  /* Notifications */
  {
    key: "email_notification",
    name: "Email notifications",
    group: "notifications",
    type: "select",
    options: [
      { label: "On", value: "true" },
      { label: "Off", value: "false" },
    ],
  },
  {
    key: "sms_notification",
    name: "SMS notifications",
    group: "notifications",
    type: "select",
    options: [
      { label: "On", value: "true" },
      { label: "Off", value: "false" },
    ],
  },
];

const timeZoneOptions = (() => {
  const intl = Intl as typeof Intl & { supportedValuesOf?: (key: "timeZone") => string[] };
  const zones = typeof intl.supportedValuesOf === "function" ? intl.supportedValuesOf("timeZone") : ["UTC", "Asia/Kolkata"];
  const offset = (zone: string) => {
    try {
      const part = new Intl.DateTimeFormat("en-US", { timeZone: zone, timeZoneName: "shortOffset" })
        .formatToParts(new Date())
        .find((p) => p.type === "timeZoneName")?.value;
      return part?.replace("GMT", "UTC") || "UTC";
    } catch {
      return "UTC";
    }
  };
  return zones.map((zone) => ({ value: zone, label: `${offset(zone)} · ${zone.replace(/_/g, " ")}` }));
})();

const blankValues = () => Object.fromEntries(FIELDS.map((f) => [f.key, ""])) as Record<string, string>;

/** Message for a field's value, or null when it's fine. */
function validate(field: FieldDef, value: string, all: Record<string, string>): string | null {
  const v = value.trim();
  if (field.required && !v) return `${field.name} is required.`;
  if (field.maxLength && v.length > field.maxLength) return `At most ${field.maxLength} characters.`;
  if (field.type === "number" && v) {
    const n = Number(v);
    if (!Number.isInteger(n)) return "Whole numbers only.";
    if (field.min !== undefined && n < field.min) return `At least ${field.min}.`;
    if (field.max !== undefined && n > field.max) return `At most ${field.max}.`;
  }
  return field.check ? field.check(value, all) : null;
}

/* ------------------------------------------------------------------ */
/* Page                                                                */
/* ------------------------------------------------------------------ */

const Settings = () => {
  const { getSettings, updateSettingsData, getLoading, updateLoading } = useSettings();
  const dispatch = useAppDispatch();

  const [activeTab, setActiveTab] = useState<GroupId>("general");
  const [values, setValues] = useState<Record<string, string>>(blankValues);
  const [saved, setSaved] = useState<Record<string, string>>(blankValues);
  const [showErrors, setShowErrors] = useState(false);
  const [images, setImages] = useState({ school_logo: "", school_favicon: "", home_background: "" });

  useEffect(() => {
    let alive = true;
    void (async () => {
      const list = await getSettings();
      if (!alive) return;
      const rows = Array.isArray(list) ? list : [];
      const byKey = new Map(rows.map((r) => [r.key, String(r.value ?? "")]));
      const next = blankValues();
      for (const f of FIELDS) next[f.key] = byKey.has(f.key) ? byKey.get(f.key)! : (f.defaultValue ?? "");
      setValues(next);
      setSaved(next);
      setImages({
        school_logo: byKey.get("school_logo") ?? "",
        school_favicon: byKey.get("school_favicon") ?? "",
        home_background: byKey.get("home_background") ?? "",
      });
    })();
    return () => {
      alive = false;
    };
    // Load once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const changed = useMemo(() => FIELDS.filter((f) => (values[f.key] ?? "") !== (saved[f.key] ?? "")), [values, saved]);
  const errors = useMemo(() => {
    const map = new Map<string, string>();
    for (const f of FIELDS) {
      if (f.visible && !f.visible(values)) continue;
      const message = validate(f, values[f.key] ?? "", values);
      if (message) map.set(f.key, message);
    }
    return map;
  }, [values]);
  // Only block saving on fields that were changed (old data may predate the rules).
  const blocking = changed.filter((f) => errors.has(f.key));
  const changedGroups = new Set(changed.map((f) => f.group));
  const errorGroups = new Set(blocking.map((f) => f.group));

  const setValue = (key: string, value: string) => setValues((prev) => ({ ...prev, [key]: value }));

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!changed.length) return;
    if (blocking.length) {
      setShowErrors(true);
      setActiveTab(blocking[0].group);
      return;
    }
    const payload = changed.map((f) => ({
      key: f.key,
      name: f.name,
      setting_group: f.group,
      type: f.type,
      value: (values[f.key] ?? "").trim(),
    }));
    const result = await updateSettingsData(payload);
    if (!result) return; // api.ts showed the server's message; edits stay on screen.

    // Take the server's cleaned values (e.g. upper-cased prefixes).
    const rows = (Array.isArray(result) ? result : [result]) as Setting[];
    const next = { ...values };
    for (const r of rows) if (r.key && r.key in next) next[r.key] = String(r.value ?? "");
    setValues(next);
    setSaved(next);
    setShowErrors(false);
  };

  const group = GROUPS.find((g) => g.id === activeTab)!;
  const fields = FIELDS.filter((f) => f.group === activeTab && (!f.visible || f.visible(values)));
  const sections = [...new Set(fields.map((f) => f.section ?? ""))];

  return (
    <div className="pb-24">
      <Breadcrumb items={[{ label: "Administration" }, { label: "Settings" }]} />
      <PageHeader title="Settings" description="School profile and the rules the app follows. Only admins can change these." />

      <form onSubmit={handleSubmit} className="grid gap-6 lg:grid-cols-[230px_1fr]">
        <nav className="h-fit rounded-xl border border-border bg-card p-2 lg:sticky lg:top-20">
          {GROUPS.map((g) => (
            <button
              key={g.id}
              type="button"
              onClick={() => setActiveTab(g.id)}
              className={`flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
                activeTab === g.id ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted hover:text-foreground"
              }`}
            >
              {g.icon}
              <span className="flex-1 text-left">{g.label}</span>
              {errorGroups.has(g.id) && showErrors ? (
                <span className="h-2 w-2 rounded-full bg-red-500" title="Has a problem" />
              ) : changedGroups.has(g.id) ? (
                <span className="h-2 w-2 rounded-full bg-amber-400" title="Unsaved changes" />
              ) : null}
            </button>
          ))}
        </nav>

        <div className="rounded-xl border border-border bg-card p-5">
          <div className="mb-5 flex items-start justify-between gap-4">
            <div>
              <h2 className="text-lg font-semibold text-foreground">{group.label}</h2>
              <p className="mt-1 text-sm text-muted-foreground">{group.description}</p>
            </div>
            {getLoading && (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-muted px-3 py-1 text-xs font-medium text-muted-foreground">
                <Loader2 className="h-3.5 w-3.5 animate-spin" /> Loading
              </span>
            )}
          </div>

          {activeTab === "general" && (
            <div className="mb-6 grid gap-4 md:grid-cols-2">
              <ImageSettingCard
                title="School logo"
                help="Shown in the sidebar. PNG, JPG or WEBP, up to 2 MB. A square image works best."
                value={images.school_logo}
                endpoint="/settings/logo"
                field="logo"
                types={["image/png", "image/jpeg", "image/webp"]}
                typesLabel="a PNG, JPG or WEBP image"
                maxBytes={2 * 1024 * 1024}
                size="lg"
                onChange={(v) => setImages((prev) => ({ ...prev, school_logo: v }))}
              />
              <ImageSettingCard
                title="Favicon"
                help="The small icon in the browser tab and bookmarks. PNG or ICO, up to 512 KB. Square, 64×64 or larger. Without one, the EduSyncOne icon is used."
                value={images.school_favicon}
                endpoint="/settings/favicon"
                field="favicon"
                types={["image/png", "image/x-icon", "image/vnd.microsoft.icon"]}
                accept=".png,.ico,image/png,image/x-icon"
                typesLabel="a PNG or ICO image"
                maxBytes={512 * 1024}
                size="sm"
                onChange={(v) => setImages((prev) => ({ ...prev, school_favicon: v }))}
              />
              <div className="md:col-span-2">
                <ImageSettingCard
                  title="Home page background"
                  help="The photo behind the welcome card on the home page. JPG, PNG or WEBP, up to 5 MB. A wide photo works best, at least 1600 px across. Without one, the built-in photo is used."
                  value={images.home_background}
                  endpoint="/settings/home-background"
                  field="background"
                  types={["image/png", "image/jpeg", "image/webp"]}
                  typesLabel="a JPG, PNG or WEBP image"
                  maxBytes={5 * 1024 * 1024}
                  size="wide"
                  onChange={(v) => setImages((prev) => ({ ...prev, home_background: v }))}
                />
              </div>
            </div>
          )}

          {activeTab === "notifications" && (
            <p className="mb-5 flex items-start gap-2 rounded-lg bg-amber-50 p-3 text-xs text-amber-800">
              <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              Sending emails and SMS isn't set up in this version yet. These switches are saved and will apply once it is.
            </p>
          )}

          <div className="space-y-6">
            {sections.map((section) => (
              <fieldset key={section || "main"}>
                {section && <legend className="mb-3 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{section}</legend>}
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  {fields
                    .filter((f) => (f.section ?? "") === section)
                    .map((f) => (
                      <SettingInput
                        key={f.key}
                        field={f}
                        value={values[f.key] ?? ""}
                        changed={(values[f.key] ?? "") !== (saved[f.key] ?? "")}
                        error={(values[f.key] ?? "") !== (saved[f.key] ?? "") ? errors.get(f.key) ?? null : null}
                        onChange={(v) => setValue(f.key, v)}
                      />
                    ))}
                </div>
              </fieldset>
            ))}
          </div>

          {activeTab === "students" && values.student_code_generated_by === "manual" && (
            <p className="mt-4 text-xs text-muted-foreground">Manual codes: the prefix and length still check codes typed on the Students page.</p>
          )}
        </div>

        {/* Save bar */}
        {changed.length > 0 && (
          <div className="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-card/95 px-4 py-3 shadow-[0_-4px_12px_rgba(0,0,0,0.06)] backdrop-blur lg:left-64">
            <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3">
              <p className="text-sm text-foreground">
                <span className="font-semibold">{changed.length}</span> unsaved change{changed.length === 1 ? "" : "s"} in{" "}
                {[...changedGroups].map((id) => GROUPS.find((g) => g.id === id)?.label).join(", ")}
                {blocking.length > 0 && (
                  <span className="ml-2 text-red-600">· {blocking.length} to fix</span>
                )}
              </p>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={updateLoading}
                  onClick={() => {
                    setValues(saved);
                    setShowErrors(false);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-border px-4 py-2 text-sm font-medium hover:bg-muted disabled:opacity-60"
                >
                  <RotateCcw className="h-4 w-4" /> Discard
                </button>
                <button
                  type="submit"
                  disabled={updateLoading}
                  className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:opacity-90 disabled:opacity-60"
                >
                  {updateLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                  {updateLoading ? "Saving..." : "Save changes"}
                </button>
              </div>
            </div>
          </div>
        )}
      </form>
    </div>
  );
};

/* ------------------------------------------------------------------ */
/* Field                                                               */
/* ------------------------------------------------------------------ */

function SettingInput({
  field,
  value,
  changed,
  error,
  onChange,
}: {
  field: FieldDef;
  value: string;
  changed: boolean;
  error: string | null;
  onChange: (value: string) => void;
}) {
  const id = `setting-${field.key}`;
  const inputClass = `h-10 w-full rounded-lg border bg-background px-3 text-sm text-foreground focus:outline-none focus:ring-2 ${
    error ? "border-red-400 focus:ring-red-200" : "border-border focus:ring-primary/30"
  }`;

  let control: ReactNode;
  if (field.type === "textarea") {
    control = (
      <textarea
        id={id}
        value={value}
        maxLength={field.maxLength}
        onChange={(e) => onChange(e.target.value)}
        rows={3}
        className={`w-full resize-none rounded-lg border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 ${
          error ? "border-red-400 focus:ring-red-200" : "border-border focus:ring-primary/30"
        }`}
      />
    );
  } else if (field.type === "select" || field.type === "timezone") {
    const options = field.type === "timezone" ? timeZoneOptions : field.options ?? [];
    control = (
      <Select value={value || undefined} onValueChange={onChange}>
        <SelectTrigger id={id} className={`w-full rounded-lg bg-background text-sm ${error ? "border-red-400" : "border-border"}`}>
          <SelectValue placeholder={field.type === "timezone" ? "Select time zone" : "Not set"} />
        </SelectTrigger>
        <SelectContent className="max-h-72">
          {options.map((o) => (
            <SelectItem key={o.value} value={o.value}>
              {o.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    );
  } else if (field.type === "days") {
    const chosen = new Set(value.split(",").filter(Boolean));
    control = (
      <div className="flex flex-wrap gap-2" role="group" aria-labelledby={`${id}-label`}>
        {DAYS.map((d) => {
          const on = chosen.has(d.value);
          return (
            <button
              key={d.value}
              type="button"
              aria-pressed={on}
              onClick={() => {
                const next = new Set(chosen);
                if (on) next.delete(d.value);
                else next.add(d.value);
                onChange(DAYS.map((x) => x.value).filter((x) => next.has(x)).join(","));
              }}
              className={`w-14 rounded-lg border py-1.5 text-sm font-medium transition ${
                on ? "border-amber-400 bg-amber-50 text-amber-800" : "border-border bg-background text-foreground hover:border-[#4a4ebd]"
              }`}
            >
              {d.label}
            </button>
          );
        })}
        <span className="self-center text-xs text-muted-foreground">
          {chosen.size ? `${chosen.size} off, ${7 - chosen.size} working` : "No weekly off"}
        </span>
      </div>
    );
  } else {
    control = (
      <input
        id={id}
        type={field.type === "url" ? "url" : field.type === "email" ? "email" : field.type === "number" ? "number" : "text"}
        value={value}
        min={field.min}
        max={field.max}
        maxLength={field.maxLength}
        placeholder={field.placeholder}
        onChange={(e) => onChange(e.target.value)}
        className={inputClass}
      />
    );
  }

  return (
    <div className={field.wide ? "sm:col-span-2" : ""}>
      <label id={`${id}-label`} htmlFor={id} className="mb-1.5 flex items-center gap-1.5 text-sm font-medium text-foreground">
        {field.name}
        {field.required && <span className="text-red-500">*</span>}
        {changed && <span className="h-1.5 w-1.5 rounded-full bg-amber-400" title="Changed" />}
      </label>
      {control}
      {error ? (
        <p className="mt-1 text-xs text-red-600">{error}</p>
      ) : field.help ? (
        <p className="mt-1 text-xs text-muted-foreground">{field.help}</p>
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Image upload (logo, favicon)                                        */
/* ------------------------------------------------------------------ */

function ImageSettingCard({
  title,
  help,
  value,
  endpoint,
  field,
  types,
  accept,
  typesLabel,
  maxBytes,
  size,
  onChange,
}: {
  title: string;
  help: string;
  value: string;
  endpoint: string;
  field: string;
  types: string[];
  accept?: string;
  typesLabel: string;
  maxBytes: number;
  size: "sm" | "lg" | "wide";
  onChange: (value: string) => void;
}) {
  const dispatch = useAppDispatch();
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<"upload" | "remove" | null>(null);
  const [error, setError] = useState("");
  const src = getProfileImageUrl(value);
  const limit = maxBytes >= 1024 * 1024 ? `${maxBytes / (1024 * 1024)} MB` : `${Math.round(maxBytes / 1024)} KB`;

  const store = (setting?: Setting) => {
    if (!setting) return;
    const v = String(setting.value ?? "");
    onChange(v);
    dispatch(updateSettingsInStore({ ...setting, value: v }));
  };

  const upload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    // Some systems report .ico files with no type; the server checks again.
    const isIco = file.name.toLowerCase().endsWith(".ico");
    if (!types.includes(file.type) && !(isIco && types.includes("image/x-icon"))) return setError(`Please choose ${typesLabel}.`);
    if (file.size > maxBytes) return setError(`${title} must be ${limit} or smaller.`);
    setError("");
    setBusy("upload");
    try {
      const body = new FormData();
      body.append(field, file);
      const response = await api.post(endpoint, body);
      store(response.data?.data as Setting | undefined);
    } catch {
      // api.ts shows the reason.
    } finally {
      setBusy(null);
    }
  };

  const remove = async () => {
    setError("");
    setBusy("remove");
    try {
      const response = await api.delete(endpoint);
      store(response.data?.data as Setting | undefined);
      onChange("");
    } catch {
      // api.ts shows the reason.
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="rounded-xl border border-dashed border-border bg-muted/30 p-4">
      <p className="mb-3 text-sm font-medium text-foreground">{title}</p>
      <div className="flex items-start gap-4">
        <div
          className={`flex shrink-0 items-center justify-center overflow-hidden rounded-2xl border border-border bg-white shadow-sm ${
            size === "wide" ? "h-24 w-40 sm:h-28 sm:w-52" : "h-24 w-24"
          }`}
        >
          {src ? (
            <img
              src={src}
              alt={title}
              className={size === "sm" ? "h-12 w-12 object-contain" : size === "wide" ? "h-full w-full object-cover" : "h-full w-full object-contain p-2"}
            />
          ) : (
            <School className="h-9 w-9 text-muted-foreground/50" />
          )}
        </div>
        <div className="min-w-0">
          <p className="text-xs text-muted-foreground">{help}</p>
          {size === "sm" && src && (
            <div className="mt-2 inline-flex max-w-full items-center gap-2 rounded-t-lg border border-b-0 border-border bg-background px-3 py-1.5 text-xs text-foreground">
              <img src={src} alt="" className="h-4 w-4 object-contain" />
              <span className="truncate">Tab preview</span>
            </div>
          )}
          <div className="mt-3 flex flex-wrap gap-2">
            <input ref={inputRef} type="file" accept={accept ?? types.join(",")} className="hidden" onChange={upload} data-testid={`${field}-input`} />
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => inputRef.current?.click()}
              className="inline-flex items-center gap-2 rounded-lg bg-primary px-3.5 py-2 text-sm font-medium text-primary-foreground hover:opacity-90 disabled:opacity-60"
            >
              {busy === "upload" ? <Loader2 className="h-4 w-4 animate-spin" /> : <ImagePlus className="h-4 w-4" />}
              {busy === "upload" ? "Uploading..." : value ? "Change" : "Upload"}
            </button>
            {value && (
              <button
                type="button"
                disabled={busy !== null}
                onClick={remove}
                className="inline-flex items-center gap-2 rounded-lg bg-muted px-3.5 py-2 text-sm font-medium text-red-600 hover:bg-red-50 disabled:opacity-60"
              >
                {busy === "remove" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
                Remove
              </button>
            )}
          </div>
          {error && <p className="mt-2 text-xs text-red-600">{error}</p>}
        </div>
      </div>
    </div>
  );
}

export default Settings;
