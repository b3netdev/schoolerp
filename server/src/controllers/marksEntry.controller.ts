import type { NextFunction, Request, Response } from "express";

import {
  MarksEntryModel,
  type AttendanceStatus,
  type EnteredRole,
  type MarksEntryFilters,
  type ExamAssignmentDetails,
} from "../models/marksEntry.model.js";
import { AppError } from "../utils/AppError.js";
import { catchAsync } from "../utils/catchAsync.js";

const getAcademicYearId = (req: Request): number => {
  const academicYearId = Number(req.user?.academic_year_id);

  if (!academicYearId || Number.isNaN(academicYearId)) {
    throw new AppError(
      "Academic year is missing from your login session.",
      400,
    );
  }

  return academicYearId;
};

const getAuditFields = (req: Request) => {
  if (!req.user || !req.userId) {
    throw new AppError("Unable to get authenticated user.", 401);
  }

  if (req.user.role === "admin") {
    return {
      entered_by_user_id: req.userId,
      entered_by_teacher_id: null,
      entered_role: "admin" as EnteredRole,
    };
  }

  if (req.user.role === "teacher") {
    return {
      entered_by_user_id: null,
      entered_by_teacher_id: req.userId,
      entered_role: "teacher" as EnteredRole,
    };
  }

  throw new AppError("Invalid user role.", 403);
};

const getMarkData = (body: Record<string, unknown>) => {
  const attendanceStatus = String(
    body.attendance_status || "present",
  ) as AttendanceStatus;

  if (!["present", "absent"].includes(attendanceStatus)) {
    throw new AppError(
      "attendance_status must be present or absent.",
      400,
    );
  }

  const rawMark = body.mark_obtained;

  const markObtained =
    rawMark === undefined || rawMark === null || rawMark === ""
      ? null
      : Number(rawMark);

  if (
    markObtained !== null &&
    (!Number.isFinite(markObtained) || markObtained < 0)
  ) {
    throw new AppError("mark_obtained must be a valid positive number.", 400);
  }

  if (attendanceStatus === "present" && markObtained === null) {
    throw new AppError(
      "mark_obtained is required when student is present.",
      400,
    );
  }

  if (attendanceStatus === "absent" && markObtained !== null) {
    throw new AppError(
      "mark_obtained must be empty when student is absent.",
      400,
    );
  }

  return {
    mark_obtained: markObtained,
    attendance_status: attendanceStatus,
    remarks: body.remarks ? String(body.remarks).trim() : null,
  };
};

const verifyTeacherAssignment = async (
  req: Request,
  examAssignId: number,
  academicYearId: number,
) => {
  const assignment = await MarksEntryModel.findAssignment(
    examAssignId,
    academicYearId,
  );

  if (!assignment) {
    throw new AppError(
      "Exam assignment was not found for this academic year.",
      404,
    );
  }

  if (
    req.user?.role === "teacher" &&
    assignment.teacher_id !== Number(req.userId)
  ) {
    throw new AppError(
      "You are not assigned to enter marks for this exam and subject.",
      403,
    );
  }

  if (
    req.user?.role === "teacher" &&
    assignment.assign_till &&
    new Date(assignment.assign_till) < new Date()
  ) {
    throw new AppError("Your marks entry assignment has expired.", 403);
  }

  return assignment;
};

/** A mark may not be above the exam's full mark. */
const checkFullMark = (
  assignment: ExamAssignmentDetails,
  markObtained: number | null,
) => {
  const fullMark = assignment.full_mark === null ? NaN : Number(assignment.full_mark);
  if (markObtained !== null && Number.isFinite(fullMark) && markObtained > fullMark) {
    throw new AppError(
      `Mark ${markObtained} is more than the full mark (${fullMark}) for ${assignment.exam_name ?? "this exam"}.`,
      400,
    );
  }
};

