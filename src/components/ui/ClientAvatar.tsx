export type ClientAvatarVariant = 'sage' | 'peach' | 'lime' | 'sky' | 'lavender';

const AVATAR_VARIANTS: readonly ClientAvatarVariant[] = [
  'sage',
  'peach',
  'lime',
  'sky',
  'lavender',
];

const VARIANT_BG: Record<ClientAvatarVariant, string> = {
  sage: 'var(--dash-avatar-sage-muted)',
  peach: 'var(--dash-avatar-peach)',
  lime: 'var(--dash-avatar-lime)',
  sky: 'var(--dash-avatar-sky)',
  lavender: 'var(--dash-avatar-lavender)',
};

export function pickClientAvatarVariant(index: number): ClientAvatarVariant {
  const safeIndex = Math.abs(Math.trunc(index)) % AVATAR_VARIANTS.length;
  return AVATAR_VARIANTS[safeIndex]!;
}

export function ClientAvatar({
  name,
  index = 0,
  variant,
  selected = false,
  className = '',
}: {
  name: string;
  index?: number;
  variant?: ClientAvatarVariant;
  selected?: boolean;
  className?: string;
}) {
  const initial = name.trim().charAt(0).toUpperCase() || '?';
  const resolvedVariant = variant ?? pickClientAvatarVariant(index);
  const backgroundColor =
    selected && resolvedVariant === 'sage'
      ? 'var(--dash-avatar-sage)'
      : VARIANT_BG[resolvedVariant];

  return (
    <span
      aria-hidden="true"
      className={`dash-avatar ${className}`.trim()}
      style={{ backgroundColor }}
    >
      {initial}
    </span>
  );
}
