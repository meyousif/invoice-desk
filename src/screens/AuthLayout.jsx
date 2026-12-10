import logoUrl from "../assets/logo.jpg";

/** Centered card used by the setup, sign-in and lock screens. */
export default function AuthLayout({ title, subtitle, children, overlay = false }) {
  return (
    <div className={"auth-screen" + (overlay ? " auth-overlay" : "")}>
      <div className="auth-card">
        <img className="auth-logo" src={logoUrl} alt="MI Paver Blocks: Build Stronger, Last Longer" width="960" height="640" />
        <h1>{title}</h1>
        {subtitle && <p className="muted auth-sub">{subtitle}</p>}
        {children}
      </div>
    </div>
  );
}
