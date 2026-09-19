import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/api";
import { connectWallet, faucet, getUsdcBalance, payUsdc } from "@/lib/chain";
import { useSession } from "@/session";
import { PageFrame } from "@/components/PageFrame";
import { Panel } from "@/components/Surface";
import { Button } from "@/components/Button";
import { KeyValue, Led, Tag } from "@/components/Table";
import { ErrorBox, Skeleton } from "@/components/States";
import { useToast } from "@/components/Toast";
import { countOf } from "@/types";
import type { Tier } from "@/types";

const MOCK = "0xMockSandboxCompanyWalletAddress";

export default function BillingScreen() {
  const { workspace, credits, setCredits, reload } = useSession();
  const toast = useToast();

  const [tiers, setTiers] = useState<Tier[]>([]);
  const [selected, setSelected] = useState<Tier | null>(null);
  const [loadingTiers, setLoadingTiers] = useState(true);
  const [error, setError] = useState("");

  const [wallet, setWallet] = useState("");
  const [usdc, setUsdc] = useState<number | null>(null);
  const [busy, setBusy] = useState<"" | "faucet" | "pay" | "connect">("");

  const isSandbox = wallet.startsWith("0xMock");

  const loadTiers = useCallback(() => {
    setLoadingTiers(true);
    api
      .getTiers()
      .then((list: Tier[]) => {
        const paid = list.filter((t) => t.name !== "free");
        setTiers(paid);
        setSelected(paid[0] ?? null);
      })
      .catch((e: Error) => setError(e.message))
      .finally(() => setLoadingTiers(false));
  }, []);

  useEffect(loadTiers, [loadTiers]);

  const refreshBalance = useCallback(async (address: string) => {
    if (!address) return;
    try {
      setUsdc(await getUsdcBalance(address));
    } catch {
      setUsdc(null);
    }
  }, []);

  async function connect() {
    setBusy("connect");
    try {
      const addr = await connectWallet();
      setWallet(addr);
      await refreshBalance(addr);
    } catch {
      setWallet(MOCK);
      await refreshBalance(MOCK);
      toast.push("ok", "No wallet extension found, so this is the sandbox wallet. Nothing here touches real funds.", "Sandbox");
    } finally {
      setBusy("");
    }
  }

  async function getTestUsdc() {
    setBusy("faucet");
    setError("");
    try {
      if (isSandbox) {
        await new Promise((r) => setTimeout(r, 1200));
        toast.push("ok", "Minted 1,000 sandbox USDC.", "Sandbox");
      } else {
        const hash = await faucet(wallet);
        toast.push("ok", `Minted 1,000 test USDC. Transaction ${hash.slice(0, 10)}…`, "Confirmed");
      }
      await refreshBalance(wallet);
    } catch (e) {
      setError(e instanceof Error ? e.message : "The faucet request didn't go through.");
    } finally {
      setBusy("");
    }
  }

  async function pay() {
    if (!selected) return;
    setBusy("pay");
    setError("");
    try {
      let hash: string;
      if (isSandbox) {
        await new Promise((r) => setTimeout(r, 1500));
        hash = `0xmock_pay_${selected.monthly_price_usdc}_${Date.now()}`;
      } else {
        hash = await payUsdc(wallet, selected.monthly_price_usdc);
      }
      const res = await api.topup(hash);
      setCredits(res.credits_remaining);
      await reload();
      await refreshBalance(wallet);
      toast.push("ok", `${selected.display_name} is active. Credits are on your balance.`, "Paid");
    } catch (e) {
      setError(e instanceof Error ? e.message : "The payment couldn't be verified on chain.");
    } finally {
      setBusy("");
    }
  }

  const limit = workspace?.monthly_query_limit ?? 0;
  const used = workspace?.monthly_queries_used ?? 0;
  const pct = limit > 0 ? Math.min(100, (used / limit) * 100) : 0;
  const low = limit > 0 && credits / limit < 0.1;

  return (
    <>
      <PageFrame
        eyebrow="Account"
        title="Credits"
        lede={
          workspace
            ? `One credit is one grounded answer. ${countOf(credits, "credit")} left in this cycle.`
            : "One credit is one grounded answer."
        }
      />

      {error && (
        <div style={{ marginBottom: "1rem" }}>
          <ErrorBox>{error}</ErrorBox>
        </div>
      )}

      <div className="figures">
        <div className="figure">
          <span className="val">{credits.toLocaleString()}</span>
          <span className="unit">Credits remaining</span>
          <div className={`meter ${low ? "is-low" : ""}`.trim()}>
            <i style={{ width: `${100 - pct}%` }} />
          </div>
        </div>
        <div className="figure">
          <span className="val">{used.toLocaleString()}</span>
          <span className="unit">Answers this cycle</span>
        </div>
        <div className="figure">
          <span className="val">{limit.toLocaleString()}</span>
          <span className="unit">Cycle allowance</span>
        </div>
      </div>

      {low && (
        <p className="mono-sm" style={{ color: "var(--err)", marginTop: "1rem" }}>
          Under 10 percent left — top up before answers stop.
        </p>
      )}

      <div style={{ marginTop: "var(--sec-gap)" }}>
        <h3 className="sec-title">Your plan</h3>
        <Panel>
          <KeyValue
            rows={[
              ["Workspace", workspace?.name ?? "—"],
              ["Plan", workspace?.tier ?? "—"],
              ["Seats", workspace ? `${workspace.current_users_count} of ${workspace.max_users}` : "—"],
              [
                "Cycle ends",
                workspace?.billing_cycle_end
                  ? new Date(workspace.billing_cycle_end).toLocaleDateString(undefined, {
                      day: "numeric",
                      month: "long",
                      year: "numeric",
                    })
                  : "—",
              ],
            ]}
          />
        </Panel>
      </div>

      <div style={{ marginTop: "var(--sec-gap)" }}>
        <h3 className="sec-title">Top up</h3>
        <Panel>
          <div className="row-between" style={{ marginBottom: "1.2rem" }}>
            <span className="mono-sm">Avalanche Fuji · USDC</span>
            {wallet ? (
              <span className="row" style={{ gap: ".5rem" }}>
                <Led tone="ok" />
                <span className="mono-sm">
                  {isSandbox ? "Sandbox wallet" : `${wallet.slice(0, 6)}…${wallet.slice(-4)}`}
                </span>
                {usdc != null && <Tag tone="acc">{usdc.toLocaleString()} USDC</Tag>}
              </span>
            ) : (
              <Tag>Not connected</Tag>
            )}
          </div>

          {!wallet ? (
            <>
              <p style={{ margin: "0 0 1.2rem", fontSize: ".88rem", color: "var(--muted)", maxWidth: "54ch", lineHeight: 1.6 }}>
                Credits are bought with USDC on Avalanche Fuji. Connect a wallet to pay, or continue in the
                sandbox if you don't have one — the sandbox never touches real funds.
              </p>
              <Button onClick={connect} loading={busy === "connect"} loadingLabel="Connecting">
                Connect wallet
              </Button>
            </>
          ) : loadingTiers ? (
            <div className="skel-stack">
              <Skeleton h={120} />
            </div>
          ) : tiers.length === 0 ? (
            <p className="mono-sm">No paid plans are configured for this workspace.</p>
          ) : (
            <>
              <div className="tiers">
                {tiers.map((t) => (
                  <button
                    key={t.name}
                    type="button"
                    className={`tier ${selected?.name === t.name ? "on" : ""}`.trim()}
                    onClick={() => setSelected(t)}
                    aria-pressed={selected?.name === t.name}
                  >
                    <span className="mono-sm">{t.display_name}</span>
                    <span className="price">{t.monthly_price_usdc}</span>
                    <span className="per">USDC per month</span>
                    <span style={{ fontSize: ".82rem", color: "var(--muted)", lineHeight: 1.5 }}>
                      {t.monthly_query_limit.toLocaleString()} answers · {countOf(t.max_users, "seat")}
                    </span>
                  </button>
                ))}
              </div>

              <div className="row" style={{ marginTop: "1.4rem" }}>
                <Button onClick={pay} loading={busy === "pay"} loadingLabel="Confirming" disabled={!selected}>
                  Pay {selected?.monthly_price_usdc} USDC
                </Button>
                <Button variant="quiet" onClick={getTestUsdc} loading={busy === "faucet"} loadingLabel="Minting">
                  Get test USDC
                </Button>
              </div>

              <p className="mono-sm" style={{ marginTop: "1.2rem" }}>
                Payment is verified on chain before credits are added. Replays are rejected.
              </p>
            </>
          )}
        </Panel>
      </div>
    </>
  );
}
