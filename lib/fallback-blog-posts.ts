import { compileTerms } from "./term-compiler";
import type { BlogPostData } from "./fallback-blog-posts/types";
import { post as fallbackBlog103 } from "./fallback-blog-posts/fallback-blog-103";
import { post as fallbackBlog102 } from "./fallback-blog-posts/fallback-blog-102";
import { post as fallbackBlog101 } from "./fallback-blog-posts/fallback-blog-101";
import { post as fallbackBlog100 } from "./fallback-blog-posts/fallback-blog-100";
import { post as fallbackBlog99 } from "./fallback-blog-posts/fallback-blog-99";
import { post as fallbackBlog98 } from "./fallback-blog-posts/fallback-blog-98";
import { post as fallbackBlog97 } from "./fallback-blog-posts/fallback-blog-97";
import { post as fallbackBlog96 } from "./fallback-blog-posts/fallback-blog-96";
import { post as fallbackBlog95 } from "./fallback-blog-posts/fallback-blog-95";
import { post as fallbackBlog94 } from "./fallback-blog-posts/fallback-blog-94";
import { post as fallbackBlog93 } from "./fallback-blog-posts/fallback-blog-93";
import { post as fallbackBlog92 } from "./fallback-blog-posts/fallback-blog-92";
import { post as fallbackBlog91 } from "./fallback-blog-posts/fallback-blog-91";
import { post as fallbackBlog90 } from "./fallback-blog-posts/fallback-blog-90";
import { post as fallbackBlog89 } from "./fallback-blog-posts/fallback-blog-89";
import { post as fallbackBlog88 } from "./fallback-blog-posts/fallback-blog-88";
import { post as fallbackBlog87 } from "./fallback-blog-posts/fallback-blog-87";
import { post as fallbackBlog86 } from "./fallback-blog-posts/fallback-blog-86";
import { post as fallbackBlog85 } from "./fallback-blog-posts/fallback-blog-85";
import { post as fallbackBlog84 } from "./fallback-blog-posts/fallback-blog-84";
import { post as fallbackBlog83 } from "./fallback-blog-posts/fallback-blog-83";
import { post as fallbackBlog82 } from "./fallback-blog-posts/fallback-blog-82";
import { post as fallbackBlog81 } from "./fallback-blog-posts/fallback-blog-81";
import { post as fallbackBlog80 } from "./fallback-blog-posts/fallback-blog-80";
import { post as fallbackBlog79 } from "./fallback-blog-posts/fallback-blog-79";
import { post as fallbackBlog78 } from "./fallback-blog-posts/fallback-blog-78";
import { post as fallbackBlog77 } from "./fallback-blog-posts/fallback-blog-77";
import { post as fallbackBlog76 } from "./fallback-blog-posts/fallback-blog-76";
import { post as fallbackBlog75 } from "./fallback-blog-posts/fallback-blog-75";
import { post as fallbackBlog74 } from "./fallback-blog-posts/fallback-blog-74";
import { post as fallbackBlog73 } from "./fallback-blog-posts/fallback-blog-73";
import { post as fallbackBlog72 } from "./fallback-blog-posts/fallback-blog-72";
import { post as fallbackBlog71 } from "./fallback-blog-posts/fallback-blog-71";
import { post as fallbackBlog70 } from "./fallback-blog-posts/fallback-blog-70";
import { post as fallbackBlog69 } from "./fallback-blog-posts/fallback-blog-69";
import { post as fallbackBlog68 } from "./fallback-blog-posts/fallback-blog-68";
import { post as fallbackBlog67 } from "./fallback-blog-posts/fallback-blog-67";
import { post as fallbackBlog66 } from "./fallback-blog-posts/fallback-blog-66";
import { post as fallbackBlog65 } from "./fallback-blog-posts/fallback-blog-65";
import { post as fallbackBlog64 } from "./fallback-blog-posts/fallback-blog-64";
import { post as fallbackBlog63 } from "./fallback-blog-posts/fallback-blog-63";
import { post as fallbackBlog62 } from "./fallback-blog-posts/fallback-blog-62";
import { post as fallbackBlog61 } from "./fallback-blog-posts/fallback-blog-61";
import { post as fallbackBlog60 } from "./fallback-blog-posts/fallback-blog-60";
import { post as fallbackBlog59 } from "./fallback-blog-posts/fallback-blog-59";
import { post as fallbackBlog58 } from "./fallback-blog-posts/fallback-blog-58";
import { post as fallbackBlog57 } from "./fallback-blog-posts/fallback-blog-57";
import { post as fallbackBlog56 } from "./fallback-blog-posts/fallback-blog-56";
import { post as fallbackBlog55 } from "./fallback-blog-posts/fallback-blog-55";
import { post as fallbackBlog54 } from "./fallback-blog-posts/fallback-blog-54";
import { post as fallbackBlog53 } from "./fallback-blog-posts/fallback-blog-53";
import { post as fallbackBlog52 } from "./fallback-blog-posts/fallback-blog-52";
import { post as fallbackBlog51 } from "./fallback-blog-posts/fallback-blog-51";
import { post as fallbackBlog50 } from "./fallback-blog-posts/fallback-blog-50";
import { post as fallbackBlog49 } from "./fallback-blog-posts/fallback-blog-49";
import { post as fallbackBlog48 } from "./fallback-blog-posts/fallback-blog-48";
import { post as fallbackBlog47 } from "./fallback-blog-posts/fallback-blog-47";
import { post as fallbackBlog46 } from "./fallback-blog-posts/fallback-blog-46";
import { post as fallbackBlog45 } from "./fallback-blog-posts/fallback-blog-45";
import { post as fallbackBlog44 } from "./fallback-blog-posts/fallback-blog-44";
import { post as fallbackBlog43 } from "./fallback-blog-posts/fallback-blog-43";
import { post as fallbackBlog42 } from "./fallback-blog-posts/fallback-blog-42";
import { post as fallbackBlog41 } from "./fallback-blog-posts/fallback-blog-41";
import { post as fallbackBlog40 } from "./fallback-blog-posts/fallback-blog-40";
import { post as fallbackBlog39 } from "./fallback-blog-posts/fallback-blog-39";
import { post as fallbackBlog38 } from "./fallback-blog-posts/fallback-blog-38";
import { post as fallbackBlog37 } from "./fallback-blog-posts/fallback-blog-37";
import { post as fallbackBlog36 } from "./fallback-blog-posts/fallback-blog-36";
import { post as fallbackBlog35 } from "./fallback-blog-posts/fallback-blog-35";
import { post as fallbackBlog34 } from "./fallback-blog-posts/fallback-blog-34";
import { post as fallbackBlog33 } from "./fallback-blog-posts/fallback-blog-33";
import { post as fallbackBlog32 } from "./fallback-blog-posts/fallback-blog-32";
import { post as fallbackBlog31 } from "./fallback-blog-posts/fallback-blog-31";
import { post as fallbackBlog30 } from "./fallback-blog-posts/fallback-blog-30";
import { post as fallbackBlog29 } from "./fallback-blog-posts/fallback-blog-29";
import { post as fallbackBlog28 } from "./fallback-blog-posts/fallback-blog-28";
import { post as fallbackBlog27 } from "./fallback-blog-posts/fallback-blog-27";
import { post as fallbackBlog26 } from "./fallback-blog-posts/fallback-blog-26";
import { post as fallbackBlog25 } from "./fallback-blog-posts/fallback-blog-25";
import { post as fallbackBlog24 } from "./fallback-blog-posts/fallback-blog-24";
import { post as fallbackBlog23 } from "./fallback-blog-posts/fallback-blog-23";
import { post as fallbackBlog22 } from "./fallback-blog-posts/fallback-blog-22";
import { post as fallbackBlog21 } from "./fallback-blog-posts/fallback-blog-21";
import { post as fallbackBlog1 } from "./fallback-blog-posts/fallback-blog-1";
import { post as fallbackBlog2 } from "./fallback-blog-posts/fallback-blog-2";
import { post as fallbackBlog3 } from "./fallback-blog-posts/fallback-blog-3";
import { post as fallbackBlog4 } from "./fallback-blog-posts/fallback-blog-4";
import { post as fallbackBlog5 } from "./fallback-blog-posts/fallback-blog-5";
import { post as fallbackBlog6 } from "./fallback-blog-posts/fallback-blog-6";
import { post as fallbackBlog7 } from "./fallback-blog-posts/fallback-blog-7";
import { post as fallbackBlog8 } from "./fallback-blog-posts/fallback-blog-8";
import { post as fallbackBlog9 } from "./fallback-blog-posts/fallback-blog-9";
import { post as fallbackBlog10 } from "./fallback-blog-posts/fallback-blog-10";
import { post as fallbackBlog11 } from "./fallback-blog-posts/fallback-blog-11";
import { post as fallbackBlog12 } from "./fallback-blog-posts/fallback-blog-12";
import { post as fallbackBlog13 } from "./fallback-blog-posts/fallback-blog-13";
import { post as fallbackBlog14 } from "./fallback-blog-posts/fallback-blog-14";
import { post as fallbackBlog15 } from "./fallback-blog-posts/fallback-blog-15";
import { post as fallbackBlog16 } from "./fallback-blog-posts/fallback-blog-16";
import { post as fallbackBlog17 } from "./fallback-blog-posts/fallback-blog-17";
import { post as fallbackBlog18 } from "./fallback-blog-posts/fallback-blog-18";
import { post as fallbackBlog19 } from "./fallback-blog-posts/fallback-blog-19";
import { post as fallbackBlog20 } from "./fallback-blog-posts/fallback-blog-20";

