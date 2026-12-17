import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  Menu,
  Bell,
  ChevronDown,
  LogOut,
  User,
  Settings,
  CalendarDays,
  Loader2,
  ChevronRight,
  Clock3,
} from "lucide-react";

import { Avatar } from "@/components/common/Avatar";
import { getProfileImageUrl } from "@/lib/profileImage";


import api from "@/lib/api";
import { AcademicYear, setAcademicYear } from "../../../redux/slicers/academicYearSlice";
import { useAppDispatch, useAppSelector } from "../../../redux/hooks";
import { setAuth } from "../../../redux/slicers/authslicer";
import { useLocation } from "react-router-dom";


// Add your API class import here.
// Example:
// import api from "@/services/api";

interface NavbarUser {
  name?: string;
  email?: string;
  role?: string;
  academic_year_id?: number;
  default_academic_session?: string;
  profile_image?: string | null;
}

interface NavbarProps {
  onMenuClick: () => void;
  pageTitle: string;
  onLogout: () => void;
  user?: NavbarUser | null;
}

/** Live clock chip. Kept separate so only it re-renders every second. */
function HeaderClock() {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const time = now.toLocaleTimeString("en-IN", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  });
  const seconds = String(now.getSeconds()).padStart(2, "0");
  const date = now.toLocaleDateString("en-IN", {
    weekday: "short",
    day: "numeric",
    month: "short",
  });

  return (
    <div
      className="hidden h-10 items-center gap-2.5 rounded-xl bg-white/10 px-3 ring-1 ring-white/20 md:flex"
      aria-label={`${date}, ${time}`}
      title={now.toLocaleString("en-IN", { dateStyle: "full", timeStyle: "medium" })}
    >
      <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-gradient-to-br from-orange-400 to-orange-500 shadow-sm shadow-orange-900/20">
        <Clock3 className="h-3.5 w-3.5 text-white" />
      </span>
      <span className="leading-none">
        <span className="block text-sm font-semibold tabular-nums text-white">
          {time.replace(/\s?(am|pm)$/i, "")}
          <span className="text-[10px] font-medium text-indigo-100/70">:{seconds}</span>
          <span className="ml-1 text-[10px] font-semibold uppercase text-orange-200">
            {/pm/i.test(time) ? "PM" : "AM"}
          </span>
        </span>
        <span className="mt-0.5 block text-[10px] font-medium text-indigo-100/70">{date}</span>
      </span>
    </div>
  );
}

