import { NextFunction, Request, Response } from "express";
import multer from "multer";
import bcrypt from "bcrypt";
import { assertPasswordLength, getPasswordMinLength } from "../utils/appSettings.js";

import jwt from "jsonwebtoken";

import {
  TEACHER_PRIVATE_FIELDS,
  TeacherModel,
  type TeacherDuties,
  TeacherPayload,
  TeacherUpdatePayload,
} from "../models/teachers.model.js";

import { SettingsModel } from "../models/settings.model.js";

import { AcademicSessionModel } from "../models/AcademicSession.model.js";
import { AppError } from "../utils/AppError.js";
import { catchAsync } from "../utils/catchAsync.js";
import {
  parseTeacherBulkRows,
  validateTeacherBulkRow,
} from "../utils/teacherBulkUpload.js";
import { teacherPhotoUpload } from "../middlewares/teacherPhotoUpload.middleware.js";

export const uploadTeacherBulkFile = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const allowedExtensions = [".csv", ".xls", ".xlsx"];
    const extension = file.originalname.split(".").pop()?.toLowerCase();

    if (
      file.mimetype.includes("spreadsheet") ||
      file.mimetype.includes("csv") ||
      (extension && allowedExtensions.includes(`.${extension}`))
    ) {
      cb(null, true);
      return;
    }

    cb(new AppError("Only .csv, .xls, and .xlsx files are allowed", 400));
  },
}).single("file");

type TeacherStatusFilter = "all" | "active" | "inactive" | "resigned" | "trash";

type AutoEmployeeCodeRules = {
  generationType: "auto";
  requiredLength: number;
  prefix: string;
};

type ManualEmployeeCodeRules = {
  generationType: "manual";
  requiredLength: number;
  prefix: string;
};

type EmployeeCodeRules = AutoEmployeeCodeRules | ManualEmployeeCodeRules;

type PostgreSQLError = Error & {
  code?: string;
  constraint?: string;
};

const EMPLOYEE_CODE_MAXIMUM_ATTEMPTS = 20;

/**
 * Clean normal string values.
 */
const cleanString = (value?: string | null): string | undefined => {
  if (typeof value !== "string") {
    return undefined;
  }

  const trimmedValue = value.trim();

  return trimmedValue || undefined;
};

const cleanPassword = (value?: string | null): string | undefined => {
  if (typeof value !== "string" || value.trim() === "") {
    return undefined;
  }

  return value;
};

const cleanNumber = (
  value: number | string | undefined | null,
  fieldName: string,
): number | undefined => {
  if (value === undefined || value === null || value === "") {
    return undefined;
  }

  const numberValue = Number(value);

  if (!Number.isFinite(numberValue)) {
    throw new AppError(`${fieldName} must be a valid number`, 400);
  }

  return numberValue;
};

/**
 * Employee code settings.
 */
const getEmployeeCodeRules = async (): Promise<EmployeeCodeRules> => {
  const userSettings = await SettingsModel.findByGroup("users");

  const generationSetting = userSettings.find(
    (setting) => setting.key === "employee_code_generated_by",
  );

  const lengthSetting = userSettings.find(
    (setting) => setting.key === "employee_code_length",
  );

  const prefixSetting = userSettings.find(
    (setting) => setting.key === "employee_code_prefix",
  );

  if (!generationSetting) {
    throw new AppError(
      "Employee code generation setting is not configured",
      500,
    );
  }

  if (!lengthSetting) {
    throw new AppError("Employee code length setting is not configured", 500);
  }

  if (!prefixSetting) {
    throw new AppError("Employee code prefix setting is not configured", 500);
  }

  const generationType = String(generationSetting.value ?? "")
    .trim()
    .toLowerCase();

  if (generationType !== "auto" && generationType !== "manual") {
    throw new AppError(
      "Employee code generation setting must be auto or manual",
      500,
    );
  }

  const requiredLength = Number(lengthSetting.value);

  if (!Number.isInteger(requiredLength) || requiredLength <= 0) {
    throw new AppError(
      "Employee code length setting must be a positive integer",
      500,
    );
  }

  const prefix = String(prefixSetting.value ?? "")
    .trim()
    .toUpperCase();

  if (!prefix) {
    throw new AppError("Employee code prefix cannot be empty", 500);
  }

  if (generationType === "auto") {
    return {
      generationType: "auto",
      requiredLength,
      prefix,
    };
  }

  return {
    generationType: "manual",
    requiredLength,
    prefix,
  };
};

/**
 * Manual employee code.
 */
