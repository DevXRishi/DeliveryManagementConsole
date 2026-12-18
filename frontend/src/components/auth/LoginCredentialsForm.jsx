import { useEffect, useRef, useState } from "react";
import { Eye, EyeSlash, WarningCircle } from "@phosphor-icons/react";

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function validateLoginInputs(email, password) {
  const errors = {};
  const normalizedEmail = email.trim();

  if (!normalizedEmail) {
    errors.email = "Email is required";
  } else if (normalizedEmail.length > 255 || !EMAIL_REGEX.test(normalizedEmail)) {
    errors.email = "Enter a valid email address";
  }

  if (!password) {
    errors.password = "Password is required";
  } else if (password.length > 128) {
    errors.password = "Password must not exceed 128 characters";
  }

  return errors;
}

export default function LoginCredentialsForm({
  submitLabel,
  emailPlaceholder,
  bannerMessage,
  isMismatchError = false,
  mismatchTargetLabel = "",
  onSwitchWorkspaceOnMismatch = null,
  onClearExternalNotice,
  onAuthenticate,
}) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [fieldErrors, setFieldErrors] = useState({});
  const [submitError, setSubmitError] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  const errorBannerRef = useRef(null);
  const activeBanner = submitError || bannerMessage || "";

  useEffect(() => {
    if (submitError && errorBannerRef.current) {
      errorBannerRef.current.focus();
    }
  }, [submitError]);

  async function handleSubmit(event) {
    event.preventDefault();
    setSubmitError("");
    onClearExternalNotice?.();

    const validationErrors = validateLoginInputs(email, password);
    if (Object.keys(validationErrors).length > 0) {
      setFieldErrors(validationErrors);
      setSubmitError("Please correct the highlighted fields and try again.");
      return;
    }

    setFieldErrors({});
    setIsSubmitting(true);

    try {
      await onAuthenticate({
        email: email.trim(),
        password,
      });
    } catch (error) {
      setSubmitError(error?.message || "Unable to sign in. Please try again.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div>
      {activeBanner ? (
        <div
          ref={errorBannerRef}
          role="alert"
          tabIndex={-1}
          className="mt-5 rounded-lg border px-3.5 py-3 text-xs"
          style={{
            backgroundColor: "var(--color-status-cancelled-bg)",
            borderColor: "var(--color-status-cancelled-border)",
            color: "var(--color-status-cancelled-text)",
          }}
        >
          <div className="flex items-start gap-2.5">
            <WarningCircle
              size={16}
              weight="regular"
              className="mt-0.5 shrink-0"
              aria-hidden="true"
            />
            <div className="space-y-2">
              <p className="leading-relaxed font-medium">{activeBanner}</p>
              {isMismatchError && onSwitchWorkspaceOnMismatch ? (
                <button
                  type="button"
                  onClick={() => {
                    setSubmitError("");
                    onSwitchWorkspaceOnMismatch();
                  }}
                  className="inline-flex min-h-8 items-center rounded border border-current/30 bg-white px-2.5 py-1 text-[11px] font-semibold transition-colors hover:bg-surface-muted"
                >
                  {mismatchTargetLabel}
                </button>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}

      <form onSubmit={handleSubmit} noValidate className="mt-5 space-y-4">
        <div>
          <label
            htmlFor="login-email"
            className="block text-xs font-semibold text-text"
          >
            Email address
          </label>
          <input
            id="login-email"
            name="email"
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(event) => {
              setEmail(event.target.value);
              if (fieldErrors.email) {
                setFieldErrors((prev) => ({ ...prev, email: "" }));
              }
            }}
            aria-invalid={Boolean(fieldErrors.email)}
            aria-describedby={
              fieldErrors.email ? "login-email-error" : undefined
            }
            placeholder={emailPlaceholder}
            className={`mt-1.5 block min-h-11 w-full rounded-md border bg-surface px-3.5 py-2 text-sm text-text transition-colors placeholder:text-text-muted/60 hover:border-text-muted ${
              fieldErrors.email ? "border-destructive" : "border-border-strong"
            }`}
          />
          {fieldErrors.email ? (
            <p
              id="login-email-error"
              className="mt-1.5 text-xs font-medium text-destructive"
            >
              {fieldErrors.email}
            </p>
          ) : null}
        </div>

        <div>
          <label
            htmlFor="login-password"
            className="block text-xs font-semibold text-text"
          >
            Password
          </label>
          <div className="relative mt-1.5">
            <input
              id="login-password"
              name="password"
              type={showPassword ? "text" : "password"}
              autoComplete="current-password"
              required
              value={password}
              onChange={(event) => {
                setPassword(event.target.value);
                if (fieldErrors.password) {
                  setFieldErrors((prev) => ({ ...prev, password: "" }));
                }
              }}
              aria-invalid={Boolean(fieldErrors.password)}
              aria-describedby={
                fieldErrors.password ? "login-password-error" : undefined
              }
              placeholder="Enter your password"
              className={`block min-h-11 w-full rounded-md border bg-surface py-2 pr-12 pl-3.5 text-sm text-text transition-colors placeholder:text-text-muted/60 hover:border-text-muted ${
                fieldErrors.password
                  ? "border-destructive"
                  : "border-border-strong"
              }`}
            />
            <button
              type="button"
              onClick={() => setShowPassword((prev) => !prev)}
              aria-label={showPassword ? "Hide password" : "Show password"}
              aria-pressed={showPassword}
              className="absolute inset-y-0 right-0 inline-flex w-11 items-center justify-center rounded-r-md text-text-muted transition-colors hover:text-text"
            >
              {showPassword ? (
                <EyeSlash size={18} weight="regular" aria-hidden="true" />
              ) : (
                <Eye size={18} weight="regular" aria-hidden="true" />
              )}
            </button>
          </div>
          {fieldErrors.password ? (
            <p
              id="login-password-error"
              className="mt-1.5 text-xs font-medium text-destructive"
            >
              {fieldErrors.password}
            </p>
          ) : null}
        </div>

        <button
          type="submit"
          disabled={isSubmitting}
          className="inline-flex min-h-11 w-full items-center justify-center rounded-md bg-primary px-4 py-2.5 text-sm font-semibold text-on-primary transition-colors hover:bg-primary-hover active:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-65"
        >
          {isSubmitting ? "Verifying credentials..." : submitLabel}
        </button>
      </form>
    </div>
  );
}
