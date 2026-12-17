import type { NextFunction, Request, Response } from "express";

import {
  ExamAssignModel,
  type UpdateExamAssignPayload,
} from "../models/examAssign.model.js";
import { AppError } from "../utils/AppError.js";
import { catchAsync } from "../utils/catchAsync.js";

const getAcademicYearIdFromMiddleware = (req: Request): number => {
  const academicYearId = Number(req.user?.academic_year_id);

  if (!academicYearId || Number.isNaN(academicYearId)) {
    throw new AppError(
      "Academic year is missing from your current login session.",
      400,
    );
  }

  return academicYearId;
};

const checkAdmin = (req: Request, next: NextFunction): boolean => {
  if (!req.user) {
    next(new AppError("Please login first.", 401));
    return false;
  }

  if (req.user.role !== "admin") {
    next(new AppError("Only admin can manage exam assignments.", 403));
    return false;
  }

  return true;
};

const readId = (value: unknown, label: string): number => {
  const id = Number(value);
  if (!Number.isInteger(id) || id <= 0) throw new AppError(`Valid ${label} is required.`, 400);
  return id;
};

/** undefined = not sent, null = no deadline, string = ISO date-time. */
const readAssignTill = (value: unknown): string | null | undefined => {
  if (value === undefined) return undefined;
  if (value === null || String(value).trim() === "") return null;
  const date = new Date(String(value));
  if (Number.isNaN(date.getTime())) throw new AppError("Marks entry deadline is not a valid date.", 400);
  return String(value);
};

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** Teacher must be active, exam and subject in this session, subject in the exam's class. */
const validateParts = async (
  academicYearId: number,
  parts: { teacher_id?: number; exam_id: number; subject_id: number },
) => {
  if (parts.teacher_id !== undefined) {
    const teacher = await ExamAssignModel.findTeacher(parts.teacher_id);
    if (!teacher) throw new AppError("The selected teacher was not found.", 404);
    if (teacher.status && teacher.status !== "active") {
      throw new AppError(`${teacher.name} is inactive. Choose an active teacher.`, 400);
    }
  }

  const exam = await ExamAssignModel.findExam(parts.exam_id);
  if (!exam) throw new AppError("The selected exam was not found.", 404);
  if (Number(exam.academic_year_id) !== academicYearId) {
    throw new AppError("The selected exam belongs to another session.", 400);
  }

  const subject = await ExamAssignModel.findSubject(parts.subject_id);
  if (!subject) throw new AppError("The selected subject was not found.", 404);
  if (Number(subject.academic_year_id) !== academicYearId) {
    throw new AppError("The selected subject belongs to another session.", 400);
  }
  if (exam.class_id && Number(exam.class_id) !== Number(subject.class_id)) {
    throw new AppError(
      `${subject.name} (${subject.section_name}) is not in ${exam.class_name ?? "the exam's class"}, so it can't be part of "${exam.name}".`,
      400,
    );
  }

  return { exam, subject };
};

export class ExamAssignController {
  static getAll = catchAsync(
    async (req: Request, res: Response, next: NextFunction) => {
      if (!req.user) {
        return next(new AppError("Please login first.", 401));
      }

      const academicYearId = getAcademicYearIdFromMiddleware(req);
      const status = req.query.status === "trash" ? "trash" : "all";

      // Admin sees all assignments; a teacher only their own.
      const teacherId =
        req.user.role === "teacher" ? Number(req.user.id) : undefined;

      const assignments = await ExamAssignModel.findAll(
        academicYearId,
        status,
        teacherId,
      );

      res.status(200).json({
        status: "success",
        results: assignments.length,
        data: assignments,
      });
    },
  );

  static getOne = catchAsync(
    async (req: Request, res: Response, next: NextFunction) => {
      if (!req.user) {
        return next(new AppError("Please login first.", 401));
      }

      const id = readId(req.params.id, "exam assignment ID");
      const academicYearId = getAcademicYearIdFromMiddleware(req);
      const assignment = await ExamAssignModel.findById(id, academicYearId);

      if (!assignment) {
        return next(new AppError("Exam assignment not found.", 404));
      }

      if (
        req.user.role === "teacher" &&
        assignment.teacher_id !== Number(req.user.id)
      ) {
        return next(new AppError("Permission denied.", 403));
      }

      res.status(200).json({ status: "success", data: assignment });
    },
  );

