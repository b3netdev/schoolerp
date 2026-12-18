import { useEffect, useState } from "react";
import { Plus, Search } from "lucide-react";
import { DataTable, Column } from "@/components/tables/DataTable";
import { FormModal, FieldDef, FormValues } from "@/components/common/FormModal";
import { ConfirmModal } from "@/components/common/ConfirmModal";
import { Breadcrumb } from "@/components/common/Breadcrumb";
import { Pagination } from "@/components/common/Pagination";
import { PageHeader } from "@/components/common/PageHeader";
import { StatusTabs, StatusTabOption } from "@/components/common/StatusTabs";
import { ListingSkeleton } from "@/components/tables/ListingSkeleton";
import { useAppSelector } from "../../redux/hooks";
import useClassSection, {
  ClassSectionRelationStatusFilter,
} from "@/hooks/useClassSection";
import useTeacher from "@/hooks/useTeacher";
import useSection from "@/hooks/useSection";
import useClass from "@/hooks/useClass";

type ClassSectionRelationItem = {
  id: number;

  class_id: number;
  class_name: string;

  section_id: number;
  section_name: string;
  section_stream?: string | null;

  teacher_id: number | null;
  teacher_name: string;
  employee_code?: string | null;

  created_at?: string;
  updated_at?: string;
  deleted_at?: string | null;
};

const columns: Column[] = [
  { key: "class_name", label: "Class", type: "avatar-text" },
  { key: "section_name", label: "Section" },
  { key: "teacher_name", label: "Teacher" },
];

const statusTabs: StatusTabOption<ClassSectionRelationStatusFilter>[] = [
  { value: "all", label: "All" },
  { value: "trash", label: "Trash" },
];

function describeRelation(
  item: ClassSectionRelationItem | null
): string {
  if (!item) return "";

  const teacherLabel = item.teacher_name || "no teacher assigned";

  return `${item.class_name} - ${item.section_name} - ${teacherLabel}`;
}

