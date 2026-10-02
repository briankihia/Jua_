/**
 * The connector catalogue.
 *
 * Only providers with a real config screen and a real endpoint behind them
 * appear as connectable. The Twilio, LinkedIn and Drives tabs that used to
 * sit here were static marketing copy with no state and no API, and §9 is
 * explicit: never render a fake or empty version, which teaches the user
 * the product is pretending. They are gone rather than restyled.
 */
export type Connector = {
  slug: string;
  name: string;
  glyph: string;
  description: string;
  /** Has a working config screen. */
  live: boolean;
};

export const CONNECTORS: Connector[] = [
  {
    slug: "tally",
    name: "Tally Forms",
    glyph: "T",
    description: "Every submission becomes answerable the moment it lands.",
    live: true,
  },
  {
    slug: "meta",
    name: "Meta Business",
    glyph: "M",
    description: "Lead forms and ad insights, ingested as they arrive.",
    live: true,
  },
  {
    slug: "mcp",
    name: "Custom MCP server",
    glyph: "+",
    description: "Point Jua at any MCP server you run. No custom integration needed.",
    live: true,
  },
];

export function connectorFor(slug?: string): Connector | undefined {
  return CONNECTORS.find((c) => c.slug === slug);
}
