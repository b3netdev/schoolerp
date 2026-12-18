import { useEffect } from "react";
import { Link, useLocation } from "react-router-dom";
import {
  Award,
  BookOpenCheck,
  CalendarClock,
  CalendarRange,
  ClipboardCheck,
  ClipboardList,
  GitBranch,
  GraduationCap,
  IdCard,
  Layers,
  LayoutDashboard,
  LibraryBig,
  Megaphone,
  PenLine,
  Rows3,
  School,
  Settings,
  Tags,
  Users,
  X,
  type LucideIcon,
} from "lucide-react";

import { useAppDispatch, useAppSelector } from "../../../redux/hooks";
import { setSettings } from "../../../redux/slicers/settingsSlicer";
import api from "@/lib/api";
import { Avatar } from "@/components/common/Avatar";
import { getProfileImageUrl } from "@/lib/profileImage";

interface SidebarProps {
  isOpen: boolean;
  onClose: () => void;
}

type UserRole = "admin" | "teacher" | "student";

interface NavItem {
  path: string;
  icon: LucideIcon;
  label: string;
  roles: UserRole[];
}

interface NavGroup {
  title: string;
  items: NavItem[];
}

const navGroups: NavGroup[] = [
  {
    title: "Overview",
    items: [
      { path: "dashboard", icon: LayoutDashboard, label: "Dashboard", roles: ["admin", "teacher", "student"] },
    ],
  },
  {
    title: "People",
    items: [
      { path: "students", icon: GraduationCap, label: "Students", roles: ["admin"] },
      { path: "teachers", icon: Users, label: "Teachers", roles: ["admin"] },
      { path: "id-cards", icon: IdCard, label: "ID Cards", roles: ["admin"] },
    ],
  },
  {
    title: "Academics",
    items: [
      { path: "academic-sessions", icon: CalendarRange, label: "Academic Session", roles: ["admin"] },
      { path: "classes", icon: Layers, label: "Classes", roles: ["admin"] },
      { path: "section", icon: Rows3, label: "Sections", roles: ["admin"] },
      { path: "subjects", icon: LibraryBig, label: "Subjects", roles: ["admin", "teacher", "student"] },
      { path: "subject-types", icon: Tags, label: "Subject Types", roles: ["admin"] },
      { path: "streams", icon: GitBranch, label: "Streams", roles: ["admin"] },
      { path: "timetable", icon: CalendarClock, label: "Timetable", roles: ["admin"] },
      { path: "myroutine", icon: CalendarClock, label: "My Routine", roles: ["teacher"] },
      { path: "attendance", icon: ClipboardCheck, label: "Attendance", roles: ["admin", "teacher"] },
    ],
  },
  {
    title: "Exams & Results",
    items: [
      { path: "exam", icon: BookOpenCheck, label: "Exam", roles: ["admin"] },
      { path: "exam-assign", icon: ClipboardList, label: "Exam Assign", roles: ["admin"] },
      { path: "marks-entry", icon: PenLine, label: "Marks Entry", roles: ["teacher", "admin"] },
      { path: "grades", icon: Award, label: "Grades", roles: ["admin"] },
    ],
  },
  {
    title: "Administration",
    items: [
      { path: "notices", icon: Megaphone, label: "Notice Board", roles: ["admin", "teacher", "student"] },
      { path: "settings", icon: Settings, label: "Settings", roles: ["admin"] },
    ],
  },
];

