import { db } from "../db/query-builder.js";

export interface Section {
  id: number;
  name: string;
  stream_id: number | null;
  stream_name?: string | null;
  status: string;
  description: string | null;
  display_order: number | null;
  created_at: Date;
  updated_at: Date;
  deleted_at?: Date | null;
}

/** A section with where it is used (for the Sections master screen). */
export interface SectionOverview extends Section {
  /** Classes using this section in the given session, in class order. */
  classes: { class_name: string; student_count: number }[];
  student_count: number;
  /** Class links in every session (live ones), and the sessions they are in. */
  link_count: number;
  sessions: string[];
  /** Timetable periods referencing the section. */
  period_count: number;
}

export interface SectionPayload {
  name: string;
  stream_id: number | null;
  status: string;
  description: string | null;
  display_order: number;
}

/** undefined = leave as is; null = clear (stream, description). */
export interface SectionUpdatePayload {
  name?: string;
  stream_id?: number | null;
  status?: string;
  description?: string | null;
  display_order?: number;
}

export type SectionStatusFilter = "all" | "active" | "inactive" | "trash";

const tableName = "section";

const COLUMNS = `
  s.id::int AS id, s.name, s.stream_id, st.name AS stream_name, s.status, s.description,
  s.display_order, s.created_at, s.updated_at, s.deleted_at`;

const whereFor = (status: SectionStatusFilter) =>
  status === "trash"
    ? "s.deleted_at IS NOT NULL"
    : status === "active"
      ? "s.deleted_at IS NULL AND s.status = 'active'"
      : status === "inactive"
        ? "s.deleted_at IS NULL AND s.status = 'inactive'"
        : "s.deleted_at IS NULL";

export class SectionModel {
  /** Plain list (other pages use it). */
  static async findByStatus(status: SectionStatusFilter = "all"): Promise<Section[]> {
    const result = await db.query<Section>(
      `SELECT ${COLUMNS}
         FROM ${tableName} s
         LEFT JOIN stream st ON st.id = s.stream_id
        WHERE ${whereFor(status)}
        ORDER BY s.display_order ASC NULLS LAST, s.id ASC`,
    );
    return result.rows;
  }

  /** List with usage: classes and students this session, links in all sessions, timetable periods. */
  static async findOverview(status: SectionStatusFilter, academicYearId: number): Promise<SectionOverview[]> {
    const result = await db.query<SectionOverview>(
      `SELECT ${COLUMNS},
              COALESCE((
                SELECT json_agg(json_build_object('class_name', x.class_name, 'student_count', x.students)
                                ORDER BY x.display_order NULLS LAST, x.class_name)
                  FROM (
                    SELECT c.class_name, c.display_order,
                           (SELECT COUNT(*)::int FROM student_class_relation scr
                             WHERE scr.class_section_id = csr.id AND scr.deleted_at IS NULL) AS students
                      FROM class_section_relation csr
                      JOIN classes c ON c.id = csr.class_id
                     WHERE csr.section_id = s.id AND csr.academic_year_id = $1 AND csr.deleted_at IS NULL
                  ) x
              ), '[]'::json) AS classes,
              (SELECT COUNT(*)::int
                 FROM student_class_relation scr
                 JOIN class_section_relation csr ON csr.id = scr.class_section_id
                WHERE csr.section_id = s.id AND csr.academic_year_id = $1
                  AND csr.deleted_at IS NULL AND scr.deleted_at IS NULL) AS student_count,
              (SELECT COUNT(*)::int FROM class_section_relation csr
                WHERE csr.section_id = s.id AND csr.deleted_at IS NULL) AS link_count,
              COALESCE((
                SELECT array_agg(DISTINCT a.name ORDER BY a.name)
                  FROM class_section_relation csr
                  JOIN academic_session a ON a.id = csr.academic_year_id
                 WHERE csr.section_id = s.id AND csr.deleted_at IS NULL
              ), '{}') AS sessions,
              (SELECT COUNT(*)::int FROM class_routine r
                WHERE r.section_id = s.id AND r.deleted_at IS NULL) AS period_count
         FROM ${tableName} s
         LEFT JOIN stream st ON st.id = s.stream_id
        WHERE ${whereFor(status)}
        ORDER BY s.display_order ASC NULLS LAST, s.id ASC`,
      [academicYearId],
    );
    return result.rows;
  }

  static async findById(id: number, includeTrash = false): Promise<Section | null> {
    const result = await db.query<Section>(
      `SELECT ${COLUMNS}
         FROM ${tableName} s
         LEFT JOIN stream st ON st.id = s.stream_id
        WHERE s.id = $1 ${includeTrash ? "" : "AND s.deleted_at IS NULL"}
        LIMIT 1`,
      [id],
    );
    return result.rows[0] ?? null;
  }

  /** Case- and space-insensitive name match, trash included. */
  static async findByName(name: string, excludeId?: number): Promise<Section | null> {
    const result = await db.query<Section>(
      `SELECT ${COLUMNS}
         FROM ${tableName} s
         LEFT JOIN stream st ON st.id = s.stream_id
        WHERE lower(regexp_replace(trim(s.name), '\\s+', ' ', 'g')) = lower(regexp_replace(trim($1), '\\s+', ' ', 'g'))
          AND ($2::int IS NULL OR s.id <> $2)
        ORDER BY s.deleted_at NULLS FIRST
        LIMIT 1`,
      [name, excludeId ?? null],
    );
    return result.rows[0] ?? null;
  }

