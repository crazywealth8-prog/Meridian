import { handleAiRequest } from './_lib/aiCore.ts';
import type { HttpLikeRequest, HttpLikeResponse } from './_lib/syncCore.ts';

export default async function handler(req: HttpLikeRequest, res: HttpLikeResponse) {
  return handleAiRequest(req, res);
}
