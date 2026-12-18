import { Navigate, Outlet } from "react-router-dom";
import { useAuth } from "../../context/authContext.js";
import SessionLoadingScreen from "./SessionLoadingScreen.jsx";
import { getDefaultRouteForRole } from "./routeAccess.js";

export default function PublicOnlyRoute({ children = null }) {
  const { status, user } = useAuth();

  if (status === "loading") {
    return <SessionLoadingScreen />;
  }

  if (status === "authenticated" && user?.role) {
    return <Navigate to={getDefaultRouteForRole(user.role)} replace />;
  }

  return children || <Outlet />;
}
