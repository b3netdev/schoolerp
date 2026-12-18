import { Request, Response, NextFunction } from "express";
import { SettingsModel } from "../models/settings.model.js";
import { catchAsync } from "../utils/catchAsync.js";
import { AppError } from "../utils/AppError.js";
import path from "path";
import fs from "fs/promises";
import { LOGO_PUBLIC_PREFIX, LOGO_UPLOAD_DIR } from "../middlewares/logoUpload.middleware.js";
import { SETTINGS_SCHEMA } from "../config/settingsSchema.js";
import { FAVICON_PUBLIC_PREFIX, deleteStoredFavicon } from "../middlewares/faviconUpload.middleware.js";
import { HOME_BACKGROUND_PUBLIC_PREFIX, deleteStoredHomeBackground } from "../middlewares/homeBackgroundUpload.middleware.js";

const SCHOOL_LOGO_KEY = "school_logo";
const SCHOOL_FAVICON_KEY = "school_favicon";
const HOME_BACKGROUND_KEY = "home_background";
/** Images changed only through their own upload routes, never through update-settings. */
const IMAGE_KEYS: Record<string, string> = {
  [SCHOOL_LOGO_KEY]: "The school logo is changed with the Upload logo button.",
  [SCHOOL_FAVICON_KEY]: "The favicon is changed with the Upload favicon button.",
  [HOME_BACKGROUND_KEY]: "The home page background is changed with its Upload button.",
};
/** Settings anyone may read (shown before sign-in). */
const BRANDING_KEYS = ["school_name", "school_short_name", SCHOOL_LOGO_KEY, SCHOOL_FAVICON_KEY, HOME_BACKGROUND_KEY];

/** Upload and remove handlers for a setting that holds one uploaded image. */
const imageSetting = (
  key: string,
  name: string,
  publicPrefix: string,
  deleteStored: (value?: string | null) => Promise<void>,
) => {
  const save = (value: string) =>
    SettingsModel.update({ key, name, setting_group: "general", type: "image", value });

  return {
    upload: catchAsync(async (req: Request, res: Response, next: NextFunction) => {
      if (!req.file) {
        return next(new AppError(`Please choose an image for the ${name.toLowerCase()}.`, 400));
      }
      const previous = await SettingsModel.findByKey(key);
      const value = `${publicPrefix}${req.file.filename}`;
      const [setting] = await save(value);
      if (previous?.value && previous.value !== value) await deleteStored(previous.value);
      res.status(200).json({ success: true, message: `${name} updated.`, data: setting });
    }),
    remove: catchAsync(async (_req: Request, res: Response) => {
      const previous = await SettingsModel.findByKey(key);
      const [setting] = await save("");
      await deleteStored(previous?.value);
      res.status(200).json({ success: true, message: `${name} removed. The default is used again.`, data: setting });
    }),
  };
};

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



const faviconHandlers = imageSetting(SCHOOL_FAVICON_KEY, "Favicon", FAVICON_PUBLIC_PREFIX, deleteStoredFavicon);
const homeBackgroundHandlers = imageSetting(
  HOME_BACKGROUND_KEY,
  "Home page background",
  HOME_BACKGROUND_PUBLIC_PREFIX,
  deleteStoredHomeBackground,
);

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

    // Update settings: only known keys, each value checked and cleaned.
  static update = catchAsync(
    async (req: Request, res: Response, next: NextFunction) => {
      const items: unknown[] = Array.isArray(req.body) ? req.body : [req.body];
      if (!items.length) return next(new AppError("Nothing to save.", 400));
      if (items.length > 100) return next(new AppError("Too many settings in one save.", 400));

      const cleaned: { key: string; name: string; setting_group: string; type: string; value: string }[] = [];
      const problems: string[] = [];

      for (const raw of items) {
        const item = (raw ?? {}) as Record<string, unknown>;
        const key = String(item.key ?? "").trim();
        if (Object.prototype.hasOwnProperty.call(IMAGE_KEYS, key)) {
          problems.push(IMAGE_KEYS[key]);
          continue;
        }
        const definition = SETTINGS_SCHEMA[key];
        if (!definition) {
          problems.push(`"${key || "(no key)"}" is not a setting that can be changed.`);
          continue;
        }
        try {
          cleaned.push({
            key,
            name: definition.name,
            setting_group: definition.group,
            type: definition.type,
            value: definition.clean(String(item.value ?? "")),
          });
        } catch (error) {
          problems.push((error as Error).message);
        }
      }

      if (problems.length) {
        return next(new AppError(problems.length === 1 ? problems[0] : `Please fix: ${problems.join(" ")}`, 400));
      }

      // Cross-field rule: a manual code needs no prefix, an automatic one does.
      const after = async (key: string) =>
        cleaned.find((c) => c.key === key)?.value ?? String((await SettingsModel.findByKey(key))?.value ?? "");
      for (const kind of ["employee", "student"] as const) {
        const touched = cleaned.some((c) => c.key.startsWith(`${kind}_code_`));
        if (touched && (await after(`${kind}_code_generated_by`)) === "auto" && !(await after(`${kind}_code_prefix`))) {
          return next(new AppError(`${kind === "employee" ? "Employee" : "Student"} code prefix is required when codes are generated automatically.`, 400));
        }
      }

      const updatedSettings = await SettingsModel.update(cleaned);

      res.status(200).json({
        success: true,
        message: cleaned.length === 1 ? `${cleaned[0].name} saved.` : `${cleaned.length} settings saved.`,
        data: updatedSettings,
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

  // Public branding: name, logo, favicon
  static branding = catchAsync(async (_req: Request, res: Response) => {
    const data: Record<string, string> = {};
    for (const key of BRANDING_KEYS) {
      data[key] = String((await SettingsModel.findByKey(key))?.value ?? "");
    }
    res.status(200).json({ success: true, data });
  });

  // Favicon (multipart field "favicon") and home page background (field "background")
  static uploadFavicon = faviconHandlers.upload;
  static removeFavicon = faviconHandlers.remove;
  static uploadHomeBackground = homeBackgroundHandlers.upload;
  static removeHomeBackground = homeBackgroundHandlers.remove;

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