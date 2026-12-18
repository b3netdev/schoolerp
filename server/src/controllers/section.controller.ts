import { NextFunction, Request, Response } from "express";

import { SectionModel, SectionStatusFilter } from "../models/section.model.js";
import { AppError } from "../utils/AppError.js";
import { catchAsync } from "../utils/catchAsync.js";

const STATUSES: SectionStatusFilter[] = ["all", "active", "inactive", "trash"];
const NAME_MAX = 30;
const DESCRIPTION_MAX = 255;
const ORDER_MAX = 9999;

const readFilter = (value: unknown): SectionStatusFilter => {
  const status = String(value ?? "all") as SectionStatusFilter;
  if (!STATUSES.includes(status)) throw new AppError("Invalid section status filter.", 400);
  return status;
};

const readId = (value: unknown): number => {
  const id = Number(value);
  if (!Number.isInteger(id) || id <= 0) throw new AppError("Invalid section ID.", 400);
  return id;
};

const academicYearOf = (req: Request): number | undefined => {
  const id = Number((req as Request & { user?: { academic_year_id?: number } }).user?.academic_year_id);
  return Number.isInteger(id) && id > 0 ? id : undefined;
};

/** Trimmed, single-spaced name. required: throw when missing. */
const readName = (value: unknown, required: boolean): string | undefined => {
  if (value === undefined && !required) return undefined;
  const name = String(value ?? "").trim().replace(/\s+/g, " ");
  if (!name) throw new AppError("Section name is required.", 400);
  if (name.length > NAME_MAX) throw new AppError(`Section name can be at most ${NAME_MAX} characters.`, 400);
  return name;
};

/** undefined = not sent; null = "no stream". */
const readStreamId = (value: unknown): number | null | undefined => {
  if (value === undefined) return undefined;
  if (value === null || value === "" || value === "none") return null;
  const id = Number(value);
  if (!Number.isInteger(id) || id <= 0) throw new AppError("Invalid stream.", 400);
  return id;
};

const readStatus = (value: unknown): "active" | "inactive" | undefined => {
  if (value === undefined || value === null || value === "") return undefined;
  if (value !== "active" && value !== "inactive") throw new AppError("Status must be active or inactive.", 400);
  return value;
};

/** undefined = not sent; null = clear. */
const readDescription = (value: unknown): string | null | undefined => {
  if (value === undefined) return undefined;
  const text = String(value ?? "").trim();
  if (text.length > DESCRIPTION_MAX) throw new AppError(`Description can be at most ${DESCRIPTION_MAX} characters.`, 400);
  return text || null;
};

/** undefined = not sent / empty (server picks the next number on create). */
const readOrder = (value: unknown): number | undefined => {
  if (value === undefined || value === null || String(value).trim() === "") return undefined;
  const order = Number(value);
  if (!Number.isInteger(order) || order < 1 || order > ORDER_MAX) {
    throw new AppError(`Display order must be a whole number from 1 to ${ORDER_MAX}.`, 400);
  }
  return order;
};

const listNames = (names: string[]) =>
  names.length > 4 ? `${names.slice(0, 4).join(", ")} and ${names.length - 4} more` : names.join(", ");

const describe = (s: { name: string; stream_name?: string | null; status: string; deleted_at?: Date | null }) =>
  `"${s.name}"${s.stream_name ? ` (${s.stream_name} stream)` : ""}`;

async function ensureNameFree(name: string, excludeId?: number) {
  const clash = await SectionModel.findByName(name, excludeId);
  if (!clash) return;
  if (clash.deleted_at) {
    throw new AppError(`Section ${describe(clash)} is in the trash. Restore it from the Trash tab instead of adding it again.`, 409);
  }
  throw new AppError(
    `Section ${describe(clash)} already exists${clash.status === "inactive" ? " (inactive)" : ""}. Use another name, or edit that section.`,
    409,
  );
}

async function ensureOrderFree(order: number, excludeId?: number) {
  const clash = await SectionModel.findByDisplayOrder(order, excludeId);
  if (!clash) return;
  throw new AppError(
    `Display order ${order} is already used by section ${describe(clash)}${clash.deleted_at ? " in the trash" : ""}. Pick another number, or leave it empty for the next free one.`,
    409,
  );
}

async function ensureStreamUsable(streamId: number, currentStreamId?: number | null) {
  const state = await SectionModel.streamIsActive(streamId);
  if (state === "missing") throw new AppError("The chosen stream no longer exists.", 400);
  // Keeping an existing (now inactive) stream is fine; choosing one newly is not.
  if (state === "inactive" && streamId !== currentStreamId) {
    throw new AppError("The chosen stream is inactive. Activate it on the Streams page first.", 400);
  }
}

export class SectionController {
  static findAll = catchAsync(async (req: Request, res: Response) => {
    const sections = await SectionModel.findByStatus(readFilter(req.query.status));
    res.status(200).json({ success: true, message: "Sections fetched successfully", data: sections });
  });

  /** Sections with where they are used: classes and students this session, all sessions, periods. */
  static overview = catchAsync(async (req: Request, res: Response, next: NextFunction) => {
    const academicYearId = academicYearOf(req);
    if (!academicYearId) return next(new AppError("Current academic session is missing. Please sign in again.", 400));
    const sections = await SectionModel.findOverview(readFilter(req.query.status), academicYearId);
    res.status(200).json({ success: true, count: sections.length, data: sections });
  });

  static findById = catchAsync(async (req: Request, res: Response, next: NextFunction) => {
    const section = await SectionModel.findById(readId(req.params.id));
    if (!section) return next(new AppError("Section not found.", 404));
    res.status(200).json({ success: true, message: "Section fetched successfully", data: section });
  });

