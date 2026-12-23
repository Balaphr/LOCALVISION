import { useEffect, useRef, useState } from "react";
import { LoginPage } from "./LoginPage";
import type { User } from "../types/auth";
import { AICameraLogo } from "../components/AICameraLogo";

interface Props { onAuthenticated: (user: User) => void; }

type HeadingLine = { text: string; accent?: boolean };

const marqueeItems = ["Private · Local · Secure", "Encrypted Sessions", "Explainable AI", "Local Processing", "Zero Cloud Dependence"];
const tickerItems = ["ZERO CLOUD DEPENDENCE", "REAL-TIME LOCAL AI", "ENCRYPTED BY DESIGN", "AUDIT-READY DETECTIONS", "PRIVATE BY DEFAULT"];
const features = [
  { title: "Local AI Processing", description: "Run inference directly on your hardware. No data leaves your network.", icon: "⬢" },
  { title: "Real-Time Alerts", description: "Get instant notifications when motion, people, or vehicles are detected.", icon: "⚡" },
  { title: "Encrypted Storage", description: "All recordings and session data are encrypted at rest and in transit.", icon: "🔒" },
  { title: "Explainable AI", description: "Every detection comes with confidence scores and reasoning you can audit.", icon: "🔍" }
];
const overviewPoints = ["Unified live view, recordings, and event review", "Camera health and storage signals in one place", "Role-based access with encrypted sessions"];
const stats = [
  { value: "0ms", label: "Cloud round-trip required" },
  { value: "100%", label: "Data stays on your network" },
  { value: "24/7", label: "Local monitoring readiness" }
];

function AnimatedHeading({ lines, className = "" }: { lines: HeadingLine[]; className?: string }) {
  let wordIndex = 0;
  return (
    <span className={className}>
      {lines.map(line => (
        <span className={`heading-line${line.accent ? " heading-accent" : ""}`} key={line.text}>
          {line.text.split(" ").map(word => {
            const delay = wordIndex++ * 65;
            return <span className="heading-word" key={`${line.text}-${delay}`} style={{ animationDelay: `${delay}ms` }}>{word}</span>;
          })}
        </span>
      ))}
    </span>
  );
}

