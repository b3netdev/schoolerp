import bcrypt from "bcrypt";

import { query } from "../db/query.js";

/**
 * bcrypt cost factor.
 */
const BCRYPT_SALT_ROUNDS = 12;

const tableName = "teachers";

/** Columns the update may write (keys of TeacherUpdatePayload except password). */
const UPDATABLE_COLUMNS = new Set([
  "first_name", "last_name", "employee_code", "email", "phone", "alternate_phone",
  "gender", "date_of_birth", "blood_group", "marital_status",
  "current_address", "permanent_address", "city", "state", "country", "pincode",
  "qualification", "specialization", "experience_years", "joining_date", "employment_type", "status",
  "basic_salary", "bank_name", "bank_account_number", "ifsc_code", "pan_number",
  "emergency_contact_name", "emergency_contact_phone", "emergency_contact_relation",
  "profile_image", "remarks",
]);

type TeacherStatusFilter =
  | "all"
  | "active"
  | "inactive"
  | "resigned"
  | "trash";

export interface TeacherListResult {
  teachers: Teacher[];
  total: number;
  page: number;
    limit: number;
  totalPages: number;
  /** Set when a focus id was asked for: whether it is in this filtered list. */
  focus_found?: boolean;
}

export interface Teacher {
  id: number;
  employee_code: string;

  // Basic teacher details
  first_name: string;
  last_name?: string | null;
  email?: string | null;
  phone?: string | null;
  alternate_phone?: string | null;

  // Personal details
  gender?: string | null;
  date_of_birth?: string | null;
  blood_group?: string | null;
  marital_status?: string | null;

  // Address details
  current_address?: string | null;
  permanent_address?: string | null;
  city?: string | null;
  state?: string | null;
  country?: string | null;
  pincode?: string | null;

  // Professional details
  qualification?: string | null;
  specialization?: string | null;
  experience_years?: number | null;
  joining_date?: string | null;
  employment_type?: string | null;
  status?: string | null;

  // Salary / HR details
  basic_salary?: number | null;
  bank_name?: string | null;
  bank_account_number?: string | null;
  ifsc_code?: string | null;
  pan_number?: string | null;

  // Emergency contact
  emergency_contact_name?: string | null;
  emergency_contact_phone?: string | null;
  emergency_contact_relation?: string | null;

  // Profile
  profile_image?: string | null;
  remarks?: string | null;

  created_at: Date;
  updated_at: Date;
  deleted_at?: Date | null;

  /** Current-session duties (only on list results). */
  period_count?: number;
  class_teacher_of?: string[];
  exam_assign_count?: number;
}

export interface TeacherDuties {
  periods: number;
  class_teacher_of: string[];
  open_exam_assignments: number;
}

export interface TeacherLinks {
  routines: number;
  class_sections: number;
  exam_assignments: number;
  marks: number;
  attendance: number;
}

/** Fields only admins may see. */
export const TEACHER_PRIVATE_FIELDS = [
  "basic_salary",
  "bank_name",
  "bank_account_number",
  "ifsc_code",
  "pan_number",
  "current_address",
  "permanent_address",
  "date_of_birth",
  "marital_status",
  "emergency_contact_name",
  "emergency_contact_phone",
  "emergency_contact_relation",
  "remarks",
] as const;


export interface TeacherPayload {
  first_name: string;
  last_name?: string;
  employee_code?: string;
  password?: string | null;

  email?: string;
  phone?: string;
  alternate_phone?: string;

  gender?: string;
  date_of_birth?: string;
  blood_group?: string;
  marital_status?: string;

  current_address?: string;
  permanent_address?: string;
  city?: string;
  state?: string;
  country?: string;
  pincode?: string;

  qualification?: string;
  specialization?: string;
  experience_years?: number;
  joining_date?: string;
  employment_type?: string;
  status?: string;

  basic_salary?: number;
  bank_name?: string;
  bank_account_number?: string;
  ifsc_code?: string;
  pan_number?: string;

  emergency_contact_name?: string;
  emergency_contact_phone?: string;
  emergency_contact_relation?: string;

  profile_image?: string;
  remarks?: string;
}


export interface TeacherUpdatePayload {
  first_name?: string | null;
  last_name?: string | null;
  employee_code?: string | null;

  password?: string | null;

  email?: string | null;
  phone?: string | null;
  alternate_phone?: string | null;

  gender?: string | null;
  date_of_birth?: string | null;
  blood_group?: string | null;
  marital_status?: string | null;

