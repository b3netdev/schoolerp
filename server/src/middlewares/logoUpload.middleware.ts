import { createImageUpload } from "./imageUpload.middleware.js";

const logoUpload = createImageUpload({
  folder: "logos",
  field: "logo",
  filePrefix: "logo",
  maxBytes: 2 * 1024 * 1024,
  label: "Logo",
});

export const LOGO_UPLOAD_DIR = logoUpload.dir;
export const LOGO_PUBLIC_PREFIX = logoUpload.publicPrefix;
export const handleLogoUpload = logoUpload.handler;
