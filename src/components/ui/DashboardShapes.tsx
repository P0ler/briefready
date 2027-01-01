/**
 * Decorative geometric shape clusters for the approved BriefReady client dashboard.
 * Pure presentational SVGs marked aria-hidden so they never clutter assistive technology.
 */

export function SidebarShapeCluster({ className = '' }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      viewBox="0 0 276 156"
      fill="none"
      className={`pointer-events-none block h-auto w-full select-none ${className}`.trim()}
    >
      {/* Left sage quarter-circle */}
      <path d="M0 24C44 24 72 56 72 104H0V24Z" fill="var(--dash-shape-sage)" />
      {/* Lower-left warm peach arc */}
      <path d="M0 104C38 104 72 126 72 156H0V104Z" fill="var(--dash-shape-peach)" />
      {/* Center lime petal/leaf */}
      <path
        d="M72 156C72 98 104 54 148 54C160 54 170 60 172 72C174 114 134 156 72 156Z"
        fill="var(--dash-shape-lime)"
      />
      {/* Right coral triangle */}
      <path d="M168 96L268 18V96H168Z" fill="var(--dash-shape-coral)" />
      {/* Bottom-right soft sky circle */}
      <circle cx="212" cy="136" r="40" fill="var(--dash-shape-sky)" />
    </svg>
  );
}

export function DashboardHeroShapes({ className = '' }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      viewBox="0 0 212 124"
      fill="none"
      className={`pointer-events-none block h-auto w-full select-none ${className}`.trim()}
    >
      {/* Lime quarter-circle */}
      <path d="M4 96C4 46 38 14 82 14V96H4Z" fill="var(--dash-shape-lime)" />
      {/* Coral circle */}
      <circle cx="118" cy="36" r="28" fill="var(--dash-shape-coral)" />
      {/* Soft sky-blue rounded block */}
      <path
        d="M140 58H198C204.627 58 210 63.3726 210 70V122H140V58Z"
        fill="var(--dash-shape-sky)"
      />
    </svg>
  );
}
