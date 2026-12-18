import { query } from "../db/query.js";
import pool from "../config/database.js";
import { AppError } from "../utils/AppError.js";

/** One section of a class in an academic year, with live counts. */
export interface ClassOverviewSection {
  relation_id: number;
  id: number;
  name: string;
  stream: string | null;
  teacher_id: number | null;
  teacher_name: string | null;
  student_count: number;
  subject_count: number;
}

export interface ClassOverview extends Class {
  sections: ClassOverviewSection[];
}

/** What is linked to a class (or one of its sections) in an academic year. */
export interface ClassUsage {
  students: number;
  subjects: number;
}

export interface Class {
  id: number;
  class_name: string;
  status: "active" | "inactive";
  description: string | null;
  display_order: number | null;
  created_at: Date;
  updated_at: Date;
  deleted_at: Date | null;
}

export interface SectionPayload {
  /** Send id to attach an already-existing section. */
  id?: number;
  /** Required when creating a new section. */
  name?: string;
  /** Optional stream for a new section (e.g. Science for Class 11). */
  stream_id?: number | null;
  description?: string | null;
  display_order?: number | null;
}

export interface SectionUpdatePayload {
  name?: string;
  description?: string | null;
  display_order?: number | null;
}

export interface ClassPayload {
  class_name: string;
  status: "active" | "inactive";
  description?: string | null;
  display_order?: number | null;
  sections?: SectionPayload[];
}

export interface ClassUpdatePayload {
  class_name?: string;
  status?: "active" | "inactive";
  description?: string | null;
  display_order?: number | null;
  sections?: SectionPayload[];
}

export interface ClassSection {
  relation_id: number;
  id: number;
  name: string;
  description: string | null;
  display_order: number | null;
  teacher_id: number | null;
}

export interface ClassWithSections extends Class {
  sections: ClassSection[];
}

const tableName = "classes";

export class ClassModel {
  static async findAll(): Promise<Class[]> {
    const result = await query<Class>(`
      SELECT id, class_name, status, description, display_order,
             created_at, updated_at, deleted_at
      FROM ${tableName}
      WHERE deleted_at IS NULL
      ORDER BY display_order ASC NULLS LAST, id ASC
    `);

    return result.rows;
  }

  static async findByStatus(statusFilter: string): Promise<Class[]> {
    let whereClause = "WHERE deleted_at IS NULL";
    const values: string[] = [];

    if (statusFilter === "trash") {
      whereClause = "WHERE deleted_at IS NOT NULL";
    } else if (statusFilter === "active" || statusFilter === "inactive") {
      whereClause = "WHERE deleted_at IS NULL AND status = $1";
      values.push(statusFilter);
    }

    const result = await query<Class>(`
      SELECT id, class_name, status, description, display_order,
             created_at, updated_at, deleted_at
      FROM ${tableName}
      ${whereClause}
      ORDER BY display_order ASC NULLS LAST, id ASC
    `, values);

    return result.rows;
  }

  /**
   * Classes with their sections for one academic year, including class teacher,
   * student and subject counts — everything the Classes page needs in one query.
   */
  static async findOverview(
    statusFilter: string,
    academicYearId: number,
  ): Promise<ClassOverview[]> {
    let whereClause = "WHERE c.deleted_at IS NULL";
    const values: unknown[] = [academicYearId];

    if (statusFilter === "trash") {
      whereClause = "WHERE c.deleted_at IS NOT NULL";
    } else if (statusFilter === "active" || statusFilter === "inactive") {
      whereClause = "WHERE c.deleted_at IS NULL AND c.status = $2";
      values.push(statusFilter);
    }

    const result = await query<ClassOverview>(`
      SELECT
        c.id, c.class_name, c.status, c.description, c.display_order,
        c.created_at, c.updated_at, c.deleted_at,
        COALESCE(sec.sections, '[]'::json) AS sections
      FROM ${tableName} c
      LEFT JOIN LATERAL (
        SELECT json_agg(
          json_build_object(
            'relation_id', csr.id,
            'id', s.id,
            'name', s.name,
            'stream', st.name,
            'teacher_id', csr.teacher_id,
            'teacher_name', NULLIF(CONCAT_WS(' ', t.first_name, t.last_name), ''),
            'student_count', (
              SELECT COUNT(*)::int
              FROM student_class_relation scr
              INNER JOIN students stu ON stu.id = scr.student_id AND stu.deleted_at IS NULL
              WHERE scr.class_section_id = csr.id AND scr.deleted_at IS NULL
            ),
            'subject_count', (
              SELECT COUNT(*)::int
              FROM subjects sb
              WHERE sb.class_section_id = csr.id AND sb.deleted_at IS NULL
            )
          )
          ORDER BY s.display_order ASC NULLS LAST, s.id ASC
        ) AS sections
        FROM class_section_relation csr
        INNER JOIN section s ON s.id = csr.section_id AND s.deleted_at IS NULL
        LEFT JOIN stream st ON st.id = s.stream_id
        LEFT JOIN teachers t ON t.id = csr.teacher_id
        WHERE csr.class_id = c.id
          AND csr.academic_year_id = $1
          AND csr.deleted_at IS NULL
      ) sec ON TRUE
      ${whereClause}
      ORDER BY c.display_order ASC NULLS LAST, c.id ASC
    `, values);

    return result.rows;
  }

