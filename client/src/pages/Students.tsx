import { useEffect, useMemo, useRef, useState } from "react";
import { Plus, Search, LoaderCircle, Upload, Download, FileSpreadsheet, IdCard } from "lucide-react";
import { Link } from "react-router-dom";
import { DataTable, Column } from "@/components/tables/DataTable";
import { FormModal, FieldDef, FormValues } from "@/components/common/FormModal";
import { ConfirmModal } from "@/components/common/ConfirmModal";
import { Breadcrumb } from "@/components/common/Breadcrumb";
import { Pagination } from "@/components/common/Pagination";
import { PageHeader } from "@/components/common/PageHeader";
import { StatusTabs, StatusTabOption } from "@/components/common/StatusTabs";
import { ListingSkeleton } from "@/components/tables/ListingSkeleton";
import { Modal } from "@/components/common/Modal";
import * as XLSX from "xlsx";
import { toast } from "sonner";
import api from "@/lib/api";
import { getProfileImageUrl } from "@/lib/profileImage";
import { useAppSelector } from "../../redux/hooks";
import useStudent, {
  StudentStatusFilter,
  AddStudentPayload,
} from "@/hooks/useStudent";
import useSettings from "@/hooks/useSettngs"
import useClassSection from "@/hooks/useClassSection";
import type { Student } from "../../redux/slicers/studentSlicer";

type StudentTableRow = Student & { full_name: string; class_label: string; roll_label: string; avatar_url?: string };

const statusTabs: StatusTabOption<StudentStatusFilter>[] = [
  { value: "all", label: "All" },
  { value: "active", label: "Active" },
  { value: "inactive", label: "Inactive" },
  { value: "trash", label: "Trash" },
];

const columns: Column[] = [
  { key: "roll_label", label: "Roll", width: "70px" },
  { key: "student_code", label: "Student Code" },
  { key: "full_name", label: "Student", type: "avatar-text" },
  { key: "class_label", label: "Class" },
  { key: "email", label: "Email" },
  { key: "phone", label: "Phone" },
  { key: "status", label: "Status", type: "badge" },
];

type StudentCodeRules =
  | { generationType: "auto" }
  | { generationType: "manual"; prefix: string; digitLength: number };

type SettingRecord = { key: string; value?: string | number | boolean | null };

function normalizeSettings(response: unknown): SettingRecord[] {
  if (Array.isArray(response)) return response as SettingRecord[];
  return [];
}

function getFullName(student: Student): string {
  return `${student.first_name || ""} ${student.last_name || ""}`.trim();
}

function getClassLabel(student: Student): string {
  const parts = [student.class_name, student.section_name].filter(Boolean);
  return parts.length ? parts.join(" - ") : "Not assigned";
}

const SEARCH_DEBOUNCE_MS = 350;

/** "5" → roll 5; "1-10" (or "1 to 10") → rolls 1 to 10; "10-" → 10 and up. Invalid → null. */
function parseRollFilter(text: string): { from?: number; to?: number } | null {
  const value = text.trim();
  if (!value) return {};
  const single = value.match(/^(\d{1,4})$/);
  if (single) return { from: Number(single[1]), to: Number(single[1]) };
  const range = value.match(/^(\d{1,4})?\s*(?:-|–|to)\s*(\d{1,4})?$/i);
  if (!range || (!range[1] && !range[2])) return null;
  const from = range[1] ? Number(range[1]) : undefined;
  const to = range[2] ? Number(range[2]) : undefined;
  return from && to && from > to ? { from: to, to: from } : { from, to };
}
const EXPORT_PAGE_SIZE = 20;

const bloodGroupOptions = ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"].map(
  (value) => ({ label: value, value }),
);

const categoryOptions = ["General", "OBC", "SC", "ST", "EWS", "Other"].map(
  (value) => ({ label: value, value }),
);

// student_meta is a dynamic key/value store (no fixed columns), so these
// are just the field definitions the UI collects — adding another one here
// never requires a migration.
const META_FIELD_GROUPS: { section: string; fields: FieldDef[] }[] = [
  {
    section: "Personal Information",
    fields: [
      { key: "date_of_birth", label: "Date of Birth", type: "date" },
      {
        key: "gender",
        label: "Gender",
        type: "select",
        options: [
          { label: "Male", value: "male" },
          { label: "Female", value: "female" },
          { label: "Other", value: "other" },
        ],
      },
      {
        key: "blood_group",
        label: "Blood Group",
        type: "select",
        options: bloodGroupOptions,
      },
      { key: "nationality", label: "Nationality", type: "text" },
      { key: "religion", label: "Religion", type: "text" },
      {
        key: "category",
        label: "Category",
        type: "select",
        options: categoryOptions,
      },
      { key: "mother_tongue", label: "Mother Tongue", type: "text" },
    ],
  },
  {
    section: "Contact Information",
    fields: [
      { key: "alternate_phone", label: "Alternate Phone", type: "tel" },
      { key: "current_address", label: "Current Address", type: "textarea" },
      { key: "permanent_address", label: "Permanent Address", type: "textarea" },
      { key: "city", label: "City", type: "text" },
      { key: "state", label: "State", type: "text" },
      { key: "country", label: "Country", type: "text" },
      { key: "postal_code", label: "Postal Code", type: "text" },
    ],
  },
  {
    section: "Parent Information",
    fields: [
      { key: "father_name", label: "Father's Name", type: "text" },
      { key: "father_phone", label: "Father's Phone", type: "tel" },
      { key: "father_email", label: "Father's Email", type: "email" },
      { key: "father_occupation", label: "Father's Occupation", type: "text" },
      { key: "mother_name", label: "Mother's Name", type: "text" },
      { key: "mother_phone", label: "Mother's Phone", type: "tel" },
      { key: "mother_email", label: "Mother's Email", type: "email" },
      { key: "mother_occupation", label: "Mother's Occupation", type: "text" },
    ],
  },
  {
    section: "Guardian Information",
    fields: [
      { key: "guardian_name", label: "Guardian Name", type: "text" },
      { key: "guardian_relation", label: "Guardian Relation", type: "text" },
      { key: "guardian_phone", label: "Guardian Phone", type: "tel" },
      { key: "guardian_email", label: "Guardian Email", type: "email" },
      { key: "guardian_occupation", label: "Guardian Occupation", type: "text" },
      { key: "guardian_address", label: "Guardian Address", type: "textarea" },
    ],
  },
  {
    section: "Previous Education",
    fields: [
      { key: "previous_school_name", label: "Previous School Name", type: "text" },
      { key: "previous_class", label: "Previous Class", type: "text" },
      {
        key: "previous_school_address",
        label: "Previous School Address",
        type: "textarea",
      },
      {
        key: "transfer_certificate_no",
        label: "Transfer Certificate No.",
        type: "text",
      },
    ],
  },
  {
    section: "Medical Information",
    fields: [
      { key: "medical_condition", label: "Medical Condition", type: "textarea" },
      { key: "allergies", label: "Allergies", type: "textarea" },
      { key: "medications", label: "Medications", type: "textarea" },
      { key: "doctor_name", label: "Doctor Name", type: "text" },
      { key: "doctor_phone", label: "Doctor Phone", type: "tel" },
      {
        key: "emergency_contact_name",
        label: "Emergency Contact Name",
        type: "text",
      },
      {
        key: "emergency_contact_phone",
        label: "Emergency Contact Phone",
        type: "tel",
      },
    ],
  },
];

