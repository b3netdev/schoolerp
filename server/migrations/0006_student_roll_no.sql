-- Roll numbers: one per student enrolment (student_class_relation), so a
-- student gets a new roll each session. Unique within a class-section among
-- active enrolments. Applied by scripts/migrate-student-roll-no.mjs, which
-- also fills existing enrolments 1, 2, 3… alphabetically within each section.

ALTER TABLE student_class_relation
  ADD COLUMN IF NOT EXISTS roll_no INTEGER NULL
  CONSTRAINT chk_student_class_relation_roll_no CHECK (roll_no BETWEEN 1 AND 9999);

CREATE UNIQUE INDEX IF NOT EXISTS uq_student_class_relation_roll
  ON student_class_relation (class_section_id, roll_no)
  WHERE deleted_at IS NULL AND roll_no IS NOT NULL;

-- Fill missing rolls: after the section's highest roll, alphabetically.
UPDATE student_class_relation scr
SET roll_no = numbered.roll
FROM (
  SELECT r.id,
         COALESCE(mx.max_roll, 0)
           + ROW_NUMBER() OVER (
               PARTITION BY r.class_section_id
               ORDER BY lower(s.first_name), lower(COALESCE(s.last_name, '')), s.student_code, r.id
             ) AS roll
  FROM student_class_relation r
  JOIN students s ON s.id = r.student_id
  LEFT JOIN (
    SELECT class_section_id, MAX(roll_no) AS max_roll
    FROM student_class_relation
    WHERE deleted_at IS NULL
    GROUP BY class_section_id
  ) mx ON mx.class_section_id = r.class_section_id
  WHERE r.deleted_at IS NULL AND r.roll_no IS NULL
) numbered
WHERE scr.id = numbered.id;

-- Undo: DROP INDEX uq_student_class_relation_roll;
--       ALTER TABLE student_class_relation DROP COLUMN roll_no;
