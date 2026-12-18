import { useEffect, useState } from "react";
import { Navigate } from "react-router-dom";
import { useAppSelector } from "../../../redux/hooks";
import useStudentAuth from "@/hooks/useStudentAuth";
import LoadingPage from "@/components/common/Loading";
import { getProfileImageUrl } from "@/lib/profileImage";

/**
 * Self-contained guard: the student portal uses its own cookies
 * (student_authtoken / student_refreshtoken) and its own redux slice
 * (studentAuth), entirely separate from the admin/teacher `auth` slice and
 * the shared `/:portal` + ProtectedRoute system. This page checks its own
 * session directly rather than relying on that shared machinery.
 */
export default function StudentDashboard() {
  const { checkAuth } = useStudentAuth();
  const student = useAppSelector((state) => state.studentAuth.student);
  const isAuthenticated = useAppSelector(
    (state) => state.studentAuth.isAuthenticated,
  );
  const [checking, setChecking] = useState(true);

  useEffect(() => {
    const verify = async () => {
      if (!isAuthenticated) {
        await checkAuth();
      }
      setChecking(false);
    };

    void verify();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (checking) {
    return <LoadingPage />;
  }

  if (!isAuthenticated || !student) {
    return <Navigate to="/student-portal/signin" replace />;
  }

  const photoUrl = getProfileImageUrl(student.profile_image);
  const fullName = [student.first_name, student.last_name].filter(Boolean).join(" ");
  const initials =
    `${student.first_name?.[0] ?? ""}${student.last_name?.[0] ?? ""}`.toUpperCase() || "?";

  return (
    <div className="min-h-screen bg-background p-8">
      <div className="mx-auto max-w-2xl rounded-xl border border-border bg-card p-6">
        <div className="flex flex-col items-center gap-4 text-center sm:flex-row sm:text-left">
          {photoUrl ? (
            <img
              src={photoUrl}
              alt={fullName}
              className="h-24 w-24 shrink-0 rounded-full border-4 border-background object-cover shadow-md ring-2 ring-primary/30"
            />
          ) : (
            <div className="flex h-24 w-24 shrink-0 items-center justify-center rounded-full bg-primary text-2xl font-semibold text-primary-foreground shadow-md">
              {initials}
            </div>
          )}

          <div className="min-w-0">
            <h1 className="text-2xl font-bold text-foreground">
              Welcome, {student.first_name}
            </h1>
            {fullName !== student.first_name && (
              <p className="mt-0.5 text-sm font-medium text-foreground/80">{fullName}</p>
            )}
                        <p className="mt-1 text-sm text-muted-foreground">
              Student Code: {student.student_code}
            </p>
            {student.class_name && (
              <div className="mt-2 flex flex-wrap gap-2 text-xs font-medium">
                <span className="rounded-full bg-primary/10 px-2.5 py-0.5 text-primary">
                  Class {student.class_name} · Section {student.section_name}
                </span>
                {student.roll_no ? (
                  <span className="rounded-full bg-[#eef0fd] px-2.5 py-0.5 font-semibold text-[#1a1d70]">
                    Roll {student.roll_no}
                  </span>
                ) : null}
                {student.session_name && (
                  <span className="rounded-full bg-muted px-2.5 py-0.5 text-muted-foreground">
                    Session {student.session_name}
                  </span>
                )}
              </div>
            )}
          </div>
        </div>

        <div className="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="rounded-lg border border-border bg-muted/30 p-4">
            <p className="text-xs font-medium uppercase text-muted-foreground">
              Email
            </p>
            <p className="mt-1 text-sm text-foreground">
              {student.email || "Not provided"}
            </p>
          </div>

          <div className="rounded-lg border border-border bg-muted/30 p-4">
            <p className="text-xs font-medium uppercase text-muted-foreground">
              Phone
            </p>
            <p className="mt-1 text-sm text-foreground">
              {student.phone || "Not provided"}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
