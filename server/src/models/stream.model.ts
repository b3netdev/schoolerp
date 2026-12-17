import { query } from "../db/query.js";

export interface Stream {
    id: number;
    name: string;
    status?: string | null;
    created_at: Date;
    updated_at: Date;
    deleted_at?: Date | null;
}

export interface StreamPayload {
    name: string;
    status?: string;
}

export interface StreamUpdatePayload {
    name?: string;
    status?: string;
}

/** A stream with where it is used, for the Streams page. */
export interface StreamOverview extends Stream {
    sections: { id: number; name: string; status: string | null }[];
    classes: string[];
    student_count: number;
}

export interface StreamUsage {
    sections: number;
    section_names: string[];
    trashed_sections: number;
    students: number;
}

const tableName = "stream";
const columns = "id, name, status, created_at, updated_at, deleted_at";
export type StreamStatusFilter = "all" | "active" | "inactive" | "trash";

const whereFor = (statusFilter: StreamStatusFilter, alias = ""): string => {
    const p = alias ? `${alias}.` : "";
    if (statusFilter === "trash") return `${p}deleted_at IS NOT NULL`;
    if (statusFilter === "active") return `${p}deleted_at IS NULL AND ${p}status = 'active'`;
    if (statusFilter === "inactive") return `${p}deleted_at IS NULL AND ${p}status = 'inactive'`;
    return `${p}deleted_at IS NULL`;
};

export class StreamModel {
    static async findAll(statusFilter: StreamStatusFilter = "all"): Promise<Stream[]> {
        const result = await query<Stream>(
            `SELECT ${columns} FROM ${tableName} WHERE ${whereFor(statusFilter)} ORDER BY LOWER(name) ASC, id ASC`,
        );
        return result.rows;
    }

    /** Streams with their sections, the classes using them this session and student counts. */
    static async findOverview(
        statusFilter: StreamStatusFilter,
        academicYearId: number,
    ): Promise<StreamOverview[]> {
        const result = await query<StreamOverview>(`
            SELECT
                st.id, st.name, st.status, st.created_at, st.updated_at, st.deleted_at,
                COALESCE((
                    SELECT json_agg(json_build_object('id', s.id, 'name', s.name, 'status', s.status)
                                    ORDER BY s.display_order ASC NULLS LAST, s.id ASC)
                    FROM section s
                    WHERE s.stream_id = st.id AND s.deleted_at IS NULL
                ), '[]'::json) AS sections,
                COALESCE((
                    SELECT json_agg(x.class_name ORDER BY x.display_order ASC NULLS LAST, x.class_name ASC)
                    FROM (
                        SELECT DISTINCT c.class_name, c.display_order
                        FROM class_section_relation csr
                        INNER JOIN section s ON s.id = csr.section_id AND s.deleted_at IS NULL
                        INNER JOIN classes c ON c.id = csr.class_id AND c.deleted_at IS NULL
                        WHERE s.stream_id = st.id
                          AND csr.academic_year_id = $1
                          AND csr.deleted_at IS NULL
                    ) x
                ), '[]'::json) AS classes,
                (
                    SELECT COUNT(DISTINCT scr.student_id)::int
                    FROM student_class_relation scr
                    INNER JOIN students stu ON stu.id = scr.student_id AND stu.deleted_at IS NULL
                    INNER JOIN class_section_relation csr ON csr.id = scr.class_section_id
                        AND csr.deleted_at IS NULL AND csr.academic_year_id = $1
                    INNER JOIN section s ON s.id = csr.section_id AND s.deleted_at IS NULL
                    WHERE s.stream_id = st.id AND scr.deleted_at IS NULL
                ) AS student_count
            FROM ${tableName} st
            WHERE ${whereFor(statusFilter, "st")}
            ORDER BY LOWER(st.name) ASC, st.id ASC
        `, [academicYearId]);
        return result.rows;
    }

    static async findById(id: number): Promise<Stream | null> {
        const result = await query<Stream>(
            `SELECT ${columns} FROM ${tableName} WHERE id = $1 AND deleted_at IS NULL LIMIT 1`,
            [id],
        );
        return result.rows[0] || null;
    }

