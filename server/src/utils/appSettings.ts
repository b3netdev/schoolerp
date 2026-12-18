/**
 * Settings the server itself acts on, read from the settings table with safe
 * defaults (the value in force when a setting was never saved).
 */
import { query } from "../db/query.js";
import { AppError } from "./AppError.js";

const DEFAULT_PASSWORD_MIN = 6;

async function settingValue(key: string): Promise<string> {
  const result = await query<{ value: string | null }>(
    `SELECT value FROM settings WHERE "key" = $1 AND deleted_at IS NULL LIMIT 1`,
    [key],
  );
  return String(result.rows[0]?.value ?? "").trim();
}

/** Minimum password length (Settings → Security). Default 6. */
export async function getPasswordMinLength(): Promise<number> {
  const n = Number(await settingValue("password_min_length"));
  return Number.isInteger(n) && n >= 6 && n <= 32 ? n : DEFAULT_PASSWORD_MIN;
}

/** Throws a 400 when the password is shorter than the configured minimum. */
export async function assertPasswordLength(password: string, label = "Password"): Promise<void> {
  const min = await getPasswordMinLength();
  if (password.length < min) throw new AppError(`${label} must be at least ${min} characters.`, 400);
}

/** Settings → Students → Roll number: "auto" (default) gives the next free roll on enrolment. */
export async function getRollNumberMode(): Promise<"auto" | "manual"> {
  return (await settingValue("roll_number_mode")) === "manual" ? "manual" : "auto";
}

/**
 * Settings → Academic: how many days back a teacher may mark attendance
 * (0 = today only). null = no limit (the default).
 */
export async function getTeacherAttendanceWindow(): Promise<number | null> {
  const raw = await settingValue("teacher_attendance_edit_days");
  if (raw === "") return null;
  const n = Number(raw);
  return Number.isInteger(n) && n >= 0 ? n : null;
}
