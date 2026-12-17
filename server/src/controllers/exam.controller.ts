import type { NextFunction, Request, Response } from "express";

import {
  ExamModel,
  type CreateExamPayload,
  type ExamMarkType,
  type ExamStatus,
  type ExamStatusFilter,
  type UpdateExamPayload,
} from "../models/exam.model.js";
import { AppError } from "../utils/AppError.js";
import { catchAsync } from "../utils/catchAsync.js";

type RequestWithUser = Request & {
  user?: { academic_year_id?: number | string };
};

const examStatuses: ExamStatus[] = [
  "draft",
  "published",
  "completed",
  "cancelled",
];

const getValidId = (value: unknown, fieldName: string): number => {
  const id = Number(value);

  if (!Number.isInteger(id) || id <= 0) {
    throw new AppError(`${fieldName} must be a valid ID.`, 400);
  }

  return id;
};

const getAcademicYearId = (req: Request): number =>
  getValidId(
    (req as RequestWithUser).user?.academic_year_id,
    "Current academic session",
  );

const getAcademicYearIdForListing = (req: Request): number => {
  const bodyAcademicYearId = (req.body as { academic_year_id?: unknown })
    ?.academic_year_id;

  if (bodyAcademicYearId !== undefined) {
    return getValidId(bodyAcademicYearId, "Academic session");
  }

  const queryAcademicYearId = req.query.academic_year_id;

  if (queryAcademicYearId !== undefined) {
    return getValidId(queryAcademicYearId, "Academic session");
  }

  return getAcademicYearId(req);
};

const getValidDate = (value: unknown, fieldName: string): string => {
  if (typeof value !== "string" || !value.trim()) {
    throw new AppError(`${fieldName} is required.`, 400);
  }

  const date = value.trim();
  const parsedDate = new Date(`${date}T00:00:00.000Z`);

  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
    Number.isNaN(parsedDate.getTime()) ||
    parsedDate.toISOString().slice(0, 10) !== date
  ) {
    throw new AppError(`${fieldName} must be a valid date.`, 400);
  }

  return date;
};

const ensureDateRange = (startDate: string, endDate: string) => {
  if (startDate > endDate) {
    throw new AppError("End date cannot be before start date.", 400);
  }
};

const getValidStatus = (value: unknown): ExamStatus => {
  const status = String(value ?? "").trim() as ExamStatus;

  if (!examStatuses.includes(status)) {
    throw new AppError("Invalid exam status.", 400);
  }

  return status;
};

const getValidMarkType = (value: unknown): ExamMarkType => {
  const markType = String(value ?? "").trim().toLowerCase() as ExamMarkType;

  if (markType !== "number" && markType !== "letter") {
    throw new AppError("Mark type must be either number or letter.", 400);
  }

  return markType;
};

const getNormalizedFullMark = (value: unknown): string => {
  const fullMark = String(value ?? "").trim();

  if (!fullMark) {
    throw new AppError("Full mark is required when mark type is number.", 400);
  }

  const markValue = Number(fullMark);
  if (!Number.isFinite(markValue) || markValue <= 0) {
    throw new AppError("Full mark must be a positive number.", 400);
  }

  return fullMark;
};

const getNormalizedPassMark = (
  value: unknown,
  fullMarkValue: string,
): string => {
  const passMark = String(value ?? "").trim();

  if (!passMark) {
    throw new AppError("Pass mark is required when mark type is number.", 400);
  }

  const parsedPassMark = Number(passMark);
  const parsedFullMark = Number(fullMarkValue);

  if (!Number.isFinite(parsedPassMark) || parsedPassMark <= 0) {
    throw new AppError("Pass mark must be a positive number.", 400);
  }

  if (parsedPassMark > parsedFullMark) {
    throw new AppError("Pass mark cannot be greater than full mark.", 400);
  }

  return passMark;
};

const getNormalizedGrades = (value: unknown): string => {
  const grades = String(value ?? "").trim();

  if (!grades) {
    throw new AppError("Grades are required when mark type is letter.", 400);
  }

  const tokens = grades
    .split(",")
    .map((token) => token.trim())
    .filter(Boolean);

  if (tokens.length === 0) {
    throw new AppError(
      "Provide grades as comma-separated values, for example A,B,C,D.",
      400,
    );
  }

  return tokens.join(",");
};

