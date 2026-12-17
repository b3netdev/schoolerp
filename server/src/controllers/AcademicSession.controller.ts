import { Request, Response, NextFunction } from "express";
import { catchAsync } from "../utils/catchAsync.js";
import { AppError } from "../utils/AppError.js";
import {
    AcademicSessionModel,
    type AcademicSessionPayload,
} from "../models/AcademicSession.model.js";

type AcademicSessionStatusFilter = "all" | "active" | "inactive" | "trash";

const STATUSES = ["active", "inactive"] as const;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const NAME_MAX_LENGTH = 100;
const DESCRIPTION_MAX_LENGTH = 1000;

type PostgresError = { code?: string; constraint?: string };

const parseId = (value: unknown): number | null => {
    const id = Number(value);
    return Number.isInteger(id) && id > 0 ? id : null;
};

const toBoolean = (value: unknown): boolean | undefined => {
    if (value === undefined || value === null || value === "") return undefined;
    return value === true || value === "true" || value === 1 || value === "1";
};

const isValidDate = (value: string): boolean => {
    if (!DATE_PATTERN.test(value)) return false;
    const [year, month, day] = value.split("-").map(Number);
    const date = new Date(Date.UTC(year, month - 1, day));
    return (
        date.getUTCFullYear() === year &&
        date.getUTCMonth() === month - 1 &&
        date.getUTCDate() === day
    );
};

/** "YYYY-MM-DD" from either a date string or a Date the pg driver built. */
const toDateString = (value: unknown): string => {
    if (value instanceof Date) {
        const pad = (n: number) => String(n).padStart(2, "0");
        return `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}`;
    }
    return String(value ?? "").slice(0, 10);
};

/**
 * Reads and validates the fields of a create/update request.
 * On update (`partial`), missing fields are left out instead of being required.
 */
const readPayload = (
    body: Record<string, unknown>,
    partial: boolean,
): { data: Partial<AcademicSessionPayload>; error?: string } => {
    const data: Partial<AcademicSessionPayload> = {};

    if (body.name !== undefined || !partial) {
        const name = typeof body.name === "string" ? body.name.trim() : "";
        if (!name) return { data, error: "Session name is required" };
        if (name.length > NAME_MAX_LENGTH) {
            return { data, error: `Session name must be ${NAME_MAX_LENGTH} characters or fewer` };
        }
        data.name = name;
    }

    for (const key of ["start_date", "end_date"] as const) {
        if (body[key] === undefined && partial) continue;
        const value = typeof body[key] === "string" ? (body[key] as string).trim() : "";
        const label = key === "start_date" ? "Start date" : "End date";
        if (!value) return { data, error: `${label} is required` };
        if (!isValidDate(value)) return { data, error: `${label} must be a valid date (YYYY-MM-DD)` };
        data[key] = value as unknown as Date;
    }

    if (body.status !== undefined && body.status !== "") {
        const status = String(body.status).trim().toLowerCase();
        if (!STATUSES.includes(status as (typeof STATUSES)[number])) {
            return { data, error: "Status must be active or inactive" };
        }
        data.status = status as AcademicSessionPayload["status"];
    } else if (!partial) {
        data.status = "active";
    }

    if (body.description !== undefined) {
        const description = String(body.description ?? "").trim();
        if (description.length > DESCRIPTION_MAX_LENGTH) {
            return { data, error: `Description must be ${DESCRIPTION_MAX_LENGTH} characters or fewer` };
        }
        data.description = description || null;
    }

    const defaultSession = toBoolean(body.default_session);
    if (defaultSession !== undefined) data.default_session = defaultSession;

    return { data };
};

const checkDateOrder = (start: string, end: string): string | null =>
    end > start ? null : "End date must be after the start date";

/** Turns known database errors into clear 4xx messages. */
const toFriendlyError = (error: unknown): AppError | null => {
    const pgError = error as PostgresError;
    if (pgError?.code === "23505") {
        return new AppError(
            "An academic session with this name already exists (check the Trash too).",
            409,
        );
    }
    if (pgError?.code === "23514") {
        return new AppError("End date must be after the start date", 400);
    }
    // 23503 = foreign key violation, 23001 = ON DELETE RESTRICT violation.
    if (pgError?.code === "23503" || pgError?.code === "23001") {
        return new AppError(
            "This session still has classes, students, exams or other records linked to it, so it cannot be permanently deleted.",
            409,
        );
    }
    return null;
};

const runSafely = async <T>(next: NextFunction, work: () => Promise<T>): Promise<T | undefined> => {
    try {
        return await work();
    } catch (error) {
        const friendly = toFriendlyError(error);
        if (friendly) {
            next(friendly);
            return undefined;
        }
        throw error;
    }
};

export class AcademicSessionController {
    static findAll = catchAsync(async (req: Request, res: Response, next: NextFunction) => {
        const statusParam = req.query.status;

        let status: AcademicSessionStatusFilter = "all";

        if (typeof statusParam === "string" && statusParam.trim() !== "") {
            const normalizedStatus = statusParam.trim().toLowerCase();

            const allowedStatuses: AcademicSessionStatusFilter[] = [
                "all",
                "active",
                "inactive",
                "trash",
            ];

            if (!allowedStatuses.includes(normalizedStatus as AcademicSessionStatusFilter)) {
                return next(new AppError("Invalid academic session status filter", 400));
            }

            status = normalizedStatus as AcademicSessionStatusFilter;
        }

        const sessions = await AcademicSessionModel.findAll(status);
        res.status(200).json({
            success: true,
            status: "success",
            data: sessions,
        });
    });

