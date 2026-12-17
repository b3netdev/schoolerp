import { createImageUpload } from "./imageUpload.middleware.js";

export const studentPhotoUpload = createImageUpload({
  folder: "students",
  field: "photo",
  filePrefix: "student",
  maxBytes: 2 * 1024 * 1024,
  label: "Photo",
});
