/**
 * Replaces all school data with realistic demo data.
 *
 * KEEPS: users (admin logins) and settings.
 * DELETES and refills everything else: sessions, classes, sections, streams,
 * teachers, students, subjects, exams, marks, attendance, timetable, notices, grades.
 *
 * Usage (from server/):
 *   node --env-file=.env scripts/seed-demo-data.mjs --dry-run   # does everything, then rolls back
 *   node --env-file=.env scripts/seed-demo-data.mjs --confirm   # really replaces the data
 *
 * Runs in a single transaction: if anything fails, nothing is changed.
 */
import fs from "node:fs";
import pg from "pg";
import bcrypt from "bcrypt";

const DRY_RUN = process.argv.includes("--dry-run");
const CONFIRMED = process.argv.includes("--confirm");
if (!DRY_RUN && !CONFIRMED) {
  console.error("Refusing to run: pass --dry-run to test, or --confirm to replace all data.");
  process.exit(1);
}

/* ------------------------------------------------------------------ */
/* Deterministic random helpers                                        */
/* ------------------------------------------------------------------ */

let seed = 20261216;
const rand = () => {
  // mulberry32
  seed |= 0;
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const int = (min, max) => min + Math.floor(rand() * (max - min + 1));
const pick = (list) => list[Math.floor(rand() * list.length)];
const chance = (p) => rand() < p;
const weighted = (pairs) => {
  const total = pairs.reduce((sum, [, w]) => sum + w, 0);
  let roll = rand() * total;
  for (const [value, w] of pairs) {
    roll -= w;
    if (roll <= 0) return value;
  }
  return pairs[pairs.length - 1][0];
};
const normal = (mean, sd) => {
  const u = Math.max(rand(), 1e-9);
  const v = rand();
  return mean + sd * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
};
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const shuffle = (list) => {
  const copy = [...list];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rand() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
};
const pad = (n, len = 2) => String(n).padStart(len, "0");
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const dateOf = (s) => {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, m - 1, d);
};
const addDays = (s, days) => {
  const d = dateOf(s);
  d.setDate(d.getDate() + days);
  return ymd(d);
};
const randomDate = (from, to) => {
  const a = dateOf(from).getTime();
  const b = dateOf(to).getTime();
  return ymd(new Date(a + rand() * (b - a)));
};
const phone = () => `${pick(["9", "8", "7", "6"])}${int(100000000, 999999999)}`;
const slug = (s) => s.toLowerCase().replace(/[^a-z]/g, "");

const TODAY = "2026-12-16";

/* ------------------------------------------------------------------ */
/* Name & place data (Kolkata, West Bengal)                            */
/* ------------------------------------------------------------------ */

const NAMES = {
  bengali: {
    weight: 74,
    boys: ["Arijit", "Soumyadeep", "Ritam", "Sayan", "Anirban", "Debjit", "Subhojit", "Rohan", "Aritra", "Sourav", "Abhishek", "Pritam", "Rajdeep", "Sagnik", "Ayan", "Indranil", "Kaustav", "Tanmoy", "Arnab", "Shubham", "Aniket", "Debargha", "Swapnil", "Agnibha", "Rishav", "Archisman", "Shreyan", "Aaditya", "Ishaan", "Arjun", "Souvik", "Sudipto", "Satyaki", "Anish", "Joydeep", "Saptarshi", "Nilanjan", "Tathagata", "Debanjan", "Rupam", "Krishnendu", "Snehasish", "Arkaprava", "Sohom", "Anurag", "Pratyush", "Rudranil", "Shounak", "Abir", "Ankan"],
    girls: ["Ananya", "Srijita", "Riya", "Sneha", "Priyanka", "Ankita", "Moumita", "Sayantani", "Tanushree", "Debolina", "Ishita", "Aishwarya", "Rupsa", "Adrija", "Aratrika", "Sreeja", "Poulami", "Shreya", "Trisha", "Anwesha", "Oindrila", "Swastika", "Diya", "Aditi", "Meghna", "Sohini", "Arpita", "Madhurima", "Tiyasha", "Ahana", "Aishani", "Mohana", "Sanjana", "Nandini", "Koyel", "Barsha", "Ipshita", "Sharmistha", "Urmi", "Brishti", "Aparajita", "Sudeshna", "Rituparna", "Anushka", "Shrestha", "Debosmita", "Antara", "Srishti", "Pragya", "Upasana"],
    surnames: ["Chatterjee", "Banerjee", "Mukherjee", "Ganguly", "Bhattacharya", "Chakraborty", "Ghosh", "Bose", "Sen", "Das", "Dutta", "Roy", "Saha", "Mitra", "Sarkar", "Paul", "Mondal", "Biswas", "Pal", "Dey", "Nandi", "Haldar", "Majumdar", "Sinha", "Guha", "Kundu", "Basu", "Adhikari", "Naskar", "Karmakar", "Debnath", "Maity", "Bera", "Jana", "Samanta", "Sengupta", "Dasgupta", "Chowdhury", "Hazra", "Mallick"],
    fathers: ["Subrata", "Sanjay", "Prasenjit", "Amit", "Debasish", "Tapas", "Sujit", "Biswajit", "Goutam", "Kalyan", "Ashok", "Pradip", "Sudip", "Arup", "Partha", "Sumanta", "Dipankar", "Rajib", "Abhijit", "Saikat", "Manas", "Swapan", "Tarun", "Indrajit", "Sandip", "Ranjan", "Shyamal", "Tuhin", "Animesh", "Kaushik"],
    mothers: ["Mousumi", "Sharmila", "Sutapa", "Rina", "Papiya", "Soma", "Mitali", "Rupa", "Shampa", "Sanchita", "Jayasree", "Tanima", "Kakali", "Sukla", "Anindita", "Chandana", "Paramita", "Sudipta", "Debjani", "Madhumita", "Sraboni", "Mahua", "Rumpa", "Sangita", "Payel"],
    religion: "Hindu",
    tongue: "Bengali",
  },
  muslim: {
    weight: 14,
    boys: ["Arif", "Imran", "Sahil", "Faizan", "Rehan", "Ayaan", "Tanvir", "Nasir", "Zaid", "Irfan", "Sameer", "Rizwan", "Arman", "Sohail", "Adnan", "Rafi"],
    girls: ["Ayesha", "Sana", "Nazia", "Farhana", "Tasnim", "Zoya", "Rukhsar", "Sabina", "Afreen", "Nusrat", "Mehreen", "Ruksana", "Alina", "Sadia", "Inaya"],
    surnames: ["Rahman", "Hossain", "Ahmed", "Khan", "Sheikh", "Ali", "Molla", "Ansari", "Siddiqui", "Laskar", "Gazi"],
    fathers: ["Abdul Karim", "Mohammed Salim", "Rafiqul Islam", "Anwar Hossain", "Jahangir Alam", "Nurul Haque", "Shahid Akhtar", "Mustafa Kamal", "Aminul Islam"],
    mothers: ["Shahnaz", "Rehana", "Salma", "Jasmine", "Nasrin", "Parveen", "Rubina", "Shabnam"],
    religion: "Islam",
    tongue: () => weighted([["Bengali", 70], ["Urdu", 30]]),
  },
  hindi: {
    weight: 10,
    boys: ["Aman", "Rohit", "Vikash", "Saurabh", "Ravi", "Harsh", "Yash", "Aditya", "Kunal", "Nikhil", "Raghav", "Ansh"],
    girls: ["Pooja", "Neha", "Khushi", "Anjali", "Simran", "Kriti", "Muskan", "Tanya", "Payal", "Sakshi", "Vanshika"],
    surnames: ["Agarwal", "Jain", "Sharma", "Gupta", "Singh", "Prasad", "Jha", "Shaw", "Yadav", "Tiwari", "Maheshwari"],
    fathers: ["Rajesh", "Sunil", "Manoj", "Anil", "Vinod", "Ramesh", "Pawan", "Sanjeev", "Mukesh"],
    mothers: ["Sunita", "Rekha", "Kavita", "Seema", "Anita", "Geeta", "Neelam", "Poonam"],
    religion: "Hindu",
    tongue: "Hindi",
  },
  christian: {
    weight: 2,
    boys: ["Joel", "Aaron", "Daniel", "Ryan", "Samuel"],
    girls: ["Maria", "Sharon", "Grace", "Angela", "Rebecca"],
    surnames: ["Gomes", "D'Cruz", "Rozario", "Pereira", "D'Souza"],
    fathers: ["Peter", "Joseph", "Francis", "Anthony"],
    mothers: ["Mary", "Agnes", "Teresa", "Rita"],
    religion: "Christian",
    tongue: () => weighted([["Bengali", 60], ["English", 40]]),
  },
};

