export type ReceiptCounts = { recipients?: number; delivered?: number; seen?: number };
export function receiptState({
  recipients = 0,
  delivered = 0,
  seen = 0,
}: ReceiptCounts): 'sent' | 'delivered' | 'read' {
  if (recipients > 0 && delivered >= recipients) return seen >= recipients ? 'read' : 'delivered';
  return 'sent';
}
export function MessageReceipt({ counts }: { counts: ReceiptCounts }) {
  const state = receiptState(counts);
  const label = state === 'read' ? 'Read' : state === 'delivered' ? 'Delivered' : 'Sent';
  return (
    <span
      className={`message-receipt is-${state}`}
      role="img"
      aria-label={label}
      title={
        state === 'read'
          ? 'Read by everyone'
          : state === 'delivered'
            ? 'Delivered to everyone'
            : 'Sent'
      }
    >
      <svg
        width="22"
        height="16"
        viewBox="0 0 24 16"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="m2 8 4 4L16 2" />
        {state !== 'sent' && <path d="m11 10 2 2L23 2" />}
      </svg>
    </span>
  );
}
