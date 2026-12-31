import type { Checklist, ProjectType } from './types';
import { design } from './design';
import { video } from './video';
import { website } from './website';

const checklists: Record<ProjectType, Checklist> = { website, design, video };

export const getChecklist = (type: ProjectType): Checklist => checklists[type];
export type { Checklist, ProjectType } from './types';
