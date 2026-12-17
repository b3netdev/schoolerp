
-- users table

CREATE TABLE users (
     id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name VARCHAR(255),
    email VARCHAR(255),
    password VARCHAR(255),
    role VARCHAR(20),
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_At TIMESTAMP WITHOUT TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_At TIMESTAMP WITHOUT TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    deleted_at TIMESTAMP WITHOUT TIME ZONE
);


-- Settings model
CREATE TABLE settings (
  id SERIAL PRIMARY KEY,
  name VARCHAR(255) NOT NULL,
  setting_group VARCHAR(100) NOT NULL,
  key VARCHAR(100) NOT NULL UNIQUE,
  type VARCHAR(50) NOT NULL,
  value TEXT,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  deleted_at TIMESTAMP NULL
);

-- section
create table section (
   id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
   name VARCHAR(10),
   stream VARCHAR(20),
   display_order INT UNIQUE,
   description TEXT,
    created_At TIMESTAMP WITHOUT TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_At TIMESTAMP WITHOUT TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    deleted_at TIMESTAMP WITHOUT TIME ZONE DEFAULT

)

--class_section relation

CREATE TABLE     (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,

    class_id BIGINT NOT NULL,
    section_id BIGINT NOT NULL,
    teacher_id BIGINT,
    academic_year_id BIGINT NOT NULL,

    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    deleted_at TIMESTAMP NULL,

    CONSTRAINT fk_class_section_relation_class
        FOREIGN KEY (class_id)
        REFERENCES classes(id)
        ON UPDATE CASCADE
        ON DELETE RESTRICT,

    CONSTRAINT fk_class_section_relation_section
        FOREIGN KEY (section_id)
        REFERENCES section(id)
        ON UPDATE CASCADE
        ON DELETE RESTRICT,

    CONSTRAINT fk_class_section_relation_teacher
        FOREIGN KEY (teacher_id)
        REFERENCES teachers(id)
        ON UPDATE CASCADE
        ON DELETE RESTRICT,

    CONSTRAINT fk_class_section_relation_academic_session
        FOREIGN KEY (academic_year_id)
        REFERENCES academic_session(id)
        ON UPDATE CASCADE
        ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS public.academic_session (
    id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name VARCHAR(50) NOT NULL UNIQUE,
    start_date DATE NOT NULL,
    end_date DATE NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'inactive',
    default_session BOOLEAN NOT NULL DEFAULT FALSE,
    description TEXT,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    deleted_at TIMESTAMP NULL,

    CONSTRAINT chk_academic_session_dates
        CHECK (end_date > start_date),

    CONSTRAINT chk_academic_session_status
        CHECK (status IN ('active', 'inactive'))
);

CREATE TABLE public.class_section_relation (
    id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,

    class_id INTEGER NOT NULL,
    section_id INTEGER NOT NULL,
    teacher_id INTEGER,
    academic_year_id INTEGER NOT NULL,

    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    deleted_at TIMESTAMP NULL,

    CONSTRAINT fk_class_section_relation_class
        FOREIGN KEY (class_id)
        REFERENCES public.classes(id)
        ON UPDATE CASCADE
        ON DELETE RESTRICT,

    CONSTRAINT fk_class_section_relation_section
        FOREIGN KEY (section_id)
        REFERENCES public.section(id)
        ON UPDATE CASCADE
        ON DELETE RESTRICT,

    CONSTRAINT fk_class_section_relation_teacher
        FOREIGN KEY (teacher_id)
        REFERENCES public.teachers(id)
        ON UPDATE CASCADE
        ON DELETE RESTRICT,

    CONSTRAINT fk_class_section_relation_academic_session
        FOREIGN KEY (academic_year_id)
        REFERENCES public.academic_session(id)
        ON UPDATE CASCADE
        ON DELETE RESTRICT
);

CREATE UNIQUE INDEX
uq_class_section_academic_session
ON public.class_section_relation (
    class_id,
    section_id,
    academic_year_id
)
WHERE deleted_at IS NULL;

CREATE INDEX idx_class_section_relation_class_id
ON public.class_section_relation(class_id);

CREATE INDEX idx_class_section_relation_section_id
ON public.class_section_relation(section_id);

CREATE INDEX idx_class_section_relation_teacher_id
ON public.class_section_relation(teacher_id);

CREATE INDEX idx_class_section_relation_academic_year_id
ON public.class_section_relation(academic_year_id);





-- academic_year table
create table academic_year (
id SERIAL PRIMARY KEY,
name VARCHAR(10),
status VARCHAR(10),
remarks VARCHAR(20),
created_at TIMESTAMP WITHOUT TIME ZONE DEFAULT CURRENT_TIMESTAMP,
updated_at TIMESTAMP WITHOUT TIME ZONE DEFAULT CURRENT_TIMESTAMP
);



-- teacher table

-- sequence generate function

CREATE SEQUENCE IF NOT EXISTS teacher_employee_code_seq
START WITH 1
INCREMENT BY 1;



CREATE TABLE teachers (
 id SERIAL PRIMARY KEY,
    -- Basic teacher details
    employee_code VARCHAR(50) UNIQUE DEFAULT NULL,
    first_name VARCHAR(100) NOT NULL,
    last_name VARCHAR(100),
    email VARCHAR(255) UNIQUE,
    phone VARCHAR(20),
    password TEXT,
    alternate_phone VARCHAR(20),

    -- Personal details
    gender VARCHAR(20),
    date_of_birth DATE,
    blood_group VARCHAR(10),
    marital_status VARCHAR(30),

    -- Address details
    current_address TEXT,
    permanent_address TEXT,
    city VARCHAR(100),
    state VARCHAR(100),
    country VARCHAR(100),
    pincode VARCHAR(20),

    -- Professional details
    qualification VARCHAR(255),
    specialization VARCHAR(255),
    experience_years INTEGER DEFAULT 0,
    joining_date DATE,
    employment_type VARCHAR(50), -- Full Time, Part Time, Contract
    status VARCHAR(20) DEFAULT 'active', -- active, inactive, resigned

    -- Salary / HR details
    basic_salary NUMERIC(12,2),
    bank_name VARCHAR(150),
    bank_account_number VARCHAR(100),
    ifsc_code VARCHAR(50),
    pan_number VARCHAR(50),

    -- Emergency contact
    emergency_contact_name VARCHAR(150),
    emergency_contact_phone VARCHAR(20),
    emergency_contact_relation VARCHAR(50),

    -- Profile
    profile_image TEXT,
    remarks TEXT,

    -- Timestamps
    created_at TIMESTAMP WITHOUT TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITHOUT TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    deleted_at TIMESTAMP WITHOUT TIME ZONE
);



-- stream_table
CREATE TABLE stream (
  id SERIAL PRIMARY KEY,
  name VARCHAR(100) NOT NULL,
  status VARCHAR(20) DEFAULT 'active',
  created_at TIMESTAMP WITHOUT TIME ZONE DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP WITHOUT TIME ZONE DEFAULT CURRENT_TIMESTAMP
);


--create session table

CREATE TABLE academic_session (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,

    name VARCHAR(50) NOT NULL,
    start_date DATE NOT NULL,
    end_date DATE NOT NULL,
    default_session BOOLEAN NOT NULL DEFAULT FALSE,

    status VARCHAR(20) NOT NULL DEFAULT 'inactive'
        CHECK (status IN ('active', 'inactive')),

    description TEXT,

    created_at TIMESTAMP WITHOUT TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITHOUT TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    deleted_at TIMESTAMP WITHOUT TIME ZONE,

    CONSTRAINT valid_academic_session_date_range
        CHECK (end_date > start_date)
);

CREATE UNIQUE INDEX unique_active_academic_session
ON academic_session (status)
WHERE status = 'active'
AND deleted_at IS NULL;





--Subjects table

CREATE TABLE subjects (
    id SERIAL PRIMARY KEY,

    class_section_id INT NOT NULL,
    -- Position inside its class & section (1, 2, 3...); unique per class & section, see index below.
    display_order INT,
    subject_type_id INTEGER REFERENCES subject_type(id),

    name VARCHAR(100) NOT NULL,
    description TEXT DEFAULT NULL,

    created_at TIMESTAMP WITHOUT TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITHOUT TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    deleted_at TIMESTAMP WITHOUT TIME ZONE DEFAULT NULL,

    CONSTRAINT fk_subjects_class_section
        FOREIGN KEY (class_section_id)
        REFERENCES class_section_relation(id)
        ON DELETE RESTRICT
        ON UPDATE CASCADE
);

-- Index for faster filtering/joining by class_section_id
CREATE INDEX idx_subjects_class_section_id
ON subjects(class_section_id);

-- Display order is unique per class & section, ignoring subjects in the trash.
CREATE UNIQUE INDEX uq_subjects_class_section_display_order
ON subjects(class_section_id, display_order)
WHERE deleted_at IS NULL;
CREATE OR REPLACE FUNCTION update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = CURRENT_TIMESTAMP;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;


CREATE TRIGGER trg_subjects_updated_at
BEFORE UPDATE ON subjects
FOR EACH ROW
EXECUTE FUNCTION update_updated_at_column();



--student_attendence table
CREATE TABLE student_attendence (
    id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,

    student_id INTEGER NOT NULL,
	academic_year_id INTEGER NOT NULL,
    subject_id INTEGER,

    admin_id INTEGER NULL,
    teacher_id INTEGER NULL,

    class_section_id INTEGER NOT NULL,

    attendance_date DATE NOT NULL DEFAULT CURRENT_DATE,

    attended VARCHAR(20)
        DEFAULT null
        CHECK (attended IN ('present', 'absent')),

    created_at TIMESTAMP WITHOUT TIME ZONE
        NOT NULL
        DEFAULT CURRENT_TIMESTAMP,

    updated_at TIMESTAMP WITHOUT TIME ZONE
        NOT NULL
        DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT fk_student_attendance_student
        FOREIGN KEY (student_id)
        REFERENCES students(id)
        ON DELETE RESTRICT,

    CONSTRAINT fk_student_attendance_class_section
        FOREIGN KEY (class_section_id)
        REFERENCES class_section_relation(id)
        ON DELETE RESTRICT,

    CONSTRAINT fk_student_attendance_admin
        FOREIGN KEY (admin_id)
        REFERENCES users(id)
        ON DELETE RESTRICT,

    CONSTRAINT fk_student_attendance_teacher
        FOREIGN KEY (teacher_id)
        REFERENCES teachers(id)
        ON DELETE RESTRICT,

	CONSTRAINT fk_academic_session_id
		FOREIGN KEY (academic_year_id)
		REFERENCES academic_session(id)
		ON DELETE RESTRICT,
    CONSTRAINT fk_student_attendance_subject
FOREIGN KEY (subject_id)
REFERENCES public.subject(id)
CONSTRAINT uq_student_attendance
UNIQUE (
    student_id,
    academic_year_id,
    class_section_id,
    attendance_date
),

    CONSTRAINT chk_attendance_actor
        CHECK (
            (
                admin_id IS NOT NULL
                AND teacher_id IS NULL
            )
            OR
            (
                admin_id IS NULL
                AND teacher_id IS NOT NULL
            )
        )
);



CREATE UNIQUE INDEX uq_student_attendence_daily
ON public.student_attendence (
    student_id,
    academic_year_id,
    class_section_id,
    attendance_date
);



--Exam
CREATE TABLE exam (
    id SERIAL PRIMARY KEY,

    name VARCHAR(150) NOT NULL,
    exam_type VARCHAR(20) CHECK(exam_type in ('term1','term2','annual')),
    subject_id INTEGER NOT NULL,
    mark_type VARCHAR(20),
    full_mark VARCHAR(10),
    grades VARCHAR(70),
    pass_mark VARCHAR(20),
   

    academic_year_id INTEGER NOT NULL,

    start_date DATE NOT NULL,
    end_date DATE NOT NULL,

    status VARCHAR(20) NOT NULL DEFAULT 'draft',
    description TEXT NULL,

    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    deleted_at TIMESTAMP NULL,

    CONSTRAINT fk_exam_academic_session
        FOREIGN KEY (academic_year_id)
        REFERENCES public.academic_session(id)
        ON UPDATE CASCADE
        ON DELETE RESTRICT,

         CONSTRAINT fk_exam_subject
        FOREIGN KEY (subject_id)
        REFERENCES public.subject(id)   
        ON DELETE RESTRICT,

    CONSTRAINT chk_exam_dates
        CHECK (end_date >= start_date),

    CONSTRAINT chk_exam_status
        CHECK (
            status IN (
                'draft',
                'published',
                'completed',
                'cancelled'
            )
        ),

    CONSTRAINT chk_exam_mark_type
        CHECK (mark_type IN ('number', 'letter')),

    CONSTRAINT chk_exam_mark_fields
        CHECK (
            (mark_type = 'number' AND full_mark IS NOT NULL AND pass_mark IS NOT NULL AND grades IS NULL)
            OR
            (mark_type = 'letter' AND grades IS NOT NULL AND full_mark IS NULL AND pass_mark IS NULL)
        ),

    CONSTRAINT chk_exam_pass_mark_le_full_mark
        CHECK (
            mark_type = 'letter'
            OR
            pass_mark::numeric <= full_mark::numeric
        )
);



--class_routine
CREATE TABLE public.class_routine (
    id SERIAL PRIMARY KEY,

    academic_year_id INTEGER NOT NULL,
    class_id INTEGER NOT NULL,
    section_id INTEGER NOT NULL,
    subject_id INTEGER NOT NULL,
    teacher_id INTEGER NULL,

    day_of_week SMALLINT NOT NULL,
    start_time TIME NOT NULL,
    end_time TIME NOT NULL,

    room_number VARCHAR(50) NULL,
    remarks TEXT NULL,

    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    deleted_at TIMESTAMP NULL,

    CONSTRAINT fk_class_routine_academic_year
        FOREIGN KEY (academic_year_id)
        REFERENCES public.academic_session(id)
        ON UPDATE CASCADE
        ON DELETE RESTRICT,

    CONSTRAINT fk_class_routine_class
        FOREIGN KEY (class_id)
        REFERENCES public.classes(id)
        ON UPDATE CASCADE
        ON DELETE RESTRICT,

    CONSTRAINT fk_class_routine_section
        FOREIGN KEY (section_id)
        REFERENCES public.section(id)
        ON UPDATE CASCADE
        ON DELETE RESTRICT,

    CONSTRAINT fk_class_routine_subject
        FOREIGN KEY (subject_id)
        REFERENCES public.subjects(id)
        ON UPDATE CASCADE
        ON DELETE RESTRICT,

    CONSTRAINT fk_class_routine_teacher
        FOREIGN KEY (teacher_id)
        REFERENCES public.teachers(id)
        ON UPDATE CASCADE
        ON DELETE SET NULL,

    CONSTRAINT chk_class_routine_day
        CHECK (day_of_week BETWEEN 1 AND 6),

    CONSTRAINT chk_class_routine_time
        CHECK (end_time > start_time)
);


--trigger function to check same teacher exists in same day , same time in another place

CREATE OR REPLACE FUNCTION public.check_teacher_routine_conflict()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
    conflicting_routine RECORD;
BEGIN
    IF NEW.teacher_id IS NULL OR NEW.deleted_at IS NOT NULL THEN
        RETURN NEW;
    END IF;

    PERFORM pg_advisory_xact_lock(
        hashtext(
            'teacher-' ||
            NEW.academic_year_id || '-' ||
            NEW.teacher_id || '-' ||
            NEW.day_of_week
        )
    );

    SELECT
        CONCAT_WS(
            ' ',
            t.first_name,
            t.last_name
        ) AS teacher_name,

        c.class_name,

        s.name AS section_name,

        TO_CHAR(
            cr.start_time,
            'FMHH12:MI AM'
        ) AS start_time,

        TO_CHAR(
            cr.end_time,
            'FMHH12:MI AM'
        ) AS end_time

    INTO conflicting_routine

    FROM public.class_routine cr

    INNER JOIN public.teachers t
        ON t.id = cr.teacher_id

    INNER JOIN public.classes c
        ON c.id = cr.class_id

    INNER JOIN public.section s
        ON s.id = cr.section_id

    WHERE cr.academic_year_id = NEW.academic_year_id
      AND cr.teacher_id = NEW.teacher_id
      AND cr.day_of_week = NEW.day_of_week
      AND cr.deleted_at IS NULL

      /* Ignore the current row during update. */
      AND cr.id <> COALESCE(NEW.id, 0)

      /* Checks whether times overlap. */
      AND cr.start_time < NEW.end_time
      AND cr.end_time > NEW.start_time

    LIMIT 1;

    IF FOUND THEN
        RAISE EXCEPTION
            'Teacher % is already present in % - Section % between % and %.',
            conflicting_routine.teacher_name,
            conflicting_routine.class_name,
            conflicting_routine.section_name,
            conflicting_routine.start_time,
            conflicting_routine.end_time
            USING ERRCODE = '23505';
    END IF;

    RETURN NEW;
END;
$$;


--trigger to add the function

CREATE TRIGGER trigger_check_teacher_routine_conflict
BEFORE INSERT OR UPDATE OF
    academic_year_id,
    teacher_id,
    day_of_week,
    start_time,
    end_time,
    deleted_at
ON public.class_routine
FOR EACH ROW
EXECUTE FUNCTION public.check_teacher_routine_conflict();



-- notice table

CREATE TABLE  public.notice(
id serial primary key,
 notice_for JSONB NOT NULL,
posted_by INTEGER NOT NULL,
title VARCHAR(100) NOT NULL,
description TEXT NOT NULL,
academic_year_id INTEGER NOT NULL,
class_id JSONB NOT NULL,
created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
deleted_at TIMESTAMP NULL,

		CONSTRAINT fk_notice_academic_year
        FOREIGN KEY (academic_year_id)
        REFERENCES academic_session(id)
        ON UPDATE CASCADE
        ON DELETE RESTRICT,

	    CONSTRAINT fk_routine_class
        FOREIGN KEY (class_id)
        REFERENCES classes(id)
        ON UPDATE CASCADE
        ON DELETE RESTRICT,

		CONSTRAINT fk_class_routine_section
        FOREIGN KEY (section_id)
        REFERENCES public.section(id)
        ON UPDATE CASCADE
        ON DELETE RESTRICT,

		CONSTRAINT fk_class_routine_posted_by
		FOREIGN KEY (posted_by)
		REFERENCES public.users(id)
		ON UPDATE CASCADE
        ON DELETE RESTRICT
);



CREATE TABLE public.marks_entry (
    id SERIAL PRIMARY KEY,

    -- Assignment confirms the teacher, exam, subject, and academic year.
    exam_assign_id INTEGER NOT NULL,

    -- Kept for fast filtering and reports.
    exam_id INTEGER NOT NULL,
    student_id INTEGER NOT NULL,
    subject_id INTEGER NOT NULL,
    academic_year_id INTEGER NOT NULL,

    -- Only one of these fields will contain a value.
    entered_by_user_id INTEGER NULL,
    entered_by_teacher_id INTEGER NULL,
    entered_role VARCHAR(20) NOT NULL,

    mark_obtained NUMERIC(6,2) NULL,
    attendance_status VARCHAR(20) NOT NULL DEFAULT 'present',
    remarks VARCHAR(500) NULL,

    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    deleted_at TIMESTAMP NULL,

    CONSTRAINT chk_marks_entry_role
    CHECK (entered_role IN ('admin', 'teacher')),

    CONSTRAINT chk_marks_entry_attendance_status
    CHECK (attendance_status IN ('present', 'absent')),

    CONSTRAINT chk_marks_entry_mark
    CHECK (mark_obtained IS NULL OR mark_obtained >= 0),

    -- Present student must have a mark.
    -- Absent student must not have a mark.
    CONSTRAINT chk_marks_entry_present_absent
    CHECK (
        (attendance_status = 'present' AND mark_obtained IS NOT NULL)
        OR
        (attendance_status = 'absent' AND mark_obtained IS NULL)
    ),

    -- Admin saves marks using users table.
    -- Teacher saves marks using teachers table.
    CONSTRAINT chk_marks_entry_entered_by
    CHECK (
        (
            entered_role = 'admin'
            AND entered_by_user_id IS NOT NULL
            AND entered_by_teacher_id IS NULL
        )
        OR
        (
            entered_role = 'teacher'
            AND entered_by_teacher_id IS NOT NULL
            AND entered_by_user_id IS NULL
        )
    ),

    CONSTRAINT fk_marks_entry_exam_assign
    FOREIGN KEY (exam_assign_id)
    REFERENCES public.exam_assign(id)
    ON UPDATE CASCADE
    ON DELETE RESTRICT,

    CONSTRAINT fk_marks_entry_exam
    FOREIGN KEY (exam_id)
    REFERENCES public.exam(id)
    ON UPDATE CASCADE
    ON DELETE RESTRICT,

    CONSTRAINT fk_marks_entry_student
    FOREIGN KEY (student_id)
    REFERENCES public.students(id)
    ON UPDATE CASCADE
    ON DELETE RESTRICT,

    CONSTRAINT fk_marks_entry_subject
    FOREIGN KEY (subject_id)
    REFERENCES public.subjects(id)
    ON UPDATE CASCADE
    ON DELETE RESTRICT,

    CONSTRAINT fk_marks_entry_academic_year
    FOREIGN KEY (academic_year_id)
    REFERENCES public.academic_session(id)
    ON UPDATE CASCADE
    ON DELETE RESTRICT,

    CONSTRAINT fk_marks_entry_entered_by_user
    FOREIGN KEY (entered_by_user_id)
    REFERENCES public.users(id)
    ON UPDATE CASCADE
    ON DELETE RESTRICT,

    CONSTRAINT fk_marks_entry_entered_by_teacher
    FOREIGN KEY (entered_by_teacher_id)
    REFERENCES public.teachers(id)
    ON UPDATE CASCADE
    ON DELETE RESTRICT
);

-- One mark per student per exam and subject (marks in the trash don't count).
CREATE UNIQUE INDEX uq_marks_entry_student_exam_subject
ON public.marks_entry (student_id, exam_id, subject_id)
WHERE deleted_at IS NULL;

-- The marks sheet loads by assignment.
CREATE INDEX idx_marks_entry_exam_assign
ON public.marks_entry (exam_assign_id);



CREATE TABLE public.student_marksheets (
  id SERIAL PRIMARY KEY,

  student_id INTEGER NOT NULL
    REFERENCES public.students(id),

  exam_id INTEGER NOT NULL
    REFERENCES public.exam(id),

  academic_year_id INTEGER NOT NULL
    REFERENCES public.academic_session(id),

  class_section_id INTEGER NOT NULL
    REFERENCES public.class_section_relation(id),

  total_marks NUMERIC(10,2) NOT NULL DEFAULT 0,
  obtained_marks NUMERIC(10,2) NOT NULL DEFAULT 0,
  percentage NUMERIC(5,2) NOT NULL DEFAULT 0,

  grade VARCHAR(10),
  result_status VARCHAR(20) NOT NULL
    CHECK (result_status IN ('pass', 'fail', 'pending')),

  remarks TEXT,

  generated_by INTEGER
    REFERENCES public.users(id),

  generated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,

  UNIQUE (
    student_id,
    exam_id,
    academic_year_id,
    class_section_id
  )
);


create table grade(
id SERIAL PRIMARY KEY,
grade VARCHAR(10) NOT NULL,
range_from INTEGER ,
class_id INTEGER
  REFERENCES public.classes(id),
range_to INTEGER,
remarks TEXT,
description TEXT,
created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
deleted_at TIMESTAMP NULL
);

create table subject_type(
id SERIAL PRIMARY KEY,
title VARCHAR(100),
created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
deleted_at TIMESTAMP NULL
);