const LOCALITIES = [
  ["Behala", "700034", "Kolkata"], ["Tollygunge", "700033", "Kolkata"], ["Jadavpur", "700032", "Kolkata"],
  ["Garia", "700084", "Kolkata"], ["Salt Lake Sector II", "700091", "Kolkata"], ["Dum Dum", "700028", "Kolkata"],
  ["Kasba", "700042", "Kolkata"], ["Ballygunge", "700019", "Kolkata"], ["Shyambazar", "700004", "Kolkata"],
  ["Baranagar", "700036", "Kolkata"], ["Shibpur", "711102", "Howrah"], ["New Town", "700156", "Kolkata"],
  ["Lake Town", "700089", "Kolkata"], ["Bansdroni", "700070", "Kolkata"], ["Naktala", "700047", "Kolkata"],
  ["Santoshpur", "700075", "Kolkata"], ["Sinthee", "700050", "Kolkata"], ["Belgharia", "700056", "Kolkata"],
  ["Park Circus", "700017", "Kolkata"], ["Rajarhat", "700135", "Kolkata"], ["Kankurgachi", "700054", "Kolkata"],
  ["Bhowanipore", "700025", "Kolkata"], ["Entally", "700014", "Kolkata"], ["Thakurpukur", "700063", "Kolkata"],
  ["Haridevpur", "700082", "Kolkata"], ["Kalighat", "700026", "Kolkata"], ["Beleghata", "700010", "Kolkata"],
];
const STREETS = ["Rashbehari Avenue", "Netaji Subhas Road", "Sarat Bose Road", "Jessore Road", "B.T. Road", "Diamond Harbour Road", "Prince Anwar Shah Road", "S.P. Mukherjee Road", "Raja Rammohan Roy Road", "Purna Das Road", "Station Road", "Kalitala Road", "Hospital Road", "School Road", "Banamali Naskar Road", "Rabindra Sarani", "Bidhan Sarani", "Canal Street", "Lake Road", "Motilal Gupta Road"];

const makeAddress = () => {
  const [locality, pin, city] = pick(LOCALITIES);
  return {
    line: `${int(1, 220)}${chance(0.4) ? "/" + int(1, 30) : ""}, ${pick(STREETS)}, ${locality}, ${city} - ${pin}`,
    city,
    pin,
  };
};

const FATHER_JOBS = ["Private service", "Government employee", "School teacher", "Businessman", "Bank officer", "Engineer", "Doctor", "Shop owner", "Advocate", "IT professional", "Railway employee", "Police officer", "Chartered accountant", "Self-employed", "Professor"];
const MOTHER_JOBS = [["Homemaker", 58], ["School teacher", 10], ["Nurse", 5], ["Bank officer", 5], ["Government employee", 6], ["Private service", 8], ["Doctor", 3], ["Self-employed", 5]];
const PREVIOUS_SCHOOLS = ["Sishu Bikash Academy", "Green Valley Public School", "Apex Model School", "Vidyasagar Shiksha Niketan", "Bright Future Academy", "Rainbow Kids School", "Adarsha Vidyalaya", "New Horizon English School", "Sunrise Mission School", "Little Angels Nursery", "Bharati Balika Vidyalaya", "Ramkrishna Sarada Vidyapith"];

/* ------------------------------------------------------------------ */
/* School structure                                                    */
/* ------------------------------------------------------------------ */

const SESSIONS = [2022, 2023, 2024, 2025, 2026].map((year) => ({
  year,
  name: `${year}-${year + 1}`,
  start: `${year}-04-01`,
  end: `${year + 1}-03-31`,
  isCurrent: year === 2026,
}));

const CLASSES = [
  { name: "LKG", level: -1, group: "PRE", description: "Lower Kindergarten" },
  { name: "UKG", level: 0, group: "PRE", description: "Upper Kindergarten" },
  ...Array.from({ length: 12 }, (_, i) => {
    const level = i + 1;
    const group = level <= 5 ? "PRIMARY" : level <= 8 ? "MIDDLE" : level <= 10 ? "SECONDARY" : "HS";
    const description =
      group === "PRIMARY" ? "Primary section" : group === "MIDDLE" ? "Upper primary section" : group === "SECONDARY" ? "Secondary (Madhyamik) section" : "Higher Secondary section";
    return { name: `Class ${level}`, level, group, description };
  }),
];

const SECTIONS = [
  { name: "A", stream: null, description: "General section A" },
  { name: "B", stream: null, description: "General section B" },
  { name: "Science", stream: "Science", description: "Higher Secondary - Science stream" },
  { name: "Commerce", stream: "Commerce", description: "Higher Secondary - Commerce stream" },
  { name: "Humanities", stream: "Humanities", description: "Higher Secondary - Humanities (Arts) stream" },
];

// Students per class in the current session (total 500).
const CLASS_SIZES = { LKG: 34, UKG: 34 };
for (let level = 1; level <= 12; level += 1) CLASS_SIZES[`Class ${level}`] = 36;

const CORE = "Compulsory / Core";
const OPTIONAL = "Optional / Elective";
const ADDITIONAL = "Additional Subject";

// [subject, type, teacher specialisations in order of preference]
const SUBJECTS = {
  PRE: [
    ["English", CORE, ["PRE", "PRIMARY", "ENG"]],
    ["Bengali", CORE, ["PRE", "PRIMARY", "BEN"]],
    ["Number Work", CORE, ["PRE", "PRIMARY", "MATH"]],
    ["Environmental Awareness", CORE, ["PRE", "PRIMARY", "BIO"]],
    ["Drawing & Colouring", ADDITIONAL, ["ART", "PRE", "PRIMARY"]],
  ],
  PRIMARY: [
    ["English", CORE, ["ENG", "PRIMARY"]],
    ["Bengali", CORE, ["BEN", "PRIMARY"]],
    ["Mathematics", CORE, ["MATH", "PRIMARY"]],
    ["Environmental Studies", CORE, ["PRIMARY", "BIO", "GEO"]],
    ["Hindi", ADDITIONAL, ["HIN"]],
    ["Computer", ADDITIONAL, ["CS"]],
  ],
  MIDDLE: [
    ["English", CORE, ["ENG"]],
    ["Bengali", CORE, ["BEN"]],
    ["Mathematics", CORE, ["MATH"]],
    ["Science", CORE, ["PHY", "CHEM", "BIO"]],
    ["Social Science", CORE, ["HIST", "GEO", "POL"]],
    ["Hindi", ADDITIONAL, ["HIN"]],
    ["Computer Science", ADDITIONAL, ["CS"]],
  ],
  SECONDARY: [
    ["English", CORE, ["ENG"]],
    ["Bengali", CORE, ["BEN"]],
    ["Mathematics", CORE, ["MATH"]],
    ["Physical Science", CORE, ["PHY", "CHEM"]],
    ["Life Science", CORE, ["BIO"]],
    ["History", CORE, ["HIST", "POL"]],
    ["Geography", CORE, ["GEO"]],
  ],
  Science: [
    ["English", CORE, ["ENG"]],
    ["Bengali", CORE, ["BEN"]],
    ["Physics", CORE, ["PHY"]],
    ["Chemistry", CORE, ["CHEM"]],
    ["Mathematics", CORE, ["MATH"]],
    ["Biology", OPTIONAL, ["BIO"]],
    ["Computer Science", OPTIONAL, ["CS"]],
  ],
  Commerce: [
    ["English", CORE, ["ENG"]],
    ["Bengali", CORE, ["BEN"]],
    ["Accountancy", CORE, ["ACC"]],
    ["Business Studies", CORE, ["BST", "ACC"]],
    ["Economics", CORE, ["ECO"]],
    ["Mathematics", OPTIONAL, ["MATH"]],
  ],
  Humanities: [
    ["English", CORE, ["ENG"]],
    ["Bengali", CORE, ["BEN"]],
    ["History", CORE, ["HIST"]],
    ["Political Science", CORE, ["POL", "HIST"]],
    ["Geography", CORE, ["GEO"]],
    ["Economics", OPTIONAL, ["ECO"]],
  ],
};

