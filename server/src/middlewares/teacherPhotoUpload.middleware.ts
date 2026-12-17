import { createImageUpload } from "./imageUpload.middleware.js";

export const teacherPhotoUpload = createImageUpload({
  folder: "teachers",
  field: "photo",
  filePrefix: "teacher",
  maxBytes: 2 * 1024 * 1024,
  label: "Photo",
});
