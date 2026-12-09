import { FileText } from "lucide-react";

/** Centered card used by the setup, sign-in and lock screens. */
export default function AuthLayout({ title, subtitle, children, overlay = false }) {
  return (
    <div className={"auth-screen" + (overlay ? " auth-overlay" : "")}>
      <div className="auth-card">
        <div className="auth-logo">
          <FileText size={30} />
        </div>
        <h1>{title}</h1>
        {subtitle && <p className="muted auth-sub">{subtitle}</p>}
        {children}
      </div>
    </div>
  );
}