const buildManualEmployeeCode = (
  employeeCode: string | undefined,
  rules: ManualEmployeeCodeRules,
): string => {
  const numericCode = cleanString(employeeCode);

  if (!numericCode) {
    throw new AppError(
      "Employee code is required when manual generation is enabled",
      400,
    );
  }

  if (!/^\d+$/.test(numericCode)) {
    throw new AppError("Employee code must contain numbers only", 400);
  }

  if (numericCode.length !== rules.requiredLength) {
    throw new AppError(
      `Employee code must contain exactly ${rules.requiredLength} digits`,
      400,
    );
  }

  return `${rules.prefix}${numericCode}`;
};

/**
 * Auto employee code.
 */
const autoEmpcodeGeneration = async (
  rules: AutoEmployeeCodeRules,
): Promise<string> => {
  const totalLength = rules.prefix.length + rules.requiredLength;

  for (
    let attempt = 1;
    attempt <= EMPLOYEE_CODE_MAXIMUM_ATTEMPTS;
    attempt += 1
  ) {
    const generatedEmployeeCode = await TeacherModel.generateEmployeeCode(
      rules.prefix,
      totalLength,
    );

    const alreadyExists = await TeacherModel.alreadyExists(
      "employee_code",
      generatedEmployeeCode,
    );

    if (!alreadyExists) {
      return generatedEmployeeCode;
    }
  }

  throw new AppError("Unable to generate a unique employee code", 500);
};

/**
 * Validate teacher status.
 */
const validateTeacherStatus = (status?: string): string | undefined => {
  const cleanedStatus = cleanString(status)?.toLowerCase();

  if (!cleanedStatus) {
    return undefined;
  }

  const allowedStatuses = ["active", "inactive", "resigned"];

  if (!allowedStatuses.includes(cleanedStatus)) {
    throw new AppError(
      "Teacher status must be active, inactive, or resigned",
      400,
    );
  }

  return cleanedStatus;
};


const buildCreatePayload = (
  data: TeacherPayload,
  finalEmployeeCode: string,
): TeacherPayload => {
  const cleanedFirstName = cleanString(data.first_name);

  if (!cleanedFirstName) {
    throw new AppError("First name is required", 400);
  }

  const cleanedExperienceYears = cleanNumber(
    data.experience_years,
    "Experience years",
  );

  if (cleanedExperienceYears !== undefined && cleanedExperienceYears < 0) {
    throw new AppError("Experience years cannot be negative", 400);
  }

  const cleanedBasicSalary = cleanNumber(data.basic_salary, "Basic salary");

  if (cleanedBasicSalary !== undefined && cleanedBasicSalary < 0) {
    throw new AppError("Basic salary cannot be negative", 400);
  }

  const password = cleanPassword(data.password);

  return {
    first_name: cleanedFirstName,

    last_name: cleanString(data.last_name),

    employee_code: finalEmployeeCode,

    /**
     * Optional.
     * Model handles hashing.
     */
    password,

    email: cleanString(data.email)?.toLowerCase(),

    phone: cleanString(data.phone),

    alternate_phone: cleanString(data.alternate_phone),

    gender: cleanString(data.gender)?.toLowerCase(),

    date_of_birth: cleanString(data.date_of_birth),

    blood_group: cleanString(data.blood_group)?.toUpperCase(),

    marital_status: cleanString(data.marital_status)?.toLowerCase(),

    current_address: cleanString(data.current_address),

    permanent_address: cleanString(data.permanent_address),

    city: cleanString(data.city),

    state: cleanString(data.state),

    country: cleanString(data.country),

    pincode: cleanString(data.pincode),

    qualification: cleanString(data.qualification),

    specialization: cleanString(data.specialization),

    experience_years: cleanedExperienceYears,

    joining_date: cleanString(data.joining_date),

    employment_type: cleanString(data.employment_type)?.toLowerCase(),

    status: validateTeacherStatus(data.status) || "active",

    basic_salary: cleanedBasicSalary,

    bank_name: cleanString(data.bank_name),

    bank_account_number: cleanString(data.bank_account_number),

    ifsc_code: cleanString(data.ifsc_code)?.toUpperCase(),

    pan_number: cleanString(data.pan_number)?.toUpperCase(),

    emergency_contact_name: cleanString(data.emergency_contact_name),

    emergency_contact_phone: cleanString(data.emergency_contact_phone),

    emergency_contact_relation: cleanString(data.emergency_contact_relation),

    profile_image: cleanString(data.profile_image),

    remarks: cleanString(data.remarks),
  };
};