export function LandingPage({ onAuthenticated }: Props) {
  const [showLogin, setShowLogin] = useState(false);
  const rootRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (showLogin) return;
    const nodes = rootRef.current?.querySelectorAll<HTMLElement>("[data-reveal]");
    if (!nodes?.length) return;
    if (typeof IntersectionObserver === "undefined") {
      nodes.forEach(node => node.classList.add("is-visible"));
      return;
    }
    const observer = new IntersectionObserver(entries => {
      entries.forEach(entry => {
        if (entry.isIntersecting) {
          entry.target.classList.add("is-visible");
          observer.unobserve(entry.target);
        }
      });
    }, { threshold: 0.12, rootMargin: "0px 0px -40px 0px" });
    nodes.forEach(node => observer.observe(node));
    return () => observer.disconnect();
  }, [showLogin]);

  if (showLogin) return <LoginPage onAuthenticated={onAuthenticated} />;

  const openLogin = () => setShowLogin(true);
  const scrollToFeatures = () => document.getElementById("features")?.scrollIntoView({ behavior: "smooth", block: "start" });

  return (
    <main className="landing-shell" ref={rootRef}>
      <nav className="landing-nav">
        <div className="landing-brand">
          <span className="brand-mark landing-logo" aria-hidden="true"><AICameraLogo /></span>
          <span><b>LOCALVISION AI</b></span>
        </div>
        <div className="landing-nav-actions">
          <span className="landing-status"><i /> EDGE NODE ONLINE</span>
          <button className="landing-signin" onClick={openLogin}>
            <span>Open LocalVision</span><span className="signin-arrow">→</span>
          </button>
        </div>
      </nav>

      <section className="workspace-gateway" aria-labelledby="workspace-gateway-title">
        <div className="gateway-ambient gateway-ambient-one" aria-hidden="true" />
        <div className="gateway-ambient gateway-ambient-two" aria-hidden="true" />
        <div className="workspace-gateway-inner">
          <div className="gateway-heading">
            <span className="gateway-kicker"><i /> BALA SOFTWARE · DIGITAL WORKSPACES</span>
            <h1 id="workspace-gateway-title">Choose your <span>workspace.</span></h1>
            <p>Four distinct experiences. One simple place to begin.</p>
          </div>

          <div className="workspace-card-grid">
            <button className="workspace-card workspace-card-local" onClick={openLogin} aria-label="Open LocalVision sign-in">
              <span className="workspace-card-head">
                <span className="workspace-card-tag">01 <i /> SECURITY &amp; AI</span>
                <span className="workspace-card-status"><i /> LOCAL NODE</span>
              </span>
              <span className="workspace-art workspace-art-local" aria-hidden="true">
                <span className="workspace-art-orbit orbit-a" />
                <span className="workspace-art-orbit orbit-b" />
                <span className="workspace-art-core"><AICameraLogo /></span>
                <span className="workspace-art-signal signal-a" />
                <span className="workspace-art-signal signal-b" />
              </span>
              <span className="workspace-card-copy">
                <span className="workspace-card-title">LOCAL<span>VISION</span><b>AI</b></span>
                <span className="workspace-card-description">Private video security, live cameras, and explainable local AI.</span>
              </span>
              <span className="workspace-card-foot">
                <span className="workspace-card-launch">Enter LocalVision <b>→</b></span>
                <span className="workspace-card-footnote">PRIVATE · LOCAL · SECURE</span>
              </span>
            </button>

            <a className="workspace-card workspace-card-drive" href="https://balasoftware.in/driveself/" target="_blank" rel="noopener noreferrer" aria-label="Open SwiftDisk photo and video cloud drive in a new tab">
              <span className="workspace-card-head">
                <span className="workspace-card-tag">02 <i /> PHOTO &amp; VIDEO CLOUD</span>
                <span className="workspace-card-status drive-status"><i /> YOUR MEDIA</span>
              </span>
              <span className="workspace-art workspace-art-drive" aria-hidden="true">
                <span className="drive-art-orbit drive-orbit-a" />
                <span className="drive-art-orbit drive-orbit-b" />
                <span className="drive-art-stack stack-back" />
                <span className="drive-art-stack stack-front"><b>S</b><i /></span>
                <span className="drive-art-glint" />
              </span>
              <span className="workspace-card-copy">
                <span className="workspace-card-title drive-title">Swift<span>Disk</span></span>
                <span className="workspace-card-description">Grand animated photo &amp; video cloud drive by DriveSelf.</span>
              </span>
              <span className="workspace-card-foot">
                <span className="workspace-card-launch">Open SwiftDisk <b>↗</b></span>
                <span className="workspace-card-footnote">PHOTOS · VIDEOS · CLOUD</span>
              </span>
            </a>

            <a className="workspace-card workspace-card-desk" href="https://balasoftware.in/swiftdesk/" target="_blank" rel="noopener noreferrer" aria-label="Open SwiftDesk remote desktop in a new tab">
              <span className="workspace-card-head">
                <span className="workspace-card-tag">03 <i /> REMOTE DESKTOP</span>
                <span className="workspace-card-status desk-status"><i /> LIVE RELAY</span>
              </span>
              <span className="workspace-art workspace-art-desk" aria-hidden="true">
                <span className="desk-art-orbit desk-orbit-a" />
                <span className="desk-art-screen">
                  <span className="desk-art-bar"><i /><i /><i /></span>
                  <span className="desk-art-cursor">↖</span>
                  <span className="desk-art-link" />
                </span>
                <span className="desk-art-glint" />
              </span>
              <span className="workspace-card-copy">
                <span className="workspace-card-title desk-title">Swift<span>Desk</span></span>
                <span className="workspace-card-description">Ultra-fast remote desktop — connect by 9-digit Desk ID, real screen sharing, files &amp; unattended access.</span>
              </span>
              <span className="workspace-card-foot">
                <span className="workspace-card-launch">Open SwiftDesk <b>↗</b></span>
                <span className="workspace-card-footnote">DESK ID · WEBRTC · UNATTENDED</span>
              </span>
            </a>

            <a className="workspace-card workspace-card-moi" href="/moibook/" aria-label="Open Moi Book — Tamil moi ledger with voice assistant">
              <span className="workspace-card-head">
                <span className="workspace-card-tag">04 <i /> MOI LEDGER · தமிழ்</span>
                <span className="workspace-card-status moi-status"><i /> VOICE + SCAN</span>
              </span>
              <span className="workspace-art workspace-art-moi" aria-hidden="true">
                <span className="moi-art-coin">🪙</span>
                <span className="moi-art-ring" />
                <span className="moi-art-mic">🎤</span>
              </span>
              <span className="workspace-card-copy">
                <span className="workspace-card-title moi-title">Moi<span>Book</span></span>
                <span className="workspace-card-description">யாருக்கு எவ்வளவு திரும்ப செய்யணும் — voice-ல கேளுங்க, notebook photo scan பண்ணுங்க.</span>
              </span>
              <span className="workspace-card-foot">
                <span className="workspace-card-launch">Open Moi Book <b>→</b></span>
                <span className="workspace-card-footnote">தமிழ் VOICE · PHOTO SCAN · PRIVATE</span>
              </span>
            </a>
          </div>

          <div className="gateway-footer"><span>SELECT A PLATFORM TO CONTINUE</span><span>01 / 04</span></div>
        </div>
      </section>

      <section className="landing-hero">
        <div className="landing-marquee" aria-hidden="true">
          <div className="marquee-track">
            {[...marqueeItems, ...marqueeItems].map((item, index) => (
              <span className="marquee-item" key={index}>{item}<span className="marquee-divider">•</span></span>
            ))}
          </div>
        </div>

        <div className="landing-hero-grid">
          <div className="landing-hero-content">
            <span className="landing-eyebrow">Your security node, clearly understood.</span>
            <h1 className="landing-heading">
              <AnimatedHeading lines={[
                { text: "AI-Powered Video Security" },
                { text: "Running Entirely on Your Hardware", accent: true }
              ]} />
            </h1>
            <p className="landing-description">
              Turn any camera into an intelligent security system with local AI processing,
              real-time alerts, and encrypted storage — no cloud required.
            </p>
            <div className="landing-cta">
              <button className="landing-btn landing-btn-primary" onClick={openLogin}>Sign In to Your Node</button>
              <button className="landing-btn landing-btn-secondary" onClick={scrollToFeatures}>Explore Features</button>
            </div>
            <div className="hero-proof">
              <span>◉ No cloud required</span>
              <span>⌁ Session encrypted</span>
              <span>✦ Audit-ready AI</span>
            </div>
          </div>

          <div className="landing-hero-visual" aria-hidden="true">
            <div className="landing-canvas">
              <div className="landing-orbit landing-orbit-one" />
              <div className="landing-orbit landing-orbit-two" />
              <div className="landing-camera-mock">
                <div className="mock-body">
                  <div className="mock-lens" />
                  <div className="mock-status" />
                </div>
              </div>
              <div className="landing-glow" />
              <span className="visual-ring-label ring-one">LIVE</span>
              <span className="visual-ring-label ring-two">LOCAL</span>
            </div>
          </div>
        </div>
      </section>

      <div className="cinematic-ticker" aria-hidden="true">
        <div className="ticker-track">
          {[0, 1].map(group => (
            <div className="ticker-group" key={group}>
              {tickerItems.map(item => (
                <span className="ticker-item" key={`${group}-${item}`}>{item}<span className="ticker-sep">◆</span></span>
              ))}
            </div>
          ))}
        </div>
      </div>

      <section className="landing-features" id="features">
        <div className="section-header" data-reveal>
          <span className="section-eyebrow">Built for privacy, designed for control</span>
          <h2 className="section-heading">Everything you need, nothing you don't.</h2>
          <p>Focused tooling that keeps every frame, event, and decision inside your network.</p>
        </div>
        <div className="feature-grid">
          {features.map((feature, index) => (
            <article className="feature-card" key={feature.title} data-reveal>
              <div className="feature-icon">{feature.icon}</div>
              <h3 className="feature-title">{feature.title}</h3>
              <p className="feature-description">{feature.description}</p>
              <span className="feature-index">0{index + 1}</span>
            </article>
          ))}
        </div>
      </section>

      <section className="landing-overview" id="overview">
        <div className="overview-grid">
          <div className="overview-copy" data-reveal>
            <span className="section-eyebrow">One calm command center</span>
            <h2 className="section-heading overview-heading">
              <AnimatedHeading lines={[
                { text: "See every signal." },
                { text: "Understand every event.", accent: true }
              ]} />
            </h2>
            <p className="overview-description">
              Cameras, recordings, alerts, and AI operations come together in a single local
              workspace designed for clarity, speed, and complete control.
            </p>
            <ul className="overview-list">
              {overviewPoints.map(point => <li key={point}><i>✓</i>{point}</li>)}
            </ul>
            <button className="landing-btn landing-btn-secondary" onClick={openLogin}>Open the console</button>
          </div>

          <div className="overview-console" data-reveal aria-hidden="true">
            <div className="console-bar">
              <span className="console-dots"><i /><i /><i /></span>
              <span>LOCALVISION / LIVE OPERATIONS</span>
              <span className="console-live">● LIVE</span>
            </div>
            <div className="console-body">
              <div className="console-feed">
                <div className="feed-grid-lines" />
                <span className="feed-tag">CAM 04 · NORTH ENTRY</span>
                <span className="feed-detection"><i /> PERSON DETECTED <b>98%</b></span>
                <span className="feed-scan" />
              </div>
              <div className="console-stats">
                <div className="console-stat">
                  <small>ACTIVE CAMERAS</small>
                  <b>12</b>
                  <span className="mini-bar"><i className="bar-78" /></span>
                </div>
                <div className="console-stat">
                  <small>EVENTS TODAY</small>
                  <b>46</b>
                  <span className="mini-bar"><i className="bar-46" /></span>
                </div>
                <div className="console-stat">
                  <small>NODE HEALTH</small>
                  <b>91%</b>
                  <span className="mini-bar"><i className="bar-91" /></span>
                </div>
              </div>
            </div>
            <div className="console-footer">
              <span>EDGE NODE ONLINE</span>
              <span>LATENCY 28ms</span>
            </div>
          </div>
        </div>
      </section>

      <section className="landing-stats">
        <div className="stats-grid">
          {stats.map(stat => (
            <div className="stat-card" key={stat.label} data-reveal>
              <div className="stat-value">{stat.value}</div>
              <div className="stat-label">{stat.label}</div>
            </div>
          ))}
        </div>
      </section>

      <section className="landing-cta-section" data-reveal>
        <div className="cta-card">
          <span className="section-eyebrow">Your network. Your rules.</span>
          <h2>Ready to take control of your video security?</h2>
          <button className="landing-btn landing-btn-primary cta-btn" onClick={openLogin}>Sign In — It's Free</button>
        </div>
      </section>

      <footer className="landing-footer">
        <span>LOCALVISION AI</span>
        <span>Private by design · Built for the edge</span>
      </footer>
    </main>
  );
}