  /** Case-insensitive check for another (not trashed) class with this name. */
  static async nameExists(name: string, excludeId?: number): Promise<boolean> {
    const result = await query(`
      SELECT 1 FROM ${tableName}
      WHERE LOWER(TRIM(class_name)) = LOWER(TRIM($1))
        AND deleted_at IS NULL
        ${excludeId ? "AND id <> $2" : ""}
      LIMIT 1
    `, excludeId ? [name, excludeId] : [name]);

    return result.rows.length > 0;
  }

  static async nextDisplayOrder(): Promise<number> {
    const result = await query<{ next: number }>(
      `SELECT COALESCE(MAX(display_order), 0) + 1 AS next FROM ${tableName}`,
    );
    return Number(result.rows[0]?.next ?? 1);
  }

  /** Students and subjects linked to a class (optionally one section) in a year. */
  static async usage(
    classId: number,
    academicYearId: number,
    sectionId?: number,
  ): Promise<ClassUsage> {
    const values: unknown[] = [classId, academicYearId];
    let sectionFilter = "";
    if (sectionId !== undefined) {
      values.push(sectionId);
      sectionFilter = "AND csr.section_id = $3";
    }

    const result = await query<ClassUsage>(`
      SELECT
        (SELECT COUNT(*)::int
           FROM student_class_relation scr
           INNER JOIN class_section_relation csr ON csr.id = scr.class_section_id
           INNER JOIN students stu ON stu.id = scr.student_id AND stu.deleted_at IS NULL
          WHERE csr.class_id = $1 AND csr.academic_year_id = $2
            AND csr.deleted_at IS NULL AND scr.deleted_at IS NULL ${sectionFilter}) AS students,
        (SELECT COUNT(*)::int
           FROM subjects sb
           INNER JOIN class_section_relation csr ON csr.id = sb.class_section_id
          WHERE csr.class_id = $1 AND csr.academic_year_id = $2
            AND csr.deleted_at IS NULL AND sb.deleted_at IS NULL ${sectionFilter}) AS subjects
    `, values);

    return result.rows[0] ?? { students: 0, subjects: 0 };
  }