// Teacher specialisations (total 65).
const SPECIALISATIONS = {
  PRE: { count: 4, label: "Early Childhood Education", quals: ["B.A., Nursery Teacher Training (NTT)", "B.A., Montessori Teacher Training"] },
  PRIMARY: { count: 5, label: "Primary Education", quals: ["B.A., D.El.Ed.", "B.Sc., D.El.Ed."] },
  ENG: { count: 7, label: "English", quals: ["M.A. (English), B.Ed.", "B.A. (Hons) English, B.Ed."] },
  BEN: { count: 6, label: "Bengali", quals: ["M.A. (Bengali), B.Ed.", "B.A. (Hons) Bengali, B.Ed."] },
  HIN: { count: 3, label: "Hindi", quals: ["M.A. (Hindi), B.Ed."] },
  MATH: { count: 8, label: "Mathematics", quals: ["M.Sc. (Mathematics), B.Ed.", "B.Sc. (Hons) Mathematics, B.Ed."] },
  PHY: { count: 3, label: "Physics", quals: ["M.Sc. (Physics), B.Ed."] },
  CHEM: { count: 3, label: "Chemistry", quals: ["M.Sc. (Chemistry), B.Ed."] },
  BIO: { count: 3, label: "Biology", quals: ["M.Sc. (Zoology), B.Ed.", "M.Sc. (Botany), B.Ed."] },
  HIST: { count: 3, label: "History", quals: ["M.A. (History), B.Ed."] },
  GEO: { count: 3, label: "Geography", quals: ["M.A. (Geography), B.Ed.", "M.Sc. (Geography), B.Ed."] },
  POL: { count: 2, label: "Political Science", quals: ["M.A. (Political Science), B.Ed."] },
  ECO: { count: 3, label: "Economics", quals: ["M.A. (Economics), B.Ed."] },
  ACC: { count: 2, label: "Accountancy", quals: ["M.Com., B.Ed."] },
  BST: { count: 2, label: "Business Studies", quals: ["M.Com., MBA"] },
  CS: { count: 4, label: "Computer Science", quals: ["MCA", "B.Tech (CSE), B.Ed.", "M.Sc. (Computer Science)"] },
  ART: { count: 2, label: "Fine Arts", quals: ["BFA (Painting)", "MFA (Visual Arts)"] },
  PE: { count: 2, label: "Physical Education", quals: ["B.P.Ed.", "M.P.Ed."] },
};

const TEACHER_NAMES = {
  male: ["Subhasish", "Debashis", "Arindam", "Sanjib", "Pranab", "Kaushik", "Saptarshi", "Anupam", "Rajarshi", "Tapan", "Biplab", "Somnath", "Prosenjit", "Avijit", "Shantanu", "Sourav", "Amitava", "Jayanta", "Manojit", "Sayantan", "Anirudh", "Rakesh", "Vivek", "Imtiaz", "Kamal", "Nirmalya", "Sabyasachi", "Uttam", "Dibyendu", "Bhaskar", "Pinaki", "Soumen"],
  female: ["Sharmistha", "Madhumita", "Paromita", "Sanghamitra", "Rituparna", "Suchismita", "Mahua", "Debarati", "Anusree", "Tanusree", "Sreyashi", "Moumita", "Jayeeta", "Sudeshna", "Chaitali", "Piyali", "Ruma", "Sanjukta", "Kasturi", "Indrani", "Nabanita", "Bidisha", "Farzana", "Priya", "Swati", "Arundhati", "Tanima", "Chandrani", "Mithu", "Rinku", "Lopamudra", "Shubhra"],
};
const TEACHER_SURNAMES = [...NAMES.bengali.surnames, "Sharma", "Gupta", "Rahman", "Ahmed", "Singh"];
const BANKS = [
  ["State Bank of India", "SBIN0"], ["Punjab National Bank", "PUNB0"], ["Bank of Baroda", "BARB0"], ["HDFC Bank", "HDFC0"],
  ["Axis Bank", "UTIB0"], ["UCO Bank", "UCBA0"], ["Canara Bank", "CNRB0"], ["ICICI Bank", "ICIC0"],
];
const BLOOD_GROUPS = [["B+", 32], ["O+", 30], ["A+", 22], ["AB+", 8], ["O-", 3], ["B-", 2], ["A-", 2], ["AB-", 1]];

/* ------------------------------------------------------------------ */
/* DB helpers                                                          */
/* ------------------------------------------------------------------ */

const pool = new pg.Pool({
  host: process.env.DB_HOST,
  port: Number(process.env.DB_PORT),
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
});
const client = await pool.connect();

/** Multi-row INSERT in chunks; returns RETURNING rows in order of chunks. */
async function insert(table, columns, rows, returning = "") {
  if (rows.length === 0) return [];
  const perChunk = Math.max(1, Math.floor(30000 / columns.length));
  const out = [];
  for (let i = 0; i < rows.length; i += perChunk) {
    const chunk = rows.slice(i, i + perChunk);
    const params = [];
    const values = chunk
      .map((row) => `(${columns.map((col) => { params.push(row[col] ?? null); return `$${params.length}`; }).join(", ")})`)
      .join(", ");
    const sql = `INSERT INTO ${table} (${columns.join(", ")}) VALUES ${values}${returning ? ` RETURNING ${returning}` : ""}`;
    const result = await client.query(sql, params);
    out.push(...result.rows);
  }
  return out;
}

const log = (...args) => console.log(new Date().toISOString().slice(11, 19), ...args);

/* ------------------------------------------------------------------ */
/* Build & insert                                                      */
/* ------------------------------------------------------------------ */