export class MarksEntryController {
  static getAll = catchAsync(
    async (req: Request, res: Response, next: NextFunction) => {
      if (!req.user) {
        return next(new AppError("Please login first.", 401));
      }

      const academicYearId = getAcademicYearId(req);

      const filters: MarksEntryFilters = {
        status: req.query.status === "trash" ? "trash" : "all",
        exam_assign_id: req.query.exam_assign_id
          ? Number(req.query.exam_assign_id)
          : undefined,
        exam_id: req.query.exam_id
          ? Number(req.query.exam_id)
          : undefined,
        subject_id: req.query.subject_id
          ? Number(req.query.subject_id)
          : undefined,
        student_id: req.query.student_id
          ? Number(req.query.student_id)
          : undefined,
        teacher_id:
          req.user.role === "teacher" ? Number(req.userId) : undefined,
      };

      const marks = await MarksEntryModel.findAll(
        academicYearId,
        filters,
      );

      res.status(200).json({
        success: true,
        message: "Marks fetched successfully.",
        results: marks.length,
        data: marks,
      });
    },
  );

  static getOne = catchAsync(
    async (req: Request, res: Response, next: NextFunction) => {
      const id = Number(req.params.id);
      const academicYearId = getAcademicYearId(req);

      if (!id || Number.isNaN(id)) {
        return next(new AppError("Invalid marks entry ID.", 400));
      }

      const mark = await MarksEntryModel.findById(id, academicYearId);

      if (!mark) {
        return next(new AppError("Marks entry not found.", 404));
      }

      if (req.user?.role === "teacher") {
        await verifyTeacherAssignment(
          req,
          mark.exam_assign_id,
          academicYearId,
        );
      }

      res.status(200).json({
        success: true,
        data: mark,
      });
    },
  );

  static create = catchAsync(
    async (req: Request, res: Response, next: NextFunction) => {
      const academicYearId = getAcademicYearId(req);

      const examAssignId = Number(req.body.exam_assign_id);
      const studentId = Number(req.body.student_id);

      if (!examAssignId || !studentId) {
        return next(
          new AppError("exam_assign_id and student_id are required.", 400),
        );
      }

      // Gets exam_id and subject_id from exam_assign.
      // Frontend does not send these values.
      const assignment = await verifyTeacherAssignment(
        req,
        examAssignId,
        academicYearId,
      );

      // The student must be enrolled in the class-section this subject belongs to.
      if (
        assignment.class_section_id &&
        !(await MarksEntryModel.isStudentInClassSection(studentId, assignment.class_section_id))
      ) {
        return next(
          new AppError(
            `This student is not enrolled in the class and section for ${assignment.subject_name ?? "this subject"}.`,
            400,
          ),
        );
      }

      const markData = getMarkData(req.body);
      checkFullMark(assignment, markData.mark_obtained);
      const auditFields = getAuditFields(req);

      try {
        const createdMark = await MarksEntryModel.create({
          exam_assign_id: assignment.id,
          exam_id: assignment.exam_id,
          student_id: studentId,
          subject_id: assignment.subject_id,
          academic_year_id: academicYearId,
          ...auditFields,
          ...markData,
        });

        const mark = await MarksEntryModel.findById(
          createdMark.id,
          academicYearId,
        );

        res.status(201).json({
          success: true,
          message: "Marks added successfully.",
          data: mark,
        });
      } catch (error: any) {
        if (error?.code === "23505") {
          return next(
            new AppError(
              "Marks already exist for this student, exam, and subject.",
              409,
            ),
          );
        }

        throw error;
      }
    },
  );

