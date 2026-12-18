import type { NextFunction, Request, Response } from "express";

import {
  ClassRoutineModel,
  type CreateClassRoutinePayload,
  type DayOfWeek,
  type UpdateClassRoutinePayload,
} from "../models/classRoutine.model.js";
import { AppError } from "../utils/AppError.js";
import { catchAsync } from "../utils/catchAsync.js";

type RequestWithUser = Request & {
  user?: {
    academic_year_id?: number | string;
  };
};

const hasOwn = (value: object, key: string): boolean =>
  Object.prototype.hasOwnProperty.call(value, key);

const getAcademicYearId = (req: Request): number => {
  const academicYearId = Number(
    (req as RequestWithUser).user?.academic_year_id,
  );

  if (!Number.isInteger(academicYearId) || academicYearId <= 0) {
    throw new AppError("Current academic session is missing or invalid.", 400);
  }

  return academicYearId;
};

const getId = (value: unknown, fieldName: string): number => {
  const id = Number(value);

  if (!Number.isInteger(id) || id <= 0) {
    throw new AppError(`${fieldName} must be a valid ID.`, 400);
  }

  return id;
};

const getDayOfWeek = (value: unknown): DayOfWeek => {
  const dayOfWeek = Number(value);

  if (!Number.isInteger(dayOfWeek) || dayOfWeek < 1 || dayOfWeek > 6) {
    throw new AppError(
      "Day of week must be a number between 1 (Monday) and 6 (Saturday).",
      400,
    );
  }

  return dayOfWeek as DayOfWeek;
};

