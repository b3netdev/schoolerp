import { query } from "../db/query.js";

const tableName = "student_attendence";

export type AttendanceStatus = "present" | "absent";

export interface StudentAttendance {
  id: number;

  student_id: number;
  academic_year_id: number;

  admin_id: number | null;
  teacher_id: number | null;

  class_section_id: number;

  attendance_date: string;

  attended: AttendanceStatus | null;

  created_at: Date;
  updated_at: Date;
}

export interface AttendanceRow {
  student_id: number;
  attended: AttendanceStatus;
}

export interface BulkAttendancePayload {
  class_section_id: number;
  academic_year_id: number;

  admin_id: number | null;
  teacher_id: number | null;

  attendance_date: string;
  attendance: AttendanceRow[];
}

export interface AttendanceSheetHeader {
  class_section_id: number;
  class_name: string;
  section_name: string;
  stream: string | null;
  class_teacher: string | null;
  session_start: string;
  session_end: string;
  marked_at: string | null;
  marked_by: string | null;
}

export interface AttendanceSheetRow {
  student_id: number;
  student_code: string;
  roll_no: number | null;
  first_name: string;
  last_name: string | null;
  gender: string | null;
  profile_image: string | null;
  attended: AttendanceStatus | null;
}

export class StudentAttendanceModel {
  /** Class-section of this session, with who last marked attendance on the date. */
  static async sheetHeader(
    classSectionId: number,
    academicYearId: number,
    attendanceDate: string,
  ): Promise<AttendanceSheetHeader | null> {
    const result = await query<AttendanceSheetHeader>(
      `
        SELECT csr.id AS class_section_id, c.class_name, sec.name AS section_name, st.name AS stream,
          NULLIF(CONCAT_WS(' ', t.first_name, t.last_name), '') AS class_teacher,
          to_char(ay.start_date, 'YYYY-MM-DD') AS session_start,
          to_char(ay.end_date, 'YYYY-MM-DD') AS session_end,
          to_char(last.updated_at, 'YYYY-MM-DD"T"HH24:MI') AS marked_at,
          COALESCE(
            NULLIF(CONCAT_WS(' ', lt.first_name, lt.last_name), ''),
            CASE WHEN last.admin_id IS NOT NULL THEN COALESCE(u.name, 'Admin') END
          ) AS marked_by
        FROM class_section_relation csr
        JOIN classes c ON c.id = csr.class_id
        JOIN section sec ON sec.id = csr.section_id
        LEFT JOIN stream st ON st.id = sec.stream_id
        LEFT JOIN teachers t ON t.id = csr.teacher_id
        JOIN academic_session ay ON ay.id = csr.academic_year_id
        LEFT JOIN LATERAL (
          SELECT a.updated_at, a.admin_id, a.teacher_id
          FROM ${tableName} a
          WHERE a.class_section_id = csr.id AND a.attendance_date = $3::date AND a.academic_year_id = $2
          ORDER BY a.updated_at DESC
          LIMIT 1
        ) last ON TRUE
        LEFT JOIN teachers lt ON lt.id = last.teacher_id
        LEFT JOIN users u ON u.id = last.admin_id
        WHERE csr.id = $1 AND csr.academic_year_id = $2 AND csr.deleted_at IS NULL
        LIMIT 1
      `,
      [classSectionId, academicYearId, attendanceDate],
    );
    return result.rows[0] ?? null;
  }

  /** Active students enrolled in this class-section this session, with their mark on the date. */
  static async sheetRows(
    classSectionId: number,
    academicYearId: number,
    attendanceDate: string,
  ): Promise<AttendanceSheetRow[]> {
    const result = await query<AttendanceSheetRow>(
      `
        SELECT s.id AS student_id, s.student_code, sc.roll_no, s.first_name, s.last_name,
          (SELECT meta_value FROM student_meta m WHERE m.student_id = s.id AND m.meta_key = 'gender' AND m.deleted_at IS NULL LIMIT 1) AS gender,
          (SELECT meta_value FROM student_meta m WHERE m.student_id = s.id AND m.meta_key = 'profile_image' AND m.deleted_at IS NULL LIMIT 1) AS profile_image,
          a.attended
        FROM student_class_relation sc
        JOIN students s ON s.id = sc.student_id AND s.deleted_at IS NULL AND s.status = 'active'
        LEFT JOIN ${tableName} a
          ON a.student_id = s.id AND a.class_section_id = sc.class_section_id
          AND a.academic_year_id = $2 AND a.attendance_date = $3::date
        WHERE sc.class_section_id = $1 AND sc.academic_year_id = $2 AND sc.deleted_at IS NULL
        ORDER BY sc.roll_no NULLS LAST, s.first_name, s.last_name, s.student_code
      `,
      [classSectionId, academicYearId, attendanceDate],
    );
    return result.rows;
  }