    static findById = catchAsync(async (req: Request, res: Response, next: NextFunction) => {
        const id = parseId(req.params.id);
        if (!id) return next(new AppError("Invalid academic session ID", 400));

        const session = await AcademicSessionModel.findById(id);
        if (!session) {
            return next(new AppError("Academic session not found", 404));
        }
        res.status(200).json({
            success: true,
            status: "success",
            data: session,
        });
    });

    static create = catchAsync(async (req: Request, res: Response, next: NextFunction) => {
        const { data, error } = readPayload(req.body ?? {}, false);
        if (error) return next(new AppError(error, 400));

        const dateError = checkDateOrder(String(data.start_date), String(data.end_date));
        if (dateError) return next(new AppError(dateError, 400));

        const makeDefault = data.default_session === true;
        if (makeDefault && data.status !== "active") {
            return next(new AppError("The default session must be active", 400));
        }

        const session = await runSafely(next, async () => {
            // Insert as non-default, then switch the default in one statement so
            // there is never more than one default session.
            const created = await AcademicSessionModel.create({
                ...(data as AcademicSessionPayload),
                default_session: false,
            });
            return makeDefault ? AcademicSessionModel.makeDefault(created.id) : created;
        });
        if (!session) return;

        res.status(201).json({
            success: true,
            status: "success",
            message: "Academic session created successfully",
            data: session,
        });
    });

    static update = catchAsync(async (req: Request, res: Response, next: NextFunction) => {
        const id = parseId(req.params.id);
        if (!id) return next(new AppError("Invalid academic session ID", 400));

        const existing = await AcademicSessionModel.findById(id);
        if (!existing) return next(new AppError("Academic session not found", 404));

        const { data, error } = readPayload(req.body ?? {}, true);
        if (error) return next(new AppError(error, 400));

        const start = data.start_date ? String(data.start_date) : toDateString(existing.start_date);
        const end = data.end_date ? String(data.end_date) : toDateString(existing.end_date);
        const dateError = checkDateOrder(start, end);
        if (dateError) return next(new AppError(dateError, 400));

        const nextStatus = data.status ?? existing.status;
        const wantsDefault = data.default_session ?? existing.default_session;

        if (existing.default_session && data.default_session === false) {
            return next(
                new AppError(
                    "There must always be a default session. Make another session the default instead.",
                    400,
                ),
            );
        }
        if (wantsDefault && nextStatus !== "active") {
            return next(new AppError("The default session must be active", 400));
        }

        const becomesDefault = data.default_session === true && !existing.default_session;
        // The default flag is switched separately so only one session ever has it.
        delete data.default_session;

        const session = await runSafely(next, async () => {
            const updated = await AcademicSessionModel.update(id, data);
            return becomesDefault ? AcademicSessionModel.makeDefault(id) : updated;
        });
        if (session === undefined) return;
        if (!session) return next(new AppError("Academic session not found", 404));

        res.status(200).json({
            success: true,
            status: "success",
            message: "Academic session updated successfully",
            data: session,
        });
    });

    static setDefault = catchAsync(async (req: Request, res: Response, next: NextFunction) => {
        const id = parseId(req.params.id);
        if (!id) return next(new AppError("Invalid academic session ID", 400));

        const existing = await AcademicSessionModel.findById(id);
        if (!existing) return next(new AppError("Academic session not found", 404));
        if (existing.status !== "active") {
            return next(new AppError("Activate this session before making it the default", 400));
        }

        const session = await AcademicSessionModel.makeDefault(id);
        res.status(200).json({
            success: true,
            status: "success",
            message: `"${existing.name}" is now the default session`,
            data: session,
        });
    });

    static delete = catchAsync(async (req: Request, res: Response, next: NextFunction) => {
        const id = parseId(req.params.id);
        if (!id) return next(new AppError("Invalid academic session ID", 400));

        const session = await AcademicSessionModel.findById(id);
        if (!session) {
            return next(new AppError("Academic session not found", 404));
        }
        if (session.default_session) {
            return next(
                new AppError(
                    "The default session cannot be deleted. Make another session the default first.",
                    400,
                ),
            );
        }
        if (session.status === "active") {
            return next(
                new AppError(
                    "Cannot delete an active academic session. Please deactivate it first.",
                    400,
                ),
            );
        }

        await AcademicSessionModel.delete(id);
        res.status(200).json({
            success: true,
            status: "success",
            message: "Academic session moved to trash",
            data: null,
        });
    });

    static restore = catchAsync(async (req: Request, res: Response, next: NextFunction) => {
        const id = parseId(req.params.id);
        if (!id) return next(new AppError("Invalid academic session ID", 400));

        const trashedSession = await AcademicSessionModel.findTrashByID(id);
        if (!trashedSession) {
            return next(new AppError("Academic session not found in trash", 404));
        }

        // Restored sessions never come back as the default (the model clears the flag).
        const session = await AcademicSessionModel.restore(id);
        if (!session) {
            return next(new AppError("Failed to restore academic session", 500));
        }

        res.status(200).json({
            success: true,
            status: "success",
            message: "Academic session restored",
            data: session,
        });
    });

    static permanentDelete = catchAsync(async (req: Request, res: Response, next: NextFunction) => {
        const id = parseId(req.params.id);
        if (!id) return next(new AppError("Invalid academic session ID", 400));

        const deleted = await runSafely(next, () => AcademicSessionModel.permanentDelete(id));
        if (deleted === undefined) return;
        if (!deleted) {
            return next(
                new AppError("Academic session not found in trash. Move it to the trash first.", 404),
            );
        }

        res.status(200).json({
            success: true,
            status: "success",
            message: "Academic session permanently deleted",
            data: null,
        });
    });
}