  static update = catchAsync(
    async (req: Request, res: Response, next: NextFunction) => {
      const id = Number(req.params.id);
      const academicYearId = getAcademicYearId(req);

      if (!id || Number.isNaN(id)) {
        return next(new AppError("Invalid marks entry ID.", 400));
      }

      const existingMark = await MarksEntryModel.findById(
        id,
        academicYearId,
      );

      if (!existingMark || existingMark.deleted_at) {
        return next(new AppError("Active marks entry not found.", 404));
      }

      // Teacher can edit only their assigned exam and subject.
      // Admins may still fix marks even if the assignment was removed since.
      const assignment =
        req.user?.role === "teacher"
          ? await verifyTeacherAssignment(req, existingMark.exam_assign_id, academicYearId)
          : await MarksEntryModel.findAssignment(existingMark.exam_assign_id, academicYearId);

      const markData = getMarkData(req.body);
      if (assignment) checkFullMark(assignment, markData.mark_obtained);
      const auditFields = getAuditFields(req);

      const mark = await MarksEntryModel.update(id, academicYearId, {
        ...auditFields,
        ...markData,
      });

      if (!mark) {
        return next(new AppError("Unable to update marks entry.", 400));
      }

      const updatedMark = await MarksEntryModel.findById(
        mark.id,
        academicYearId,
      );

      res.status(200).json({
        success: true,
        message: "Marks updated successfully.",
        data: updatedMark,
      });
    },
  );

  static delete = catchAsync(
    async (req: Request, res: Response, next: NextFunction) => {
      const id = Number(req.params.id);
      const academicYearId = getAcademicYearId(req);

      const existingMark = await MarksEntryModel.findById(
        id,
        academicYearId,
      );

      if (!existingMark || existingMark.deleted_at) {
        return next(new AppError("Active marks entry not found.", 404));
      }

      // Teacher can delete only their assigned exam-subject marks.
      if (req.user?.role === "teacher") {
        await verifyTeacherAssignment(
          req,
          existingMark.exam_assign_id,
          academicYearId,
        );
      }

      const mark = await MarksEntryModel.softDelete(id, academicYearId);

      if (!mark) {
        return next(new AppError("Unable to delete marks entry.", 400));
      }

      res.status(200).json({
        success: true,
        message: "Marks deleted successfully.",
      });
    },
  );
}
/* ------------------------------------------------------------------ */
/* Marks sheet: load and save a whole exam + subject + section         */
/* ------------------------------------------------------------------ */

/** Who may edit the sheet right now, and why not. */
const sheetPermission = (
  req: Request,
  header: { teacher_id: number; assign_till: Date | null; exam_status: string | null },
): { can_edit: boolean; reason: string | null } => {
  if (req.user?.role === "admin") {
    return header.exam_status === "cancelled"
      ? { can_edit: false, reason: "This exam is cancelled." }
      : { can_edit: true, reason: null };
  }
  if (req.user?.role !== "teacher" || Number(header.teacher_id) !== Number(req.userId)) {
    return { can_edit: false, reason: "You are not assigned to this exam and subject." };
  }
  if (header.exam_status === "cancelled") return { can_edit: false, reason: "This exam is cancelled." };
  if (header.assign_till && new Date(header.assign_till) < new Date()) {
    return { can_edit: false, reason: "The marks entry deadline has passed. Ask the admin to extend it." };
  }
  return { can_edit: true, reason: null };
};

export const getMarksSheet = catchAsync(
  async (req: Request, res: Response, next: NextFunction) => {
    const academicYearId = getAcademicYearId(req);
    const examAssignId = Number(req.params.examAssignId);
    if (!Number.isInteger(examAssignId) || examAssignId <= 0) {
      return next(new AppError("Invalid exam assignment.", 400));
    }

    const header = await MarksEntryModel.sheetHeader(examAssignId, academicYearId);
    if (!header) return next(new AppError("Exam assignment was not found in this session.", 404));

    if (req.user?.role === "teacher" && Number(header.teacher_id) !== Number(req.userId)) {
      return next(new AppError("You are not assigned to this exam and subject.", 403));
    }

    const [rows, grades] = await Promise.all([
      MarksEntryModel.sheetRows(examAssignId, Number(header.class_section_id)),
      MarksEntryModel.gradesForClass(Number(header.class_id)),
    ]);

    res.status(200).json({
      success: true,
      data: { header, permission: sheetPermission(req, header), grades, rows },
    });
  },
);

