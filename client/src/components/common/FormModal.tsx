import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";

import {
  CircleCheck,
  CircleX,
  ImagePlus,
  LoaderCircle,
  Save,
  Trash2,
  UserRound,
} from "lucide-react";
import { getProfileImageUrl } from "@/lib/profileImage";

import { Modal } from "./Modal";
import useCheck from "@/hooks/useCheck";

type CheckExistConfig = {
  at: string;
};

type CheckState =
  | "idle"
  | "checking"
  | "valid"
  | "invalid";

type FieldCheckStatus = {
  state: CheckState;
  message: string;
};

/*
 * Normal fields contain strings.
 * Checkbox fields contain boolean values.
 */
export type FormValue = string | boolean | number;

export type FormValues = Record<string, FormValue>;

export interface FieldDef {
  key: string;
  label: string;

  type?:
  | "text"
  | "email"
  | "tel"
  | "select"
  | "textarea"
  | "number"
  | "date"
  | "password"
  | "file"
  | "url"
  | "checkbox"
  | "image";

  options?: {
    label: string;
    value: string | boolean;
  }[];

  required?: boolean;
  placeholder?: string;

  checkExistAt?: CheckExistConfig[];

  /** Groups fields under a heading when a form has many fields (e.g. "Personal Information"). Fields without a section render first, ungrouped, exactly as before. */
  section?: string;

  /**
   * For type "image": uploads the chosen file and resolves to the stored path
   * (which becomes the field's value), or null if the upload failed.
   */
  uploadImage?: (file: File) => Promise<string | null>;
  /** For type "image": small help text under the buttons. */
  hint?: string;
}

const IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp"];
const IMAGE_MAX_BYTES = 2 * 1024 * 1024;


export interface FormModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSubmit: (data: FormValues) => void;
  title: string;
  fields: FieldDef[];
  initialValues?: FormValues;
  submitLabel?: string;
  isSubmitting?: boolean;
}

const EMPTY_INITIAL_VALUES: FormValues = {};

const EMPTY_CHECK_STATUS: FieldCheckStatus = {
  state: "idle",
  message: "",
};

