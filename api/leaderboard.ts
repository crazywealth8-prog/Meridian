import { handleLeaderboardRequest } from './_lib/leaderboardCore.ts';
import type { HttpLikeRequest, HttpLikeResponse } from './_lib/syncCore.ts';

export default async function handler(req: HttpLikeRequest, res: HttpLikeResponse) {
  return handleLeaderboardRequest(req, res);
}
