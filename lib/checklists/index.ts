import type { Checklist, ProjectType } from '@/lib/schema';
import { design } from './design';
import { video } from './video';
import { website } from './website';

const checklists: Record<ProjectType, Checklist> = { website, design, video };

export function getChecklist(type: ProjectType): Checklist {
  return checklists[type];
}