/** Optional text fields: present-but-empty in an update means "clear it". */
const OPTIONAL_TEXT: Array<[keyof TeacherUpdatePayload, ((v: string) => string)?]> = [
  ["last_name"],
  ["email", (v) => v.toLowerCase()],
  ["phone"],
  ["alternate_phone"],
  ["gender", (v) => v.toLowerCase()],
  ["date_of_birth"],
  ["blood_group", (v) => v.toUpperCase()],
  ["marital_status", (v) => v.toLowerCase()],
  ["current_address"],
  ["permanent_address"],
  ["city"],
  ["state"],
  ["country"],
  ["pincode"],
  ["qualification"],
  ["specialization"],
  ["joining_date"],
  ["employment_type", (v) => v.toLowerCase()],
  ["bank_name"],
  ["bank_account_number"],
  ["ifsc_code", (v) => v.toUpperCase()],
  ["pan_number", (v) => v.toUpperCase()],
  ["emergency_contact_name"],
  ["emergency_contact_phone"],
  ["emergency_contact_relation"],
  ["remarks"],
];

const buildUpdatePayload = (
  data: TeacherUpdatePayload,
  finalEmployeeCode?: string,
): TeacherUpdatePayload => {
  const body = data as Record<string, unknown>;
  const has = (key: string) => Object.prototype.hasOwnProperty.call(body, key);
  const payload: TeacherUpdatePayload = {};

  if (has("first_name")) {
    const firstName = cleanString(data.first_name ?? undefined);
    if (!firstName) throw new AppError("First name is required", 400);
    payload.first_name = firstName;
  }

  if (finalEmployeeCode) payload.employee_code = finalEmployeeCode;

  for (const [key, transform] of OPTIONAL_TEXT) {
    if (!has(key)) continue;
    const value = cleanString(body[key] as string | null | undefined);
    (payload as Record<string, unknown>)[key] = value === undefined ? null : transform ? transform(value) : value;
  }

  if (has("experience_years")) {
    const years = cleanNumber(data.experience_years ?? undefined, "Experience years");
    if (years !== undefined && years < 0) throw new AppError("Experience years cannot be negative", 400);
    payload.experience_years = years ?? null;
  }

  if (has("basic_salary")) {
    const salary = cleanNumber(data.basic_salary ?? undefined, "Basic salary");
    if (salary !== undefined && salary < 0) throw new AppError("Basic salary cannot be negative", 400);
    payload.basic_salary = salary ?? null;
  }

  if (has("status") && cleanString(data.status ?? undefined)) {
    payload.status = validateTeacherStatus(data.status ?? undefined);
  }

  // "" removes the photo; a path replaces it.
  if (has("profile_image")) {
    payload.profile_image = cleanString(data.profile_image ?? undefined) ?? "";
  }

  const password = cleanPassword(data.password);
  if (password) payload.password = password;

  return payload;
};

const todayYmd = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

const isYmd = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(new Date(`${v}T00:00:00`).getTime());

/**
 * Format checks shared by create and update. Only checks fields that carry a value.
 * `existing` supplies stored dates so DOB/joining can be compared on partial updates.
 */
const validateTeacherFields = (
  p: TeacherPayload | TeacherUpdatePayload,
  existing?: { date_of_birth?: string | null; joining_date?: string | null },
) => {
  if (p.first_name && p.first_name.length > 100) throw new AppError("First name must be within 100 characters", 400);
  if (p.last_name && p.last_name.length > 100) throw new AppError("Last name must be within 100 characters", 400);
  if (p.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(p.email)) throw new AppError("Enter a valid email address", 400);

  for (const [key, label] of [
    ["phone", "Phone"],
    ["alternate_phone", "Alternate phone"],
    ["emergency_contact_phone", "Emergency contact phone"],
  ] as const) {
    const value = p[key];
    if (value && !/^\+?[0-9][0-9\s-]{8,15}$/.test(value)) {
      throw new AppError(`${label} must be a valid phone number (10 digits, optional country code)`, 400);
    }
  }
  if (p.phone && p.alternate_phone && p.phone.replace(/\D/g, "") === p.alternate_phone.replace(/\D/g, "")) {
    throw new AppError("Alternate phone must be different from the phone number", 400);
  }

  if (p.pincode && !/^[0-9]{6}$/.test(p.pincode)) throw new AppError("Pincode must be 6 digits", 400);
  if (p.pan_number && !/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(p.pan_number)) {
    throw new AppError("PAN must look like ABCDE1234F", 400);
  }
  if (p.ifsc_code && !/^[A-Z]{4}0[A-Z0-9]{6}$/.test(p.ifsc_code)) {
    throw new AppError("IFSC must look like SBIN0001234", 400);
  }
  if (p.bank_account_number && !/^[0-9]{9,18}$/.test(p.bank_account_number)) {
    throw new AppError("Bank account number must be 9 to 18 digits", 400);
  }
  if (p.gender && !["male", "female", "other"].includes(p.gender)) throw new AppError("Gender must be male, female or other", 400);
  if (p.employment_type && !["full_time", "part_time", "contract", "temporary"].includes(p.employment_type)) {
    throw new AppError("Employment type must be full time, part time, contract or temporary", 400);
  }
  if (p.experience_years != null && p.experience_years > 60) throw new AppError("Experience years looks too high", 400);

  const today = todayYmd();
  const dob = p.date_of_birth !== undefined ? p.date_of_birth : existing?.date_of_birth;
  const joining = p.joining_date !== undefined ? p.joining_date : existing?.joining_date;

  if (p.date_of_birth) {
    if (!isYmd(p.date_of_birth)) throw new AppError("Date of birth must be a valid date", 400);
    const [y, m, d] = p.date_of_birth.split("-").map(Number);
    const adult = `${y + 18}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    if (adult > today) throw new AppError("Teacher must be at least 18 years old", 400);
  }
  if (p.joining_date) {
    if (!isYmd(p.joining_date)) throw new AppError("Joining date must be a valid date", 400);
    const [y, m, d] = today.split("-").map(Number);
    const limit = `${y + 1}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    if (p.joining_date > limit) throw new AppError("Joining date can't be more than a year from today", 400);
  }
  if (dob && joining && joining <= dob) throw new AppError("Joining date must be after the date of birth", 400);
};

