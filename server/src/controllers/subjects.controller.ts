import {
  Request,
  Response,
  NextFunction,
} from "express";

import {
  SubjectModel,
  SubjectPayload,
  SubjectUpdatePayload,
  normalizeSubjectListQuery,
} from "../models/subjects.model.js";

import { AppError } from "../utils/AppError.js";
import { catchAsync } from "../utils/catchAsync.js";

const MAX_NAME_LENGTH = 100;
const MAX_DESCRIPTION_LENGTH = 500;

const currentYearId = (req: Request): number | undefined => {
  const id = Number(req.user?.academic_year_id);
  return Number.isInteger(id) && id > 0 ? id : undefined;
};

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** "2 exam assignments, 40 marks and 6 timetable periods" — only non-zero parts. */
const describeUsage = (usage: { exam_assigns: number; marks: number; routines: number; attendance?: number }) => {
  const parts = [
    usage.exam_assigns ? plural(usage.exam_assigns, "exam assignment") : "",
    usage.marks ? plural(usage.marks, "mark entry").replace("entrys", "entries") : "",
    usage.routines ? plural(usage.routines, "timetable period") : "",
    usage.attendance ? plural(usage.attendance, "attendance record") : "",
  ].filter(Boolean);
  return parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}` : parts[0] ?? "";
};

/** Class-section must exist and belong to the session the user is working in. */
const requireClassSection = async (req: Request, classSectionId: number) => {
  const classSection = await SubjectModel.findClassSection(classSectionId);
  if (!classSection) {
    throw new AppError("The selected class & section was not found.", 404);
  }
  const yearId = currentYearId(req);
  if (yearId && Number(classSection.academic_year_id) !== yearId) {
    throw new AppError("The selected class & section belongs to another session.", 400);
  }
  return classSection;
};

const readName = (value: unknown): string => {
  const name = String(value ?? "").trim().replace(/\s+/g, " ");
  if (name.length > MAX_NAME_LENGTH) {
    throw new AppError(`Subject name must be ${MAX_NAME_LENGTH} characters or fewer.`, 400);
  }
  return name;
};

const readDescription = (value: unknown): string | null => {
  if (value === undefined || value === null) return null;
  const text = String(value).trim();
  if (text.length > MAX_DESCRIPTION_LENGTH) {
    throw new AppError(`Description must be ${MAX_DESCRIPTION_LENGTH} characters or fewer.`, 400);
  }
  return text || null;
};

const isDisplayOrderClash = (error: unknown) =>
  (error as { code?: string })?.code === "23505" &&
  String((error as { constraint?: string })?.constraint ?? "").includes("display_order");

const getPositiveInteger = (
  value: unknown,
): number | null => {
  const parsed = Number(value);

  return Number.isInteger(parsed) && parsed > 0
    ? parsed
    : null;
};

/**
 * undefined = field was not sent
 * null = clear subject type
 * number = set selected subject type
 */
const parseSubjectTypeId = (
  value: unknown,
): number | null | undefined => {
  if (value === undefined) {
    return undefined;
  }

  if (
    value === null ||
    String(value).trim() === ""
  ) {
    return null;
  }

  const subjectTypeId = getPositiveInteger(value);

  if (!subjectTypeId) {
    throw new AppError(
      "Valid subject type is required",
      400,
    );
  }

  return subjectTypeId;
};

const validateSubjectType = async (
  subjectTypeId: number | null | undefined,
): Promise<void> => {
  if (
    subjectTypeId === undefined ||
    subjectTypeId === null
  ) {
    return;
  }

  const exists =
    await SubjectModel.isSubjectTypeValid(
      subjectTypeId,
    );

  if (!exists) {
    throw new AppError(
      "Selected subject type does not exist or is deleted",
      400,
    );
  }
};

const parseDisplayOrder = (
  value: unknown,
): number | null => {
  if (
    value === undefined ||
    value === null ||
    String(value).trim() === ""
  ) {
    return null;
  }

  const displayOrder = Number(value);

  if (
    !Number.isInteger(displayOrder) ||
    displayOrder < 0
  ) {
    throw new AppError(
      "Display order must be a valid non-negative integer",
      400,
    );
  }

  return displayOrder;
};

/**
 * GET ALL SUBJECTS
 *
 * Query examples:
 * /get-subjects?page=1&limit=10
 * /get-subjects?class_id=1
 * /get-subjects?section_id=2
 * /get-subjects?class_section_id=5
 * /get-subjects?status=trash
 */
export const getAllSubjects = catchAsync(
  async (
    req: Request,
    res: Response,
  ) => {
    const query = normalizeSubjectListQuery(
      req.query as Record<string, unknown>,
    );

    const result = await SubjectModel.findAll(
      query.status,
      query.page,
      query.limit,
      query.classId,
      query.sectionId,
      query.classSectionId,
      currentYearId(req),
      query.search,
    );

    res.status(200).json({
      success: true,
      message: "Subjects fetched successfully",
      data: result,
    });
  },
);

/**
 * GET SUBJECT BY ID
 */
export const getSubjectById = catchAsync(
  async (
    req: Request,
    res: Response,
    next: NextFunction,
  ) => {
    const subjectId = getPositiveInteger(
      req.params.id,
    );

    if (!subjectId) {
      return next(
        new AppError(
          "Invalid subject ID",
          400,
        ),
      );
    }

    const subject =
      await SubjectModel.findById(subjectId);

    if (!subject) {
      return next(
        new AppError(
          "Subject not found",
          404,
        ),
      );
    }

    res.status(200).json({
      success: true,
      message: "Subject fetched successfully",
      data: subject,
    });
  },
);

/**
 * GET SUBJECTS BY CLASS-SECTION RELATION ID
 */
export const getSubjectsByClassSectionId =
  catchAsync(
    async (
      req: Request,
      res: Response,
      next: NextFunction,
    ) => {
      const classSectionId = getPositiveInteger(
        req.params.classSectionId,
      );

      if (!classSectionId) {
        return next(
          new AppError(
            "Invalid class section ID",
            400,
          ),
        );
      }

      const subjects =
        await SubjectModel.findByClassSectionId(
          classSectionId,
        );

      res.status(200).json({
        success: true,
        message: "Subjects fetched successfully",
        data: subjects,
      });
    },
  );

/**
 * CREATE SUBJECT
 *
 * subject_type_id is optional.
 */
export const createSubject = catchAsync(
  async (
    req: Request,
    res: Response,
    next: NextFunction,
  ) => {
    const classSectionId = getPositiveInteger(
      req.body.class_section_id,
    );

    if (!classSectionId) {
      return next(
        new AppError(
          "Valid class section is required",
          400,
        ),
      );
    }

    const name = readName(req.body.name);

    if (!name) {
      return next(
        new AppError(
          "Subject name is required",
          400,
        ),
      );
    }

    const classSection = await requireClassSection(req, classSectionId);

    if (await SubjectModel.nameExists(classSectionId, name)) {
      return next(
        new AppError(`${classSection.label} already has a subject named "${name}".`, 409),
      );
    }

    const subjectTypeId = parseSubjectTypeId(
      req.body.subject_type_id,
    );

    await validateSubjectType(subjectTypeId);

    const description = readDescription(req.body.description);

    // New subjects go to the end of their class unless an order is given.
    const displayOrder =
      parseDisplayOrder(req.body.display_order) ?? (await SubjectModel.nextDisplayOrder(classSectionId));

    const payload: SubjectPayload = {
      class_section_id: classSectionId,
      subject_type_id: subjectTypeId ?? null,
      name,
      description,
      display_order: displayOrder,
    };

    let subject;
    try {
      subject = await SubjectModel.create(payload);
    } catch (error) {
      if (isDisplayOrderClash(error)) {
        return next(new AppError("Another subject in this class & section already uses this display order. Leave it empty to put the subject at the end.", 409));
      }
      throw error;
    }

    res.status(201).json({
      success: true,
      message: `Subject "${subject.name}" added to ${classSection.label}.`,
      data: subject,
    });
  },
);

/**
 * UPDATE SUBJECT
 *
 * Send subject_type_id: null to remove
 * the selected subject type.
 */
export const updateSubject = catchAsync(
  async (
    req: Request,
    res: Response,
    next: NextFunction,
  ) => {
    const subjectId = getPositiveInteger(
      req.params.id,
    );

    if (!subjectId) {
      return next(
        new AppError(
          "Invalid subject ID",
          400,
        ),
      );
    }

    const existing = await SubjectModel.findAny(subjectId);

    if (!existing || existing.deleted_at) {
      return next(new AppError("Subject not found or already deleted", 404));
    }

    const payload: SubjectUpdatePayload = {};

    if (
      req.body.class_section_id !== undefined
    ) {
      const classSectionId = getPositiveInteger(
        req.body.class_section_id,
      );

      if (!classSectionId) {
        return next(
          new AppError(
            "Valid class section is required",
            400,
          ),
        );
      }

      if (classSectionId !== Number(existing.class_section_id)) {
        await requireClassSection(req, classSectionId);

        const usage = await SubjectModel.usage(subjectId);
        const used = describeUsage({ ...usage, attendance: 0 });
        if (used) {
          return next(
            new AppError(
              `"${existing.name}" already has ${used}, so it can't move to another class & section. Add a new subject there instead.`,
              409,
            ),
          );
        }

        payload.class_section_id = classSectionId;
        // Goes to the end of its new class & section unless an order is given.
        if (req.body.display_order === undefined) {
          payload.display_order = await SubjectModel.nextDisplayOrder(classSectionId);
        }
      }
    }

    if (req.body.subject_type_id !== undefined) {
      const subjectTypeId = parseSubjectTypeId(
        req.body.subject_type_id,
      );

      await validateSubjectType(subjectTypeId);

      payload.subject_type_id = subjectTypeId;
    }

    if (req.body.name !== undefined) {
      const name = readName(req.body.name);

      if (!name) {
        return next(
          new AppError(
            "Subject name cannot be empty",
            400,
          ),
        );
      }

      payload.name = name;
    }

    const targetClassSection = payload.class_section_id ?? Number(existing.class_section_id);
    const targetName = payload.name ?? existing.name;
    if (
      (payload.name !== undefined || payload.class_section_id !== undefined) &&
      (await SubjectModel.nameExists(targetClassSection, targetName, subjectId))
    ) {
      return next(new AppError(`That class & section already has a subject named "${targetName}".`, 409));
    }

    if (req.body.description !== undefined) {
      payload.description = readDescription(req.body.description);
    }

    if (req.body.display_order !== undefined) {
      payload.display_order = parseDisplayOrder(
        req.body.display_order,
      );
    }

    if (Object.keys(payload).length === 0) {
      return next(
        new AppError(
          "No subject data provided to update",
          400,
        ),
      );
    }

    let subject;
    try {
      subject = await SubjectModel.update(subjectId, payload);
    } catch (error) {
      if (isDisplayOrderClash(error)) {
        return next(new AppError("Another subject in this class & section already uses this display order.", 409));
      }
      throw error;
    }

    if (!subject) {
      return next(
        new AppError(
          "Subject not found or already deleted",
          404,
        ),
      );
    }

    res.status(200).json({
      success: true,
      message: `Subject "${subject.name}" updated.`,
      data: subject,
    });
  },
);

