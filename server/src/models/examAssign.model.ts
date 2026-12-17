import { query } from "../db/query.js";
import pool from "../config/database.js";

export type ExamAssignStatus = "all" | "trash";

export interface ExamAssign {
  id: number;

  teacher_id: number;
  teacher_name?: string | null;
  employee_code?: string | null;

  exam_id: number;
  exam_name?: string | null;

  subject_id: number;
  subject_name?: string | null;

  class_section_id?: number;
  class_id?: number;
  class_name?: string | null;
  section_id?: number;
  section_name?: string | null;
  section_stream?: string | null;

  academic_year_id: number;
  academic_year_name?: string | null;

  assign_till: Date | null;
  marks_count?: number;
  class_display_order?: number | null;

  created_at: Date;
  updated_at: Date;
  deleted_at: Date | null;
}

export interface CreateExamAssignPayload {
  teacher_id: number;
  exam_id: number;
  subject_id: number;
  academic_year_id: number;
  assign_till?: string | null;
}

export interface UpdateExamAssignPayload {
  teacher_id?: number;
  exam_id?: number;
  subject_id?: number;
  assign_till?: string | null;
}

export class ExamAssignModel {
  static async findAll(
    academicYearId: number,
    status: ExamAssignStatus = "all",
    teacherId?: number,
  ): Promise<ExamAssign[]> {
    const values: number[] = [academicYearId];

    let sql = `
      SELECT
        ea.*,
        CONCAT(t.first_name, ' ', COALESCE(t.last_name, '')) AS teacher_name,
        t.employee_code,
        e.name AS exam_name,
        s.name AS subject_name,
        csr.id AS class_section_id,
        csr.class_id,
        c.class_name,
        csr.section_id,
        sec.name AS section_name,
        stream.name AS section_stream,
        ac.name AS academic_year_name,
        (SELECT COUNT(*)::int FROM public.marks_entry me WHERE me.exam_assign_id = ea.id AND me.deleted_at IS NULL) AS marks_count
      FROM public.exam_assign ea
      INNER JOIN public.teachers t ON t.id = ea.teacher_id
      INNER JOIN public.exam e ON e.id = ea.exam_id
      INNER JOIN public.subjects s ON s.id = ea.subject_id
      INNER JOIN public.class_section_relation csr ON csr.id = s.class_section_id
      INNER JOIN public.classes c ON c.id = csr.class_id
      INNER JOIN public.section sec ON sec.id = csr.section_id
      LEFT JOIN public.stream stream ON stream.id = sec.stream_id
      INNER JOIN public.academic_session ac ON ac.id = ea.academic_year_id
      WHERE ea.academic_year_id = $1
    `;

    if (status === "trash") {
      sql += ` AND ea.deleted_at IS NOT NULL`;
    } else {
      sql += ` AND ea.deleted_at IS NULL`;
    }

    // Teacher can view only their own assignments.
    if (teacherId) {
      values.push(teacherId);
      sql += ` AND ea.teacher_id = $${values.length}`;
    }

    sql += ` ORDER BY c.display_order ASC NULLS LAST, e.start_date ASC NULLS LAST, e.id ASC, sec.display_order ASC NULLS LAST, s.display_order ASC NULLS LAST, ea.id ASC`;

    const result = await query<ExamAssign>(sql, values);
    return result.rows;
  }

  static async findById(
    id: number,
    academicYearId: number,
  ): Promise<ExamAssign | null> {
    const sql = `
      SELECT
        ea.*,
        CONCAT(t.first_name, ' ', COALESCE(t.last_name, '')) AS teacher_name,
        t.employee_code,
        e.name AS exam_name,
        s.name AS subject_name,
        csr.id AS class_section_id,
        csr.class_id,
        c.class_name,
        csr.section_id,
        sec.name AS section_name,
        stream.name AS section_stream,
        ac.name AS academic_year_name,
        (SELECT COUNT(*)::int FROM public.marks_entry me WHERE me.exam_assign_id = ea.id AND me.deleted_at IS NULL) AS marks_count
      FROM public.exam_assign ea
      INNER JOIN public.teachers t ON t.id = ea.teacher_id
      INNER JOIN public.exam e ON e.id = ea.exam_id
      INNER JOIN public.subjects s ON s.id = ea.subject_id
      INNER JOIN public.class_section_relation csr ON csr.id = s.class_section_id
      INNER JOIN public.classes c ON c.id = csr.class_id
      INNER JOIN public.section sec ON sec.id = csr.section_id
      LEFT JOIN public.stream stream ON stream.id = sec.stream_id
      INNER JOIN public.academic_session ac ON ac.id = ea.academic_year_id
      WHERE ea.id = $1
        AND ea.academic_year_id = $2
      LIMIT 1
    `;

    const result = await query<ExamAssign>(sql, [id, academicYearId]);
    return result.rows[0] || null;
  }