  current_address?: string | null;
  permanent_address?: string | null;
  city?: string | null;
  state?: string | null;
  country?: string | null;
  pincode?: string | null;

  qualification?: string | null;
  specialization?: string | null;
  experience_years?: number | null;
  joining_date?: string | null;
  employment_type?: string | null;
  status?: string | null;

  basic_salary?: number | null;
  bank_name?: string | null;
  bank_account_number?: string | null;
  ifsc_code?: string | null;
  pan_number?: string | null;

  emergency_contact_name?: string | null;
  emergency_contact_phone?: string | null;
  emergency_contact_relation?: string | null;

  profile_image?: string | null;
  remarks?: string | null;
}

export interface TeacherLoginRecord {
  id: number;
  employee_code: string;
  first_name: string;
  last_name: string | null;
  email: string | null;
  password: string | null;
  status: string | null;
  profile_image: string | null;
}


const teacherSelectFields = `
  id,
  employee_code,
  first_name,
  last_name,
  email,
  phone,
  alternate_phone,
  gender,
  to_char(date_of_birth, 'YYYY-MM-DD') AS date_of_birth,
  blood_group,
  marital_status,
  current_address,
  permanent_address,
  city,
  state,
  country,
  pincode,
  qualification,
  specialization,
  experience_years,
  to_char(joining_date, 'YYYY-MM-DD') AS joining_date,
  employment_type,
  status,
  basic_salary,
  bank_name,
  bank_account_number,
  ifsc_code,
  pan_number,
  emergency_contact_name,
  emergency_contact_phone,
  emergency_contact_relation,
  profile_image,
  remarks,
  created_at,
  updated_at,
  deleted_at
`;

export class TeacherModel {
  /**
   * Hash password only when a real password
   * has been supplied.
   *
   * CREATE:
   * null means store NULL.
   */
  private static async hashPasswordIfProvided(
    password?: string | null,
  ): Promise<string | null> {
    if (
      typeof password !== "string" ||
      password.trim() === ""
    ) {
      return null;
    }

    return bcrypt.hash(
      password,
      BCRYPT_SALT_ROUNDS,
    );
  }

  /**
   * FIND ALL TEACHERS
   *
   * Password is NEVER returned.
   */
  static async findAll(
    status: TeacherStatusFilter = "all",
    page: number = 1,
    limit: number = 10,
        search = "",
    academicYearId: number | null = null,
    /** Return the page that contains this teacher (same filters and order). */
    focusId: number | null = null,
  ): Promise<TeacherListResult> {
    const safePage = Number.isInteger(page) && page > 0 ? page : 1;
    const safeLimit = Number.isInteger(Number(limit)) && Number(limit) > 0 ? Math.min(Number(limit), 500) : 10;

    const values: unknown[] = [];
    const conditions: string[] = [];

    if (status === "trash") {
      conditions.push("t.deleted_at IS NOT NULL");
    } else {
      conditions.push("t.deleted_at IS NULL");

      if (status !== "all") {
        values.push(status);
        conditions.push(`t.status = $${values.length}`);
      }
    }

    const keyword = search.trim();
    if (keyword) {
      values.push(`%${keyword.toLowerCase()}%`);
      const n = values.length;
      conditions.push(`(
        LOWER(CONCAT_WS(' ', t.first_name, t.last_name)) LIKE $${n}
        OR LOWER(t.employee_code) LIKE $${n}
        OR LOWER(COALESCE(t.email, '')) LIKE $${n}
        OR COALESCE(t.phone, '') LIKE $${n}
        OR LOWER(COALESCE(t.specialization, '')) LIKE $${n}
      )`);
    }

    const where = conditions.join(" AND ");

    const totalResult = await query<{ total: number }>(
      `SELECT COUNT(*)::int AS total FROM ${tableName} t WHERE ${where}`,
      values,
    );

        const total = Number(totalResult.rows[0]?.total ?? 0);
    const totalPages = Math.max(1, Math.ceil(total / safeLimit));

    let requestedPage = safePage;
    let focusFound: boolean | undefined;
    if (focusId) {
      const position = await query<{ rn: number }>(
        `SELECT rn FROM (
           SELECT t.id, ROW_NUMBER() OVER (ORDER BY t.first_name ASC, t.last_name ASC, t.id ASC) AS rn
             FROM ${tableName} t
            WHERE ${where}
         ) x
         WHERE x.id = $${values.length + 1}`,
        [...values, focusId],
      );
      focusFound = Boolean(position.rows[0]);
      if (position.rows[0]) requestedPage = Math.ceil(Number(position.rows[0].rn) / safeLimit);
    }
    const normalizedPage = Math.min(requestedPage, totalPages);
    const offset = (normalizedPage - 1) * safeLimit;

    const paginatedValues = [...values, safeLimit, offset, academicYearId];
    const limitIndex = values.length + 1;
    const offsetIndex = values.length + 2;
    const yearIndex = values.length + 3;

    // Only one table in the outer FROM, so plain column names are unambiguous.
    const fields = teacherSelectFields;

    const result = await query<Teacher>(
      `
        SELECT
          ${fields},
          (SELECT COUNT(*)::int FROM class_routine cr
            WHERE cr.teacher_id = t.id AND cr.deleted_at IS NULL AND cr.academic_year_id = $${yearIndex}) AS period_count,
          COALESCE((SELECT ARRAY_AGG(c.class_name || '-' || sec.name ORDER BY c.display_order, sec.name)
            FROM class_section_relation csr
            JOIN classes c ON c.id = csr.class_id
            JOIN section sec ON sec.id = csr.section_id
            WHERE csr.teacher_id = t.id AND csr.deleted_at IS NULL AND csr.academic_year_id = $${yearIndex}), '{}') AS class_teacher_of,
          (SELECT COUNT(*)::int FROM exam_assign ea
            WHERE ea.teacher_id = t.id AND ea.deleted_at IS NULL AND ea.academic_year_id = $${yearIndex}) AS exam_assign_count
        FROM ${tableName} t
        WHERE ${where}
        ORDER BY t.first_name ASC, t.last_name ASC, t.id ASC
        LIMIT $${limitIndex}
        OFFSET $${offsetIndex}
      `,
      paginatedValues,
    );

        return {
      teachers: result.rows,
      total,
      page: normalizedPage,
      limit: safeLimit,
      totalPages,
      ...(focusFound === undefined ? {} : { focus_found: focusFound }),
    };
  }

