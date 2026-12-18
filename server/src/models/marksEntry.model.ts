import { query } from "../db/query.js";
import pool from "../config/database.js";

export type AttendanceStatus = "present" | "absent";
export type EnteredRole = "admin" | "teacher";
export type MarksEntryStatus = "all" | "trash";

export interface MarksEntry {
  id: number;

  exam_assign_id: number;
  exam_id: number;
  exam_name?: string | null;

  student_id: number;
  student_name?: string | null;
  student_unique_id?: string | null;

  subject_id: number;
  subject_name?: string | null;

  academic_year_id: number;

  entered_by_user_id: number | null;
  entered_by_teacher_id: number | null;
  entered_role: EnteredRole;
  entered_by_name?: string | null;

  mark_obtained: number | null;
  attendance_status: AttendanceStatus;
  remarks: string | null;

  created_at: Date;
  updated_at: Date;
  deleted_at: Date | null;
}

export interface ExamAssignmentDetails {
  id: number;
  teacher_id: number;
  exam_id: number;
  subject_id: number;
  academic_year_id: number;
  assign_till: Date | null;
  /** From the exam and subject, used to validate a mark. */
  full_mark: string | null;
  mark_type: string | null;
  class_section_id: number | null;
  exam_name: string | null;
  subject_name: string | null;
}

export interface CreateMarksEntryPayload {
  exam_assign_id: number;
  exam_id: number;
  student_id: number;
  subject_id: number;
  academic_year_id: number;

  entered_by_user_id: number | null;
  entered_by_teacher_id: number | null;
  entered_role: EnteredRole;

  mark_obtained: number | null;
  attendance_status: AttendanceStatus;
  remarks: string | null;
}

export interface UpdateMarksEntryPayload {
  entered_by_user_id: number | null;
  entered_by_teacher_id: number | null;
  entered_role: EnteredRole;

  mark_obtained: number | null;
  attendance_status: AttendanceStatus;
  remarks: string | null;
}

export interface MarksEntryFilters {
  status?: MarksEntryStatus;
  exam_assign_id?: number;
  exam_id?: number;
  subject_id?: number;
  student_id?: number;
  teacher_id?: number;
}

export class MarksEntryModel {
  static async findAssignment(
    examAssignId: number,
    academicYearId: number,
  ): Promise<ExamAssignmentDetails | null> {
    const sql = `
      SELECT
        ea.id,
        ea.teacher_id,
        ea.exam_id,
        ea.subject_id,
        ea.academic_year_id,
        ea.assign_till,
        e.full_mark,
        e.mark_type,
        e.name AS exam_name,
        sb.class_section_id,
        sb.name AS subject_name
      FROM public.exam_assign ea
      LEFT JOIN public.exam e ON e.id = ea.exam_id
      LEFT JOIN public.subjects sb ON sb.id = ea.subject_id
      WHERE ea.id = $1
        AND ea.academic_year_id = $2
        AND ea.deleted_at IS NULL
      LIMIT 1
    `;

    const result = await query<ExamAssignmentDetails>(sql, [
      examAssignId,
      academicYearId,
    ]);

    return result.rows[0] || null;
  }

  /** True when the student is enrolled (not trashed) in the class-section. */
  static async isStudentInClassSection(
    studentId: number,
    classSectionId: number,
  ): Promise<boolean> {
    const result = await query(
      `SELECT 1
       FROM public.student_class_relation scr
       INNER JOIN public.students st ON st.id = scr.student_id AND st.deleted_at IS NULL
       WHERE scr.student_id = $1
         AND scr.class_section_id = $2
         AND scr.deleted_at IS NULL
       LIMIT 1`,
      [studentId, classSectionId],
    );
    return result.rows.length > 0;
  }

