import { handleSyncRequest } from './_lib/syncCore.ts';
import type { HttpLikeRequest, HttpLikeResponse } from './_lib/syncCore.ts';

export default async function handler(req: HttpLikeRequest, res: HttpLikeResponse) {
  return handleSyncRequest(req, res);
}
