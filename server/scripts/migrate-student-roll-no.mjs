// Adds roll numbers to student enrolments (student_class_relation.roll_no)
// and fills existing active enrolments 1, 2, 3… A–Z within each section.
//
//   node --env-file=.env scripts/migrate-student-roll-no.mjs --dry-run   (preview, rolls back)
//   node --env-file=.env scripts/migrate-student-roll-no.mjs --confirm   (apply)
//
// Saves the enrolment rows to ../db-backups first. Only a column and an index
// are added; undo with the two statements at the end of migrations/0006_student_roll_no.sql.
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

const sql = fs.readFileSync(new URL("../migrations/0006_student_roll_no.sql", import.meta.url), "utf8");

const client = await pool.connect();
try {
  const rows = (
    await client.query(`SELECT * FROM student_class_relation ORDER BY id`)
  ).rows;
  const backupDir = path.resolve(process.cwd(), "../../db-backups");
  fs.mkdirSync(backupDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[-:]/g, "").replace("T", "-").slice(0, 15);
  const file = path.join(backupDir, `student-class-relation-${stamp}${dryRun ? "-dryrun" : ""}.json`);
  fs.writeFileSync(file, JSON.stringify({ table: "student_class_relation", rows }, null, 2));
  console.log(`Backup of ${rows.length} enrolments: ${file}`);

  await client.query("BEGIN");
  await client.query(sql);

  console.table(
    (
      await client.query(`
        SELECT academic_year_id,
               COUNT(*) FILTER (WHERE deleted_at IS NULL) AS active,
               COUNT(*) FILTER (WHERE deleted_at IS NULL AND roll_no IS NOT NULL) AS with_roll,
               COUNT(DISTINCT class_section_id) AS sections,
               MAX(roll_no) AS highest_roll
        FROM student_class_relation GROUP BY 1 ORDER BY 1`)
    ).rows,
  );
  console.log("Sample (first section of the latest session):");
  console.table(
    (
      await client.query(`
        SELECT r.roll_no, s.first_name, s.last_name, s.student_code
        FROM student_class_relation r JOIN students s ON s.id = r.student_id
        WHERE r.class_section_id = (
          SELECT class_section_id FROM student_class_relation
          WHERE deleted_at IS NULL ORDER BY academic_year_id DESC, class_section_id LIMIT 1)
          AND r.deleted_at IS NULL
        ORDER BY r.roll_no LIMIT 8`)
    ).rows,
  );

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
