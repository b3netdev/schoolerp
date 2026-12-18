import { useEffect, useMemo, useState, type ComponentType } from "react";
import { useNavigate } from "react-router-dom";
import { motion } from "framer-motion";
import {
  Award,
  BarChart3,
  Bell,
  BookMarked,
  BookOpen,
  CalendarClock,
  CalendarDays,
  CheckCircle2,
  ChevronRight,
  ClipboardList,
  FileText,
  GraduationCap,
  Layers,
  Megaphone,
  PenLine,
  RefreshCw,
  Settings,
  Sparkles,
  UserCheck,
  UserPlus,
  Users,
} from "lucide-react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import api from "@/lib/api";
import { noticeApi, type Notice } from "@/lib/noticeApi";
import { getProfileImageUrl } from "@/lib/profileImage";
import { useAppSelector } from "../../../redux/hooks";

/* ------------------------------------------------------------------ */
/* Types                                                               */
/* ------------------------------------------------------------------ */

type ClassItem = { id: number; class_name: string };

type StudentRow = {
  id: number;
  student_code?: string;
  first_name?: string;
  last_name?: string | null;
    class_name?: string;
  section_name?: string;
  roll_no?: number | null;
  created_at?: string;
  status?: string;
};

type TeacherRow = {
  id: number;
  employee_code?: string;
  first_name?: string;
  last_name?: string | null;
  qualification?: string | null;
  specialization?: string | null;
  experience_years?: number | null;
  employment_type?: string | null;
  profile_image?: string | null;
};

type ExamRow = {
  id: number;
  name: string;
  class_name?: string;
  start_date: string;
  end_date: string;
  status: "draft" | "published" | "completed" | "cancelled";
};

type AttendanceSummary = {
  date: string;
  totals: {
    enrolled: number;
    present: number;
    absent: number;
    marked: number;
    unmarked: number;
    rate: number | null;
    sections_total: number;
    sections_marked: number;
  };
  by_class: {
    class_section_id: number;
    class_name: string;
    section_name: string;
    enrolled: number;
    present: number;
    absent: number;
    marked: boolean;
    rate: number | null;
  }[];
  trend: { date: string; present: number; absent: number; rate: number | null }[];
};

type DashboardData = {
  students: number;
  teachers: number;
  classes: ClassItem[];
  subjects: number;
  recentStudents: StudentRow[];
  recentTeachers: TeacherRow[];
  classStrength: { name: string; students: number }[];
  exams: ExamRow[];
  notices: Notice[];
  attendance: AttendanceSummary | null;
};

const EMPTY: DashboardData = {
  students: 0,
  teachers: 0,
  classes: [],
  subjects: 0,
  recentStudents: [],
  recentTeachers: [],
  classStrength: [],
  exams: [],
  notices: [],
  attendance: null,
};

const EXAM_STATUS_META: Record<
  ExamRow["status"],
  { label: string; color: string; chip: string }
> = {
  published: { label: "Published", color: "#1a1d70", chip: "bg-[#eef0fd] text-[#1a1d70] ring-[#dcdefa]" },
  draft: { label: "Draft", color: "#c9470a", chip: "bg-orange-50 text-orange-600 ring-orange-200" },
  completed: { label: "Completed", color: "#4a4ebd", chip: "bg-[#f2f3fe] text-[#2d319c] ring-[#e4e6fb]" },
  cancelled: { label: "Cancelled", color: "#e57a40", chip: "bg-orange-50/60 text-orange-400 ring-orange-100" },
};

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

const fmt = (n: number) => n.toLocaleString("en-IN");

