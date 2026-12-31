import { handleAnalyse } from '@/lib/server/analyse';

export const maxDuration = 60;

export function POST(request: Request): Promise<Response> {
  return handleAnalyse(request);
}