/** 409 with a clear reason when email / phone is used by another teacher. */
const ensureUniqueContact = async (p: TeacherPayload | TeacherUpdatePayload, excludeId?: number) => {
  for (const field of ["email", "phone"] as const) {
    const value = p[field];
    if (!value) continue;
    const other = await TeacherModel.findByUnique(field, value, excludeId);
    if (other) {
      throw new AppError(
        `${field === "email" ? "Email" : "Phone"} ${value} is already used by ${other.name}${other.trashed ? " (in the trash)" : ""}.`,
        409,
      );
    }
  }
};

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** Readable list of what a teacher is still responsible for, or "" if nothing. */
const describeDuties = (d: TeacherDuties): string => {
  const parts: string[] = [];
  if (d.periods) parts.push(`${plural(d.periods, "timetable period")} (Class Routine)`);
  if (d.class_teacher_of.length) parts.push(`class teacher of ${d.class_teacher_of.join(", ")} (Classes)`);
  if (d.open_exam_assignments) parts.push(`${plural(d.open_exam_assignments, "open exam assignment")} (Exam Assign)`);
  return parts.join("; ");
};

const sessionYear = (req: Request): number | null => {
  const id = Number((req as Request & { user?: { academic_year_id?: number } }).user?.academic_year_id);
  return Number.isInteger(id) && id > 0 ? id : null;
};

/** Hide HR / personal fields from anyone who is not an admin. */
const forViewer = <T extends object>(req: Request, teacher: T): T => {
  if ((req as Request & { user?: { role?: string } }).user?.role === "admin") return teacher;
  const copy = { ...teacher } as Record<string, unknown>;
  for (const key of TEACHER_PRIVATE_FIELDS) delete copy[key];
  return copy as T;
};


export class TeacherController {
  static login = catchAsync(
    async (req: Request, res: Response, next: NextFunction) => {
      const employeeCode = cleanString(req.body?.employee_code)?.toUpperCase();

      const password = cleanPassword(req.body?.password);

      if (!employeeCode || !password) {
        return next(
          new AppError("Employee code and password are required", 400),
        );
      }

      /**
       * Login-specific model function.
       *
       * This function returns password hash.
       */
      const teacher =
        await TeacherModel.findByEmployeeCodeForLogin(employeeCode);

      /**
       * Teacher not found
       * OR teacher doesn't have password yet.
       */
      if (!teacher || !teacher.password) {
        return next(new AppError("Invalid employee code or password", 401));
      }

      /**
       * Teacher must be active.
       */
      if (teacher.status !== "active") {
        return next(new AppError("Teacher account is not active", 403));
      }

      /**
       * bcrypt.compare happens inside model.
       */
      const isPasswordValid = await TeacherModel.comparePassword(
        password,
        teacher.password,
      );

      if (!isPasswordValid) {
        return next(new AppError("Invalid employee code or password", 401));
      }

      const jwtSecret = process.env.JWT_SECRET;

      if (!jwtSecret) {
        return next(new AppError("JWT secret is not configured", 500));
      }

      /**
       * The active academic session is saved in the JWT.
       * Every protected request can then use req.user.academic_year_id.
       */
      const defaultSession = await AcademicSessionModel.getDefaultSession();

      if (!defaultSession) {
        return next(
          new AppError(
            "No default academic session has been configured. Please contact the administrator.",
            400,
          ),
        );
      }

      /**
       * Generate JWT.
       */
      const token = jwt.sign(
        {
          id: teacher.id,

          employee_code: teacher.employee_code,

          email: teacher.email ?? undefined,

          role: "teacher",

          default_academic_session: defaultSession.name,

          academic_year_id: defaultSession.id,
        },
        jwtSecret,
        {
          expiresIn: "1d",
        },
      );

      res.cookie("authtoken", token, {
        httpOnly: true,

        secure: process.env.NODE_ENV === "production",

        sameSite: "lax",

        maxAge: 24 * 60 * 60 * 1000,
      });

      /**
       * NEVER return password/hash.
       */
      return res.status(200).json({
        success: true,

        message: "Teacher logged in successfully",

        data: {
          id: teacher.id,

          employee_code: teacher.employee_code,

          first_name: teacher.first_name,

          last_name: teacher.last_name,

          email: teacher.email,

          profile_image: teacher.profile_image,

          role: "teacher",

          default_academic_session: defaultSession.name,

          academic_year_id: defaultSession.id,
        },
      });
    },
  );