  /** Students (of the given ids) actually enrolled and active in this class-section this session. */
  static async enrolledIds(classSectionId: number, academicYearId: number): Promise<Set<number>> {
    const result = await query<{ id: number }>(
      `
        SELECT s.id
        FROM student_class_relation sc
        JOIN students s ON s.id = sc.student_id AND s.deleted_at IS NULL AND s.status = 'active'
        WHERE sc.class_section_id = $1 AND sc.academic_year_id = $2 AND sc.deleted_at IS NULL
      `,
      [classSectionId, academicYearId],
    );
    return new Set(result.rows.map((r) => Number(r.id)));
  }

  /** Class-sections a teacher may take attendance for: class teacher, or teaches a period there. */
  static async teacherClassSections(teacherId: number, academicYearId: number): Promise<Set<number>> {
    const result = await query<{ id: number }>(
      `
        SELECT csr.id
        FROM class_section_relation csr
        WHERE csr.academic_year_id = $2 AND csr.deleted_at IS NULL
          AND (
            csr.teacher_id = $1
            OR EXISTS (
              SELECT 1 FROM class_routine cr
              WHERE cr.teacher_id = $1 AND cr.deleted_at IS NULL AND cr.academic_year_id = $2
                AND cr.class_id = csr.class_id AND cr.section_id = csr.section_id
            )
          )
      `,
      [teacherId, academicYearId],
    );
    return new Set(result.rows.map((r) => Number(r.id)));
  }


  static async bulkUpsert(
    payload: BulkAttendancePayload,
  ): Promise<StudentAttendance[]> {
    const {
      class_section_id,
      academic_year_id,
      admin_id,
      teacher_id,
      attendance_date,
      attendance,
    } = payload;

    if (!attendance.length) {
      return [];
    }

    const values: unknown[] = [];
    const placeholders: string[] = [];

    attendance.forEach((row, index) => {
      const offset = index * 7;

      placeholders.push(`
        (
          $${offset + 1},
          $${offset + 2},
          $${offset + 3},
          $${offset + 4},
          $${offset + 5},
          $${offset + 6},
          $${offset + 7}
        )
      `);

      values.push(
        row.student_id,
        academic_year_id,
        admin_id,
        teacher_id,
        class_section_id,
        attendance_date,
        row.attended,
      );
    });

    const sql = `
      INSERT INTO ${tableName} (
        student_id,
        academic_year_id,
        admin_id,
        teacher_id,
        class_section_id,
        attendance_date,
        attended
      )
      VALUES ${placeholders.join(", ")}

      ON CONFLICT (
        student_id,
        academic_year_id,
        class_section_id,
        attendance_date
      )
      DO UPDATE SET
        attended = EXCLUDED.attended,
        admin_id = EXCLUDED.admin_id,
        teacher_id = EXCLUDED.teacher_id,
        updated_at = CURRENT_TIMESTAMP

      RETURNING *, to_char(attendance_date, 'YYYY-MM-DD') AS attendance_date;
    `;

    const result = await query<StudentAttendance>(
      sql,
      values,
    );

    return result.rows;
  }

  /**
   * Get attendance of a class for a particular date.
   */
  static async findByClassAndDate(
    classSectionId: number,
    attendanceDate: string,
    academicYearId: number,
  ): Promise<StudentAttendance[]> {
    const result = await query<StudentAttendance>(
      `
        SELECT *, to_char(attendance_date, 'YYYY-MM-DD') AS attendance_date
        FROM ${tableName}
        WHERE class_section_id = $1
          AND attendance_date = $2
          AND academic_year_id = $3
        ORDER BY student_id ASC
      `,
      [classSectionId, attendanceDate, academicYearId],
    );

    return result.rows;
  }

  /**
   * Get attendance history of a student.
   */
  static async findByStudent(
    studentId: number,
    academicYearId: number,
  ): Promise<StudentAttendance[]> {
    const result = await query<StudentAttendance>(
      `
        SELECT *, to_char(attendance_date, 'YYYY-MM-DD') AS attendance_date
        FROM ${tableName}
        WHERE student_id = $1
          AND academic_year_id = $2
        ORDER BY attendance_date DESC
      `,
      [studentId, academicYearId],
    );

    return result.rows;
  }

  /**
   * Get single student attendance.
   */
  static async findStudentAttendance(
    studentId: number,
    classSectionId: number,
    academicYearId: number,
    attendanceDate: string,
  ): Promise<StudentAttendance | null> {
    const result = await query<StudentAttendance>(
      `
        SELECT *
        FROM ${tableName}
        WHERE student_id = $1
          AND class_section_id = $2
          AND academic_year_id = $3
          AND attendance_date = $4
        LIMIT 1
      `,
      [
        studentId,
        classSectionId,
        academicYearId,
        attendanceDate,
      ],
    );

    return result.rows[0] || null;
  }

  /**
   * Delete attendance for a complete class/day.
   */
  static async deleteByClassAndDate(
    classSectionId: number,
    attendanceDate: string,
    academicYearId: number,
  ): Promise<number> {
    const result = await query(
      `
        DELETE FROM ${tableName}
        WHERE class_section_id = $1
          AND attendance_date = $2
          AND academic_year_id = $3
      `,
      [classSectionId, attendanceDate, academicYearId],
    );

    return result.rowCount || 0;
  }

