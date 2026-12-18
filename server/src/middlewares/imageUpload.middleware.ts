import multer from "multer";
import path from "path";
import fs from "fs";
import crypto from "crypto";
import type { RequestHandler } from "express";
import { AppError } from "../utils/AppError.js";

const EXTENSION_BY_MIME: Record<string, string> = {
  "image/jpeg": ".jpg",
  "image/png": ".png",
  "image/webp": ".webp",
};

export interface ImageUploadOptions {
  /** Folder under uploads/, e.g. "logos" or "students". */
  folder: string;
  /** Multipart field name. */
  field: string;
  /** Prefix for generated file names. */
  filePrefix: string;
  maxBytes: number;
  /** Used in error messages, e.g. "Logo" or "Photo". */
  label: string;
  /** Allowed types (mime -> stored extension) and how to name them in errors. Defaults to JPG, PNG, WEBP. */
  types?: Record<string, string>;
  typesLabel?: string;
}

/**
 * Single-image upload (JPG, PNG or WEBP). The stored file name and extension are
 * generated on the server, and bad files come back as a 400 with a readable message.
 */
export const createImageUpload = (options: ImageUploadOptions) => {
  const types = options.types ?? EXTENSION_BY_MIME;
  const typesLabel = options.typesLabel ?? "JPG, PNG and WEBP";
  const dir = path.join(process.cwd(), "uploads", options.folder);
  const publicPrefix = `/uploads/${options.folder}/`;

  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }

  const upload = multer({
    storage: multer.diskStorage({
      destination: (_req, _file, callback) => callback(null, dir),
      filename: (_req, file, callback) => {
        const extension = types[file.mimetype] ?? "";
        callback(null, `${options.filePrefix}-${Date.now()}-${crypto.randomUUID()}${extension}`);
      },
    }),
    limits: { fileSize: options.maxBytes },
    fileFilter: (_req, file, callback) => {
      if (!types[file.mimetype]) {
        return callback(new Error(`Only ${typesLabel} images are allowed`));
      }
      callback(null, true);
    },
  });

  const handler: RequestHandler = (req, res, next) => {
    upload.single(options.field)(req, res, (error: unknown) => {
      if (!error) return next();

      const sizeMb = Math.round((options.maxBytes / (1024 * 1024)) * 10) / 10;
      const message =
        error instanceof multer.MulterError && error.code === "LIMIT_FILE_SIZE"
          ? `${options.label} must be ${sizeMb} MB or smaller.`
          : error instanceof Error
            ? error.message
            : `${options.label} upload failed.`;

      next(new AppError(message, 400));
    });
  };

  /** Delete a file previously stored by this uploader. Ignores paths outside its folder. */
  const deleteStored = async (value?: string | null): Promise<void> => {
    if (!value || !value.startsWith(publicPrefix)) return;
    try {
      await fs.promises.unlink(path.join(dir, path.basename(value)));
    } catch (error: any) {
      if (error?.code !== "ENOENT") {
        console.error(`Failed to delete old ${options.label.toLowerCase()}:`, error);
      }
    }
  };

  return { handler, dir, publicPrefix, deleteStored };
};