  static findAll = catchAsync(
    async (req: Request, res: Response, next: NextFunction) => {
      const statusParam = req.query.status;
      const pageParam = req.query.page;
      const limitParam = req.query.limit;

      let status: TeacherStatusFilter = "all";

      if (typeof statusParam === "string" && statusParam.trim() !== "") {
        const normalizedStatus = statusParam.trim().toLowerCase();

        const allowedStatuses: TeacherStatusFilter[] = [
          "all",
          "active",
          "inactive",
          "resigned",
          "trash",
        ];

        if (
          !allowedStatuses.includes(normalizedStatus as TeacherStatusFilter)
        ) {
          return next(new AppError("Invalid teacher status filter", 400));
        }

        status = normalizedStatus as TeacherStatusFilter;
      }

      const pageValue = Number(Array.isArray(pageParam) ? pageParam[0] : pageParam ?? "1");
      const limitValue = Number(Array.isArray(limitParam) ? limitParam[0] : limitParam ?? "10");

      const page = Number.isInteger(pageValue) && pageValue > 0 ? pageValue : 1;
      // Pick lists ask for everyone (e.g. limit=1000): cap rather than fall back to 10.
      const limit = Number.isInteger(limitValue) && limitValue > 0 ? Math.min(limitValue, 500) : 10;
      const search = typeof req.query.search === "string" ? req.query.search.slice(0, 100) : "";

            const focusValue = Number(req.query.focus_id);
      const focusId = Number.isInteger(focusValue) && focusValue > 0 ? focusValue : null;

      const result = await TeacherModel.findAll(status, page, limit, search, sessionYear(req), focusId);

      return res.status(200).json({
        success: true,
        message: "Teachers fetched successfully",
        data: { ...result, teachers: result.teachers.map((t) => forViewer(req, t)) },
      });
    },
  );

