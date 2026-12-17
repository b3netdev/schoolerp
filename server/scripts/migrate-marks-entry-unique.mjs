// Adds "one mark per student per exam and subject" (ignoring marks in the trash).
//
//   node --env-file=.env scripts/migrate-marks-entry-unique.mjs --dry-run   (preview, rolls back)
//   node --env-file=.env scripts/migrate-marks-entry-unique.mjs --confirm   (apply)
//
// Saves the id, student, exam, subject and mark of every row to ../db-backups first.
// Stops without changing anything if duplicates already exist.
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

const INDEX = "uq_marks_entry_student_exam_subject";

const client = await pool.connect();
try {
  const rows = (
    await client.query(
      "SELECT id, exam_assign_id, exam_id, subject_id, student_id, mark_obtained, attendance_status, deleted_at FROM marks_entry ORDER BY id",
    )
  ).rows;
  const backupDir = path.resolve(process.cwd(), "../../db-backups");
  fs.mkdirSync(backupDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[-:]/g, "").replace("T", "-").slice(0, 15);
  const file = path.join(backupDir, `marks-entry-${stamp}${dryRun ? "-dryrun" : ""}.json`);
  fs.writeFileSync(file, JSON.stringify({ table: "marks_entry", rows }, null, 2));
  console.log(`Backup of ${rows.length} rows: ${file}`);

  const duplicates = (
    await client.query(`
      SELECT student_id, exam_id, subject_id, array_agg(id ORDER BY id) AS ids
      FROM marks_entry
      WHERE deleted_at IS NULL
      GROUP BY student_id, exam_id, subject_id
      HAVING COUNT(*) > 1
    `)
  ).rows;
  console.log(`Students with more than one live mark for the same exam + subject: ${duplicates.length}`);
  if (duplicates.length) {
    console.table(duplicates.slice(0, 20));
    throw new Error("Resolve these duplicates first; nothing changed.");
  }

  await client.query("BEGIN");
  await client.query(`
    CREATE UNIQUE INDEX ${INDEX}
    ON marks_entry (student_id, exam_id, subject_id)
    WHERE deleted_at IS NULL
  `);
  // The marks sheet loads by assignment; keep that fast.
  await client.query(`CREATE INDEX IF NOT EXISTS idx_marks_entry_exam_assign ON marks_entry (exam_assign_id)`);

  console.table((await client.query(`SELECT indexname FROM pg_indexes WHERE tablename = 'marks_entry'`)).rows);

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
