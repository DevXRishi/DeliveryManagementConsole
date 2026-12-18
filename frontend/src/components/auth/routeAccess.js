export const ROLE_HOME_ROUTES = {
  admin: "/admin",
  rider: "/rider",
};

export function getDefaultRouteForRole(role) {
  return ROLE_HOME_ROUTES[role] || "/login";
}

export function evaluateRouteAccess({ status, user, allowedRoles = [] }) {
  if (status === "loading") {
    return { decision: "loading", redirectTo: null };
  }

  if (status !== "authenticated" || !user?.role) {
    return { decision: "unauthenticated", redirectTo: "/login" };
  }

  if (
    Array.isArray(allowedRoles) &&
    allowedRoles.length > 0 &&
    !allowedRoles.includes(user.role)
  ) {
    return {
      decision: "forbidden",
      redirectTo: getDefaultRouteForRole(user.role),
    };
  }

  return { decision: "allow", redirectTo: null };
}