  static async create(
    payload: CreateExamAssignPayload,
  ): Promise<ExamAssign> {
    const sql = `
      INSERT INTO public.exam_assign (
        teacher_id,
        exam_id,
        subject_id,
        academic_year_id,
        assign_till
      )
      VALUES ($1, $2, $3, $4, $5)
      RETURNING *
    `;

    const result = await query<ExamAssign>(sql, [
      payload.teacher_id,
      payload.exam_id,
      payload.subject_id,
      payload.academic_year_id,
      payload.assign_till || null,
    ]);

    const assignment = await this.findById(
      result.rows[0].id,
      payload.academic_year_id,
    );

    if (!assignment) {
      throw new Error("Created exam assignment could not be reloaded.");
    }

    return assignment;
  }

  static async update(
    id: number,
    academicYearId: number,
    payload: UpdateExamAssignPayload,
  ): Promise<ExamAssign | null> {
    const fields: string[] = [];
    const values: unknown[] = [];

    if (payload.teacher_id !== undefined) {
      values.push(payload.teacher_id);
      fields.push(`teacher_id = $${values.length}`);
    }

    if (payload.exam_id !== undefined) {
      values.push(payload.exam_id);
      fields.push(`exam_id = $${values.length}`);
    }

    if (payload.subject_id !== undefined) {
      values.push(payload.subject_id);
      fields.push(`subject_id = $${values.length}`);
    }

    if (payload.assign_till !== undefined) {
      values.push(payload.assign_till || null);
      fields.push(`assign_till = $${values.length}`);
    }

    if (!fields.length) {
      return this.findById(id, academicYearId);
    }

    values.push(id);
    values.push(academicYearId);

    const sql = `
      UPDATE public.exam_assign
      SET
        ${fields.join(", ")},
        updated_at = CURRENT_TIMESTAMP
      WHERE id = $${values.length - 1}
        AND academic_year_id = $${values.length}
        AND deleted_at IS NULL
      RETURNING *
    `;

    const result = await query<ExamAssign>(sql, values);

    if (!result.rows[0]) {
      return null;
    }

    return this.findById(result.rows[0].id, academicYearId);
  }

  static async softDelete(
    id: number,
    academicYearId: number,
  ): Promise<ExamAssign | null> {
    const sql = `
      UPDATE public.exam_assign
      SET
        deleted_at = CURRENT_TIMESTAMP,
        updated_at = CURRENT_TIMESTAMP
      WHERE id = $1
        AND academic_year_id = $2
        AND deleted_at IS NULL
      RETURNING *
    `;

    const result = await query<ExamAssign>(sql, [id, academicYearId]);

    if (!result.rows[0]) {
      return null;
    }

    return this.findById(result.rows[0].id, academicYearId);
  }

  static async restore(
    id: number,
    academicYearId: number,
  ): Promise<ExamAssign | null> {
    const sql = `
      UPDATE public.exam_assign
      SET
        deleted_at = NULL,
        updated_at = CURRENT_TIMESTAMP
      WHERE id = $1
        AND academic_year_id = $2
        AND deleted_at IS NOT NULL
      RETURNING *
    `;

    const result = await query<ExamAssign>(sql, [id, academicYearId]);

    if (!result.rows[0]) {
      return null;
    }

    return this.findById(result.rows[0].id, academicYearId);
  }

