import { createImageUpload } from "./imageUpload.middleware.js";

// SVG is left out on purpose: an uploaded SVG can carry script.
const faviconUpload = createImageUpload({
  folder: "favicons",
  field: "favicon",
  filePrefix: "favicon",
  maxBytes: 512 * 1024,
  label: "Favicon",
  types: {
    "image/png": ".png",
    "image/x-icon": ".ico",
    "image/vnd.microsoft.icon": ".ico",
  },
  typesLabel: "PNG and ICO",
});

export const handleFaviconUpload = faviconUpload.handler;
export const deleteStoredFavicon = faviconUpload.deleteStored;
export const FAVICON_PUBLIC_PREFIX = faviconUpload.publicPrefix;
