import { Link } from "react-router-dom";
import { getDefaultRouteForRole } from "../components/auth/routeAccess.js";
import { useAuth } from "../context/authContext.js";

export default function NotFoundPage() {
  const { isAuthenticated, user } = useAuth();
  const targetRoute = isAuthenticated
    ? getDefaultRouteForRole(user?.role)
    : "/login";
  const targetLabel = isAuthenticated ? "Back to Console" : "Go to Sign In";

  return (
    <div className="flex min-h-screen items-center justify-center bg-bg px-4">
      <div className="ops-card w-full max-w-md p-6 text-center">
        <p className="tabular-data text-xs font-semibold uppercase tracking-wide text-text-muted">
          404 · Not Found
        </p>
        <h1 className="mt-2 text-lg font-bold text-text">Page not found</h1>
        <p className="mt-1 text-xs text-text-muted">
          The requested route does not exist in this console.
        </p>
        <div className="mt-5">
          <Link
            to={targetRoute}
            className="inline-flex min-h-10 items-center justify-center rounded-md bg-primary px-4 py-2 text-xs font-semibold text-on-primary transition-colors hover:bg-primary-hover"
          >
            {targetLabel}
          </Link>
        </div>
      </div>
    </div>
  );
}
