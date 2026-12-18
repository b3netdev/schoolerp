// Removes two duplicate unique indexes on student_attendence.
// The same rule (one mark per student, session, class-section and day) is kept
// by the constraint uq_student_attendance, which the attendance save relies on.
//
//   node --env-file=.env scripts/migrate-attendance-drop-duplicate-indexes.mjs --dry-run   (preview, rolls back)
//   node --env-file=.env scripts/migrate-attendance-drop-duplicate-indexes.mjs --confirm   (apply)
//
// Saves the definition of every index on the table to ../db-backups first, so the
// dropped ones can be recreated with the saved CREATE statements if ever needed.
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

const TABLE = "student_attendence";
const KEEP_CONSTRAINT = "uq_student_attendance";
const DROP = ["uq_student_attendance_daily", "uq_student_attendence_daily"];
const COLUMNS = "(student_id, academic_year_id, class_section_id, attendance_date)";

const client = await pool.connect();
try {
  const indexes = (
    await client.query(`SELECT indexname, indexdef FROM pg_indexes WHERE tablename = $1 ORDER BY indexname`, [TABLE])
  ).rows;

  const backupDir = path.resolve(process.cwd(), "../../db-backups");
  fs.mkdirSync(backupDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[-:]/g, "").replace("T", "-").slice(0, 15);
  const file = path.join(backupDir, `attendance-indexes-${stamp}${dryRun ? "-dryrun" : ""}.json`);
  fs.writeFileSync(file, JSON.stringify({ table: TABLE, indexes }, null, 2));
  console.log(`Backup of ${indexes.length} index definitions: ${file}`);
  console.table(indexes);

  // Safety checks: the kept rule must exist as a constraint, and the ones we drop
  // must be plain unique indexes on exactly the same columns.
  const keep = (
    await client.query(
      `SELECT pg_get_constraintdef(oid) AS def FROM pg_constraint WHERE conrelid = $1::regclass AND conname = $2`,
      [TABLE, KEEP_CONSTRAINT],
    )
  ).rows[0];
  if (!keep || !keep.def.replace(/\s+/g, " ").includes(`UNIQUE ${COLUMNS}`)) {
    throw new Error(`Constraint ${KEEP_CONSTRAINT} with UNIQUE ${COLUMNS} was not found; nothing changed.`);
  }
  console.log(`Kept: ${KEEP_CONSTRAINT} → ${keep.def}`);

  const toDrop = [];
  for (const name of DROP) {
    const found = indexes.find((i) => i.indexname === name);
    if (!found) {
      console.log(`Already gone: ${name}`);
      continue;
    }
    const isConstraint = (
      await client.query(`SELECT 1 FROM pg_constraint WHERE conrelid = $1::regclass AND conname = $2`, [TABLE, name])
    ).rowCount;
    const def = found.indexdef.replace(/\s+/g, " ");
    if (isConstraint || !def.startsWith("CREATE UNIQUE INDEX") || !def.endsWith(`btree ${COLUMNS}`)) {
      throw new Error(`${name} is not a plain duplicate of the kept rule (${found.indexdef}); nothing changed.`);
    }
    toDrop.push(name);
  }

  if (!toDrop.length) {
    console.log("Nothing to drop.");
  } else {
    await client.query("BEGIN");
    for (const name of toDrop) {
      await client.query(`DROP INDEX public.${name}`);
      console.log(`Dropped: ${name}`);
    }
    console.table((await client.query(`SELECT indexname FROM pg_indexes WHERE tablename = $1 ORDER BY indexname`, [TABLE])).rows);

    if (dryRun) {
      await client.query("ROLLBACK");
      console.log("Dry run: rolled back, nothing changed.");
    } else {
      await client.query("COMMIT");
      console.log("Done: committed.");
    }
  }
} catch (error) {
  await client.query("ROLLBACK").catch(() => {});
  console.error("Stopped:", error.message);
  process.exitCode = 1;
} finally {
  client.release();
  await pool.end();
}
