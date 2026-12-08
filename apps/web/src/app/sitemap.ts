import type { MetadataRoute } from "next";
import { cacheLife } from "next/cache";
import { all } from "@/lib/data/db";
import { MOVE_KINDS } from "@/lib/move-kinds";
import { PAGE_COPY } from "@/lib/page-copy";
import { SITE_URL } from "@/lib/site-url";

/**
 * Fixed pages plus the corporations and alliances people search for most: the biggest ones.
 * Characters are left to discovery through links; there are millions of them.
 */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  "use cache";
  cacheLife("hours");
  const now = new Date();
  const page = (path: string, priority: number, changeFrequency: "hourly" | "daily" | "weekly") => ({
    url: `${SITE_URL}${path}`,
    lastModified: now,
    changeFrequency,
    priority,
  });
  const corps = all<{ id: number; updated: number | null }>(
    `select id, last_esi_update updated from corporations
     where is_npc = 0 and coalesce(is_closed, 0) = 0 and name is not null
     order by coalesce(member_count_esi, member_count_tracked) desc limit 2000`,
  );
  const alliances = all<{ id: number }>(
    `select a.id from alliances a where coalesce(a.is_closed, 0) = 0 and a.name is not null
     order by (select coalesce(sum(coalesce(member_count_esi, member_count_tracked)), 0)
               from corporations c where c.alliance_id = a.id) desc limit 1000`,
  );
  return [
    page("/", 1, "hourly"),
    ...MOVE_KINDS.map((k) => page(`/moves/${k}`, 0.7, "hourly")),
    ...Object.values(PAGE_COPY).map((p) => page(p.path, 0.6, "daily")),
    ...alliances.map((a) => page(`/alliance/${a.id}`, 0.5, "daily")),
    ...corps.map((c) => ({
      ...page(`/corporation/${c.id}`, 0.4, "daily" as const),
      ...(c.updated ? { lastModified: new Date(c.updated * 1000) } : {}),
    })),
  ];
}
