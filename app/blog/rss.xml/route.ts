import { NextResponse } from "next/server";
import { z } from "zod";
import { GetBlogRssFeedHandler } from "@/lib/services/blog";
import { resolveBaseUrl } from "@/lib/domain";
import { withOpenApiContract } from "@/lib/route-wrapper";

export const dynamic = "force-dynamic";

export const GET = withOpenApiContract(
  async () => {
    const baseUrl = resolveBaseUrl();
    const result = await new GetBlogRssFeedHandler().execute({ baseUrl });
    const rssFeed = result.success
      ? result.data.xml
      : `<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0"><channel><title>Systems Engineering Dispatches | Frederick de Ruiter</title><link>${baseUrl}/blog</link></channel></rss>`;

    return new NextResponse(rssFeed, {
      status: 200,
      headers: {
        "Content-Type": "application/xml; charset=utf-8",
        "Cache-Control": "public, s-maxage=3600, stale-while-revalidate=86400",
      },
    });
  },
  {
    summary: "Retrieve blog RSS 2.0 XML syndication feed",
    description:
      "Generates an RSS 2.0 XML syndication feed of published engineering dispatches.",
    responses: {
      200: {
        description: "RSS 2.0 XML document",
        content: {
          "application/xml": {
            schema: z.string(),
          },
        },
      },
    },
  }
);
