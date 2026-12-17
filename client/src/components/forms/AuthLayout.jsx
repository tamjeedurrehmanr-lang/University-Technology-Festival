import { Code2, Sparkles } from 'lucide-react';

export default function AuthLayout({ eyebrow, title, subtitle, children }) {
  return (
    <div className="auth-page">
      <div className="auth-aside">
        <span className="pill"><Sparkles size={14} /> UNIVERSITY TECHNOLOGY FESTIVAL</span>
        <h2>Ideas are better when we build them together.</h2>
        <p>Three days of discovery, collaboration, and hands-on technology.</p>
        <div className="auth-decoration"><Code2 size={66} /></div>
      </div>
      <div className="auth-panel">
        <p className="eyebrow">{eyebrow}</p>
        <h1>{title}</h1>
        <p className="intro-description">{subtitle}</p>
        {children}
      </div>
    </div>
  );
}