function NavLink({
  item,
  basePath,
  active,
  onClick,
}: {
  item: NavItem;
  basePath: string;
  active: boolean;
  onClick: () => void;
}) {
  const Icon = item.icon;

  return (
    <li>
      <Link
        to={`${basePath}/${item.path}`}
        onClick={onClick}
        aria-current={active ? "page" : undefined}
        className={`group relative flex items-center gap-3 rounded-xl px-2.5 py-2 text-[13px] font-medium transition-all duration-150 ${
          active
            ? "bg-white/20 text-white shadow-sm shadow-black/5"
            : "text-indigo-100/85 hover:bg-white/10 hover:text-white"
        }`}
      >
        {active && (
          <span className="absolute -left-3 top-1/2 h-5 w-1 -translate-y-1/2 rounded-r-full bg-white" />
        )}
        <span
          className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg transition-colors ${
            active
              ? "bg-white text-[#1a1d70] shadow-sm"
              : "bg-white/10 text-indigo-50 group-hover:bg-white/20 group-hover:text-white"
          }`}
        >
          <Icon className="h-[15px] w-[15px]" />
        </span>
        <span className="truncate">{item.label}</span>
      </Link>
    </li>
  );
}

export function Sidebar({ isOpen, onClose }: SidebarProps) {
  const location = useLocation();

  const { user } = useAppSelector((state) => state.auth);
  const dispatch = useAppDispatch();
  const settings = useAppSelector((state) => state.settings.settings);
  const logoSrc = getProfileImageUrl(
    settings.find((setting) => setting.key === "school_logo")?.value,
  );

  // Settings are normally loaded by the Settings page; load them here too so the logo shows everywhere.
  useEffect(() => {
    if (settings.length > 0) return;
    let cancelled = false;
    api
      .get("/settings", { skipErrorToast: true })
      .then((response) => {
        if (!cancelled && response.data?.success && Array.isArray(response.data.data)) {
          dispatch(setSettings(response.data.data));
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
    // Only on first mount; later changes come through the store.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const role: UserRole = user?.role || "student";
  const profileImageSrc = getProfileImageUrl(user?.profile_image);
  const displayName = user?.name || "User";

  const basePath = `/${role}`;

  const isActive = (path: string) =>
    location.pathname === `${basePath}/${path}` ||
    location.pathname.startsWith(`${basePath}/${path}/`);

  const groups = navGroups
    .map((group) => ({
      ...group,
      items: group.items.filter((item) => item.roles.includes(role)),
    }))
    .filter((group) => group.items.length > 0);

  return (
    <>
      {isOpen && (
        <div
          className="fixed inset-0 z-20 bg-black/50 backdrop-blur-[2px] lg:hidden"
          onClick={onClose}
        />
      )}

      <aside
        className={`fixed left-0 top-0 z-30 flex h-full w-64 flex-col bg-gradient-to-b from-[#10124f] to-[#07082e] text-white shadow-xl shadow-indigo-900/10 transition-transform duration-300 lg:static lg:z-auto lg:translate-x-0 ${
          isOpen ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        {/* Logo */}
        <div className="flex h-16 items-center justify-between border-b border-white/10 px-5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-white shadow-md shadow-indigo-900/20">
              {logoSrc ? (
                <img src={logoSrc} alt="School logo" className="h-full w-full object-contain p-0.5" />
              ) : (
                <School className="h-[18px] w-[18px] text-[#1a1d70]" />
              )}
            </div>

            <div>
              <span className="block text-[15px] font-bold leading-tight tracking-tight text-white">
                EduSync<span className="bg-gradient-to-r text-orange-200">One</span>
              </span>
              <p className="text-[11px] font-medium text-indigo-100/70">School ERP</p>
            </div>
          </div>

          <button
            onClick={onClose}
            aria-label="Close menu"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-indigo-100 ring-1 ring-white/20 transition hover:bg-white/15 hover:text-white lg:hidden"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Navigation */}
        <nav className="sidebar-scrollbar flex-1 overflow-y-auto px-3 py-4 [scrollbar-color:rgba(255,255,255,0.25)_transparent] [scrollbar-width:thin]">
          {groups.map((group, index) => (
            <div key={group.title} className={index > 0 ? "mt-5" : ""}>
              <p className="mb-1.5 flex items-center gap-2 px-2.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-indigo-100/60">
                {group.title}
                <span className="h-px flex-1 bg-gradient-to-r from-white/20 to-transparent" />
              </p>

              <ul className="space-y-0.5">
                {group.items.map((item) => (
                  <NavLink
                    key={item.path}
                    item={item}
                    basePath={basePath}
                    active={isActive(item.path)}
                    onClick={onClose}
                  />
                ))}
              </ul>
            </div>
          ))}
        </nav>

        {/* Footer */}
        <div className="p-3">
          <Link
            to={`${basePath}/profile`}
            onClick={onClose}
            className="flex items-center gap-3 rounded-xl border border-white/15 bg-white/10 p-2.5 transition hover:bg-white/15"
          >
            <span className="relative shrink-0">
              <Avatar
                src={profileImageSrc}
                initials={displayName[0]?.toUpperCase() || "U"}
                name={displayName}
                size="md"
              />
              <span className="absolute bottom-0 right-0 h-2.5 w-2.5 rounded-full bg-emerald-500 ring-2 ring-[#0b0d3d]" />
            </span>

            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold text-white">{displayName}</p>
              <p className="truncate text-[11px] capitalize text-indigo-100/70">{role} account</p>
            </div>

            <span className="rounded-md bg-orange-400 px-1.5 py-0.5 text-[10px] font-semibold text-white">
              Profile
            </span>
          </Link>
        </div>
      </aside>
    </>
  );
}
