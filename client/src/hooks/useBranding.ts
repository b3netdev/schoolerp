import { useEffect, useState } from "react";

import api from "@/lib/api";
import { getProfileImageUrl } from "@/lib/profileImage";
import { useAppSelector } from "../../redux/hooks";

export type Branding = {
  school_name: string;
  school_short_name: string;
  school_logo: string;
  school_favicon: string;
  home_background: string;
};

const EMPTY: Branding = { school_name: "", school_short_name: "", school_logo: "", school_favicon: "", home_background: "" };
export const FALLBACK_SCHOOL_NAME = import.meta.env.VITE_SCHOOL_NAME || "EduSyncOne";

// One request per page load, shared by every caller.
let cached: Branding | null = null;
let pending: Promise<Branding> | null = null;

const fetchBranding = (): Promise<Branding> => {
  if (cached) return Promise.resolve(cached);
  if (pending) return pending;
  const request: Promise<Branding> = api
    .get("/settings/branding", { skipErrorToast: true, skipSuccessToast: true })
    .then((response) => {
      const result: Branding = { ...EMPTY, ...(response.data?.success ? response.data.data : {}) };
      cached = result;
      return result;
    })
    .catch(() => {
      pending = null; // try again next time
      return EMPTY;
    });
  pending = request;
  return request;
};

/**
 * School name, logo and favicon. Works before sign-in (public endpoint);
 * after sign-in, values in the settings store win, so an admin's save shows at once.
 */
export default function useBranding() {
  const [branding, setBranding] = useState<Branding>(cached ?? EMPTY);
  const [loaded, setLoaded] = useState(cached !== null);
  const settings = useAppSelector((state) => state.settings.settings);

  useEffect(() => {
    if (cached) return;
    let alive = true;
    fetchBranding().then((b) => {
      if (!alive) return;
      setBranding(b);
      setLoaded(true);
    });
    return () => {
      alive = false;
    };
  }, []);

  const pick = (key: keyof Branding) => {
    const row = settings.find((s) => s.key === key);
    return (row ? String(row.value ?? "") : branding[key]).trim();
  };

  const schoolName = pick("school_name");
  return {
    loaded,
    /** Saved school name, or the fallback once loading is done. Empty while loading. */
    schoolName: schoolName || (loaded ? FALLBACK_SCHOOL_NAME : ""),
    shortName: pick("school_short_name"),
    logoUrl: getProfileImageUrl(pick("school_logo")),
    faviconUrl: getProfileImageUrl(pick("school_favicon")),
    homeBackgroundUrl: getProfileImageUrl(pick("home_background")),
  };
}