export const saveMarksSheet = catchAsync(
  async (req: Request, res: Response, next: NextFunction) => {
    const academicYearId = getAcademicYearId(req);
    const examAssignId = Number(req.params.examAssignId);
    if (!Number.isInteger(examAssignId) || examAssignId <= 0) {
      return next(new AppError("Invalid exam assignment.", 400));
    }

    const header = await MarksEntryModel.sheetHeader(examAssignId, academicYearId);
    if (!header) return next(new AppError("Exam assignment was not found in this session.", 404));

    const permission = sheetPermission(req, header);
    if (!permission.can_edit) return next(new AppError(permission.reason ?? "You can't edit these marks.", 403));

    const rawRows: unknown[] = Array.isArray(req.body?.rows) ? req.body.rows : [];
    if (rawRows.length === 0) return next(new AppError("Nothing to save.", 400));
    if (rawRows.length > 500) return next(new AppError("Too many rows in one save.", 400));

    const enrolled = new Map(
      (await MarksEntryModel.sheetRows(examAssignId, Number(header.class_section_id))).map((r) => [
        Number(r.student_id),
        `${r.first_name ?? ""} ${r.last_name ?? ""}`.trim(),
      ]),
    );
    const fullMark = header.full_mark === null ? NaN : Number(header.full_mark);
    const seen = new Set<number>();
    const rows: { student_id: number; mark_obtained: number | null; attendance_status: AttendanceStatus; remarks: string | null }[] = [];

    for (const raw of rawRows) {
      const row = raw as Record<string, unknown>;
      const studentId = Number(row.student_id);
      const name = enrolled.get(studentId);
      if (!name) {
        return next(new AppError(`Student #${row.student_id} is not in ${header.class_name} ${header.section_name}.`, 400));
      }
      if (seen.has(studentId)) return next(new AppError(`${name} appears twice.`, 400));
      seen.add(studentId);

      const status = String(row.attendance_status ?? "present") as AttendanceStatus;
      if (status !== "present" && status !== "absent") {
        return next(new AppError(`${name}: attendance must be present or absent.`, 400));
      }

      const rawMark = row.mark_obtained;
      let mark: number | null = null;
      if (status === "present" && rawMark !== null && rawMark !== undefined && String(rawMark).trim() !== "") {
        mark = Number(rawMark);
        if (!Number.isFinite(mark) || mark < 0) return next(new AppError(`${name}: mark must be 0 or more.`, 400));
        if (Math.round(mark * 100) !== mark * 100) return next(new AppError(`${name}: use at most 2 decimal places.`, 400));
        if (Number.isFinite(fullMark) && mark > fullMark) {
          return next(new AppError(`${name}: ${mark} is more than the full mark (${fullMark}).`, 400));
        }
      }

      const remarks = row.remarks === null || row.remarks === undefined ? null : String(row.remarks).trim().slice(0, 255) || null;
      rows.push({ student_id: studentId, mark_obtained: mark, attendance_status: status, remarks });
    }

    let counts;
    try {
      counts = await MarksEntryModel.saveSheet(
        { id: header.id, exam_id: Number(header.exam_id), subject_id: Number(header.subject_id) },
        academicYearId,
        getAuditFields(req),
        rows,
      );
    } catch (error) {
      // uq_marks_entry_student_exam_subject: someone saved the same student at the same moment.
      if ((error as { code?: string })?.code === "23505") {
        return next(new AppError("Some of these marks were just saved by someone else. Reload the sheet and try again.", 409));
      }
      throw error;
    }

    const parts = [
      counts.created ? `${counts.created} added` : "",
      counts.updated ? `${counts.updated} updated` : "",
      counts.cleared ? `${counts.cleared} cleared` : "",
    ].filter(Boolean);

    res.status(200).json({
      success: true,
      message: parts.length
        ? `${header.subject_name} marks saved for ${header.class_name} ${header.section_name}: ${parts.join(", ")}.`
        : "No changes to save.",
      data: { counts },
    });
  },
);
