import { useEffect, useState } from "react";
import { BookOpen, GraduationCap, Users } from "lucide-react";
import AdminDashboard from "@/components/dashboard/AdminDashboard";
import { StatCard } from "@/components/dashboard/StatCard";
import { ActivityList } from "@/components/dashboard/ActivityList";
import { NoticeCard } from "@/components/dashboard/NoticeCard";
import { ProgressBar } from "@/components/common/ProgressBar";
import { SectionTitle } from "@/components/common/SectionTitle";
import { PageHeader } from "@/components/common/PageHeader";
import {
  activities,
  notices,
  attendanceSummary,
} from "@/data/dummyData";
import api from "@/lib/api";
import { useNavigate } from "react-router-dom";
import { useAppSelector } from "../../redux/hooks";

type StudentListResponse = {
  total?: number;
};

type TeacherListResponse = {
  total?: number;
};

type ClassItem = {
  id: number;
};

function StatCardSkeleton() {
  return (
    <div className="rounded-xl border border-border bg-card p-5 h-36">
      <div className="flex items-start justify-between">
        <div className="space-y-3">
          <div className="h-4 w-24 animate-pulse rounded-md bg-muted" />
          <div className="h-8 w-16 animate-pulse rounded-md bg-muted" />
        </div>

        <div className="h-10 w-10 animate-pulse rounded-lg bg-muted" />
      </div>
    </div>
  );
}

export default function Dashboard() {
  const role = useAppSelector((state) => state.auth.user?.role);
  return (role || "admin") === "admin" ? <AdminDashboard /> : <PortalDashboard />;
}

function PortalDashboard() {
  const navigate = useNavigate();
  const user = useAppSelector((state) => state.auth.user);

  const portal = user?.role || "admin";
  const displayName = user?.name || "User";
  const navigateToPortalRoute = (route: string) => {
    navigate(`/${portal}/${route}`);
  };

  const [totals, setTotals] = useState({
    students: 0,
    teachers: 0,
    classes: 0,
  });

  const [isTotalsLoading, setIsTotalsLoading] = useState(true);
  const [totalsError, setTotalsError] = useState(false);

  useEffect(() => {
    const fetchTotals = async () => {
      try {
        setIsTotalsLoading(true);

        const [studentsResult, teachersResult, classesResult] =
          await Promise.all([
            api.get("/student/get-students", {
              params: { status: "active", page: 1, limit: 1 },
              skipErrorToast: true,
            }),
            api.get("/teacher/get-teachers", {
              params: { status: "active", page: 1, limit: 1 },
              skipErrorToast: true,
            }),
            api.get("/class/get-classes", {
              params: { status: "active" },
              skipErrorToast: true,
            }),
          ]);

        const studentsData = studentsResult.data
          ?.data as StudentListResponse | undefined;

        const teachersData = teachersResult.data
          ?.data as TeacherListResponse | undefined;

        const classesData = classesResult.data
          ?.data as ClassItem[] | undefined;

        setTotals({
          students: Number(studentsData?.total ?? 0),
          teachers: Number(teachersData?.total ?? 0),
          classes: Array.isArray(classesData) ? classesData.length : 0,
        });
      } catch (error) {
        console.error("Failed to load dashboard totals:", error);
        setTotalsError(true);
      } finally {
        setIsTotalsLoading(false);
      }
    };

    void fetchTotals();
  }, []);

  return (
    <div>
      <PageHeader
        title="Dashboard"
        description={`Welcome back, ${displayName}. Here's what's happening today.`}
        action={
          <div className="flex items-center gap-3">
            
          </div>
        }
      />

      {/* Stat Cards */}
      <div className="mb-8 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {isTotalsLoading ? (
          <>
            <StatCardSkeleton />
            <StatCardSkeleton />
            <StatCardSkeleton />
          </>
        ) : (
          <>
            <StatCard
              icon={<GraduationCap className="h-5 w-5" />}
              title="Total Students"
              value={totals.students.toLocaleString("en-IN")}
              color="blue"
              onClick={() => navigateToPortalRoute("students")}
            />

            <StatCard
              icon={<Users className="h-5 w-5" />}
              title="Total Teachers"
              value={totals.teachers.toLocaleString("en-IN")}
              color="purple"
              onClick={() => navigateToPortalRoute("teachers")}
            />

            <StatCard
              icon={<BookOpen className="h-5 w-5" />}
              title="Total Classes"
              value={totals.classes.toLocaleString("en-IN")}
              color="amber"
              onClick={() => navigateToPortalRoute("classes")}
            />
          </>
        )}
      </div>

      {/* Middle Row */}
      <div className="mb-6 grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="rounded-xl border border-border bg-card p-6 lg:col-span-2">
          <SectionTitle
            title="Attendance Summary"
            subtitle="Today's overview by class"
          />

          <div className="space-y-4">
            {attendanceSummary.map((row) => (
              <div key={row.class}>
                <div className="mb-1.5 flex items-center justify-between text-sm">
                  <span className="font-medium text-foreground">
                    {row.class}
                  </span>

                  <span className="text-xs text-muted-foreground">
                    {row.present} present · {row.absent} absent · {row.late} late
                  </span>
                </div>

                <ProgressBar
                  value={row.present}
                  max={row.total}
                  showPercent
                  color={
                    row.percentage >= 90
                      ? "emerald"
                      : row.percentage >= 80
                        ? "blue"
                        : "amber"
                  }
                  size="sm"
                />
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="rounded-xl border border-border bg-card p-6">
          <SectionTitle title="Recent Activity" />
          <ActivityList activities={activities} />
        </div>

        <div className="rounded-xl border border-border bg-card p-6">
          <SectionTitle title="Notice Board" subtitle="Latest announcements" />
          <div className="space-y-3">
            {notices.slice(0, 4).map((notice) => (
              <NoticeCard key={notice.id} {...notice} />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}