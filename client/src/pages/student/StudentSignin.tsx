import { FormEvent, useState } from "react";
import { Input } from "@/components/ui/input";
import { useNavigate } from "react-router-dom";
import useBranding from "@/hooks/useBranding";
import styles from "../admin/AdminSignin.module.css";
import useStudentAuth from "@/hooks/useStudentAuth";

const StudentSignin = () => {
  const [studentCode, setStudentCode] = useState("");
  const [password, setPassword] = useState("");
  const navigate = useNavigate();
  const { studentLogin, loading } = useStudentAuth();

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();

    const data = await studentLogin({ student_code: studentCode, password });

    if (data) {
      navigate("/student-portal/dashboard");
    }
  };

  const { schoolName, logoUrl, loaded } = useBranding();

  return (
    <section className={styles.signinPage}>
      <div className={styles.overlay}></div>

      <div className={styles.signinWrapper}>
        <div className={styles.leftContent}>
          {logoUrl && (
            <img src={logoUrl} alt="" className={styles.schoolLogo} />
          )}
          <span className={styles.badge}>Student Portal</span>

          <h1>
            Welcome Back to <br />
            <span className={styles.schoolName} aria-busy={!loaded}>
              {schoolName || "\u00a0"}
            </span>
          </h1>

          <p>
            Sign in with your student code and password to view your classes,
            attendance, and results.
          </p>
        </div>

        <div className={styles.formCard}>
          <div className={styles.formHeader}>
            <h2>Student Sign In</h2>
            <p>Enter your student code and password.</p>
          </div>

          <form onSubmit={handleSubmit} className={styles.form}>
            <div className={styles.formGroup}>
              <label htmlFor="student_code">Student Code</label>

              <Input
                id="student_code"
                type="text"
                placeholder="e.g. STU000123"
                value={studentCode}
                onChange={(e) => setStudentCode(e.target.value.toUpperCase())}
                required
                className={styles.inputField}
              />
            </div>

            <div className={styles.formGroup}>
              <label htmlFor="password">Password</label>

              <Input
                id="password"
                type="password"
                placeholder="Enter your password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                className={styles.inputField}
              />
            </div>

            <button type="submit" className={styles.signinBtn} disabled={loading}>
              {loading ? "Signing in..." : "Sign In"}
            </button>
          </form>
        </div>
      </div>
    </section>
  );
};

export default StudentSignin;
