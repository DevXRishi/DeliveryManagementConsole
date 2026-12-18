import { Link, Navigate, Outlet, useLocation } from "react-router-dom";
import { ShieldWarning } from "@phosphor-icons/react";
import { useAuth } from "../../context/authContext.js";
import SessionLoadingScreen from "./SessionLoadingScreen.jsx";
import { evaluateRouteAccess, getDefaultRouteForRole } from "./routeAccess.js";

export default function ProtectedRoute({ allowedRoles = [], children = null }) {
  const { status, user, logout } = useAuth();
  const location = useLocation();

  const access = evaluateRouteAccess({ status, user, allowedRoles });

  if (access.decision === "loading") {
    return <SessionLoadingScreen />;
  }

  if (access.decision === "unauthenticated") {
    return <Navigate to="/login" replace state={{ from: location }} />;
  }

  if (access.decision === "forbidden") {
    const homeRoute = getDefaultRouteForRole(user?.role);
    const homeLabel =
      user?.role === "rider" ? "Go to Rider Portal" : "Go to Admin Console";

    return (
      <div className="flex min-h-screen items-center justify-center bg-bg px-4">
        <div
          role="alert"
          className="ops-card w-full max-w-md p-6 text-center"
        >
          <div
            className="mx-auto flex h-11 w-11 items-center justify-center rounded-lg border"
            style={{
              backgroundColor: "var(--color-status-cancelled-bg)",
              borderColor: "var(--color-status-cancelled-border)",
              color: "var(--color-status-cancelled-text)",
            }}
          >
            <ShieldWarning size={22} weight="regular" aria-hidden="true" />
          </div>
          <h1 className="mt-4 text-lg font-bold text-text">
            Access Restricted (403)
          </h1>
          <p className="mt-1.5 text-sm text-text-secondary">
            Your signed-in role (<span className="font-semibold">{user?.role}</span>)
            does not have permission to view this page.
          </p>
          <div className="mt-6 flex flex-col gap-2.5 sm:flex-row sm:justify-center">
            <Link
              to={homeRoute}
              className="inline-flex min-h-10 items-center justify-center rounded-md bg-primary px-4 py-2 text-xs font-semibold text-on-primary transition-colors hover:bg-primary-hover"
            >
              {homeLabel}
            </Link>
            <button
              type="button"
              onClick={logout}
              className="inline-flex min-h-10 items-center justify-center rounded-md border border-border bg-surface px-4 py-2 text-xs font-semibold text-text-secondary transition-colors hover:bg-surface-muted hover:text-text"
            >
              Sign Out
            </button>
          </div>
        </div>
      </div>
    );
  }

  return children || <Outlet />;
}
