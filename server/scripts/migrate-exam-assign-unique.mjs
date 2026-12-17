// Changes the exam assignment rule from "a teacher can have one subject per exam"
// (UNIQUE teacher_id, exam_id, academic_year_id) to "one teacher per exam + subject"
// (UNIQUE exam_id, subject_id for rows not in the trash).
//
//   node --env-file=.env scripts/migrate-exam-assign-unique.mjs --dry-run   (preview, rolls back)
//   node --env-file=.env scripts/migrate-exam-assign-unique.mjs --confirm   (apply)
//
// Saves every exam_assign row to ../db-backups/exam-assign-<timestamp>.json first.
import fs from "node:fs";
import path from "node:path";
import pg from "pg";

const dryRun = process.argv.includes("--dry-run");
const confirm = process.argv.includes("--confirm");
if (dryRun === confirm) {
  console.error("Pass exactly one of --dry-run or --confirm.");
  process.exit(1);
}

const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL,
  host: process.env.DB_HOST,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
  port: process.env.DB_PORT ? Number(process.env.DB_PORT) : undefined,
});

const OLD = "uq_exam_assign_teacher_exam_year";
const NEW = "uq_exam_assign_exam_subject";

const client = await pool.connect();
try {
  const rows = (await client.query("SELECT * FROM exam_assign ORDER BY id")).rows;
  const backupDir = path.resolve(process.cwd(), "../../db-backups");
  fs.mkdirSync(backupDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[-:]/g, "").replace("T", "-").slice(0, 15);
  const file = path.join(backupDir, `exam-assign-${stamp}${dryRun ? "-dryrun" : ""}.json`);
  fs.writeFileSync(file, JSON.stringify({ table: "exam_assign", constraint: OLD, rows }, null, 2));
  console.log(`Backup of ${rows.length} rows: ${file}`);

  // Live rows that would break the new rule.
  const clashes = (
    await client.query(`
      SELECT exam_id, subject_id, array_agg(id ORDER BY id) AS ids
      FROM exam_assign
      WHERE deleted_at IS NULL
      GROUP BY exam_id, subject_id
      HAVING COUNT(*) > 1
    `)
  ).rows;
  console.log(`Exam + subject pairs with more than one live teacher: ${clashes.length}`);
  if (clashes.length) {
    console.table(clashes.slice(0, 20));
    throw new Error("Resolve these duplicates first; nothing changed.");
  }

  await client.query("BEGIN");
  await client.query(`ALTER TABLE exam_assign DROP CONSTRAINT IF EXISTS ${OLD}`);
  await client.query(`DROP INDEX IF EXISTS ${OLD}`);
  await client.query(`
    CREATE UNIQUE INDEX ${NEW}
    ON exam_assign (exam_id, subject_id)
    WHERE deleted_at IS NULL
  `);
  // Lookups by teacher (the teacher portal lists "my assignments").
  await client.query(`CREATE INDEX IF NOT EXISTS idx_exam_assign_teacher ON exam_assign (teacher_id, academic_year_id)`);

  const indexes = (await client.query(`SELECT indexname, indexdef FROM pg_indexes WHERE tablename = 'exam_assign'`)).rows;
  console.table(indexes);

  if (dryRun) {
    await client.query("ROLLBACK");
    console.log("Dry run: rolled back, nothing changed.");
  } else {
    await client.query("COMMIT");
    console.log("Done: committed.");
  }
} catch (error) {
  await client.query("ROLLBACK").catch(() => {});
  console.error("Stopped:", error.message);
  process.exitCode = 1;
} finally {
  client.release();
  await pool.end();
}
