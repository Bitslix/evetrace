import "server-only";
import { apiV1 } from "./data/api-v1";

export const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET, OPTIONS" };

export async function apiV1Response(type: string, rawId: string, rawPage = "1"): Promise<Response> {
  const id = Number.parseInt(rawId, 10);
  const parsedPage = Number.parseInt(rawPage, 10);
  const page = Number.isFinite(parsedPage) && parsedPage >= 1 ? parsedPage : 1;
  if (!Number.isFinite(id) || id < 1) return Response.json({}, { status: 404, headers: CORS });
  const body = await apiV1(type, id, page);
  if (body === null) return Response.json({ error: "not found" }, { status: 404, headers: CORS });
  return Response.json(body, { headers: { ...CORS, "Cache-Control": "public, max-age=300" } });
}
