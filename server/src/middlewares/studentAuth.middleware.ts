import { Response, NextFunction, Request } from "express";
import { query } from "../db/query.js";
import jwt, { JwtPayload } from "jsonwebtoken";
import { AppError } from "../utils/AppError.js";
import { catchAsync } from "../utils/catchAsync.js";
import { StudentModel } from "../models/student.model.js";
import { TeacherModel } from "../models/teachers.model.js";
import { UserModel } from "../models/user.model.js";

export interface StudentAccessTokenPayload {
  id: number;
  student_code: string;
  role: "student";
}

export const STUDENT_ACCESS_TOKEN_COOKIE = "student_authtoken";
export const STUDENT_REFRESH_TOKEN_COOKIE = "student_refreshtoken";

export const isStudentAuthenticated = catchAsync(
  async (req: Request, res: Response, next: NextFunction) => {
    const token = req.cookies?.[STUDENT_ACCESS_TOKEN_COOKIE];

    if (!token) {
      return next(new AppError("Please login first", 401));
    }

    const jwtSecret = process.env.JWT_SECRET;

    if (!jwtSecret) {
      return next(new AppError("JWT secret is missing", 500));
    }

    let decoded: StudentAccessTokenPayload;

    try {
      decoded = jwt.verify(token, jwtSecret) as StudentAccessTokenPayload;
    } catch {
      return next(new AppError("Session expired, please login again", 401));
    }

    if (decoded.role !== "student") {
      return next(new AppError("Invalid session", 401));
    }

    const student = await StudentModel.findById(decoded.id);

    if (!student) {
      return next(new AppError("Student no longer exists", 401));
    }

    if (!student.is_active || student.status !== "active") {
      return next(new AppError("Student account is not active", 403));
    }

        // The portal has no session picker: show the school's default session.
    const enrolment = (
      await query<{ class_name: string; section_name: string; roll_no: number | null; session_name: string }>(
        `SELECT c.class_name, sec.name AS section_name, scr.roll_no, ses.name AS session_name
           FROM student_class_relation scr
           JOIN academic_session ses ON ses.id = scr.academic_year_id AND ses.default_session = TRUE
           JOIN class_section_relation csr ON csr.id = scr.class_section_id
           JOIN classes c ON c.id = csr.class_id
           JOIN section sec ON sec.id = csr.section_id
          WHERE scr.student_id = $1 AND scr.deleted_at IS NULL
          LIMIT 1`,
        [student.id],
      )
    ).rows[0];

    req.student = {
      id: student.id,
      student_code: student.student_code,
      first_name: student.first_name,
      last_name: student.last_name,
      email: student.email,
      phone: student.phone,
      profile_image:
        typeof student.meta?.profile_image === "string" && student.meta.profile_image
                    ? student.meta.profile_image
          : null,
      class_name: enrolment?.class_name ?? null,
      section_name: enrolment?.section_name ?? null,
      roll_no: enrolment?.roll_no ?? null,
      session_name: enrolment?.session_name ?? null,
    };

    next();
  },
);

export const setAttended = catchAsync(
  async (req: any, res: Response, next: NextFunction) => {
    const token = req.cookies?.authtoken;

    if (!token) {
      return next(new AppError("Please login first", 401));
    }

    const jwtSecret = process.env.JWT_SECRET;

    if (!jwtSecret) {
      return next(new AppError("JWT secret is missing", 500));
    }

    const decoded = jwt.verify(token, jwtSecret) as JwtPayload;
    if (decoded.role == "admin") req.admin_id = decoded.id;
    if (decoded.role == "teacher") req.teacher_id = decoded.id;
    req.academic_year_id= decoded.academic_year_id,
    next();
  },
);


