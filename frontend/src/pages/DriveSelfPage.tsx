import { useState } from "react";

export function DriveSelfPage() {
  const [copied, setCopied] = useState(false);

  const openDriveSelf = () => {
    window.open("https://balasoftware.in/driveself/", "_blank");
  };

  const copyCredentials = () => {
    navigator.clipboard.writeText("admin@balasoftware.com\nadmin1234");
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <>
      <div className="page-heading">
        <div>
          <span className="eyebrow">Service / separate account</span>
          <h1>DriveSelf</h1>
          <p>
            Grand Animated Photo &amp; Video Cloud Drive — a separate service at{" "}
            <code>balasoftware.in/driveself/</code>
          </p>
        </div>
      </div>
      <section className="panel">
        <div className="section-title">
          <h2>Launch DriveSelf</h2>
          <span>Opens in a new tab · separate login</span>
        </div>
        <div className="drive-self-brand" style={{ display: "flex", alignItems: "center", gap: "12px", padding: "16px", border: "1px solid var(--line)", borderRadius: "8px", background: "var(--panel2)" }}>
          <span style={{ fontSize: "32px" }}>💾</span>
          <div>
            <div style={{ fontWeight: "800", color: "var(--text)" }}>DriveSelf Cloud Drive</div>
            <div style={{ color: "var(--muted)", fontSize: "12px", fontFamily: "'DM Mono',monospace" }}>balasoftware.in/driveself/ · port 3046 · subpath /driveself</div>
          </div>
        </div>
        <div className="drive-self-actions" style={{ display: "flex", gap: "10px", flexWrap: "wrap", marginTop: "10px" }}>
          <button onClick={openDriveSelf} className="primary" style={{ padding: "12px 20px", fontWeight: "800", display: "inline-flex", alignItems: "center", gap: "8px" }}>
            Open DriveSelf<span style={{ fontSize: "18px" }}>↗</span>
          </button>
          <button onClick={copyCredentials} className="primary" style={{ padding: "12px 16px", fontWeight: "800", opacity: copied ? 0.7 : 1 }}>
            {copied ? "Copied!" : "Copy login credentials"}
          </button>
        </div>
        <div className="drive-self-credentials" style={{ marginTop: "10px", padding: "12px", border: "1px solid var(--line)", borderRadius: "6px", background: "#0c1518", fontFamily: "'DM Mono',monospace", fontSize: "12px", color: "var(--muted)", display: "flex", flexDirection: "column", gap: "4px" }}>
          <div><b style={{ color: "var(--text)" }}>Email:</b> admin@balasoftware.com</div>
          <div><b style={{ color: "var(--text)" }}>Password:</b> admin1234</div>
          <div style={{ color: "var(--muted)", fontSize: "11px", marginTop: "6px" }}>Default admin · change password on first login · separate from LocalVision account</div>
        </div>
      </section>
      <section className="panel" style={{ marginTop: "14px" }}>
        <div className="section-title">
          <h2>About DriveSelf</h2>
          <span>Cinema photo &amp; video cloud</span>
        </div>
        <div style={{ padding: "16px 0", color: "var(--muted)", fontSize: "13px", lineHeight: "1.7" }}>
          DriveSelf is a separate photo and video cloud drive with scroll auto-play, featured cinema reels, upload studio, albums, and encrypted cloud-storage sync (S3, Bunny, Supabase, Cloudinary, Dropbox, Google Drive). It runs on its own service and has its own login — it is not part of your LocalVision camera system.
        </div>
        <div style={{ marginTop: "12px", padding: "12px", border: "1px solid var(--line)", borderRadius: "6px", background: "#0c1518" }}>
          <div style={{ color: "var(--muted)", fontSize: "11px", fontFamily: "'DM Mono',monospace", marginBottom: "6px" }}>Security note</div>
          <div style={{ color: "var(--text)", fontSize: "13px" }}>Authentication is disabled by default in the demo. Set a strong password and enable <code style={{ color: "var(--teal)" }}>requireLogin</code> before exposing DriveSelf publicly.</div>
        </div>
      </section>
    </>
  );
}
