import schoolbg from "../../assets/images/home-bg.jpg";
import schoolLogo from "../../assets/images/school_logo.png";
import styles from "./home.module.css";
import { useNavigate } from "react-router-dom";
import useBranding from "@/hooks/useBranding";

const Home = () => {
  const navigate = useNavigate()
  const { schoolName, logoUrl, homeBackgroundUrl, loaded } = useBranding();
  // Wait for Settings before showing the built-in photo, so it doesn't flash before a custom one.
  const background = homeBackgroundUrl || (loaded ? schoolbg : undefined);

  const HandleSignIn = (role: string) => {
    if (role == "admin") {
      navigate("/admin/signin")
    }
    if (role == "teacher") {
      navigate("/teacher/signin")
    }
    if (role == "student") {
      navigate("/student-portal/signin")
    }
  }


  return (
    <div
      className={styles.homeContainer}
      style={background ? { backgroundImage: `url("${background}")` } : undefined}
    >
      <div className={styles.overlay}></div>

      <div className={styles.homeContent}>
        <div className={styles.heroCard}>
          <div className={styles.logoBox}>
            {/* Saved logo from Settings; the bundled one until it loads or if none is set. */}
            <img src={logoUrl || schoolLogo} alt={schoolName ? `${schoolName} logo` : "School logo"} />
          </div>

          <p className={styles.welcomeText}>Welcome to</p>

          <h1 aria-busy={!loaded} style={{ minHeight: "1.2em" }}>{schoolName || "\u00a0"}</h1>

          <h2>A clear path for potential</h2>

          <p className={styles.description}>
            Manage school operations, academic records, attendance, routines, notices, and user access from one secure admin panel.
          </p>

          <div className={styles.loginSection}>
            <p className={styles.loginTitle}>Continue to your portal</p>

            <div className={styles.loginButtons}>
              <button className={styles.studentBtn}
                onClick={() => HandleSignIn("student")}
              >
                Login as Student
              </button>

              <button className={styles.teacherBtn}
                onClick={() => HandleSignIn("teacher")}
              >
                Login as Teacher
              </button>

              <button className={styles.adminBtn}
                onClick={() => HandleSignIn("admin")}
              >
                Login as Admin
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default Home;