  static findById = catchAsync(
    async (req: Request, res: Response, next: NextFunction) => {
      const id = Number(req.params.id);

      if (!Number.isInteger(id) || id <= 0) {
        return next(new AppError("Invalid teacher ID", 400));
      }

      const teacher = await TeacherModel.findById(id);

      if (!teacher) {
        return next(new AppError("Teacher not found", 404));
      }

      return res.status(200).json({
        success: true,
        message: "Teacher fetched successfully",
        data: forViewer(req, teacher),
      });
    },
  );

  
  static create = catchAsync(
    async (req: Request, res: Response, next: NextFunction) => {
      const requestData = req.body as TeacherPayload;

      const employeeCodeRules = await getEmployeeCodeRules();

      let finalEmployeeCode: string;

      if (employeeCodeRules.generationType === "manual") {
        finalEmployeeCode = buildManualEmployeeCode(
          requestData.employee_code,
          employeeCodeRules,
        );

        const codeOwner = await TeacherModel.findByUnique("employee_code", finalEmployeeCode, undefined);

        if (codeOwner) {
          return next(
            new AppError(
              `Employee code ${finalEmployeeCode} is already used by ${codeOwner.name}${codeOwner.trashed ? " (in the trash)" : ""}.`,
              409,
            ),
          );
        }
      } else {
        finalEmployeeCode = await autoEmpcodeGeneration(employeeCodeRules);
      }

            const createPayload = buildCreatePayload(requestData, finalEmployeeCode);
      if (createPayload.password) await assertPasswordLength(String(createPayload.password));
      validateTeacherFields(createPayload);
      await ensureUniqueContact(createPayload);

      try {
        /**
         * Model conditionally hashes password.
         */
        const teacher = await TeacherModel.create(createPayload);

        return res.status(201).json({
          success: true,
          message: `${createPayload.first_name} added with code ${createPayload.employee_code}`,
          data: teacher,
        });
      } catch (error) {
        const postgresError = error as PostgreSQLError;

        if (postgresError.code === "23505") {
          return next(
            new AppError("A unique teacher value already exists", 409),
          );
        }

        throw error;
      }
    },
  );

 
  static update = catchAsync(
    async (req: Request, res: Response, next: NextFunction) => {
      const id = Number(req.body.id);

      if (!Number.isInteger(id) || id <= 0) {
        return next(new AppError("Invalid teacher ID", 400));
      }

      const existingTeacher = await TeacherModel.findById(id);

      if (!existingTeacher) {
        return next(new AppError("Teacher not found", 404));
      }

      const requestData = req.body as TeacherUpdatePayload & {
        id: number;
      };

      let finalEmployeeCode: string | undefined;

      const employeeCodeWasProvided = Object.prototype.hasOwnProperty.call(
        req.body,
        "employee_code",
      );

      if (employeeCodeWasProvided) {
        const employeeCodeRules = await getEmployeeCodeRules();

        if (employeeCodeRules.generationType === "manual") {
          finalEmployeeCode = buildManualEmployeeCode(
            requestData.employee_code ?? undefined,
            employeeCodeRules,
          );

          const codeOwner = await TeacherModel.findByUnique("employee_code", finalEmployeeCode, id);

        if (codeOwner) {
          return next(
            new AppError(
              `Employee code ${finalEmployeeCode} is already used by ${codeOwner.name}${codeOwner.trashed ? " (in the trash)" : ""}.`,
              409,
            ),
          );
        }
        }
      }

            const updatePayload = buildUpdatePayload(requestData, finalEmployeeCode);
      if (updatePayload.password) await assertPasswordLength(String(updatePayload.password));
      validateTeacherFields(updatePayload, existingTeacher);
      await ensureUniqueContact(updatePayload, id);

      // Marking a teacher inactive/resigned must not leave classes without a teacher.
      const yearId = sessionYear(req);
      if (
        yearId &&
        updatePayload.status &&
        updatePayload.status !== "active" &&
        existingTeacher.status === "active"
      ) {
        const pending = describeDuties(await TeacherModel.duties(id, yearId));
        if (pending) {
          return next(
            new AppError(`Reassign these first, then change the status: ${pending}.`, 409),
          );
        }
      }

      
      const hasAtLeastOneUpdate = Object.values(updatePayload).some(
        (value) => value !== undefined,
      );

      if (!hasAtLeastOneUpdate) {
        return next(
          new AppError(
            "At least one valid field is required to update teacher",
            400,
          ),
        );
      }

      try {
        const teacher = await TeacherModel.update(id, updatePayload);

        if (!teacher) {
          return next(new AppError("Teacher not found", 404));
        }

        // Clean up the old uploaded photo when it was replaced or removed.
        const previousPhoto = existingTeacher.profile_image;
        if (
          updatePayload.profile_image !== undefined &&
          previousPhoto &&
          previousPhoto !== updatePayload.profile_image
        ) {
          await teacherPhotoUpload.deleteStored(previousPhoto);
        }

        return res.status(200).json({
          success: true,
          message: "Teacher updated successfully",
          data: teacher,
        });
      } catch (error) {
        const postgresError = error as PostgreSQLError;

        if (postgresError.code === "23505") {
          return next(
            new AppError("A unique teacher value already exists", 409),
          );
        }

        throw error;
      }
    },
  );

 
  static delete = catchAsync(
    async (req: Request, res: Response, next: NextFunction) => {
      const id = Number(req.params.id);

      if (!Number.isInteger(id) || id <= 0) {
        return next(new AppError("Invalid teacher ID", 400));
      }

      const yearId = sessionYear(req);
      if (yearId) {
        const pending = describeDuties(await TeacherModel.duties(id, yearId));
        if (pending) {
          return next(new AppError(`Reassign these before deleting this teacher: ${pending}.`, 409));
        }
      }

      const teacher = await TeacherModel.delete(id);

      if (!teacher) {
        return next(new AppError("Teacher not found", 404));
      }

      return res.status(200).json({
        success: true,
        message: "Teacher deleted successfully",
        data: teacher,
      });
    },
  );

 
  static restore = catchAsync(
    async (req: Request, res: Response, next: NextFunction) => {
      const id = Number(req.params.id);

      if (!Number.isInteger(id) || id <= 0) {
        return next(new AppError("Invalid teacher ID", 400));
      }

      const teacher = await TeacherModel.restore(id);

      if (!teacher) {
        return next(new AppError("Teacher not found in trash", 404));
      }

      return res.status(200).json({
        success: true,
        message: "Teacher restored successfully",
        data: teacher,
      });
    },
  );

