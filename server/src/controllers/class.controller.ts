import type { NextFunction, Request, Response } from "express";

import {
  ClassModel,
  type ClassPayload,
  type ClassUpdatePayload,
  type SectionPayload,
  type SectionUpdatePayload,
} from "../models/classes.model.js";
import { AppError } from "../utils/AppError.js";
import { catchAsync } from "../utils/catchAsync.js";

type RequestWithUser = Request & {
  user?: {
    academic_year_id?: number | string;
  };
};

const getClassId = (value: string | string[] | undefined): number => {
  const rawValue = Array.isArray(value) ? value[0] : value;
  const id = Number(rawValue);

  if (!Number.isInteger(id) || id <= 0) {
    throw new AppError("Invalid class ID.", 400);
  }

  return id;
};

/** Reads the value already provided by your unchanged isAuthenticated middleware. */
const getAcademicYearId = (req: Request): number => {
  const academicYearId = Number(
    (req as RequestWithUser).user?.academic_year_id,
  );

  if (!Number.isInteger(academicYearId) || academicYearId <= 0) {
    throw new AppError(
      "Current academic session is missing or invalid.",
      400,
    );
  }

  return academicYearId;
};

const normalizeSections = (
  value: unknown,
): SectionPayload[] | undefined => {
  if (value === undefined || value === null) return undefined;

  const rows = Array.isArray(value) ? value : [value];

  return rows.map((row) => {
    if (!row || typeof row !== "object" || Array.isArray(row)) {
      throw new AppError("Each section must be a valid object.", 400);
    }

    const section = row as SectionPayload;

    if (section.id !== undefined) {
      const id = Number(section.id);

      if (!Number.isInteger(id) || id <= 0) {
        throw new AppError("Section ID must be a valid number.", 400);
      }

      const normalized: SectionPayload = { id };

      if (section.name !== undefined) {
        if (typeof section.name !== "string" || !section.name.trim()) {
          throw new AppError("Section name cannot be empty.", 400);
        }

        normalized.name = section.name.trim();
      }

      if (section.description !== undefined) {
        normalized.description = section.description === null
          ? null
          : String(section.description).trim();
      }

      if (section.display_order !== undefined) {
        normalized.display_order = getDisplayOrder(section.display_order);
      }

      return normalized;
    }

    if (typeof section.name !== "string" || !section.name.trim()) {
      throw new AppError("Each new section requires a name.", 400);
    }

    const displayOrder = section.display_order;
    if (
      displayOrder !== undefined &&
      displayOrder !== null &&
      (!Number.isInteger(Number(displayOrder)) || Number(displayOrder) < 0)
    ) {
      throw new AppError("Section display order must be a non-negative integer.", 400);
    }

    let streamId: number | null = null;
    if (section.stream_id !== undefined && section.stream_id !== null && String(section.stream_id).trim() !== "") {
      streamId = Number(section.stream_id);
      if (!Number.isInteger(streamId) || streamId <= 0) {
        throw new AppError("Stream must be a valid stream.", 400);
      }
    }

    return {
      name: section.name.trim(),
      stream_id: streamId,
      description: section.description ?? null,
      display_order:
        displayOrder === undefined || displayOrder === null || String(displayOrder).trim() === ""
          ? null
          : Number(displayOrder),
    };
  });
};

const getDisplayOrder = (value: unknown): number | null => {
  if (value === undefined || value === null || String(value).trim() === "") {
    return null;
  }

  const displayOrder = Number(value);

  if (!Number.isInteger(displayOrder) || displayOrder < 0) {
    throw new AppError("Display order must be a non-negative integer.", 400);
  }

  return displayOrder;
};

const normalizeSectionUpdate = (value: unknown): SectionUpdatePayload => {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new AppError("Section update data must be a valid object.", 400);
  }

  const body = value as Record<string, unknown>;
  const payload: SectionUpdatePayload = {};

  if (body.name !== undefined) {
    const name = String(body.name).trim();
    if (!name) throw new AppError("Section name cannot be empty.", 400);
    payload.name = name;
  }

  if (body.description !== undefined) {
    payload.description = body.description === null ? null : String(body.description).trim();
  }

  if (body.display_order !== undefined) {
    payload.display_order = getDisplayOrder(body.display_order);
  }

  if (Object.keys(payload).length === 0) {
    throw new AppError("At least one section field is required to update.", 400);
  }

  return payload;
};