/**
 * SOFT DELETE SUBJECT
 */
export const deleteSubject = catchAsync(
  async (
    req: Request,
    res: Response,
    next: NextFunction,
  ) => {
    const subjectId = getPositiveInteger(
      req.params.id,
    );

    if (!subjectId) {
      return next(
        new AppError(
          "Invalid subject ID",
          400,
        ),
      );
    }

    const existing = await SubjectModel.findAny(subjectId);

    if (!existing || existing.deleted_at) {
      return next(new AppError("Subject not found or already deleted", 404));
    }

    const used = describeUsage({ ...(await SubjectModel.usage(subjectId)), attendance: 0 });
    if (used) {
      return next(
        new AppError(
          `"${existing.name}" has ${used}. Remove those first, so they don't point at a deleted subject.`,
          409,
        ),
      );
    }

    const subject =
      await SubjectModel.delete(subjectId);

    if (!subject) {
      return next(
        new AppError(
          "Subject not found or already deleted",
          404,
        ),
      );
    }

    res.status(200).json({
      success: true,
      message: `Subject "${existing.name}" moved to trash.`,
      data: subject,
    });
  },
);

/**
 * RESTORE SUBJECT
 */
export const restoreSubject = catchAsync(
  async (
    req: Request,
    res: Response,
    next: NextFunction,
  ) => {
    const subjectId = getPositiveInteger(
      req.params.id,
    );

    if (!subjectId) {
      return next(
        new AppError(
          "Invalid subject ID",
          400,
        ),
      );
    }

    const existing = await SubjectModel.findAny(subjectId);

    if (!existing || !existing.deleted_at) {
      return next(new AppError("Deleted subject not found", 404));
    }

    if (!(await SubjectModel.findClassSection(Number(existing.class_section_id)))) {
      return next(
        new AppError(`"${existing.name}" can't be restored because its class & section no longer exists.`, 409),
      );
    }

    if (await SubjectModel.nameExists(Number(existing.class_section_id), existing.name, subjectId)) {
      return next(
        new AppError(`Its class & section already has another subject named "${existing.name}". Rename that one first.`, 409),
      );
    }

    const subject =
      await SubjectModel.restore(subjectId);

    if (!subject) {
      return next(
        new AppError(
          "Deleted subject not found",
          404,
        ),
      );
    }

    res.status(200).json({
      success: true,
      message: `Subject "${existing.name}" restored.`,
      data: subject,
    });
  },
);