  static async findAll(
    academicYearId: number,
    filters: MarksEntryFilters = {},
  ): Promise<MarksEntry[]> {
    const values: unknown[] = [academicYearId];

    let sql = `
      SELECT
        me.*,
        e.name AS exam_name,
        sub.name AS subject_name,
        CONCAT_WS(' ', st.first_name, st.last_name) AS student_name,
        st.student_code AS student_unique_id,
        COALESCE(
          u.name,
          CONCAT_WS(' ', t.first_name, t.last_name)
        ) AS entered_by_name
      FROM public.marks_entry me
      INNER JOIN public.exam e ON e.id = me.exam_id
      INNER JOIN public.subjects sub ON sub.id = me.subject_id
      INNER JOIN public.students st ON st.id = me.student_id
      LEFT JOIN public.users u ON u.id = me.entered_by_user_id
      LEFT JOIN public.teachers t ON t.id = me.entered_by_teacher_id
      WHERE me.academic_year_id = $1
    `;

    if (filters.status === "trash") {
      sql += ` AND me.deleted_at IS NOT NULL`;
    } else {
      sql += ` AND me.deleted_at IS NULL`;
    }

    if (filters.exam_assign_id) {
      values.push(filters.exam_assign_id);
      sql += ` AND me.exam_assign_id = $${values.length}`;
    }

    if (filters.exam_id) {
      values.push(filters.exam_id);
      sql += ` AND me.exam_id = $${values.length}`;
    }

    if (filters.subject_id) {
      values.push(filters.subject_id);
      sql += ` AND me.subject_id = $${values.length}`;
    }

    if (filters.student_id) {
      values.push(filters.student_id);
      sql += ` AND me.student_id = $${values.length}`;
    }

    // Teacher can view only marks for their assigned exam-subject.
    if (filters.teacher_id) {
      values.push(filters.teacher_id);

      sql += `
        AND EXISTS (
          SELECT 1
          FROM public.exam_assign ea
          WHERE ea.id = me.exam_assign_id
            AND ea.teacher_id = $${values.length}
            AND ea.deleted_at IS NULL
        )
      `;
    }

    sql += ` ORDER BY me.student_id ASC, me.id DESC`;

    const result = await query<MarksEntry>(sql, values);
    return result.rows;
  }

  static async findById(
    id: number,
    academicYearId: number,
  ): Promise<MarksEntry | null> {
    const sql = `
      SELECT
        me.*,
        e.name AS exam_name,
        sub.name AS subject_name,
        CONCAT_WS(' ', st.first_name, st.last_name) AS student_name,
        st.student_code AS student_unique_id,
        COALESCE(
          u.name,
          CONCAT_WS(' ', t.first_name, t.last_name)
        ) AS entered_by_name
      FROM public.marks_entry me
      INNER JOIN public.exam e ON e.id = me.exam_id
      INNER JOIN public.subjects sub ON sub.id = me.subject_id
      INNER JOIN public.students st ON st.id = me.student_id
      LEFT JOIN public.users u ON u.id = me.entered_by_user_id
      LEFT JOIN public.teachers t ON t.id = me.entered_by_teacher_id
      WHERE me.id = $1
        AND me.academic_year_id = $2
      LIMIT 1
    `;

    const result = await query<MarksEntry>(sql, [id, academicYearId]);
    return result.rows[0] || null;
  }

  static async create(
    payload: CreateMarksEntryPayload,
  ): Promise<MarksEntry> {
    const sql = `
      INSERT INTO public.marks_entry (
        exam_assign_id,
        exam_id,
        student_id,
        subject_id,
        academic_year_id,
        entered_by_user_id,
        entered_by_teacher_id,
        entered_role,
        mark_obtained,
        attendance_status,
        remarks
      )
      VALUES (
        $1, $2, $3, $4, $5,
        $6, $7, $8, $9, $10, $11
      )
      RETURNING *
    `;

    const result = await query<MarksEntry>(sql, [
      payload.exam_assign_id,
      payload.exam_id,
      payload.student_id,
      payload.subject_id,
      payload.academic_year_id,
      payload.entered_by_user_id,
      payload.entered_by_teacher_id,
      payload.entered_role,
      payload.mark_obtained,
      payload.attendance_status,
      payload.remarks,
    ]);

    return result.rows[0];
  }

