import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "@/lib/api";
import { PageFrame } from "@/components/PageFrame";
import { Card, Cards } from "@/components/Surface";
import { ErrorBox, SkeletonCards } from "@/components/States";
import { CONNECTORS } from "./connectors";

/**
 * A connector is only "Connected" when it could actually deliver something.
 *
 * The backend creates a config row with is_active: true the first time the
 * config is read, before anything has been set up — so is_active alone would
 * report an unconfigured Meta account as connected. §9: never render a fake
 * version, which teaches the user the product is pretending.
 */
type State = "connected" | "awaiting" | "incomplete" | "off" | "always";
type Status = Record<string, State>;

const LABEL: Record<State, string> = {
  connected: "Connected",
  awaiting: "Ready — awaiting first delivery",
  incomplete: "Needs credentials",
  off: "Not connected",
  always: "Always available",
};

export default function ConnectorsScreen() {
  const navigate = useNavigate();
  const [status, setStatus] = useState<Status | null>(null);
  const [error, setError] = useState("");

  const load = useCallback(() => {
    setError("");
    Promise.all([
      api
        .getTallyConfig()
        .then((d): State => {
          if (!d.config?.is_active) return "off";
          if (!d.config?.webhook_secret) return "incomplete";
          return d.logs?.length ? "connected" : "awaiting";
        })
        .catch((): State => "off"),
      api
        .getMetaConfig()
        .then((d): State => {
          if (!d.config?.is_active) return "off";
          const c = d.config;
          // Meta cannot call the Graph API without all three.
          if (!c.ad_account_id || !c.access_token || !c.app_secret) return "incomplete";
          return d.logs?.length ? "connected" : "awaiting";
        })
        .catch((): State => "off"),
    ])
      .then(([tally, meta]) => setStatus({ tally, meta, mcp: "always" }))
      .catch((e: Error) => setError(e.message));
  }, []);

  useEffect(load, [load]);

  const live = status ? Object.values(status).filter((s) => s === "connected").length : 0;
  const needsWork = status
    ? Object.values(status).filter((s) => s === "incomplete" || s === "off").length
    : 0;

  return (
    <>
      <PageFrame
        eyebrow="Sources"
        title="Connectors"
        lede={
          status
            ? `Built on MCP — anything that speaks the protocol becomes a knowledge source. ${live} delivering${needsWork ? `, ${needsWork} still to set up` : ""}.`
            : "Built on MCP — anything that speaks the protocol becomes a knowledge source."
        }
      />

      {error && (
        <div style={{ marginBottom: "1rem" }}>
          <ErrorBox onRetry={load}>{error}</ErrorBox>
        </div>
      )}

      {!status ? (
        <SkeletonCards count={3} />
      ) : (
        <Cards>
          {CONNECTORS.map((c) => (
            <Card
              key={c.slug}
              glyph={c.glyph}
              title={c.name}
              description={c.description}
              status={LABEL[status[c.slug] ?? "off"]}
              onClick={() => navigate(`/integrations/${c.slug}`)}
            />
          ))}
        </Cards>
      )}
    </>
  );
}
