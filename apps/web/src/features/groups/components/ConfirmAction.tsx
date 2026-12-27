import { useEffect, useRef } from 'react';

export function ConfirmAction({
  title,
  children,
  label,
  pending,
  onConfirm,
  onClose,
}: {
  title: string;
  children: React.ReactNode;
  label: string;
  pending: boolean;
  onConfirm: () => void;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  return (
    <dialog
      ref={dialog}
      className="kg-modal kg-confirm"
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        if (!pending) onClose();
      }}
    >
      <h2>{title}</h2>
      <p>{children}</p>
      <div className="kg-row kg-mt">
        <button
          autoFocus
          type="button"
          className="kg-btn kg-btn-secondary"
          disabled={pending}
          onClick={onClose}
        >
          Keep as is
        </button>
        <button
          type="button"
          className="kg-btn kg-btn-danger"
          disabled={pending}
          onClick={onConfirm}
        >
          {pending ? 'Please wait...' : label}
        </button>
      </div>
    </dialog>
  );
}