  static create = catchAsync(async (req: Request, res: Response) => {
    const name = readName(req.body?.name, true)!;
    const streamId = readStreamId(req.body?.stream_id) ?? null;
    const status = readStatus(req.body?.status) ?? "active";
    const description = readDescription(req.body?.description) ?? null;
    const requestedOrder = readOrder(req.body?.display_order);

    await ensureNameFree(name);
    if (streamId) await ensureStreamUsable(streamId);
    if (requestedOrder) await ensureOrderFree(requestedOrder);
    const displayOrder = requestedOrder ?? (await SectionModel.nextDisplayOrder());

    const section = await SectionModel.create({ name, stream_id: streamId, status, description, display_order: displayOrder });
    res.status(201).json({
      success: true,
      message: `Section "${section.name}" added (display order ${section.display_order}).`,
      data: section,
    });
  });

  static update = catchAsync(async (req: Request, res: Response, next: NextFunction) => {
    const id = readId(req.body?.id);
    const current = await SectionModel.findById(id);
    if (!current) return next(new AppError("Section not found.", 404));

    const name = readName(req.body?.name, false);
    const streamId = readStreamId(req.body?.stream_id);
    const status = readStatus(req.body?.status);
    const description = readDescription(req.body?.description);
    const displayOrder = readOrder(req.body?.display_order);

    if (name !== undefined && name !== current.name) await ensureNameFree(name, id);
    if (streamId) await ensureStreamUsable(streamId, current.stream_id === null ? null : Number(current.stream_id));
    if (displayOrder !== undefined && displayOrder !== current.display_order) await ensureOrderFree(displayOrder, id);

    if (status === "inactive" && current.status !== "inactive") {
      const usage = await SectionModel.usage(id, academicYearOf(req));
      if (usage.sessionClasses.length) {
        return next(
          new AppError(
            `Section "${current.name}" is used by ${listNames(usage.sessionClasses)} this session. Remove it from those classes first (Classes page), or keep it active.`,
            409,
          ),
        );
      }
    }

    const section = await SectionModel.update(id, {
      name,
      stream_id: streamId,
      status,
      description,
      display_order: displayOrder,
    });
    if (!section) return next(new AppError("Section not found.", 404));

    res.status(200).json({ success: true, message: `Section "${section.name}" saved.`, data: section });
  });

  static delete = catchAsync(async (req: Request, res: Response, next: NextFunction) => {
    const id = readId(req.params.id);
    const current = await SectionModel.findById(id);
    if (!current) return next(new AppError("Section not found.", 404));

    // Past sessions still show this section on their classes, marks and attendance:
    // keep it while any class (in any session) or timetable period uses it.
    const usage = await SectionModel.usage(id, academicYearOf(req));
    if (usage.linkCount || usage.periodCount) {
      const where = usage.sessionClasses.length
        ? `${listNames(usage.sessionClasses)} this session`
        : `classes in ${listNames(usage.sessions)}`;
      return next(
        new AppError(
          `Section "${current.name}" can't be moved to the trash: it is used by ${where}${
            usage.periodCount ? ` and ${usage.periodCount} timetable period${usage.periodCount === 1 ? "" : "s"}` : ""
          }. Mark it inactive instead if it shouldn't be used for new classes.`,
          409,
        ),
      );
    }

    const section = await SectionModel.delete(id);
    if (!section) return next(new AppError("Section not found.", 404));
    res.status(200).json({ success: true, message: `Section "${section.name}" moved to the trash.`, data: section });
  });

  static restore = catchAsync(async (req: Request, res: Response, next: NextFunction) => {
    const id = readId(req.params.id);
    const trashed = await SectionModel.findById(id, true);
    if (!trashed || !trashed.deleted_at) return next(new AppError("Section not found in the trash.", 404));

    const clash = await SectionModel.findByName(trashed.name, id);
    if (clash && !clash.deleted_at) {
      return next(
        new AppError(
          `Can't restore "${trashed.name}": another section ${describe(clash)} now has that name. Rename that one first.`,
          409,
        ),
      );
    }

    const section = await SectionModel.restore(id);
    if (!section) return next(new AppError("Section not found in the trash.", 404));
    res.status(200).json({ success: true, message: `Section "${section.name}" restored.`, data: section });
  });

  static hardDelete = catchAsync(async (req: Request, res: Response, next: NextFunction) => {
    const id = readId(req.params.id);
    const section = await SectionModel.findById(id, true);
    if (!section) return next(new AppError("Section not found.", 404));
    if (!section.deleted_at) {
      return next(new AppError("Only sections in the trash can be deleted permanently. Move it to the trash first.", 400));
    }

    const refs = await SectionModel.anyReference(id);
    if (refs.links || refs.periods) {
      return next(
        new AppError(
          `Section "${section.name}" is still referenced by ${refs.links} class link${refs.links === 1 ? "" : "s"}${
            refs.periods ? ` and ${refs.periods} timetable period${refs.periods === 1 ? "" : "s"}` : ""
          } (including deleted ones), so it can't be deleted permanently. Keep it in the trash.`,
          409,
        ),
      );
    }

    try {
      const deleted = await SectionModel.hardDelete(id);
      if (!deleted) return next(new AppError("Only sections in the trash can be deleted permanently.", 400));
    } catch (error) {
      if ((error as { code?: string }).code === "23503") {
        return next(new AppError(`Section "${section.name}" is still used elsewhere, so it can't be deleted permanently.`, 409));
      }
      throw error;
    }

    res.status(200).json({ success: true, message: `Section "${section.name}" deleted permanently.`, data: { id } });
  });
}
