import { query } from "../db/query.js";

export type SubjectTypeStatus = "all" | "active" | "trash";

export interface SubjectType {
  id: number;
  title: string;
  created_at: Date;
  updated_at: Date;
  deleted_at: Date | null;
  /** Subjects (not in trash) using this type, across all sessions. */
  subject_count?: number;
  /** Subjects using this type in the current session. */
  session_subject_count?: number;
  /** Class names in the current session that have a subject of this type. */
  classes?: string[];
}

const RETURNING = `id, title, created_at, updated_at, deleted_at`;

export class SubjectTypeModel {
  static async getAll(
    status: SubjectTypeStatus = "active",
    academicYearId?: number | null,
  ): Promise<SubjectType[]> {
    let whereClause = "";
    if (status === "active") whereClause = "WHERE st.deleted_at IS NULL";
    if (status === "trash") whereClause = "WHERE st.deleted_at IS NOT NULL";

    const result = await query<SubjectType>(
      `
        SELECT
          st.id, st.title, st.created_at, st.updated_at, st.deleted_at,
          COUNT(s.id)::int AS subject_count,
          COUNT(s.id) FILTER (WHERE csr.academic_year_id = $1)::int AS session_subject_count,
          COALESCE(
            ARRAY_AGG(DISTINCT c.class_name) FILTER (WHERE csr.academic_year_id = $1 AND c.class_name IS NOT NULL),
            '{}'
          ) AS classes
        FROM public.subject_type st
        LEFT JOIN public.subjects s
          ON s.subject_type_id = st.id AND s.deleted_at IS NULL
        LEFT JOIN public.class_section_relation csr
          ON csr.id = s.class_section_id
        LEFT JOIN public.classes c
          ON c.id = csr.class_id
        ${whereClause}
        GROUP BY st.id
        ORDER BY st.title ASC
      `,
      [academicYearId ?? null],
    );

    return result.rows;
  }

  static async getById(id: number): Promise<SubjectType | null> {
    const result = await query<SubjectType>(
      `SELECT ${RETURNING} FROM public.subject_type WHERE id = $1 LIMIT 1`,
      [id],
    );
    return result.rows[0] || null;
  }

  /** Another type with the same title (case-insensitive), trashed or not. */
  static async findByTitle(
    title: string,
    excludeId?: number,
  ): Promise<SubjectType | null> {
    const result = await query<SubjectType>(
      `
        SELECT ${RETURNING}
        FROM public.subject_type
        WHERE LOWER(TRIM(title)) = LOWER($1)
          AND ($2::int IS NULL OR id <> $2)
        ORDER BY deleted_at NULLS FIRST
        LIMIT 1
      `,
      [title, excludeId ?? null],
    );
    return result.rows[0] || null;
  }

  /** Subjects linked to this type: live ones and ones in the subjects trash. */
  static async usage(id: number): Promise<{ subjects: number; trashed_subjects: number }> {
    const result = await query<{ subjects: number; trashed_subjects: number }>(
      `
        SELECT
          COUNT(*) FILTER (WHERE deleted_at IS NULL)::int AS subjects,
          COUNT(*) FILTER (WHERE deleted_at IS NOT NULL)::int AS trashed_subjects
        FROM public.subjects
        WHERE subject_type_id = $1
      `,
      [id],
    );
    return result.rows[0] ?? { subjects: 0, trashed_subjects: 0 };
  }

  static async create(title: string): Promise<SubjectType> {
    const result = await query<SubjectType>(
      `INSERT INTO public.subject_type (title) VALUES ($1) RETURNING ${RETURNING}`,
      [title],
    );
    return result.rows[0];
  }

  static async update(id: number, title: string): Promise<SubjectType | null> {
    const result = await query<SubjectType>(
      `
        UPDATE public.subject_type
        SET title = $1, updated_at = CURRENT_TIMESTAMP
        WHERE id = $2 AND deleted_at IS NULL
        RETURNING ${RETURNING}
      `,
      [title, id],
    );
    return result.rows[0] || null;
  }

  static async softDelete(id: number): Promise<SubjectType | null> {
    const result = await query<SubjectType>(
      `
        UPDATE public.subject_type
        SET deleted_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
        WHERE id = $1 AND deleted_at IS NULL
        RETURNING ${RETURNING}
      `,
      [id],
    );
    return result.rows[0] || null;
  }

  static async restore(id: number): Promise<SubjectType | null> {
    const result = await query<SubjectType>(
      `
        UPDATE public.subject_type
        SET deleted_at = NULL, updated_at = CURRENT_TIMESTAMP
        WHERE id = $1 AND deleted_at IS NOT NULL
        RETURNING ${RETURNING}
      `,
      [id],
    );
    return result.rows[0] || null;
  }

  static async hardDelete(id: number): Promise<SubjectType | null> {
    const result = await query<SubjectType>(
      `
        DELETE FROM public.subject_type
        WHERE id = $1 AND deleted_at IS NOT NULL
        RETURNING ${RETURNING}
      `,
      [id],
    );
    return result.rows[0] || null;
  }
}
