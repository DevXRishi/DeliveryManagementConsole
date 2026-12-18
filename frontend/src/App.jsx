import { Suspense, lazy } from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import ProtectedRoute from "./components/auth/ProtectedRoute.jsx";
import PublicOnlyRoute from "./components/auth/PublicOnlyRoute.jsx";
import SessionLoadingScreen from "./components/auth/SessionLoadingScreen.jsx";
import { getDefaultRouteForRole } from "./components/auth/routeAccess.js";
import { AuthProvider } from "./context/AuthContext.jsx";
import { SocketProvider } from "./context/SocketContext.jsx";
import { useAuth } from "./context/authContext.js";
import LoginPage from "./pages/LoginPage.jsx";
import NotFoundPage from "./pages/NotFoundPage.jsx";

const AdminOverviewPage = lazy(() =>
  import("./pages/admin/AdminOverviewPage.jsx")
);
const AdminMapPage = lazy(() => import("./pages/admin/AdminMapPage.jsx"));
const AdminOrdersPage = lazy(() => import("./pages/admin/AdminOrdersPage.jsx"));
const AdminRidersPage = lazy(() => import("./pages/admin/AdminRidersPage.jsx"));
const AdminStoresPage = lazy(() => import("./pages/admin/AdminStoresPage.jsx"));
const AdminReportsPage = lazy(() =>
  import("./pages/admin/AdminReportsPage.jsx")
);
const RiderPortalPage = lazy(() =>
  import("./pages/rider/RiderPortalPage.jsx")
);

function RootRedirect() {
  const { status, user } = useAuth();

  if (status === "loading") {
    return <SessionLoadingScreen />;
  }

  return <Navigate to={getDefaultRouteForRole(user?.role)} replace />;
}

export default function App() {
  return (
    <AuthProvider>
      <SocketProvider>
        <BrowserRouter>
          <Suspense
            fallback={<SessionLoadingScreen message="Loading workspace..." />}
          >
            <Routes>
              <Route path="/" element={<RootRedirect />} />

              <Route
                path="/login"
                element={
                  <PublicOnlyRoute>
                    <LoginPage />
                  </PublicOnlyRoute>
                }
              />

              <Route element={<ProtectedRoute allowedRoles={["admin"]} />}>
                <Route path="/admin" element={<AdminOverviewPage />} />
                <Route path="/admin/map" element={<AdminMapPage />} />
                <Route path="/admin/orders" element={<AdminOrdersPage />} />
                <Route path="/admin/riders" element={<AdminRidersPage />} />
                <Route path="/admin/stores" element={<AdminStoresPage />} />
                <Route path="/admin/reports" element={<AdminReportsPage />} />
              </Route>

              <Route element={<ProtectedRoute allowedRoles={["rider"]} />}>
                <Route path="/rider" element={<RiderPortalPage />} />
              </Route>

              <Route path="*" element={<NotFoundPage />} />
            </Routes>
          </Suspense>
        </BrowserRouter>
      </SocketProvider>
    </AuthProvider>
  );
}
