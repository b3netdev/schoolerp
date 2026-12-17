import { query } from "../db/query.js";
import pool from "../config/database.js";

export type ExamStatus = "draft" | "published" | "completed" | "cancelled";
export type ExamStatusFilter = "all" | "trash" | ExamStatus;
export type ExamMarkType = "number" | "letter";

export interface Exam {
  id: number;
  name: string;
  exam_type: string;
  mark_type: ExamMarkType;
  full_mark: string | null;
  pass_mark: string | null;
  grades: string | null;
  class_id: number;
  class_name: string;
  academic_year_id: number;
  /** Plain YYYY-MM-DD (sent as text so no time zone can shift the day). */
  start_date: string;
  end_date: string;
  status: ExamStatus;
  /** Usage, included in lists. */
  subject_count?: number;
  assignment_count?: number;
  marks_count?: number;
  description: string | null;
  created_at: Date;
  updated_at: Date;
  deleted_at: Date | null;
}

export interface CreateExamPayload {
  name: string;
  exam_type: string;
  mark_type: ExamMarkType;
  full_mark?: string | null;
  pass_mark?: string | null;
  grades?: string | null;
  class_id: number;
  academic_year_id: number;
  start_date: string;
  end_date: string;
  status?: ExamStatus;
  description?: string | null;
}

export interface UpdateExamPayload {
  name?: string;
  exam_type?: string;
  mark_type?: ExamMarkType;
  full_mark?: string | null;
  pass_mark?: string | null;
  grades?: string | null;
  class_id?: number;
  start_date?: string;
  end_date?: string;
  status?: ExamStatus;
  description?: string | null;
}

const tableName = "exam";
const selectFields = `
  e.id, e.name, e.exam_type, e.mark_type, e.full_mark, e.pass_mark, e.grades, e.class_id, c.class_name,
  e.academic_year_id,
  to_char(e.start_date, 'YYYY-MM-DD') AS start_date,
  to_char(e.end_date, 'YYYY-MM-DD') AS end_date,
  e.status,
  e.description, e.created_at, e.updated_at, e.deleted_at
`;

export class ExamModel {
  static async findByStatus(
    academicYearId: number,
    statusFilter: ExamStatusFilter = "all",
  ): Promise<Exam[]> {
    let whereClause = "WHERE e.academic_year_id = $1 AND e.deleted_at IS NULL";
    const values: unknown[] = [academicYearId];

    if (statusFilter === "trash") {
      whereClause =
        "WHERE e.academic_year_id = $1 AND e.deleted_at IS NOT NULL";
    } else if (statusFilter !== "all") {
      whereClause = `
      WHERE e.academic_year_id = $1
      AND e.deleted_at IS NULL
      AND e.status = $2
    `;
      values.push(statusFilter);
    }

    const result = await query<Exam>(
      `
      SELECT ${selectFields},
        (SELECT COUNT(*)::int
           FROM subjects sb
           INNER JOIN class_section_relation csr ON csr.id = sb.class_section_id
           WHERE csr.class_id = e.class_id AND csr.academic_year_id = e.academic_year_id
             AND csr.deleted_at IS NULL AND sb.deleted_at IS NULL) AS subject_count,
        (SELECT COUNT(*)::int FROM exam_assign ea WHERE ea.exam_id = e.id AND ea.deleted_at IS NULL) AS assignment_count,
        (SELECT COUNT(*)::int FROM marks_entry me WHERE me.exam_id = e.id AND me.deleted_at IS NULL) AS marks_count
      FROM exam e
      INNER JOIN classes c ON c.id = e.class_id
      ${whereClause}
      ORDER BY e.start_date ASC, c.display_order ASC NULLS LAST, e.id ASC
    `,
      values,
    );

    return result.rows;
  }

  static async findById(id: number): Promise<Exam | null> {
    const result = await query<Exam>(
      `
        SELECT ${selectFields}
        FROM ${tableName} e
        INNER JOIN classes c ON c.id = e.class_id
        WHERE e.id = $1 AND e.deleted_at IS NULL
        LIMIT 1
      `,
      [id],
    );

    return result.rows[0] ?? null;
  }

  static async create(data: CreateExamPayload): Promise<Exam> {
    const result = await query<{ id: number }>(
      `
        INSERT INTO ${tableName} (
          name, exam_type, mark_type, full_mark, pass_mark, grades,
          class_id, academic_year_id, start_date, end_date,
          status, description
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
        RETURNING id
      `,
      [
        data.name,
        data.exam_type,
        data.mark_type,
        data.full_mark ?? null,
        data.pass_mark ?? null,
        data.grades ?? null,
        data.class_id,
        data.academic_year_id,
        data.start_date,
        data.end_date,
        data.status ?? "draft",
        data.description ?? null,
      ],
    );

    const exam = result.rows[0] ? await this.findById(result.rows[0].id) : null;

    if (!exam) throw new Error("Exam could not be created.");

    return exam;
  }