  /** What this teacher is still responsible for in the given session. */
  static async duties(id: number, academicYearId: number): Promise<TeacherDuties> {
    const result = await query<TeacherDuties>(
      `
        SELECT
          (SELECT COUNT(*)::int FROM class_routine
            WHERE teacher_id = $1 AND deleted_at IS NULL AND academic_year_id = $2) AS periods,
          COALESCE((SELECT ARRAY_AGG(c.class_name || '-' || sec.name ORDER BY c.display_order, sec.name)
            FROM class_section_relation csr
            JOIN classes c ON c.id = csr.class_id
            JOIN section sec ON sec.id = csr.section_id
            WHERE csr.teacher_id = $1 AND csr.deleted_at IS NULL AND csr.academic_year_id = $2), '{}') AS class_teacher_of,
          (SELECT COUNT(*)::int FROM exam_assign
            WHERE teacher_id = $1 AND deleted_at IS NULL AND academic_year_id = $2
              AND (assign_till IS NULL OR assign_till > NOW())) AS open_exam_assignments
      `,
      [id, academicYearId],
    );
    return result.rows[0] ?? { periods: 0, class_teacher_of: [], open_exam_assignments: 0 };
  }

  /** Every row in any session that points at this teacher (blocks permanent delete). */
  static async links(id: number): Promise<TeacherLinks> {
    const result = await query<TeacherLinks>(
      `
        SELECT
          (SELECT COUNT(*)::int FROM class_routine WHERE teacher_id = $1) AS routines,
          (SELECT COUNT(*)::int FROM class_section_relation WHERE teacher_id = $1) AS class_sections,
          (SELECT COUNT(*)::int FROM exam_assign WHERE teacher_id = $1) AS exam_assignments,
          (SELECT COUNT(*)::int FROM marks_entry WHERE entered_by_teacher_id = $1) AS marks,
          (SELECT COUNT(*)::int FROM student_attendence WHERE teacher_id = $1) AS attendance
      `,
      [id],
    );
    return result.rows[0];
  }

  /** Another teacher (live or trashed) using this value. */
  static async findByUnique(
    field: "email" | "phone" | "employee_code",
    value: string,
    excludeId?: number,
  ): Promise<{ id: number; name: string; trashed: boolean } | null> {
    const column = field === "email" ? "LOWER(email)" : field === "employee_code" ? "UPPER(employee_code)" : "phone";
    const normalized = field === "email" ? value.toLowerCase() : field === "employee_code" ? value.toUpperCase() : value;
    const result = await query<{ id: number; name: string; trashed: boolean }>(
      `
        SELECT id, CONCAT_WS(' ', first_name, last_name) AS name, deleted_at IS NOT NULL AS trashed
        FROM ${tableName}
        WHERE ${column} = $1 AND ($2::int IS NULL OR id <> $2)
        ORDER BY deleted_at NULLS FIRST
        LIMIT 1
      `,
      [normalized, excludeId ?? null],
    );
    return result.rows[0] ?? null;
  }

