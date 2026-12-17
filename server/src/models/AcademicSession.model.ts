import db from "../db/query-builder.js";

export interface AcademicSession {
  id: number;
  name: string;
  start_date: Date;
  end_date: Date;
  default_session: boolean;
  status: 'active' | 'inactive';
  description?: string | null;
  created_at: Date;
  updated_at: Date;
  deleted_at?: Date | null;
}

export interface AcademicSessionPayload {
  name: string;
  start_date: Date;
  end_date: Date;
  default_session: boolean;
  status: 'active' | 'inactive';
  description?: string | null;
}

type AcademicSessionStatusFilter = "all" | "active" | "inactive" | "trash";

const tableName = "academic_session";

export class AcademicSessionModel {
    static async findAll(status: AcademicSessionStatusFilter = "all"): Promise<AcademicSession[]> {
        let queryText = `SELECT * FROM ${tableName}`;
        const queryParams: string[] = [];
        
        if (status === "trash") {
            queryText += ` WHERE deleted_at IS NOT NULL`;
        } else {
            queryText += ` WHERE deleted_at IS NULL`;
            
            if (status !== "all") {
                queryText += ` AND status = $1`;
                queryParams.push(status);
            }
        }
        
        queryText += ` ORDER BY id DESC`;
        
        const result = await db.query<AcademicSession>(queryText, queryParams);
        return result.rows;
    }

    static async findById(id: number): Promise<AcademicSession | null> {
        const result = await db.query<AcademicSession>(`SELECT * FROM ${tableName} WHERE id = $1 AND deleted_at IS NULL`, [id]);
        return result.rows[0] || null;
    }
    static async findTrashByID(id: number): Promise<AcademicSession | null> {
        const result = await db.query<AcademicSession>(`SELECT * FROM ${tableName} WHERE id = $1 AND deleted_at IS NOT NULL`, [id]);
        return result.rows[0] || null;
    }

    static async getDefaultSession(): Promise<AcademicSession | null> {
        const result = await db
        .table<AcademicSession>(tableName)
        .where("default_session", true)
        .whereNull("deleted_at")
        .get();
        return result[0] || null;
    }

    static async create(payload: AcademicSessionPayload): Promise<AcademicSession> {
        const result = await db.query<AcademicSession>(
            `INSERT INTO ${tableName} (name, start_date, end_date, status, description, default_session) VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
            [payload.name, payload.start_date, payload.end_date, payload.status, payload.description, payload.default_session]
        );
        return result.rows[0];
    }

    /** Columns an update may touch; anything else in the payload is ignored. */
    private static readonly UPDATABLE_FIELDS = [
        "name",
        "start_date",
        "end_date",
        "status",
        "description",
        "default_session",
    ] as const;

    static async update(id: number, payload: Partial<AcademicSessionPayload>): Promise<AcademicSession | null> {
        const entries = AcademicSessionModel.UPDATABLE_FIELDS
            .filter((field) => payload[field] !== undefined)
            .map((field) => [field, payload[field]] as const);

        if (entries.length === 0) {
            return this.findById(id);
        }

        const setString = entries.map(([field], index) => `${field} = $${index + 1}`).join(", ");
        const result = await db.query<AcademicSession>(
            `UPDATE ${tableName}
                SET ${setString}, updated_at = CURRENT_TIMESTAMP
              WHERE id = $${entries.length + 1} AND deleted_at IS NULL
              RETURNING *`,
            [...entries.map(([, value]) => value), id]
        );
        return result.rows[0] || null;
    }

    /** Makes this session the only default one, in a single statement. */
    static async makeDefault(id: number): Promise<AcademicSession | null> {
        await db.query(
            `UPDATE ${tableName}
                SET default_session = (id = $1), updated_at = CURRENT_TIMESTAMP
              WHERE deleted_at IS NULL
                AND (default_session = TRUE OR id = $1)`,
            [id]
        );
        return this.findById(id);
    }

    static async delete(id: number): Promise<void> {
        await db.query(
            `UPDATE ${tableName} SET deleted_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = $1 AND deleted_at IS NULL`,
            [id]
        );
    }

    static async alreadyExists(field: string, value: string, excludeId?: number): Promise<boolean> {
        let queryText = `
            SELECT 1
            FROM ${tableName}
            WHERE ${field} = $1
            AND deleted_at IS NULL
        `;
        const queryParams: (string | number)[] = [value];
        
        if (excludeId !== undefined) {
            queryText += ` AND id != $2`;
            queryParams.push(excludeId);
        }
        
        queryText += ` LIMIT 1`;
        
        const result = await db.query<AcademicSession>(queryText, queryParams);
        return result.rows.length > 0;
    }

    static async findByName(name: string): Promise<AcademicSession | null> {
        const result = await db.query<AcademicSession>(`SELECT * FROM ${tableName} WHERE name = $1 AND deleted_at IS NULL`, [name]);
        return result.rows[0] || null;
    }

    static async findDefaultSession(): Promise<AcademicSession | null> {
        const result = await db.query<AcademicSession>(`SELECT * FROM ${tableName} WHERE default_session = true AND deleted_at IS NULL`);
        return result.rows[0] || null;
    }

    static async hasActiveSession(excludeId?: number): Promise<boolean> {
        let queryText = `SELECT 1 FROM ${tableName} WHERE status = 'active' AND deleted_at IS NULL`;
        const queryParams: number[] = [];

        if (excludeId !== undefined) {
            queryText += ` AND id != $1`;
            queryParams.push(excludeId);
        }

        queryText += ` LIMIT 1`;

        const result = await db.query<AcademicSession>(queryText, queryParams);
        return result.rows.length > 0;
    }

    static async restore(id: number): Promise<AcademicSession | null> {
        
        const result = await db.query<AcademicSession>(
            `UPDATE ${tableName}
                SET deleted_at = NULL, default_session = FALSE, updated_at = CURRENT_TIMESTAMP
              WHERE id = $1 AND deleted_at IS NOT NULL
              RETURNING *`,
            [id]
        );
        return result.rows[0] || null;
    }

    /** Only removes sessions that are already in the trash. */
    static async permanentDelete(id: number): Promise<boolean> {
        const result = await db.query(
            `DELETE FROM ${tableName} WHERE id = $1 AND deleted_at IS NOT NULL`,
            [id]
        );
        return (result.rowCount ?? 0) > 0;
    }

    
}