  static async update(
    id: number,
    data: UpdateExamPayload,
  ): Promise<Exam | null> {
    const updates: string[] = [];
    const values: unknown[] = [];
    let parameterIndex = 1;

    const addUpdate = (column: string, value: unknown) => {
      updates.push(`${column} = $${parameterIndex}`);
      values.push(value);
      parameterIndex += 1;
    };

    if (data.name !== undefined) addUpdate("name", data.name);
    if (data.exam_type !== undefined) addUpdate("exam_type", data.exam_type);
    if (data.mark_type !== undefined) addUpdate("mark_type", data.mark_type);
    if (data.full_mark !== undefined) addUpdate("full_mark", data.full_mark);
    if (data.pass_mark !== undefined) addUpdate("pass_mark", data.pass_mark);
    if (data.grades !== undefined) addUpdate("grades", data.grades);
    if (data.class_id !== undefined) addUpdate("class_id", data.class_id);
    if (data.start_date !== undefined) addUpdate("start_date", data.start_date);
    if (data.end_date !== undefined) addUpdate("end_date", data.end_date);
    if (data.status !== undefined) addUpdate("status", data.status);
    if (data.description !== undefined)
      addUpdate("description", data.description);

    if (updates.length === 0) return this.findById(id);

    updates.push("updated_at = CURRENT_TIMESTAMP");
    values.push(id);

    const result = await query<{ id: number }>(
      `
        UPDATE ${tableName}
        SET ${updates.join(", ")}
        WHERE id = $${parameterIndex} AND deleted_at IS NULL
        RETURNING id
      `,
      values,
    );

    return result.rows[0] ? this.findById(result.rows[0].id) : null;
  }

  static async softDelete(id: number): Promise<Exam | null> {
    const result = await query<Exam>(
      `
        WITH deleted_exam AS (
          UPDATE ${tableName}
          SET deleted_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
          WHERE id = $1 AND deleted_at IS NULL
          RETURNING *
        )
        SELECT ${selectFields}
        FROM deleted_exam e
        INNER JOIN classes c ON c.id = e.class_id
      `,
      [id],
    );

    return result.rows[0] ?? null;
  }

  static async restore(id: number): Promise<Exam | null> {
    const result = await query<{ id: number }>(
      `
        UPDATE ${tableName}
        SET deleted_at = NULL, updated_at = CURRENT_TIMESTAMP
        WHERE id = $1 AND deleted_at IS NOT NULL
        RETURNING id
      `,
      [id],
    );

    return result.rows[0] ? this.findById(result.rows[0].id) : null;
  }

  static async hardDelete(id: number): Promise<boolean> {
    const result = await query(`DELETE FROM ${tableName} WHERE id = $1 AND deleted_at IS NOT NULL`, [id]);
    return (result.rowCount ?? 0) > 0;
  }

  /** Exam row even when trashed. */
  static async findAny(id: number): Promise<Exam | null> {
    const result = await query<Exam>(
      `SELECT ${selectFields} FROM ${tableName} e INNER JOIN classes c ON c.id = e.class_id WHERE e.id = $1 LIMIT 1`,
      [id],
    );
    return result.rows[0] ?? null;
  }

  /** Assignments, marks (live and trashed) and the highest mark of an exam. */
  static async usage(id: number) {
    const result = await query<{ assignments: number; marks: number; all_marks: number; all_assignments: number; marksheets: number; highest: string | null }>(
      `
      SELECT
        (SELECT COUNT(*)::int FROM exam_assign WHERE exam_id = $1 AND deleted_at IS NULL) AS assignments,
        (SELECT COUNT(*)::int FROM exam_assign WHERE exam_id = $1) AS all_assignments,
        (SELECT COUNT(*)::int FROM marks_entry WHERE exam_id = $1 AND deleted_at IS NULL) AS marks,
        (SELECT COUNT(*)::int FROM marks_entry WHERE exam_id = $1) AS all_marks,
        (SELECT COUNT(*)::int FROM student_marksheets WHERE exam_id = $1) AS marksheets,
        (SELECT MAX(mark_obtained)::text FROM marks_entry WHERE exam_id = $1 AND deleted_at IS NULL) AS highest
      `,
      [id],
    );
    return result.rows[0];
  }

  /** Another live exam of the same type for this class and session. */
  static async findSameType(classId: number, academicYearId: number, examType: string, excludeId?: number) {
    const result = await query<{ id: number; name: string }>(
      `SELECT id, name FROM ${tableName}
       WHERE class_id = $1 AND academic_year_id = $2 AND exam_type = $3 AND deleted_at IS NULL
       ${excludeId ? "AND id <> $4" : ""}
       LIMIT 1`,
      excludeId ? [classId, academicYearId, examType, excludeId] : [classId, academicYearId, examType],
    );
    return result.rows[0] ?? null;
  }

  static async session(academicYearId: number) {
    const result = await query<{ name: string; start_date: string; end_date: string }>(
      `SELECT name, to_char(start_date, 'YYYY-MM-DD') AS start_date, to_char(end_date, 'YYYY-MM-DD') AS end_date
       FROM academic_session WHERE id = $1 LIMIT 1`,
      [academicYearId],
    );
    return result.rows[0] ?? null;
  }

  static async classNames(ids: number[]) {
    const result = await query<{ id: number; class_name: string }>(
      `SELECT id, class_name FROM classes WHERE id = ANY($1::int[]) AND deleted_at IS NULL`,
      [ids],
    );
    return new Map(result.rows.map((r) => [Number(r.id), r.class_name]));
  }

  /** Creates the same exam for several classes in one transaction. */
  static async createMany(base: Omit<CreateExamPayload, "class_id">, classIds: number[]): Promise<number[]> {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const ids: number[] = [];
      for (const classId of classIds) {
        const result = await client.query<{ id: number }>(
          `INSERT INTO ${tableName} (name, exam_type, mark_type, full_mark, pass_mark, grades,
             class_id, academic_year_id, start_date, end_date, status, description)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
           RETURNING id`,
          [
            base.name, base.exam_type, base.mark_type, base.full_mark ?? null, base.pass_mark ?? null, base.grades ?? null,
            classId, base.academic_year_id, base.start_date, base.end_date, base.status ?? "draft", base.description ?? null,
          ],
        );
        ids.push(Number(result.rows[0].id));
      }
      await client.query("COMMIT");
      return ids;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }
}
