import { useEffect, useRef, useState } from "react";
import { authApi } from "../services/api";
import type { User } from "../types/auth";
import { AICameraLogo } from "../components/AICameraLogo";
import { MoiBookLogo } from "../components/MoiBookLogo";
import { MoiIcon } from "../components/MoiIcon";
import { MoiThemeSwitcher, useMoiThemeMode } from "../moiTheme";

interface Props {
  onAuthenticated: (user: User) => void;
  variant?: "moi" | "localvision";
}

export function LoginPage({ onAuthenticated, variant = "localvision" }: Props) {
  const isMoi = variant === "moi";
  const [moiTheme, setMoiTheme] = useMoiThemeMode(isMoi);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [remember, setRemember] = useState(true);
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [adminMode, setAdminMode] = useState(false);
  const passwordInput = useRef<HTMLInputElement>(null);

  useEffect(() => { if (adminMode) passwordInput.current?.focus(); }, [adminMode]);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError("");
    setNotice("");
    setLoading(true);
    try {
      const result = await authApi.login(username, password, remember);
      onAuthenticated(result.user);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Unable to sign in");
    } finally {
      setLoading(false);
    }
  };

  const openAdminLogin = () => {
    setAdminMode(true);
    setUsername("admin");
    setPassword("");
    setError("");
    setNotice("Enter the ADMIN_PASSWORD configured on the server.");
  };

  const openGuestMode = async () => {
    setError("");
    setNotice("");
    setLoading(true);
    try {
      const result = await authApi.guest();
      onAuthenticated(result.user);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Guest mode is unavailable");
    } finally {
      setLoading(false);
    }
  };

  return <main className={`login-shell${isMoi ? " moi-login-shell" : ""}`} data-moi-theme={isMoi ? moiTheme : undefined}>
    <span className="login-account-corner" aria-hidden="true"><MoiIcon name="user" /></span>
    <section className="login-visual">
      <div className="login-brand-row">
        {isMoi ? (
          <div className="brand login-brand moi-login-brand">
            <span className="brand-mark"><MoiBookLogo className="moi-login-logo" /></span>
            <span><b>MOI BOOK</b><small>Tamil Nadu ledger</small></span>
          </div>
        ) : (
          <button type="button" className="brand brand-button login-brand" onClick={() => window.location.reload()}>
            <span className="brand-mark" aria-hidden="true"><AICameraLogo /></span>
            <span><b>LOCALVISION AI</b><small>security operations</small></span>
          </button>
        )}
        <span className="login-secure-chip"><MoiIcon name="lock" size={14} /> Secure access</span>
      </div>
      <div className="login-brief">
        <span className="eyebrow">{isMoi ? "Tamil Nadu · Private ledger" : "Private. Local. In control."}</span>
        <h1>{isMoi ? "Your moi & gold ledger, in Tamil." : "Your security node, clearly understood."}</h1>
        <p>{isMoi ? "Voice assistant, notebook photo scan, moi and gold tracking — all in one private workspace." : "Secure access to cameras, recordings, events, and local AI operations."}</p>
        <div className="login-proof">
          {isMoi ? <><span><MoiIcon name="mic" /> Tamil voice</span><span><MoiIcon name="camera" /> Photo scan</span><span><MoiIcon name="gold" /> Moi + gold</span></> : <><span>◉ Local processing</span><span>⌁ Encrypted sessions</span><span>✦ Explainable AI</span></>}
        </div>
      </div>
      <div className="login-visual-footer">{isMoi ? "BALASOFTWARE · TAMIL NADU SPECIAL" : "PRIVATE · LOCAL · SECURE"}</div>
    </section>
    <section className="login-panel">
      <div className="login-panel-top">
        <span className="login-panel-brand">{isMoi ? <MoiBookLogo className="moi-login-panel-logo" /> : <AICameraLogo />}</span>
        <span className="login-panel-label">{isMoi ? "Moi Book account" : "LocalVision account"}</span>
      </div>
      {isMoi && <div className="moi-login-theme-setting">
        <span>Colour theme</span>
        <MoiThemeSwitcher mode={moiTheme} onChange={setMoiTheme} />
      </div>}
      <form onSubmit={submit} className="login-form">
        <span className="eyebrow">{adminMode ? "Administrator access" : "Secure sign in"}</span>
        <h2>{adminMode ? "Admin login" : isMoi ? "Welcome to Moi Book" : "Welcome back"}</h2>
        <p className="login-muted">{adminMode ? "Username admin is filled automatically. Enter the server-configured password." : isMoi ? "Sign in to your private moi and gold ledger." : "Sign in to your LocalVision workspace."}</p>
        <label>Email or username<input autoComplete="username" value={username} onChange={event => setUsername(event.target.value)} required /></label>
        <label>Password<div className="password-field"><input ref={passwordInput} type={showPassword ? "text" : "password"} autoComplete="current-password" value={password} onChange={event => setPassword(event.target.value)} required /><button type="button" onClick={() => setShowPassword(value => !value)} aria-label={showPassword ? "Hide password" : "Show password"}>{showPassword ? "Hide" : "Show"}</button></div></label>
        <div className="login-options">
          <label className="checkbox-label"><input type="checkbox" checked={remember} onChange={event => setRemember(event.target.checked)} /> Remember this device</label>
          <button type="button" className="text-button" onClick={() => setNotice("Password recovery requires a configured administrator or future recovery service.")}>Forgot password?</button>
        </div>
        {error && <div className="form-error" role="alert">{error}</div>}
        {notice && <div className="form-notice" role="status">{notice}</div>}
        <button className="primary login-submit" disabled={loading}>{loading ? "Signing in…" : "Sign in"}</button>
        <div className="login-secondary-actions">
          <button type="button" className="admin-login-button" onClick={openAdminLogin}>{adminMode ? "Admin login selected" : "Admin login"}</button>
          <button type="button" className="admin-login-button" onClick={() => void openGuestMode()} disabled={loading}>Continue as guest</button>
        </div>
        <small className="security-note">Guest mode is viewer-only and available only when enabled by the server. Passwords and tokens are never exposed in the browser.</small>
      </form>
      <a className="login-overview-link" href="/">← {isMoi ? "Project overview" : "Back to overview"}</a>
    </section>
  </main>;
}
