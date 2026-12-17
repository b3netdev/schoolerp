import { useState } from "react";
import { ImagePlus, LoaderCircle, Trash2, UserRound } from "lucide-react";
import { getProfileImageUrl } from "@/lib/profileImage";

const IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp"];
const IMAGE_MAX_BYTES = 2 * 1024 * 1024;

/**
 * Photo picker with preview. The file is uploaded as soon as it is chosen;
 * `upload` resolves to the stored path (or null on failure), which becomes the value.
 */
export function PhotoUploadField({
  label = "Photo",
  value,
  onChange,
  upload,
  onUploadingChange,
  hint = "PNG, JPG or WEBP, up to 2 MB. A square photo looks best.",
  disabled = false,
}: {
  label?: string;
  value: string;
  onChange: (path: string) => void;
  upload: (file: File) => Promise<string | null>;
  onUploadingChange?: (uploading: boolean) => void;
  hint?: string;
  disabled?: boolean;
}) {
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");
  const src = getProfileImageUrl(value);

  const setBusy = (busy: boolean) => {
    setUploading(busy);
    onUploadingChange?.(busy);
  };

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    if (!IMAGE_TYPES.includes(file.type)) {
      setError("Please choose a PNG, JPG or WEBP image.");
      return;
    }
    if (file.size > IMAGE_MAX_BYTES) {
      setError("Image must be 2 MB or smaller.");
      return;
    }

    setError("");
    setBusy(true);
    try {
      const path = await upload(file);
      if (path) onChange(path);
    } finally {
      setBusy(false);
    }
  };

  const locked = uploading || disabled;

  return (
    <div>
      <span className="mb-1.5 block text-sm font-medium text-foreground">{label}</span>

      <div className="flex items-center gap-4 rounded-lg border border-dashed border-border bg-muted/30 p-3">
        <div className="relative flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-full border border-border bg-background">
          {src ? (
            <img src={src} alt="" className="h-full w-full object-cover" />
          ) : (
            <UserRound className="h-9 w-9 text-muted-foreground/40" />
          )}
          {uploading && (
            <span className="absolute inset-0 flex items-center justify-center bg-background/70">
              <LoaderCircle className="h-5 w-5 animate-spin text-primary" />
            </span>
          )}
        </div>

        <div className="min-w-0">
          <div className="flex flex-wrap gap-2">
            <label
              className={`inline-flex cursor-pointer items-center gap-2 rounded-lg bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground transition-opacity hover:opacity-90 ${locked ? "pointer-events-none opacity-60" : ""}`}
            >
              <ImagePlus className="h-4 w-4" />
              {uploading ? "Uploading..." : value ? "Change photo" : "Upload photo"}
              <input
                type="file"
                accept={IMAGE_TYPES.join(",")}
                className="sr-only"
                disabled={locked}
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  event.target.value = "";
                  void handleFile(file);
                }}
              />
            </label>

            {value && !locked && (
              <button
                type="button"
                onClick={() => onChange("")}
                className="inline-flex items-center gap-1.5 rounded-lg bg-muted px-3 py-1.5 text-sm font-medium text-red-600 transition-colors hover:bg-red-50"
              >
                <Trash2 className="h-4 w-4" />
                Remove
              </button>
            )}
          </div>

          <p className="mt-1.5 text-xs text-muted-foreground">{hint}</p>
          {error && <p className="mt-1 text-xs text-red-600">{error}</p>}
        </div>
      </div>
    </div>
  );
}