  /**
   * School-wide attendance summary for one day, broken down by
   * class-section, plus a daily trend ending on that day.
   */
  static async getSummary(
    academicYearId: number,
    attendanceDate: string,
    trendDays: number,
  ): Promise<AttendanceSummary> {
    const byClassResult = await query<{
      class_section_id: number;
      class_id: number;
      class_name: string;
      section_name: string;
      enrolled: number;
      present: number;
      absent: number;
      marked: boolean;
    }>(
      `
        WITH enrolled AS (
          SELECT sc.class_section_id, COUNT(*)::int AS enrolled
          FROM student_class_relation AS sc
          JOIN students AS s
            ON s.id = sc.student_id
            AND s.deleted_at IS NULL
            AND s.status = 'active'
          WHERE sc.deleted_at IS NULL
            AND sc.academic_year_id = $1
          GROUP BY sc.class_section_id
        ),
        marked AS (
          SELECT
            class_section_id,
            COUNT(*) FILTER (WHERE attended = 'present')::int AS present,
            COUNT(*) FILTER (WHERE attended = 'absent')::int AS absent
          FROM ${tableName}
          WHERE academic_year_id = $1
            AND attendance_date = $2::date
          GROUP BY class_section_id
        )
        SELECT
          csr.id AS class_section_id,
          c.id AS class_id,
          c.class_name,
          sec.name AS section_name,
          COALESCE(e.enrolled, 0)::int AS enrolled,
          COALESCE(m.present, 0)::int AS present,
          COALESCE(m.absent, 0)::int AS absent,
          (m.class_section_id IS NOT NULL) AS marked
        FROM class_section_relation AS csr
        JOIN classes AS c
          ON c.id = csr.class_id
          AND c.deleted_at IS NULL
        JOIN section AS sec
          ON sec.id = csr.section_id
          AND sec.deleted_at IS NULL
        LEFT JOIN enrolled AS e ON e.class_section_id = csr.id
        LEFT JOIN marked AS m ON m.class_section_id = csr.id
        WHERE csr.deleted_at IS NULL
          AND csr.academic_year_id = $1
        ORDER BY c.display_order ASC NULLS LAST, c.id ASC, sec.name ASC
      `,
      [academicYearId, attendanceDate],
    );

    const trendResult = await query<{
      date: string;
      present: number;
      absent: number;
    }>(
      `
        SELECT
          to_char(d.day, 'YYYY-MM-DD') AS date,
          COUNT(a.id) FILTER (WHERE a.attended = 'present')::int AS present,
          COUNT(a.id) FILTER (WHERE a.attended = 'absent')::int AS absent
        FROM generate_series(
          $2::date - ($3::int - 1),
          $2::date,
          interval '1 day'
        ) AS d(day)
        LEFT JOIN ${tableName} AS a
          ON a.attendance_date = d.day::date
          AND a.academic_year_id = $1
        GROUP BY d.day
        ORDER BY d.day ASC
      `,
      [academicYearId, attendanceDate, trendDays],
    );

    const rate = (present: number, absent: number) =>
      present + absent > 0
        ? Math.round((present / (present + absent)) * 1000) / 10
        : null;

    const byClass = byClassResult.rows.map((row) => ({
      ...row,
      rate: rate(row.present, row.absent),
    }));

    const totals = byClass.reduce(
      (acc, row) => {
        acc.enrolled += row.enrolled;
        acc.present += row.present;
        acc.absent += row.absent;
        acc.sections_total += 1;
        if (row.marked) acc.sections_marked += 1;
        return acc;
      },
      { enrolled: 0, present: 0, absent: 0, sections_total: 0, sections_marked: 0 },
    );

    const markedCount = totals.present + totals.absent;

    return {
      date: attendanceDate,
      academic_year_id: academicYearId,
      totals: {
        ...totals,
        marked: markedCount,
        unmarked: Math.max(0, totals.enrolled - markedCount),
        rate: rate(totals.present, totals.absent),
      },
      by_class: byClass,
      trend: trendResult.rows.map((row) => ({
        ...row,
        rate: rate(row.present, row.absent),
      })),
    };
  }
}

export interface AttendanceSummary {
  date: string;
  academic_year_id: number;
  totals: {
    enrolled: number;
    present: number;
    absent: number;
    marked: number;
    unmarked: number;
    /** Present ÷ marked, as a percentage; null when nothing was marked. */
    rate: number | null;
    sections_total: number;
    sections_marked: number;
  };
  by_class: {
    class_section_id: number;
    class_id: number;
    class_name: string;
    section_name: string;
    enrolled: number;
    present: number;
    absent: number;
    marked: boolean;
    rate: number | null;
  }[];
  trend: {
    date: string;
    present: number;
    absent: number;
    rate: number | null;
  }[];
}
