import { useEffect, useRef } from "react";
import { NavLink } from "react-router-dom";
import { Package, SignOut, X } from "@phosphor-icons/react";

function getUserInitials(name) {
  if (!name || typeof name !== "string") {
    return "OP";
  }
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) {
    return "OP";
  }
  if (parts.length === 1) {
    return parts[0].slice(0, 2).toUpperCase();
  }
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function SidebarContent({
  navItems,
  user,
  onSignOut,
  onNavigate,
  showCloseButton = false,
  onClose,
  closeButtonRef = null,
}) {
  const isRider = user?.role === "rider";
  const sectionHeading = isRider ? "Delivery Portal" : "Operations";
  const roleLabel = isRider ? "Rider" : "Admin";
  const roleBadgeStyle = isRider
    ? {
        backgroundColor: "var(--color-status-picked-bg)",
        borderColor: "var(--color-status-picked-border)",
        color: "var(--color-status-picked-text)",
      }
    : {
        backgroundColor: "var(--color-primary-soft)",
        borderColor: "var(--color-status-assigned-border)",
        color: "var(--color-primary-soft-text)",
      };

  return (
    <div className="flex h-full flex-col border-r border-border bg-surface">
      <div className="flex min-h-[60px] items-center justify-between gap-2 border-b border-border px-4">
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-primary text-on-primary shadow-xs">
            <Package size={18} weight="bold" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <p className="truncate text-[11px] font-semibold tracking-wide text-text-muted">
              BeRAM Pvt Ltd
            </p>
            <p className="text-xs font-bold leading-tight tracking-tight text-text">
              Delivery Management Console
            </p>
          </div>
        </div>
        {showCloseButton ? (
          <button
            ref={closeButtonRef}
            type="button"
            onClick={onClose}
            aria-label="Close navigation"
            className="inline-flex h-11 w-11 items-center justify-center rounded-md text-text-muted transition-colors hover:bg-surface-muted hover:text-text lg:hidden"
          >
            <X size={20} weight="regular" aria-hidden="true" />
          </button>
        ) : null}
      </div>

      <nav
        aria-label="Primary navigation"
        className="flex-1 overflow-y-auto px-3 py-4"
      >
        <p className="px-3 pb-2 text-[10px] font-bold uppercase tracking-widest text-text-muted">
          {sectionHeading}
        </p>
        <div className="space-y-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                onClick={onNavigate}
                className={({ isActive }) =>
                  `relative flex min-h-11 items-center justify-between gap-3 rounded-md px-3 py-2 text-sm transition-colors duration-150 ${
                    isActive
                      ? "bg-primary-soft font-semibold text-primary-soft-text"
                      : "font-medium text-text-secondary hover:bg-surface-muted hover:text-text active:bg-surface-tint"
                  }`
                }
              >
                {({ isActive }) => (
                  <>
                    {isActive ? (
                      <span
                        className="absolute inset-y-2 left-0 w-1 rounded-r bg-primary"
                        aria-hidden="true"
                      />
                    ) : null}
                    <span className="flex min-w-0 items-center gap-3">
                      {Icon ? (
                        <Icon
                          size={18}
                          weight="regular"
                          className="shrink-0"
                          aria-hidden="true"
                        />
                      ) : null}
                      <span className="truncate">{item.label}</span>
                    </span>
                    {item.badge !== undefined && item.badge !== null ? (
                      <span className="tabular-data rounded-sm border border-border bg-surface px-1.5 py-0.5 text-[11px] font-semibold text-text-secondary">
                        {item.badge}
                      </span>
                    ) : null}
                  </>
                )}
              </NavLink>
            );
          })}
        </div>
      </nav>

      <div className="border-t border-border p-3">
        <div className="rounded-lg border border-border bg-bg p-3">
          <div className="flex items-center gap-2.5">
            <div
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md border text-xs font-bold"
              style={roleBadgeStyle}
              aria-hidden="true"
            >
              {getUserInitials(user?.name)}
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-1.5">
                <p className="truncate text-xs font-semibold text-text">
                  {user?.name || "Operations User"}
                </p>
                <span
                  className="shrink-0 rounded-sm border px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide"
                  style={roleBadgeStyle}
                >
                  {roleLabel}
                </span>
              </div>
              <p className="truncate text-[11px] text-text-muted">
                {user?.email || "Not signed in"}
              </p>
            </div>
          </div>
          {onSignOut ? (
            <button
              type="button"
              onClick={onSignOut}
              className="mt-3 flex min-h-10 w-full items-center justify-center gap-1.5 rounded-md border border-border-strong bg-surface px-3 py-1.5 text-xs font-semibold text-text-secondary transition-colors hover:bg-surface-muted hover:text-text active:bg-surface-tint"
            >
              <SignOut size={15} weight="regular" aria-hidden="true" />
              <span>Sign Out</span>
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}

export default function Sidebar({
  navItems,
  user,
  onSignOut = null,
  isMobileOpen = false,
  onCloseMobile,
  returnFocusRef = null,
}) {
  const closeButtonRef = useRef(null);
  const wasMobileOpenRef = useRef(false);

  useEffect(() => {
    if (isMobileOpen) {
      wasMobileOpenRef.current = true;
      closeButtonRef.current?.focus();

      function handleKeyDown(event) {
        if (event.key === "Escape") {
          onCloseMobile?.();
        }
      }

      window.addEventListener("keydown", handleKeyDown);
      return () => window.removeEventListener("keydown", handleKeyDown);
    }

    if (wasMobileOpenRef.current) {
      wasMobileOpenRef.current = false;
      returnFocusRef?.current?.focus();
    }

    return undefined;
  }, [isMobileOpen, onCloseMobile, returnFocusRef]);

  return (
    <>
      <aside className="hidden lg:fixed lg:inset-y-0 lg:left-0 lg:z-20 lg:block lg:w-60">
        <SidebarContent navItems={navItems} user={user} onSignOut={onSignOut} />
      </aside>

      {isMobileOpen ? (
        <div
          className="fixed inset-0 z-40 flex lg:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Mobile navigation"
        >
          <button
            type="button"
            aria-label="Close navigation backdrop"
            onClick={onCloseMobile}
            className="fixed inset-0 bg-text/40 transition-opacity"
          />
          <div className="relative z-50 w-72 max-w-[85vw]">
            <SidebarContent
              navItems={navItems}
              user={user}
              onSignOut={onSignOut}
              onNavigate={onCloseMobile}
              showCloseButton
              onClose={onCloseMobile}
              closeButtonRef={closeButtonRef}
            />
          </div>
        </div>
      ) : null}
    </>
  );
}
