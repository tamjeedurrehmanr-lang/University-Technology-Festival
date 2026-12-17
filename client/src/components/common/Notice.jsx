import { X } from 'lucide-react';

export default function Notice({ message, type = 'error', onDismiss }) {
  if (!message) return null;
  return (
    <div className={`notice notice-${type}`} role="status">
      <span>{message}</span>
      {onDismiss && <button onClick={onDismiss} aria-label="Dismiss"><X size={16} /></button>}
    </div>
  );
}
