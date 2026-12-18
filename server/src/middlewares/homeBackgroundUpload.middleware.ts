import { createImageUpload } from "./imageUpload.middleware.js";

const homeBackgroundUpload = createImageUpload({
  folder: "backgrounds",
  field: "background",
  filePrefix: "home-bg",
  maxBytes: 5 * 1024 * 1024,
  label: "Background image",
});

export const handleHomeBackgroundUpload = homeBackgroundUpload.handler;
export const deleteStoredHomeBackground = homeBackgroundUpload.deleteStored;
export const HOME_BACKGROUND_PUBLIC_PREFIX = homeBackgroundUpload.publicPrefix;
