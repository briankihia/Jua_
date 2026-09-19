import type { ReactNode } from "react";

/**
 * §2 forbids icon libraries, illustrations and emoji as UI. The product's
 * only glyphs are the two boxes the design system names:
 *
 *   IconBox   — the 14px nav glyph (§8 "Nav item — 14px icon box")
 *   CardGlyph — the 26px --ink-4 square on a card (§8 "Card")
 *
 * Meaning is carried by the adjacent label, never by the glyph alone (§11).
 */

/** 14px bordered square. Fills amber when active. */
export function IconBox({ active = false }: { active?: boolean }) {
  return <span className={`ic ${active ? "on" : ""}`.trim()} aria-hidden="true" />;
}

/**
 * 26px glyph square carrying a single serif character.
 * Replaces the emoji that used to sit in card and nav titles.
 */
export function CardGlyph({ children }: { children: ReactNode }) {
  return (
    <span className="card-glyph" aria-hidden="true">
      {children}
    </span>
  );
}

/**
 * The emoji this product used as iconography, mapped 1:1 onto serif
 * characters so no meaning is lost in the sweep. Referenced by the screens
 * and by the scope selector.
 */
export const GLYPH = {
  workspace: "W", // was 🌐 entire workspace
  department: "D", // was 📁 / 🏢 department scope
  private: "P", // was 🔒 private space
  management: "M", // was 👥 management scope
  ask: "A", // was 💬 AI assistant
  library: "L", // was 📂 document library
  graph: "G", // was 🕸️ knowledge graph
  billing: "C", // was 💳 credits & faucet
  integrations: "I", // was 🔌 integrations hub
  admin: "A", // was 🛡️ workspace admin
  byoc: "B", // was 🏢 private cloud
  system: "S", // was ⚙️ system admin
  keys: "K", // was 🔑 agent api keys
} as const;