export function Navbar({
  onMenuClick,
  pageTitle,
  onLogout,
  user,
}: NavbarProps) {
  const [profileOpen, setProfileOpen] = useState(false);
  const [academicYears, setAcademicYears] = useState<AcademicYear[]>([]);
  const [loadingSessions, setLoadingSessions] = useState(true);
  const [changingSession, setChangingSession] = useState(false);
  const [path,setPath ] = useState("")
  const location = useLocation();
  
  useEffect(() => {
    const path = location.pathname.substring(location.pathname.lastIndexOf("/") + 1);
    setPath(path);
  }, [location.pathname]);





  const navigate = useNavigate();
  const dispatch = useAppDispatch();

  const selectedAcademicYear = useAppSelector(
    (state: any) => state.academicYear.selectedAcademicYear,
  );

  const portal = user?.role || "admin";
  const displayName = user?.name || "Admin";

  const initials = displayName
    .split(" ")
    .map((part) => part[0])
    .filter(Boolean)
    .slice(0, 2)
    .join("")
    .toUpperCase();

  const profileImageSrc = getProfileImageUrl(
    user?.profile_image,
  );

  useEffect(() => {
    const fetchAcademicSessions = async () => {
      try {
        setLoadingSessions(true);

        // Replace "api" with the name of your imported API class.
        const response = await api.get(
          "/academic-session/get-academic-sessions",
        );

        const sessions: AcademicYear[] = response.data?.data || [];

        setAcademicYears(sessions);

        // Set the session from logged-in user data as default.
        if (user?.academic_year_id) {
          const currentSession = sessions.find(
            (session) => Number(session.id) === Number(user.academic_year_id),
          );

          if (currentSession) {
            dispatch(setAcademicYear(currentSession));
          }


        }
      } catch (error) {
        console.error("Academic session fetch error:", error);
      } finally {
        setLoadingSessions(false);
      }
    };

    fetchAcademicSessions();
  }, [dispatch, user?.academic_year_id]);

  const handleAcademicYearChange = async (academicYearId: number) => {
    const selectedSession =
      academicYears.find(
        (session) => Number(session.id) === Number(academicYearId),
      ) || null;

    if (!selectedSession) return;

    setChangingSession(true);
    try {
      const response = await api.post("/auth/switch-academic-session", {
        academic_session_id: selectedSession.id,
      });

      if (response?.data?.success === true) {
        dispatch(setAuth(response.data.data));
        dispatch(setAcademicYear(selectedSession));
        navigate(`/${response.data.data.role}/${path}`);
      }
    } finally {
      setChangingSession(false);
    }
  };

  const roleLabel = portal.charAt(0).toUpperCase() + portal.slice(1);

  return (
    <header className="sticky top-0 z-10 flex h-16 shrink-0 items-center gap-3 bg-gradient-to-r from-[#1a1d70] via-[#272b88] to-[#383dab] px-4 text-white shadow-sm shadow-indigo-900/10 sm:px-6">

      <button
        onClick={onMenuClick}
        aria-label="Open menu"
        className="flex h-10 w-10 items-center justify-center rounded-xl text-indigo-100 ring-1 ring-white/20 transition-colors hover:bg-white/15 hover:text-white lg:hidden"
        data-testid="navbar-menu"
      >
        <Menu className="h-5 w-5" />
      </button>

      {/* Page title + breadcrumb */}
      <div className="hidden min-w-0 lg:block">
        <p className="flex items-center gap-1 text-[11px] font-medium text-indigo-100/70">
          <span>{roleLabel}</span>
          <ChevronRight className="h-3 w-3" />
          <span className="truncate text-orange-200">{pageTitle}</span>
        </p>
        <h1 className="truncate text-base font-semibold leading-tight tracking-tight text-white">
          {pageTitle}
        </h1>
      </div>

      {/* Academic session switcher */}
      <div className="mx-auto w-full max-w-[15rem] lg:mx-0 lg:ml-6">
        <div className="group relative">
          <span className="pointer-events-none absolute left-1.5 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-lg bg-gradient-to-br from-orange-400 to-orange-500 text-white shadow-sm shadow-orange-900/20">
            <CalendarDays className="h-3.5 w-3.5" />
          </span>

          <select
            value={selectedAcademicYear?.id || ""}
            onChange={(event) =>
              handleAcademicYearChange(Number(event.target.value))
            }
            disabled={loadingSessions || changingSession}
            aria-label="Academic session"
            className="h-10 w-full cursor-pointer appearance-none rounded-xl border border-white/20 bg-white/10 pl-11 pr-9 text-sm font-semibold text-white transition hover:border-white/30 hover:bg-white/15 focus:outline-none focus:ring-2 focus:ring-white/40 [&>option]:bg-[#07082e] [&>option]:text-white disabled:cursor-not-allowed disabled:opacity-70"
            data-testid="academic-year-dropdown"
          >
            <option value="" disabled>
              {loadingSessions ? "Loading sessions..." : "Select session"}
            </option>

            {academicYears.map((session) => (
              <option key={session.id} value={session.id}>
                {session.name}
              </option>
            ))}
          </select>

          {changingSession ? (
            <Loader2
              className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-white"
              aria-label="Changing academic session"
            />
          ) : (
            <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-indigo-100 transition group-hover:text-white" />
          )}
        </div>
      </div>

      <div className="ml-auto flex items-center gap-2 sm:gap-3">
        {/* Date chip */}
        <HeaderClock />

        <button
          aria-label="Notifications"
          className="relative flex h-10 w-10 items-center justify-center rounded-xl text-indigo-50 ring-1 ring-white/20 transition hover:bg-white/15 hover:text-orange-200"
          data-testid="navbar-notifications"
        >
          <Bell className="h-[18px] w-[18px]" />
          <span className="absolute right-2 top-2 flex h-2.5 w-2.5">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-rose-400 opacity-60" />
            <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-rose-500 ring-2 ring-[#383dab]" />
          </span>
        </button>

        <span className="hidden h-8 w-px bg-white/20 sm:block" />

        <div className="relative">
          <button
            onClick={() => setProfileOpen(!profileOpen)}
            aria-expanded={profileOpen}
            aria-haspopup="menu"
            className={`flex h-11 items-center gap-2.5 rounded-xl py-1 pl-1 pr-2 transition-colors hover:bg-white/10 ${profileOpen ? "bg-white/15 ring-1 ring-white/20" : ""}`}
            data-testid="navbar-profile"
          >
            <span className="relative rounded-full bg-gradient-to-br from-orange-300 to-orange-500 p-[2px]">
              <span className="block rounded-full bg-[#383dab] p-[1.5px]">
                <Avatar
                  src={profileImageSrc}
                  initials={initials}
                  name={displayName}
                  size="md"
                />
              </span>
              <span className="absolute bottom-0 right-0 h-2.5 w-2.5 rounded-full bg-emerald-500 ring-2 ring-[#383dab]" />
            </span>

            <span className="hidden text-left sm:block">
              <span className="block max-w-[140px] truncate text-sm font-semibold leading-tight text-white">
                {displayName}
              </span>
              <span className="block text-[11px] font-medium leading-tight text-indigo-100/75">
                {roleLabel}
              </span>
            </span>

            <ChevronDown
              className={`h-4 w-4 text-indigo-100 transition-transform ${profileOpen ? "rotate-180" : ""}`}
            />
          </button>

          {profileOpen && (
            <>
              <div
                className="fixed inset-0 z-10"
                onClick={() => setProfileOpen(false)}
              />

              <div
                role="menu"
                className="absolute right-0 top-full z-20 mt-2 w-64 overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-xl shadow-slate-900/10"
              >
                <div className="relative overflow-hidden bg-gradient-to-br from-[#10124f] to-[#1e2180] px-4 py-4 text-white">
                  <span className="pointer-events-none absolute -right-6 -top-6 h-20 w-20 rounded-full bg-white/10" />
                  <div className="relative flex items-center gap-3">
                    <span className="rounded-full bg-white/30 p-[2px]">
                      <Avatar
                        src={profileImageSrc}
                        initials={initials}
                        name={displayName}
                        size="md"
                      />
                    </span>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold">
                        {displayName}
                      </p>
                      <p className="truncate text-xs text-white/75">
                        {user?.email || ""}
                      </p>
                    </div>
                  </div>
                  <span className="relative mt-3 inline-flex items-center gap-1 rounded-full bg-white/15 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider ring-1 ring-white/20">
                    {roleLabel}
                    {selectedAcademicYear?.name ? ` · ${selectedAcademicYear.name}` : ""}
                  </span>
                </div>

                <div className="p-1.5">
                  <button
                    role="menuitem"
                    onClick={() => {
                      setProfileOpen(false);
                      navigate(`/${portal}/profile`);
                    }}
                    className="flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-indigo-50 hover:text-indigo-700"
                    data-testid="navbar-profile-link"
                  >
                    <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-50 text-indigo-600">
                      <User className="h-4 w-4" />
                    </span>
                    My Profile
                  </button>

                  {portal === "admin" && (
                    <button
                      role="menuitem"
                      onClick={() => {
                        setProfileOpen(false);
                        navigate(`/${portal}/settings`);
                      }}
                      className="flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-violet-50 hover:text-violet-700"
                      data-testid="navbar-settings-link"
                    >
                      <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-violet-50 text-violet-600">
                        <Settings className="h-4 w-4" />
                      </span>
                      Settings
                    </button>
                  )}
                </div>

                <div className="border-t border-slate-100 p-1.5">
                  <button
                    role="menuitem"
                    onClick={() => {
                      setProfileOpen(false);
                      onLogout();
                    }}
                    className="flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-sm font-medium text-rose-600 transition-colors hover:bg-rose-50"
                    data-testid="logout-btn"
                  >
                    <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-rose-50 text-rose-600">
                      <LogOut className="h-4 w-4" />
                    </span>
                    Sign Out
                  </button>
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </header>
  );
}
