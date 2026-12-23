import { handleUserAuthRequest } from './_lib/userAuthCore.ts';
import type { HttpLikeRequest, HttpLikeResponse } from './_lib/syncCore.ts';

export default async function handler(
  req: HttpLikeRequest,
  res: HttpLikeResponse
): Promise<void> {
  await handleUserAuthRequest(req, res);
}
