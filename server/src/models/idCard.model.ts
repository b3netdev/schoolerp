import { query } from "../db/query.js";

export type IdCardSection = {
  class_section_id: number;
  class_name: string;
  section_name: string;
  student_count: number;
};

export type StudentIdCard = {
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

export type TeacherIdCard = {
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

/** Latest value of one student_meta key (keys are fixed strings in this file, never user input). */
const meta = (key: string) =>
  `(SELECT m.meta_value FROM student_meta m
     WHERE m.student_id = s.id AND m.meta_key = '${key}' AND m.deleted_at IS NULL
     ORDER BY m.id DESC LIMIT 1)`;

export class IdCardModel {
  static async session(yearId: number) {
    const result = await query<{ id: number; name: string; start_date: string; end_date: string }>(
      `SELECT id, name, to_char(start_date, 'YYYY-MM-DD') AS start_date, to_char(end_date, 'YYYY-MM-DD') AS end_date
         FROM academic_session WHERE id = $1`,
      [yearId],
    );
    return result.rows[0] ?? null;
  }

  /** Sections that have students this session. */
  static async sections(yearId: number): Promise<IdCardSection[]> {
    const result = await query<IdCardSection>(
      `SELECT csr.id AS class_section_id, c.class_name, sec.name AS section_name,
              COUNT(DISTINCT s.id)::int AS student_count
         FROM class_section_relation csr
         JOIN classes c ON c.id = csr.class_id AND c.deleted_at IS NULL
         JOIN section sec ON sec.id = csr.section_id AND sec.deleted_at IS NULL
         JOIN student_class_relation sc
           ON sc.class_section_id = csr.id AND sc.deleted_at IS NULL AND sc.academic_year_id = $1
         JOIN students s ON s.id = sc.student_id AND s.deleted_at IS NULL
        WHERE csr.deleted_at IS NULL
        GROUP BY csr.id, c.class_name, c.display_order, sec.name, sec.display_order
        ORDER BY c.display_order ASC NULLS LAST, c.class_name, sec.display_order ASC NULLS LAST, sec.name`,
      [yearId],
    );
    return result.rows;
  }

  /** Students of one section, or the given ids, enrolled this session. */
  static async students(yearId: number, filter: { classSectionId?: number; ids?: number[] }): Promise<StudentIdCard[]> {
    const params: unknown[] = [yearId];
    const where: string[] = ["s.deleted_at IS NULL"];
    if (filter.classSectionId) {
      params.push(filter.classSectionId);
      where.push(`sc.class_section_id = $${params.length}`);
    }
    if (filter.ids?.length) {
      params.push(filter.ids);
      where.push(`s.id = ANY($${params.length}::int[])`);
    }
    const result = await query<StudentIdCard>(
      `SELECT s.id, s.student_code,
              TRIM(CONCAT_WS(' ', s.first_name, s.last_name)) AS name,
              c.class_name, sec.name AS section_name, sc.roll_no,
              ${meta("profile_image")} AS photo,
              ${meta("date_of_birth")} AS date_of_birth,
              ${meta("blood_group")} AS blood_group,
              ${meta("father_name")} AS father_name,
              ${meta("mother_name")} AS mother_name,
              ${meta("guardian_name")} AS guardian_name,
              COALESCE(NULLIF(${meta("father_phone")}, ''), NULLIF(${meta("mother_phone")}, ''),
                       NULLIF(${meta("guardian_phone")}, ''), NULLIF(s.phone, '')) AS phone,
              COALESCE(NULLIF(${meta("current_address")}, ''), ${meta("permanent_address")}) AS address
         FROM students s
         JOIN student_class_relation sc
           ON sc.student_id = s.id AND sc.deleted_at IS NULL AND sc.academic_year_id = $1
         LEFT JOIN class_section_relation csr ON csr.id = sc.class_section_id
         LEFT JOIN classes c ON c.id = csr.class_id
         LEFT JOIN section sec ON sec.id = csr.section_id
        WHERE ${where.join(" AND ")}
        ORDER BY c.display_order ASC NULLS LAST, c.class_name, sec.name, sc.roll_no ASC NULLS LAST, s.first_name
        LIMIT 1000`,
      params,
    );
    return result.rows;
  }

  /** Active teachers, or the given ids. */
  static async teachers(filter: { ids?: number[] }): Promise<TeacherIdCard[]> {
    const params: unknown[] = [];
    const where = ["t.deleted_at IS NULL"];
    if (filter.ids?.length) {
      params.push(filter.ids);
      where.push(`t.id = ANY($1::int[])`);
    } else {
      where.push(`COALESCE(t.status, 'active') = 'active'`);
    }
    const result = await query<TeacherIdCard>(
      `SELECT t.id, t.employee_code,
              TRIM(CONCAT_WS(' ', t.first_name, t.last_name)) AS name,
              t.phone, t.email, NULLIF(t.profile_image, '') AS photo,
              to_char(t.date_of_birth, 'YYYY-MM-DD') AS date_of_birth,
              t.blood_group, t.specialization, t.qualification,
              to_char(t.joining_date, 'YYYY-MM-DD') AS joining_date,
              t.emergency_contact_phone,
              COALESCE(NULLIF(t.current_address, ''), t.permanent_address) AS address
         FROM teachers t
        WHERE ${where.join(" AND ")}
        ORDER BY t.first_name, t.last_name NULLS LAST, t.id
        LIMIT 1000`,
      params,
    );
    return result.rows;
  }
}