/**
 * PERMANENT DELETE SUBJECT
 */
export const hardDeleteSubject = catchAsync(
  async (
    req: Request,
    res: Response,
    next: NextFunction,
  ) => {
    const subjectId = getPositiveInteger(
      req.params.id,
    );

    if (!subjectId) {
      return next(
        new AppError(
          "Invalid subject ID",
          400,
        ),
      );
    }

    const existing = await SubjectModel.findAny(subjectId);

    if (!existing || !existing.deleted_at) {
      return next(new AppError("Subject not found in trash. Move it to the trash first.", 404));
    }

    const used = describeUsage(await SubjectModel.usage(subjectId));
    if (used) {
      return next(
        new AppError(`"${existing.name}" still has ${used}, so it can't be deleted permanently.`, 409),
      );
    }

    let deleted = false;
    try {
      deleted = await SubjectModel.hardDelete(subjectId);
    } catch (error) {
      const code = (error as { code?: string })?.code;
      if (code === "23503" || code === "23001") {
        return next(new AppError(`"${existing.name}" is still linked to other records, so it can't be deleted permanently.`, 409));
      }
      throw error;
    }

    if (!deleted) {
      return next(new AppError("Subject not found in trash.", 404));
    }

    res.status(200).json({
      success: true,
      message: `Subject "${existing.name}" deleted permanently.`,
    });
  },
);

/**
 * MOVE SUBJECT UP / DOWN within its class & section.
 * Body: { direction: "up" | "down" }
 */
export const moveSubject = catchAsync(
  async (req: Request, res: Response, next: NextFunction) => {
    const subjectId = getPositiveInteger(req.params.id);
    const direction = req.body?.direction;

    if (!subjectId) return next(new AppError("Invalid subject ID", 400));
    if (direction !== "up" && direction !== "down") {
      return next(new AppError('Direction must be "up" or "down".', 400));
    }

    const subject = await SubjectModel.findAny(subjectId);
    if (!subject || subject.deleted_at) return next(new AppError("Subject not found", 404));

    const siblings = await SubjectModel.findByClassSectionId(Number(subject.class_section_id));
    const index = siblings.findIndex((item) => Number(item.id) === subjectId);
    const neighbour = siblings[direction === "up" ? index - 1 : index + 1];

    if (index < 0 || !neighbour) {
      return next(new AppError(`"${subject.name}" is already ${direction === "up" ? "first" : "last"}.`, 400));
    }

    await SubjectModel.swapOrder(subjectId, Number(neighbour.id));

    res.status(200).json({ success: true, data: await SubjectModel.findByClassSectionId(Number(subject.class_section_id)) });
  },
);