const META_FIELDS: FieldDef[] = META_FIELD_GROUPS.flatMap((group) =>
  group.fields.map((field) => ({ ...field, section: group.section })),
);

/** Uploads a student photo and returns its stored path (saved in meta.profile_image). */
async function uploadStudentPhoto(file: File): Promise<string | null> {
  try {
    const body = new FormData();
    body.append("photo", file);
    const response = await api.post("/student/upload-photo", body);
    return typeof response.data?.data?.path === "string" ? response.data.data.path : null;
  } catch {
    // The API client already shows an error toast.
    return null;
  }
}

// Shown first in the form, above the grouped sections; saved as meta.profile_image.
const PHOTO_FIELD: FieldDef = {
  key: "profile_image",
  label: "Photo",
  type: "image",
  uploadImage: uploadStudentPhoto,
  hint: "PNG, JPG or WEBP, up to 2 MB. A square photo looks best.",
};

const META_FIELD_KEYS = [PHOTO_FIELD.key, ...META_FIELDS.map((field) => field.key)];

/**
 * Empty fields are left out, except when editing a field that previously had a
 * value: that one is sent as "" so clearing it actually clears it on the server.
 */
function buildMetaPayload(
  values: FormValues,
  previous?: Student["meta"],
): Record<string, string | number | boolean> {
  const meta: Record<string, string | number | boolean> = {};

  META_FIELD_KEYS.forEach((key) => {
    const value = values[key];

    if (value === undefined) return;
    if (value === "") {
      const hadValue = previous?.[key] !== undefined && previous?.[key] !== null && previous?.[key] !== "";
      if (hadValue) meta[key] = "";
      return;
    }
    meta[key] = value;
  });

  return meta;
}

