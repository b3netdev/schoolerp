import { Request, Response, NextFunction } from "express";
import { SettingsModel } from "../models/settings.model.js";
import { catchAsync } from "../utils/catchAsync.js";
import { AppError } from "../utils/AppError.js";
import path from "path";
import fs from "fs/promises";
import { LOGO_PUBLIC_PREFIX, LOGO_UPLOAD_DIR } from "../middlewares/logoUpload.middleware.js";

const SCHOOL_LOGO_KEY = "school_logo";

/** Remove a previously uploaded logo file. Only touches files inside the logos folder. */
const deleteLogoFile = async (value?: string | null): Promise<void> => {
  if (!value || !value.startsWith(LOGO_PUBLIC_PREFIX)) return;

  try {
    await fs.unlink(path.join(LOGO_UPLOAD_DIR, path.basename(value)));
  } catch (error: any) {
    if (error?.code !== "ENOENT") {
      console.error("Failed to delete old school logo:", error);
    }
  }
};



export class SettingsController {


  // Get all settings
  static getAll = catchAsync(
    async (req: Request, res: Response, next: NextFunction) => {
      const settings = await SettingsModel.findAll();

      res.status(200).json({
        success: true,
        count: settings.length,
        data: settings,
      });
    }
  );

  // Get single setting by ID
  static getById = catchAsync(
    async (req: Request, res: Response, next: NextFunction) => {
      const { id } = req.params;

      const setting = await SettingsModel.findById(Number(id));

      if (!setting) {
        return next(new AppError("Setting not found.", 404));
      }

      res.status(200).json({
        success: true,
        data: setting,
      });
    }
  );

  // Get setting by key
  static getByKey = catchAsync(
    async (req: Request, res: Response, next: NextFunction) => {
      const { key } = req.body;

      const setting = await SettingsModel.findByKey(key);

      if (!setting) {
        return next(new AppError("Setting not found.", 404));
      }

      res.status(200).json({
        success: true,
        data: setting,
      });
    }
  );

  // Get settings by group
  static getByGroup = catchAsync(async (req: Request, res: Response, next: NextFunction) => {
    const setting_group: string = req.body.setting_group;

    const settings = await SettingsModel.findByGroup(setting_group);

    res.status(200).json({
      success: true,
      count: settings.length,
      data: settings,
    });
  }
  );

  // Update setting
  static update = catchAsync(
    async (req: Request, res: Response, next: NextFunction) => {

      const updatedSetting = await SettingsModel.update(req.body);

      res.status(200).json({
        success: true,
        message: "Setting updated successfully.",
        data: updatedSetting,
      });
    }
  );

  // Upload / replace the school logo (multipart field: "logo")
  static uploadLogo = catchAsync(
    async (req: Request, res: Response, next: NextFunction) => {
      if (!req.file) {
        return next(new AppError("Please choose a logo image to upload.", 400));
      }

      const previous = await SettingsModel.findByKey(SCHOOL_LOGO_KEY);
      const logoPath = `${LOGO_PUBLIC_PREFIX}${req.file.filename}`;

      const [setting] = await SettingsModel.update({
        key: SCHOOL_LOGO_KEY,
        name: "School Logo",
        setting_group: "general",
        type: "image",
        value: logoPath,
      });

      if (previous?.value && previous.value !== logoPath) {
        await deleteLogoFile(previous.value);
      }

      res.status(200).json({
        success: true,
        message: "School logo updated successfully.",
        data: setting,
      });
    }
  );

  // Remove the school logo
  static removeLogo = catchAsync(
    async (_req: Request, res: Response) => {
      const previous = await SettingsModel.findByKey(SCHOOL_LOGO_KEY);

      const [setting] = await SettingsModel.update({
        key: SCHOOL_LOGO_KEY,
        name: "School Logo",
        setting_group: "general",
        type: "image",
        value: "",
      });

      await deleteLogoFile(previous?.value);

      res.status(200).json({
        success: true,
        message: "School logo removed.",
        data: setting,
      });
    }
  );

  // Soft delete setting
  static delete = catchAsync(
    async (req: Request, res: Response, next: NextFunction) => {
      const { id } = req.params;

      const setting = await SettingsModel.findById(Number(id));

      if (!setting) {
        return next(new AppError("Setting not found.", 404));
      }

      await SettingsModel.delete(Number(id));

      res.status(200).json({
        success: true,
        message: "Setting deleted successfully.",
      });
    }
  );


  // Hard delete setting
  static hardDelete = catchAsync(
    async (req: Request, res: Response, next: NextFunction) => {
      const { id } = req.params;

      const deleted = await SettingsModel.hardDelete(Number(id));

      if (!deleted) {
        return next(new AppError("Setting not found.", 404));
      }

      res.status(200).json({
        success: true,
        message: "Setting permanently deleted successfully.",
      });
    }
  );
}