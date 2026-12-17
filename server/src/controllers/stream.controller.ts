import { Request, Response, NextFunction } from "express";
import { StreamModel, StreamStatusFilter } from "../models/stream.model.js";
import { catchAsync } from "../utils/catchAsync.js";
import { AppError } from "../utils/AppError.js";

const MAX_NAME_LENGTH = 50;
const allowedStatuses = ["active", "inactive"];
const allowedFilters: StreamStatusFilter[] = ["all", "active", "inactive", "trash"];

const cleanString = (value: unknown): string | undefined => {
    if (typeof value !== "string") return undefined;
    return value.trim() || undefined;
};

const readId = (value: unknown): number => {
    const id = Number(value);
    if (!Number.isInteger(id) || id <= 0) throw new AppError("Invalid stream ID.", 400);
    return id;
};

const readFilter = (value: unknown): StreamStatusFilter => {
    if (typeof value !== "string" || value.trim() === "") return "all";
    const filter = value.trim().toLowerCase() as StreamStatusFilter;
    if (!allowedFilters.includes(filter)) throw new AppError("Invalid stream status filter.", 400);
    return filter;
};

const readName = (value: unknown, required: boolean): string | undefined => {
    const name = cleanString(value)?.replace(/\s+/g, " ");
    if (!name) {
        if (required) throw new AppError("Stream name is required.", 400);
        return undefined;
    }
    if (name.length > MAX_NAME_LENGTH) {
        throw new AppError(`Stream name must be ${MAX_NAME_LENGTH} characters or fewer.`, 400);
    }
    return name;
};

const readStatus = (value: unknown): string | undefined => {
    const status = cleanString(value)?.toLowerCase();
    if (status && !allowedStatuses.includes(status)) throw new AppError("Status must be active or inactive.", 400);
    return status;
};

const academicYearOf = (req: Request): number | undefined => {
    const id = Number((req as Request & { user?: { academic_year_id?: number } }).user?.academic_year_id);
    return Number.isInteger(id) && id > 0 ? id : undefined;
};

const listNames = (names: string[]) => (names.length > 3 ? `${names.slice(0, 3).join(", ")} and ${names.length - 3} more` : names.join(", "));

export class StreamController {
    static getAll = catchAsync(async (req: Request, res: Response) => {
        const streams = await StreamModel.findAll(readFilter(req.query.status));
        res.status(200).json({ success: true, count: streams.length, data: streams });
    });

    /** Streams with the sections, classes and students that use them this session. */
    static overview = catchAsync(async (req: Request, res: Response, next: NextFunction) => {
        const academicYearId = academicYearOf(req);
        if (!academicYearId) return next(new AppError("Current academic session is missing. Please sign in again.", 400));
        const streams = await StreamModel.findOverview(readFilter(req.query.status), academicYearId);
        res.status(200).json({ success: true, count: streams.length, data: streams });
    });

    static getById = catchAsync(async (req: Request, res: Response, next: NextFunction) => {
        const stream = await StreamModel.findById(readId(req.params.id));
        if (!stream) return next(new AppError("Stream not found.", 404));
        res.status(200).json({ success: true, data: stream });
    });

    static create = catchAsync(async (req: Request, res: Response, next: NextFunction) => {
        const name = readName(req.body?.name, true)!;
        const status = readStatus(req.body?.status) ?? "active";

        if (await StreamModel.nameExists(name)) {
            return next(new AppError(`A stream named "${name}" already exists.`, 409));
        }

        const stream = await StreamModel.create({ name, status });
        res.status(201).json({ success: true, message: `Stream "${stream.name}" added.`, data: stream });
    });

    static update = catchAsync(async (req: Request, res: Response, next: NextFunction) => {
        const id = readId(req.body?.id ?? req.params.id);
        const name = readName(req.body?.name, false);
        const status = readStatus(req.body?.status);

        if (!name && !status) {
            return next(new AppError("Nothing to update: send a name or a status.", 400));
        }

        if (name && (await StreamModel.nameExists(name, id))) {
            return next(new AppError(`Another stream is already named "${name}".`, 409));
        }

        const stream = await StreamModel.update(id, { name, status });
        if (!stream) return next(new AppError("Stream not found.", 404));

        res.status(200).json({ success: true, message: `Stream "${stream.name}" updated.`, data: stream });
    });

    /** Moves a stream to the trash, unless sections still use it. */
    static delete = catchAsync(async (req: Request, res: Response, next: NextFunction) => {
        const id = readId(req.params.id);
        const stream = await StreamModel.findById(id);
        if (!stream) return next(new AppError("Stream not found.", 404));

        const usage = await StreamModel.usage(id);
        if (usage.sections > 0) {
            return next(new AppError(
                `"${stream.name}" is used by ${usage.sections} section${usage.sections === 1 ? "" : "s"} (${listNames(usage.section_names)}). Change their stream on the Sections page first, or mark this stream inactive instead.`,
                409,
            ));
        }

        await StreamModel.delete(id);
        res.status(200).json({ success: true, message: `Stream "${stream.name}" moved to trash.` });
    });

    static restore = catchAsync(async (req: Request, res: Response, next: NextFunction) => {
        const id = readId(req.params.id);
        const trashed = await StreamModel.findTrashed(id);
        if (!trashed) return next(new AppError("Stream not found in trash.", 404));

        if (await StreamModel.nameExists(trashed.name, id)) {
            return next(new AppError(
                `Another stream is already named "${trashed.name}". Rename or remove that one before restoring this.`,
                409,
            ));
        }

        const stream = await StreamModel.restore(id);
        res.status(200).json({ success: true, message: `Stream "${trashed.name}" restored.`, data: stream });
    });

    /** Permanently deletes a stream that is already in the trash. */
    static hardDelete = catchAsync(async (req: Request, res: Response, next: NextFunction) => {
        const id = readId(req.params.id);
        const trashed = await StreamModel.findTrashed(id);
        if (!trashed) return next(new AppError("Stream not found in trash. Move it to the trash first.", 404));

        const usage = await StreamModel.usage(id);
        if (usage.sections + usage.trashed_sections > 0) {
            return next(new AppError(
                `"${trashed.name}" is still linked to ${usage.sections + usage.trashed_sections} section(s), including trashed ones, so it cannot be deleted permanently.`,
                409,
            ));
        }

        try {
            await StreamModel.hardDelete(id);
        } catch (error) {
            const code = (error as { code?: string })?.code;
            if (code === "23503" || code === "23001") {
                return next(new AppError(`"${trashed.name}" is still linked to other records, so it cannot be deleted permanently.`, 409));
            }
            throw error;
        }

        res.status(200).json({ success: true, message: `Stream "${trashed.name}" deleted permanently.` });
    });
}