  /**
   * GENERATE EMPLOYEE CODE
   */
  static async generateEmployeeCode(
    prefix: string,
    totalLength: number,
  ): Promise<string> {
    const cleanedPrefix =
      prefix.trim().toUpperCase();

    if (!cleanedPrefix) {
      throw new Error(
        "Employee code prefix is required",
      );
    }

    if (
      !Number.isInteger(totalLength) ||
      totalLength <= 0
    ) {
      throw new Error(
        "Employee code length must be a positive integer",
      );
    }

    const numericPartLength =
      totalLength -
      cleanedPrefix.length;

    if (
      numericPartLength <= 0
    ) {
      throw new Error(
        "Employee code length must be greater than the prefix length",
      );
    }

    const result = await query<{
      sequence_value: string;
    }>(
      `
      SELECT nextval(
        'teacher_employee_code_seq'
      )::text AS sequence_value
      `,
    );

    const sequenceValue =
      result.rows[0]
        .sequence_value;

    if (
      sequenceValue.length >
      numericPartLength
    ) {
      throw new Error(
        "Employee code sequence exceeded the configured length",
      );
    }

    const paddedNumber =
      sequenceValue.padStart(
        numericPartLength,
        "0",
      );

    return `${cleanedPrefix}${paddedNumber}`;
  }

 
  static async findById(
    id: number,
  ): Promise<Teacher | null> {
    const result =
      await query<Teacher>(
        `
        SELECT
          ${teacherSelectFields}
        FROM ${tableName}
        WHERE id = $1
          AND deleted_at IS NULL
        LIMIT 1
        `,
        [id],
      );

    return result.rows[0] || null;
  }

  /**
   * CHECK UNIQUE VALUE
   */
  static async alreadyExists(
    field: string,
    value: string,
    excludeId?: number,
  ): Promise<boolean> {
    /**
     * Prevent arbitrary column names
     * from entering the SQL statement.
     */
    const allowedFields = [
      "employee_code",
      "email",
      "phone",
    ];

    if (
      !allowedFields.includes(field)
    ) {
      throw new Error(
        "Invalid teacher field",
      );
    }

    let queryText = `
      SELECT 1
      FROM ${tableName}
      WHERE ${field} = $1
        AND deleted_at IS NULL
    `;

    const queryParams: (
      | string
      | number
    )[] = [value];

    if (
      excludeId !== undefined
    ) {
      queryText += `
        AND id != $2
      `;

      queryParams.push(
        excludeId,
      );
    }

    queryText += `
      LIMIT 1
    `;

    const result =
      await query(
        queryText,
        queryParams,
      );

    return (
      result.rows.length > 0
    );
  }

  static async create(
    data: TeacherPayload,
  ): Promise<Teacher> {
    const hashedPassword =
      await this.hashPasswordIfProvided(
        data.password,
      );

    const result =
      await query<Teacher>(
        `
        INSERT INTO ${tableName} (
          first_name,
          last_name,
          employee_code,
          password,
          email,
          phone,
          alternate_phone,

          gender,
          date_of_birth,
          blood_group,
          marital_status,

          current_address,
          permanent_address,
          city,
          state,
          country,
          pincode,

          qualification,
          specialization,
          experience_years,
          joining_date,
          employment_type,
          status,

          basic_salary,
          bank_name,
          bank_account_number,
          ifsc_code,
          pan_number,

          emergency_contact_name,
          emergency_contact_phone,
          emergency_contact_relation,

          profile_image,
          remarks
        )
        VALUES (
          $1, $2, $3, $4, $5,
          $6, $7, $8, $9, $10,
          $11, $12, $13, $14, $15,
          $16, $17, $18, $19, $20,
          $21, $22, $23, $24, $25,
          $26, $27, $28, $29, $30,
          $31, $32, $33
        )
        RETURNING
          ${teacherSelectFields}
        `,
        [
          data.first_name,
          data.last_name ??
            null,
          data.employee_code ??
            null,

          /**
           * Only hashed password
           * reaches PostgreSQL.
           */
          hashedPassword,

          data.email ?? null,
          data.phone ?? null,
          data.alternate_phone ??
            null,

          data.gender ?? null,
          data.date_of_birth ??
            null,
          data.blood_group ??
            null,
          data.marital_status ??
            null,

          data.current_address ??
            null,
          data.permanent_address ??
            null,
          data.city ?? null,
          data.state ?? null,
          data.country ?? null,
          data.pincode ?? null,

          data.qualification ??
            null,
          data.specialization ??
            null,
          data.experience_years ??
            0,
          data.joining_date ??
            null,
          data.employment_type ??
            null,
          data.status ??
            "active",

          data.basic_salary ??
            null,
          data.bank_name ?? null,
          data.bank_account_number ??
            null,
          data.ifsc_code ?? null,
          data.pan_number ?? null,

          data.emergency_contact_name ??
            null,
          data.emergency_contact_phone ??
            null,
          data.emergency_contact_relation ??
            null,

          data.profile_image ??
            null,
          data.remarks ?? null,
        ],
      );

    return result.rows[0];
  }