const getTime = (value: unknown, fieldName: string): string => {
  if (typeof value !== "string") {
    throw new AppError(`${fieldName} is required.`, 400);
  }

  const time = value.trim();
  const isValidTime = /^([01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.test(time);

  if (!isValidTime) {
    throw new AppError(
      `${fieldName} must use valid 24-hour time, for example 09:30.`,
      400,
    );
  }

  return time;
};

const getNullableId = (value: unknown, fieldName: string): number | null => {
  if (value === undefined || value === null || String(value).trim() === "") {
    return null;
  }

  return getId(value, fieldName);
};

const getNullableText = (value: unknown): string | null => {
  if (value === undefined || value === null) return null;

  const text = String(value).trim();
  return text || null;
};

const getTimeInMinutes = (time: string): number => {
  const [hour, minute] = time.split(":").map(Number);
  return hour * 60 + minute;
};

const validateStartAndEndTime = (startTime: string, endTime: string): void => {
  if (getTimeInMinutes(endTime) <= getTimeInMinutes(startTime)) {
    throw new AppError("End time must be after start time.", 400);
  }
};

const DAY_NAMES = ["", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

const getLimitedText = (value: unknown, fieldName: string, max: number): string | null => {
  const text = getNullableText(value);
  if (text && text.length > max) {
    throw new AppError(`${fieldName} must be within ${max} characters.`, 400);
  }
  return text;
};

type RoutineCheck = {
  academicYearId: number;
  classId: number;
  sectionId: number;
  subjectId: number;
  teacherId: number | null;
  dayOfWeek: number;
  startTime: string;
  endTime: string;
  excludeId?: number;
  /** Only check the teacher when it is new or changed (keeps old periods editable). */
  checkTeacherStatus: boolean;
};

/** Validates a period before it is saved. Throws an AppError with a clear reason. */
const checkRoutine = async (c: RoutineCheck): Promise<void> => {
  validateStartAndEndTime(c.startTime, c.endTime);

  const isValidClassSection = await ClassRoutineModel.isClassSectionValid(c.classId, c.sectionId, c.academicYearId);
  if (!isValidClassSection) {
    throw new AppError("This section is not assigned to the selected class in the current academic session.", 400);
  }

  const subjectOk = await ClassRoutineModel.isSubjectInClassSection(c.subjectId, c.classId, c.sectionId, c.academicYearId);
  if (!subjectOk) {
    throw new AppError("This subject does not belong to the selected class and section, or it is in the trash.", 400);
  }

  if (c.teacherId && c.checkTeacherStatus) {
    const teacher = await ClassRoutineModel.findTeacher(c.teacherId);
    if (!teacher) throw new AppError("Selected teacher was not found.", 400);
    if (!teacher.active) throw new AppError(`${teacher.name} is not an active teacher.`, 400);
  }

  const span = {
    academicYearId: c.academicYearId,
    classId: c.classId,
    sectionId: c.sectionId,
    teacherId: c.teacherId,
    dayOfWeek: c.dayOfWeek,
    startTime: c.startTime,
    endTime: c.endTime,
    excludeId: c.excludeId,
  };

  const classClash = await ClassRoutineModel.findClash("class", span);
  if (classClash) {
    throw new AppError(
      `${classClash.class_name} - Section ${classClash.section_name} already has ${classClash.subject_name} on ${DAY_NAMES[c.dayOfWeek]} from ${classClash.start_time} to ${classClash.end_time}.`,
      409,
    );
  }

  const teacherClash = await ClassRoutineModel.findClash("teacher", span);
  if (teacherClash) {
    throw new AppError(
      `${teacherClash.teacher_name ?? "This teacher"} is already teaching ${teacherClash.subject_name} in ${teacherClash.class_name} - Section ${teacherClash.section_name} on ${DAY_NAMES[c.dayOfWeek]} from ${teacherClash.start_time} to ${teacherClash.end_time}.`,
      409,
    );
  }
};

export class ClassRoutineController {
  static getAll = catchAsync(
    async (req: Request, res: Response, next: NextFunction) => {
      const status = String(req.query.status ?? "all");

      if (status !== "all" && status !== "trash") {
        return next(new AppError("Invalid routine status filter.", 400));
      }

      const classId =
        req.query.class_id === undefined
          ? undefined
          : getId(req.query.class_id, "Class");

      const sectionId =
        req.query.section_id === undefined
          ? undefined
          : getId(req.query.section_id, "Section");

      const dayOfWeek =
        req.query.day_of_week === undefined
          ? undefined
          : getDayOfWeek(req.query.day_of_week);

      const routines = await ClassRoutineModel.findAll(getAcademicYearId(req), {
        status,
        class_id: classId,
        section_id: sectionId,
        day_of_week: dayOfWeek,
      });

      res.status(200).json({
        success: true,
        message: "Routines fetched successfully.",
        data: routines,
      });
    },
  );

  static teacherOptions = catchAsync(async (_req: Request, res: Response) => {
    const teachers = await ClassRoutineModel.activeTeachers();
    res.status(200).json({ success: true, message: "Teachers fetched successfully.", data: teachers });
  });

  static getOne = catchAsync(
    async (req: Request, res: Response, next: NextFunction) => {
      const routine = await ClassRoutineModel.findById(
        getId(req.params.id, "Routine"),
        getAcademicYearId(req),
      );

      if (!routine) {
        return next(new AppError("Routine not found.", 404));
      }

      res.status(200).json({
        success: true,
        message: "Routine fetched successfully.",
        data: routine,
      });
    },
  );

  static create = catchAsync(
    async (req: Request, res: Response, next: NextFunction) => {
      const body = req.body as Record<string, unknown>;
      const academicYearId = getAcademicYearId(req);

      const payload: CreateClassRoutinePayload = {
        class_id: getId(body.class_id, "Class"),
        section_id: getId(body.section_id, "Section"),
        subject_id: getId(body.subject_id, "Subject"),
        teacher_id: getNullableId(body.teacher_id, "Teacher"),
        day_of_week: getDayOfWeek(body.day_of_week),
        start_time: getTime(body.start_time, "Start time"),
        end_time: getTime(body.end_time, "End time"),
        room_number: getLimitedText(body.room_number, "Room", 50),
        remarks: getLimitedText(body.remarks, "Remarks", 500),
      };

      await checkRoutine({
        academicYearId,
        classId: payload.class_id,
        sectionId: payload.section_id,
        subjectId: payload.subject_id,
        teacherId: payload.teacher_id ?? null,
        dayOfWeek: payload.day_of_week,
        startTime: payload.start_time,
        endTime: payload.end_time,
        checkTeacherStatus: true,
      });

      const routine = await ClassRoutineModel.create(payload, academicYearId);

      res.status(201).json({
        success: true,
        message: "Period added.",
        data: routine,
      });
    },
  );

  static update = catchAsync(
    async (req: Request, res: Response, next: NextFunction) => {
      const body = req.body as Record<string, unknown>;
      const routineId = getId(req.params.id, "Routine");
      const academicYearId = getAcademicYearId(req);
      const existingRoutine = await ClassRoutineModel.findById(
        routineId,
        academicYearId,
      );

      if (!existingRoutine) {
        return next(new AppError("Routine not found.", 404));
      }

      const payload: UpdateClassRoutinePayload = {};

      if (hasOwn(body, "class_id")) {
        payload.class_id = getId(body.class_id, "Class");
      }

      if (hasOwn(body, "section_id")) {
        payload.section_id = getId(body.section_id, "Section");
      }

      if (hasOwn(body, "subject_id")) {
        payload.subject_id = getId(body.subject_id, "Subject");
      }

      if (hasOwn(body, "teacher_id")) {
        payload.teacher_id = getNullableId(body.teacher_id, "Teacher");
      }

      if (hasOwn(body, "day_of_week")) {
        payload.day_of_week = getDayOfWeek(body.day_of_week);
      }

      if (hasOwn(body, "start_time")) {
        payload.start_time = getTime(body.start_time, "Start time");
      }

      if (hasOwn(body, "end_time")) {
        payload.end_time = getTime(body.end_time, "End time");
      }

      if (hasOwn(body, "room_number")) {
        payload.room_number = getLimitedText(body.room_number, "Room", 50);
      }

      if (hasOwn(body, "remarks")) {
        payload.remarks = getLimitedText(body.remarks, "Remarks", 500);
      }

      if (Object.keys(payload).length === 0) {
        return next(
          new AppError("At least one field is required to update.", 400),
        );
      }

      const teacherId = payload.teacher_id !== undefined ? payload.teacher_id : existingRoutine.teacher_id;

      await checkRoutine({
        academicYearId,
        classId: payload.class_id ?? existingRoutine.class_id,
        sectionId: payload.section_id ?? existingRoutine.section_id,
        subjectId: payload.subject_id ?? existingRoutine.subject_id,
        teacherId,
        dayOfWeek: payload.day_of_week ?? existingRoutine.day_of_week,
        startTime: payload.start_time ?? existingRoutine.start_time,
        endTime: payload.end_time ?? existingRoutine.end_time,
        excludeId: routineId,
        checkTeacherStatus: payload.teacher_id !== undefined && payload.teacher_id !== existingRoutine.teacher_id,
      });

      const routine = await ClassRoutineModel.update(
        routineId,
        payload,
        academicYearId,
      );

      if (!routine) {
        return next(new AppError("Routine could not be updated.", 404));
      }

      res.status(200).json({
        success: true,
        message: "Period updated.",
        data: routine,
      });
    },
  );

  static delete = catchAsync(
    async (req: Request, res: Response, next: NextFunction) => {
      const routine = await ClassRoutineModel.delete(
        getId(req.params.id, "Routine"),
        getAcademicYearId(req),
      );

      if (!routine) {
        return next(new AppError("Routine not found or already deleted.", 404));
      }

      res.status(200).json({
        success: true,
        message: "Period removed.",
        data: routine,
      });
    },
  );

  static restore = catchAsync(
    async (req: Request, res: Response, next: NextFunction) => {
      const routineId = getId(req.params.id, "Routine");
      const academicYearId = getAcademicYearId(req);
      const trashed = await ClassRoutineModel.findById(routineId, academicYearId, true);

      if (!trashed || !trashed.deleted_at) {
        return next(new AppError("Routine not found in trash.", 404));
      }

      await checkRoutine({
        academicYearId,
        classId: trashed.class_id,
        sectionId: trashed.section_id,
        subjectId: trashed.subject_id,
        teacherId: trashed.teacher_id,
        dayOfWeek: trashed.day_of_week,
        startTime: trashed.start_time,
        endTime: trashed.end_time,
        excludeId: routineId,
        checkTeacherStatus: true,
      });

      const routine = await ClassRoutineModel.restore(routineId, academicYearId);

      if (!routine) {
        return next(new AppError("Routine not found in trash.", 404));
      }

      res.status(200).json({
        success: true,
        message: "Routine restored successfully.",
        data: routine,
      });
    },
  );

  static getMyAssignedRoutine = catchAsync(
    async (req: Request, res: Response, next: NextFunction) => {
      if (!req.user || !req.userId) {
        return next(new AppError("Please login first", 401));
      }

      if (req.user.role !== "teacher") {
        return next(
          new AppError("Only teachers can access their assigned routine", 403),
        );
      }

      const teacherId = req.userId;
      const academicYearId = req.user.academic_year_id;

      if (
        !Number.isInteger(teacherId) ||
        teacherId <= 0 ||
        !Number.isInteger(academicYearId) ||
        academicYearId <= 0
      ) {
        return next(
          new AppError(
            "Unable to get your active academic session. Please login again.",
            401,
          ),
        );
      }

      const routines = await ClassRoutineModel.getMyAssignedRoutine(
        teacherId,
        academicYearId,
      );

      return res.status(200).json({
        status: "success",
        results: routines.length,
        data: routines,
      });
    },
  );

  static hardDelete = catchAsync(
    async (req: Request, res: Response, next: NextFunction) => {
      const isDeleted = await ClassRoutineModel.hardDelete(
        getId(req.params.id, "Routine"),
        getAcademicYearId(req),
      );

      if (!isDeleted) {
        return next(new AppError("Routine not found in trash.", 404));
      }

      res.status(200).json({
        success: true,
        message: "Routine permanently deleted successfully.",
      });
    },
  );
}
