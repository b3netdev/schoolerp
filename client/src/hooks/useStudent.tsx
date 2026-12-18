import api from "@/lib/api";
import { useAppDispatch } from "../../redux/hooks";
import {
  setStudents,
  setStudentsPageData,
  addStudent,
  updateStudent,
  deleteStudent,
} from "../../redux/slicers/studentSlicer";

export interface AddStudentPayload {
  first_name: string;
  last_name?: string;
  student_code?: string;
  email?: string;
  phone?: string;
  password?: string;
  status?: string;

  
  class_section_id?: number;


  meta?: Record<string, string | number | boolean | null>;
}

export interface UpdateStudentPayload extends AddStudentPayload {
  id: number;
}

export type StudentStatusFilter = "all" | "active" | "inactive" | "trash";

const useStudent = () => {
  const dispatch = useAppDispatch();

  const getStudents = async (
    status: StudentStatusFilter = "all",
    page = 1,
    limit = 10,
    classId?: number,
    sectionId?: number,
        classSectionId?: number,
        search?: string,
    roll?: { from?: number; to?: number },
    focusId?: number | null,
  ) => {
    try {
      const result = await api.get("/student/get-students", {
        params: {
          status,
          page,
          limit,
          ...(classId ? { class_id: classId } : {}),
          ...(sectionId ? { section_id: sectionId } : {}),
          ...(classSectionId ? { class_section_id: classSectionId } : {}),
                    ...(search?.trim() ? { search: search.trim() } : {}),
          ...(roll?.from ? { roll_from: roll.from } : {}),
                    ...(roll?.to ? { roll_to: roll.to } : {}),
          ...(focusId ? { focus_id: focusId } : {}),
        },
      });

      if (result?.data?.success) {
        dispatch(setStudentsPageData(result.data.data));
        return result.data.data;
      }

      return null;
    } catch (error) {
      console.log(error);
      return null;
    }
  };

  const addStudentRecord = async (payload: AddStudentPayload) => {
    try {
      const result = await api.post("/student/add-student", payload);

      if (result?.data?.success) {
        dispatch(addStudent(result.data.data));
        return result.data.data;
      }
    } catch (error) {
      console.log(error);
    }
  };

  const updateStudentRecord = async (payload: UpdateStudentPayload) => {
    try {
      const result = await api.post("/student/update-student", payload);

      if (result?.data?.success) {
        dispatch(updateStudent(result.data.data));
        return result.data.data;
      }
    } catch (error) {
      console.log(error);
    }
  };

  const deleteStudentRecord = async (id: number) => {
    try {
      const result = await api.delete(`/student/delete-student/${id}`);

      if (result?.data?.success) {
        dispatch(deleteStudent(id));
        return true;
      }
    } catch (error) {
      console.log(error);
    }
  };

  const restoreStudentRecord = async (id: number) => {
    try {
      const result = await api.post(`/student/restore-student/${id}`);

      if (result?.data?.success) {
        dispatch(addStudent(result.data.data));
        return true;
      }
    } catch (error) {
      console.log(error);
    }
  };

  const hardDeleteStudentRecord = async (id: number) => {
    try {
      const result = await api.delete(`/student/permanent-delete-student/${id}`);

      if (result?.data?.success) {
        dispatch(deleteStudent(id));
        return true;
      }
    } catch (error) {
      console.log(error);
    }
  };

  const bulkUploadStudents = async (file: File) => {
    try {
      const formData = new FormData();
      formData.append("file", file);

      const result = await api.post("/student/bulk-upload", formData, {
        headers: {
          "Content-Type": "multipart/form-data",
        },
      });

      const createdRecords = Array.isArray(result?.data?.data?.created)
        ? result.data.data.created
        : [];

      createdRecords.forEach((record: any) => {
        if (record?.id) {
          dispatch(addStudent(record));
        }
      });

      return result?.data;
    } catch (error) {
      throw error;
    }
  };

  return {
    getStudents,
    addStudentRecord,
    updateStudentRecord,
    deleteStudentRecord,
    restoreStudentRecord,
    hardDeleteStudentRecord,
    bulkUploadStudents,
  };
};

export default useStudent;