  /**
   * Sets display_order to the position in `orderedIds` (1, 2, 3...).
   * Runs in a transaction and clears the orders first, because display_order is unique.
   */
  static async reorder(orderedIds: number[]): Promise<void> {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(
        `UPDATE ${tableName} SET display_order = NULL WHERE id = ANY($1::int[])`,
        [orderedIds],
      );
      // Classes not in the list keep their order but must not collide with the new ones.
      await client.query(
        `UPDATE ${tableName} SET display_order = NULL
          WHERE display_order IS NOT NULL AND display_order <= $1`,
        [orderedIds.length],
      );
      await client.query(
        `UPDATE ${tableName} AS c
            SET display_order = v.position, updated_at = CURRENT_TIMESTAMP
           FROM UNNEST($1::int[]) WITH ORDINALITY AS v(id, position)
          WHERE c.id = v.id`,
        [orderedIds],
      );
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  static async findById(id: number): Promise<Class | null> {
    const result = await query<Class>(`
      SELECT id, class_name, status, description, display_order,
             created_at, updated_at, deleted_at
      FROM ${tableName}
      WHERE id = $1 AND deleted_at IS NULL
      LIMIT 1
    `, [id]);

    return result.rows[0] || null;
  }

  static async findByIdWithSections(
    id: number,
    academicYearId: number,
  ): Promise<ClassWithSections | null> {
    const classData = await this.findById(id);
    if (!classData) return null;

    const sectionResult = await query<ClassSection>(`
      SELECT
        csr.id AS relation_id,
        s.id,
        s.name,
        s.description,
        s.display_order,
        csr.teacher_id
      FROM class_section_relation csr
      INNER JOIN section s ON s.id = csr.section_id
      WHERE csr.class_id = $1
        AND csr.academic_year_id = $2
        AND csr.deleted_at IS NULL
        AND s.deleted_at IS NULL
      ORDER BY s.display_order ASC NULLS LAST, s.id ASC
    `, [id, academicYearId]);

    return {
      ...classData,
      sections: sectionResult.rows,
    };
  }

  static async create(
    data: ClassPayload,
    academicYearId?: number,
  ): Promise<ClassWithSections> {
    const classResult = await query<Class>(`
      INSERT INTO ${tableName}
        (class_name, status, description, display_order)
      VALUES ($1, $2, $3, $4)
      RETURNING id, class_name, status, description, display_order,
                created_at, updated_at, deleted_at
    `, [
      data.class_name.trim(),
      data.status,
      data.description ?? null,
      data.display_order ?? null,
    ]);

    const createdClass = classResult.rows[0];
    if (!createdClass) throw new Error("Class could not be created.");

    const sections = data.sections?.length
      ? await this.addSectionsToClass(
        createdClass.id,
        this.requireAcademicYearId(academicYearId),
        data.sections,
      )
      : [];

    return { ...createdClass, sections };
  }

  static async update(
    id: number,
    data: ClassUpdatePayload,
    academicYearId?: number,
  ): Promise<ClassWithSections | null> {
    const updates: string[] = [];
    const values: unknown[] = [];
    let parameterIndex = 1;

    if (data.class_name !== undefined) {
      updates.push(`class_name = $${parameterIndex++}`);
      values.push(data.class_name.trim());
    }

    if (data.status !== undefined) {
      updates.push(`status = $${parameterIndex++}`);
      values.push(data.status);
    }

    if (data.description !== undefined) {
      updates.push(`description = $${parameterIndex++}`);
      values.push(data.description);
    }

    if (data.display_order !== undefined) {
      updates.push(`display_order = $${parameterIndex++}`);
      values.push(data.display_order);
    }

    let updatedClass: Class | null;

    if (updates.length === 0) {
      updatedClass = await this.findById(id);
    } else {
      updates.push("updated_at = CURRENT_TIMESTAMP");
      values.push(id);

      const result = await query<Class>(`
        UPDATE ${tableName}
        SET ${updates.join(", ")}
        WHERE id = $${parameterIndex} AND deleted_at IS NULL
        RETURNING id, class_name, status, description, display_order,
                  created_at, updated_at, deleted_at
      `, values);

      updatedClass = result.rows[0] || null;
    }

    if (!updatedClass) return null;

    if (data.sections !== undefined) {
      const validAcademicYearId = this.requireAcademicYearId(academicYearId);

      await this.addSectionsToClass(
        id,
        validAcademicYearId,
        data.sections,
      );

      await this.updateExistingSectionsForClass(
        id,
        validAcademicYearId,
        data.sections,
      );

      // Return all active sections, not only the newly added ones.
      return this.findByIdWithSections(id, validAcademicYearId);
    }

    return { ...updatedClass, sections: [] };
  }

  static async delete(id: number): Promise<Class | null> {
    const result = await query<Class>(`
      UPDATE ${tableName}
      SET deleted_at = CURRENT_TIMESTAMP,
          updated_at = CURRENT_TIMESTAMP
      WHERE id = $1 AND deleted_at IS NULL
      RETURNING id, class_name, status, description, display_order,
                created_at, updated_at, deleted_at
    `, [id]);

    return result.rows[0] || null;
  }

  static async restore(id: number): Promise<Class | null> {
    const result = await query<Class>(`
      UPDATE ${tableName}
      SET deleted_at = NULL,
          updated_at = CURRENT_TIMESTAMP
      WHERE id = $1 AND deleted_at IS NOT NULL
      RETURNING id, class_name, status, description, display_order,
                created_at, updated_at, deleted_at
    `, [id]);

    return result.rows[0] || null;
  }

  static async hardDelete(id: number): Promise<boolean> {
    // Only classes already in the trash can be removed for good.
    const result = await query(
      `DELETE FROM ${tableName} WHERE id = $1 AND deleted_at IS NOT NULL`,
      [id],
    );

    return (result.rowCount ?? 0) > 0;
  }

  /** Removes the class-section mapping for the current academic year only. */
  static async removeSection(
    classId: number,
    sectionId: number,
    academicYearId: number,
  ): Promise<boolean> {
    const result = await query<{ id: number }>(`
      UPDATE class_section_relation
      SET deleted_at = CURRENT_TIMESTAMP,
          updated_at = CURRENT_TIMESTAMP
      WHERE class_id = $1
        AND section_id = $2
        AND academic_year_id = $3
        AND deleted_at IS NULL
      RETURNING id
    `, [classId, sectionId, academicYearId]);

    return Boolean(result.rows[0]);
  }

  /**
   * Updates an existing section only when it is assigned to this class in the
   * supplied academic year. The section master record is updated; therefore a
   * section shared by another class will show the new details there as well.
   */
  static async updateSection(
    classId: number,
    sectionId: number,
    academicYearId: number,
    data: SectionUpdatePayload,
  ): Promise<ClassSection | null> {
    const relationResult = await query<{ id: number }>(`
      SELECT id
      FROM class_section_relation
      WHERE class_id = $1
        AND section_id = $2
        AND academic_year_id = $3
        AND deleted_at IS NULL
      LIMIT 1
    `, [classId, sectionId, academicYearId]);

    if (!relationResult.rows[0]) return null;

    const updates: string[] = [];
    const values: unknown[] = [];
    let parameterIndex = 1;

    if (data.name !== undefined) {
      updates.push(`name = $${parameterIndex++}`);
      values.push(data.name.trim());
    }

    if (data.description !== undefined) {
      updates.push(`description = $${parameterIndex++}`);
      values.push(data.description);
    }

    if (data.display_order !== undefined) {
      updates.push(`display_order = $${parameterIndex++}`);
      values.push(data.display_order);
    }

    if (updates.length === 0) return null;

    updates.push("updated_at = CURRENT_TIMESTAMP");
    values.push(sectionId);

    const result = await query<Omit<ClassSection, "relation_id" | "teacher_id">>(`
      UPDATE section
      SET ${updates.join(", ")}
      WHERE id = $${parameterIndex}
        AND deleted_at IS NULL
      RETURNING id, name, description, display_order
    `, values);

    const section = result.rows[0];
    if (!section) return null;

    return {
      ...section,
      relation_id: relationResult.rows[0].id,
      teacher_id: null,
    };
  }

  private static async addSectionsToClass(
    classId: number,
    academicYearId: number,
    requestedSections: SectionPayload[],
  ): Promise<ClassSection[]> {
    const addedSections: ClassSection[] = [];
    const usedSectionIds = new Set<number>();

    for (const sectionData of requestedSections) {
      let sectionId = sectionData.id;

      if (sectionId !== undefined) {
        const sectionExists = await query<{ id: number }>(`
          SELECT id
          FROM section
          WHERE id = $1 AND deleted_at IS NULL
          LIMIT 1
        `, [sectionId]);

        if (!sectionExists.rows[0]) {
          throw new AppError(`Section with ID ${sectionId} was not found.`, 404);
        }
      } else {
        if (!sectionData.name?.trim()) {
          throw new AppError("Section name is required for a new section.", 400);
        }

        // Reuse an existing section with the same name instead of creating a duplicate.
        const existingSection = await query<{ id: number; name: string; stream_id: number | null; stream_name: string | null }>(`
          SELECT s.id, s.name, s.stream_id, st.name AS stream_name
          FROM section s
          LEFT JOIN stream st ON st.id = s.stream_id
          WHERE LOWER(TRIM(s.name)) = LOWER(TRIM($1)) AND s.deleted_at IS NULL
          ORDER BY s.id ASC
          LIMIT 1
        `, [sectionData.name]);

        const found = existingSection.rows[0];
        if (found) {
          const requestedStream = sectionData.stream_id ?? null;
          const foundStream = found.stream_id === null ? null : Number(found.stream_id);
          if (requestedStream !== null && requestedStream !== foundStream) {
            throw new AppError(
              `Section "${found.name}" already exists with ${found.stream_name ? `the ${found.stream_name} stream` : "no stream"}. Use a different name or change its stream on the Sections page.`,
              409,
            );
          }
          sectionId = Number(found.id);
        } else {
          if (sectionData.stream_id) {
            const streamExists = await query<{ id: number }>(
              "SELECT id FROM stream WHERE id = $1 AND deleted_at IS NULL LIMIT 1",
              [sectionData.stream_id],
            );
            if (!streamExists.rows[0]) {
              throw new AppError("The selected stream was not found.", 404);
            }
          }

          const newSection = await query<{ id: number }>(`
            INSERT INTO section (name, stream_id, description, status, display_order)
            VALUES ($1, $2, $3, 'active', (SELECT COALESCE(MAX(display_order), 0) + 1 FROM section))
            RETURNING id
          `, [
            sectionData.name.trim(),
            sectionData.stream_id ?? null,
            sectionData.description ?? null,
          ]);

          sectionId = Number(newSection.rows[0]?.id);
        }
      }

      if (!sectionId || usedSectionIds.has(sectionId)) continue;
      usedSectionIds.add(sectionId);

      const existingRelation = await query<{ id: number }>(`
        SELECT id
        FROM class_section_relation
        WHERE class_id = $1
          AND section_id = $2
          AND academic_year_id = $3
          AND deleted_at IS NULL
        LIMIT 1
      `, [classId, sectionId, academicYearId]);

      // Existing sections sent back from Edit Class must not create duplicates.
      if (existingRelation.rows[0]) continue;

      const relationResult = await query<{ relation_id: number }>(`
        INSERT INTO class_section_relation
          (class_id, section_id, teacher_id, academic_year_id)
        VALUES ($1, $2, NULL, $3)
        RETURNING id AS relation_id
      `, [classId, sectionId, academicYearId]);

      const relation = relationResult.rows[0];
      if (!relation) throw new Error("Class section relation could not be created.");

      const sectionResult = await query<Omit<ClassSection, "relation_id" | "teacher_id">>(`
        SELECT id, name, description, display_order
        FROM section
        WHERE id = $1
      `, [sectionId]);

      const section = sectionResult.rows[0];
      if (section) {
        addedSections.push({
          ...section,
          relation_id: relation.relation_id,
          teacher_id: null,
        });
      }
    }

    return addedSections;
  }

  /** Applies changed details for section rows already connected to this class. */
  private static async updateExistingSectionsForClass(
    classId: number,
    academicYearId: number,
    requestedSections: SectionPayload[],
  ): Promise<void> {
    for (const sectionData of requestedSections) {
      if (sectionData.id === undefined) continue;

      const updateData: SectionUpdatePayload = {};

      if (sectionData.name !== undefined) {
        updateData.name = sectionData.name;
      }

      if (sectionData.description !== undefined) {
        updateData.description = sectionData.description;
      }

      if (sectionData.display_order !== undefined) {
        updateData.display_order = sectionData.display_order;
      }

      if (Object.keys(updateData).length === 0) continue;

      const updatedSection = await this.updateSection(
        classId,
        sectionData.id,
        academicYearId,
        updateData,
      );

      if (!updatedSection) {
        throw new AppError("Unable to update the selected section.", 400);
      }
    }
  }

  private static requireAcademicYearId(academicYearId?: number): number {
    if (!Number.isInteger(academicYearId) || !academicYearId || academicYearId <= 0) {
      throw new AppError("Valid academic year is required when adding sections.", 400);
    }

    return academicYearId;
  }
}