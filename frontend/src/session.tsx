import { createContext, useCallback, useContext, useEffect, useState } from "react";
import type { ReactNode } from "react";
import { api, getToken, setToken } from "@/lib/api";
import type { Me, Role, WorkspaceInfo } from "@/types";

type SessionValue = {
  /** null once we know nobody is signed in. */
  me: Me | null;
  workspace: WorkspaceInfo | null;
  credits: number;
  /** false until the initial token check has resolved. */
  ready: boolean;
  signIn: (token: string) => Promise<void>;
  signOut: () => void;
  reload: () => Promise<void>;
  setCredits: (n: number) => void;
};

const SessionCtx = createContext<SessionValue | null>(null);

export function useSession() {
  const ctx = useContext(SessionCtx);
  if (!ctx) throw new Error("useSession must be used inside <SessionProvider>");
  return ctx;
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<Me | null>(null);
  const [workspace, setWorkspace] = useState<WorkspaceInfo | null>(null);
  const [credits, setCredits] = useState(0);
  const [ready, setReady] = useState(false);

  const reload = useCallback(async () => {
    const data = await api.me();
    setMe(data.user);
    setWorkspace(data.workspace);
    setCredits(data.credits_remaining);
  }, []);

  useEffect(() => {
    if (!getToken()) {
      setReady(true);
      return;
    }
    reload()
      .catch(() => setToken(null))
      .finally(() => setReady(true));
  }, [reload]);

  const signIn = useCallback(
    async (token: string) => {
      setToken(token);
      await reload();
    },
    [reload],
  );

  const signOut = useCallback(() => {
    setToken(null);
    setMe(null);
    setWorkspace(null);
    setCredits(0);
  }, []);

  return (
    <SessionCtx.Provider value={{ me, workspace, credits, ready, signIn, signOut, reload, setCredits }}>
      {children}
    </SessionCtx.Provider>
  );
}

/** Role ordering, so a gate can be expressed as a minimum. */
const RANK: Record<Role, number> = { member: 0, management: 1, admin: 2, super_admin: 3 };

export function roleAtLeast(role: Role | undefined, min: Role): boolean {
  if (!role) return false;
  return (RANK[role] ?? -1) >= RANK[min];
}
