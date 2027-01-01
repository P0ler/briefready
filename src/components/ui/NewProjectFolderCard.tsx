'use client';

export function NewProjectFolderCard({
  onClick,
  label = 'New project',
  disabled = false,
  className = '',
}: {
  onClick: () => void;
  label?: string;
  disabled?: boolean;
  className?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`dash-new-folder ${className}`.trim()}
    >
      <span className="dash-new-folder-tab" aria-hidden="true">
        <span className="dash-new-folder-tab-mask" />
      </span>
      <span className="dash-new-folder-body">
        <svg
          aria-hidden="true"
          width="24"
          height="24"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.9"
          strokeLinecap="round"
        >
          <path d="M12 5v14M5 12h14" />
        </svg>
        <span className="text-[15.5px] font-semibold tracking-[-0.01em]">
          {label}
        </span>
      </span>
    </button>
  );
}