export default function ClassSectionRelation() {
  const {
    getClassSections,
    addClassSection,
    updateClassSection,
    deleteClassSection,
    restoreClassSection,
    hardDeleteClassSection,
  } = useClassSection();
  const { getTeachers } = useTeacher();
  const { getSection } = useSection();
  const { getClasses } = useClass();

  const { teachers } = useAppSelector((state) => state.teacher);
  const { sections } = useAppSelector((state) => state.section);
  const { classes } = useAppSelector((state) => state.class);

  const { classSectionRelations } = useAppSelector(
    (state) => state.classSection
  );

  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);

  const [editItem, setEditItem] =
    useState<ClassSectionRelationItem | null>(null);

  const [deleteItem, setDeleteItem] =
    useState<ClassSectionRelationItem | null>(null);

  const [restoreItem, setRestoreItem] =
    useState<ClassSectionRelationItem | null>(null);

  const [permanentDeleteItem, setPermanentDeleteItem] =
    useState<ClassSectionRelationItem | null>(null);

  const [addOpen, setAddOpen] = useState(false);

  const [statusFilter, setStatusFilter] =
    useState<ClassSectionRelationStatusFilter>("all");
  const [isLoading, setIsLoading] = useState(false);

  const itemsPerPage = 10;

  const loadRelations = async (status: ClassSectionRelationStatusFilter) => {
    try {
      setIsLoading(true);
      await getClassSections(status);
    } catch (error) {
      console.error("Failed to fetch class section relations:", error);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadRelations(statusFilter);
  }, [statusFilter]);

  useEffect(() => {
    // Pick lists need every active teacher, not just the first page.
    getTeachers("active", 1, 100);
    getSection();
    getClasses();
  }, []);

  const classOptions = classes
    .filter((item) => item.status !== "inactive")
    .map((item) => ({
      label: String(item.class_name ?? ""),
      value: String(item.id),
    }));

  const sectionOptions = sections
    .filter((item) => item.status !== "inactive")
    .map((item) => ({
      label: String(item.name ?? ""),
      value: String(item.id),
    }));

  const teacherOptions = teachers.map((item) => ({
    label: `${item.first_name} ${item.last_name || ""}${item.employee_code ? ` (${item.employee_code})` : ""
      }`.trim(),
    value: String(item.id),
  }));

  const fields: FieldDef[] = [
    {
      key: "class_id",
      label: "Class",
      type: "select",
      required: true,
      options: classOptions,
    },
    {
      key: "section_id",
      label: "Section",
      type: "select",
      required: true,
      options: sectionOptions,
    },
    {
      key: "teacher_id",
      label: "Teacher",
      type: "select",
      required: false,
      options: teacherOptions,
    },
  ];

  const buildRelationPayload = (values: FormValues) => ({
    class_id: Number(values.class_id),
    section_id: Number(values.section_id),
    teacher_id: values.teacher_id ? Number(values.teacher_id) : null,
  });

  const filtered = classSectionRelations.filter((item) => {
    const keyword = search.toLowerCase();

    return (
      String(item.class_name ?? "").toLowerCase().includes(keyword) ||
      String(item.section_name ?? "").toLowerCase().includes(keyword) ||
      String(item.teacher_name ?? "").toLowerCase().includes(keyword)
    );
  });

  const paginatedData = filtered.slice(
    (page - 1) * itemsPerPage,
    page * itemsPerPage
  );

  const totalPages = Math.max(1, Math.ceil(filtered.length / itemsPerPage));

  const handleAdd = async (values: FormValues) => {
    const payload = buildRelationPayload(values);

    const result = await addClassSection(payload);

    if (result) {
      setAddOpen(false);
      await loadRelations(statusFilter);
    }
  };

  const handleEdit = async (values: FormValues) => {
    if (!editItem) return;

    const payload = {
      id: editItem.id,
      ...buildRelationPayload(values),
    };

    const result = await updateClassSection(payload);

    if (result) {
      setEditItem(null);
      await loadRelations(statusFilter);
    }
  };

  const handleDelete = async () => {
    if (!deleteItem) return;

    const result = await deleteClassSection(deleteItem.id);

    if (result) {
      setDeleteItem(null);
      await loadRelations(statusFilter);
    }
  };

  const handleRestore = async () => {
    if (!restoreItem) return;

    const result = await restoreClassSection(restoreItem.id);

    if (result) {
      setRestoreItem(null);
      await loadRelations(statusFilter);
    }
  };

  const handlePermanentDelete = async () => {
    if (!permanentDeleteItem) return;

    const result = await hardDeleteClassSection(permanentDeleteItem.id);

    if (result) {
      setPermanentDeleteItem(null);
      await loadRelations(statusFilter);
    }
  };

  const handleEditClick = (row: Record<string, unknown>) => {
    if (statusFilter === "trash") return;

    const rowId = Number(row.id);

    const selectedItem = classSectionRelations.find(
      (item) => item.id === rowId
    );

    if (selectedItem) {
      setEditItem(selectedItem as ClassSectionRelationItem);
    }
  };

  const handleDeleteClick = (row: Record<string, unknown>) => {
    const rowId = Number(row.id);

    const selectedItem = classSectionRelations.find(
      (item) => item.id === rowId
    );

    if (!selectedItem) return;

    if (statusFilter === "trash") {
      setPermanentDeleteItem(selectedItem as ClassSectionRelationItem);
    } else {
      setDeleteItem(selectedItem as ClassSectionRelationItem);
    }
  };

  const handleRestoreClick = (row: Record<string, unknown>) => {
    const rowId = Number(row.id);

    const selectedItem = classSectionRelations.find(
      (item) => item.id === rowId
    );

    if (selectedItem) {
      setRestoreItem(selectedItem as ClassSectionRelationItem);
    }
  };

  const editInitialValues: FormValues | undefined = editItem
    ? {
      class_id: String(editItem.class_id),
      section_id: String(editItem.section_id),
      teacher_id: editItem.teacher_id ? String(editItem.teacher_id) : "",
    }
    : undefined;

  return (
    <div>
      <Breadcrumb items={[{ label: "Class Section Relation" }]} />

      <PageHeader
        title="Class Section Relation"
        description={`${classSectionRelations.length} class-section-teacher records`}
        action={
          <button
            onClick={() => setAddOpen(true)}
            className="inline-flex items-center gap-2 px-4 py-2 bg-primary text-primary-foreground text-sm font-medium rounded-lg hover:opacity-90 transition-opacity"
            data-testid="add-class-section-relation-btn"
          >
            <Plus className="w-4 h-4" />
            Add Relation
          </button>
        }
      />

      <div className="bg-card border border-border rounded-xl overflow-hidden">
        <div className="p-5 border-b border-border">
          <div className="flex flex-col lg:flex-row gap-4 lg:items-center">
            <div className="relative max-w-sm">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />

              <input
                type="search"
                placeholder="Search class, section, teacher..."
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                className="w-full h-9 pl-9 pr-4 bg-muted rounded-lg text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/30"
                data-testid="class-section-relation-search"
              />
            </div>
            <StatusTabs
              options={statusTabs}
              value={statusFilter}
              onChange={(value) => {
                setStatusFilter(value);
                setPage(1);
              }}
              disabled={isLoading}
              className="lg:ml-auto"
            />
          </div>
        </div>

        <div className="px-6">
          {isLoading ? (
            <ListingSkeleton columns={columns.length} rows={paginatedData.length} />
          ) : (
            <DataTable
              columns={columns}
              data={paginatedData.map((item) => ({
                id: item.id,
                class_id: item.class_id,
                class_name: item.class_name,
                section_id: item.section_id,
                section_name: item.section_name,
                teacher_id: item.teacher_id,
                teacher_name: item.teacher_name || "Not assigned",
                employee_code: item.employee_code,
                created_at: item.created_at,
                updated_at: item.updated_at,
              }))}
              onEdit={statusFilter !== "trash" ? handleEditClick : undefined}
              onDelete={statusFilter !== "trash" ? handleDeleteClick : undefined}
              onRestore={statusFilter === "trash" ? handleRestoreClick : undefined}
              onPermanentDelete={statusFilter === "trash" ? handleDeleteClick : undefined}
            />
          )}
        </div>

        <div className="px-6 py-4 border-t border-border flex items-center justify-between">
          <span className="text-sm text-muted-foreground">
            Showing {paginatedData.length} of {filtered.length} records
          </span>

          <Pagination
            currentPage={page}
            totalPages={totalPages}
            onPageChange={setPage}
          />
        </div>
      </div>

      <FormModal
        isOpen={addOpen}
        onClose={() => setAddOpen(false)}
        onSubmit={handleAdd}
        title="Make Class Section Relation"
        fields={fields}
        submitLabel="Make Relation"
      />

      <FormModal
        isOpen={!!editItem}
        onClose={() => setEditItem(null)}
        onSubmit={handleEdit}
        title="Edit Class Section Relation"
        fields={fields}
        initialValues={editInitialValues}
        submitLabel="Save Changes"
      />

      <ConfirmModal
        isOpen={!!deleteItem}
        onClose={() => setDeleteItem(null)}
        onConfirm={handleDelete}
        title="Delete Relation"
        description={`Are you sure you want to move "${describeRelation(
          deleteItem
        )}" to trash? You can restore it later.`}
        confirmLabel="Move to Trash"
      />

      <ConfirmModal
        isOpen={!!restoreItem}
        onClose={() => setRestoreItem(null)}
        onConfirm={handleRestore}
        title="Restore Relation"
        description={`Are you sure you want to restore "${describeRelation(
          restoreItem
        )}"? It will be moved back to the active list.`}
        confirmLabel="Restore Relation"
      />

      <ConfirmModal
        isOpen={!!permanentDeleteItem}
        onClose={() => setPermanentDeleteItem(null)}
        onConfirm={handlePermanentDelete}
        title="Permanently Delete Relation"
        description={`Are you sure you want to permanently delete "${describeRelation(
          permanentDeleteItem
        )}"? This action cannot be undone.`}
        confirmLabel="Delete Permanently"
        variant="danger"
      />
    </div>
  );
}
