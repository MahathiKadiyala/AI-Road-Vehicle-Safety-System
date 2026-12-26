import React from 'react';

interface StatusBadgeProps {
  status: string;
  variant?: 'success' | 'warning' | 'danger' | 'info' | 'neutral';
  pulse?: boolean;
}

export const StatusBadge: React.FC<StatusBadgeProps> = ({
  status,
  variant = 'neutral',
  pulse = false
}) => {
  const variantStyles = {
    success: 'ui-status-success',
    warning: 'ui-status-warning',
    danger: 'ui-status-danger',
    info: 'ui-status-info',
    neutral: 'ui-status-neutral',
  };

  const dotColors = {
    success: 'bg-emerald-500',
    warning: 'bg-amber-500',
    danger: 'bg-rose-500',
    info: 'bg-sky-500',
    neutral: 'bg-slate-400'
  };

  return (
    <span className={`ui-status-badge ${variantStyles[variant]}`}>
      <span className={`h-2 w-2 shrink-0 rounded-full ${dotColors[variant]} ${pulse ? 'animate-pulse' : ''}`} />
      {status}
    </span>
  );
};
