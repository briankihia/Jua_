import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api } from "@/lib/api";
import { useSession } from "@/session";
import { Button } from "@/components/Button";
import { Field, Input, PasswordInput, Select, Checkbox } from "@/components/Field";
import { ErrorBox, OkBox } from "@/components/States";
import "./auth.css";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i;

type Mode = "login" | "signup";
type Touched = { email: boolean; password: boolean; name: boolean };

export default function AuthScreen({ mode }: { mode: Mode }) {
  const navigate = useNavigate();
  const { signIn } = useSession();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [companies, setCompanies] = useState<{ id: number; name: string }[]>([]);
  const [companyId, setCompanyId] = useState<number | "">("");
  const [remember, setRemember] = useState(true);

  const [touched, setTouched] = useState<Touched>({ email: false, password: false, name: false });
  const [formErr, setFormErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [shake, setShake] = useState(false);

  /**
   * Pending approval is a success path, not an error. The API delivers it
   * through the rejected promise with a "SUCCESS_PENDING_APPROVAL:" prefix,
   * so it is unwrapped here and given its own state rather than being
   * rendered as a failure.
   */
  const [pending, setPending] = useState("");
  const [created, setCreated] = useState(false);

  const isSignup = mode === "signup";

  useEffect(() => {
    if (!isSignup) return;
    api
      .getCompanies()
      .then((list: { id: number; name: string }[]) => {
        setCompanies(list);
        if (list.length > 0) setCompanyId(list[0].id);
      })
      .catch(() => setFormErr("We couldn't load the company list. Reload the page to try again."));
  }, [isSignup]);

  // Validate on blur; re-validate on input once a field has already failed (§8).
  const emailErr = touched.email && !EMAIL_RE.test(email.trim())
    ? email.trim() === "" ? "Enter your work email." : "That doesn't look like a valid email address."
    : null;
  const passErr = touched.password && password.length < 8
    ? password === "" ? "Enter your password." : "Password must be at least 8 characters."
    : null;
  const nameErr = isSignup && touched.name && name.trim() === "" ? "Enter your name." : null;

  function fail(message: string) {
    setFormErr(message);
    setShake(false);
    requestAnimationFrame(() => setShake(true));
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setFormErr("");
    setTouched({ email: true, password: true, name: true });

    const ok =
      EMAIL_RE.test(email.trim()) && password.length >= 8 && (!isSignup || name.trim() !== "");
    if (!ok) {
      fail("Check the fields marked below, then try again.");
      return;
    }
    if (isSignup && !companyId) {
      fail("Choose the company you're joining.");
      return;
    }

    setBusy(true);
    try {
      if (!isSignup) {
        const res = await api.login(email.trim(), password);
        await signIn(res.token);
        navigate("/ask", { replace: true });
      } else {
        await api.signup({
          name: name.trim(),
          email: email.trim(),
          password,
          workspace_id: Number(companyId),
        });
        setCreated(true);
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : "Something failed on our side.";
      if (message.includes("SUCCESS_PENDING_APPROVAL:")) {
        setPending(message.replace("SUCCESS_PENDING_APPROVAL:", "").trim());
      } else {
        fail(message);
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth">
      <aside className="auth-aside">
        <div className="auth-web" />
        <svg className="auth-thread" viewBox="0 0 600 800" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
          <path d="M80,120 C240,160 200,300 340,330 C480,360 420,520 300,560 C200,594 160,690 260,730" />
          <circle cx="80" cy="120" r="3.5" />
          <circle cx="340" cy="330" r="3.5" />
          <circle cx="300" cy="560" r="3.5" />
          <circle cx="260" cy="730" r="3.5" />
        </svg>

        <div className="aside-in aside-mark">
          Jua<sup>001</sup>
        </div>
        <p className="aside-quote aside-in">
          Knowing is <em>being able to check.</em>
        </p>
        <div className="aside-foot">
          <span className="mono">Kiswahili · to know</span>
          <span className="mono">Your cloud · your tenancy</span>
        </div>
      </aside>

      <main className="auth-main">
        <div className="auth-form">
          <div className="auth-mark serif">Jua</div>

          {pending ? (
            <>
              <h1>Almost there.</h1>
              <p className="sub">Your account exists. It just needs a person to let you in.</p>
              <OkBox>{pending}</OkBox>
              <div className="auth-switch">
                Once an admin approves you, <Link to="/login">sign in here</Link>.
              </div>
            </>
          ) : created ? (
            <>
              <h1>Account created.</h1>
              <p className="sub">Sign in with the details you just chose.</p>
              <Link className="btn btn-block" to="/login">
                Go to sign in
              </Link>
            </>
          ) : (
            <>
              <h1>{isSignup ? "Create your account" : "Sign in"}</h1>
              <p className="sub">
                {isSignup
                  ? "Join a workspace that already runs in its own cloud."
                  : "Your workspace runs in your own cloud. We never see what's in it."}
              </p>

              {formErr && (
                <div style={{ marginBottom: "1.2rem" }}>
                  <ErrorBox>{formErr}</ErrorBox>
                </div>
              )}

              <form onSubmit={submit} noValidate className={shake ? "shake" : undefined}>
                {isSignup && (
                  <>
                    <Field label="Your name" error={nameErr} valid={touched.name && name.trim() !== ""}>
                      {(id) => (
                        <Input
                          id={id}
                          value={name}
                          autoComplete="name"
                          placeholder="Jane Doe"
                          onChange={(e) => setName(e.target.value)}
                          onBlur={() => setTouched((t) => ({ ...t, name: true }))}
                        />
                      )}
                    </Field>

                    <Field label="Company">
                      {(id) => (
                        <Select
                          id={id}
                          value={companyId}
                          onChange={(e) => setCompanyId(Number(e.target.value))}
                        >
                          <option value="" disabled>
                            Select your company
                          </option>
                          {companies.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.name}
                            </option>
                          ))}
                        </Select>
                      )}
                    </Field>
                  </>
                )}

                <Field label="Work email" error={emailErr} valid={EMAIL_RE.test(email.trim())}>
                  {(id) => (
                    <Input
                      id={id}
                      type="email"
                      inputMode="email"
                      autoComplete="email"
                      placeholder="you@company.com"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      onBlur={() => setTouched((t) => ({ ...t, email: true }))}
                    />
                  )}
                </Field>

                <Field label="Password" error={passErr} valid={password.length >= 8}>
                  {(id) => (
                    <PasswordInput
                      id={id}
                      autoComplete={isSignup ? "new-password" : "current-password"}
                      placeholder="At least 8 characters"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      onBlur={() => setTouched((t) => ({ ...t, password: true }))}
                    />
                  )}
                </Field>

                {!isSignup && (
                  <div className="row-between" style={{ margin: "1.3rem 0 1.5rem" }}>
                    <Checkbox checked={remember} onChange={setRemember} label="Keep me signed in" />
                  </div>
                )}

                <Button type="submit" block loading={busy} loadingLabel={isSignup ? "Creating" : "Signing in"}>
                  {isSignup ? "Create account" : "Sign in"}
                </Button>
              </form>

              <div className="auth-switch">
                {isSignup ? (
                  <>
                    Already have an account? <Link to="/login">Sign in</Link>.
                  </>
                ) : (
                  <>
                    No account yet? <Link to="/signup">Create one</Link>.
                  </>
                )}
              </div>
            </>
          )}
        </div>
      </main>
    </div>
  );
}