  /** Display order is unique across all sections (trash too: database rule). */
  static async findByDisplayOrder(order: number, excludeId?: number): Promise<Section | null> {
    const result = await db.query<Section>(
      `SELECT ${COLUMNS}
         FROM ${tableName} s
         LEFT JOIN stream st ON st.id = s.stream_id
        WHERE s.display_order = $1 AND ($2::int IS NULL OR s.id <> $2)
        LIMIT 1`,
      [order, excludeId ?? null],
    );
    return result.rows[0] ?? null;
  }

  static async nextDisplayOrder(): Promise<number> {
    const result = await db.query<{ next: number }>(
      `SELECT COALESCE(MAX(display_order), 0) + 1 AS next FROM ${tableName}`,
    );
    return Number(result.rows[0]?.next ?? 1);
  }

  /** Where a section is used. `sessionClasses` = classes in the given session. */
  static async usage(id: number, academicYearId?: number) {
    const result = await db.query<{
      link_count: number;
      session_classes: string[] | null;
      sessions: string[] | null;
      period_count: number;
    }>(
      `SELECT
         (SELECT COUNT(*)::int FROM class_section_relation WHERE section_id = $1 AND deleted_at IS NULL) AS link_count,
         (SELECT array_agg(c.class_name ORDER BY c.display_order NULLS LAST, c.class_name)
            FROM class_section_relation csr JOIN classes c ON c.id = csr.class_id
           WHERE csr.section_id = $1 AND csr.academic_year_id = $2 AND csr.deleted_at IS NULL) AS session_classes,
         (SELECT array_agg(DISTINCT a.name ORDER BY a.name)
            FROM class_section_relation csr JOIN academic_session a ON a.id = csr.academic_year_id
           WHERE csr.section_id = $1 AND csr.deleted_at IS NULL) AS sessions,
         (SELECT COUNT(*)::int FROM class_routine WHERE section_id = $1 AND deleted_at IS NULL) AS period_count`,
      [id, academicYearId ?? null],
    );
    const row = result.rows[0];
    return {
      linkCount: row?.link_count ?? 0,
      sessionClasses: row?.session_classes ?? [],
      sessions: row?.sessions ?? [],
      periodCount: row?.period_count ?? 0,
    };
  }

  /** Any row at all (trashed ones too) that would block a permanent delete. */
  static async anyReference(id: number): Promise<{ links: number; periods: number }> {
    const result = await db.query<{ links: number; periods: number }>(
      `SELECT (SELECT COUNT(*)::int FROM class_section_relation WHERE section_id = $1) AS links,
              (SELECT COUNT(*)::int FROM class_routine WHERE section_id = $1) AS periods`,
      [id],
    );
    return result.rows[0] ?? { links: 0, periods: 0 };
  }

  static async streamIsActive(streamId: number): Promise<"active" | "inactive" | "missing"> {
    const result = await db.query<{ status: string }>(
      `SELECT status FROM stream WHERE id = $1 AND deleted_at IS NULL LIMIT 1`,
      [streamId],
    );
    const row = result.rows[0];
    return !row ? "missing" : row.status === "active" ? "active" : "inactive";
  }

  static async create(data: SectionPayload): Promise<Section> {
    const result = await db.query<{ id: number }>(
      `INSERT INTO ${tableName} (name, stream_id, status, description, display_order)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id::int AS id`,
      [data.name, data.stream_id, data.status, data.description, data.display_order],
    );
    return (await this.findById(result.rows[0].id))!;
  }

  static async update(id: number, data: SectionUpdatePayload): Promise<Section | null> {
    const sets: string[] = [];
    const values: unknown[] = [];
    const put = (column: string, value: unknown) => {
      values.push(value);
      sets.push(`${column} = $${values.length}`);
    };
    if (data.name !== undefined) put("name", data.name);
    if (data.stream_id !== undefined) put("stream_id", data.stream_id);
    if (data.status !== undefined) put("status", data.status);
    if (data.description !== undefined) put("description", data.description);
    if (data.display_order !== undefined) put("display_order", data.display_order);
    if (!sets.length) return this.findById(id);

    values.push(id);
    const result = await db.query<{ id: number }>(
      `UPDATE ${tableName}
          SET ${sets.join(", ")}, updated_at = CURRENT_TIMESTAMP
        WHERE id = $${values.length} AND deleted_at IS NULL
        RETURNING id::int AS id`,
      values,
    );
    return result.rows[0] ? this.findById(result.rows[0].id) : null;
  }

  static async delete(id: number): Promise<Section | null> {
    const result = await db.query<{ id: number }>(
      `UPDATE ${tableName}
          SET deleted_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
        WHERE id = $1 AND deleted_at IS NULL
        RETURNING id::int AS id`,
      [id],
    );
    return result.rows[0] ? this.findById(result.rows[0].id, true) : null;
  }

  static async restore(id: number): Promise<Section | null> {
    const result = await db.query<{ id: number }>(
      `UPDATE ${tableName}
          SET deleted_at = NULL, updated_at = CURRENT_TIMESTAMP
        WHERE id = $1 AND deleted_at IS NOT NULL
        RETURNING id::int AS id`,
      [id],
    );
    return result.rows[0] ? this.findById(result.rows[0].id) : null;
  }

  /** Only sections already in the trash can be deleted for good. */
  static async hardDelete(id: number): Promise<boolean> {
    const result = await db.query(
      `DELETE FROM ${tableName} WHERE id = $1 AND deleted_at IS NOT NULL`,
      [id],
    );
    return (result.rowCount ?? 0) > 0;
  }
}