const normalizeMarksByType = (
  markType: ExamMarkType,
  fullMarkValue: unknown,
  passMarkValue: unknown,
  gradesValue: unknown,
): {
  full_mark: string | null;
  pass_mark: string | null;
  grades: string | null;
} => {
  if (markType === "number") {
    const fullMark = getNormalizedFullMark(fullMarkValue);

    return {
      full_mark: fullMark,
      pass_mark: getNormalizedPassMark(passMarkValue, fullMark),
      grades: null,
    };
  }

  return {
    full_mark: null,
    pass_mark: null,
    grades: getNormalizedGrades(gradesValue),
  };
};


const EXAM_TYPES: Record<string, string> = { term1: "Term 1", term2: "Term 2", annual: "Annual" };

const getValidExamType = (value: unknown): string => {
  const examType = String(value ?? "").trim().toLowerCase();
  if (!EXAM_TYPES[examType]) {
    throw new AppError("Exam type must be Term 1, Term 2 or Annual.", 400);
  }
  return examType;
};

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** Exam dates must fall inside the session they belong to. */
const ensureInsideSession = async (academicYearId: number, startDate: string, endDate: string) => {
  const session = await ExamModel.session(academicYearId);
  if (!session) return;
  if (startDate < session.start_date || endDate > session.end_date) {
    throw new AppError(
      `Exam dates must be inside session ${session.name} (${session.start_date} to ${session.end_date}).`,
      400,
    );
  }
};

const readDescription = (value: unknown): string | null => {
  if (value === undefined || value === null) return null;
  const text = String(value).trim();
  if (text.length > 1000) throw new AppError("Description must be 1000 characters or fewer.", 400);
  return text || null;
};

export class ExamController {
  static getAll = catchAsync(
    async (req: Request, res: Response, next: NextFunction) => {
      const status = String(req.query.status ?? "all") as ExamStatusFilter;
      const filters: ExamStatusFilter[] = ["all", "trash", ...examStatuses];

      if (!filters.includes(status)) {
        return next(new AppError("Invalid exam status filter.", 400));
      }
      const academicYearId = getAcademicYearIdForListing(req);

      const exams = await ExamModel.findByStatus(academicYearId, status);

      res.status(200).json({
        success: true,
        // message: "Exams fetched successfully.",
        data: exams,
      });
    },
  );

  static getOne = catchAsync(
    async (req: Request, res: Response, next: NextFunction) => {
      const exam = await ExamModel.findById(getValidId(req.params.id, "Exam"));

      if (!exam) return next(new AppError("Exam not found.", 404));

      res.status(200).json({ success: true, data: exam });
    },
  );

  /**
   * Creates an exam. Send class_ids (array) to create the same exam
   * for several classes at once; class_id still works for one class.
   */
  static create = catchAsync(
    async (req: Request, res: Response, next: NextFunction) => {
      const name = String(req.body.name ?? "").trim().replace(/\s+/g, " ");
      const examType = getValidExamType(req.body.exam_type);
      const markType = getValidMarkType(req.body.mark_type);
      const startDate = getValidDate(req.body.start_date, "Start date");
      const endDate = getValidDate(req.body.end_date, "End date");
      const academicYearId = getAcademicYearId(req);

      if (!name) return next(new AppError("Exam name is required.", 400));
      if (name.length > 100) return next(new AppError("Exam name must be 100 characters or fewer.", 400));

      const marksData = normalizeMarksByType(markType, req.body.full_mark, req.body.pass_mark, req.body.grades);
      ensureDateRange(startDate, endDate);
      await ensureInsideSession(academicYearId, startDate, endDate);

      const rawIds: unknown[] = Array.isArray(req.body.class_ids) ? req.body.class_ids : [req.body.class_id];
      const classIds = [...new Set(rawIds.map((v) => getValidId(v, "Class")))];
      if (classIds.length === 0) return next(new AppError("Choose at least one class.", 400));

      const names = await ExamModel.classNames(classIds);
      const missing = classIds.filter((id) => !names.has(id));
      if (missing.length) return next(new AppError("One of the selected classes was not found.", 404));

      const clashes: string[] = [];
      for (const classId of classIds) {
        const same = await ExamModel.findSameType(classId, academicYearId, examType);
        if (same) clashes.push(`${names.get(classId)} ("${same.name}")`);
      }
      if (clashes.length) {
        return next(new AppError(
          `${EXAM_TYPES[examType]} exam already exists for ${clashes.join(", ")}. Edit that exam instead, or untick those classes.`,
          409,
        ));
      }

      const ids = await ExamModel.createMany(
        {
          name,
          exam_type: examType,
          mark_type: markType,
          full_mark: marksData.full_mark,
          pass_mark: marksData.pass_mark,
          grades: marksData.grades,
          academic_year_id: academicYearId,
          start_date: startDate,
          end_date: endDate,
          status: req.body.status === undefined ? "draft" : getValidStatus(req.body.status),
          description: readDescription(req.body.description),
        } as Omit<CreateExamPayload, "class_id">,
        classIds,
      );

      const exam = await ExamModel.findById(ids[0]);

      res.status(201).json({
        success: true,
        message: ids.length === 1
          ? `"${name}" created for ${names.get(classIds[0])}.`
          : `"${name}" created for ${plural(ids.length, "class")}.`,
        data: ids.length === 1 ? exam : { ids },
      });
    },
  );