    /** Case-insensitive check for another (not trashed) stream with this name. */
    static async nameExists(name: string, excludeId?: number): Promise<boolean> {
        const result = await query(
            `SELECT 1 FROM ${tableName}
             WHERE LOWER(TRIM(name)) = LOWER(TRIM($1)) AND deleted_at IS NULL
             ${excludeId ? "AND id <> $2" : ""}
             LIMIT 1`,
            excludeId ? [name, excludeId] : [name],
        );
        return result.rows.length > 0;
    }

    /** Sections (and their students this session) that point at a stream. */
    static async usage(id: number, academicYearId?: number): Promise<StreamUsage> {
        const result = await query<StreamUsage>(`
            SELECT
                COUNT(*) FILTER (WHERE s.deleted_at IS NULL)::int AS sections,
                COALESCE(array_agg(s.name ORDER BY s.id) FILTER (WHERE s.deleted_at IS NULL), '{}') AS section_names,
                COUNT(*) FILTER (WHERE s.deleted_at IS NOT NULL)::int AS trashed_sections,
                (
                    SELECT COUNT(DISTINCT scr.student_id)::int
                    FROM student_class_relation scr
                    INNER JOIN class_section_relation csr ON csr.id = scr.class_section_id AND csr.deleted_at IS NULL
                    INNER JOIN section s2 ON s2.id = csr.section_id AND s2.deleted_at IS NULL
                    WHERE s2.stream_id = $1 AND scr.deleted_at IS NULL
                      AND ($2::int IS NULL OR csr.academic_year_id = $2::int)
                ) AS students
            FROM section s
            WHERE s.stream_id = $1
        `, [id, academicYearId ?? null]);
        return result.rows[0] ?? { sections: 0, section_names: [], trashed_sections: 0, students: 0 };
    }

    static async create(data: StreamPayload): Promise<Stream> {
        const result = await query<Stream>(
            `INSERT INTO ${tableName} (name, status, created_at, updated_at)
             VALUES ($1, $2, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
             RETURNING ${columns}`,
            [data.name, data.status ?? "active"],
        );
        return result.rows[0];
    }

    static async update(id: number, data: StreamUpdatePayload): Promise<Stream | null> {
        const result = await query<Stream>(
            `UPDATE ${tableName}
             SET name = COALESCE($2, name),
                 status = COALESCE($3, status),
                 updated_at = CURRENT_TIMESTAMP
             WHERE id = $1 AND deleted_at IS NULL
             RETURNING ${columns}`,
            [id, data.name ?? null, data.status ?? null],
        );
        return result.rows[0] || null;
    }

    static async delete(id: number): Promise<Stream | null> {
        const result = await query<Stream>(
            `UPDATE ${tableName}
             SET deleted_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
             WHERE id = $1 AND deleted_at IS NULL
             RETURNING ${columns}`,
            [id],
        );
        return result.rows[0] || null;
    }

    static async findTrashed(id: number): Promise<Stream | null> {
        const result = await query<Stream>(
            `SELECT ${columns} FROM ${tableName} WHERE id = $1 AND deleted_at IS NOT NULL LIMIT 1`,
            [id],
        );
        return result.rows[0] || null;
    }

    static async restore(id: number): Promise<Stream | null> {
        const result = await query<Stream>(
            `UPDATE ${tableName}
             SET deleted_at = NULL, updated_at = CURRENT_TIMESTAMP
             WHERE id = $1 AND deleted_at IS NOT NULL
             RETURNING ${columns}`,
            [id],
        );
        return result.rows[0] || null;
    }

    /** Permanently removes a stream that is already in the trash. */
    static async hardDelete(id: number): Promise<boolean> {
        const result = await query(
            `DELETE FROM ${tableName} WHERE id = $1 AND deleted_at IS NOT NULL`,
            [id],
        );
        return (result.rowCount ?? 0) > 0;
    }
}
