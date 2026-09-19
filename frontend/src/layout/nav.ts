import type { Role } from "@/types";
import { GLYPH } from "@/components/Icon";

export type NavItem = {
  path: string;
  label: string;
  /** Mono eyebrow the screen uses in its page frame (§6). */
  eyebrow: string;
  glyph: string;
  /**
   * Who may reach this route. Undefined means everyone signed in.
   * This is the ONLY place a gate is declared — SideNav renders from it and
   * the router guards from it, so a nav item and its route cannot disagree.
   */
  allow?: Role[];
  /** Shown in the mobile bottom tab bar. */
  tab?: string;
};

export const NAV: NavItem[] = [
  { path: "/ask", label: "Ask", eyebrow: "Workspace", glyph: GLYPH.ask, tab: "Ask" },
  { path: "/library", label: "Library", eyebrow: "Knowledge", glyph: GLYPH.library, tab: "Library" },
  { path: "/graph", label: "Knowledge graph", eyebrow: "Knowledge", glyph: GLYPH.graph, tab: "Graph" },
  { path: "/billing", label: "Credits", eyebrow: "Account", glyph: GLYPH.billing, tab: "Credits" },
  {
    path: "/integrations",
    label: "Connectors",
    eyebrow: "Sources",
    glyph: GLYPH.integrations,
    allow: ["admin", "management"],
  },
  { path: "/admin", label: "Workspace admin", eyebrow: "Governance", glyph: GLYPH.admin, allow: ["admin"] },
  { path: "/byoc", label: "Deployment", eyebrow: "Your cloud", glyph: GLYPH.byoc, allow: ["admin"] },
  { path: "/developer", label: "Agent keys", eyebrow: "Developer", glyph: GLYPH.keys },
  {
    path: "/super-admin",
    label: "System admin",
    eyebrow: "Platform",
    glyph: GLYPH.system,
    allow: ["super_admin"],
  },
];

export function mayReach(item: NavItem, role: Role | undefined): boolean {
  if (!item.allow) return true;
  if (!role) return false;
  return item.allow.includes(role);
}

export function navFor(role: Role | undefined): NavItem[] {
  return NAV.filter((item) => mayReach(item, role));
}

export function itemFor(path: string): NavItem | undefined {
  return NAV.find((i) => i.path === path);
}