export type { BlogPostData } from "./fallback-blog-posts/types";

// Review post prose against docs/agents/writing.md before it ships;
// the wording guards in __tests__/ still apply (#3041).
const rawFallbackBlogPosts: BlogPostData[] = [
  fallbackBlog103,
  fallbackBlog102,
  fallbackBlog101,
  fallbackBlog100,
  fallbackBlog99,
  fallbackBlog98,
  fallbackBlog97,
  fallbackBlog96,
  fallbackBlog95,
  fallbackBlog94,
  fallbackBlog93,
  fallbackBlog92,
  fallbackBlog91,
  fallbackBlog90,
  fallbackBlog89,
  fallbackBlog88,
  fallbackBlog87,
  fallbackBlog86,
  fallbackBlog85,
  fallbackBlog84,
  fallbackBlog83,
  fallbackBlog82,
  fallbackBlog81,
  fallbackBlog80,
  fallbackBlog79,
  fallbackBlog78,
  fallbackBlog77,
  fallbackBlog76,
  fallbackBlog75,
  fallbackBlog74,
  fallbackBlog73,
  fallbackBlog72,
  fallbackBlog71,
  fallbackBlog70,
  fallbackBlog69,
  fallbackBlog68,
  fallbackBlog67,
  fallbackBlog66,
  fallbackBlog65,
  fallbackBlog64,
  fallbackBlog63,
  fallbackBlog62,
  fallbackBlog61,
  fallbackBlog60,
  fallbackBlog59,
  fallbackBlog58,
  fallbackBlog57,
  fallbackBlog56,
  fallbackBlog55,
  fallbackBlog54,
  fallbackBlog53,
  fallbackBlog52,
  fallbackBlog51,
  fallbackBlog50,
  fallbackBlog49,
  fallbackBlog48,
  fallbackBlog47,
  fallbackBlog46,
  fallbackBlog45,
  fallbackBlog44,
  fallbackBlog43,
  fallbackBlog42,
  fallbackBlog41,
  fallbackBlog40,
  fallbackBlog39,
  fallbackBlog38,
  fallbackBlog37,
  fallbackBlog36,
  fallbackBlog35,
  fallbackBlog34,
  fallbackBlog33,
  fallbackBlog32,
  fallbackBlog31,
  fallbackBlog30,
  fallbackBlog29,
  fallbackBlog28,
  fallbackBlog27,
  fallbackBlog26,
  fallbackBlog25,
  fallbackBlog24,
  fallbackBlog23,
  fallbackBlog22,
  fallbackBlog21,
  fallbackBlog1,
  fallbackBlog2,
  fallbackBlog3,
  fallbackBlog4,
  fallbackBlog5,
  fallbackBlog6,
  fallbackBlog7,
  fallbackBlog8,
  fallbackBlog9,
  fallbackBlog10,
  fallbackBlog11,
  fallbackBlog12,
  fallbackBlog13,
  fallbackBlog14,
  fallbackBlog15,
  fallbackBlog16,
  fallbackBlog17,
  fallbackBlog18,
  fallbackBlog19,
  fallbackBlog20,
];

/**
 * Static safety net for the blog's Resilient Hybrid Fallback service.
 * Authored blog posts are persisted in the database via `/admin` and
 * served through `BlogPostService`.
 */
export const FALLBACK_BLOG_POSTS: BlogPostData[] = rawFallbackBlogPosts.map(
  (post) => ({
    ...post,
    body: compileTerms(post.body),
  })
);
