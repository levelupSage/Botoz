/** Color the status being displayed, without changing the underlying order state. */
export function orderStatusClass(status: string | null | undefined): string {
  const value = (status ?? '').trim().toUpperCase().replace(/[\s-]+/g, '_');
  if (value === 'PENDING' || value === 'PENDING_ORDER') return 'status-pending';
  if (value === 'IN_PROGRESS' || value === 'PROCESSING') return 'status-progress';
  if (value === 'DISPATCHED' || value === 'DELIVERED') return 'status-dispatched';
  if (value === 'BOOKED' || value === 'CONFIRMED' || value === 'SUBMITTED' || value === 'RECEIVED') return 'status-booked';
  return 'status-neutral';
}
