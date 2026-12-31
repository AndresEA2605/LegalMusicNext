"use client";

import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

const modalStack: symbol[] = [];

function getFocusableElements(container: HTMLElement): HTMLElement[] {
  const selector = [
    "a[href]",
    "button:not(:disabled)",
    "input:not(:disabled):not([type='hidden'])",
    "select:not(:disabled)",
    "textarea:not(:disabled)",
    "[tabindex]:not([tabindex='-1'])",
  ].join(",");

  return Array.from(container.querySelectorAll<HTMLElement>(selector)).filter((element) => {
    if (element.closest("[hidden], [inert]")) return false;
    const style = window.getComputedStyle(element);
    if (style.display === "none" || style.visibility === "hidden") return false;
    return element.getClientRects().length > 0;
  });
}

export type AccessibleModalProps = {
  open?: boolean;
  onClose: () => void;
  closeDisabled?: boolean;
  labelledBy?: string;
  ariaLabel?: string;
  describedBy?: string;
  backdropClassName?: string;
  dialogClassName?: string;
  role?: "dialog" | "alertdialog";
  portal?: boolean;
  children: ReactNode;
};

/** Accessible modal wrapper with modal-stack Escape handling, Tab focus trap, and focus restoration. */
export function AccessibleModal({
  open = true,
  onClose,
  closeDisabled = false,
  labelledBy,
  ariaLabel,
  describedBy,
  backdropClassName = "modal-backdrop",
  dialogClassName = "workflow-editor",
  role = "dialog",
  portal = false,
  children,
}: AccessibleModalProps) {
  const dialogRef = useRef<HTMLElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);
  const closeDisabledRef = useRef(closeDisabled);
  onCloseRef.current = onClose;
  closeDisabledRef.current = closeDisabled;

  useEffect(() => {
    if (!open) return;
    const modalToken = Symbol("accessible-modal");
    modalStack.push(modalToken);
    previousFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;

    const frame = window.requestAnimationFrame(() => {
      const dialog = dialogRef.current;
      if (!dialog) return;
      if (!dialog.contains(document.activeElement)) {
        dialog.focus({ preventScroll: true });
      }
    });

    const handleKeyDown = (event: KeyboardEvent) => {
      if (modalStack[modalStack.length - 1] !== modalToken) return;
      const dialog = dialogRef.current;
      if (!dialog) return;

      if (event.key === "Escape") {
        if (!closeDisabledRef.current) {
          event.preventDefault();
          event.stopPropagation();
          onCloseRef.current();
        }
        return;
      }

      if (event.key !== "Tab") return;
      const focusables = getFocusableElements(dialog);
      if (focusables.length === 0) {
        event.preventDefault();
        dialog.focus({ preventScroll: true });
        return;
      }

      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const active = document.activeElement as HTMLElement | null;

      if (event.shiftKey) {
        if (!active || !dialog.contains(active) || active === first || active === dialog) {
          event.preventDefault();
          last.focus();
        }
      } else if (!active || !dialog.contains(active) || active === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener("keydown", handleKeyDown, true);

    return () => {
      window.cancelAnimationFrame(frame);
      document.removeEventListener("keydown", handleKeyDown, true);
      const index = modalStack.lastIndexOf(modalToken);
      if (index !== -1) modalStack.splice(index, 1);

      const previous = previousFocusRef.current;
      if (previous && previous.isConnected) {
        window.requestAnimationFrame(() => {
          previous.focus({ preventScroll: true });
        });
      }
    };
  }, [open]);

  if (!open) return null;

  const content = (
    <div
      className={backdropClassName}
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !closeDisabled) {
          onClose();
        }
      }}
    >
      <section
        ref={dialogRef}
        className={dialogClassName}
        role={role}
        aria-modal="true"
        aria-labelledby={labelledBy}
        aria-label={labelledBy ? undefined : ariaLabel}
        aria-describedby={describedBy}
        tabIndex={-1}
        onClick={(event) => event.stopPropagation()}
      >
        {children}
      </section>
    </div>
  );

  if (portal && typeof document !== "undefined") {
    return createPortal(content, document.body);
  }
  return content;
}

export type ConfirmDialogOptions = {
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: "danger" | "default";
};

type PendingConfirm = ConfirmDialogOptions & {
  resolve: (confirmed: boolean) => void;
};

/** Hook returning an imperative async confirm requester backed by an accessible alertdialog. */
export function useConfirmDialog() {
  const [pending, setPending] = useState<PendingConfirm | null>(null);
  const pendingRef = useRef<PendingConfirm | null>(null);
  const openedAtRef = useRef(0);
  const cancelRef = useRef<HTMLButtonElement | null>(null);
  const titleId = useId();
  const descriptionId = useId();

  useEffect(() => {
    pendingRef.current = pending;
  }, [pending]);

  useEffect(() => () => {
    pendingRef.current?.resolve(false);
  }, []);

  useEffect(() => {
    if (!pending) return;
    openedAtRef.current = Date.now();
    const frame = window.requestAnimationFrame(() => {
      cancelRef.current?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [pending]);

  const settle = useCallback((confirmed: boolean) => {
    if (confirmed && Date.now() - openedAtRef.current < 350) return;
    setPending((current) => {
      if (current) current.resolve(confirmed);
      return null;
    });
  }, []);

  const requestConfirm = useCallback((options: ConfirmDialogOptions) => new Promise<boolean>((resolve) => {
    openedAtRef.current = Date.now();
    setPending((previous) => {
      if (previous) previous.resolve(false);
      return { ...options, resolve };
    });
  }), []);

  const confirmDialog = pending ? (
    <AccessibleModal
      open
      portal
      role="alertdialog"
      backdropClassName="modal-backdrop confirm-backdrop"
      dialogClassName="confirm-dialog"
      labelledBy={titleId}
      describedBy={descriptionId}
      onClose={() => settle(false)}
    >
      <div className="confirm-dialog-copy">
        <h3 id={titleId}>{pending.title}</h3>
        <p id={descriptionId}>{pending.description}</p>
      </div>
      <div className="confirm-dialog-actions">
        <button ref={cancelRef} type="button" className="secondary-button" onClick={() => settle(false)}>
          {pending.cancelLabel ?? "Cancelar"}
        </button>
        <button
          type="button"
          className={pending.tone === "danger" ? "danger-button" : "primary-button"}
          onClick={() => settle(true)}
        >
          {pending.confirmLabel ?? "Confirmar"}
        </button>
      </div>
    </AccessibleModal>
  ) : null;

  return { requestConfirm, confirmDialog };
}