/** Known database errors as clear 4xx messages; anything else is re-thrown. */
const friendlyDbError = (error: unknown): AppError | null => {
  const code = (error as { code?: string })?.code;
  const constraint = String((error as { constraint?: string })?.constraint ?? "");
  if (code === "23505") {
    return new AppError(
      constraint.includes("display_order")
        ? "Another class already uses this display order. Pick a different number or leave it empty."
        : "A record with these details already exists.",
      409,
    );
  }
  if (code === "23503" || code === "23001") {
    return new AppError(
      "This class still has sections, students, exams, grades or timetable entries linked to it in some session, so it cannot be deleted permanently.",
      409,
    );
  }
  return null;
};

const withFriendlyErrors = async <T>(work: () => Promise<T>): Promise<T> => {
  try {
    return await work();
  } catch (error) {
    throw friendlyDbError(error) ?? error;
  }
};

export class ClassController {
  /** Classes with sections, class teachers and counts for the current session. */
  static overview = catchAsync(async (req: Request, res: Response, next: NextFunction) => {
    const status = String(req.query.status ?? "all");

    if (!["all", "active", "inactive", "trash"].includes(status)) {
      return next(new AppError("Invalid class status filter.", 400));
    }

    const classes = await ClassModel.findOverview(status, getAcademicYearId(req));
    res.status(200).json({ success: true, data: classes });
  });

  /** Body: { ids: number[] } in the new order. */
  static reorder = catchAsync(async (req: Request, res: Response, next: NextFunction) => {
    const ids = Array.isArray(req.body?.ids) ? req.body.ids.map(Number) : [];

    if (ids.length === 0 || ids.some((id: number) => !Number.isInteger(id) || id <= 0)) {
      return next(new AppError("Send the class IDs in their new order.", 400));
    }
    if (new Set(ids).size !== ids.length) {
      return next(new AppError("Each class can appear only once.", 400));
    }

    await ClassModel.reorder(ids);
    res.status(200).json({ success: true, message: "Class order saved." });
  });

  static getAll = catchAsync(async (req: Request, res: Response, next: NextFunction) => {
    const status = String(req.query.status ?? "all");

    if (!["all", "active", "inactive", "trash"].includes(status)) {
      return next(new AppError("Invalid class status filter.", 400));
    }

    const classes = await ClassModel.findByStatus(status);

    res.status(200).json({
      success: true,
      message: "Classes fetched successfully.",
      data: classes,
    });
  });

  static getOne = catchAsync(async (req: Request, res: Response, next: NextFunction) => {
    const classData = await ClassModel.findByIdWithSections(
      getClassId(req.params.id),
      getAcademicYearId(req),
    );

    if (!classData) return next(new AppError("Class not found.", 404));

    res.status(200).json({ success: true, data: classData });
  });

  static create = catchAsync(async (req: Request, res: Response, next: NextFunction) => {
    const className = String(req.body.class_name ?? "").trim();
    const status = String(req.body.status ?? "active").trim();

    if (!className) return next(new AppError("Class name is required.", 400));
    if (className.length > 50) return next(new AppError("Class name must be 50 characters or fewer.", 400));
    if (status !== "active" && status !== "inactive") {
      return next(new AppError("Invalid class status.", 400));
    }
    if (await ClassModel.nameExists(className)) {
      return next(new AppError(`A class named "${className}" already exists.`, 409));
    }

    const sections = normalizeSections(req.body.sections);
    const payload: ClassPayload = {
      class_name: className,
      status: status as ClassPayload["status"],
      description: req.body.description === undefined ? null : String(req.body.description).trim() || null,
      // New classes go to the end of the list unless an order is given.
      display_order: getDisplayOrder(req.body.display_order) ?? (await ClassModel.nextDisplayOrder()),
    };

    if (sections !== undefined) payload.sections = sections;

    const classData = await withFriendlyErrors(() =>
      ClassModel.create(
        payload,
        sections?.length ? getAcademicYearId(req) : undefined,
      ),
    );

    res.status(201).json({
      success: true,
      message: "Class created successfully.",
      data: classData,
    });
  });