  static create = catchAsync(
    async (req: Request, res: Response, next: NextFunction) => {
      if (!checkAdmin(req, next)) return;

      const academicYearId = getAcademicYearIdFromMiddleware(req);
      const teacherId = readId(req.body.teacher_id, "teacher");
      const examId = readId(req.body.exam_id, "exam");
      const subjectId = readId(req.body.subject_id, "subject");
      const assignTill = readAssignTill(req.body.assign_till);

      if (assignTill && new Date(assignTill) < new Date()) {
        return next(new AppError("The marks entry deadline is already in the past.", 400));
      }

      const { exam, subject } = await validateParts(academicYearId, {
        teacher_id: teacherId,
        exam_id: examId,
        subject_id: subjectId,
      });

      const taken = await ExamAssignModel.findForExamSubject(examId, subjectId);
      if (taken) {
        return next(new AppError(
          `${subject.name} (${subject.section_name}) for "${exam.name}" is already assigned to ${taken.teacher_name}. Edit that assignment to change the teacher.`,
          409,
        ));
      }

      try {
        const assignment = await ExamAssignModel.create({
          teacher_id: teacherId,
          exam_id: examId,
          subject_id: subjectId,
          academic_year_id: academicYearId,
          assign_till: assignTill ?? null,
        });

        res.status(201).json({
          status: "success",
          message: `${assignment.teacher_name?.trim()} assigned to ${subject.name} (${subject.section_name}) for "${exam.name}".`,
          data: assignment,
        });
      } catch (error: any) {
        if (error?.code === "23505") {
          return next(new AppError("This exam and subject already have a teacher.", 409));
        }
        throw error;
      }
    },
  );

  static update = catchAsync(
    async (req: Request, res: Response, next: NextFunction) => {
      if (!checkAdmin(req, next)) return;

      const id = readId(req.params.id, "exam assignment ID");
      const academicYearId = getAcademicYearIdFromMiddleware(req);

      const existing = await ExamAssignModel.findAny(id, academicYearId);
      if (!existing || existing.deleted_at) {
        return next(new AppError("Active exam assignment not found.", 404));
      }

      const payload: UpdateExamAssignPayload = {};
      if (req.body.teacher_id !== undefined) payload.teacher_id = readId(req.body.teacher_id, "teacher");
      if (req.body.exam_id !== undefined) payload.exam_id = readId(req.body.exam_id, "exam");
      if (req.body.subject_id !== undefined) payload.subject_id = readId(req.body.subject_id, "subject");
      const assignTill = readAssignTill(req.body.assign_till);
      if (assignTill !== undefined) payload.assign_till = assignTill;

      const examId = payload.exam_id ?? Number(existing.exam_id);
      const subjectId = payload.subject_id ?? Number(existing.subject_id);
      const movesPaper = examId !== Number(existing.exam_id) || subjectId !== Number(existing.subject_id);

      if (movesPaper) {
        const marks = await ExamAssignModel.marksCount(id);
        if (marks > 0) {
          return next(new AppError(
            `This assignment already has ${plural(marks, "mark")} entered, so its exam and subject can't change. You can still change the teacher or the deadline.`,
            409,
          ));
        }
      }

      const { exam, subject } = await validateParts(academicYearId, {
        teacher_id: payload.teacher_id,
        exam_id: examId,
        subject_id: subjectId,
      });

      if (movesPaper) {
        const taken = await ExamAssignModel.findForExamSubject(examId, subjectId, id);
        if (taken) {
          return next(new AppError(
            `${subject.name} (${subject.section_name}) for "${exam.name}" is already assigned to ${taken.teacher_name}.`,
            409,
          ));
        }
      }

      try {
        const assignment = await ExamAssignModel.update(id, academicYearId, payload);

        if (!assignment) {
          return next(new AppError("Active exam assignment not found.", 404));
        }

        res.status(200).json({
          status: "success",
          message: "Exam assignment updated.",
          data: assignment,
        });
      } catch (error: any) {
        if (error?.code === "23505") {
          return next(new AppError("This exam and subject already have a teacher.", 409));
        }
        throw error;
      }
    },
  );

  static delete = catchAsync(
    async (req: Request, res: Response, next: NextFunction) => {
      if (!checkAdmin(req, next)) return;

      const id = readId(req.params.id, "exam assignment ID");
      const academicYearId = getAcademicYearIdFromMiddleware(req);

      const marks = await ExamAssignModel.marksCount(id);
      if (marks > 0) {
        return next(new AppError(
          `This assignment has ${plural(marks, "mark")} entered. Change the teacher instead of removing it, so the marks stay linked.`,
          409,
        ));
      }

      const assignment = await ExamAssignModel.softDelete(id, academicYearId);

      if (!assignment) {
        return next(new AppError("Active exam assignment not found.", 404));
      }

      res.status(200).json({
        status: "success",
        message: "Exam assignment moved to trash.",
        data: assignment,
      });
    },
  );

  static restore = catchAsync(
    async (req: Request, res: Response, next: NextFunction) => {
      if (!checkAdmin(req, next)) return;

      const id = readId(req.params.id, "exam assignment ID");
      const academicYearId = getAcademicYearIdFromMiddleware(req);

      const existing = await ExamAssignModel.findAny(id, academicYearId);
      if (!existing || !existing.deleted_at) {
        return next(new AppError("Deleted exam assignment was not found in this session.", 404));
      }

      const taken = await ExamAssignModel.findForExamSubject(Number(existing.exam_id), Number(existing.subject_id), id);
      if (taken) {
        return next(new AppError(
          `This exam and subject are now assigned to ${taken.teacher_name}. Remove or change that assignment first.`,
          409,
        ));
      }

      try {
        const assignment = await ExamAssignModel.restore(id, academicYearId);
        if (!assignment) {
          return next(new AppError("Deleted exam assignment was not found in this session.", 404));
        }

        res.status(200).json({
          status: "success",
          message: "Exam assignment restored.",
          data: assignment,
        });
      } catch (error: any) {
        if (error?.code === "23505") {
          return next(new AppError("This exam and subject already have a teacher.", 409));
        }
        throw error;
      }
    },
  );

