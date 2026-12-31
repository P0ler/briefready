import { handleReply } from '@/lib/server/reply';

export const maxDuration = 60;

export function POST(request: Request): Promise<Response> {
  return handleReply(request);
}