  static update = catchAsync(
    async (req: Request, res: Response, next: NextFunction) => {
      const id = getValidId(req.params.id, "Exam");
      const existingExam = await ExamModel.findById(id);

      if (!existingExam) return next(new AppError("Exam not found.", 404));

      const usage = await ExamModel.usage(id);
      const payload: UpdateExamPayload = {};

      if (req.body.name !== undefined) {
        const name = String(req.body.name).trim().replace(/\s+/g, " ");
        if (!name) return next(new AppError("Exam name cannot be empty.", 400));
        if (name.length > 100) return next(new AppError("Exam name must be 100 characters or fewer.", 400));
        payload.name = name;
      }

      if (req.body.exam_type !== undefined) payload.exam_type = getValidExamType(req.body.exam_type);
      if (req.body.mark_type !== undefined) payload.mark_type = getValidMarkType(req.body.mark_type);

      if (req.body.class_id !== undefined) {
        const classId = getValidId(req.body.class_id, "Class");
        if (classId !== Number(existingExam.class_id)) {
          if (usage.assignments || usage.marks) {
            return next(new AppError(
              `This exam already has ${plural(usage.assignments, "teacher assignment")} and ${plural(usage.marks, "mark")}, so its class can't change. Create a new exam for the other class.`,
              409,
            ));
          }
          payload.class_id = classId;
        }
      }

      if (req.body.start_date !== undefined) payload.start_date = getValidDate(req.body.start_date, "Start date");
      if (req.body.end_date !== undefined) payload.end_date = getValidDate(req.body.end_date, "End date");
      if (req.body.status !== undefined) payload.status = getValidStatus(req.body.status);
      if (req.body.description !== undefined) payload.description = readDescription(req.body.description);

      const resolvedMarkType = payload.mark_type ?? existingExam.mark_type;

      if (resolvedMarkType !== existingExam.mark_type && usage.marks) {
        return next(new AppError(
          `This exam already has ${plural(usage.marks, "mark")}, so its mark type can't change.`,
          409,
        ));
      }

      if (
        req.body.mark_type !== undefined ||
        req.body.full_mark !== undefined ||
        req.body.pass_mark !== undefined ||
        req.body.grades !== undefined
      ) {
        const marksData = normalizeMarksByType(
          resolvedMarkType,
          req.body.full_mark !== undefined ? req.body.full_mark : existingExam.full_mark,
          req.body.pass_mark !== undefined ? req.body.pass_mark : existingExam.pass_mark,
          req.body.grades !== undefined ? req.body.grades : existingExam.grades,
        );

        if (marksData.full_mark !== null && usage.highest !== null && Number(usage.highest) > Number(marksData.full_mark)) {
          return next(new AppError(
            `A student already has ${Number(usage.highest)} in this exam, so the full mark can't be lower than that.`,
            409,
          ));
        }

        payload.full_mark = marksData.full_mark;
        payload.pass_mark = marksData.pass_mark;
        payload.grades = marksData.grades;
      }

      if (Object.keys(payload).length === 0) {
        return next(new AppError("At least one field is required to update an exam.", 400));
      }

      const startDate = payload.start_date ?? existingExam.start_date;
      const endDate = payload.end_date ?? existingExam.end_date;
      ensureDateRange(startDate, endDate);
      if (payload.start_date !== undefined || payload.end_date !== undefined) {
        await ensureInsideSession(Number(existingExam.academic_year_id), startDate, endDate);
      }

      const examType = payload.exam_type ?? existingExam.exam_type;
      const classId = payload.class_id ?? Number(existingExam.class_id);
      if (payload.exam_type !== undefined || payload.class_id !== undefined) {
        const same = await ExamModel.findSameType(classId, Number(existingExam.academic_year_id), examType, id);
        if (same) {
          return next(new AppError(`That class already has a ${EXAM_TYPES[examType]} exam ("${same.name}").`, 409));
        }
      }

      const exam = await ExamModel.update(id, payload);

      res.status(200).json({
        success: true,
        message: `"${exam?.name ?? existingExam.name}" updated.`,
        data: exam,
      });
    },
  );