  static hardDelete = catchAsync(
    async (req: Request, res: Response, next: NextFunction) => {
      if (!checkAdmin(req, next)) return;

      const id = readId(req.params.id, "exam assignment ID");
      const academicYearId = getAcademicYearIdFromMiddleware(req);

      const marks = await ExamAssignModel.marksCount(id);
      if (marks > 0) {
        return next(new AppError(
          `This assignment still has ${plural(marks, "mark")} linked to it, so it can't be deleted permanently.`,
          409,
        ));
      }

      const deleted = await ExamAssignModel.hardDelete(id, academicYearId);

      if (!deleted) {
        return next(new AppError("Exam assignment not found in trash. Move it to the trash first.", 404));
      }

      res.status(200).json({
        status: "success",
        message: "Exam assignment deleted permanently.",
      });
    },
  );

  /** Every subject of an exam's class with its current teacher. */
  static examGrid = catchAsync(
    async (req: Request, res: Response, next: NextFunction) => {
      if (!checkAdmin(req, next)) return;

      const academicYearId = getAcademicYearIdFromMiddleware(req);
      const examId = readId(req.params.examId, "exam");

      const exam = await ExamAssignModel.findExam(examId);
      if (!exam || Number(exam.academic_year_id) !== academicYearId) {
        return next(new AppError("Exam not found in this session.", 404));
      }

      const rows = await ExamAssignModel.examGrid(examId, academicYearId);
      res.status(200).json({ status: "success", data: { exam, subjects: rows } });
    },
  );

  /**
   * Saves teachers for many subjects of one exam at once.
   * Body: { exam_id, assign_till?, items: [{ subject_id, teacher_id | null }] }
   */
  static saveExamGrid = catchAsync(
    async (req: Request, res: Response, next: NextFunction) => {
      if (!checkAdmin(req, next)) return;

      const academicYearId = getAcademicYearIdFromMiddleware(req);
      const examId = readId(req.body.exam_id, "exam");
      const assignTill = readAssignTill(req.body.assign_till);
      const rawItems: unknown[] = Array.isArray(req.body.items) ? req.body.items : [];

      if (rawItems.length === 0) return next(new AppError("Nothing to save.", 400));
      if (rawItems.length > 500) return next(new AppError("Too many subjects in one request.", 400));

      const exam = await ExamAssignModel.findExam(examId);
      if (!exam || Number(exam.academic_year_id) !== academicYearId) {
        return next(new AppError("Exam not found in this session.", 404));
      }

      const grid = await ExamAssignModel.examGrid(examId, academicYearId);
      const bySubject = new Map(grid.map((row) => [Number(row.subject_id), row]));
      const seen = new Set<number>();
      const items: { subject_id: number; teacher_id: number | null }[] = [];
      const teacherIds = new Set<number>();

      for (const raw of rawItems) {
        const item = raw as { subject_id?: unknown; teacher_id?: unknown };
        const subjectId = readId(item.subject_id, "subject");
        const teacherId = item.teacher_id === null || item.teacher_id === "" || item.teacher_id === undefined
          ? null
          : readId(item.teacher_id, "teacher");

        const row = bySubject.get(subjectId);
        if (!row) {
          return next(new AppError(`Subject #${subjectId} is not part of ${exam.class_name ?? "this exam's class"} this session.`, 400));
        }
        if (seen.has(subjectId)) return next(new AppError("A subject was sent twice.", 400));
        seen.add(subjectId);

        if (teacherId === null && row.assignment_id && row.marks_count > 0) {
          return next(new AppError(
            `${row.subject_name} (${row.section_name}) already has ${plural(row.marks_count, "mark")}. Choose another teacher instead of leaving it empty.`,
            409,
          ));
        }

        if (teacherId) teacherIds.add(teacherId);
        items.push({ subject_id: subjectId, teacher_id: teacherId });
      }

      for (const teacherId of teacherIds) {
        const teacher = await ExamAssignModel.findTeacher(teacherId);
        if (!teacher) return next(new AppError(`Teacher #${teacherId} was not found.`, 404));
        if (teacher.status && teacher.status !== "active") {
          return next(new AppError(`${teacher.name} is inactive. Choose an active teacher.`, 400));
        }
      }

      const counts = await ExamAssignModel.saveExamGrid(examId, academicYearId, items, assignTill);
      const parts = [
        counts.created ? `${counts.created} assigned` : "",
        counts.updated ? `${counts.updated} updated` : "",
        counts.removed ? `${counts.removed} removed` : "",
      ].filter(Boolean);

      res.status(200).json({
        status: "success",
        message: parts.length ? `"${exam.name}" (${exam.class_name ?? ""}): ${parts.join(", ")}.` : "No changes.",
        data: { counts, subjects: await ExamAssignModel.examGrid(examId, academicYearId) },
      });
    },
  );
}