try {
  await client.query("BEGIN");

  const admin = (await client.query(`SELECT id FROM users WHERE role = 'admin' AND deleted_at IS NULL ORDER BY id LIMIT 1`)).rows[0];
  if (!admin) throw new Error("No admin user found; notices need one.");
  const ADMIN_ID = Number(admin.id);

  log("Clearing old data (users and settings are kept)...");
  await client.query(`
    TRUNCATE TABLE
      marks_entry, student_marksheets, exam_assign, exam, exam_types,
      student_attendence, class_routine, notice, grade,
      student_class_relation, student_meta, student_refresh_tokens, students,
      subjects, subject_type, class_section_relation,
      teachers, section, stream, classes, academic_session
    RESTART IDENTITY CASCADE
  `);

  /* ----- sessions ----- */
  const sessionRows = await insert(
    "academic_session",
    ["name", "start_date", "end_date", "status", "default_session", "description", "created_at", "updated_at"],
    SESSIONS.map((s) => ({
      name: s.name,
      start_date: s.start,
      end_date: s.end,
      status: "active",
      default_session: s.isCurrent,
      description: `Academic year ${s.year}–${String(s.year + 1).slice(2)} (April to March)`,
      created_at: `${s.year}-02-15 10:00:00`,
      updated_at: `${s.year}-02-15 10:00:00`,
    })),
    "id, name",
  );
  for (const s of SESSIONS) s.id = sessionRows.find((r) => r.name === s.name).id;
  log("sessions:", SESSIONS.map((s) => `${s.name}#${s.id}`).join(", "));

  /* ----- streams, sections, classes, subject types ----- */
  const streamRows = await insert(
    "stream",
    ["name", "status", "created_at"],
    ["Science", "Commerce", "Humanities"].map((name) => ({ name, status: "active", created_at: "2022-02-10 10:00:00" })),
    "id, name",
  );
  const streamId = Object.fromEntries(streamRows.map((r) => [r.name, r.id]));

  const sectionRows = await insert(
    "section",
    ["name", "status", "description", "stream_id", "display_order", "created_at"],
    SECTIONS.map((s, i) => ({
      name: s.name,
      status: "active",
      description: s.description,
      stream_id: s.stream ? streamId[s.stream] : null,
      display_order: i + 1,
      created_at: "2022-02-10 10:00:00",
    })),
    "id, name",
  );
  const sectionId = Object.fromEntries(sectionRows.map((r) => [r.name, Number(r.id)]));

  const classRows = await insert(
    "classes",
    ["class_name", "status", "description", "display_order", "created_at"],
    CLASSES.map((c, i) => ({ class_name: c.name, status: "active", description: c.description, display_order: i + 1, created_at: "2022-02-10 10:00:00" })),
    "id, class_name",
  );
  for (const c of CLASSES) c.id = classRows.find((r) => r.class_name === c.name).id;

  const typeRows = await insert(
    "subject_type",
    ["title", "created_at"],
    [CORE, OPTIONAL, ADDITIONAL].map((title) => ({ title, created_at: "2022-02-10 10:00:00" })),
    "id, title",
  );
  const subjectTypeId = Object.fromEntries(typeRows.map((r) => [r.title, r.id]));

  /* ----- grades (per class) ----- */
  const GRADE_SCALE = [
    ["A+", 90, 100, "Outstanding"], ["A", 80, 89, "Excellent"], ["B+", 70, 79, "Very good"], ["B", 60, 69, "Good"],
    ["C+", 50, 59, "Above average"], ["C", 40, 49, "Average"], ["D", 33, 39, "Pass"], ["F", 0, 32, "Needs improvement"],
  ];
  await insert(
    "grade",
    ["grade", "range_from", "range_to", "remarks", "description", "class_id"],
    CLASSES.flatMap((c) =>
      GRADE_SCALE.map(([grade, from, to, remarks]) => ({ grade, range_from: from, range_to: to, remarks, description: `${remarks} (${from}–${to}%)`, class_id: c.id })),
    ),
  );

  /* ----- teachers ----- */
  log("Creating 65 teachers...");
  const teacherPasswordHash = await bcrypt.hash("Teacher@123", 12);
  const usedTeacherNames = new Set();
  const usedEmails = new Set();
  const uniqueEmail = (base, domain = "example.com") => {
    let email = `${base}@${domain}`;
    let n = 1;
    while (usedEmails.has(email)) email = `${base}${++n}@${domain}`;
    usedEmails.add(email);
    return email;
  };

  const teachers = [];
  for (const [spec, info] of Object.entries(SPECIALISATIONS)) {
    for (let i = 0; i < info.count; i += 1) {
      const gender = spec === "PRE" || spec === "PRIMARY" ? (chance(0.85) ? "female" : "male") : chance(0.55) ? "female" : "male";
      let first, last;
      do {
        first = pick(TEACHER_NAMES[gender]);
        last = first === "Imtiaz" || first === "Farzana" ? pick(["Rahman", "Ahmed", "Hossain"]) : first === "Rakesh" || first === "Vivek" || first === "Priya" || first === "Swati" ? pick(["Sharma", "Gupta", "Singh"]) : pick(NAMES.bengali.surnames);
      } while (usedTeacherNames.has(`${first} ${last}`));
      usedTeacherNames.add(`${first} ${last}`);

      const age = int(26, 58);
      const dob = randomDate(`${2026 - age}-01-01`, `${2026 - age}-12-28`);
      // ~85% joined before the 2022 session; the rest joined in later years.
      const joinYear = chance(0.85) ? clamp(2026 - int(4, Math.max(4, age - 24)), 2026 - (age - 23), 2021) : int(2022, 2026);
      const joining = randomDate(`${joinYear}-01-05`, `${joinYear}-06-30`);
      const experience = clamp(2026 - joinYear + (chance(0.4) ? int(1, 6) : 0), 0, age - 23);
      const married = age > 29 ? chance(0.82) : chance(0.3);
      const address = makeAddress();
      const permanent = chance(0.75) ? address : makeAddress();
      const [bank, ifscPrefix] = pick(BANKS);
      const spouseName = gender === "female" ? `${pick(NAMES.bengali.fathers)} ${last}` : `${pick(NAMES.bengali.mothers)} ${last}`;

      teachers.push({
        spec,
        first_name: first,
        last_name: last,
        email: uniqueEmail(`${slug(first)}.${slug(last)}`),
        phone: phone(),
        alternate_phone: chance(0.35) ? phone() : null,
        gender,
        date_of_birth: dob,
        blood_group: weighted(BLOOD_GROUPS),
        marital_status: married ? "married" : "single",
        current_address: address.line,
        permanent_address: permanent.line,
        city: address.city,
        state: "West Bengal",
        country: "India",
        pincode: address.pin,
        qualification: (experience > 18 && chance(0.25) ? "Ph.D., " : "") + pick(info.quals),
        specialization: info.label,
        experience_years: experience,
        joining_date: joining,
        employment_type: weighted([["full_time", 86], ["contract", 9], ["part_time", 5]]),
        status: "active",
        basic_salary: Math.round((24000 + experience * 1500 + int(0, 4000)) / 100) * 100,
        bank_name: bank,
        bank_account_number: String(int(10000000, 99999999)) + String(int(1000, 9999)),
        ifsc_code: `${ifscPrefix}${int(100000, 999999)}`,
        pan_number: `${String.fromCharCode(65 + int(0, 25))}${String.fromCharCode(65 + int(0, 25))}${String.fromCharCode(65 + int(0, 25))}P${last[0].toUpperCase()}${int(1000, 9999)}${String.fromCharCode(65 + int(0, 25))}`,
        emergency_contact_name: married ? spouseName : `${pick(gender === "female" ? NAMES.bengali.fathers : NAMES.bengali.fathers)} ${last}`,
        emergency_contact_phone: phone(),
        emergency_contact_relation: married ? (gender === "female" ? "Husband" : "Wife") : "Father",
        remarks: null,
        password: teacherPasswordHash,
        created_at: `${joining} 10:00:00`,
      });
    }
  }
  // Employee codes follow joining order.
  teachers.sort((a, b) => a.joining_date.localeCompare(b.joining_date));
  teachers.forEach((t, i) => {
    t.employee_code = `GH${pad(i + 1, 6)}`;
    t.load = {};
  });
  const teacherCols = ["employee_code", "first_name", "last_name", "email", "phone", "alternate_phone", "gender", "date_of_birth", "blood_group", "marital_status", "current_address", "permanent_address", "city", "state", "country", "pincode", "qualification", "specialization", "experience_years", "joining_date", "employment_type", "status", "basic_salary", "bank_name", "bank_account_number", "ifsc_code", "pan_number", "emergency_contact_name", "emergency_contact_phone", "emergency_contact_relation", "remarks", "password", "created_at"];
  const teacherRows = await insert("teachers", teacherCols, teachers, "id, employee_code");
  for (const t of teachers) t.id = teacherRows.find((r) => r.employee_code === t.employee_code).id;

  /* ----- class sections, subjects, subject teachers (per session) ----- */
  log("Creating class sections, subjects and teacher assignments for 5 sessions...");
  const sectionsFor = (c) => (c.group === "HS" ? ["Science", "Commerce", "Humanities"] : ["A", "B"]);
  const subjectsFor = (c, section) => (c.group === "HS" ? SUBJECTS[section] : SUBJECTS[c.group]);

  const classSections = []; // { session, cls, section, id, classTeacher, subjects: [{name, id, teacher}] }


  for (const session of SESSIONS) {
    const available = teachers.filter((t) => t.joining_date <= session.start);
    const classTeacherPool = shuffle(available.filter((t) => t.spec !== "PE" && t.spec !== "ART"));
    let ctIndex = 0;

    for (const cls of CLASSES) {
      const usedInClass = new Set();
      for (const section of sectionsFor(cls)) {
        const cs = { session, cls, section, subjects: [] };
        cs.classTeacher = classTeacherPool[ctIndex++];
        for (const [name, type, specs] of subjectsFor(cls, section)) {
          // Least-loaded teacher in the preferred specialisations, never twice in one class
          // (an exam allows one subject per teacher).
          let teacher = null;
          for (const spec of specs) {
            const candidates = available
              .filter((t) => t.spec === spec && !usedInClass.has(t.id))
              .sort((a, b) => (a.load[session.year] ?? 0) - (b.load[session.year] ?? 0));
            if (candidates.length && (candidates[0].load[session.year] ?? 0) < 6) {
              teacher = candidates[0];
              break;
            }
          }
          if (!teacher) {
            teacher = available
              .filter((t) => specs.includes(t.spec) && !usedInClass.has(t.id))
              .sort((a, b) => (a.load[session.year] ?? 0) - (b.load[session.year] ?? 0))[0];
          }
          if (!teacher) throw new Error(`No teacher for ${name} in ${cls.name} ${section} (${session.name})`);
          usedInClass.add(teacher.id);
          teacher.load[session.year] = (teacher.load[session.year] ?? 0) + 1;
          cs.subjects.push({ name, type, teacher, order: cs.subjects.length + 1 }); // 1, 2, 3... per class & section
        }
        classSections.push(cs);
      }
    }
  }

  const csRows = await insert(
    "class_section_relation",
    ["class_id", "section_id", "teacher_id", "academic_year_id", "created_at"],
    classSections.map((cs) => ({ class_id: cs.cls.id, section_id: sectionId[cs.section], teacher_id: cs.classTeacher.id, academic_year_id: cs.session.id, created_at: `${cs.session.year}-03-20 10:00:00` })),
    "id, class_id, section_id, academic_year_id",
  );
  for (const cs of classSections) {
    cs.id = csRows.find((r) => r.class_id === cs.cls.id && Number(r.section_id) === sectionId[cs.section] && r.academic_year_id === cs.session.id).id;
  }

  const subjectInputs = classSections.flatMap((cs) =>
    cs.subjects.map((s) => ({ class_section_id: cs.id, name: s.name, description: `${s.name} for ${cs.cls.name}${cs.cls.group === "HS" ? ` (${cs.section})` : ""}`, display_order: s.order, subject_type_id: subjectTypeId[s.type], created_at: `${cs.session.year}-03-22 10:00:00` })),
  );
  const subjectRows = await insert("subjects", ["class_section_id", "name", "description", "display_order", "subject_type_id", "created_at"], subjectInputs, "id, display_order");
  const subjectIdByOrder = Object.fromEntries(subjectRows.map((r) => [r.display_order, r.id]));
  for (const cs of classSections) for (const s of cs.subjects) s.id = subjectIdByOrder[s.order];

  /* ----- timetable (per session, no teacher double-booking) ----- */
  log("Building timetables...");
  const PERIODS = [["08:00", "08:45"], ["08:45", "09:30"], ["09:30", "10:15"], ["10:35", "11:20"], ["11:20", "12:05"], ["12:05", "12:50"], ["12:50", "13:35"]];
  const routineRows = [];
  for (const session of SESSIONS) {
    const busy = new Set(); // `${teacherId}-${day}-${period}`
    const sessionCs = shuffle(classSections.filter((cs) => cs.session === session));
    for (const cs of sessionCs) {
      const pre = cs.cls.group === "PRE";
      const periodsOn = (day) => (pre ? (day === 6 ? 3 : 4) : day === 6 ? 4 : 7);
      const totalSlots = [1, 2, 3, 4, 5, 6].reduce((sum, d) => sum + periodsOn(d), 0);
      const quota = new Map(cs.subjects.map((s) => [s, Math.floor(totalSlots / cs.subjects.length)]));
      let extra = totalSlots - [...quota.values()].reduce((a, b) => a + b, 0);
      for (const s of cs.subjects) if (extra > 0 && s.type === CORE) { quota.set(s, quota.get(s) + 1); extra -= 1; }
      const room = cs.cls.group === "HS" ? `${cs.cls.level === 11 ? 4 : 5}0${["Science", "Commerce", "Humanities"].indexOf(cs.section) + 1}` : `${Math.floor((cs.cls.level + 1) / 3) + 1}${pad(((cs.cls.level + 1) % 3) * 2 + (cs.section === "B" ? 2 : 1))}`;

      for (let day = 1; day <= 6; day += 1) {
        const todayCount = new Map();
        for (let p = 0; p < periodsOn(day); p += 1) {
          const options = cs.subjects
            .filter((s) => quota.get(s) > 0 && (todayCount.get(s) ?? 0) < 2 && !busy.has(`${s.teacher.id}-${day}-${p}`))
            .sort((a, b) => quota.get(b) - quota.get(a) + (rand() - 0.5));
          const s = options[0];
          if (!s) continue; // free / library period
          quota.set(s, quota.get(s) - 1);
          todayCount.set(s, (todayCount.get(s) ?? 0) + 1);
          busy.add(`${s.teacher.id}-${day}-${p}`);
          routineRows.push({
            academic_year_id: session.id, class_id: cs.cls.id, section_id: sectionId[cs.section], subject_id: s.id, teacher_id: s.teacher.id,
            day_of_week: day, start_time: PERIODS[p][0], end_time: PERIODS[p][1], room_number: room, remarks: null,
            created_at: `${session.year}-03-28 10:00:00`,
          });
        }
      }
    }
  }
  await insert("class_routine", ["academic_year_id", "class_id", "section_id", "subject_id", "teacher_id", "day_of_week", "start_time", "end_time", "room_number", "remarks", "created_at"], routineRows);

  /* ----- students ----- */
  log("Creating 500 students with history...");
  const studentPasswordHash = await bcrypt.hash("Student@123", 10);
  const current = SESSIONS[SESSIONS.length - 1];
  const csFor = (session, cls, section) => classSections.find((c) => c.session === session && c.cls === cls && c.section === section);
  const usedStudentNames = new Set();

  const students = [];
  const sessionByYear = Object.fromEntries(SESSIONS.map((s) => [s.year, s]));
  // Class 11/12 batches of 36 are split 14 Science / 12 Commerce / 10 Humanities.
  const streamFor = (i) => (i % 36 < 14 ? "Science" : i % 36 < 26 ? "Commerce" : "Humanities");

  /**
   * One student who is in class `endLevel` in session `endYear` (and one class lower
   * for each earlier year). Passed-out students have endLevel 12 in an earlier year.
   */
  const addStudent = ({ i, endLevel, endYear, active }) => {
    {
      const community = weighted(Object.entries(NAMES).map(([key, v]) => [key, v.weight]));
      const names = NAMES[community];
      const gender = chance(0.5) ? "male" : "female";
      let first, last;
      do {
        first = pick(gender === "male" ? names.boys : names.girls);
        last = pick(names.surnames);
      } while (usedStudentNames.has(`${first} ${last}`) && usedStudentNames.size < 5000);
      usedStudentNames.add(`${first} ${last}`);

      const stream = streamFor(i);
      const generalSection = i % 2 === 0 ? "A" : "B";
      const sectionAt = (level) => (level >= 11 ? stream : generalSection);
      const levelIn = (year) => endLevel - (endYear - year);

      // Most joined in LKG; the rest later, often at Class 1, 5, 9 or 11.
      let entryLevel = -1;
      if (endLevel >= 0 && chance(endLevel >= 11 ? 0.45 : 0.3)) {
        const entryPoints = [1, 5, 9, 11].filter((lv) => lv <= endLevel);
        entryLevel = entryPoints.length && chance(0.65) ? pick(entryPoints) : int(0, endLevel);
      }
      const admissionYear = endYear - (endLevel - entryLevel);
      const admissionLevel = entryLevel;
      const admissionSession = { year: admissionYear };

      const age = endLevel + 5; // age at the start of session endYear
      const dob = randomDate(`${endYear - age - 1}-04-02`, `${endYear - age}-03-31`);
      const older = endLevel >= 9;
      const address = makeAddress();
      const fatherFirst = pick(names.fathers);
      const motherFirst = pick(names.mothers);
      const fatherPhone = phone();
      const motherPhone = phone();
      const ability = clamp(normal(64, 14), 25, 97);
      const attendanceRate = clamp(normal(0.92, 0.04), 0.72, 0.995);
      const tongue = typeof names.tongue === "function" ? names.tongue() : names.tongue;

      const meta = {
        date_of_birth: dob,
        gender,
        blood_group: weighted(BLOOD_GROUPS),
        nationality: "Indian",
        religion: names.religion,
        category: weighted(community === "muslim" ? [["General", 45], ["OBC", 50], ["EWS", 5]] : [["General", 56], ["OBC", 22], ["SC", 13], ["ST", 3], ["EWS", 6]]),
        mother_tongue: tongue,
        current_address: address.line,
        permanent_address: chance(0.85) ? address.line : makeAddress().line,
        city: address.city,
        state: "West Bengal",
        country: "India",
        postal_code: address.pin,
        father_name: `${fatherFirst} ${last}`,
        father_phone: fatherPhone,
        father_occupation: pick(FATHER_JOBS),
        mother_name: `${motherFirst} ${last}`,
        mother_phone: motherPhone,
        mother_occupation: weighted(MOTHER_JOBS),
        emergency_contact_name: `${fatherFirst} ${last}`,
        emergency_contact_phone: fatherPhone,
      };
      if (chance(0.45)) meta.father_email = uniqueEmail(`${slug(fatherFirst)}.${slug(last)}${int(10, 99)}`);
      if (chance(0.3)) meta.mother_email = uniqueEmail(`${slug(motherFirst)}${slug(last)}${int(10, 99)}`);
      if (chance(0.2)) meta.alternate_phone = motherPhone;
      if (admissionLevel > -1) {
        meta.previous_school_name = pick(PREVIOUS_SCHOOLS);
        meta.previous_class = admissionLevel === 0 ? "LKG" : admissionLevel === 1 ? "UKG" : `Class ${admissionLevel - 1}`;
        meta.previous_school_address = `${pick(LOCALITIES)[0]}, Kolkata`;
        if (admissionLevel >= 2) meta.transfer_certificate_no = `TC/${admissionSession.year}/${int(100, 999)}`;
      }
      if (chance(0.05)) {
        meta.guardian_name = `${pick(names.fathers)} ${last}`;
        meta.guardian_relation = pick(["Uncle", "Grandfather", "Aunt"]);
        meta.guardian_phone = phone();
        meta.guardian_occupation = pick(FATHER_JOBS);
        meta.guardian_address = makeAddress().line;
      }
      if (chance(0.08)) {
        const issue = pick([
          ["Mild asthma", "Dust", "Salbutamol inhaler when needed"],
          ["Seasonal allergic rhinitis", "Pollen", "Antihistamine during the season"],
          ["None", "Peanuts", "Carry antihistamine tablets"],
          ["Migraine", "None", "Paracetamol as advised by the doctor"],
          ["None", "Penicillin", "None"],
        ]);
        if (issue[0] !== "None") meta.medical_condition = issue[0];
        if (issue[1] !== "None") meta.allergies = issue[1];
        if (issue[2] !== "None") meta.medications = issue[2];
        meta.doctor_name = `Dr. ${pick(["S.", "A.", "P.", "R.", "M."])} ${pick(NAMES.bengali.surnames)}`;
        meta.doctor_phone = phone();
      }

      // Enrolment history: every session (from 2022) since admission, one class higher each year.
      const enrolments = [];
      for (let year = Math.max(SESSIONS[0].year, admissionYear); year <= endYear; year += 1) {
        const level = levelIn(year);
        const cls = CLASSES.find((c) => c.level === level);
        if (!cls) continue;
        enrolments.push(csFor(sessionByYear[year], cls, sectionAt(level)));
      }

      students.push({
        first_name: first,
        last_name: last,
        email: older && chance(0.4) ? uniqueEmail(`${slug(first)}.${slug(last)}${int(10, 99)}`) : null,
        phone: fatherPhone,
        admission: randomDate(`${admissionYear}-01-10`, `${admissionYear}-03-25`),
        active,
        meta,
        enrolments,
        ability,
        attendanceRate,
        subjectBias: {},
      });
    }
  };

  // 500 current students.
  for (const cls of CLASSES) {
    for (let i = 0; i < CLASS_SIZES[cls.name]; i += 1) {
      addStudent({ i, endLevel: cls.level, endYear: current.year, active: true });
    }
  }
  // Passed-out batches (Class 12 in 2022-23 to 2025-26), kept as inactive records
  // so earlier sessions have their senior classes filled.
  for (const gradYear of [2022, 2023, 2024, 2025]) {
    for (let i = 0; i < 36; i += 1) {
      addStudent({ i, endLevel: 12, endYear: gradYear, active: false });
    }
  }

  // Codes follow admission order.
  students.sort((a, b) => a.admission.localeCompare(b.admission));
  students.forEach((s, i) => { s.student_code = `SH${pad(i + 1, 4)}`; });

  const studentRows = await insert(
    "students",
    ["student_code", "first_name", "last_name", "email", "phone", "password", "status", "is_active", "created_at", "updated_at"],
    students.map((s) => ({ ...s, password: studentPasswordHash, status: s.active ? "active" : "inactive", is_active: s.active, created_at: `${s.admission} 11:00:00`, updated_at: `${s.admission} 11:00:00` })),
    "id, student_code",
  );
  const studentIdByCode = Object.fromEntries(studentRows.map((r) => [r.student_code, r.id]));
  for (const s of students) s.id = studentIdByCode[s.student_code];

  await insert(
    "student_meta",
    ["student_id", "meta_key", "meta_value", "meta_type", "created_at"],
    students.flatMap((s) => Object.entries(s.meta).map(([key, value]) => ({ student_id: s.id, meta_key: key, meta_value: String(value), meta_type: "string", created_at: `${s.admission} 11:00:00` }))),
  );

  await insert(
    "student_class_relation",
    ["student_id", "class_section_id", "academic_year_id", "created_at"],
    students.flatMap((s) => s.enrolments.map((cs) => ({ student_id: s.id, class_section_id: cs.id, academic_year_id: cs.session.id, created_at: `${cs.session.year}-04-01 09:00:00` }))),
  );

  // Roll numbers 1, 2, 3… A–Z within each section (adds the column if missing).
  await client.query(fs.readFileSync(new URL("../migrations/0006_student_roll_no.sql", import.meta.url), "utf8"));

  /* ----- exams, assignments, marks ----- */
  log("Creating exams and marks...");
  const EXAMS = [
    { type: "term1", name: "First Term Examination", start: (y) => `${y}-09-07`, end: (y) => `${y}-09-18` },
    { type: "term2", name: "Second Term Examination", start: (y) => `${y}-12-01`, end: (y) => `${y}-12-11` },
    { type: "annual", name: "Annual Examination", start: (y) => `${y + 1}-03-02`, end: (y) => `${y + 1}-03-13` },
  ];
  const examStatus = (session, exam) => {
    if (!session.isCurrent) return "completed";
    if (exam.type === "term1") return "completed";
    if (exam.type === "term2") return "published";
    return "draft";
  };

  const examInputs = [];
  for (const session of SESSIONS) {
    for (const cls of CLASSES) {
      for (const exam of EXAMS) {
        const pre = cls.group === "PRE";
        examInputs.push({
          session, cls, exam,
          row: {
            name: exam.name,
            academic_year_id: session.id,
            class_id: cls.id,
            start_date: exam.start(session.year),
            end_date: exam.end(session.year),
            status: examStatus(session, exam),
            description: `${exam.name} for ${cls.name}, session ${session.name}`,
            exam_type: exam.type,
            mark_type: "number",
            full_mark: pre ? "50" : "100",
            pass_mark: pre ? "17" : "33",
            grades: null,
            created_at: `${addDays(exam.start(session.year), -30)} 10:00:00`,
          },
        });
      }
    }
  }
  const examRows = await insert(
    "exam",
    ["name", "academic_year_id", "class_id", "start_date", "end_date", "status", "description", "exam_type", "mark_type", "full_mark", "pass_mark", "grades", "created_at"],
    examInputs.map((e) => e.row),
    "id, academic_year_id, class_id, exam_type",
  );
  for (const e of examInputs) e.id = examRows.find((r) => r.academic_year_id === e.session.id && r.class_id === e.cls.id && r.exam_type === e.exam.type).id;

  const assignInputs = [];
  for (const e of examInputs) {
    for (const cs of classSections.filter((c) => c.session === e.session && c.cls === e.cls)) {
      for (const s of cs.subjects) {
        assignInputs.push({ e, cs, s, row: { teacher_id: s.teacher.id, exam_id: e.id, academic_year_id: e.session.id, subject_id: s.id, assign_till: `${addDays(e.row.end_date, 12)} 23:59:00`, created_at: `${addDays(e.row.start_date, -20)} 10:00:00` } });
      }
    }
  }
  const assignRows = await insert("exam_assign", ["teacher_id", "exam_id", "academic_year_id", "subject_id", "assign_till", "created_at"], assignInputs.map((a) => a.row), "id, exam_id, subject_id");
  const assignKey = (examId, subjectId) => `${examId}-${subjectId}`;
  const assignIdByKey = Object.fromEntries(assignRows.map((r) => [assignKey(r.exam_id, r.subject_id), r.id]));

  const studentsByCs = new Map();
  for (const st of students) for (const cs of st.enrolments) {
    if (!studentsByCs.has(cs.id)) studentsByCs.set(cs.id, []);
    studentsByCs.get(cs.id).push(st);
  }

  const markRows = [];
  for (const a of assignInputs) {
    const status = a.e.row.status;
    if (status === "draft") continue;
    // Current second term: marks are still being entered for about a third of subjects.
    if (a.e.session.isCurrent && a.e.exam.type === "term2" && chance(0.35)) continue;
    const full = Number(a.e.row.full_mark);
    for (const st of studentsByCs.get(a.cs.id) ?? []) {
      st.subjectBias[a.s.name] ??= normal(0, 7);
      const absent = chance(0.025);
      const pct = clamp(st.ability + st.subjectBias[a.s.name] + normal(0, 6) + (a.e.exam.type === "annual" ? 1.5 : 0), 8, 99);
      markRows.push({
        exam_assign_id: assignIdByKey[assignKey(a.e.id, a.s.id)],
        exam_id: a.e.id,
        student_id: st.id,
        subject_id: a.s.id,
        academic_year_id: a.e.session.id,
        entered_by_user_id: null,
        entered_by_teacher_id: a.s.teacher.id,
        entered_role: "teacher",
        mark_obtained: absent ? null : Math.round((pct / 100) * full),
        attendance_status: absent ? "absent" : "present",
        remarks: absent ? "Absent (medical)" : null,
        created_at: `${addDays(a.e.row.end_date, int(2, 9))} ${pad(int(10, 18))}:${pad(int(0, 59))}:00`,
      });
    }
  }
  await insert("marks_entry", ["exam_assign_id", "exam_id", "student_id", "subject_id", "academic_year_id", "entered_by_user_id", "entered_by_teacher_id", "entered_role", "mark_obtained", "attendance_status", "remarks", "created_at"], markRows);
  log("marks:", markRows.length);

  /* ----- attendance (current session, every school day so far) ----- */
  log("Creating attendance for the current session...");
  const HOLIDAYS = new Set([
    "2026-04-14", "2026-04-15", "2026-05-01", "2026-05-09", "2026-08-15", "2026-08-26", "2026-09-04",
    "2026-10-02", "2026-11-08", "2026-11-09", "2026-11-24",
  ]);
  const inRange = (d, from, to) => d >= from && d <= to;
  const schoolDays = [];
  for (let d = current.start; d <= TODAY; d = addDays(d, 1)) {
    const weekday = dateOf(d).getDay();
    if (weekday === 0) continue; // Sunday
    if (HOLIDAYS.has(d)) continue;
    if (inRange(d, "2026-05-11", "2026-06-07")) continue; // summer vacation
    if (inRange(d, "2026-10-12", "2026-10-30")) continue; // Puja vacation
    schoolDays.push(d);
  }
  const attendanceRows = [];
  const currentCs = classSections.filter((cs) => cs.session === current);
  for (const cs of currentCs) {
    for (const st of studentsByCs.get(cs.id) ?? []) {
      for (const d of schoolDays) {
        const month = Number(d.slice(5, 7));
        const monsoonDip = month >= 7 && month <= 8 ? 0.03 : 0;
        const saturdayDip = dateOf(d).getDay() === 6 ? 0.02 : 0;
        attendanceRows.push({
          student_id: st.id,
          academic_year_id: current.id,
          admin_id: null,
          teacher_id: cs.classTeacher.id,
          class_section_id: cs.id,
          attendance_date: d,
          attended: chance(st.attendanceRate - monsoonDip - saturdayDip) ? "present" : "absent",
          subject_id: null,
          created_at: `${d} 09:${pad(int(5, 40))}:00`,
        });
      }
    }
  }
  await insert("student_attendence", ["student_id", "academic_year_id", "admin_id", "teacher_id", "class_section_id", "attendance_date", "attended", "subject_id", "created_at"], attendanceRows);
  log("attendance rows:", attendanceRows.length, "over", schoolDays.length, "school days");

  /* ----- notices ----- */
  const allClassIds = CLASSES.map((c) => c.id);
  const classIds = (...names) => CLASSES.filter((c) => names.includes(c.name)).map((c) => c.id);
  const range = (from, to) => CLASSES.filter((c) => c.level >= from && c.level <= to).map((c) => c.id);
  const notices = [
    ["2026-04-02", ["student", "teacher"], allClassIds, "Welcome to Academic Session 2026-2027", "Classes for the new session begin on 2 April 2026. Students must come in full school uniform with their new ID cards. Book lists are available at the school office."],
    ["2026-04-18", ["student"], range(1, 5), "Parent-Teacher Meeting (Class 1 to 5)", "A parent-teacher meeting will be held on Saturday, 25 April 2026, from 10:00 AM to 1:00 PM. Parents are requested to meet the class teachers to discuss their ward's progress."],
    ["2026-05-06", ["student", "teacher"], allClassIds, "Summer Vacation", "The school will remain closed for summer vacation from 11 May to 7 June 2026. Classes resume on Monday, 8 June 2026. Holiday homework has been shared by the class teachers."],
    ["2026-08-10", ["student", "teacher"], allClassIds, "Independence Day Celebration", "Independence Day will be celebrated on 15 August 2026 at 8:00 AM in the school ground. Flag hoisting will be followed by a cultural programme. Attendance is compulsory for Class 6 to 12."],
    ["2026-08-24", ["student", "teacher"], range(-1, 12), "First Term Examination Schedule", "The First Term Examination will be held from 7 to 18 September 2026. The subject-wise routine has been shared with class teachers. Students must carry their admit cards on all exam days."],
    ["2026-09-29", ["student"], range(-1, 12), "First Term Results Published", "Results of the First Term Examination are now available. Parents can collect the progress report from the class teacher on 3 October 2026 between 10:00 AM and 12:30 PM."],
    ["2026-10-06", ["student", "teacher"], allClassIds, "Puja Vacation", "The school will remain closed for Durga Puja and Lakshmi Puja from 12 October to 30 October 2026. Classes resume on Saturday, 31 October 2026. Wishing everyone Shubho Bijoya."],
    ["2026-11-10", ["student"], range(-1, 5), "Children's Day Celebration", "Children's Day will be celebrated on Saturday, 14 November 2026, with games, a magic show and sweets for the junior section. Students may come in casual clothes."],
    ["2026-11-20", ["student", "teacher"], range(-1, 12), "Second Term Examination Routine", "The Second Term Examination will be held from 1 to 11 December 2026. Syllabus and routine are available with the class teachers. No leave will be granted during the examination."],
    ["2026-12-12", ["teacher"], allClassIds, "Marks Submission Deadline", "All subject teachers must complete Second Term marks entry in the system by 23 December 2026. Please contact the office if any student's marks are missing."],
    ["2026-12-15", ["student", "teacher"], allClassIds, "Annual Sports Day", "The Annual Sports Day will be held on Saturday, 9 January 2027, at the school ground. Students interested in track events must give their names to the PE teachers by 22 December."],
    ["2026-12-16", ["student", "teacher"], allClassIds, "Winter Vacation", "The school will remain closed for winter vacation from 24 December 2026 to 1 January 2027. Classes resume on Saturday, 2 January 2027. Merry Christmas and Happy New Year!"],
  ].map(([date, forWho, ids, title, description]) => ({ date, forWho, ids, title, description, session: current }));

  for (const session of SESSIONS.slice(0, -1)) {
    notices.push(
      { session, date: `${session.year}-04-01`, forWho: ["student", "teacher"], ids: allClassIds, title: `Welcome to Academic Session ${session.name}`, description: `The new academic session ${session.name} begins today. Students should collect their timetables from the class teachers.` },
      { session, date: `${session.year}-10-05`, forWho: ["student", "teacher"], ids: allClassIds, title: "Puja Vacation", description: "The school will remain closed for the Puja vacation. Classes resume after Bhai Phonta. Wishing everyone a happy and safe festive season." },
      { session, date: `${session.year + 1}-03-25`, forWho: ["student"], ids: allClassIds, title: "Annual Results and Promotion", description: `Annual results for session ${session.name} will be distributed on 30 March. Promoted students must collect their new book lists from the office.` },
    );
  }
  await insert(
    "notice",
    ["notice_for", "posted_by", "title", "description", "academic_year_id", "class_id", "created_at", "updated_at"],
    notices.map((n) => ({ notice_for: JSON.stringify(n.forWho), posted_by: ADMIN_ID, title: n.title, description: n.description, academic_year_id: n.session.id, class_id: JSON.stringify(n.ids), created_at: `${n.date} 11:30:00`, updated_at: `${n.date} 11:30:00` })),
  );

  /* ----- code sequences continue after the seeded codes ----- */
  await client.query(`SELECT setval('student_student_code_seq', $1)`, [students.length]);
  await client.query(`SELECT setval('teacher_employee_code_seq', $1)`, [teachers.length]);

  /* ----- summary ----- */
  const counts = {};
  for (const table of ["academic_session", "stream", "section", "classes", "class_section_relation", "subject_type", "subjects", "teachers", "students", "student_meta", "student_class_relation", "class_routine", "exam", "exam_assign", "marks_entry", "student_attendence", "notice", "grade", "users", "settings"]) {
    counts[table] = (await client.query(`SELECT COUNT(*)::int AS c FROM ${table}`)).rows[0].c;
  }
  console.table(counts);
  const perClass = (await client.query(
    `SELECT c.class_name, s.name AS section, COUNT(scr.id)::int AS students
       FROM class_section_relation cs
       JOIN classes c ON c.id = cs.class_id
       JOIN section s ON s.id = cs.section_id
       LEFT JOIN student_class_relation scr ON scr.class_section_id = cs.id
      WHERE cs.academic_year_id = $1
      GROUP BY c.class_name, c.display_order, s.name, s.display_order
      ORDER BY c.display_order, s.display_order`, [current.id],
  )).rows;
  console.log("Current session class strength:", perClass.map((r) => `${r.class_name}-${r.section}: ${r.students}`).join(", "));
  const perSession = (await client.query(
    `SELECT a.name, SUM(cnt.n)::int AS enrolled,
            MIN(cnt.n)::int AS smallest_class, MAX(cnt.n)::int AS largest_class
       FROM academic_session a
       LEFT JOIN (
         SELECT cs.academic_year_id, cs.class_id, COUNT(scr2.id) AS n
           FROM class_section_relation cs
           LEFT JOIN student_class_relation scr2 ON scr2.class_section_id = cs.id
          GROUP BY cs.academic_year_id, cs.class_id
       ) cnt ON cnt.academic_year_id = a.id
      GROUP BY a.id, a.name ORDER BY a.id`,
  )).rows;
  console.table(perSession);
  const activeCount = (await client.query(`SELECT status, COUNT(*)::int c FROM students GROUP BY status`)).rows;
  console.log("Students by status:", activeCount);

  if (DRY_RUN) {
    await client.query("ROLLBACK");
    log("DRY RUN: everything rolled back, no data was changed.");
  } else {
    await client.query("COMMIT");
    log("Done. Data replaced.");
  }
} catch (error) {
  await client.query("ROLLBACK");
  console.error("FAILED, rolled back. Nothing was changed.\n", error);
  process.exitCode = 1;
} finally {
  client.release();
  await pool.end();
}
