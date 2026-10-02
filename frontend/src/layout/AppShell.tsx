import { useEffect, useState } from "react";
import { NavLink, Outlet, useLocation } from "react-router-dom";
import { useSession } from "@/session";
import { navFor } from "./nav";
import { IconBox } from "@/components/Icon";
import { countOf } from "@/types";

/** How many nav items fit in the mobile tab bar before "More". */
const TABS = 4;

export function AppShell() {
  const { me, workspace, credits, signOut } = useSession();
  const [sheetOpen, setSheetOpen] = useState(false);
  const { pathname } = useLocation();

  // Marks the body while the shell is mounted, so fixed global chrome
  // (toasts) can clear the sidebar and the mobile tab bar.
  useEffect(() => {
    document.body.setAttribute("data-shell", "");
    return () => document.body.removeAttribute("data-shell");
  }, []);

  const items = navFor(me?.role);
  const tabs = items.slice(0, TABS);
  const rest = items.slice(TABS);

  const initials = (me?.name ?? "")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join("");

  return (
    <div className="app">
      <aside className="side">
        <div className="ws">
          <div className="ws-badge" aria-hidden="true">
            {(workspace?.name ?? "J")[0]?.toUpperCase()}
          </div>
          <div className="ws-name">
            {workspace?.name ?? "Workspace"}
            <em>
              {workspace ? `${workspace.tier} · ${countOf(workspace.current_users_count, "seat")}` : "Loading"}
            </em>
          </div>
        </div>

        <nav className="side-nav" aria-label="Sections">
          {items.map((item) => (
            <NavLink key={item.path} to={item.path} className={({ isActive }) => `snav ${isActive ? "on" : ""}`}>
              {({ isActive }) => (
                <>
                  <IconBox active={isActive} />
                  {item.label}
                  {item.path === "/billing" && <span className="cnt">{credits.toLocaleString()}</span>}
                </>
              )}
            </NavLink>
          ))}
        </nav>

        <div className="side-foot">
          <div className="tenancy">
            <div className="tenancy-t">
              <span className="led ok" />
              Your tenancy
            </div>
            <p>Index and documents never leave this account.</p>
          </div>

          <div className="me">
            <div className="av" aria-hidden="true">
              {initials || "—"}
            </div>
            <div className="me-name">
              {me?.name}
              <em>{me?.role.replace("_", " ")}</em>
            </div>
          </div>

          <button type="button" className="btn-quiet" onClick={signOut} style={{ justifyContent: "flex-start" }}>
            Sign out
          </button>
        </div>
      </aside>

      <div className="stage">
        <header className="top">
          <span className="brand">Jua</span>
          <div className="top-meta">
            <span className="mono-sm">{countOf(credits, "credit")} left</span>
          </div>
        </header>

        <main className="view">
          <Outlet />
        </main>
      </div>

      <nav className="tabs" aria-label="Sections">
        {tabs.map((item) => {
          const active = pathname.startsWith(item.path);
          return (
            <NavLink key={item.path} to={item.path} className={`tab ${active ? "on" : ""}`}>
              <IconBox active={active} />
              {item.tab ?? item.label}
            </NavLink>
          );
        })}
        {rest.length > 0 && (
          <button type="button" className={`tab ${sheetOpen ? "on" : ""}`} onClick={() => setSheetOpen(true)}>
            <IconBox active={sheetOpen} />
            More
          </button>
        )}
      </nav>

      {sheetOpen && (
        <div className="sheet" onClick={() => setSheetOpen(false)} role="presentation">
          <div className="sheet-inner" onClick={(e) => e.stopPropagation()}>
            <span className="mono-sm" style={{ marginBottom: ".6rem" }}>
              More sections
            </span>
            {rest.map((item) => (
              <NavLink
                key={item.path}
                to={item.path}
                className={({ isActive }) => `snav ${isActive ? "on" : ""}`}
                onClick={() => setSheetOpen(false)}
              >
                {({ isActive }) => (
                  <>
                    <IconBox active={isActive} />
                    {item.label}
                  </>
                )}
              </NavLink>
            ))}
            <button type="button" className="btn-quiet" onClick={() => setSheetOpen(false)}>
              Close
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
