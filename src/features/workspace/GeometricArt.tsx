'use client';

/**
 * Pure declarative SVG geometric compositions matching BriefReady's Bauhaus
 * landing page identity. All artwork is purely decorative (`aria-hidden="true"`),
 * static, and uses the exact approved brand palette.
 */

/**
 * 5-shape horizontal modular composition rendered beside the liquid navigation
 * on desktop viewports:
 *   1. Full circle     — Electric lime (#C4F042)
 *   2. Square          — Warm coral    (#FA8F65)
 *   3. Quarter-circle  — Sky blue      (#BCE6FA)
 *   4. Arch            — Soft apricot  (#F3BC76)
 *   5. Diamond         — Sage green    (#A8C3A8)
 */
export function NavGeometricStrip({
  integrated = false,
}: {
  integrated?: boolean;
} = {}) {
  return (
    <div
      aria-hidden="true"
      className={
        integrated
          ? 'hidden shrink-0 items-center pr-1.5 lg:flex'
          : 'hidden shrink-0 items-center lg:flex'
      }
    >
      <svg
        viewBox="0 0 250 50"
        className={
          integrated
            ? 'block h-[36px] w-[180px] xl:h-[40px] xl:w-[200px]'
            : 'block h-[46px] w-[230px] xl:h-[50px] xl:w-[250px]'
        }
        focusable="false"
      >
        {/* 1. Full circle — Electric lime */}
        <circle cx="25" cy="25" r="25" fill="#C4F042" />
        {/* 2. Square — Warm coral */}
        <rect x="50" y="0" width="50" height="50" fill="#FA8F65" />
        {/* 3. Quarter-circle — Sky blue (flat top & left, curved bottom-right) */}
        <path d="M 100 0 L 150 0 A 50 50 0 0 1 100 50 Z" fill="#BCE6FA" />
        {/* 4. Arch — Soft apricot (rounded top, flat bottom) */}
        <path
          d="M 150 50 L 150 25 A 25 25 0 0 1 200 25 L 200 50 Z"
          fill="#F3BC76"
        />
        {/* 5. Diamond — Sage green */}
        <polygon points="225,0 250,25 225,50 200,25" fill="#A8C3A8" />
      </svg>
    </div>
  );
}

/**
 * Right-edge vertical 2-shape geometric artwork for the Confirmed, Unclear,
 * and Missing carousel cards. Uses exact 1:2 aspect ratio (`38x76`) so each
 * geometric motif preserves crisp 1:1 proportions inside the 68px compact card.
 */
export function CategoryCardArtwork({
  category,
}: {
  category: 'confirmed' | 'unclear' | 'missing';
}) {
  if (category === 'confirmed') {
    return (
      <svg
        aria-hidden="true"
        viewBox="0 0 38 76"
        className="br-cat-art"
        focusable="false"
      >
        {/* Upper: Electric lime full circle with charcoal checkmark */}
        <circle cx="19" cy="19" r="18.5" fill="#C4F042" />
        <path
          d="M 12 19.5 L 16.8 24.3 L 26.5 14"
          fill="none"
          stroke="#1A1B1F"
          strokeWidth="2.4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        {/* Lower: Sage green quarter-circle (curved lower-left edge) */}
        <path
          d="M 0 38 L 38 38 L 38 76 A 38 38 0 0 1 0 38 Z"
          fill="#A8C3A8"
        />
      </svg>
    );
  }

  if (category === 'unclear') {
    return (
      <svg
        aria-hidden="true"
        viewBox="0 0 38 76"
        className="br-cat-art"
        focusable="false"
      >
        {/* Upper: Soft apricot arch (rounded top, flat bottom) with charcoal question mark */}
        <path
          d="M 0 38 L 0 19 A 19 19 0 0 1 38 19 L 38 38 Z"
          fill="#F3BC76"
        />
        <path
          d="M 14.8 18 C 14.8 15.3 16.7 13.6 19.2 13.6 C 21.7 13.6 23.4 15.1 23.4 17.3 C 23.4 19.2 22.1 20.2 20.6 21.2 C 19.6 21.9 19.1 22.6 19.1 24.1"
          fill="none"
          stroke="#1A1B1F"
          strokeWidth="2.3"
          strokeLinecap="round"
        />
        <circle cx="19.1" cy="28.4" r="1.45" fill="#1A1B1F" />
        {/* Lower: Lemon yellow quarter-circle (curved lower-left edge) */}
        <path
          d="M 0 38 L 38 38 L 38 76 A 38 38 0 0 1 0 38 Z"
          fill="#E0F45E"
        />
      </svg>
    );
  }

  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 38 76"
      className="br-cat-art"
      focusable="false"
    >
      {/* Upper: Warm coral diamond with charcoal exclamation mark */}
      <polygon points="19,0.5 37.5,19 19,37.5 0.5,19" fill="#FA8F65" />
      <line
        x1="19"
        y1="11.5"
        x2="19"
        y2="21.2"
        stroke="#1A1B1F"
        strokeWidth="2.4"
        strokeLinecap="round"
      />
      <circle cx="19" cy="25.6" r="1.5" fill="#1A1B1F" />
      {/* Lower: Sky blue quarter-circle (curved lower-left edge) */}
      <path
        d="M 0 38 L 38 38 L 38 76 A 38 38 0 0 1 0 38 Z"
        fill="#BCE6FA"
      />
    </svg>
  );
}
