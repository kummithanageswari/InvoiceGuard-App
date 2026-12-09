import {
  AlertTriangleIcon,
  CheckCircle2Icon,
  CopyIcon,
  FileCheckIcon,
  PauseCircleIcon,
  XCircleIcon,
} from '@/components/Icons';
import type { InvoiceStatus } from '@/types/invoice.types';

const STATUS_CONFIG: Record<
  InvoiceStatus,
  {
    label: string;
    containerClass: string;
    iconClass: string;
  }
> = {
  READY_FOR_REVIEW: {
    label: 'Ready for Review',
    containerClass: 'bg-primary-container text-on-primary-container border border-outline',
    iconClass: 'text-primary',
  },
  NEEDS_REVIEW: {
    label: 'Needs Review',
    containerClass: 'bg-warning-container text-on-warning-container border border-outline',
    iconClass: 'text-warning',
  },
  POSSIBLE_DUPLICATE: {
    label: 'Possible Duplicate',
    containerClass: 'bg-warning-container text-on-warning-container border border-outline',
    iconClass: 'text-warning',
  },
  BLOCKED: {
    label: 'Blocked',
    containerClass: 'bg-error-container text-on-error-container border border-outline',
    iconClass: 'text-error',
  },
  REVIEWED: {
    label: 'Reviewed',
    containerClass: 'bg-success-container text-on-success-container border border-outline',
    iconClass: 'text-success',
  },
  ON_HOLD: {
    label: 'On Hold',
    containerClass: 'bg-surface-container text-on-surface border border-outline',
    iconClass: 'text-on-surface-variant',
  },
};

export function formatStatusLabel(status: InvoiceStatus): string {
  return STATUS_CONFIG[status].label;
}

export function StatusBadge({ status }: { status: InvoiceStatus }) {
  const cfg = STATUS_CONFIG[status];

  const renderIcon = () => {
    const cls = `w-3.5 h-3.5 shrink-0 ${cfg.iconClass}`;
    switch (status) {
      case 'READY_FOR_REVIEW':
        return <FileCheckIcon className={cls} />;
      case 'NEEDS_REVIEW':
        return <AlertTriangleIcon className={cls} />;
      case 'POSSIBLE_DUPLICATE':
        return <CopyIcon className={cls} />;
      case 'BLOCKED':
        return <XCircleIcon className={cls} />;
      case 'REVIEWED':
        return <CheckCircle2Icon className={cls} />;
      case 'ON_HOLD':
        return <PauseCircleIcon className={cls} />;
    }
  };

  return (
    <span
      role="status"
      className={`inline-flex items-center gap-xs px-sm py-xs rounded-sm whitespace-nowrap ${cfg.containerClass}`}
    >
      {renderIcon()}
      <span className="font-label text-label-sm">{cfg.label}</span>
    </span>
  );
}