  static async update(
    id: number,
    data: TeacherUpdatePayload,
  ): Promise<Teacher | null> {
    const sets: string[] = [];
    const values: unknown[] = [];

    for (const [key, value] of Object.entries(data)) {
      if (value === undefined || key === "password") continue;
      if (!UPDATABLE_COLUMNS.has(key)) continue;
      values.push(value);
      sets.push(`${key} = $${values.length}`);
    }

    if (typeof data.password === "string" && data.password.trim() !== "") {
      values.push(await bcrypt.hash(data.password.trim(), BCRYPT_SALT_ROUNDS));
      sets.push(`password = $${values.length}`);
    }

    if (!sets.length) return this.findById(id);

    values.push(id);
    const result = await query<Teacher>(
      `
        UPDATE ${tableName}
        SET ${sets.join(", ")}, updated_at = CURRENT_TIMESTAMP
        WHERE id = $${values.length} AND deleted_at IS NULL
        RETURNING ${teacherSelectFields}
      `,
      values,
    );

    return result.rows[0] || null;
  }

  static async findByEmployeeCodeForLogin(
    employeeCode: string,
  ): Promise<TeacherLoginRecord | null> {
    const result =
      await query<TeacherLoginRecord>(
        `
        SELECT
          id,
          employee_code,
          first_name,
          last_name,
          email,
          password,
          status,
          profile_image
        FROM ${tableName}
        WHERE UPPER(employee_code)
          = UPPER($1)
          AND deleted_at IS NULL
        LIMIT 1
        `,
        [
          employeeCode.trim(),
        ],
      );

    return (
      result.rows[0] ||
      null
    );
  }

  static async comparePassword(
    plainPassword: string,
    hashedPassword: string,
  ): Promise<boolean> {
    return bcrypt.compare(
      plainPassword,
      hashedPassword,
    );
  }

  /**
   * SOFT DELETE
   */
  static async delete(
    id: number,
  ): Promise<Teacher | null> {
    const result =
      await query<Teacher>(
        `
        UPDATE ${tableName}
        SET
          deleted_at =
            CURRENT_TIMESTAMP,

          updated_at =
            CURRENT_TIMESTAMP,

          status = 'inactive'

        WHERE id = $1
          AND deleted_at IS NULL

        RETURNING
          ${teacherSelectFields}
        `,
        [id],
      );

    return (
      result.rows[0] ||
      null
    );
  }

  /**
   * RESTORE
   */
  static async restore(
    id: number,
  ): Promise<Teacher | null> {
    const result =
      await query<Teacher>(
        `
        UPDATE ${tableName}
        SET
          deleted_at = NULL,
          updated_at =
            CURRENT_TIMESTAMP,
          status = 'active'

        WHERE id = $1
          AND deleted_at IS NOT NULL

        RETURNING
          ${teacherSelectFields}
        `,
        [id],
      );

    return (
      result.rows[0] ||
      null
    );
  }

  /**
   * PERMANENT DELETE
   */
  /** Stored photo path, including trashed teachers. */
  static async getProfileImage(id: number): Promise<string | null> {
    const result = await query<{ profile_image: string | null }>(
      `SELECT profile_image FROM ${tableName} WHERE id = $1 LIMIT 1`,
      [id],
    );
    return result.rows[0]?.profile_image ?? null;
  }

  static async hardDelete(
    id: number,
  ): Promise<boolean> {
    const result =
      await query(
        `
        DELETE FROM ${tableName}
        WHERE id = $1
          AND deleted_at IS NOT NULL
        `,
        [id],
      );

    return (
      (result.rowCount ?? 0) >
      0
    );
  }
}