  static permanentDelete = catchAsync(
    async (req: Request, res: Response, next: NextFunction) => {
      const id = Number(req.params.id);

      if (!Number.isInteger(id) || id <= 0) {
        return next(new AppError("Invalid teacher ID", 400));
      }

      const links = await TeacherModel.links(id);
      const linked = [
        links.class_sections && plural(links.class_sections, "class teacher record"),
        links.exam_assignments && plural(links.exam_assignments, "exam assignment"),
        links.marks && plural(links.marks, "entered mark"),
        links.attendance && plural(links.attendance, "attendance record"),
      ].filter(Boolean);
      if (linked.length) {
        return next(
          new AppError(
            `Can't delete permanently: this teacher is linked to ${linked.join(", ")} (including past sessions). Keep them in the trash instead.`,
            409,
          ),
        );
      }

      const existing = await TeacherModel.getProfileImage(id);
      let deleted = false;
      try {
        deleted = await TeacherModel.hardDelete(id);
      } catch (error) {
        if ((error as PostgreSQLError).code === "23503") {
          return next(new AppError("Can't delete permanently: this teacher is still linked to school records.", 409));
        }
        throw error;
      }

      if (!deleted) {
        return next(new AppError("Only teachers in the trash can be deleted permanently.", 404));
      }

      await teacherPhotoUpload.deleteStored(existing);

      return res.status(200).json({
        success: true,
        message: "Teacher permanently deleted successfully",
      });
    },
  );

  static uploadPhoto = catchAsync(
    async (req: Request, res: Response, next: NextFunction) => {
      if (!req.file) {
        return next(new AppError("Please choose a photo to upload.", 400));
      }

      return res.status(200).json({
        success: true,
        data: { path: `${teacherPhotoUpload.publicPrefix}${req.file.filename}` },
      });
    },
  );

  static bulkUpload = catchAsync(
    async (req: Request, res: Response, next: NextFunction) => {
      if (!req.file) {
        return next(new AppError("Please upload a CSV or Excel file", 400));
      }

      const settings = await getEmployeeCodeRules();
      const rawRows = await parseTeacherBulkRows(req.file.buffer, req.file.originalname);

      if (rawRows.length === 0) {
        return next(new AppError("The uploaded spreadsheet does not contain any rows", 400));
      }

      const existingRows = (await TeacherModel.findAll("all", 1, Number.MAX_SAFE_INTEGER)).teachers;
      const existingEmails = new Set<string>(
        existingRows
          .map((teacher) => teacher.email)
          .filter((email): email is string => Boolean(email))
          .map((email) => email.trim().toLowerCase()),
      );
      const existingPhones = new Set<string>(
        existingRows
          .map((teacher) => teacher.phone)
          .filter((phone): phone is string => Boolean(phone))
          .map((phone) => phone.trim()),
      );
      const existingEmployeeCodes = new Set<string>(
        existingRows
          .map((teacher) => teacher.employee_code)
          .filter((employeeCode): employeeCode is string => Boolean(employeeCode))
          .map((employeeCode) => employeeCode.trim().toUpperCase()),
      );

      const validRows: Array<{ rowNumber: number; createData: TeacherPayload }> = [];
      const invalidRows: Array<{ rowNumber: number; errors: string[] }> = [];

            const passwordMinLength = await getPasswordMinLength();

      for (let rowIndex = 0; rowIndex < rawRows.length; rowIndex += 1) {
        const row = rawRows[rowIndex];

        const result = await validateTeacherBulkRow(
          row,
          {
            generationType: settings.generationType,
            prefix: settings.prefix,
            requiredLength: settings.requiredLength,
            passwordMinLength,
          },
          {
            existingEmails,
            existingPhones,
            existingEmployeeCodes,
          },
        );

        if (!result.valid || !result.normalized) {
          invalidRows.push({
            rowNumber: rowIndex + 2,
            errors: result.errors,
          });
          continue;
        }

        const normalizedRow = result.normalized;

        let finalEmployeeCode = normalizedRow.employee_code;
        if (settings.generationType === "auto") {
          finalEmployeeCode = await TeacherModel.generateEmployeeCode(
            settings.prefix,
            settings.prefix.length + settings.requiredLength,
          );
        }

        if (finalEmployeeCode) {
          const formattedEmployeeCode = finalEmployeeCode.trim().toUpperCase();
          if (existingEmployeeCodes.has(formattedEmployeeCode)) {
            invalidRows.push({
              rowNumber: rowIndex + 2,
              errors: ["Employee code already exists"],
            });
            continue;
          }
          existingEmployeeCodes.add(formattedEmployeeCode);
        }

        if (normalizedRow.email) {
          const email = normalizedRow.email.trim().toLowerCase();
          if (existingEmails.has(email)) {
            invalidRows.push({
              rowNumber: rowIndex + 2,
              errors: ["Email already exists"],
            });
            continue;
          }
          existingEmails.add(email);
        }

        if (normalizedRow.phone) {
          const phone = normalizedRow.phone.trim();
          if (existingPhones.has(phone)) {
            invalidRows.push({
              rowNumber: rowIndex + 2,
              errors: ["Phone already exists"],
            });
            continue;
          }
          existingPhones.add(phone);
        }

        validRows.push({
          rowNumber: rowIndex + 2,
          createData: {
            first_name: normalizedRow.first_name ?? "",
            last_name: normalizedRow.last_name,
            employee_code: finalEmployeeCode ?? undefined,
            password: normalizedRow.password,
            email: normalizedRow.email,
            phone: normalizedRow.phone,
            gender: normalizedRow.gender,
            date_of_birth: normalizedRow.date_of_birth,
            blood_group: normalizedRow.blood_group,
            marital_status: normalizedRow.marital_status,
            qualification: normalizedRow.qualification,
            specialization: normalizedRow.specialization,
            experience_years: normalizedRow.experience_years ? Number(normalizedRow.experience_years) : undefined,
            joining_date: normalizedRow.joining_date,
            employment_type: normalizedRow.employment_type,
            status: normalizedRow.status ?? "active",
            basic_salary: normalizedRow.basic_salary ? Number(normalizedRow.basic_salary) : undefined,
            remarks: normalizedRow.remarks,
          },
        });
      }

      if (validRows.length > 0) {
        const remainingValidRows: Array<{ rowNumber: number; createData: TeacherPayload }> = [];

        for (const validRow of validRows) {
          try {
            await TeacherModel.create(validRow.createData);
          } catch (error) {
            const message = error instanceof Error ? error.message : "Unable to create teacher";
            invalidRows.push({
              rowNumber: validRow.rowNumber,
              errors: [message],
            });
          }

          if (!invalidRows.some((row) => row.rowNumber === validRow.rowNumber)) {
            remainingValidRows.push(validRow);
          }
        }

        validRows.length = 0;
        remainingValidRows.forEach((row) => validRows.push(row));
      }

      if (invalidRows.length > 0) {
        return res.status(400).json({
          success: false,
          message:
            validRows.length > 0
              ? `Bulk upload completed with ${validRows.length} valid record(s) and ${invalidRows.length} invalid row(s).`
              : "Bulk upload failed because the submitted data contains invalid rows.",
          data: {
            inserted: validRows.length,
            invalidRows,
          },
          errors: invalidRows,
        });
      }

      return res.status(201).json({
        success: true,
        message: `${validRows.length} teacher record(s) uploaded successfully`,
        data: {
          inserted: validRows.length,
          invalidRows: [],
        },
      });
    },
  );

