import { NextFunction, Request, Response } from "express";
import multer from "multer";
import bcrypt from "bcrypt";

import jwt from "jsonwebtoken";

import {
  TeacherModel,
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

const buildUpdatePayload = (
  data: TeacherUpdatePayload,
  finalEmployeeCode?: string,
): TeacherUpdatePayload => {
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
    first_name:
      data.first_name === undefined ? undefined : cleanString(data.first_name),

    last_name:
      data.last_name === undefined ? undefined : cleanString(data.last_name),

    employee_code: finalEmployeeCode,

    password,

    email:
      data.email === undefined
        ? undefined
        : cleanString(data.email)?.toLowerCase(),

    phone: data.phone === undefined ? undefined : cleanString(data.phone),

    alternate_phone:
      data.alternate_phone === undefined
        ? undefined
        : cleanString(data.alternate_phone),

    gender:
      data.gender === undefined
        ? undefined
        : cleanString(data.gender)?.toLowerCase(),

    date_of_birth:
      data.date_of_birth === undefined
        ? undefined
        : cleanString(data.date_of_birth),

    blood_group:
      data.blood_group === undefined
        ? undefined
        : cleanString(data.blood_group)?.toUpperCase(),

    marital_status:
      data.marital_status === undefined
        ? undefined
        : cleanString(data.marital_status)?.toLowerCase(),

    current_address:
      data.current_address === undefined
        ? undefined
        : cleanString(data.current_address),

    permanent_address:
      data.permanent_address === undefined
        ? undefined
        : cleanString(data.permanent_address),

    city: data.city === undefined ? undefined : cleanString(data.city),

    state: data.state === undefined ? undefined : cleanString(data.state),

    country: data.country === undefined ? undefined : cleanString(data.country),

    pincode: data.pincode === undefined ? undefined : cleanString(data.pincode),

    qualification:
      data.qualification === undefined
        ? undefined
        : cleanString(data.qualification),

    specialization:
      data.specialization === undefined
        ? undefined
        : cleanString(data.specialization),

    experience_years: cleanedExperienceYears,

    joining_date:
      data.joining_date === undefined
        ? undefined
        : cleanString(data.joining_date),

    employment_type:
      data.employment_type === undefined
        ? undefined
        : cleanString(data.employment_type)?.toLowerCase(),

    status:
      data.status === undefined
        ? undefined
        : validateTeacherStatus(data.status),

    basic_salary: cleanedBasicSalary,

    bank_name:
      data.bank_name === undefined ? undefined : cleanString(data.bank_name),

    bank_account_number:
      data.bank_account_number === undefined
        ? undefined
        : cleanString(data.bank_account_number),

    ifsc_code:
      data.ifsc_code === undefined
        ? undefined
        : cleanString(data.ifsc_code)?.toUpperCase(),

    pan_number:
      data.pan_number === undefined
        ? undefined
        : cleanString(data.pan_number)?.toUpperCase(),

    emergency_contact_name:
      data.emergency_contact_name === undefined
        ? undefined
        : cleanString(data.emergency_contact_name),

    emergency_contact_phone:
      data.emergency_contact_phone === undefined
        ? undefined
        : cleanString(data.emergency_contact_phone),

    emergency_contact_relation:
      data.emergency_contact_relation === undefined
        ? undefined
        : cleanString(data.emergency_contact_relation),

    // An empty string is kept so the model can clear the stored photo.
    profile_image:
      typeof data.profile_image === "string"
        ? data.profile_image.trim()
        : undefined,

    remarks: data.remarks === undefined ? undefined : cleanString(data.remarks),
  };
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
      const limit = [5, 10, 20].includes(limitValue) ? limitValue : 10;

      const result = await TeacherModel.findAll(status, page, limit);

      return res.status(200).json({
        success: true,
        message: "Teachers fetched successfully",
        data: result,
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
        data: teacher,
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

        const alreadyExists = await TeacherModel.alreadyExists(
          "employee_code",
          finalEmployeeCode,
        );

        if (alreadyExists) {
          return next(new AppError("Employee code already exists", 409));
        }
      } else {
        finalEmployeeCode = await autoEmpcodeGeneration(employeeCodeRules);
      }

      const createPayload = buildCreatePayload(requestData, finalEmployeeCode);

      try {
        /**
         * Model conditionally hashes password.
         */
        const teacher = await TeacherModel.create(createPayload);

        return res.status(201).json({
          success: true,
          message: "Teacher created successfully",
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
            requestData.employee_code,
            employeeCodeRules,
          );

          const alreadyExists = await TeacherModel.alreadyExists(
            "employee_code",
            finalEmployeeCode,
            id,
          );

          if (alreadyExists) {
            return next(new AppError("Employee code already exists", 409));
          }
        }
      }

      const updatePayload = buildUpdatePayload(requestData, finalEmployeeCode);

      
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

      const existing = await TeacherModel.getProfileImage(id);
      const deleted = await TeacherModel.hardDelete(id);

      if (!deleted) {
        return next(new AppError("Teacher not found or already deleted", 404));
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

      for (let rowIndex = 0; rowIndex < rawRows.length; rowIndex += 1) {
        const row = rawRows[rowIndex];

        const result = await validateTeacherBulkRow(
          row,
          {
            generationType: settings.generationType,
            prefix: settings.prefix,
            requiredLength: settings.requiredLength,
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
