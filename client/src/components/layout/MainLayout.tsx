import { useState } from "react";
import { Outlet, useLocation, useNavigate } from "react-router-dom";

import { Sidebar } from "./Sidebar";
import { Navbar } from "./Navbar";
import { useAppSelector } from "../../../redux/hooks";
import useAuth from "@/hooks/useAuth";


const pageTitles: Record<string, string> = {
  "/dashboard": "Dashboard",
  "/academic-session": "Academic Session",
  "/students": "Students",
  "/teachers": "Teachers",
  "/parents": "Parents",
  "/classes": "Classes",
  "/section": "Sections",
  "/subjects": "Subjects",
  "/attendance": "Attendance",
  "/fees": "Fees Management",
  "/exams": "Exams & Results",
  "/marks-entry": "Marks Entry",
  "/marksheet": "Marksheet Download",
  "/timetable": "Timetable",
  "/notices": "Notice Board",
  "/settings": "Settings",
  "/id-cards": "ID Cards",
};

export function MainLayout() {
  const [sidebarOpen, setSidebarOpen] =
    useState(false);
  const { user } = useAppSelector(state => state.auth)
  const { selectedAcademicYear  } = useAppSelector(state => state.academicYear)
  console.log(selectedAcademicYear,"ACADEMIC YEAR")
  const { logOut } = useAuth()

  const location = useLocation();

  const navigate = useNavigate()
  const handleLogout = async () => {
    const data = await logOut()
    if (data) {
      navigate("/")
    }

  };
  const lastSegment = location.pathname.split("/").filter(Boolean).pop() ?? "";
  const title =
    pageTitles[location.pathname] ||
    pageTitles[`/${lastSegment}`] ||
    (lastSegment
      ? lastSegment
          .split("-")
          .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
          .join(" ")
      : "EduSyncOne");

  return (
    <div className="h-screen bg-[#c9cde8] flex overflow-hidden">
      <Sidebar
        isOpen={sidebarOpen}
        onClose={() =>
          setSidebarOpen(false)
        }
      />

      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        <Navbar
          onMenuClick={() =>
            setSidebarOpen(true)
          }
          pageTitle={title}
          onLogout={handleLogout}
          user={user}
        />

        <main className="flex-1 p-6 overflow-y-auto">
          <Outlet />
        </main>
      </div>
    </div>
  );
}