  static checkTeacherAuth = catchAsync(
  async (
    req: Request,
    res: Response,
    next: NextFunction,
  ) => {
    const token = req.cookies?.authtoken;

    if (!token) {
      return next(
        new AppError(
          "Please log in as a teacher first.",
          401,
        ),
      );
    }

    const jwtSecret = process.env.JWT_SECRET;

    if (!jwtSecret) {
      return next(
        new AppError(
          "JWT secret is not configured.",
          500,
        ),
      );
    }

    let decoded: {
      id?: number | string;
      role?: string;
    };

    try {
      const verified = jwt.verify(
        token,
        jwtSecret,
      );

      if (
        !verified ||
        typeof verified !== "object"
      ) {
        return next(
          new AppError(
            "Invalid teacher authentication token.",
            401,
          ),
        );
      }

      decoded = verified as {
        id?: number | string;
        role?: string;
      };
    } catch {
      return next(
        new AppError(
          "Teacher session is invalid or expired. Please log in again.",
          401,
        ),
      );
    }

    if (decoded.role !== "teacher") {
      return next(
        new AppError(
          "This token is not valid for a teacher account.",
          403,
        ),
      );
    }

    const teacherId = Number(decoded.id);

    if (
      !Number.isInteger(teacherId) ||
      teacherId <= 0
    ) {
      return next(
        new AppError(
          "Invalid teacher information in token.",
          401,
        ),
      );
    }

    const teacher = await TeacherModel.findById(
      teacherId,
    );

    if (!teacher) {
      return next(
        new AppError(
          "Teacher not found.",
          401,
        ),
      );
    }

    if (teacher.status !== "active") {
      return next(
        new AppError(
          "Teacher account is not active.",
          403,
        ),
      );
    }

    return res.status(200).json({
      success: true,
      message: "Teacher authenticated successfully.",
      data: {
        id: teacher.id,
        employee_code: teacher.employee_code,
        name: [
          teacher.first_name,
          teacher.last_name,
        ]
          .filter(Boolean)
          .join(" "),
        email: teacher.email,
        profile_image: teacher.profile_image,
        role: "teacher",
      },
    });
  },
);
  
}