  static update = catchAsync(async (req: Request, res: Response, next: NextFunction) => {
    const id = getClassId(req.params.id);
    const payload: ClassUpdatePayload = {};

    if (req.body.class_name !== undefined) {
      const className = String(req.body.class_name).trim();
      if (!className) return next(new AppError("Class name cannot be empty.", 400));
      if (className.length > 50) return next(new AppError("Class name must be 50 characters or fewer.", 400));
      if (await ClassModel.nameExists(className, id)) {
        return next(new AppError(`A class named "${className}" already exists.`, 409));
      }
      payload.class_name = className;
    }

    if (req.body.status !== undefined) {
      const status = String(req.body.status).trim();
      if (status !== "active" && status !== "inactive") {
        return next(new AppError("Invalid class status.", 400));
      }
      payload.status = status as NonNullable<ClassUpdatePayload["status"]>;
    }

    if (req.body.description !== undefined) {
      payload.description = req.body.description === null ? null : String(req.body.description).trim();
    }

    if (req.body.display_order !== undefined) {
      payload.display_order = getDisplayOrder(req.body.display_order);
    }

    const sections = normalizeSections(req.body.sections);
    if (sections !== undefined) {
      const sectionIds = new Set<number>();

      for (const section of sections) {
        if (section.id === undefined) continue;

        if (sectionIds.has(section.id)) {
          return next(new AppError("A section can only be submitted once.", 400));
        }

        sectionIds.add(section.id);
      }

      payload.sections = sections;
    }

    if (Object.keys(payload).length === 0) {
      return next(new AppError("At least one field is required to update a class.", 400));
    }

    const classData = await withFriendlyErrors(() =>
      ClassModel.update(
        id,
        payload,
        sections !== undefined ? getAcademicYearId(req) : undefined,
      ),
    );

    if (!classData) return next(new AppError("Class not found.", 404));

    res.status(200).json({
      success: true,
      message: "Class updated successfully.",
      data: classData,
    });
  });

  static delete = catchAsync(async (req: Request, res: Response, next: NextFunction) => {
    const id = getClassId(req.params.id);
    const usage = await ClassModel.usage(id, getAcademicYearId(req));
    if (usage.students > 0) {
      return next(
        new AppError(
          `This class has ${usage.students} student${usage.students === 1 ? "" : "s"} in the current session. Move them to another class before deleting it.`,
          409,
        ),
      );
    }

    const classData = await ClassModel.delete(id);
    if (!classData) return next(new AppError("Class not found or already deleted.", 404));

    res.status(200).json({
      success: true,
      message: "Class moved to trash successfully.",
      data: classData,
    });
  });

  static restore = catchAsync(async (req: Request, res: Response, next: NextFunction) => {
    const classData = await ClassModel.restore(getClassId(req.params.id));
    if (!classData) return next(new AppError("Class not found in trash.", 404));

    res.status(200).json({
      success: true,
      message: "Class restored successfully.",
      data: classData,
    });
  });

  static hardDelete = catchAsync(async (req: Request, res: Response, next: NextFunction) => {
    const deleted = await withFriendlyErrors(() => ClassModel.hardDelete(getClassId(req.params.id)));
    if (!deleted) return next(new AppError("Class not found in trash. Move it to the trash first.", 404));

    res.status(200).json({
      success: true,
      message: "Class permanently deleted successfully.",
    });
  });

  /** Removes only the mapping, never the master section row. */
  static removeSection = catchAsync(async (
    req: Request,
    res: Response,
    next: NextFunction,
  ) => {
    const classId = getClassId(req.params.classId);
    const sectionId = getClassId(req.params.sectionId);
    const academicYearId = getAcademicYearId(req);

    // Removing a section that is in use would leave its students and subjects without a class.
    const usage = await ClassModel.usage(classId, academicYearId, sectionId);
    if (usage.students > 0 || usage.subjects > 0) {
      const parts = [
        usage.students ? `${usage.students} student${usage.students === 1 ? "" : "s"}` : "",
        usage.subjects ? `${usage.subjects} subject${usage.subjects === 1 ? "" : "s"}` : "",
      ].filter(Boolean);
      return next(
        new AppError(
          `This section has ${parts.join(" and ")} in the current session. Move or remove them before removing the section.`,
          409,
        ),
      );
    }

    const removed = await ClassModel.removeSection(classId, sectionId, academicYearId);

    if (!removed) {
      return next(
        new AppError(
          "This section is not assigned to the class in the current academic session.",
          404,
        ),
      );
    }

    res.status(200).json({
      success: true,
      message: "Section removed from class successfully.",
    });
  });

  /** Updates a section assigned to this class in the current academic year. */
  static updateSection = catchAsync(async (
    req: Request,
    res: Response,
    next: NextFunction,
  ) => {
    const section = await ClassModel.updateSection(
      getClassId(req.params.classId),
      getClassId(req.params.sectionId),
      getAcademicYearId(req),
      normalizeSectionUpdate(req.body),
    );

    if (!section) {
      return next(new AppError("Section not found for this class.", 404));
    }

    res.status(200).json({
      success: true,
      message: "Section updated successfully.",
      data: section,
    });
  });
}