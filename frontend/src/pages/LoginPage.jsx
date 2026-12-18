import { useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import {
  ArrowLeft,
  ArrowRight,
  ClockCountdown,
  GridFour,
  MapTrifold,
  Package,
  ShieldCheck,
  Truck,
  WarningCircle,
} from "@phosphor-icons/react";
import LoginCredentialsForm from "../components/auth/LoginCredentialsForm.jsx";
import { getDefaultRouteForRole } from "../components/auth/routeAccess.js";
import { useAuth } from "../context/authContext.js";

const WORKSPACE_META = {
  admin: {
    key: "admin",
    title: "Admin Console",
    formTitle: "Sign in to Admin Console",
    badge: "Operations Dispatch",
    cardDescription:
      "Manage orders, accept dispatches, configure stores, and monitor live fleet operations.",
    formDescription:
      "Restricted to Operations Admins. Manage store orders, trigger rider assignment, cancel eligible orders, and inspect the live city map.",
    submitLabel: "Sign in to Admin Console",
    emailPlaceholder: "admin@company.com",
    alternateWorkspace: "rider",
    alternateButtonLabel: "Switch to Rider Portal",
    icon: GridFour,
    badgeStyle: {
      backgroundColor: "var(--color-primary-soft)",
      borderColor: "var(--color-status-assigned-border)",
      color: "var(--color-primary-soft-text)",
    },
    iconWrapClass: "bg-primary-soft text-primary-soft-text border-status-assigned-border",
  },
  rider: {
    key: "rider",
    title: "Rider Portal",
    formTitle: "Sign in to Rider Portal",
    badge: "Delivery Fleet",
    cardDescription:
      "View your assigned deliveries, store pickups, customer drop-offs, and online availability.",
    formDescription:
      "Dedicated to Delivery Riders. Track your assigned orders, store and customer coordinates, and manage online dispatch availability.",
    submitLabel: "Sign in to Rider Portal",
    emailPlaceholder: "rider@company.com",
    alternateWorkspace: "admin",
    alternateButtonLabel: "Switch to Admin Console",
    icon: Truck,
    badgeStyle: {
      backgroundColor: "var(--color-status-picked-bg)",
      borderColor: "var(--color-status-picked-border)",
      color: "var(--color-status-picked-text)",
    },
    iconWrapClass:
      "bg-status-picked-bg text-status-picked-text border-status-picked-border",
  },
};

const PLATFORM_GUARANTEES = [
  {
    icon: MapTrifold,
    title: "Server-Authoritative Telemetry",
    detail: "Rider coordinates and status transitions execute on the backend.",
  },
  {
    icon: ClockCountdown,
    title: "Automated Dispatch & Safeguards",
    detail: "Nearest-rider matching, 2-order active cap, and 2-minute timeout.",
  },
  {
    icon: ShieldCheck,
    title: "Role-Verified Sessions",
    detail: "JWT identity and workspace permissions are enforced by PostgreSQL.",
  },
];

export default function LoginPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { login, authNotice, clearAuthNotice } = useAuth();
  const [mismatchWorkspace, setMismatchWorkspace] = useState(null);

  const rawWorkspace = searchParams.get("workspace");
  const selectedWorkspace =
    rawWorkspace === "admin" || rawWorkspace === "rider"
      ? WORKSPACE_META[rawWorkspace]
      : null;

  function selectWorkspace(workspaceKey) {
    setMismatchWorkspace(null);
    clearAuthNotice();
    if (workspaceKey) {
      setSearchParams({ workspace: workspaceKey });
    } else {
      setSearchParams({});
    }
  }

  async function handleWorkspaceLogin({ email, password }) {
    setMismatchWorkspace(null);

    try {
      const authenticatedUser = await login({
        email,
        password,
        expectedRole: selectedWorkspace.key,
      });
      navigate(getDefaultRouteForRole(authenticatedUser.role), {
        replace: true,
      });
    } catch (error) {
      if (error?.status === 403 && /Switch to the/i.test(error?.message || "")) {
        setMismatchWorkspace(selectedWorkspace.key);
      }
      throw error;
    }
  }

  return (
    <div className="grid min-h-screen bg-bg lg:grid-cols-12">
      <aside className="flex flex-col justify-between bg-text px-6 py-8 text-surface lg:col-span-5 lg:px-10 lg:py-12">
        <div className="space-y-8">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary text-on-primary">
              <Package size={20} weight="bold" aria-hidden="true" />
            </div>
            <div>
              <p className="text-xs font-semibold tracking-wide text-slate-300">
                BeRAM Pvt Ltd
              </p>
              <p className="text-base font-bold tracking-tight text-white">
                Delivery Management Console
              </p>
            </div>
          </div>

          <div className="space-y-3">
            <h1 className="text-2xl font-bold leading-snug tracking-tight text-white sm:text-[28px]">
              Coordinated dispatch for stores and delivery riders.
            </h1>
            <p className="max-w-md text-sm leading-relaxed text-slate-300">
              Sign in to manage active orders, monitor live rider telemetry, or
              complete assigned store-to-customer deliveries.
            </p>
          </div>

          <div className="hidden divide-y divide-slate-800/90 border-t border-slate-800 pt-2 lg:block">
            {PLATFORM_GUARANTEES.map((item) => {
              const ItemIcon = item.icon;
              return (
                <div
                  key={item.title}
                  className="flex items-start gap-3 py-3.5 first:pt-4 last:pb-0"
                >
                  <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-slate-800/90 text-blue-300">
                    <ItemIcon size={16} weight="regular" aria-hidden="true" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-semibold tracking-tight text-white">
                      {item.title}
                    </p>
                    <p className="mt-0.5 text-xs leading-relaxed text-slate-400">
                      {item.detail}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="mt-6 hidden items-center justify-between border-t border-slate-800 pt-4 text-[11px] text-slate-400 lg:flex">
          <span>BeRAM Pvt Ltd</span>
          <span className="tabular-data">JWT · RBAC Protected</span>
        </div>
      </aside>

      <main className="flex flex-col justify-center px-4 py-8 sm:px-8 lg:col-span-7 lg:px-14">
        <div className="mx-auto w-full max-w-[460px]">
          {!selectedWorkspace ? (
            <section aria-labelledby="workspace-heading">
              <div className="space-y-1.5">
                <p className="tabular-data text-[11px] font-semibold uppercase tracking-widest text-text-muted">
                  Step 1 of 2 · Workspace
                </p>
                <h2
                  id="workspace-heading"
                  className="text-xl font-bold tracking-tight text-text sm:text-2xl"
                >
                  Choose your workspace
                </h2>
                <p className="text-sm text-text-muted">
                  Select the portal matching your account role to continue to
                  sign in.
                </p>
              </div>

              {authNotice ? (
                <div
                  role="alert"
                  className="mt-5 flex items-start gap-2.5 rounded-lg border px-3.5 py-3 text-xs"
                  style={{
                    backgroundColor: "var(--color-status-cancelled-bg)",
                    borderColor: "var(--color-status-cancelled-border)",
                    color: "var(--color-status-cancelled-text)",
                  }}
                >
                  <WarningCircle
                    size={16}
                    weight="regular"
                    className="mt-0.5 shrink-0"
                    aria-hidden="true"
                  />
                  <span className="font-medium leading-relaxed">{authNotice}</span>
                </div>
              ) : null}

              <div className="mt-6 space-y-3.5">
                {[WORKSPACE_META.admin, WORKSPACE_META.rider].map((workspace) => {
                  const WorkspaceIcon = workspace.icon;
                  return (
                    <button
                      key={workspace.key}
                      type="button"
                      onClick={() => selectWorkspace(workspace.key)}
                      className="ops-card group flex w-full items-start gap-4 p-5 text-left transition-colors duration-150 hover:border-primary hover:bg-primary-soft/30"
                    >
                      <div
                        className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border ${workspace.iconWrapClass}`}
                      >
                        <WorkspaceIcon
                          size={22}
                          weight="regular"
                          aria-hidden="true"
                        />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-base font-bold text-text">
                            {workspace.title}
                          </span>
                          <span
                            className="rounded-sm border px-2 py-0.5 text-[11px] font-semibold"
                            style={workspace.badgeStyle}
                          >
                            {workspace.badge}
                          </span>
                        </div>
                        <p className="mt-1.5 text-xs leading-relaxed text-text-secondary">
                          {workspace.cardDescription}
                        </p>
                      </div>
                      <ArrowRight
                        size={18}
                        weight="regular"
                        className="mt-1 shrink-0 text-text-muted transition-colors group-hover:text-primary"
                        aria-hidden="true"
                      />
                    </button>
                  );
                })}
              </div>

              <p className="mt-6 text-center text-xs text-text-muted">
                Access permissions are verified by the backend for every session.
              </p>
            </section>
          ) : (
            <section
              aria-labelledby="login-form-heading"
              className="ops-card p-6 sm:p-8"
            >
              <div className="flex items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={() => selectWorkspace(null)}
                  className="inline-flex min-h-9 items-center gap-1.5 rounded-md border border-border bg-bg px-2.5 py-1.5 text-xs font-semibold text-text-secondary transition-colors hover:bg-surface-muted hover:text-text"
                >
                  <ArrowLeft size={14} weight="bold" aria-hidden="true" />
                  <span>All workspaces</span>
                </button>
                <span
                  className="rounded-sm border px-2 py-0.5 text-[11px] font-semibold"
                  style={selectedWorkspace.badgeStyle}
                >
                  {selectedWorkspace.badge}
                </span>
              </div>

              <div className="mt-5 flex items-start gap-3">
                <div
                  className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border ${selectedWorkspace.iconWrapClass}`}
                >
                  <selectedWorkspace.icon
                    size={20}
                    weight="regular"
                    aria-hidden="true"
                  />
                </div>
                <div className="min-w-0">
                  <h2
                    id="login-form-heading"
                    className="text-lg font-bold tracking-tight text-text sm:text-xl"
                  >
                    {selectedWorkspace.formTitle}
                  </h2>
                  <p className="mt-1 text-xs leading-relaxed text-text-muted">
                    {selectedWorkspace.formDescription}
                  </p>
                </div>
              </div>

              <LoginCredentialsForm
                key={selectedWorkspace.key}
                submitLabel={selectedWorkspace.submitLabel}
                emailPlaceholder={selectedWorkspace.emailPlaceholder}
                bannerMessage={authNotice}
                isMismatchError={mismatchWorkspace === selectedWorkspace.key}
                mismatchTargetLabel={selectedWorkspace.alternateButtonLabel}
                onSwitchWorkspaceOnMismatch={() =>
                  selectWorkspace(selectedWorkspace.alternateWorkspace)
                }
                onClearExternalNotice={clearAuthNotice}
                onAuthenticate={handleWorkspaceLogin}
              />
            </section>
          )}
        </div>
      </main>
    </div>
  );
}