  static async update(
    id: number,
    academicYearId: number,
    payload: UpdateMarksEntryPayload,
  ): Promise<MarksEntry | null> {
    const sql = `
      UPDATE public.marks_entry
      SET
        entered_by_user_id = $1,
        entered_by_teacher_id = $2,
        entered_role = $3,
        mark_obtained = $4,
        attendance_status = $5,
        remarks = $6,
        updated_at = CURRENT_TIMESTAMP
      WHERE id = $7
        AND academic_year_id = $8
        AND deleted_at IS NULL
      RETURNING *
    `;

    const result = await query<MarksEntry>(sql, [
      payload.entered_by_user_id,
      payload.entered_by_teacher_id,
      payload.entered_role,
      payload.mark_obtained,
      payload.attendance_status,
      payload.remarks,
      id,
      academicYearId,
    ]);

    return result.rows[0] || null;
  }

  static async softDelete(
    id: number,
    academicYearId: number,
  ): Promise<MarksEntry | null> {
    const sql = `
      UPDATE public.marks_entry
      SET
        deleted_at = CURRENT_TIMESTAMP,
        updated_at = CURRENT_TIMESTAMP
      WHERE id = $1
        AND academic_year_id = $2
        AND deleted_at IS NULL
      RETURNING *
    `;

    const result = await query<MarksEntry>(sql, [id, academicYearId]);
    return result.rows[0] || null;
  }

  /* ---------------------------------------------------------------- */
  /* Marks sheet: one exam + subject + class-section at a time         */
  /* ---------------------------------------------------------------- */

  /** Assignment with everything the sheet header needs. */
  static async sheetHeader(examAssignId: number, academicYearId: number) {
    const result = await query<{
      id: number;
      teacher_id: number;
      teacher_name: string;
      exam_id: number;
      exam_name: string;
      exam_status: string | null;
      full_mark: string | null;
      pass_mark: string | null;
      mark_type: string | null;
      subject_id: number;
      subject_name: string;
      class_section_id: number;
      class_id: number;
      class_name: string;
      section_name: string;
      section_stream: string | null;
      assign_till: Date | null;
    }>(
      `
      SELECT ea.id, ea.teacher_id,
             TRIM(CONCAT(t.first_name, ' ', COALESCE(t.last_name, ''))) AS teacher_name,
             e.id AS exam_id, e.name AS exam_name, e.status AS exam_status,
             e.full_mark, e.pass_mark, e.mark_type,
             s.id AS subject_id, s.name AS subject_name,
             csr.id AS class_section_id, csr.class_id, c.class_name,
             sec.name AS section_name, st.name AS section_stream,
             ea.assign_till
      FROM public.exam_assign ea
      INNER JOIN public.teachers t ON t.id = ea.teacher_id
      INNER JOIN public.exam e ON e.id = ea.exam_id
      INNER JOIN public.subjects s ON s.id = ea.subject_id
      INNER JOIN public.class_section_relation csr ON csr.id = s.class_section_id
      INNER JOIN public.classes c ON c.id = csr.class_id
      INNER JOIN public.section sec ON sec.id = csr.section_id
      LEFT JOIN public.stream st ON st.id = sec.stream_id
      WHERE ea.id = $1 AND ea.academic_year_id = $2 AND ea.deleted_at IS NULL
      LIMIT 1
      `,
      [examAssignId, academicYearId],
    );
    return result.rows[0] ?? null;
  }

  /** Students of the class-section (this session) with any saved mark for the assignment. */
  static async sheetRows(examAssignId: number, classSectionId: number) {
    const result = await query<{
            student_id: number;
      student_code: string | null;
      roll_no: number | null;
      first_name: string | null;
      last_name: string | null;
      profile_image: string | null;
      student_status: string | null;
      entry_id: number | null;
      mark_obtained: string | null;
      attendance_status: string | null;
      remarks: string | null;
      entered_role: string | null;
      updated_at: Date | null;
    }>(
      `
            SELECT st.id AS student_id, st.student_code, scr.roll_no, st.first_name, st.last_name,
             pm.meta_value AS profile_image, st.status AS student_status,
             me.id AS entry_id, me.mark_obtained, me.attendance_status, me.remarks,
             me.entered_role, me.updated_at
      FROM public.student_class_relation scr
      INNER JOIN public.students st ON st.id = scr.student_id AND st.deleted_at IS NULL
      LEFT JOIN public.student_meta pm
        ON pm.student_id = st.id AND pm.meta_key = 'profile_image' AND pm.deleted_at IS NULL
      LEFT JOIN public.marks_entry me
        ON me.exam_assign_id = $1 AND me.student_id = st.id AND me.deleted_at IS NULL
      WHERE scr.class_section_id = $2 AND scr.deleted_at IS NULL
            ORDER BY scr.roll_no ASC NULLS LAST, LOWER(st.first_name), LOWER(st.last_name), st.id
      `,
      [examAssignId, classSectionId],
    );
    return result.rows;
  }

