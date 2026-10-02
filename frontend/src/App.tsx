import { BrowserRouter, Navigate, Route, Routes, useLocation } from "react-router-dom";
import type { ReactNode } from "react";
import { SessionProvider, useSession } from "@/session";
import { ToastHost } from "@/components/Toast";
import { AppShell } from "@/layout/AppShell";
import { itemFor, mayReach, navFor } from "@/layout/nav";
import { Denied, Skeleton } from "@/components/States";
import { PageFrame } from "@/components/PageFrame";

import Homepage from "@/screens/home/Homepage";
import AuthScreen from "@/screens/auth/AuthScreen";
import AskScreen from "@/screens/ask/AskScreen";
import LibraryScreen from "@/screens/library/LibraryScreen";
import DocumentScreen from "@/screens/library/DocumentScreen";
import GraphScreen from "@/screens/graph/GraphScreen";
import BillingScreen from "@/screens/billing/BillingScreen";
import ConnectorsScreen from "@/screens/integrations/ConnectorsScreen";
import ConnectorConfigScreen from "@/screens/integrations/ConnectorConfigScreen";
import AdminScreen from "@/screens/admin/AdminScreen";
import DepartmentsScreen from "@/screens/admin/DepartmentsScreen";
import ByocScreen from "@/screens/byoc/ByocScreen";
import DeveloperScreen from "@/screens/developer/DeveloperScreen";
import SuperAdminScreen from "@/screens/superadmin/SuperAdminScreen";

/** Blocks a route until the session resolves, then applies the nav table's gate. */
function Guard({ children }: { children: ReactNode }) {
  const { me, ready } = useSession();
  const { pathname } = useLocation();

  if (!ready) {
    return (
      <div className="skel-stack" aria-busy="true" aria-label="Loading">
        <Skeleton h={12} w="18%" />
        <Skeleton h={40} w="55%" />
        <Skeleton h={14} w="34%" />
      </div>
    );
  }

  if (!me) return <Navigate to="/login" replace state={{ from: pathname }} />;

  // Gates live only in the nav table, so a nav item and its route cannot disagree.
  const item = itemFor("/" + pathname.split("/")[1]);
  if (item && !mayReach(item, me.role)) {
    return (
      <>
        <PageFrame eyebrow={item.eyebrow} title={item.label} />
        <Denied what={item.label} />
      </>
    );
  }

  return <>{children}</>;
}

/** Signed-in users never see the marketing page or the auth screen. */
function PublicOnly({ children }: { children: ReactNode }) {
  const { me, ready } = useSession();
  if (!ready) return null;
  if (me) {
    const first = navFor(me.role)[0]?.path ?? "/ask";
    return <Navigate to={first} replace />;
  }
  return <>{children}</>;
}

function NotFound() {
  const { me } = useSession();
  return (
    <div className="view">
      <PageFrame
        eyebrow="Not found"
        title="There's nothing at this address."
        lede="The link may be out of date, or the screen may have moved."
      />
      <a className="btn" href={me ? "/ask" : "/"}>
        {me ? "Back to Ask" : "Back to the homepage"}
      </a>
    </div>
  );
}

function Shell() {
  return (
    <Guard>
      <AppShell />
    </Guard>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <SessionProvider>
        <ToastHost>
          <div className="grain" aria-hidden="true" />
          <Routes>
            <Route
              path="/"
              element={
                <PublicOnly>
                  <Homepage />
                </PublicOnly>
              }
            />
            <Route
              path="/login"
              element={
                <PublicOnly>
                  <AuthScreen mode="login" />
                </PublicOnly>
              }
            />
            <Route
              path="/signup"
              element={
                <PublicOnly>
                  <AuthScreen mode="signup" />
                </PublicOnly>
              }
            />

            <Route element={<Shell />}>
              <Route path="/ask" element={<AskScreen />} />
              <Route path="/library" element={<LibraryScreen />} />
              <Route path="/library/:id" element={<DocumentScreen />} />
              <Route path="/graph" element={<GraphScreen />} />
              <Route path="/billing" element={<BillingScreen />} />
              <Route path="/integrations" element={<ConnectorsScreen />} />
              <Route path="/integrations/:provider" element={<ConnectorConfigScreen />} />
              <Route path="/admin" element={<AdminScreen />} />
              <Route path="/admin/departments" element={<DepartmentsScreen />} />
              <Route path="/byoc" element={<ByocScreen />} />
              <Route path="/developer" element={<DeveloperScreen />} />
              <Route path="/super-admin" element={<SuperAdminScreen />} />
            </Route>

            <Route path="*" element={<NotFound />} />
          </Routes>
        </ToastHost>
      </SessionProvider>
    </BrowserRouter>
  );
}
