import { useEffect } from "react";

import useBranding from "@/hooks/useBranding";

const DEFAULT_ICON = "/favicon.svg";
const DEFAULT_TITLE = "EduSyncOne";

/** Keeps the browser tab's icon and short name in step with Settings. */
export default function BrandingHead() {
  const { faviconUrl, shortName } = useBranding();

  useEffect(() => {
    let link = document.querySelector<HTMLLinkElement>("link[rel='icon']");
    if (!link) {
      link = document.createElement("link");
      link.rel = "icon";
      document.head.appendChild(link);
    }
    const href = faviconUrl ?? DEFAULT_ICON;
    link.type = href.endsWith(".svg") ? "image/svg+xml" : href.endsWith(".ico") ? "image/x-icon" : "image/png";
    link.href = href;
  }, [faviconUrl]);

  useEffect(() => {
    document.title = shortName || DEFAULT_TITLE;
  }, [shortName]);

  return null;
}