export default function Students() {
  const {
    getStudents,
    addStudentRecord,
    updateStudentRecord,
    deleteStudentRecord,
    restoreStudentRecord,
    hardDeleteStudentRecord,
    bulkUploadStudents,
  } = useStudent();

  const { user } = useAppSelector((state) => state.auth);
  const { getSettingsbyKey } = useSettings();
  const getSettingsByKeyRef = useRef(getSettingsbyKey);

  useEffect(() => {
    getSettingsByKeyRef.current = getSettingsbyKey;
  }, [getSettingsbyKey]);

  const { getClassSections } = useClassSection();

  const students = useAppSelector((state) => state.student.students);
  const pagination = useAppSelector((state) => state.student.pagination);

  const { classSectionRelations } = useAppSelector(
    (state) => state.classSection
  );

  const [search, setSearch] = useState("");
    const [debouncedSearch, setDebouncedSearch] = useState("");
  const [rollText, setRollText] = useState("");
  const [rollFilter, setRollFilter] = useState<{ from?: number; to?: number }>({});
  const rollInvalid = parseRollFilter(rollText) === null;
  const [reloadKey, setReloadKey] = useState(0);
  const [exporting, setExporting] = useState<"csv" | "xlsx" | null>(null);
  const reloadList = () => setReloadKey((key) => key + 1);
  const [page, setPage] = useState(1);
  const [itemsPerPage, setItemsPerPage] = useState(10);
  const [isLoading, setIsLoading] = useState(false);
  const [selectedClassId, setSelectedClassId] = useState("");
  const [selectedSectionId, setSelectedSectionId] = useState("");

  const [statusFilter, setStatusFilter] = useState<StudentStatusFilter>("all");

  const [editItem, setEditItem] = useState<Student | null>(null);
  const [viewItem, setViewItem] = useState<Student | null>(null);
  const [deleteItem, setDeleteItem] = useState<Student | null>(null);
  const [restoreItem, setRestoreItem] = useState<Student | null>(null);
  const [permanentDeleteItem, setPermanentDeleteItem] = useState<Student | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [loading , setLoading] = useState(false)
  const [uploadOpen, setUploadOpen] = useState(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadSummary, setUploadSummary] = useState<string | null>(null);
  const [uploadErrors, setUploadErrors] = useState<Array<{ rowNumber: number; errors: string[] }>>([]);

  const [studentCodeRules, setStudentCodeRules] = useState<StudentCodeRules>({
    generationType: "auto",
  });
  const [codeSettingsLoading, setCodeSettingsLoading] = useState(false);
  const [codeSettingsError, setCodeSettingsError] = useState("");

  const classOptions = useMemo(
    () =>
      Array.from(
        new Map(
          classSectionRelations.map((item) => [String(item.class_id), item.class_name]),
        ).entries(),
      ).map(([id, name]) => ({ id, name })),
    [classSectionRelations],
  );

  const sectionOptions = useMemo(
    () =>
      classSectionRelations
        .filter((item) => String(item.class_id) === selectedClassId)
        .map((item) => ({
          id: String(item.section_id),
          name: item.section_name,
        })),
    [classSectionRelations, selectedClassId],
  );

    /*
   * After a save: the student to show. loadStudents asks the server for the
   * page that holds it, jumps there, then scrolls to and highlights the row.
   */
  const focusRef = useRef<number | null>(null);
  // Page we already loaded ourselves (so the page-change effect doesn't load it again).
  const skipLoadForPage = useRef<number | null>(null);
  const [highlightId, setHighlightId] = useState<number | null>(null);
  const [scrollToId, setScrollToId] = useState<number | null>(null);

  const loadStudents = async (
    status: StudentStatusFilter,
    currentPage = page,
    currentLimit = itemsPerPage,
    classId = selectedClassId ? Number(selectedClassId) : undefined,
    sectionId = selectedSectionId ? Number(selectedSectionId) : undefined,
    keyword = debouncedSearch,
  ) => {
        const focusId = focusRef.current;
    try {
      // A refresh for a just-saved student stays in place (no skeleton).
      if (!focusId) setIsLoading(true);
      const response = await getStudents(
        status,
        currentPage,
        currentLimit,
        classId,
        sectionId,
        undefined,
        keyword,
        rollFilter,
        focusId,
      );

      if (focusId && response) {
        focusRef.current = null;
        const filtering =
          status !== "all" || Boolean(classId || sectionId || keyword || rollFilter.from || rollFilter.to);
        if (response.focus_found === false && filtering) {
          // Hidden by the tab or a filter: show everyone and try again
          // (clearing them re-runs the load effect, which keeps the focus).
          focusRef.current = focusId;
          setSearch("");
          setDebouncedSearch("");
          setRollText("");
          setRollFilter({});
          setSelectedClassId("");
          setSelectedSectionId("");
          setStatusFilter("all");
          return;
        }
        if (response.page !== currentPage) {
          skipLoadForPage.current = response.page;
          setPage(response.page);
        }
        if (response.focus_found) setScrollToId(focusId);
      } else if (response && currentPage > response.totalPages) {
        setPage(Math.max(1, response.totalPages));
      }
    } catch (error) {
      console.error("Failed to fetch students:", error);
    } finally {
      setIsLoading(false);
    }
  };

  // Search runs on the server (across every page), after the user pauses typing.
  useEffect(() => {
        const timer = window.setTimeout(() => setDebouncedSearch(search.trim()), SEARCH_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [search]);

  // Same pause for the roll box; an unfinished/invalid entry keeps the last good filter.
  useEffect(() => {
    const timer = window.setTimeout(() => {
      const parsed = parseRollFilter(rollText);
      if (!parsed) return;
      setRollFilter((current) =>
        current.from === parsed.from && current.to === parsed.to ? current : parsed,
      );
    }, SEARCH_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [rollText]);

    useEffect(() => {
    if (skipLoadForPage.current === page) {
      skipLoadForPage.current = null;
      return;
    }
    void loadStudents(
      statusFilter,
      page,
      itemsPerPage,
      selectedClassId ? Number(selectedClassId) : undefined,
      selectedSectionId ? Number(selectedSectionId) : undefined,
      debouncedSearch,
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [statusFilter, page, itemsPerPage, selectedClassId, selectedSectionId, debouncedSearch, rollFilter, reloadKey]);

    // Scroll to the saved student once its page has rendered, then highlight it briefly.
  useEffect(() => {
    if (scrollToId === null || isLoading) return;
    const frame = requestAnimationFrame(() => {
      document.querySelector(`[data-row-id="${scrollToId}"]`)?.scrollIntoView({ behavior: "smooth", block: "center" });
      setHighlightId(scrollToId);
      setScrollToId(null);
    });
    return () => cancelAnimationFrame(frame);
  }, [scrollToId, isLoading, students]);

  useEffect(() => {
    if (highlightId === null) return;
    const timer = window.setTimeout(() => setHighlightId(null), 2500);
    return () => window.clearTimeout(timer);
  }, [highlightId]);

  /** Reload, landing on the page that holds this student. */
  const showSavedStudent = (id: unknown) => {
    const studentId = Number(id);
    if (Number.isInteger(studentId) && studentId > 0) focusRef.current = studentId;
    reloadList();
  };

  useEffect(() => {
    getClassSections("all");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const studentFormOpen = addOpen || Boolean(editItem);

  useEffect(() => {
    if (!studentFormOpen) return;

    let active = true;

    const loadStudentCodeSettings = async () => {
      setCodeSettingsLoading(true);
      setCodeSettingsError("");

      try {
        const response = await getSettingsByKeyRef.current("students");
        if (!active) return;

        const settings = normalizeSettings(response);

        const generationType = String(
          settings.find((s) => s.key === "student_code_generated_by")?.value ?? "",
        )
          .trim()
          .toLowerCase();

        // Not configured yet (or anything other than "manual") means codes are generated automatically.
        if (generationType !== "manual") {
          setStudentCodeRules({ generationType: "auto" });
          return;
        }

        const prefix = String(
          settings.find((s) => s.key === "student_code_prefix")?.value ?? "",
        )
          .trim()
          .toUpperCase();

        if (!prefix) {
          throw new Error(
            "Student codes are set to manual, but no prefix is saved. Add one in Settings → Students.",
          );
        }

        const digitLength = Number(
          settings.find((s) => s.key === "student_code_length")?.value,
        );

        if (!Number.isInteger(digitLength) || digitLength <= 0) {
          throw new Error(
            "Student codes are set to manual, but the code length is missing. Set it in Settings → Students.",
          );
        }

        setStudentCodeRules({ generationType: "manual", prefix, digitLength });
      } catch (error) {
        if (!active) return;
        setCodeSettingsError(
          error instanceof Error
            ? error.message
            : "Unable to load student code settings",
        );
      } finally {
        if (active) setCodeSettingsLoading(false);
      }
    };

    void loadStudentCodeSettings();

    return () => {
      active = false;
    };
    // getSettingsbyKey is intentionally excluded — useSettings() returns a
    // new function identity every render, so depending on it directly would
    // re-run this effect (and re-flip codeSettingsLoading) on every render
    // while the form is open. getSettingsByKeyRef always has the latest one.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [studentFormOpen]);

  const classSectionOptions = useMemo(
    () =>
      classSectionRelations.map((item) => ({
        label: `${item.class_name} - ${item.section_name}${item.teacher_name ? ` (${item.teacher_name})` : ""
          }`,
        value: String(item.id),
      })),
    [classSectionRelations],
  );

  const addFields: FieldDef[] = useMemo(() => {
    const fields: FieldDef[] = [
      PHOTO_FIELD,
      { key: "first_name", label: "First Name", required: true },
      { key: "last_name", label: "Last Name" },
      {
        key: "email",
        label: "Email",
        type: "email",
        checkExistAt: [{ at: "student" }],
      },
      {
        key: "phone",
        label: "Phone",
        type: "tel",
        checkExistAt: [{ at: "student" }],
      },
      {
        key: "password",
        label: "Password",
        type: "password",
        required: true,
        placeholder: "Minimum 6 characters",
      },
      {
        key: "status",
        label: "Status",
        type: "select",
        options: [
          { label: "Active", value: "active" },
          { label: "Inactive", value: "inactive" },
        ],
      },
      {
        key: "class_section_id",
        label: "Class & Section",
        type: "select",
        options: classSectionOptions,
      },
      ...META_FIELDS,
    ];

    if (studentCodeRules.generationType === "manual") {
      fields.splice(3, 0, {
        key: "student_code",
        label: `Student Code (${studentCodeRules.prefix}...)`,
        required: true,
        placeholder: `Enter ${studentCodeRules.digitLength} digits`,
        checkExistAt: [{ at: "student" }],
      });
    }

    return fields;
  }, [classSectionOptions, studentCodeRules]);

  const editFields: FieldDef[] = useMemo(
    () => [
      PHOTO_FIELD,
      { key: "first_name", label: "First Name", required: true },
      { key: "last_name", label: "Last Name" },
      { key: "email", label: "Email", type: "email" },
      { key: "phone", label: "Phone", type: "tel" },
      {
        key: "password",
        label: "New Password",
        type: "password",
        placeholder: "Leave blank to keep unchanged",
      },
      {
        key: "class_section_id",
        label: "Class & Section",
        type: "select",
        options: classSectionOptions,
      },
      {
        key: "status",
        label: "Status",
        type: "select",
        options: [
          { label: "Active", value: "active" },
          { label: "Inactive", value: "inactive" },
        ],
      },
      ...META_FIELDS,
    ],
    [classSectionOptions],
  );

  const tableData: StudentTableRow[] = useMemo(
    () =>
      students.map((student) => ({
        ...student,
        full_name: getFullName(student),
        class_label: getClassLabel(student),
        roll_label: student.roll_no ? String(student.roll_no) : "—",
        avatar_url: getProfileImageUrl(
          typeof student.meta?.profile_image === "string" ? student.meta.profile_image : undefined,
        ),
      })),
    [students],
  );

  const totalPages = Math.max(1, pagination.totalPages || 1);
  const paginatedData = tableData;
  const firstRow = pagination.total === 0 ? 0 : (page - 1) * itemsPerPage + 1;
  const lastRow = Math.min(pagination.total, (page - 1) * itemsPerPage + tableData.length);

  const buildAddPayload = (values: FormValues): AddStudentPayload => ({
    first_name: String(values.first_name ?? "").trim(),
    last_name: String(values.last_name ?? "").trim() || undefined,
    student_code:
      studentCodeRules.generationType === "manual"
        ? String(values.student_code ?? "").trim()
        : undefined,
    email: String(values.email ?? "").trim() || undefined,
    phone: String(values.phone ?? "").trim() || undefined,
    password: String(values.password ?? ""),
    status: String(values.status ?? "active"),
    class_section_id: values.class_section_id
      ? Number(values.class_section_id)
      : undefined,
    meta: buildMetaPayload(values),
  });

  const handleAdd = async (values: FormValues) => {
  if (codeSettingsLoading || codeSettingsError) return;

  try {
    setLoading(true);

    const payload = buildAddPayload(values);
    const result = await addStudentRecord(payload);

        if (result) {
      setAddOpen(false);
      showSavedStudent((result as { id?: number }).id);
    }
  } finally {
    setLoading(false);
  }
};
const handleEdit = async (values: FormValues) => {
  if (!editItem) return;

  try {
    setLoading(true);
    const payload = {
      id: editItem.id,
      first_name: String(values.first_name ?? "").trim(),
      last_name: String(values.last_name ?? "").trim() || undefined,
      email: String(values.email ?? "").trim() || undefined,
      phone: String(values.phone ?? "").trim() || undefined,
      password: String(values.password ?? "").trim() || undefined,
      status: String(values.status ?? "active"),
      class_section_id: values.class_section_id
        ? Number(values.class_section_id)
        : undefined,
      meta: buildMetaPayload(values, editItem.meta),
    };

    const result = await updateStudentRecord(payload);

        if (result) {
      const savedId = editItem.id;
      setEditItem(null);
      showSavedStudent(savedId);
    }
  } finally {
    setLoading(false);
  }
};
  const handleDelete = async () => {
    if (!deleteItem) return;
    const result = await deleteStudentRecord(deleteItem.id);
    if (result) {
      setDeleteItem(null);
      reloadList();
    }
  };

  const handleRestore = async () => {
    if (!restoreItem) return;
    const result = await restoreStudentRecord(restoreItem.id);
    if (result) {
      setRestoreItem(null);
      reloadList();
    }
  };

  const handlePermanentDelete = async () => {
    if (!permanentDeleteItem) return;
    const result = await hardDeleteStudentRecord(permanentDeleteItem.id);
    if (result) {
      setPermanentDeleteItem(null);
      reloadList();
    }
  };

  const handleDownloadSample = () => {
    const firstSection = classSectionRelations[0];
    const secondSection = classSectionRelations[1] ?? firstSection;
    const sampleRows = [
      ["first_name", "last_name", "email", "phone", "password", "status", "class_section_id"],
      ["Alice", "Johnson", "alice@example.com", "9876543210", "secret123", "active", firstSection ? firstSection.id : 1],
      ["Bob", "Smith", "bob@example.com", "9123456780", "secret123", "inactive", secondSection ? secondSection.id : 2],
    ];

    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(sampleRows), "Students");

    // Second sheet so people can look up which class_section_id to use.
    const referenceRows = [
      ["class_section_id", "Class", "Section", "Class teacher"],
      ...classSectionRelations.map((item) => [item.id, item.class_name, item.section_name, item.teacher_name ?? ""]),
    ];
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(referenceRows), "Class section IDs");

    XLSX.writeFile(workbook, "student_bulk_upload_sample.xlsx");
  };

  /** Fetch every student matching the current filters and search (all pages). */
  const fetchAllStudentsForExport = async (): Promise<Student[]> => {
    const all: Student[] = [];
    let currentPage = 1;
    let lastPage = 1;

    do {
      const response = await api.get("/student/get-students", {
        params: {
          status: statusFilter,
          page: currentPage,
          limit: EXPORT_PAGE_SIZE,
          ...(selectedClassId ? { class_id: Number(selectedClassId) } : {}),
          ...(selectedSectionId ? { section_id: Number(selectedSectionId) } : {}),
                    ...(debouncedSearch ? { search: debouncedSearch } : {}),
          ...(rollFilter.from ? { roll_from: rollFilter.from } : {}),
          ...(rollFilter.to ? { roll_to: rollFilter.to } : {}),
        },
      });
      const data = response.data?.data;
      all.push(...(Array.isArray(data?.students) ? data.students : []));
      lastPage = Number(data?.totalPages ?? 1);
      currentPage += 1;
    } while (currentPage <= lastPage && currentPage <= 1000);

    return all;
  };

  const handleExportStudents = async (format: "csv" | "xlsx") => {
    try {
      setExporting(format);
      const exportStudents = await fetchAllStudentsForExport();

      if (exportStudents.length === 0) {
        toast.info("There are no students to export with the current filters.");
        return;
      }

      const rows = exportStudents.map((student) => ({
        "Student Code": student.student_code ?? "",
        "First Name": student.first_name ?? "",
        "Last Name": student.last_name ?? "",
        Email: student.email ?? "",
        Phone: student.phone ?? "",
        Status: student.status ?? "",
        Class: student.class_name ?? "",
        Section: student.section_name ?? "",
        "Created At": student.created_at ? new Date(student.created_at).toLocaleString() : "",
      }));

      const worksheet = XLSX.utils.json_to_sheet(rows);
      const workbook = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(workbook, worksheet, "Students");

      const stamp = new Date().toISOString().slice(0, 10);
      XLSX.writeFile(workbook, `students_${stamp}.${format}`, { bookType: format });
      toast.success(`Exported ${rows.length} student${rows.length === 1 ? "" : "s"}.`);
    } catch {
      // The API client already shows an error toast.
    } finally {
      setExporting(null);
    }
  };

  const handleBulkUpload = async () => {
    if (!selectedFile) return;

    try {
      setUploading(true);
      setUploadErrors([]);
      setUploadSummary(null);

      const result = await bulkUploadStudents(selectedFile);
      setUploadSummary(result?.message ?? "Students uploaded successfully.");
      setSelectedFile(null);
      setUploadOpen(false);
      reloadList();
    } catch (error: any) {
      const backendErrors = error?.response?.data?.errors ?? [];
      const message = error?.response?.data?.message ?? "Unable to upload students.";
      setUploadSummary(message);
      setUploadErrors(Array.isArray(backendErrors) ? backendErrors : []);
    } finally {
      setUploading(false);
    }
  };

  const handleViewClick = (row: Record<string, unknown>) => {
    const selected = students.find((student) => student.id === Number(row.id));
    if (selected) setViewItem(selected);
  };

  const handleEditClick = (row: Record<string, unknown>) => {
    if (statusFilter === "trash") return;
    const selected = students.find((student) => student.id === Number(row.id));
    if (selected) setEditItem(selected);
  };

  const handleDeleteClick = (row: Record<string, unknown>) => {
    const selected = students.find((student) => student.id === Number(row.id));
    if (!selected) return;

    if (statusFilter === "trash") {
      setPermanentDeleteItem(selected);
    } else {
      setDeleteItem(selected);
    }
  };

  const handleRestoreClick = (row: Record<string, unknown>) => {
    const selected = students.find((student) => student.id === Number(row.id));
    if (selected) setRestoreItem(selected);
  };

 const editInitialValues = useMemo<FormValues | undefined>(() => {
  if (!editItem) {
    return undefined;
  }

  return {
    first_name: editItem.first_name ?? "",
    last_name: editItem.last_name ?? "",
    email: editItem.email ?? "",
    phone: editItem.phone ?? "",
    password: "",
    class_section_id: editItem.class_section_id
      ? String(editItem.class_section_id)
      : "",
    status: editItem.status ?? "active",

    ...META_FIELD_KEYS.reduce<FormValues>((values, key) => {
      const metaValue = editItem.meta?.[key];

      values[key] =
        metaValue === undefined || metaValue === null
          ? ""
          : String(metaValue);

      return values;
    }, {}),
  };
}, [editItem]);
  return (
    <div>
      <Breadcrumb items={[{ label: "Students" }]} />

      <PageHeader
        title="Students"
        description={`${pagination.total} student records`}
        action={
          <div className="flex flex-wrap items-center gap-2">
            {user?.role === "admin" && (
              <>
                <Link to="/admin/id-cards?type=student" className="inline-flex items-center gap-2 px-4 py-2 border border-border bg-background text-foreground text-sm font-medium rounded-lg hover:bg-muted transition-colors">
                  <IdCard className="w-4 h-4" />
                  ID Cards
                </Link>
                <button
                  onClick={() => void handleExportStudents("csv")}
                  disabled={exporting !== null}
                  className="inline-flex items-center gap-2 px-4 py-2 border border-border bg-background text-foreground text-sm font-medium rounded-lg hover:bg-muted transition-colors disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {exporting === "csv" ? <LoaderCircle className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
                  Export CSV
                </button>
                <button
                  onClick={() => void handleExportStudents("xlsx")}
                  disabled={exporting !== null}
                  className="inline-flex items-center gap-2 px-4 py-2 border border-border bg-background text-foreground text-sm font-medium rounded-lg hover:bg-muted transition-colors disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {exporting === "xlsx" ? <LoaderCircle className="w-4 h-4 animate-spin" /> : <FileSpreadsheet className="w-4 h-4" />}
                  Export Excel
                </button>
                <button
                  onClick={() => {
                    setSelectedFile(null);
                    setUploadErrors([]);
                    setUploadSummary(null);
                    setUploadOpen(true);
                  }}
                  className="inline-flex items-center gap-2 px-4 py-2 border border-border bg-background text-foreground text-sm font-medium rounded-lg hover:bg-muted transition-colors"
                >
                  <Upload className="w-4 h-4" />
                  Upload CSV/Excel
                </button>
              </>
            )}
            <button
              onClick={() => setAddOpen(true)}
              className="inline-flex items-center gap-2 px-4 py-2 bg-primary text-primary-foreground text-sm font-medium rounded-lg hover:opacity-90 transition-opacity"
              data-testid="add-student-btn"
            >
              <Plus className="w-4 h-4" />
              Add Student
            </button>
          </div>
        }
      />

      <div className="bg-card border border-border rounded-xl overflow-hidden">
        <div className="p-5 border-b border-border">
          <div className="flex flex-col lg:flex-row gap-4 lg:items-center">
            <div className="relative max-w-sm">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
              <input
                type="search"
                placeholder="Search name, code, email or phone"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                className="w-full h-9 pl-9 pr-4 bg-muted rounded-lg text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/30"
                data-testid="students-search"
              />
            </div>

            <div className="flex flex-wrap items-center gap-3 lg:ml-auto">
              <label className="flex items-center gap-2 text-sm text-muted-foreground">
                <span>Class</span>
                <select
                  value={selectedClassId}
                  onChange={(e) => {
                    const nextClassId = e.target.value;
                    setSelectedClassId(nextClassId);
                    setSelectedSectionId("");
                    setPage(1);
                  }}
                  className="h-9 rounded-lg border border-border bg-background px-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/30"
                >
                  <option value="">All Classes</option>
                  {classOptions.map((classItem) => (
                    <option key={classItem.id} value={classItem.id}>
                      {classItem.name}
                    </option>
                  ))}
                </select>
              </label>

              <label className="flex items-center gap-2 text-sm text-muted-foreground">
                <span>Section</span>
                <select
                  value={selectedSectionId}
                  onChange={(e) => {
                    setSelectedSectionId(e.target.value);
                    setPage(1);
                  }}
                  disabled={!selectedClassId}
                  className="h-9 rounded-lg border border-border bg-background px-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/30 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  <option value="">All Sections</option>
                  {sectionOptions.map((section) => (
                    <option key={section.id} value={section.id}>
                      {section.name}
                    </option>
                  ))}
                </select>
              </label>

                            <label className="flex items-center gap-2 text-sm text-muted-foreground">
                <span>Roll</span>
                <input
                  type="text"
                  inputMode="numeric"
                  value={rollText}
                  onChange={(e) => {
                    setRollText(e.target.value);
                    setPage(1);
                  }}
                  placeholder="5 or 1-10"
                  title={
                    rollInvalid
                      ? "Type one roll (5) or a range (1-10)"
                      : "One roll (5), a range (1-10) or from a roll up (10-). Best with a class & section chosen."
                  }
                  aria-invalid={rollInvalid}
                  className={`h-9 w-24 rounded-lg border bg-background px-2 text-sm text-foreground focus:outline-none focus:ring-2 ${
                    rollInvalid ? "border-red-400 focus:ring-red-200" : "border-border focus:ring-primary/30"
                  }`}
                />
                {rollText && (
                  <button
                    type="button"
                    onClick={() => {
                      setRollText("");
                      setPage(1);
                    }}
                    className="text-xs text-muted-foreground hover:text-foreground hover:underline"
                    aria-label="Clear roll filter"
                  >
                    Clear
                  </button>
                )}
              </label>

              <label className="flex items-center gap-2 text-sm text-muted-foreground">
                <span>Rows</span>
                <select
                  value={itemsPerPage}
                  onChange={(e) => {
                    const nextLimit = Number(e.target.value);
                    setItemsPerPage(nextLimit);
                    setPage(1);
                  }}
                  className="h-9 rounded-lg border border-border bg-background px-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/30"
                >
                  {[5, 10, 20].map((limit) => (
                    <option key={limit} value={limit}>
                      {limit}
                    </option>
                  ))}
                </select>
              </label>

              <StatusTabs
                options={statusTabs}
                value={statusFilter}
                onChange={(value) => {
                  setStatusFilter(value);
                  setPage(1);
                }}
                disabled={isLoading}
              />
            </div>
          </div>
        </div>

        <div className="px-6">
          {isLoading ? (
            <ListingSkeleton columns={columns.length} rows={itemsPerPage} />
          ) : (
                        <DataTable
              highlightId={highlightId}
              columns={columns}
              data={paginatedData as unknown as Record<string, unknown>[]}
              onView={handleViewClick}
              onEdit={statusFilter !== "trash" ? handleEditClick : undefined}
              onDelete={statusFilter !== "trash" ? handleDeleteClick : undefined}
              onRestore={statusFilter === "trash" ? handleRestoreClick : undefined}
              onPermanentDelete={statusFilter === "trash" ? handleDeleteClick : undefined}
              emptyMessage={
                                rollFilter.from || rollFilter.to
                  ? `No students with roll ${
                      rollFilter.from === rollFilter.to
                        ? rollFilter.from
                        : `${rollFilter.from ?? 1} to ${rollFilter.to ?? "the last"}`
                    }${debouncedSearch ? ` match "${debouncedSearch}"` : ""}.`
                  : debouncedSearch
                  ? `No students match "${debouncedSearch}".`
                  : statusFilter === "trash"
                    ? "Trash is empty."
                    : "No students found."
              }
            />
          )}
        </div>

        <div className="px-6 py-4 border-t border-border flex items-center justify-between">
          <span className="text-sm text-muted-foreground">
            {pagination.total === 0
              ? "No students"
              : `Showing ${firstRow}–${lastRow} of ${pagination.total} students`}
          </span>
          <Pagination currentPage={page} totalPages={totalPages} onPageChange={setPage} />
        </div>
      </div>

      <FormModal
        isOpen={addOpen}
        onClose={() => setAddOpen(false)}
        onSubmit={handleAdd}
        title="Add New Student"
        fields={addFields}
        submitLabel={
          codeSettingsLoading ? "Loading settings..." : "Add Student"
        }
        isSubmitting={loading}
      />
      {addOpen && codeSettingsLoading && (
        <div className="fixed bottom-4 right-4 flex items-center gap-2 rounded-lg border border-border bg-card px-3 py-2 text-sm text-muted-foreground shadow-md">
          <LoaderCircle className="h-4 w-4 animate-spin" />
          Loading student code settings...
        </div>
      )}
      {addOpen && codeSettingsError && (
        <div className="fixed bottom-4 right-4 max-w-sm rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-700 shadow-md">
          {codeSettingsError}
        </div>
      )}

      <FormModal
        isOpen={!!editItem}
        onClose={() => setEditItem(null)}
        onSubmit={handleEdit}
        title="Edit Student"
        fields={editFields}
        initialValues={editInitialValues}
        submitLabel="Save Changes"
        isSubmitting={loading}
      />

      <ConfirmModal
        isOpen={!!deleteItem}
        onClose={() => setDeleteItem(null)}
        onConfirm={handleDelete}
        title="Delete Student"
        description={`Are you sure you want to move "${deleteItem ? getFullName(deleteItem) : ""}" to trash? You can restore it later.`}
        confirmLabel="Move to Trash"
      />

      <ConfirmModal
        isOpen={!!restoreItem}
        onClose={() => setRestoreItem(null)}
        onConfirm={handleRestore}
        title="Restore Student"
        description={`Are you sure you want to restore "${restoreItem ? getFullName(restoreItem) : ""}"? It will be moved back to the active list.`}
        confirmLabel="Restore Student"
      />

      <ConfirmModal
        isOpen={!!permanentDeleteItem}
        onClose={() => setPermanentDeleteItem(null)}
        onConfirm={handlePermanentDelete}
        title="Permanently Delete Student"
        description={`Are you sure you want to permanently delete "${permanentDeleteItem ? getFullName(permanentDeleteItem) : ""}"? This action cannot be undone.`}
        confirmLabel="Delete Permanently"
        variant="danger"
      />

      <Modal isOpen={!!viewItem} onClose={() => setViewItem(null)} title="Student Details" size="lg">
        {viewItem && (
          <StudentDetails
            student={viewItem}
            onEdit={
              statusFilter !== "trash"
                ? () => {
                    setEditItem(viewItem);
                    setViewItem(null);
                  }
                : undefined
            }
          />
        )}
      </Modal>

      <Modal isOpen={uploadOpen} onClose={() => setUploadOpen(false)} title="Bulk Student Upload" size="lg">
        <div className="space-y-4">
          <div className="flex items-center justify-between rounded-lg border border-dashed border-border bg-muted/40 p-4">
            <div className="flex items-center gap-3">
              <div className="rounded-lg bg-primary/10 p-2 text-primary">
                <FileSpreadsheet className="h-5 w-5" />
              </div>
              <div>
                <p className="text-sm font-medium text-foreground">Upload CSV or Excel file</p>
                <p className="text-xs text-muted-foreground">Accepted: .csv, .xls, .xlsx. The sample includes a sheet listing every class_section_id.</p>
              </div>
            </div>
            <button
              type="button"
              onClick={handleDownloadSample}
              className="inline-flex items-center gap-2 rounded-lg border border-border bg-background px-3 py-2 text-xs font-medium text-foreground hover:bg-muted"
            >
              <Download className="h-3.5 w-3.5" />
              Download sample
            </button>
          </div>

          <input
            type="file"
            accept=".csv,.xls,.xlsx"
            onChange={(event) => setSelectedFile(event.target.files?.[0] ?? null)}
            className="block w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground file:mr-3 file:rounded-md file:border-0 file:bg-primary file:px-3 file:py-2 file:text-sm file:font-medium file:text-primary-foreground"
          />

          {selectedFile && (
            <div className="rounded-lg border border-border bg-muted/20 px-3 py-2 text-sm text-foreground">
              Selected file: <span className="font-medium">{selectedFile.name}</span>
            </div>
          )}

          {uploadSummary && (
            <div className={`rounded-lg border px-3 py-2 text-sm ${uploadSummary.toLowerCase().includes("failed") || uploadSummary.toLowerCase().includes("invalid") ? "border-red-200 bg-red-50 text-red-700" : "border-green-200 bg-green-50 text-green-700"}`}>
              {uploadSummary}
            </div>
          )}

          {uploadErrors.length > 0 && (
            <div className="max-h-64 overflow-auto rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
              <p className="mb-2 font-medium">Invalid rows:</p>
              <ul className="space-y-2">
                {uploadErrors.map((entry) => (
                  <li key={`row-${entry.rowNumber}`}>
                    <span className="font-semibold">Row {entry.rowNumber}:</span>
                    <ul className="ml-4 list-disc">
                      {entry.errors.map((error, index) => <li key={`${entry.rowNumber}-${index}`}>{error}</li>)}
                    </ul>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => {
                setUploadOpen(false);
                setSelectedFile(null);
                setUploadErrors([]);
                setUploadSummary(null);
              }}
              className="rounded-lg bg-muted px-4 py-2 text-sm font-medium text-foreground"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleBulkUpload}
              disabled={!selectedFile || uploading}
              className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground disabled:cursor-not-allowed disabled:opacity-50"
            >
              {uploading && <LoaderCircle className="h-4 w-4 animate-spin" />}
              {uploading ? "Uploading..." : "Upload Students"}
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Student view modal                                                  */
/* ------------------------------------------------------------------ */

function formatMetaValue(field: FieldDef, raw: unknown): string {
  if (raw === null || raw === undefined) return "";
  const value = String(raw).trim();
  if (!value) return "";

  if (field.type === "select") {
    return field.options?.find((option) => String(option.value) === value)?.label ?? value;
  }

  if (field.type === "date") {
    // Plain "YYYY-MM-DD" is read as a local date so it never shifts by a day.
    const ymd = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
    const date = ymd ? new Date(Number(ymd[1]), Number(ymd[2]) - 1, Number(ymd[3])) : new Date(value);
    return Number.isNaN(date.getTime())
      ? value
      : date.toLocaleDateString(undefined, { day: "2-digit", month: "short", year: "numeric" });
  }

  return value;
}

function StudentDetails({ student, onEdit }: { student: Student; onEdit?: () => void }) {
  const fullName = getFullName(student) || "Unnamed student";
  const photo = getProfileImageUrl(
    typeof student.meta?.profile_image === "string" ? student.meta.profile_image : null,
  );
  const initials =
    `${student.first_name?.[0] ?? ""}${student.last_name?.[0] ?? ""}`.toUpperCase() || "?";
  const isActive = student.status === "active";

  // Only sections with at least one saved value are shown.
  const groups = META_FIELD_GROUPS.map((group) => ({
    section: group.section,
    items: group.fields
      .map((field) => ({ field, value: formatMetaValue(field, student.meta?.[field.key]) }))
      .filter((item) => item.value),
  })).filter((group) => group.items.length > 0);

  return (
    <div className="max-h-[70vh] space-y-5 overflow-y-auto pr-2 text-sm">
      <div className="flex flex-col gap-4 rounded-xl border border-border bg-muted/40 p-4 sm:flex-row sm:items-center">
        {photo ? (
          <a href={photo} target="_blank" rel="noreferrer" title="Open full photo" className="shrink-0">
            <img
              src={photo}
              alt={fullName}
              className="h-20 w-20 rounded-full border-2 border-background object-cover shadow-md ring-2 ring-primary/30"
            />
          </a>
        ) : (
          <div className="flex h-20 w-20 shrink-0 items-center justify-center rounded-full bg-primary text-xl font-semibold text-primary-foreground shadow-md">
            {initials}
          </div>
        )}

        <div className="min-w-0 flex-1">
          <h3 className="truncate text-lg font-semibold text-foreground">{fullName}</h3>
          <p className="text-muted-foreground">{student.student_code || "-"}</p>
          <div className="mt-2 flex flex-wrap gap-2">
                        <span className="rounded-full bg-primary/10 px-2.5 py-0.5 text-xs font-medium text-primary">
              {getClassLabel(student)}
            </span>
            {(student.roll_no ?? student.current_class?.roll_no) ? (
              <span className="rounded-full bg-[#eef0fd] px-2.5 py-0.5 text-xs font-semibold text-[#1a1d70]">
                Roll {student.roll_no ?? student.current_class?.roll_no}
              </span>
            ) : null}
            <span
              className={`rounded-full px-2.5 py-0.5 text-xs font-medium capitalize ${
                isActive ? "bg-emerald-100 text-emerald-700" : "bg-slate-200 text-slate-600"
              }`}
            >
              {student.status || "-"}
            </span>
          </div>
        </div>

        <div className="flex gap-2 self-start sm:self-center">
          <Link
            to={`/admin/id-cards?type=student&ids=${student.id}`}
            className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-background px-3 py-1.5 text-sm font-medium text-foreground transition-colors hover:bg-muted"
          >
            <IdCard className="h-4 w-4" />
            ID card
          </Link>
          {onEdit && (
            <button
              type="button"
              onClick={onEdit}
              className="rounded-lg border border-border bg-background px-3 py-1.5 text-sm font-medium text-foreground transition-colors hover:bg-muted"
            >
              Edit
            </button>
          )}
        </div>
      </div>

      <DetailSection title="Basic Information">
        <DetailItem label="Email" value={student.email} />
        <DetailItem label="Phone" value={student.phone} />
        <DetailItem label="Class" value={getClassLabel(student)} />
        <DetailItem
          label="Admitted On"
          value={
            student.created_at
              ? new Date(student.created_at).toLocaleDateString(undefined, {
                  day: "2-digit",
                  month: "short",
                  year: "numeric",
                })
              : null
          }
        />
      </DetailSection>

      {groups.map((group) => (
        <DetailSection key={group.section} title={group.section}>
          {group.items.map(({ field, value }) => (
            <DetailItem key={field.key} label={field.label} value={value} wide={field.type === "textarea"} />
          ))}
        </DetailSection>
      ))}

      {groups.length === 0 && (
        <p className="rounded-lg border border-dashed border-border p-4 text-center text-muted-foreground">
          No additional details saved for this student yet.
        </p>
      )}
    </div>
  );
}

function DetailSection({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-xl border border-border bg-card p-4">
      <h4 className="mb-3 text-sm font-semibold text-foreground">{title}</h4>
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">{children}</div>
    </section>
  );
}

function DetailItem({ label, value, wide = false }: { label: string; value?: string | null; wide?: boolean }) {
  return (
    <div className={wide ? "md:col-span-2" : ""}>
      <p className="mb-1 text-xs font-medium uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className="break-words rounded-lg bg-muted/40 px-3 py-2 font-medium text-foreground">{value || "-"}</p>
    </div>
  );
}