  static async hardDelete(
    id: number,
    academicYearId: number,
  ): Promise<boolean> {
    const result = await query<{ id: number }>(
      `
      DELETE FROM public.exam_assign
      WHERE id = $1
        AND academic_year_id = $2
        AND deleted_at IS NOT NULL
      RETURNING id
    `,
      [id, academicYearId],
    );

    return Boolean(result.rows[0]);
  }

  /* ---------------------------------------------------------------- */
  /* Validation helpers                                               */
  /* ---------------------------------------------------------------- */

  static async findTeacher(id: number) {
    const result = await query<{ id: number; name: string; status: string | null }>(
      `SELECT id, TRIM(CONCAT(first_name, ' ', COALESCE(last_name, ''))) AS name, status
       FROM public.teachers WHERE id = $1 AND deleted_at IS NULL LIMIT 1`,
      [id],
    );
    return result.rows[0] ?? null;
  }

  static async findExam(id: number) {
    const result = await query<{ id: number; name: string; class_id: number | null; class_name: string | null; academic_year_id: number; status: string | null; end_date: Date | null }>(
      `SELECT e.id, e.name, e.class_id, c.class_name, e.academic_year_id, e.status, e.end_date
       FROM public.exam e LEFT JOIN public.classes c ON c.id = e.class_id
       WHERE e.id = $1 AND e.deleted_at IS NULL LIMIT 1`,
      [id],
    );
    return result.rows[0] ?? null;
  }

  static async findSubject(id: number) {
    const result = await query<{ id: number; name: string; class_id: number; section_name: string; academic_year_id: number }>(
      `SELECT s.id, s.name, csr.class_id, sec.name AS section_name, csr.academic_year_id
       FROM public.subjects s
       INNER JOIN public.class_section_relation csr ON csr.id = s.class_section_id AND csr.deleted_at IS NULL
       INNER JOIN public.section sec ON sec.id = csr.section_id
       WHERE s.id = $1 AND s.deleted_at IS NULL LIMIT 1`,
      [id],
    );
    return result.rows[0] ?? null;
  }

  /** The live assignment for an exam + subject (one teacher per exam + subject). */
  static async findForExamSubject(examId: number, subjectId: number, excludeId?: number) {
    const result = await query<{ id: number; teacher_name: string }>(
      `SELECT ea.id, TRIM(CONCAT(t.first_name, ' ', COALESCE(t.last_name, ''))) AS teacher_name
       FROM public.exam_assign ea INNER JOIN public.teachers t ON t.id = ea.teacher_id
       WHERE ea.exam_id = $1 AND ea.subject_id = $2 AND ea.deleted_at IS NULL
       ${excludeId ? "AND ea.id <> $3" : ""}
       LIMIT 1`,
      excludeId ? [examId, subjectId, excludeId] : [examId, subjectId],
    );
    return result.rows[0] ?? null;
  }

  static async findAny(id: number, academicYearId: number) {
    const result = await query<{ id: number; exam_id: number; subject_id: number; teacher_id: number; deleted_at: Date | null }>(
      `SELECT id, exam_id, subject_id, teacher_id, deleted_at FROM public.exam_assign
       WHERE id = $1 AND academic_year_id = $2 LIMIT 1`,
      [id, academicYearId],
    );
    return result.rows[0] ?? null;
  }

  static async marksCount(id: number): Promise<number> {
    const result = await query<{ n: number }>(
      `SELECT COUNT(*)::int AS n FROM public.marks_entry WHERE exam_assign_id = $1`,
      [id],
    );
    return Number(result.rows[0]?.n ?? 0);
  }

  /* ---------------------------------------------------------------- */
  /* Exam grid: every subject of the exam's class, with its teacher    */
  /* ---------------------------------------------------------------- */

