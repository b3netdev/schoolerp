import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

import ProtectedRoute from "./pages/ProtectedRoute";

import Home from "./pages/home/Home";
import AdminSignin from "./pages/admin/AdminSignin";

import Dashboard from "./pages/Dashboard";
import AcademicSession from "./pages/AcademicSession";
import Students from "./pages/Students";
import Teachers from "./pages/Teachers";
import Parents from "./pages/Parents";
import Section from "./pages/Section";
import Classes from "./pages/Classes";
import Attendance from "./pages/Attendance";
import Fees from "./pages/Fees";
import Exams from "./pages/Exams";
import MarksEntry from "./pages/MarksEntry";
import Marksheet from "./pages/Marksheet";
import Subjects from "./pages/Subjects";
import Timetable from "./pages/Timetable";
import NoticeBoard from "./pages/NoticeBoard";
import Settings from "./pages/Settings";
import IdCards from "./pages/IdCards";
import Profile from "./pages/Profile";
import { MainLayout } from "./components/layout/MainLayout";
import NotFound from "./pages/NotFound";
import { Provider } from "react-redux";
import { store } from "../redux/store";
import AuthInitializer from "./components/common/AuthInitializer";
import BrandingHead from "./components/common/BrandingHead";
import ComingSoon from "./components/common/ommingSoon";
import ClassSectionRelation from "./pages/ClassSectionRelation";
import Streams from "./pages/Stream";
import { Toaster } from "./components/ui/sonner";
import StudentSignin from "./pages/student/StudentSignin";
import StudentDashboard from "./pages/student/StudentDashboard";
import StudentClassRelation from "./pages/StudentClassRelation";
import TeacherSignin from "./pages/teachers/TeacherSignin";
import Exam from "./pages/Exam";
import MyRoutine from "./pages/teachers/MyRoutine";
import Grades from "./pages/Grade";
import SubjectType from "./pages/SubjectType";

import ExamAssign from "./pages/ExamAssign";
const queryClient = new QueryClient();

function App() {


  return (
    <Provider store={store}>
      <QueryClientProvider
        client={queryClient}
      >
        <Toaster richColors closeButton position="top-right" />
        <BrandingHead />
        <AuthInitializer>

          <BrowserRouter>
            <Routes>
              <Route path="/" element={<Home />} />
              <Route path="/admin/signin" element={<AdminSignin />} />
              <Route path="/teacher/signin" element={<TeacherSignin />} />
              <Route path="/student-portal/signin" element={<StudentSignin />} />
              <Route path="/student-portal/dashboard" element={<StudentDashboard />} />
              <Route
                path="/:portal"
                element={
                  <ProtectedRoute
                    allowedRoles={["admin", "teacher", "student"]}
                    checkPortal={true}
                  >
                    <MainLayout />
                  </ProtectedRoute>
                }
              >

                <Route index element={<Navigate to="dashboard" replace />} />

                <Route
                  element={
                    <ProtectedRoute
                      allowedRoles={["admin", "teacher", "student"]}
                    />
                  }
                >
                  <Route path="dashboard" element={<Dashboard />} />
                  <Route path="academic-sessions" element={<AcademicSession />} />
                  <Route path="subjects" element={<Subjects />} />
                  <Route path="timetable" element={<Timetable />} />
                  <Route path="marksheet" element={<ComingSoon />} />
                  <Route path="profile" element={<Profile />} />
                </Route>

                <Route
                  element={
                    <ProtectedRoute allowedRoles={["teacher", "admin"]} />
                  }
                >
                  <Route path="exams" element={<ComingSoon />} />
                  <Route path="attendance" element={<Attendance />} />
                  <Route path="marks-entry" element={<MarksEntry />} />
                </Route>
                <Route
                  element={
                    <ProtectedRoute allowedRoles={["teacher"]} />
                  }
                >
                  <Route path="myroutine" element={<MyRoutine />} />
                </Route>

                <Route
                  element={<ProtectedRoute allowedRoles={["admin"]} />}
                >
                  <Route path="subject-types" element={<SubjectType />} />
                  <Route path="academic-sessions" element={<AcademicSession />} />
                  <Route path="classes" element={<Classes />} />
                  <Route path="students" element={<Students />} />
                  <Route path="academic-sessions" element={<AcademicSession />} />
                  <Route path="student-class" element={<StudentClassRelation />} />
                  <Route path="teachers" element={<Teachers />} />
                  <Route path="id-cards" element={<IdCards />} />
                  <Route path="fees" element={<ComingSoon />} />
                  <Route path="section" element={<Section />} />
                  <Route path="class-section-relation" element={<ClassSectionRelation />} />
                  <Route path="settings" element={<Settings />} />
                  <Route path="streams" element={<Streams />} />
                  <Route path="notices" element={<NoticeBoard />} />
                  <Route path="exam" element={<Exam />} />
                  <Route path="exam-assign" element={<ExamAssign  />} />
                  <Route path="grades" element={<Grades />} />

                </Route>
              </Route>

              <Route path="*" element={<NotFound />} />
            </Routes>
          </BrowserRouter>
        </AuthInitializer>
      </QueryClientProvider>
    </Provider>
  );
}
export default App;