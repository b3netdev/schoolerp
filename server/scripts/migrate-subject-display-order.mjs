// Makes subject display order unique per class & section instead of across all subjects,
// and renumbers every class & section 1, 2, 3... keeping the current order.
//
//   node --env-file=.env scripts/migrate-subject-display-order.mjs --dry-run   (preview, rolls back)
//   node --env-file=.env scripts/migrate-subject-display-order.mjs --confirm   (apply)
//
// Before changing anything it saves every subject's current display_order to
// ../db-backups/subject-display-order-<timestamp>.json.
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

const OLD_INDEX = "uq_subjects_display_order";
const NEW_INDEX = "uq_subjects_class_section_display_order";

const client = await pool.connect();
try {
  // 1. Backup.
  const before = (await client.query("SELECT id, class_section_id, display_order, deleted_at FROM subjects ORDER BY id")).rows;
  const backupDir = path.resolve(process.cwd(), "../../db-backups");
  fs.mkdirSync(backupDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[-:]/g, "").replace("T", "-").slice(0, 15);
  const backupFile = path.join(backupDir, `subject-display-order-${stamp}${dryRun ? "-dryrun" : ""}.json`);
  fs.writeFileSync(backupFile, JSON.stringify({ table: "subjects", index: OLD_INDEX, rows: before }, null, 2));
  console.log(`Backup of ${before.length} rows: ${backupFile}`);

  await client.query("BEGIN");

  // 2. Drop the table-wide unique index.
  // (It was created as a UNIQUE constraint, which owns an index of the same name.)
  await client.query(`ALTER TABLE subjects DROP CONSTRAINT IF EXISTS ${OLD_INDEX}`);
  await client.query(`DROP INDEX IF EXISTS ${OLD_INDEX}`);

  // 3. Renumber: live subjects first (in their current order), trashed ones after them.
  const renumbered = await client.query(`
    WITH ranked AS (
      SELECT id,
             ROW_NUMBER() OVER (
               PARTITION BY class_section_id
               ORDER BY (deleted_at IS NOT NULL), display_order ASC NULLS LAST, id ASC
             ) AS rn
      FROM subjects
    )
    UPDATE subjects s
    SET display_order = r.rn
    FROM ranked r
    WHERE r.id = s.id AND s.display_order IS DISTINCT FROM r.rn
  `);
  console.log(`Renumbered ${renumbered.rowCount} subjects.`);

  // 4. Unique per class & section, for subjects that are not in the trash.
  await client.query(`
    CREATE UNIQUE INDEX ${NEW_INDEX}
    ON subjects (class_section_id, display_order)
    WHERE deleted_at IS NULL
  `);

  // 5. Check.
  const sample = (
    await client.query(`
      SELECT c.class_name, sec.name AS section, s.display_order, s.name
      FROM subjects s
      JOIN class_section_relation csr ON csr.id = s.class_section_id
      JOIN classes c ON c.id = csr.class_id
      JOIN section sec ON sec.id = csr.section_id
      WHERE s.deleted_at IS NULL
        AND s.class_section_id = (SELECT class_section_id FROM subjects WHERE deleted_at IS NULL ORDER BY id DESC LIMIT 1)
      ORDER BY s.display_order
    `)
  ).rows;
  console.table(sample);

  const orderChanged = (
    await client.query(`
      SELECT COUNT(*)::int AS n FROM (
        SELECT s.id,
               ROW_NUMBER() OVER (PARTITION BY s.class_section_id ORDER BY s.display_order) AS new_rank,
               ROW_NUMBER() OVER (PARTITION BY s.class_section_id ORDER BY b.old_order NULLS LAST, s.id) AS old_rank
        FROM subjects s
        JOIN (SELECT * FROM jsonb_to_recordset($1::jsonb) AS x(id int, display_order int)) AS b0 ON b0.id = s.id
        CROSS JOIN LATERAL (SELECT b0.display_order AS old_order) b
        WHERE s.deleted_at IS NULL
      ) t WHERE new_rank <> old_rank
    `, [JSON.stringify(before.filter((r) => !r.deleted_at).map((r) => ({ id: r.id, display_order: r.display_order })))])
  ).rows[0].n;
  console.log(`Subjects whose position inside their class changed: ${orderChanged} (expected 0)`);
  if (orderChanged !== 0) throw new Error("Order inside a class changed; rolling back.");

  if (dryRun) {
    await client.query("ROLLBACK");
    console.log("Dry run: rolled back, nothing changed.");
  } else {
    await client.query("COMMIT");
    console.log("Done: committed.");
  }
} catch (error) {
  await client.query("ROLLBACK").catch(() => {});
  console.error("Failed, rolled back:", error.message);
  process.exitCode = 1;
} finally {
  client.release();
  await pool.end();
}