  static async examGrid(examId: number, academicYearId: number) {
    const result = await query<{
      subject_id: number;
      subject_name: string;
      section_id: number;
      section_name: string;
      section_stream: string | null;
      assignment_id: number | null;
      teacher_id: number | null;
      teacher_name: string | null;
      assign_till: Date | null;
      marks_count: number;
      timetable_teacher_id: number | null;
      timetable_teacher_name: string | null;
    }>(
      `
      SELECT
        s.id AS subject_id,
        s.name AS subject_name,
        sec.id AS section_id,
        sec.name AS section_name,
        st.name AS section_stream,
        ea.id AS assignment_id,
        ea.teacher_id,
        NULLIF(TRIM(CONCAT(t.first_name, ' ', COALESCE(t.last_name, ''))), '') AS teacher_name,
        ea.assign_till,
        COALESCE((SELECT COUNT(*)::int FROM public.marks_entry me WHERE me.exam_assign_id = ea.id AND me.deleted_at IS NULL), 0) AS marks_count,
        tt.teacher_id AS timetable_teacher_id,
        tt.teacher_name AS timetable_teacher_name
      FROM public.exam e
      INNER JOIN public.class_section_relation csr
        ON csr.class_id = e.class_id AND csr.academic_year_id = $2 AND csr.deleted_at IS NULL
      INNER JOIN public.section sec ON sec.id = csr.section_id AND sec.deleted_at IS NULL
      LEFT JOIN public.stream st ON st.id = sec.stream_id
      INNER JOIN public.subjects s ON s.class_section_id = csr.id AND s.deleted_at IS NULL
      LEFT JOIN public.exam_assign ea
        ON ea.exam_id = e.id AND ea.subject_id = s.id AND ea.deleted_at IS NULL
      LEFT JOIN public.teachers t ON t.id = ea.teacher_id
      -- The teacher who teaches this subject most often in the timetable (a good default).
      LEFT JOIN LATERAL (
        SELECT cr.teacher_id,
               TRIM(CONCAT(t2.first_name, ' ', COALESCE(t2.last_name, ''))) AS teacher_name
        FROM public.class_routine cr
        INNER JOIN public.teachers t2 ON t2.id = cr.teacher_id AND t2.deleted_at IS NULL
        WHERE cr.subject_id = s.id AND cr.deleted_at IS NULL
        GROUP BY cr.teacher_id, t2.first_name, t2.last_name
        ORDER BY COUNT(*) DESC, cr.teacher_id
        LIMIT 1
      ) tt ON TRUE
      WHERE e.id = $1 AND e.academic_year_id = $2 AND e.deleted_at IS NULL
      ORDER BY sec.display_order ASC NULLS LAST, sec.id, s.display_order ASC NULLS LAST, s.id
      `,
      [examId, academicYearId],
    );
    return result.rows;
  }

  /**
   * Saves the teacher of several subjects of one exam in one transaction.
   * teacher_id null removes the assignment (only when it has no marks).
   */
  static async saveExamGrid(
    examId: number,
    academicYearId: number,
    items: { subject_id: number; teacher_id: number | null }[],
    assignTill: string | null | undefined,
  ): Promise<{ created: number; updated: number; removed: number }> {
    const client = await pool.connect();
    const counts = { created: 0, updated: 0, removed: 0 };
    try {
      await client.query("BEGIN");
      for (const item of items) {
        const current = (
          await client.query<{ id: number; teacher_id: number; assign_till: Date | null }>(
            `SELECT id, teacher_id, assign_till FROM public.exam_assign
             WHERE exam_id = $1 AND subject_id = $2 AND deleted_at IS NULL FOR UPDATE`,
            [examId, item.subject_id],
          )
        ).rows[0];

        if (!item.teacher_id) {
          if (current) {
            await client.query(
              `UPDATE public.exam_assign SET deleted_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = $1`,
              [current.id],
            );
            counts.removed++;
          }
          continue;
        }

        if (!current) {
          await client.query(
            `INSERT INTO public.exam_assign (teacher_id, exam_id, subject_id, academic_year_id, assign_till)
             VALUES ($1, $2, $3, $4, $5)`,
            [item.teacher_id, examId, item.subject_id, academicYearId, assignTill ?? null],
          );
          counts.created++;
          continue;
        }

        const tillChanged = assignTill !== undefined;
        if (Number(current.teacher_id) !== item.teacher_id || tillChanged) {
          await client.query(
            `UPDATE public.exam_assign
             SET teacher_id = $2,
                 assign_till = CASE WHEN $3::boolean THEN $4::timestamp ELSE assign_till END,
                 updated_at = CURRENT_TIMESTAMP
             WHERE id = $1`,
            [current.id, item.teacher_id, tillChanged, assignTill ?? null],
          );
          counts.updated++;
        }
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
