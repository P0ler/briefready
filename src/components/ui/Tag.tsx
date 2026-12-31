export type Category = 'confirmed' | 'unclear' | 'missing' | 'excluded' | 'suggested';

export const CATEGORY_LABEL: Record<Category, string> = {
  confirmed: 'Confirmed',
  unclear: 'Unclear',
  missing: 'Missing',
  excluded: 'Excluded',
  suggested: 'Suggested',
};

export function Tag({ category }: { category: Category }) {
  return <span className={`tag cat-${category}`}>{CATEGORY_LABEL[category]}</span>;
}
