import { db } from "../db/query-builder.js";
import pool from "../config/database.js";

export interface Subject {
  id: number;
  class_section_id: number;

  subject_type_id: number | null;
  subject_type_title?: string | null;

  name: string;
  description: string | null;
  display_order: number | null;

  created_at: Date;
  updated_at: Date;
  deleted_at?: Date | null;

  /** Joined details for lists. */
  class_id?: number | null;
  class_name?: string | null;
  section_id?: number | null;
  section_name?: string | null;
  stream_name?: string | null;
  exam_assign_count?: number;
  marks_count?: number;
  routine_count?: number;
}

/** Records that point at a subject. */
export interface SubjectUsage {
  exam_assigns: number;
  marks: number;
  routines: number;
  attendance: number;
}

export interface SubjectPayload {
  class_section_id: number;
  subject_type_id?: number | null;

  name: string;
  description?: string | null;
  display_order?: number | null;
}

export interface SubjectUpdatePayload {
  class_section_id?: number;
  subject_type_id?: number | null;

  name?: string;
  description?: string | null;
  display_order?: number | null;
}

export interface SubjectListResult {
  subjects: Subject[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

export interface SubjectListQuery {
  status?: string;
  page?: number;
  limit?: number;

  classId?: number;
  sectionId?: number;
  classSectionId?: number;
  search?: string;
}

/** 500 lets pages such as Timetable load every subject of the session at once. */
export const ALLOWED_LIMITS = [5, 10, 20, 50, 100, 500];

export const normalizeSubjectListQuery = (
  query: Record<string, unknown> = {},
): Required<Pick<SubjectListQuery, "status" | "page" | "limit">> &
  Partial<
    Pick<
      SubjectListQuery,
      "classId" | "sectionId" | "classSectionId" | "search"
    >
  > => {
  const statusParam =
    typeof query.status === "string"
      ? query.status.trim().toLowerCase()
      : "all";

  const status =
    statusParam === "trash" ? "trash" : "all";

  const pageValue = Number(
    Array.isArray(query.page)
      ? query.page[0]
      : query.page ?? "1",
  );

  const limitValue = Number(
    Array.isArray(query.limit)
      ? query.limit[0]
      : query.limit ?? "10",
  );

  const page =
    Number.isInteger(pageValue) && pageValue > 0
      ? pageValue
      : 1;

  const limit = ALLOWED_LIMITS.includes(limitValue)
    ? limitValue
    : 10;

  const getPositiveInteger = (
    value: unknown,
  ): number | undefined => {
    const parsed = Number(
      Array.isArray(value) ? value[0] : value,
    );

    return Number.isInteger(parsed) && parsed > 0
      ? parsed
      : undefined;
  };

  const result: Required<
    Pick<SubjectListQuery, "status" | "page" | "limit">
  > &
    Partial<
      Pick<
        SubjectListQuery,
        "classId" | "sectionId" | "classSectionId" | "search"
      >
    > = {
    status,
    page,
    limit,
  };

  const classSectionId = getPositiveInteger(
    query.class_section_id,
  );

  if (classSectionId !== undefined) {
    result.classSectionId = classSectionId;
  }

  const classId = getPositiveInteger(query.class_id);

  if (classId !== undefined) {
    result.classId = classId;
  }

  const sectionId = getPositiveInteger(
    query.section_id,
  );

  if (sectionId !== undefined) {
    result.sectionId = sectionId;
  }

  const search =
    typeof query.search === "string" ? query.search.trim().slice(0, 100) : "";

  if (search) {
    result.search = search;
  }

  return result;
};

const tableName = "subjects";

const listColumns = `
  s.id,
  s.class_section_id,
  s.subject_type_id,
  st.title AS subject_type_title,
  s.name,
  s.description,
  s.display_order,
  s.created_at,
  s.updated_at,
  s.deleted_at,
  csr.class_id,
  c.class_name,
  csr.section_id,
  sec.name AS section_name,
  strm.name AS stream_name,
  (SELECT COUNT(*)::int FROM exam_assign ea WHERE ea.subject_id = s.id AND ea.deleted_at IS NULL) AS exam_assign_count,
  (SELECT COUNT(*)::int FROM marks_entry me WHERE me.subject_id = s.id AND me.deleted_at IS NULL) AS marks_count,
  (SELECT COUNT(*)::int FROM class_routine cr WHERE cr.subject_id = s.id AND cr.deleted_at IS NULL) AS routine_count
`;

const subjectColumns = `
  s.id,
  s.class_section_id,
  s.subject_type_id,
  st.title AS subject_type_title,
  s.name,
  s.description,
  s.display_order,
  s.created_at,
  s.updated_at,
  s.deleted_at
`;

export class SubjectModel {
  /** A subject's row even when trashed, with its session. */
  static async findAny(id: number): Promise<(Subject & { academic_year_id: number | null }) | null> {
    const result = await db.query<Subject & { academic_year_id: number | null }>(
      `
        SELECT ${subjectColumns}, csr.academic_year_id
        FROM ${tableName} AS s
        LEFT JOIN subject_type AS st ON st.id = s.subject_type_id
        LEFT JOIN class_section_relation AS csr ON csr.id = s.class_section_id
        WHERE s.id = $1
        LIMIT 1
      `,
      [id],
    );
    return result.rows[0] ?? null;
  }

  /** The class-section if it is live; tells which session it belongs to. */
  static async findClassSection(
    classSectionId: number,
  ): Promise<{ id: number; academic_year_id: number; label: string } | null> {
    const result = await db.query<{ id: number; academic_year_id: number; label: string }>(
      `
        SELECT csr.id, csr.academic_year_id,
               CONCAT(c.class_name, ' - ', sec.name) AS label
        FROM class_section_relation csr
        INNER JOIN classes c ON c.id = csr.class_id AND c.deleted_at IS NULL
        INNER JOIN section sec ON sec.id = csr.section_id AND sec.deleted_at IS NULL
        WHERE csr.id = $1 AND csr.deleted_at IS NULL
        LIMIT 1
      `,
      [classSectionId],
    );
    return result.rows[0] ?? null;
  }

  /** Case-insensitive: another live subject with this name in the same class-section. */
  static async nameExists(
    classSectionId: number,
    name: string,
    excludeId?: number,
  ): Promise<boolean> {
    const result = await db.query(
      `
        SELECT 1 FROM ${tableName}
        WHERE class_section_id = $1
          AND LOWER(TRIM(name)) = LOWER(TRIM($2))
          AND deleted_at IS NULL
          ${excludeId ? "AND id <> $3" : ""}
        LIMIT 1
      `,
      excludeId ? [classSectionId, name, excludeId] : [classSectionId, name],
    );
    return (result.rowCount ?? 0) > 0;
  }

  /** Exam assignments, marks, timetable periods and attendance that use a subject. */
  static async usage(id: number): Promise<SubjectUsage> {
    const result = await db.query<SubjectUsage>(
      `
        SELECT
          (SELECT COUNT(*)::int FROM exam_assign WHERE subject_id = $1 AND deleted_at IS NULL) AS exam_assigns,
          (SELECT COUNT(*)::int FROM marks_entry WHERE subject_id = $1 AND deleted_at IS NULL) AS marks,
          (SELECT COUNT(*)::int FROM class_routine WHERE subject_id = $1 AND deleted_at IS NULL) AS routines,
          (SELECT COUNT(*)::int FROM student_attendence WHERE subject_id = $1) AS attendance
      `,
      [id],
    );
    return result.rows[0] ?? { exam_assigns: 0, marks: 0, routines: 0, attendance: 0 };
  }

  /** Next position at the end of a class & section (display order is unique per class & section). */
  static async nextDisplayOrder(classSectionId: number): Promise<number> {
    const result = await db.query<{ next: number }>(
      `SELECT COALESCE(MAX(display_order), 0) + 1 AS next
       FROM ${tableName}
       WHERE class_section_id = $1 AND deleted_at IS NULL`,
      [classSectionId],
    );
    return Number(result.rows[0]?.next ?? 1);
  }

  /** Swaps the display order of two subjects in one transaction. */
  static async swapOrder(firstId: number, secondId: number): Promise<void> {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const rows = await client.query<{ id: number; display_order: number | null; class_section_id: number }>(
        `SELECT id, display_order, class_section_id FROM ${tableName} WHERE id = ANY($1::int[]) AND deleted_at IS NULL FOR UPDATE`,
        [[firstId, secondId]],
      );
      const first = rows.rows.find((r) => Number(r.id) === firstId);
      const second = rows.rows.find((r) => Number(r.id) === secondId);
      if (!first || !second) throw new Error("SUBJECT_NOT_FOUND");

      let a = first.display_order;
      let b = second.display_order;
      if (a === null || b === null || a === b) {
        // Give both a fresh order first so the swap below always works.
        const next = await client.query<{ next: number }>(
          `SELECT COALESCE(MAX(display_order), 0) + 1 AS next
           FROM ${tableName}
           WHERE class_section_id = $1 AND deleted_at IS NULL`,
          [first.class_section_id],
        );
        a = Number(next.rows[0].next);
        b = a + 1;
      }

      await client.query(`UPDATE ${tableName} SET display_order = NULL WHERE id = ANY($1::int[])`, [[firstId, secondId]]);
      await client.query(`UPDATE ${tableName} SET display_order = $2, updated_at = CURRENT_TIMESTAMP WHERE id = $1`, [firstId, b]);
      await client.query(`UPDATE ${tableName} SET display_order = $2, updated_at = CURRENT_TIMESTAMP WHERE id = $1`, [secondId, a]);
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  /**
   * Checks that the selected type exists and was not soft deleted.
   */
  static async isSubjectTypeValid(
    subjectTypeId: number,
  ): Promise<boolean> {
    const result = await db.query(
      `
        SELECT id
        FROM subject_type
        WHERE id = $1
          AND deleted_at IS NULL
        LIMIT 1
      `,
      [subjectTypeId],
    );

    return (result.rowCount ?? 0) > 0;
  }

  static async findAll(
    statusFilter: string = "all",
    page: number = 1,
    limit: number = 10,
    classId?: number,
    sectionId?: number,
    classSectionId?: number,
    academicYearId?: number,
    search?: string,
  ): Promise<SubjectListResult> {
    const safePage =
      Number.isInteger(page) && page > 0 ? page : 1;

    const safeLimit = ALLOWED_LIMITS.includes(Number(limit))
      ? Number(limit)
      : 10;

    const values: unknown[] = [];

    const whereParts: string[] = [
      statusFilter === "trash"
        ? "s.deleted_at IS NOT NULL"
        : "s.deleted_at IS NULL",
    ];

    // Subjects belong to a class-section of one session: only list the current session.
    if (academicYearId) {
      values.push(academicYearId);
      whereParts.push(`csr.academic_year_id = $${values.length}`);
    }

    if (search) {
      values.push(`%${search.replace(/[\\%_]/g, (m) => `\\${m}`)}%`);
      const i = values.length;
      whereParts.push(
        `(s.name ILIKE $${i} OR st.title ILIKE $${i} OR c.class_name ILIKE $${i} OR sec.name ILIKE $${i} OR s.description ILIKE $${i})`,
      );
    }

    if (classSectionId) {
      values.push(classSectionId);

      whereParts.push(
        `s.class_section_id = $${values.length}`,
      );
    } else {
      if (classId) {
        values.push(classId);

        whereParts.push(
          `csr.class_id = $${values.length}`,
        );
      }

      if (sectionId) {
        values.push(sectionId);

        whereParts.push(
          `csr.section_id = $${values.length}`,
        );
      }
    }

    const whereClause = whereParts.join(" AND ");

    const totalResult = await db.query<{
      total: number;
    }>(
      `
        SELECT COUNT(*)::int AS total
        FROM ${tableName} AS s
        LEFT JOIN class_section_relation AS csr
          ON csr.id = s.class_section_id
        LEFT JOIN subject_type AS st
          ON st.id = s.subject_type_id
        LEFT JOIN classes AS c
          ON c.id = csr.class_id
        LEFT JOIN section AS sec
          ON sec.id = csr.section_id
        LEFT JOIN stream AS strm
          ON strm.id = sec.stream_id
        WHERE ${whereClause}
      `,
      values,
    );

    const total = Number(
      totalResult.rows[0]?.total ?? 0,
    );

    const totalPages = Math.max(
      1,
      Math.ceil(total / safeLimit),
    );

    const normalizedPage = Math.min(
      safePage,
      totalPages,
    );

    const offset =
      (normalizedPage - 1) * safeLimit;

    const listValues = [
      ...values,
      safeLimit,
      offset,
    ];

    const limitIndex = values.length + 1;
    const offsetIndex = values.length + 2;

    const result = await db.query<Subject>(
      `
        SELECT ${listColumns}
        FROM ${tableName} AS s
        LEFT JOIN class_section_relation AS csr
          ON csr.id = s.class_section_id
        LEFT JOIN subject_type AS st
          ON st.id = s.subject_type_id
        LEFT JOIN classes AS c
          ON c.id = csr.class_id
        LEFT JOIN section AS sec
          ON sec.id = csr.section_id
        LEFT JOIN stream AS strm
          ON strm.id = sec.stream_id
        WHERE ${whereClause}
        ORDER BY
          c.display_order ASC NULLS LAST,
          c.id ASC,
          sec.display_order ASC NULLS LAST,
          sec.id ASC,
          s.display_order ASC NULLS LAST,
          s.id ASC
        LIMIT $${limitIndex}
        OFFSET $${offsetIndex}
      `,
      listValues,
    );

    return {
      subjects: result.rows,
      total,
      page: normalizedPage,
      limit: safeLimit,
      totalPages,
    };
  }

  static async findById(
    id: number,
  ): Promise<Subject | null> {
    const result = await db.query<Subject>(
      `
        SELECT ${subjectColumns}
        FROM ${tableName} AS s
        LEFT JOIN subject_type AS st
          ON st.id = s.subject_type_id
        WHERE s.id = $1
          AND s.deleted_at IS NULL
        LIMIT 1
      `,
      [id],
    );

    return result.rows[0] ?? null;
  }

  static async findByClassSectionId(
    classSectionId: number,
  ): Promise<Subject[]> {
    const result = await db.query<Subject>(
      `
        SELECT ${subjectColumns}
        FROM ${tableName} AS s
        LEFT JOIN subject_type AS st
          ON st.id = s.subject_type_id
        WHERE s.class_section_id = $1
          AND s.deleted_at IS NULL
        ORDER BY
          s.display_order ASC NULLS LAST,
          s.id ASC
      `,
      [classSectionId],
    );

    return result.rows;
  }

  static async create(
    data: SubjectPayload,
  ): Promise<Subject> {
    const result = await db.query<Subject>(
      `
        WITH inserted_subject AS (
          INSERT INTO ${tableName} (
            class_section_id,
            subject_type_id,
            name,
            description,
            display_order
          )
          VALUES ($1, $2, $3, $4, $5)
          RETURNING *
        )
        SELECT
          s.id,
          s.class_section_id,
          s.subject_type_id,
          st.title AS subject_type_title,
          s.name,
          s.description,
          s.display_order,
          s.created_at,
          s.updated_at,
          s.deleted_at
        FROM inserted_subject AS s
        LEFT JOIN subject_type AS st
          ON st.id = s.subject_type_id
      `,
      [
        data.class_section_id,
        data.subject_type_id ?? null,
        data.name,
        data.description ?? null,
        data.display_order ?? null,
      ],
    );

    return result.rows[0];
  }

  static async update(
    id: number,
    data: SubjectUpdatePayload,
  ): Promise<Subject | null> {
    const updates: string[] = [];
    const values: unknown[] = [];

    if (data.class_section_id !== undefined) {
      values.push(data.class_section_id);

      updates.push(
        `class_section_id = $${values.length}`,
      );
    }

    if (data.subject_type_id !== undefined) {
      values.push(data.subject_type_id);

      updates.push(
        `subject_type_id = $${values.length}`,
      );
    }

    if (data.name !== undefined) {
      values.push(data.name);

      updates.push(`name = $${values.length}`);
    }

    if (data.description !== undefined) {
      values.push(data.description);

      updates.push(
        `description = $${values.length}`,
      );
    }

    if (data.display_order !== undefined) {
      values.push(data.display_order);

      updates.push(
        `display_order = $${values.length}`,
      );
    }

    if (updates.length === 0) {
      return this.findById(id);
    }

    updates.push("updated_at = CURRENT_TIMESTAMP");
    values.push(id);

    const result = await db.query(
      `
        UPDATE ${tableName}
        SET ${updates.join(", ")}
        WHERE id = $${values.length}
          AND deleted_at IS NULL
        RETURNING id
      `,
      values,
    );

    if ((result.rowCount ?? 0) === 0) {
      return null;
    }

    return this.findById(id);
  }

  static async delete(
    id: number,
  ): Promise<Subject | null> {
    const result = await db.query<Subject>(
      `
        UPDATE ${tableName}
        SET
          deleted_at = CURRENT_TIMESTAMP,
          updated_at = CURRENT_TIMESTAMP
        WHERE id = $1
          AND deleted_at IS NULL
        RETURNING *
      `,
      [id],
    );

    return result.rows[0] ?? null;
  }

  static async restore(
    id: number,
  ): Promise<Subject | null> {
    const result = await db.query<Subject>(
      `
        UPDATE ${tableName}
        SET
          deleted_at = NULL,
          -- Back at the end of its class & section, so it never clashes with a live subject.
          display_order = (
            SELECT COALESCE(MAX(o.display_order), 0) + 1
            FROM ${tableName} o
            WHERE o.class_section_id = ${tableName}.class_section_id
              AND o.deleted_at IS NULL
          ),
          updated_at = CURRENT_TIMESTAMP
        WHERE id = $1
          AND deleted_at IS NOT NULL
        RETURNING *
      `,
      [id],
    );

    return result.rows[0] ?? null;
  }

  static async hardDelete(
    id: number,
  ): Promise<boolean> {
    const result = await db.query(
      `
        DELETE FROM ${tableName}
        WHERE id = $1
          AND deleted_at IS NOT NULL
      `,
      [id],
    );

    return (result.rowCount ?? 0) > 0;
  }
}