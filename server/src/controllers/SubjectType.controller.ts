import { NextFunction, Request, Response } from "express";

import { SubjectTypeModel, SubjectTypeStatus } from "../models/SubjectType.model.js";
import { AppError } from "../utils/AppError.js";
import { catchAsync } from "../utils/catchAsync.js";

const getId = (value: string | string[] | undefined): number | null => {
  if (typeof value !== "string" || !value.trim()) return null;
  const id = Number(value);
  return Number.isInteger(id) && id > 0 ? id : null;
};

const cleanTitle = (title: unknown): string | null => {
  if (typeof title !== "string") return null;
  const value = title.trim().replace(/\s+/g, " ");
  if (!value || value.length > 100) return null;
  return value;
};

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

const sessionId = (req: Request): number | null => {
  const id = Number((req as Request & { user?: { academic_year_id?: number } }).user?.academic_year_id);
  return Number.isInteger(id) && id > 0 ? id : null;
};

/** Throws 409 when another subject type already uses this title. */
const ensureTitleFree = async (title: string, excludeId?: number) => {
  const other = await SubjectTypeModel.findByTitle(title, excludeId);
  if (!other) return;
  throw new AppError(
    other.deleted_at
      ? `"${other.title}" already exists in the trash. Restore it instead of adding it again.`
      : `A subject type named "${other.title}" already exists.`,
    409,
  );
};

export class SubjectTypeController {
  static getSubjectTypes = catchAsync(async (req: Request, res: Response, next: NextFunction) => {
    const status = String(req.query.status || "active") as SubjectTypeStatus;
    if (!["all", "active", "trash"].includes(status)) {
      return next(new AppError("Invalid status value", 400));
    }

    const subjectTypes = await SubjectTypeModel.getAll(status, sessionId(req));
    res.status(200).json({ success: true, message: "Subject types fetched successfully", data: subjectTypes });
  });

  static getSubjectType = catchAsync(async (req: Request, res: Response, next: NextFunction) => {
    const id = getId(req.params.id);
    if (!id) return next(new AppError("Invalid subject type ID", 400));

    const subjectType = await SubjectTypeModel.getById(id);
    if (!subjectType) return next(new AppError("Subject type not found", 404));

    res.status(200).json({ success: true, message: "Subject type fetched successfully", data: subjectType });
  });

  static addSubjectType = catchAsync(async (req: Request, res: Response, next: NextFunction) => {
    const title = cleanTitle(req.body.title);
    if (!title) return next(new AppError("Title is required and must be within 100 characters", 400));

    await ensureTitleFree(title);
    const subjectType = await SubjectTypeModel.create(title);

    res.status(201).json({ success: true, message: `Subject type "${title}" added`, data: subjectType });
  });

  static updateSubjectType = catchAsync(async (req: Request, res: Response, next: NextFunction) => {
    const id = getId(req.params.id);
    if (!id) return next(new AppError("Invalid subject type ID", 400));

    const title = cleanTitle(req.body.title);
    if (!title) return next(new AppError("Title is required and must be within 100 characters", 400));

    await ensureTitleFree(title, id);
    const subjectType = await SubjectTypeModel.update(id, title);
    if (!subjectType) return next(new AppError("Active subject type not found", 404));

    res.status(200).json({ success: true, message: "Subject type updated", data: subjectType });
  });

  static deleteSubjectType = catchAsync(async (req: Request, res: Response, next: NextFunction) => {
    const id = getId(req.params.id);
    if (!id) return next(new AppError("Invalid subject type ID", 400));

    const { subjects } = await SubjectTypeModel.usage(id);
    if (subjects > 0) {
      return next(
        new AppError(
          `${plural(subjects, "subject")} still use this type. Give them another type on the Subjects page first.`,
          409,
        ),
      );
    }

    const subjectType = await SubjectTypeModel.softDelete(id);
    if (!subjectType) return next(new AppError("Active subject type not found", 404));

    res.status(200).json({ success: true, message: `"${subjectType.title}" moved to trash`, data: subjectType });
  });

  static restoreSubjectType = catchAsync(async (req: Request, res: Response, next: NextFunction) => {
    const id = getId(req.params.id);
    if (!id) return next(new AppError("Invalid subject type ID", 400));

    const existing = await SubjectTypeModel.getById(id);
    if (!existing || !existing.deleted_at) return next(new AppError("Trashed subject type not found", 404));

    const other = await SubjectTypeModel.findByTitle(existing.title, id);
    if (other && !other.deleted_at) {
      return next(
        new AppError(`An active subject type named "${other.title}" already exists. Rename that one first.`, 409),
      );
    }

    const subjectType = await SubjectTypeModel.restore(id);
    if (!subjectType) return next(new AppError("Trashed subject type not found", 404));

    res.status(200).json({ success: true, message: `"${subjectType.title}" restored`, data: subjectType });
  });

  static hardDeleteSubjectType = catchAsync(async (req: Request, res: Response, next: NextFunction) => {
    const id = getId(req.params.id);
    if (!id) return next(new AppError("Invalid subject type ID", 400));

    const { subjects, trashed_subjects } = await SubjectTypeModel.usage(id);
    if (subjects + trashed_subjects > 0) {
      return next(
        new AppError(
          `Can't delete permanently: ${plural(subjects + trashed_subjects, "subject")}${
            trashed_subjects ? ` (${trashed_subjects} in the subjects trash)` : ""
          } still point to this type.`,
          409,
        ),
      );
    }

    try {
      const subjectType = await SubjectTypeModel.hardDelete(id);
      if (!subjectType) return next(new AppError("Trashed subject type not found", 404));
      res.status(200).json({ success: true, message: `"${subjectType.title}" permanently deleted`, data: subjectType });
    } catch (error) {
      if ((error as { code?: string }).code === "23503") {
        return next(new AppError("Can't delete permanently: some subjects still use this type.", 409));
      }
      throw error;
    }
  });
}