const localISODate = (d = new Date()) => {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

const rateTone = (rate: number | null) =>
  rate === null
    ? { text: "text-slate-400", bar: "bg-slate-200" }
    : rate >= 90
      ? { text: "text-[#1a1d70]", bar: "bg-[#1a1d70]" }
      : rate >= 75
        ? { text: "text-orange-500", bar: "bg-orange-400" }
        : { text: "text-[#c9470a]", bar: "bg-[#c9470a]" };

const settledData = <T,>(result: PromiseSettledResult<{ data?: { data?: unknown } }>, fallback: T): T =>
  result.status === "fulfilled" ? ((result.value.data?.data as T) ?? fallback) : fallback;

const greeting = () => {
  const h = new Date().getHours();
  if (h < 12) return "Good morning";
  if (h < 17) return "Good afternoon";
  return "Good evening";
};

const initials = (name: string) =>
  name
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join("") || "?";

const AVATAR_TINTS = [
  "from-[#25298f] to-[#13165c]",
  "from-orange-400 to-[#c9470a]",
  "from-[#4a4ebd] to-[#2d319c]",
  "from-orange-200 to-orange-400",
]

const NOTICE_BORDERS = ["border-[#1a1d70]", "border-[#c9470a]", "border-[#4a4ebd]", "border-orange-300"];

const toDate = (value?: string) => (value ? new Date(value) : null);

const shortDate = (value?: string) => {
  const d = toDate(value);
  return d && !Number.isNaN(d.getTime())
    ? d.toLocaleDateString("en-IN", { day: "numeric", month: "short" })
    : "—";
};

const relativeTime = (value?: string) => {
  const d = toDate(value);
  if (!d || Number.isNaN(d.getTime())) return "";
  const diff = Date.now() - d.getTime();
  const mins = Math.round(diff / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.round(hrs / 24);
  if (days < 30) return `${days}d ago`;
  return shortDate(value);
};

const stripHtml = (html: string) => html.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();

const fadeUp = {
  hidden: { opacity: 0, y: 14 },
  show: (i = 0) => ({
    opacity: 1,
    y: 0,
    transition: { delay: i * 0.05, duration: 0.4, ease: [0.22, 1, 0.36, 1] as const },
  }),
};

/* ------------------------------------------------------------------ */
/* Small building blocks                                               */
/* ------------------------------------------------------------------ */

type Accent = "indigo" | "emerald" | "amber" | "sky" | "fuchsia" | "rose" | "violet" | "teal" | "blue" | "slate";

// Palette: periwinkle indigo + coral orange, with lavender and peach tints.
const PERI = { soft: "bg-[#eef0fd]", text: "text-[#1a1d70]", grad: "from-[#25298f] to-[#13165c]", border: "border-[#e4e6fb]", hover: "hover:bg-[#eef0fd] hover:text-[#121455]", wash: "from-[#eef0fd] via-white to-white", glow: "shadow-[#1a1d70]/30", lift: "hover:shadow-[#1a1d70]/15" };
const CORAL = { soft: "bg-orange-50", text: "text-orange-500", grad: "from-orange-400 to-[#c9470a]", border: "border-orange-100", hover: "hover:bg-orange-50 hover:text-orange-600", wash: "from-orange-50 via-white to-white", glow: "shadow-orange-400/30", lift: "hover:shadow-orange-300/25" };
const LAVENDER = { soft: "bg-[#f2f3fe]", text: "text-[#2d319c]", grad: "from-[#4a4ebd] to-[#2d319c]", border: "border-[#e8e9fc]", hover: "hover:bg-[#f2f3fe] hover:text-[#1a1d70]", wash: "from-[#f2f3fe] via-white to-white", glow: "shadow-[#2d319c]/30", lift: "hover:shadow-[#2d319c]/15" };
const PEACH = { soft: "bg-orange-50/70", text: "text-orange-400", grad: "from-orange-200 to-orange-400", border: "border-orange-100/80", hover: "hover:bg-orange-50 hover:text-orange-500", wash: "from-orange-50/70 via-white to-white", glow: "shadow-orange-300/30", lift: "hover:shadow-orange-200/30" };

const ACCENTS: Record<Accent, { soft: string; text: string; grad: string; border: string; hover: string; wash: string; glow: string; lift: string }> = {
  indigo: PERI,
  emerald: CORAL,
  amber: LAVENDER,
  sky: PEACH,
  fuchsia: PERI,
  rose: CORAL,
  violet: LAVENDER,
  teal: PEACH,
  blue: PERI,
  slate: { soft: "bg-slate-100", text: "text-slate-600", grad: "from-slate-400 to-slate-500", border: "border-slate-200", hover: "hover:bg-slate-100 hover:text-slate-800", wash: "from-slate-50 via-white to-white", glow: "shadow-slate-400/30", lift: "hover:shadow-slate-200/70" },
};

const BAR_COLORS = ["#1a1d70", "#c9470a", "#4a4ebd", "#dc6428"];

type IconType = ComponentType<{ className?: string }>;

function Panel({
  title,
  subtitle,
  icon: Icon,
  accent = "indigo",
  action,
  children,
  className = "",
  index = 0,
}: {
  title: string;
  subtitle?: string;
  icon: IconType;
  accent?: Accent;
  action?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  index?: number;
}) {
  return (
    <motion.section
      variants={fadeUp}
      initial="hidden"
      animate="show"
      custom={index}
      className={`flex min-w-0 flex-col rounded-2xl bg-white p-4 shadow-[0_4px_24px_-6px_rgba(91,95,199,0.12)] ${className}`}
    >
      <header className="mb-3 flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br text-white shadow-sm ${ACCENTS[accent].grad}`}>
            <Icon className="h-3.5 w-3.5" />
          </span>
          <div className="min-w-0">
            <h2 className="truncate text-sm font-semibold text-slate-900">{title}</h2>
            {subtitle && <p className="truncate text-[11px] text-slate-500">{subtitle}</p>}
          </div>
        </div>
        {action}
      </header>
      <div className="min-h-0 flex-1">{children}</div>
    </motion.section>
  );
}

function LinkButton({ label, onClick, accent = "indigo" }: { label: string; onClick: () => void; accent?: Accent }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`inline-flex shrink-0 items-center gap-0.5 rounded-md px-2 py-1 text-[11px] font-semibold text-slate-500 transition ${ACCENTS[accent].hover}`}
    >
      {label} <ChevronRight className="h-3 w-3" />
    </button>
  );
}

function ProgressRing({ value, size = 112 }: { value: number; size?: number }) {
  const stroke = 9;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const offset = c - (Math.min(100, Math.max(0, value)) / 100) * c;
  return (
    <svg width={size} height={size} className="-rotate-90">
      <circle cx={size / 2} cy={size / 2} r={r} stroke="rgba(255,255,255,0.12)" strokeWidth={stroke} fill="none" />
      <motion.circle
        cx={size / 2}
        cy={size / 2}
        r={r}
        stroke="url(#ringGradient)"
        strokeWidth={stroke}
        strokeLinecap="round"
        fill="none"
        strokeDasharray={c}
        initial={{ strokeDashoffset: c }}
        animate={{ strokeDashoffset: offset }}
        transition={{ duration: 1.2, ease: "easeOut" }}
      />
      <defs>
        <linearGradient id="ringGradient" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#fed7aa" />
          <stop offset="100%" stopColor="#c9470a" />
        </linearGradient>
      </defs>
    </svg>
  );
}

function Shimmer({ className = "" }: { className?: string }) {
  return <span className={`block animate-pulse rounded-md bg-slate-100 ${className}`} />;
}

function EmptyHint({ icon: Icon, text }: { icon: IconType; text: string }) {
  return (
    <div className="flex h-full min-h-[96px] flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed border-slate-200 px-3 py-5 text-center">
      <Icon className="h-4 w-4 text-slate-300" />
      <p className="text-xs text-slate-500">{text}</p>
    </div>
  );
}

const tooltipStyle = {
  border: "1px solid #e2e8f0",
  borderRadius: 10,
  boxShadow: "0 8px 24px rgba(15,23,42,0.10)",
  fontSize: 12,
  padding: "6px 10px",
};

/* ------------------------------------------------------------------ */
/* Main component                                                      */
/* ------------------------------------------------------------------ */

