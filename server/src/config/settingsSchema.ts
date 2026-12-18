/**
 * Every setting the Settings page may save, with its group, type and a check
 * that cleans the value or throws a readable message. Keys not listed here are
 * refused, so the settings table can't be filled with arbitrary data.
 * (The school logo has its own upload routes and isn't saved through here.)
 */

export type SettingDefinition = {
  name: string;
  group: "general" | "academic" | "users" | "students" | "security" | "notifications";
  type: string;
  /** Returns the cleaned value ("" = not set) or throws Error with a message. */
  clean: (raw: string) => string;
};

export const WEEK_DAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"] as const;

const fail = (message: string): never => {
  throw new Error(message);
};

const text =
  (label: string, max: number, opts: { required?: boolean; pattern?: RegExp; patternMessage?: string } = {}) =>
  (raw: string) => {
    const value = raw.trim().replace(/\s+/g, " ");
    if (!value) return opts.required ? fail(`${label} is required.`) : "";
    if (value.length > max) fail(`${label} can be at most ${max} characters.`);
    if (opts.pattern && !opts.pattern.test(value)) fail(opts.patternMessage ?? `${label} is not valid.`);
    return value;
  };

const multiline = (label: string, max: number) => (raw: string) => {
  const value = raw.trim();
  if (value.length > max) fail(`${label} can be at most ${max} characters.`);
  return value;
};

const integer =
  (label: string, min: number, max: number, opts: { required?: boolean } = {}) =>
  (raw: string) => {
    const value = raw.trim();
    if (!value) return opts.required ? fail(`${label} is required.`) : "";
    const n = Number(value);
    if (!Number.isInteger(n) || n < min || n > max) fail(`${label} must be a whole number from ${min} to ${max}.`);
    return String(n);
  };

const oneOf =
  (label: string, values: string[], opts: { required?: boolean } = {}) =>
  (raw: string) => {
    const value = raw.trim();
    if (!value) return opts.required ? fail(`${label} is required.`) : "";
    if (!values.includes(value)) fail(`${label} must be one of: ${values.join(", ")}.`);
    return value;
  };

const BOOL = ["true", "false"];

export const SETTINGS_SCHEMA: Record<string, SettingDefinition> = {
  /* ---------- School profile ---------- */
  school_name: { name: "School Name", group: "general", type: "text", clean: text("School name", 150, { required: true }) },
  school_short_name: { name: "Short Name", group: "general", type: "text", clean: text("Short name", 20) },
  school_phone: {
    name: "School Phone",
    group: "general",
    type: "text",
    clean: text("School phone", 20, { pattern: /^\+?[0-9][0-9\s-]{6,18}$/, patternMessage: "School phone must be a valid phone number." }),
  },
  school_email: {
    name: "School Email",
    group: "general",
    type: "email",
    clean: (raw) => text("School email", 150, { pattern: /^[^\s@]+@[^\s@]+\.[^\s@]+$/, patternMessage: "School email is not a valid email address." })(raw).toLowerCase(),
  },
  school_website: {
    name: "Website",
    group: "general",
    type: "url",
    clean: text("Website", 200, { pattern: /^https?:\/\/[^\s.]+\.[^\s]+$/i, patternMessage: "Website must start with http:// or https://." }),
  },
  timezone: {
    name: "Time Zone",
    group: "general",
    type: "timezone",
    clean: (raw) => {
      const value = raw.trim();
      if (!value) return "";
      try {
        new Intl.DateTimeFormat("en-US", { timeZone: value });
      } catch {
        fail("Time zone is not valid.");
      }
      return value;
    },
  },
  school_address: { name: "Address", group: "general", type: "textarea", clean: multiline("Address", 500) },
  school_city: { name: "City", group: "general", type: "text", clean: text("City", 60) },
  school_state: { name: "State", group: "general", type: "text", clean: text("State", 60) },
  school_pincode: {
    name: "PIN Code",
    group: "general",
    type: "text",
    clean: text("PIN code", 6, { pattern: /^[1-9][0-9]{5}$/, patternMessage: "PIN code must be 6 digits." }),
  },
  school_board: {
    name: "Board",
    group: "general",
    type: "select",
    clean: oneOf("Board", ["CBSE", "CISCE", "State Board", "IB", "Cambridge", "Other"]),
  },
  school_affiliation_no: { name: "Affiliation Number", group: "general", type: "text", clean: text("Affiliation number", 30) },
  school_udise_code: {
    name: "UDISE Code",
    group: "general",
    type: "text",
    clean: text("UDISE code", 11, { pattern: /^[0-9]{11}$/, patternMessage: "UDISE code must be 11 digits." }),
  },
  principal_name: { name: "Principal Name", group: "general", type: "text", clean: text("Principal name", 100) },
  school_established_year: {
    name: "Year Established",
    group: "general",
    type: "number",
    clean: integer("Year established", 1800, new Date().getFullYear()),
  },

  /* ---------- Academic ---------- */
  weekly_off_days: {
    name: "Weekly Off Days",
    group: "academic",
    type: "multiselect",
    clean: (raw) => {
      const days = [...new Set(raw.split(",").map((d) => d.trim().toLowerCase()).filter(Boolean))];
      for (const day of days) if (!(WEEK_DAYS as readonly string[]).includes(day)) fail(`"${day}" is not a day of the week.`);
      if (days.length >= 7) fail("At least one day must be a working day.");
      return WEEK_DAYS.filter((d) => days.includes(d)).join(",");
    },
  },
  teacher_attendance_edit_days: {
    name: "Teachers can mark attendance for past days",
    group: "academic",
    type: "number",
    clean: integer("Days teachers can go back", 0, 365),
  },

  /* ---------- Users (staff) ---------- */
  employee_code_generated_by: {
    name: "Employee Code Generated By",
    group: "users",
    type: "select",
    clean: oneOf("Employee code generated by", ["auto", "manual"], { required: true }),
  },
  employee_code_prefix: {
    name: "Employee Code Prefix",
    group: "users",
    type: "text",
    clean: (raw) => text("Employee code prefix", 6, { pattern: /^[A-Za-z0-9]+$/, patternMessage: "Employee code prefix can only have letters and digits." })(raw).toUpperCase(),
  },
  employee_code_length: { name: "Employee Code Length", group: "users", type: "number", clean: integer("Employee code length", 3, 10, { required: true }) },

  /* ---------- Students ---------- */
  student_code_generated_by: {
    name: "Student Code Generated By",
    group: "students",
    type: "select",
    clean: oneOf("Student code generated by", ["auto", "manual"], { required: true }),
  },
  student_code_prefix: {
    name: "Student Code Prefix",
    group: "students",
    type: "text",
    clean: (raw) => text("Student code prefix", 6, { pattern: /^[A-Za-z0-9]+$/, patternMessage: "Student code prefix can only have letters and digits." })(raw).toUpperCase(),
  },
  student_code_length: { name: "Student Code Length", group: "students", type: "number", clean: integer("Student code length", 3, 10, { required: true }) },
  roll_number_mode: {
    name: "Roll Number",
    group: "students",
    type: "select",
    clean: oneOf("Roll number", ["auto", "manual"]),
  },

  /* ---------- Security ---------- */
  password_min_length: { name: "Minimum Password Length", group: "security", type: "number", clean: integer("Minimum password length", 6, 32) },

  /* ---------- Notifications ---------- */
  email_notification: { name: "Email Notification", group: "notifications", type: "select", clean: oneOf("Email notification", BOOL) },
  sms_notification: { name: "SMS Notification", group: "notifications", type: "select", clean: oneOf("SMS notification", BOOL) },
};