  /** Moves an exam to the trash, unless teachers or marks are linked to it. */
  static delete = catchAsync(
    async (req: Request, res: Response, next: NextFunction) => {
      const id = getValidId(req.params.id, "Exam");
      const existing = await ExamModel.findById(id);
      if (!existing) return next(new AppError("Exam not found or already deleted.", 404));

      const usage = await ExamModel.usage(id);
      if (usage.assignments || usage.marks) {
        return next(new AppError(
          `"${existing.name}" (${existing.class_name}) has ${plural(usage.assignments, "teacher assignment")} and ${plural(usage.marks, "mark")}. Mark it as cancelled instead, or remove those first.`,
          409,
        ));
      }

      const exam = await ExamModel.softDelete(id);
      if (!exam) return next(new AppError("Exam not found or already deleted.", 404));

      res.status(200).json({ success: true, message: `"${existing.name}" moved to trash.`, data: exam });
    },
  );

  static restore = catchAsync(
    async (req: Request, res: Response, next: NextFunction) => {
      const id = getValidId(req.params.id, "Exam");
      const trashed = await ExamModel.findAny(id);
      if (!trashed || !trashed.deleted_at) return next(new AppError("Exam not found in trash.", 404));

      const same = await ExamModel.findSameType(Number(trashed.class_id), Number(trashed.academic_year_id), trashed.exam_type, id);
      if (same) {
        return next(new AppError(
          `${trashed.class_name} already has a ${EXAM_TYPES[trashed.exam_type] ?? trashed.exam_type} exam ("${same.name}"). Remove that one before restoring this.`,
          409,
        ));
      }

      const exam = await ExamModel.restore(id);
      if (!exam) return next(new AppError("Exam not found in trash.", 404));

      res.status(200).json({ success: true, message: `"${exam.name}" restored.`, data: exam });
    },
  );

  /** Permanently deletes a trashed exam with nothing linked to it. */
  static hardDelete = catchAsync(
    async (req: Request, res: Response, next: NextFunction) => {
      const id = getValidId(req.params.id, "Exam");
      const trashed = await ExamModel.findAny(id);
      if (!trashed || !trashed.deleted_at) {
        return next(new AppError("Exam not found in trash. Move it to the trash first.", 404));
      }

      const usage = await ExamModel.usage(id);
      if (usage.all_assignments || usage.all_marks || usage.marksheets) {
        return next(new AppError(
          `"${trashed.name}" is still linked to assignments, marks or marksheets, so it can't be deleted permanently.`,
          409,
        ));
      }

      try {
        const deleted = await ExamModel.hardDelete(id);
        if (!deleted) return next(new AppError("Exam not found in trash.", 404));
      } catch (error) {
        const code = (error as { code?: string })?.code;
        if (code === "23503" || code === "23001") {
          return next(new AppError(`"${trashed.name}" is still linked to other records.`, 409));
        }
        throw error;
      }

      res.status(200).json({ success: true, message: `"${trashed.name}" deleted permanently.` });
    },
  );
}