export function FormModal({
  isOpen,
  onClose,
  onSubmit,
  title,
  fields,
  initialValues = EMPTY_INITIAL_VALUES,
  submitLabel = "Save",
  isSubmitting = false,
}: FormModalProps) {
  const [values, setValues] = useState<FormValues>({});

  const [fieldStatuses, setFieldStatuses] = useState<
    Record<string, FieldCheckStatus>
  >({});

  const [uploadingKeys, setUploadingKeys] = useState<Record<string, boolean>>({});
  const [imageErrors, setImageErrors] = useState<Record<string, string>>({});
  const isUploading = Object.values(uploadingKeys).some(Boolean);

  const { checkExists } = useCheck();


  const debounceTimers = useRef<
    Record<string, ReturnType<typeof setTimeout>>
  >({});


  const requestVersions = useRef<Record<string, number>>(
    {}
  );

  useEffect(() => {
    if (!isOpen) return;

    const defaultValues: FormValues = {};

    fields.forEach((field) => {
      defaultValues[field.key] =
        initialValues[field.key] ??
        (field.type === "checkbox" ? false : "");
    });

    setValues(defaultValues);
    setFieldStatuses({});
    setUploadingKeys({});
    setImageErrors({});
  }, [isOpen, fields, initialValues]);


  useEffect(() => {
    return () => {
      Object.values(debounceTimers.current).forEach(
        (timer) => {
          clearTimeout(timer);
        }
      );
    };
  }, []);

  const updateFieldStatus = (
    fieldKey: string,
    status: FieldCheckStatus
  ) => {
    setFieldStatuses((previousStatuses) => ({
      ...previousStatuses,
      [fieldKey]: status,
    }));
  };

  const cancelFieldCheck = (fieldKey: string) => {
    const timer = debounceTimers.current[fieldKey];

    if (timer) {
      clearTimeout(timer);
      delete debounceTimers.current[fieldKey];
    }
    requestVersions.current[fieldKey] =
      (requestVersions.current[fieldKey] ?? 0) + 1;
  };

  const debounceCheckExists = (
    field: FieldDef,
    value: string,
    delay: number = 500
  ) => {
    if (!field.checkExistAt?.length) {
      return;
    }

    cancelFieldCheck(field.key);


    updateFieldStatus(field.key, EMPTY_CHECK_STATUS);

    const currentRequestVersion =
      requestVersions.current[field.key];

    debounceTimers.current[field.key] = setTimeout(
      async () => {
        updateFieldStatus(field.key, {
          state: "checking",
          message: `Checking ${field.label.toLowerCase()}...`,
        });

        try {
          const result = await checkExists({
            field: field.key,
            value,
            label: field.label,
            at: field.checkExistAt![0].at,
          });


          if (
            requestVersions.current[field.key] !==
            currentRequestVersion
          ) {
            return;
          }


          if (result?.success) {
            updateFieldStatus(field.key, {
              state: "valid",
              message:
                result.message ||
                `${field.label} is available.`,
            });
          } else {
            updateFieldStatus(field.key, {
              state: "invalid",
              message:
                result?.message ||
                `${field.label} already exists.`,
            });
          }
        } catch (error) {
          if (
            requestVersions.current[field.key] !==
            currentRequestVersion
          ) {
            return;
          }

          updateFieldStatus(field.key, {
            state: "invalid",
            message: `Unable to check ${field.label.toLowerCase()}.`,
          });
        } finally {
          delete debounceTimers.current[field.key];
        }
      },
      delay
    );
  };

  const handleChange = (
    field: FieldDef,
    value: FormValue
  ) => {
    setValues((previousValues) => ({
      ...previousValues,
      [field.key]: value,
    }));


    if (typeof value !== "string") {
      return;
    }

    if (!field.checkExistAt?.length) {
      return;
    }

    if (!value.trim()) {
      cancelFieldCheck(field.key);

      updateFieldStatus(field.key, {
        state: "idle",
        message: "",
      });

      return;
    }

    debounceCheckExists(field, value);
  };

  const handleSubmit = async (
    event: FormEvent<HTMLFormElement>,
  ) => {
    event.preventDefault();

    const hasInvalidField = Object.values(fieldStatuses).some(
      (status) => status.state === "invalid",
    );

    const hasCheckingField = Object.values(fieldStatuses).some(
      (status) => status.state === "checking",
    );

    const hasPendingCheck =
      Object.keys(debounceTimers.current).length > 0;

    if (hasInvalidField || hasCheckingField || hasPendingCheck || isSubmitting || isUploading) {
      return;
    }

    await onSubmit(values);
  };

  const handleClose = () => {
    Object.values(debounceTimers.current).forEach(
      (timer) => {
        clearTimeout(timer);
      }
    );

    debounceTimers.current = {};
    requestVersions.current = {};

    setFieldStatuses({});
    onClose();
  };

  const hasInvalidField = Object.values(
    fieldStatuses
  ).some((status) => status.state === "invalid");

  const hasCheckingField = Object.values(
    fieldStatuses
  ).some((status) => status.state === "checking");

  const isSubmitDisabled =
    isSubmitting ||
    isUploading ||
    hasInvalidField ||
    hasCheckingField ||
    Object.keys(debounceTimers.current).length > 0;

  const handleImageSelected = async (field: FieldDef, file: File | undefined) => {
    if (!file || !field.uploadImage) return;

    if (!IMAGE_TYPES.includes(file.type)) {
      setImageErrors((prev) => ({ ...prev, [field.key]: "Please choose a PNG, JPG or WEBP image." }));
      return;
    }
    if (file.size > IMAGE_MAX_BYTES) {
      setImageErrors((prev) => ({ ...prev, [field.key]: "Image must be 2 MB or smaller." }));
      return;
    }

    setImageErrors((prev) => ({ ...prev, [field.key]: "" }));
    setUploadingKeys((prev) => ({ ...prev, [field.key]: true }));
    try {
      const path = await field.uploadImage(file);
      if (path) {
        setValues((prev) => ({ ...prev, [field.key]: path }));
      }
    } finally {
      setUploadingKeys((prev) => ({ ...prev, [field.key]: false }));
    }
  };

  const renderImageField = (field: FieldDef) => {
    const value = typeof values[field.key] === "string" ? (values[field.key] as string) : "";
    const src = getProfileImageUrl(value);
    const uploading = Boolean(uploadingKeys[field.key]);
    const error = imageErrors[field.key];

    return (
      <div key={field.key} className="sm:col-span-2">
        <span className="mb-1.5 block text-sm font-medium text-foreground">
          {field.label}
          {field.required && <span className="ml-0.5 text-red-500">*</span>}
        </span>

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
                className={`inline-flex cursor-pointer items-center gap-2 rounded-lg bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground transition-opacity hover:opacity-90 ${uploading ? "pointer-events-none opacity-60" : ""}`}
              >
                <ImagePlus className="h-4 w-4" />
                {uploading ? "Uploading..." : value ? "Change photo" : "Upload photo"}
                <input
                  id={`field-${field.key}`}
                  type="file"
                  accept={IMAGE_TYPES.join(",")}
                  className="sr-only"
                  disabled={uploading}
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    event.target.value = "";
                    void handleImageSelected(field, file);
                  }}
                  data-testid={`field-${field.key}`}
                />
              </label>

              {value && !uploading && (
                <button
                  type="button"
                  onClick={() => setValues((prev) => ({ ...prev, [field.key]: "" }))}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-muted px-3 py-1.5 text-sm font-medium text-red-600 transition-colors hover:bg-red-50"
                >
                  <Trash2 className="h-4 w-4" />
                  Remove
                </button>
              )}
            </div>

            <p className="mt-1.5 text-xs text-muted-foreground">
              {field.hint ?? "PNG, JPG or WEBP, up to 2 MB."}
            </p>
            {error && <p className="mt-1 text-xs text-red-600">{error}</p>}
          </div>
        </div>
      </div>
    );
  };

  const renderField = (field: FieldDef) => {
    if (field.type === "image") {
      return renderImageField(field);
    }

    const fieldStatus =
      fieldStatuses[field.key] ??
      EMPTY_CHECK_STATUS;

    const inputBorderClass =
      fieldStatus.state === "valid"
        ? "border-green-500 focus:ring-green-500/30"
        : fieldStatus.state === "invalid"
          ? "border-red-500 focus:ring-red-500/30"
          : "border-border focus:ring-primary/30";

    const stringValue =
      typeof values[field.key] === "string"
        ? (values[field.key] as string)
        : "";

    const checkboxValue =
      values[field.key] === true;

    return (
      <div
        key={field.key}
        className={
          field.type === "textarea"
            ? "sm:col-span-2"
            : ""
        }
      >

        {field.type !== "checkbox" && (
          <label
            htmlFor={`field-${field.key}`}
            className="mb-1.5 block text-sm font-medium text-foreground"
          >
            {field.label}

            {field.required && (
              <span className="ml-0.5 text-red-500">
                *
              </span>
            )}
          </label>
        )}
        {field.type === 'checkbox' && (
          <label
            htmlFor={`field-${field.key}`}
            className="mb-1.5 block text-sm font-medium text-foreground"
          >
            {field.label}
            {field.required && (
              <span className="ml-0.5 text-red-500">*</span>
            )}
          </label>
        )}

        {field.type === "checkbox" ? (
          <label
            htmlFor={`field-${field.key}`}
            className="flex cursor-pointer items-center gap-2 rounded-lg border border-border bg-background px-3 py-2"
          >
            <input
              id={`field-${field.key}`}
              type="checkbox"
              checked={checkboxValue}
              onChange={(event) =>
                handleChange(
                  field,
                  event.target.checked
                )
              }
              required={field.required}
              className="h-4 w-4 cursor-pointer rounded border-border text-primary focus:ring-2 focus:ring-primary/30"
              data-testid={`field-${field.key}`}
            />

            <span className="text-sm font-medium text-foreground">
              {field.label}

              {field.required && (
                <span className="ml-0.5 text-red-500">
                  *
                </span>
              )}
            </span>
          </label>
        ) : field.type === "select" &&
          field.options ? (
          <select
            id={`field-${field.key}`}
            value={stringValue}
            onChange={(event) =>
              handleChange(field, event.target.value)
            }
            required={field.required}
            className={`h-9 w-full rounded-lg border bg-background px-3 text-sm text-foreground focus:outline-none focus:ring-2 ${inputBorderClass}`}
            data-testid={`field-${field.key}`}
          >
            <option value="">Select {field.label}</option>

            {field.options?.map((option) => (
              <option
                key={String(option.value)}
                value={String(option.value)}
              >
                {option.label}
              </option>
            ))}
          </select>
        ) : field.type === "textarea" ? (
          <textarea
            id={`field-${field.key}`}
            value={stringValue}
            onChange={(event) =>
              handleChange(
                field,
                event.target.value
              )
            }
            required={field.required}
            placeholder={
              field.placeholder ??
              `Enter ${field.label.toLowerCase()}`
            }
            rows={4}
            className={`block w-full resize-none rounded-lg border bg-background px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 ${inputBorderClass}`}
            data-testid={`field-${field.key}`}
          />
        ) : (
          <input
            id={`field-${field.key}`}
            type={field.type ?? "text"}
            value={stringValue}
            onChange={(event) =>
              handleChange(
                field,
                event.target.value
              )
            }
            required={field.required}
            placeholder={
              field.placeholder ??
              `Enter ${field.label.toLowerCase()}`
            }
            className={`h-9 w-full rounded-lg border bg-background px-3 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 ${inputBorderClass}`}
            data-testid={`field-${field.key}`}
          />
        )}

        {fieldStatus.state === "checking" && (
          <div className="mt-1.5 flex items-center gap-1.5 text-xs font-medium text-blue-600">
            <LoaderCircle className="h-3.5 w-3.5 animate-spin" />

            <span>{fieldStatus.message}</span>
          </div>
        )}

        {fieldStatus.state === "valid" && (
          <div className="mt-1.5 flex items-center gap-1.5 text-xs font-medium text-green-600">
            <CircleCheck className="h-3.5 w-3.5" />

            <span>{fieldStatus.message}</span>
          </div>
        )}

        {fieldStatus.state === "invalid" && (
          <div className="mt-1.5 flex items-center gap-1.5 text-xs font-medium text-red-600">
            <CircleX className="h-3.5 w-3.5" />

            <span>{fieldStatus.message}</span>
          </div>
        )}
      </div>
    );
  };

  const ungroupedFields = fields.filter((field) => !field.section);

  const sectionedFields = fields.reduce<
    { section: string; fields: FieldDef[] }[]
  >((groups, field) => {
    if (!field.section) {
      return groups;
    }

    const existingGroup = groups.find(
      (group) => group.section === field.section
    );

    if (existingGroup) {
      existingGroup.fields.push(field);
    } else {
      groups.push({ section: field.section, fields: [field] });
    }

    return groups;
  }, []);

  return (
    <Modal
      isOpen={isOpen}
      onClose={handleClose}
      title={title}
      size="lg"
    >
      <form
        onSubmit={handleSubmit}
        data-testid="form-modal"
        className="flex max-h-[75vh] flex-col"
      >
        <div className="overflow-y-auto pr-2">
          {ungroupedFields.length > 0 && (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              {ungroupedFields.map(renderField)}
            </div>
          )}

          {sectionedFields.map((group, index) => (
            <div
              key={group.section}
              className={
                index > 0 || ungroupedFields.length > 0 ? "mt-6" : ""
              }
            >
              <h4 className="mb-3 text-sm font-semibold text-foreground">
                {group.section}
              </h4>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                {group.fields.map(renderField)}
              </div>
            </div>
          ))}
        </div>

        <div className="mt-6 flex items-center justify-end gap-2 border-t border-border bg-card pt-5">
          <button
            type="button"
            onClick={handleClose}
            disabled={isSubmitting}
            className="rounded-lg bg-muted px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-muted/80 disabled:cursor-not-allowed disabled:opacity-50"
          >
            Cancel
          </button>

          <button
            type="submit"
            disabled={isSubmitDisabled}
            className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {isSubmitting && <LoaderCircle className="h-4 w-4 animate-spin" />}
            {!isSubmitting && <Save className="h-4 w-4" />}

            {isSubmitting
              ? "Saving..."
              : isUploading
                ? "Uploading photo..."
                : hasCheckingField
                  ? "Checking..."
                  : submitLabel}
          </button>
        </div>
      </form>
    </Modal>
  );
}