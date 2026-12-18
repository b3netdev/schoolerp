import type { Request, Response } from "express";

import { IdCardModel } from "../models/idCard.model.js";
import { SettingsModel } from "../models/settings.model.js";
import { AppError } from "../utils/AppError.js";
import { catchAsync } from "../utils/catchAsync.js";

/** School details printed on the cards. */
const SCHOOL_KEYS = [
  "school_name",
  "school_short_name",
  "school_logo",
  "school_phone",
  "school_email",
  "school_website",
  "school_address",
  "school_city",
  "school_state",
  "school_pincode",
  "principal_name",
];

/** "1,2,x,3" -> [1,2,3] (at most 1000). */
const readIds = (value: unknown): number[] =>
  String(value ?? "")
    .split(",")
    .map((v) => Number(v.trim()))
    .filter((n) => Number.isInteger(n) && n > 0)
    .slice(0, 1000);

const yearOf = (req: Request): number => {
  const yearId = Number(req.user?.academic_year_id);
  if (!yearId) throw new AppError("Pick an academic session first.", 400);
  return yearId;
};

export class IdCardController {
  /** Sections with students, the session, and the school details. */
  static options = catchAsync(async (req: Request, res: Response) => {
    const yearId = yearOf(req);
    const [session, sections] = await Promise.all([IdCardModel.session(yearId), IdCardModel.sections(yearId)]);
    const school: Record<string, string> = {};
    for (const key of SCHOOL_KEYS) {
      school[key] = String((await SettingsModel.findByKey(key))?.value ?? "");
    }
    res.status(200).json({ success: true, data: { session, sections, school } });
  });

  static students = catchAsync(async (req: Request, res: Response) => {
    const yearId = yearOf(req);
    const classSectionId = Number(req.query.class_section_id) || undefined;
    const ids = readIds(req.query.ids);
    if (!classSectionId && !ids.length) {
      throw new AppError("Choose a class and section, or the students to print.", 400);
    }
    const data = await IdCardModel.students(yearId, { classSectionId, ids });
    res.status(200).json({ success: true, data });
  });

  static teachers = catchAsync(async (req: Request, res: Response) => {
    const data = await IdCardModel.teachers({ ids: readIds(req.query.ids) });
    res.status(200).json({ success: true, data });
  });
}
