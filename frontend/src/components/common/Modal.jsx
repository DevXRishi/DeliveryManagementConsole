import { useEffect, useId, useRef } from "react";
import { X } from "@phosphor-icons/react";

export default function Modal({
  isOpen,
  onClose,
  title,
  description = "",
  isBusy = false,
  maxWidthClass = "max-w-lg",
  children,
}) {
  const titleId = useId();
  const descId = useId();
  const closeButtonRef = useRef(null);

  useEffect(() => {
    if (!isOpen) {
      return undefined;
    }

    const previousFocusedElement = document.activeElement;
    closeButtonRef.current?.focus();

    function handleKeyDown(event) {
      if (event.key === "Escape" && !isBusy) {
        onClose?.();
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      if (previousFocusedElement instanceof HTMLElement) {
        previousFocusedElement.focus();
      }
    };
  }, [isOpen, isBusy, onClose]);

  if (!isOpen) {
    return null;
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      aria-describedby={description ? descId : undefined}
    >
      <button
        type="button"
        aria-label="Close modal backdrop"
        disabled={isBusy}
        onClick={() => {
          if (!isBusy) {
            onClose?.();
          }
        }}
        className="fixed inset-0 bg-text/45 transition-opacity"
      />

      <div
        className={`relative z-10 w-full ${maxWidthClass} max-h-[90vh] overflow-y-auto rounded-xl border border-border bg-surface shadow-lg`}
      >
        <div className="flex items-start justify-between gap-3 border-b border-border px-5 py-4">
          <div className="min-w-0">
            <h2 id={titleId} className="text-base font-bold text-text">
              {title}
            </h2>
            {description ? (
              <p id={descId} className="mt-1 text-xs text-text-muted">
                {description}
              </p>
            ) : null}
          </div>
          <button
            ref={closeButtonRef}
            type="button"
            disabled={isBusy}
            onClick={onClose}
            aria-label="Close modal"
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-md text-text-muted transition-colors hover:bg-surface-muted hover:text-text disabled:opacity-50"
          >
            <X size={18} weight="regular" aria-hidden="true" />
          </button>
        </div>

        <div className="p-5">{children}</div>
      </div>
    </div>
  );
}
