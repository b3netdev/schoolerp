import { Request, Response, NextFunction } from "express";
import {
  StudentClassRelationModel,
  StudentClassRelationPayload,
  StudentClassRelationStatusFilter,
  StudentClassRelationUpdatePayload,
  DuplicateStudentEnrollmentError,
    InvalidStudentClassReferenceError,
  RollNumberTakenError,
  MAX_ROLL_NO,
} from "../models/student-class-relation.model.js";
import { catchAsync } from "../utils/catchAsync.js";
import { AppError } from "../utils/AppError.js";

const VALID_STATUS_FILTERS: StudentClassRelationStatusFilter[] = [
  "all",
  "trash",
];

const parseStatusFilter = (
  value: unknown,
): StudentClassRelationStatusFilter => {
  return VALID_STATUS_FILTERS.includes(
    value as StudentClassRelationStatusFilter,
  )
    ? (value as StudentClassRelationStatusFilter)
    : "all";
};

const handleKnownModelErrors = (
  error: unknown,
  next: NextFunction,
): void => {
    if (error instanceof RollNumberTakenError) {
    next(new AppError(error.message, 409));
    return;
  }

  if (error instanceof DuplicateStudentEnrollmentError) {
    next(new AppError(error.message, 409));
    return;
  }

  if (error instanceof InvalidStudentClassReferenceError) {
    next(new AppError(error.message, 400));
    return;
  }

  next(error);
};

/**
 * Reads an optional roll number. undefined = not given (server picks one);
 * throws AppError for anything that isn't a whole number 1–MAX_ROLL_NO.
 */
const readRollNo = (value: unknown): number | undefined => {
  if (value === undefined || value === null || value === "") return undefined;
  const roll = Number(value);
  if (!Number.isInteger(roll) || roll < 1 || roll > MAX_ROLL_NO) {
    throw new AppError(`Roll number must be a whole number from 1 to ${MAX_ROLL_NO}.`, 400);
  }
  return roll;
};

export class StudentClassRelationController {
  static getAll = catchAsync(
    async (req: Request, res: Response, next: NextFunction) => {
      const status = parseStatusFilter(req.query.status);
      const relations = await StudentClassRelationModel.findByStatus(status);

      res.status(200).json({
        success: true,
        count: relations.length,
        message: "Student class relations fetched successfully.",
        data: relations,
      });
    },
  );

  static getById = catchAsync(
    async (req: Request, res: Response, next: NextFunction) => {
      const id = Number(req.params.id);

      if (!id || Number.isNaN(id)) {
        return next(new AppError("Invalid relation ID.", 400));
      }

      const relation = await StudentClassRelationModel.findById(id);

      if (!relation) {
        return next(new AppError("Student class relation not found.", 404));
      }

      res.status(200).json({
        success: true,
        message: "Student class relation fetched successfully.",
        data: relation,
      });
    },
  );

  static create = catchAsync(
    async (req: Request, res: Response, next: NextFunction) => {
      const { student_id, class_section_id } =
        req.body as StudentClassRelationPayload;

      const studentId = Number(student_id);
      const classSectionId = Number(class_section_id);

      if (!studentId || Number.isNaN(studentId)) {
        return next(new AppError("Student is required.", 400));
      }

      if (!classSectionId || Number.isNaN(classSectionId)) {
        return next(new AppError("Class & section is required.", 400));
      }

            const rollNo = readRollNo(req.body.roll_no);

      try {
        const relation = await StudentClassRelationModel.create({
          student_id: studentId,
          class_section_id: classSectionId,
          roll_no: rollNo,
        });

        res.status(201).json({
          success: true,
                    message: relation.roll_no ? `Student enrolled with roll ${relation.roll_no}.` : "Student enrolled. No roll number yet: set one with Edit.",
          data: relation,
        });
      } catch (error) {
        handleKnownModelErrors(error, next);
      }
    },
  );

  static update = catchAsync(
    async (req: Request, res: Response, next: NextFunction) => {
      const id = Number(req.body.id);

      if (!id || Number.isNaN(id)) {
        return next(new AppError("Invalid relation ID.", 400));
      }

            const { class_section_id } =
        req.body as StudentClassRelationUpdatePayload;

      const classSectionId =
        class_section_id === undefined || class_section_id === null || (class_section_id as unknown) === ""
          ? undefined
          : Number(class_section_id);
      const rollNo = readRollNo(req.body.roll_no);

      if (classSectionId !== undefined && (!classSectionId || Number.isNaN(classSectionId))) {
        return next(new AppError("Invalid class & section.", 400));
      }
      if (classSectionId === undefined && rollNo === undefined) {
        return next(new AppError("Nothing to update: send a class & section or a roll number.", 400));
      }

      try {
        const relation = await StudentClassRelationModel.update(id, {
          class_section_id: classSectionId,
          roll_no: rollNo,
        });

        if (!relation) {
          return next(new AppError("Student class relation not found.", 404));
        }

        res.status(200).json({
          success: true,
                    message: `Saved. Roll ${relation.roll_no ?? "—"} in ${relation.class_name} ${relation.section_name}.`,
          data: relation,
        });
      } catch (error) {
        handleKnownModelErrors(error, next);
      }
    },
  );

    static renumber = catchAsync(
    async (req: Request, res: Response, next: NextFunction) => {
      const classSectionId = Number(req.params.classSectionId);

      if (!classSectionId || Number.isNaN(classSectionId)) {
        return next(new AppError("Invalid class & section.", 400));
      }

      try {
        const count = await StudentClassRelationModel.renumberSection(classSectionId);
        res.status(200).json({
          success: true,
          message: count
            ? `Renumbered ${count} student${count === 1 ? "" : "s"} A–Z (roll 1 to ${count}).`
            : "No students in this section to number.",
          data: { count },
        });
      } catch (error) {
        handleKnownModelErrors(error, next);
      }
    },
  );

  static delete = catchAsync(
    async (req: Request, res: Response, next: NextFunction) => {
      const id = Number(req.params.id);

      if (!id || Number.isNaN(id)) {
        return next(new AppError("Invalid relation ID.", 400));
      }

      const relation = await StudentClassRelationModel.delete(id);

      if (!relation) {
        return next(new AppError("Student class relation not found.", 404));
      }

      res.status(200).json({
        success: true,
        message: "Student class relation moved to trash successfully.",
        data: relation,
      });
    },
  );

  static restore = catchAsync(
    async (req: Request, res: Response, next: NextFunction) => {
      const id = Number(req.params.id);

      if (!id || Number.isNaN(id)) {
        return next(new AppError("Invalid relation ID.", 400));
      }

      try {
        const relation = await StudentClassRelationModel.restore(id);

        if (!relation) {
          return next(
            new AppError("Student class relation not found in trash.", 404),
          );
        }

        res.status(200).json({
          success: true,
          message: "Student class relation restored successfully.",
          data: relation,
        });
      } catch (error) {
        handleKnownModelErrors(error, next);
      }
    },
  );

  static hardDelete = catchAsync(
    async (req: Request, res: Response, next: NextFunction) => {
      const id = Number(req.params.id);

      if (!id || Number.isNaN(id)) {
        return next(new AppError("Invalid relation ID.", 400));
      }

      const deleted = await StudentClassRelationModel.hardDelete(id);

      if (!deleted) {
        return next(new AppError("Student class relation not found.", 404));
      }

      res.status(200).json({
        success: true,
        message: "Student class relation permanently deleted successfully.",
      });
    },
  );
}