  /** Grade bands for a class (percentages). */
  static async gradesForClass(classId: number) {
    const result = await query<{ grade: string; range_from: number; range_to: number; remarks: string | null }>(
      `SELECT grade, range_from, range_to, remarks FROM public.grade
       WHERE class_id = $1 AND deleted_at IS NULL
       ORDER BY range_from DESC`,
      [classId],
    );
    return result.rows;
  }

  /**
   * Saves a whole sheet in one transaction.
   * A row with no mark and "present" clears the student's saved mark.
   */
  static async saveSheet(
    header: { id: number; exam_id: number; subject_id: number },
    academicYearId: number,
    audit: { entered_by_user_id: number | null; entered_by_teacher_id: number | null; entered_role: EnteredRole },
    rows: { student_id: number; mark_obtained: number | null; attendance_status: AttendanceStatus; remarks: string | null }[],
  ): Promise<{ created: number; updated: number; cleared: number; unchanged: number }> {
    const counts = { created: 0, updated: 0, cleared: 0, unchanged: 0 };
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      // One writer per sheet at a time, so two saves can't both insert the same student.
      await client.query("SELECT id FROM public.exam_assign WHERE id = $1 FOR UPDATE", [header.id]);

      for (const row of rows) {
        const existing = (
          await client.query<{ id: number; mark_obtained: string | null; attendance_status: string; remarks: string | null }>(
            `SELECT id, mark_obtained, attendance_status, remarks FROM public.marks_entry
             WHERE exam_id = $1 AND subject_id = $2 AND student_id = $3 AND deleted_at IS NULL
             ORDER BY id LIMIT 1`,
            [header.exam_id, header.subject_id, row.student_id],
          )
        ).rows[0];

        const clearing = row.attendance_status === "present" && row.mark_obtained === null;

        if (clearing) {
          if (existing) {
            await client.query(
              `UPDATE public.marks_entry SET deleted_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = $1`,
              [existing.id],
            );
            counts.cleared++;
          }
          continue;
        }

        if (!existing) {
          await client.query(
            `INSERT INTO public.marks_entry
               (exam_assign_id, exam_id, student_id, subject_id, academic_year_id,
                entered_by_user_id, entered_by_teacher_id, entered_role,
                mark_obtained, attendance_status, remarks)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
            [
              header.id, header.exam_id, row.student_id, header.subject_id, academicYearId,
              audit.entered_by_user_id, audit.entered_by_teacher_id, audit.entered_role,
              row.mark_obtained, row.attendance_status, row.remarks,
            ],
          );
          counts.created++;
          continue;
        }

        const same =
          (existing.mark_obtained === null ? null : Number(existing.mark_obtained)) === row.mark_obtained &&
          existing.attendance_status === row.attendance_status &&
          (existing.remarks ?? null) === row.remarks;
        if (same) {
          counts.unchanged++;
          continue;
        }

        await client.query(
          `UPDATE public.marks_entry
           SET exam_assign_id = $2, entered_by_user_id = $3, entered_by_teacher_id = $4, entered_role = $5,
               mark_obtained = $6, attendance_status = $7, remarks = $8, updated_at = CURRENT_TIMESTAMP
           WHERE id = $1`,
          [
            existing.id, header.id, audit.entered_by_user_id, audit.entered_by_teacher_id, audit.entered_role,
            row.mark_obtained, row.attendance_status, row.remarks,
          ],
        );
        counts.updated++;
      }

      await client.query("COMMIT");
      return counts;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }
}