export default function AdminDashboard() {
  const navigate = useNavigate();
  const user = useAppSelector((state) => state.auth.user);
  const academicYear = useAppSelector((state) => state.academicYear.selectedAcademicYear);

  const portal = user?.role || "admin";
  const go = (route: string) => navigate(`/${portal}/${route}`);
  const displayName = user?.name || "Admin";
  const firstName = displayName.split(" ")[0];
  const profileImageSrc = getProfileImageUrl(user?.profile_image);

  const [data, setData] = useState<DashboardData>(EMPTY);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    let cancelled = false;
    const quiet = { skipErrorToast: true } as const;

    const load = async () => {
      setLoading(true);
      setFailed(false);

      const [studentsR, teachersR, classesR, subjectsR, examsR, noticesR, attendanceR] = await Promise.allSettled([
                api.get("/student/get-students", { params: { status: "active", page: 1, limit: 5, sort: "recent" }, ...quiet }),
        api.get("/teacher/get-teachers", { params: { status: "active", page: 1, limit: 5 }, ...quiet }),
        api.get("/class/get-classes", { params: { status: "active" }, ...quiet }),
        api.get("/subjects/get-subjects", { params: { page: 1, limit: 5 }, ...quiet }),
        api.get("/exam/get-exams", {
          params: { status: "all", ...(academicYear?.id ? { academic_year_id: academicYear.id } : {}) },
          ...quiet,
        }),
        noticeApi.getAll({ status: "active" }),
        api.get("/student-attendence/summary", {
          params: {
            date: localISODate(),
            days: 7,
            ...(academicYear?.id ? { academic_year_id: academicYear.id } : {}),
          },
          ...quiet,
        }),
      ]);

      const studentsData = settledData<{ total?: number; students?: StudentRow[] }>(studentsR, {});
      const teachersData = settledData<{ total?: number; teachers?: TeacherRow[] }>(teachersR, {});
      const classes = settledData<ClassItem[]>(classesR, []);
      const subjectsData = settledData<{ total?: number }>(subjectsR, {});
      const exams = settledData<ExamRow[]>(examsR, []);
      const noticesRaw = settledData<Notice[] | { notices?: Notice[] }>(noticesR, []);

      // Students per class (one lightweight count query per class).
      const classList = Array.isArray(classes) ? classes : [];
      const strengthResults = await Promise.allSettled(
        classList.slice(0, 16).map((c) =>
          api.get("/student/get-students", {
            params: { status: "active", page: 1, limit: 5, class_id: c.id },
            ...quiet,
          }),
        ),
      );

      if (cancelled) return;

      const classStrength = classList.slice(0, 16).map((c, i) => ({
        name: c.class_name,
        students: Number(settledData<{ total?: number }>(strengthResults[i], {}).total ?? 0),
      }));

      const core = [studentsR, teachersR, classesR];
      setFailed(core.every((r) => r.status === "rejected"));

      setData({
        students: Number(studentsData.total ?? 0),
        teachers: Number(teachersData.total ?? 0),
        classes: classList,
        subjects: Number(subjectsData.total ?? 0),
        recentStudents: Array.isArray(studentsData.students) ? studentsData.students : [],
        recentTeachers: Array.isArray(teachersData.teachers) ? teachersData.teachers : [],
        classStrength,
        exams: Array.isArray(exams) ? exams : [],
        notices: Array.isArray(noticesRaw) ? noticesRaw : noticesRaw.notices ?? [],
        attendance: settledData<AttendanceSummary | null>(attendanceR, null),
      });
      setLoading(false);
    };

    void load();
    return () => {
      cancelled = true;
    };
  }, [academicYear?.id, reloadKey]);

  /* ---------------------------- Derived ---------------------------- */

  const session = useMemo(() => {
    const start = toDate(academicYear?.start_date);
    const end = toDate(academicYear?.end_date);
    if (!start || !end || end <= start) return null;
    const total = end.getTime() - start.getTime();
    const done = Math.min(total, Math.max(0, now.getTime() - start.getTime()));
    const daysLeft = Math.max(0, Math.ceil((end.getTime() - now.getTime()) / 86_400_000));
    return { percent: Math.round((done / total) * 100), daysLeft, start, end };
  }, [academicYear?.start_date, academicYear?.end_date, now]);

  const examStats = useMemo(() => {
    const counts = { published: 0, draft: 0, completed: 0, cancelled: 0 } as Record<ExamRow["status"], number>;
    data.exams.forEach((e) => {
      if (e.status in counts) counts[e.status] += 1;
    });
    return (Object.keys(counts) as ExamRow["status"][])
      .map((k) => ({ key: k, name: EXAM_STATUS_META[k].label, value: counts[k], color: EXAM_STATUS_META[k].color }))
      .filter((d) => d.value > 0);
  }, [data.exams]);

  const upcomingExams = useMemo(() => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    return [...data.exams]
      .filter((e) => e.status !== "cancelled" && new Date(e.end_date) >= today)
      .sort((a, b) => new Date(a.start_date).getTime() - new Date(b.start_date).getTime())
      .slice(0, 4);
  }, [data.exams]);

  const att = data.attendance;
  const attRate = att?.totals.rate ?? null;
  const pendingSections = (att?.by_class ?? []).filter((c) => !c.marked && c.enrolled > 0);
  const attTrend = (att?.trend ?? []).map((t) => ({
    ...t,
    label: new Date(`${t.date}T12:00:00`).toLocaleDateString("en-IN", { weekday: "short" }),
  }));
  const markedTrend = attTrend.filter((t) => t.rate !== null);
  const weekAvg = markedTrend.length
    ? Math.round((markedTrend.reduce((sum, t) => sum + (t.rate ?? 0), 0) / markedTrend.length) * 10) / 10
    : null;

  const ratio = data.teachers ? (data.students / data.teachers).toFixed(1) : "—";
  const avgClass = data.classes.length ? Math.round(data.students / data.classes.length) : 0;
  const biggestClass = data.classStrength.reduce<{ name: string; students: number } | null>(
    (best, c) => (!best || c.students > best.students ? c : best),
    null,
  );

  const stats: {
    label: string;
    value: number | null;
    icon: IconType;
    route: string;
    accent: Accent;
    note: string;
    percent?: boolean;
  }[] = [
    { label: "Students", value: data.students, icon: GraduationCap, route: "students", accent: "indigo", note: `${fmt(avgClass)} avg per class` },
    { label: "Teachers", value: data.teachers, icon: Users, route: "teachers", accent: "emerald", note: ratio === "—" ? "No ratio yet" : `${ratio} students each` },
    { label: "Classes", value: data.classes.length, icon: Layers, route: "classes", accent: "amber", note: biggestClass?.students ? `Largest: ${biggestClass.name}` : "Active classes" },
    { label: "Subjects", value: data.subjects, icon: BookOpen, route: "subjects", accent: "sky", note: "This session" },
    { label: "Exams", value: data.exams.length, icon: ClipboardList, route: "exam", accent: "fuchsia", note: `${upcomingExams.length} upcoming` },
    { label: "Attendance", value: attRate, icon: UserCheck, route: "attendance", accent: "rose", note: att ? `${att.totals.sections_marked}/${att.totals.sections_total} sections marked` : "Not available", percent: true },
  ];

  const quickActions: { title: string; icon: IconType; route: string; accent: Accent }[] = [
    { title: "Admit student", icon: UserPlus, route: "students", accent: "indigo" },
    { title: "Add teacher", icon: Users, route: "teachers", accent: "emerald" },
    { title: "Attendance", icon: CheckCircle2, route: "attendance", accent: "sky" },
    { title: "Create exam", icon: FileText, route: "exam", accent: "fuchsia" },
    { title: "Marks entry", icon: PenLine, route: "marks-entry", accent: "amber" },
    { title: "Timetable", icon: CalendarClock, route: "timetable", accent: "violet" },
    { title: "Post notice", icon: Bell, route: "notices", accent: "rose" },
    { title: "Grades", icon: Award, route: "grades", accent: "teal" },
    { title: "Subjects", icon: BookMarked, route: "subjects", accent: "blue" },
    { title: "Settings", icon: Settings, route: "settings", accent: "slate" },
  ];

  const timeStr = now.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" });
  const dateStr = now.toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long", year: "numeric" });

  /* ----------------------------- Render ---------------------------- */

  const listSkeleton = (rows: number) => (
    <div className="space-y-2.5">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="flex items-center gap-2.5">
          <Shimmer className="h-8 w-8 rounded-lg" />
          <div className="flex-1 space-y-1.5">
            <Shimmer className="h-2.5 w-2/3" />
            <Shimmer className="h-2.5 w-1/3" />
          </div>
        </div>
      ))}
    </div>
  );

  return (
    <div className="mx-auto max-w-[1600px] space-y-4 pb-6">
      {/* ============================ HERO ============================ */}
      <motion.section
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.5 }}
        className="relative overflow-hidden rounded-[28px] bg-gradient-to-br from-[#1a1d70] via-[#20237e] to-[#2f339a] px-6 py-7 text-white shadow-xl shadow-[#1a1d70]/25 sm:px-9 sm:py-9"
      >
        {/* decorative layers */}
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top_left,rgba(255,255,255,0.18),transparent_55%),radial-gradient(ellipse_at_bottom_right,rgba(247,137,74,0.35),transparent_55%)]" />
        <div className="pointer-events-none absolute inset-0 opacity-[0.07] [background-image:linear-gradient(rgba(255,255,255,0.6)_1px,transparent_1px),linear-gradient(90deg,rgba(255,255,255,0.6)_1px,transparent_1px)] [background-size:36px_36px]" />
        <div className="pointer-events-none absolute -right-24 -top-24 h-80 w-80 rounded-full border border-white/10" />
        <div className="pointer-events-none absolute -right-8 -top-10 h-52 w-52 rounded-full border border-white/10" />

        <div className="relative grid gap-8 lg:grid-cols-[1fr_auto] lg:items-center">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/10 px-3 py-1 text-[11px] font-semibold uppercase tracking-wider text-indigo-100 backdrop-blur">
                <Sparkles className="h-3.5 w-3.5 text-amber-300" /> Admin console
              </span>
              {academicYear?.name && (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-300/20 bg-emerald-400/10 px-3 py-1 text-[11px] font-semibold text-emerald-200">
                  <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-300" />
                  Session {academicYear.name}
                </span>
              )}
            </div>

            <div className="mt-5 flex items-center gap-4">
              <div className="relative hidden sm:block">
                {profileImageSrc ? (
                  <img src={profileImageSrc} alt="" className="h-16 w-16 rounded-2xl object-cover ring-2 ring-white/20" />
                ) : (
                  <span className="flex h-16 w-16 items-center justify-center rounded-2xl bg-gradient-to-br from-orange-300 to-[#c9470a] text-xl font-bold ring-2 ring-white/20">
                    {initials(displayName)}
                  </span>
                )}
                <span className="absolute -bottom-1 -right-1 h-4 w-4 rounded-full border-2 border-[#20237e] bg-emerald-400" />
              </div>
              <div>
                <h1 className="text-2xl font-semibold tracking-tight sm:text-[34px] sm:leading-tight">
                  {greeting()}, <span className="bg-gradient-to-r from-orange-100 via-orange-200 to-orange-300 bg-clip-text text-transparent">{firstName}</span>
                </h1>
                <p className="mt-1.5 text-sm text-indigo-100/70">
                  {dateStr} · <span className="tabular-nums">{timeStr}</span>
                </p>
              </div>
            </div>

            <div className="mt-7 grid max-w-xl grid-cols-3 gap-3">
              {[
                { label: "Student : Teacher", value: loading ? "…" : `${ratio === "—" ? "—" : `${ratio} : 1`}` },
                { label: "Avg. class size", value: loading ? "…" : fmt(avgClass) },
                { label: "Upcoming exams", value: loading ? "…" : fmt(upcomingExams.length) },
              ].map((m) => (
                <div key={m.label} className="rounded-2xl border border-white/10 bg-white/[0.06] px-4 py-3 backdrop-blur">
                  <p className="text-lg font-semibold tabular-nums sm:text-xl">{m.value}</p>
                  <p className="mt-0.5 text-[11px] text-indigo-100/60">{m.label}</p>
                </div>
              ))}
            </div>

            <div className="mt-6 flex flex-wrap gap-2.5">
              <button
                type="button"
                onClick={() => go("students")}
                className="inline-flex items-center gap-2 rounded-xl bg-white px-4 py-2.5 text-sm font-semibold text-slate-900 shadow-lg shadow-black/20 transition hover:-translate-y-0.5 hover:bg-indigo-50"
              >
                <UserPlus className="h-4 w-4" /> New admission
              </button>
              <button
                type="button"
                onClick={() => go("notices")}
                className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-white/10 px-4 py-2.5 text-sm font-semibold text-white backdrop-blur transition hover:bg-white/20"
              >
                <Megaphone className="h-4 w-4" /> Announce
              </button>
              <button
                type="button"
                onClick={() => setReloadKey((k) => k + 1)}
                aria-label="Refresh dashboard"
                className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-white/5 px-3 py-2.5 text-sm text-indigo-100 transition hover:bg-white/15"
              >
                <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
              </button>
            </div>
          </div>

          {/* Session progress card */}
          <div className="relative flex items-center gap-5 rounded-3xl border border-white/10 bg-white/[0.06] p-5 backdrop-blur-md lg:w-[320px]">
            <div className="relative">
              <ProgressRing value={session?.percent ?? 0} />
              <div className="absolute inset-0 flex flex-col items-center justify-center">
                <span className="text-2xl font-bold tabular-nums">{session ? `${session.percent}%` : "—"}</span>
                <span className="text-[10px] uppercase tracking-wider text-indigo-100/60">complete</span>
              </div>
            </div>
            <div className="min-w-0">
              <p className="text-xs font-semibold uppercase tracking-wider text-indigo-100/60">Academic year</p>
              <p className="mt-1 truncate text-base font-semibold">{academicYear?.name ?? "No session selected"}</p>
              {session ? (
                <>
                  <p className="mt-2 text-xs text-indigo-100/70">
                    {session.start.toLocaleDateString("en-IN", { month: "short", year: "numeric" })} –{" "}
                    {session.end.toLocaleDateString("en-IN", { month: "short", year: "numeric" })}
                  </p>
                  <p className="mt-1 inline-flex items-center gap-1 rounded-full bg-amber-300/15 px-2 py-0.5 text-[11px] font-semibold text-amber-200">
                    <CalendarDays className="h-3 w-3" /> {fmt(session.daysLeft)} days left
                  </p>
                </>
              ) : (
                <button type="button" onClick={() => go("academic-sessions")} className="mt-2 text-xs font-semibold text-amber-200 hover:underline">
                  Manage sessions →
                </button>
              )}
            </div>
          </div>
        </div>
      </motion.section>

      {failed && (
        <div role="status" className="flex items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
          School data couldn’t be loaded right now.
          <button type="button" onClick={() => setReloadKey((k) => k + 1)} className="font-semibold hover:underline">
            Try again
          </button>
        </div>
      )}

      {/* ============================ KPIs ============================ */}
      <section aria-label="School statistics" className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        {stats.map(({ label, value, icon: Icon, route, accent, note, percent }, i) => {
          const a = ACCENTS[accent];
          return (
            <motion.button
              key={label}
              type="button"
              variants={fadeUp}
              initial="hidden"
              animate="show"
              custom={i}
              onClick={() => go(route)}
              title={note}
              className={`group relative flex items-center gap-3 overflow-hidden rounded-2xl border bg-gradient-to-br px-3 py-2.5 text-left shadow-sm transition duration-200 hover:-translate-y-0.5 hover:shadow-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${a.border} ${a.wash} ${a.lift}`}
            >
              {/* decorative orb */}
              <span className={`pointer-events-none absolute -right-5 -top-5 h-16 w-16 rounded-full bg-gradient-to-br opacity-[0.12] transition-transform duration-300 group-hover:scale-125 ${a.grad}`} />

              <span className={`relative flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br text-white shadow-md transition-transform duration-200 group-hover:scale-105 group-hover:-rotate-3 ${a.grad} ${a.glow}`}>
                <Icon className="h-[18px] w-[18px]" />
              </span>

              <span className="relative min-w-0 flex-1">
                <span className="block text-xl font-bold leading-none tracking-tight text-slate-900 tabular-nums">
                  {loading ? (
                    <Shimmer className="h-5 w-12" />
                  ) : percent ? (
                    value === null ? <span className="text-slate-300">—</span> : `${value}%`
                  ) : (
                    fmt(value ?? 0)
                  )}
                </span>
                <span className="mt-1 block truncate text-[11px] font-semibold text-slate-600">{label}</span>
                <span className={`block truncate text-[10px] font-medium ${a.text}`}>{loading ? "\u00a0" : note}</span>
              </span>
            </motion.button>
          );
        })}
      </section>

      {/* ================= ROW 1: Attendance + Exams ================= */}
      <section className="grid gap-4 xl:grid-cols-12">
        <Panel
          index={1}
          className="xl:col-span-8"
          icon={UserCheck}
          accent="emerald"
          title="Attendance today"
          subtitle={now.toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "short" })}
          action={<LinkButton label="Take attendance" accent="emerald" onClick={() => go("attendance")} />}
        >
          {loading ? (
            <Shimmer className="h-[176px] w-full rounded-xl" />
          ) : !att ? (
            <EmptyHint icon={UserCheck} text="Attendance summary isn’t available right now." />
          ) : (
            <div className="grid gap-4 md:grid-cols-[180px_1fr] lg:grid-cols-[180px_1fr_210px]">
              {/* Today */}
              <div className="flex flex-col justify-between rounded-xl bg-gradient-to-br from-[#eef0fd] via-white to-orange-50 p-3 ring-1 ring-[#e4e6fb]">
                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-[#1a1d70]/70">Present rate</p>
                  <p className={`mt-1 text-3xl font-bold tracking-tight tabular-nums ${rateTone(attRate).text}`}>
                    {attRate === null ? "—" : `${attRate}%`}
                  </p>
                  <p className="text-[11px] text-slate-500">
                    {attRate === null ? "Nothing marked yet" : `${fmt(att.totals.marked)} students marked`}
                  </p>
                </div>
                {att.totals.enrolled > 0 && (
                  <div className="mt-3 flex h-1.5 w-full overflow-hidden rounded-full bg-slate-200/70" aria-hidden>
                    <div className="bg-[#1a1d70]" style={{ width: `${(att.totals.present / att.totals.enrolled) * 100}%` }} />
                    <div className="bg-[#c9470a]" style={{ width: `${(att.totals.absent / att.totals.enrolled) * 100}%` }} />
                  </div>
                )}
                <div className="mt-3 grid grid-cols-3 gap-1.5 text-center">
                  {[
                    { label: "Present", value: att.totals.present, cls: "bg-[#e4e6fb] text-[#121455]" },
                    { label: "Absent", value: att.totals.absent, cls: "bg-orange-100 text-orange-700" },
                    { label: "Pending", value: att.totals.unmarked, cls: "bg-slate-100 text-slate-600" },
                  ].map((t) => (
                    <div key={t.label} className={`rounded-lg px-1 py-1.5 ${t.cls}`}>
                      <p className="text-sm font-bold leading-none tabular-nums">{fmt(t.value)}</p>
                      <p className="mt-1 text-[9px] font-semibold uppercase tracking-wide opacity-80">{t.label}</p>
                    </div>
                  ))}
                </div>
              </div>

              {/* Trend */}
              <div className="min-w-0">
                <div className="mb-1 flex items-baseline justify-between">
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Last 7 days</p>
                  <p className="text-[11px] text-slate-500">
                    Avg <span className="font-semibold text-slate-800">{weekAvg === null ? "—" : `${weekAvg}%`}</span>
                  </p>
                </div>
                {markedTrend.length === 0 ? (
                  <EmptyHint icon={BarChart3} text="No attendance recorded this week." />
                ) : (
                  <div className="h-[160px] w-full" role="img" aria-label="Daily present rate over the last 7 days">
                    <ResponsiveContainer width="100%" height="100%">
                      <AreaChart data={attTrend} margin={{ top: 6, right: 6, left: -28, bottom: 0 }}>
                        <defs>
                          <linearGradient id="attGradient" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="0%" stopColor="#1a1d70" stopOpacity={0.3} />
                            <stop offset="100%" stopColor="#1a1d70" stopOpacity={0} />
                          </linearGradient>
                        </defs>
                        <CartesianGrid vertical={false} stroke="#eef2f7" strokeDasharray="3 3" />
                        <XAxis dataKey="label" axisLine={false} tickLine={false} tick={{ fill: "#64748b", fontSize: 10 }} dy={6} />
                        <YAxis domain={[0, 100]} ticks={[0, 50, 100]} axisLine={false} tickLine={false} tick={{ fill: "#94a3b8", fontSize: 10 }} unit="%" />
                        <Tooltip
                          contentStyle={tooltipStyle}
                          labelFormatter={(_, payload) => {
                            const d = payload?.[0]?.payload?.date as string | undefined;
                            return d ? new Date(`${d}T12:00:00`).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" }) : "";
                          }}
                          formatter={(v, _n, item) => {
                            const p = item?.payload as { present: number; absent: number };
                            return v === null || v === undefined
                              ? ["Not marked", "Rate"]
                              : [`${v}% · ${p.present} present, ${p.absent} absent`, "Rate"];
                          }}
                        />
                        <Area
                          type="monotone"
                          dataKey="rate"
                          stroke="#1a1d70"
                          strokeWidth={2.25}
                          fill="url(#attGradient)"
                          connectNulls
                          dot={{ r: 3, fill: "#fff", stroke: "#c9470a", strokeWidth: 2 }}
                          activeDot={{ r: 4.5 }}
                        />
                      </AreaChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </div>

              {/* Pending sections */}
              <div className="min-w-0 md:col-span-2 lg:col-span-1">
                <div className="mb-1.5 flex items-baseline justify-between">
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Sections</p>
                  <p className="text-[11px] text-slate-500">
                    <span className="font-semibold text-slate-800">{att.totals.sections_marked}</span>/{att.totals.sections_total} marked
                  </p>
                </div>
                {pendingSections.length === 0 ? (
                  <div className="flex items-center gap-2 rounded-lg bg-[#eef0fd] px-3 py-2.5 text-xs text-[#121455] ring-1 ring-[#e4e6fb]">
                    <CheckCircle2 className="h-4 w-4 shrink-0" />
                    {att.totals.sections_total ? "All sections marked." : "No sections this session."}
                  </div>
                ) : (
                  <ul className="max-h-[150px] space-y-1 overflow-y-auto pr-1">
                    {pendingSections.map((c) => (
                      <li key={c.class_section_id}>
                        <button
                          type="button"
                          onClick={() => go("attendance")}
                          className="flex w-full items-center justify-between gap-2 rounded-lg border-l-2 border-orange-400 bg-orange-50/70 px-2.5 py-1.5 text-left text-xs transition hover:bg-orange-50"
                        >
                          <span className="truncate font-medium text-slate-700">
                            Class {c.class_name} · {c.section_name}
                          </span>
                          <span className="shrink-0 text-[10px] text-orange-600">{c.enrolled} pending</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          )}
        </Panel>

        <Panel
          index={2}
          className="xl:col-span-4"
          icon={ClipboardList}
          accent="fuchsia"
          title="Exam pipeline"
          subtitle={academicYear?.name ? `Session ${academicYear.name}` : "Current session"}
          action={<LinkButton label="Exams" accent="fuchsia" onClick={() => go("exam")} />}
        >
          {loading ? (
            <Shimmer className="h-[176px] w-full rounded-xl" />
          ) : examStats.length === 0 ? (
            <EmptyHint icon={ClipboardList} text="No exams scheduled yet." />
          ) : (
            <div className="flex items-center gap-4">
              <div className="relative h-[150px] w-[150px] shrink-0">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie data={examStats} dataKey="value" nameKey="name" innerRadius={50} outerRadius={72} paddingAngle={3} stroke="none" cornerRadius={5}>
                      {examStats.map((d) => (
                        <Cell key={d.key} fill={d.color} />
                      ))}
                    </Pie>
                    <Tooltip contentStyle={tooltipStyle} />
                  </PieChart>
                </ResponsiveContainer>
                <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                  <span className="text-2xl font-bold text-slate-900 tabular-nums">{data.exams.length}</span>
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Total</span>
                </div>
              </div>
              <ul className="min-w-0 flex-1 space-y-2">
                {examStats.map((d) => (
                  <li key={d.key}>
                    <div className="flex items-center justify-between text-xs">
                      <span className="inline-flex items-center gap-1.5 text-slate-600">
                        <span className="h-2 w-2 rounded-full" style={{ background: d.color }} />
                        {d.name}
                      </span>
                      <span className="font-semibold text-slate-900 tabular-nums">{d.value}</span>
                    </div>
                    <div className="mt-1 h-1 overflow-hidden rounded-full bg-slate-100">
                      <div className="h-full rounded-full" style={{ width: `${(d.value / data.exams.length) * 100}%`, background: d.color }} />
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </Panel>
      </section>

      {/* ============== ROW 2: Class strength + Quick actions + Admissions ============== */}
      <section className="grid gap-4 lg:grid-cols-2 xl:grid-cols-3">
        <Panel
          index={3}
          className="lg:col-span-2 xl:col-span-1"
          icon={BarChart3}
          accent="indigo"
          title="Class strength"
          subtitle={
            loading
              ? "Active students per class"
              : `${fmt(data.students)} enrolled · avg ${fmt(avgClass)} per class`
          }
          action={<LinkButton label="Classes" onClick={() => go("classes")} />}
        >
          {loading ? (
            <Shimmer className="h-[200px] w-full rounded-xl" />
          ) : data.classStrength.length === 0 ? (
            <EmptyHint icon={BarChart3} text="Add classes to see enrolment by class." />
          ) : (
            <div className="h-[200px] w-full" role="img" aria-label="Active students per class">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data.classStrength} margin={{ top: 6, right: 4, left: -26, bottom: 0 }} barCategoryGap="24%">
                  <CartesianGrid vertical={false} stroke="#eef2f7" strokeDasharray="3 3" />
                  <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{ fill: "#64748b", fontSize: 10 }} dy={6} interval={0} />
                  <YAxis allowDecimals={false} axisLine={false} tickLine={false} tick={{ fill: "#94a3b8", fontSize: 10 }} />
                  <Tooltip cursor={{ fill: "rgba(91,95,199,0.06)" }} contentStyle={tooltipStyle} formatter={(v) => [`${v} students`, "Enrolled"]} />
                  <Bar dataKey="students" radius={[6, 6, 2, 2]} maxBarSize={34}>
                    {data.classStrength.map((c, i) => (
                      <Cell key={c.name + i} fill={BAR_COLORS[i % BAR_COLORS.length]} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </Panel>

        <Panel index={4} icon={Sparkles} accent="amber" title="Quick actions" subtitle="Everyday shortcuts">
          <div className="grid grid-cols-2 gap-1.5">
            {quickActions.map(({ title, icon: Icon, route, accent }) => (
              <button
                key={title}
                type="button"
                onClick={() => go(route)}
                className="group flex items-center gap-2 rounded-lg border border-slate-100 px-2 py-1.5 text-left transition hover:border-slate-200 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
              >
                <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-gradient-to-br text-white shadow-sm ${ACCENTS[accent].grad}`}>
                  <Icon className="h-3.5 w-3.5" />
                </span>
                <span className="truncate text-xs font-medium text-slate-700 group-hover:text-slate-900">{title}</span>
              </button>
            ))}
          </div>
        </Panel>

        <Panel
          index={5}
          icon={GraduationCap}
          accent="sky"
          title="Recent admissions"
          subtitle="Newest students on the roll"
          action={<LinkButton label="All" accent="sky" onClick={() => go("students")} />}
        >
          {loading ? (
            listSkeleton(4)
          ) : data.recentStudents.length === 0 ? (
            <EmptyHint icon={GraduationCap} text="No students admitted yet." />
          ) : (
            <ul className="-mx-1 divide-y divide-slate-100">
              {data.recentStudents.map((s, i) => {
                const name = [s.first_name, s.last_name].filter(Boolean).join(" ") || "Unnamed student";
                                const cls = [s.class_name, s.section_name, s.roll_no ? `Roll ${s.roll_no}` : ""].filter(Boolean).join(" · ");
                return (
                  <li key={s.id}>
                    <button
                      type="button"
                      onClick={() => go("students")}
                      className="flex w-full items-center gap-2.5 rounded-lg px-1 py-2 text-left transition hover:bg-slate-50"
                    >
                      <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br text-[11px] font-bold text-white ${AVATAR_TINTS[i % AVATAR_TINTS.length]}`}>
                        {initials(name)}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-xs font-semibold text-slate-800">{name}</span>
                        <span className="block truncate text-[11px] text-slate-500">
                          {[s.student_code && `#${s.student_code}`, cls || "No class"].filter(Boolean).join(" · ")}
                        </span>
                      </span>
                      <span className="shrink-0 text-[10px] text-slate-400">{relativeTime(s.created_at)}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </Panel>
      </section>

      {/* ================= ROW 3: Lists ================= */}
      <section className="grid gap-4 lg:grid-cols-2 xl:grid-cols-3">

        <Panel
          index={6}
          icon={CalendarClock}
          accent="violet"
          title="Upcoming exams"
          subtitle="Next on the calendar"
          action={<LinkButton label="Schedule" accent="violet" onClick={() => go("exam")} />}
        >
          {loading ? (
            listSkeleton(4)
          ) : upcomingExams.length === 0 ? (
            <EmptyHint icon={CalendarDays} text="Nothing scheduled ahead." />
          ) : (
            <ul className="-mx-1 divide-y divide-slate-100">
              {upcomingExams.map((e) => {
                const d = new Date(e.start_date);
                const meta = EXAM_STATUS_META[e.status];
                const daysAway = Math.ceil((d.getTime() - Date.now()) / 86_400_000);
                return (
                  <li key={e.id} className="flex items-center gap-2.5 px-1 py-2">
                    <span className="flex h-9 w-9 shrink-0 flex-col items-center justify-center rounded-lg bg-violet-50 text-violet-700 ring-1 ring-violet-100">
                      <span className="text-[8px] font-bold uppercase leading-none">{d.toLocaleDateString("en-IN", { month: "short" })}</span>
                      <span className="text-sm font-bold leading-none">{d.getDate()}</span>
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-semibold text-slate-800">{e.name}</p>
                      <p className="truncate text-[11px] text-slate-500">
                        {e.class_name ? `Class ${e.class_name}` : "All classes"} · {daysAway > 0 ? `in ${daysAway}d` : "ongoing"}
                      </p>
                    </div>
                    <span className={`shrink-0 rounded-full px-1.5 py-0.5 text-[9px] font-semibold ring-1 ${meta.chip}`}>{meta.label}</span>
                  </li>
                );
              })}
            </ul>
          )}
        </Panel>

        <Panel
          index={7}
          icon={Megaphone}
          accent="rose"
          title="Notice board"
          subtitle="Latest announcements"
          action={<LinkButton label="All" accent="rose" onClick={() => go("notices")} />}
        >
          {loading ? (
            listSkeleton(4)
          ) : data.notices.length === 0 ? (
            <EmptyHint icon={Megaphone} text="No active notices." />
          ) : (
            <ul className="space-y-1.5">
              {data.notices.slice(0, 4).map((n, i) => (
                <li key={n.id}>
                  <button
                    type="button"
                    onClick={() => go("notices")}
                    className={`w-full rounded-lg border-l-[3px] bg-slate-50/70 px-2.5 py-2 text-left transition hover:bg-slate-100/70 ${NOTICE_BORDERS[i % NOTICE_BORDERS.length]}`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <p className="truncate text-xs font-semibold text-slate-800">{n.title}</p>
                      <span className="shrink-0 text-[10px] text-slate-400">{relativeTime(n.created_at)}</span>
                    </div>
                    <p className="mt-0.5 line-clamp-1 text-[11px] text-slate-500">{stripHtml(n.description ?? "")}</p>
                    {(n.notice_for ?? []).length > 0 && (
                      <div className="mt-1 flex flex-wrap gap-1">
                        {(n.notice_for ?? []).map((aud) => (
                          <span key={aud} className="rounded bg-white px-1.5 py-px text-[9px] font-semibold capitalize text-slate-500 ring-1 ring-slate-200">
                            {aud}s
                          </span>
                        ))}
                      </div>
                    )}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Panel>
        <Panel
          index={8}
          className="lg:col-span-2 xl:col-span-1"
          icon={Users}
          accent="emerald"
          title="Teaching staff"
          subtitle={loading ? "Your faculty" : `${fmt(data.teachers)} active teachers`}
          action={<LinkButton label="All" accent="emerald" onClick={() => go("teachers")} />}
        >
          {loading ? (
            listSkeleton(4)
          ) : data.recentTeachers.length === 0 ? (
            <EmptyHint icon={Users} text="No teachers added yet." />
          ) : (
            <ul className="-mx-1 divide-y divide-slate-100">
              {data.recentTeachers.map((t, i) => {
                const name = [t.first_name, t.last_name].filter(Boolean).join(" ") || "Unnamed teacher";
                const photo = getProfileImageUrl(t.profile_image);
                const focus = t.specialization || t.qualification || (t.employee_code ? `#${t.employee_code}` : "Teacher");
                const exp = Number(t.experience_years);
                return (
                  <li key={t.id}>
                    <button
                      type="button"
                      onClick={() => go("teachers")}
                      className="flex w-full items-center gap-2.5 rounded-lg px-1 py-2 text-left transition hover:bg-slate-50"
                    >
                      {photo ? (
                        <img src={photo} alt="" className="h-8 w-8 shrink-0 rounded-lg object-cover ring-1 ring-slate-200" />
                      ) : (
                        <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br text-[11px] font-bold text-white ${AVATAR_TINTS[(i + 1) % AVATAR_TINTS.length]}`}>
                          {initials(name)}
                        </span>
                      )}
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-xs font-semibold text-slate-800">{name}</span>
                        <span className="block truncate text-[11px] text-slate-500">
                          {focus}
                          {exp > 0 ? ` · ${exp} yr${exp === 1 ? "" : "s"} exp` : ""}
                        </span>
                      </span>
                      {t.employment_type && (
                        <span className="shrink-0 rounded-full bg-emerald-50 px-1.5 py-0.5 text-[9px] font-semibold capitalize text-emerald-700 ring-1 ring-emerald-100">
                          {t.employment_type.replace(/[_-]/g, " ")}
                        </span>
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </Panel>
      </section>
    </div>
  );
}
