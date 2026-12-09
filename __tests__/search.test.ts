// @vitest-environment node
import { describe, it, expect } from "vitest";
import {
  filterFuzzySearch,
  scoreFuzzySearch,
  getClosestSearchItems,
  getLevenshteinDistance,
  getClosestMatches,
  type SearchItem,
} from "@/lib/search-utils";

describe("filterFuzzySearch", () => {
  const items: SearchItem[] = [
    {
      id: "1",
      title: "React Hooks",
      subtitle: "Frontend development with React",
    },
    {
      id: "2",
      title: "TypeScript Deep Dive",
      subtitle: "Advanced TS topics and patterns",
    },
    {
      id: "3",
      title: "Vitest Unit Testing",
      subtitle: "Testing frontend code",
    },
  ];

  it("returns all items if query is empty", () => {
    const result = filterFuzzySearch("", items);
    expect(result).toHaveLength(3);
  });

  it("filters items matching title (case-insensitive)", () => {
    const result = filterFuzzySearch("react", items);
    expect(result).toHaveLength(1);
    expect(result[0].id).toBe("1");
  });

  it("filters items matching subtitle (case-insensitive)", () => {
    const result = filterFuzzySearch("frontend", items);
    expect(result).toHaveLength(2);
    expect(result[0].id).toBe("1");
    expect(result[1].id).toBe("3");
  });

  it("trims leading/trailing whitespace in query", () => {
    const result = filterFuzzySearch("  typescript   ", items);
    expect(result).toHaveLength(1);
    expect(result[0].id).toBe("2");
  });

  it("returns empty array if no match", () => {
    const result = filterFuzzySearch("svelte", items);
    expect(result).toHaveLength(0);
  });

  it("handles items with missing/null string fields safely", () => {
    const brokenItems: SearchItem[] = [
      { id: "1", title: null as never, subtitle: "react" },
      { id: "2", title: "angular", subtitle: undefined as never },
    ];

    expect(filterFuzzySearch("react", brokenItems)).toHaveLength(1);
    expect(filterFuzzySearch("angular", brokenItems)).toHaveLength(1);
  });

  it("filters items matching description, badge, tags, or techStack", () => {
    const richItems: SearchItem[] = [
      {
        id: "1",
        title: "CRF Studio: Validate CDASH Rules",
        subtitle: "Validation check",
        description:
          "Automated CDASH rule verification and compliance diagnostics",
        badge: "Validation",
        tags: ["cdash", "compliance", "crf"],
        techStack: ["CRF Studio", "CDASH"],
      },
      {
        id: "2",
        title: "Proof Canvas: Verify Premises",
        subtitle: "Logic tactic",
        description: "Discharge deduction rules on active proof tree",
        badge: "Tactic",
        tags: ["proof", "logic", "tactic"],
        techStack: ["Proof Canvas"],
      },
    ];

    expect(filterFuzzySearch("compliance", richItems)).toHaveLength(1);
    expect(filterFuzzySearch("compliance", richItems)[0].id).toBe("1");

    expect(filterFuzzySearch("logic", richItems)).toHaveLength(1);
    expect(filterFuzzySearch("logic", richItems)[0].id).toBe("2");

    expect(filterFuzzySearch("tactic", richItems)).toHaveLength(1);
    expect(filterFuzzySearch("tactic", richItems)[0].id).toBe("2");
  });
});

describe("getLevenshteinDistance", () => {
  it("computes correct distance", () => {
    expect(getLevenshteinDistance("kitten", "sitting")).toBe(3);
    expect(getLevenshteinDistance("schemaflow", "schemafloww")).toBe(1);
    expect(getLevenshteinDistance("same", "same")).toBe(0);
  });
});

describe("getClosestMatches", () => {
  const items = [
    {
      id: "1",
      slug: "schemaflow",
      title: "SchemaFlow",
      primary_language: "TypeScript",
      tags: "ORM, Database",
    },
    {
      id: "2",
      slug: "clinical-mapper",
      title: "Clinical Mapper",
      primary_language: "Python",
      tags: "Clinical, Mapper, SDTM",
    },
    {
      id: "3",
      slug: "healthcare-portal",
      title: "Healthcare Portal",
      primary_language: "Go",
      tags: "Go, Health, API",
    },
  ];

  it("returns first 3 items if path is empty", () => {
    const result = getClosestMatches("", items);
    expect(result).toHaveLength(3);
  });

  it("handles exact slug mismatch typo using Levenshtein distance", () => {
    const result = getClosestMatches("/schemafloww", items);
    expect(result[0].id).toBe("1");
  });

  it("matches keyword inside slug/title/tags", () => {
    const result = getClosestMatches("/clinical-mapper-tool", items);
    expect(result[0].id).toBe("2");
  });

  it("matches primary language", () => {
    const result = getClosestMatches("/go-api", items);
    expect(result[0].id).toBe("3");
  });
});

describe("scoreFuzzySearch", () => {
  it("returns original order with score 0 and empty ranges for empty query", () => {
    const items: SearchItem[] = [
      { id: "a", title: "Work", subtitle: "Selected projects" },
      { id: "b", title: "Blog", subtitle: "Engineering writing" },
    ];
    const results = scoreFuzzySearch("   ", items);
    expect(results.map((r) => r.item.id)).toEqual(["a", "b"]);
    expect(results[0].score).toBe(0);
    expect(results[0].matches).toEqual({ title: [], subtitle: [] });
  });

  it("matches ordered subsequences and returns highlight ranges", () => {
    const items: SearchItem[] = [
      { id: "1", title: "React Hooks", subtitle: "Frontend state primitives" },
      {
        id: "2",
        title: "Distributed Consensus",
        subtitle: "Raft and Paxos protocols",
      },
    ];

    const rhResults = scoreFuzzySearch("rh", items);
    expect(rhResults).toHaveLength(1);
    expect(rhResults[0].item.id).toBe("1");
    expect(rhResults[0].matches.title).toEqual([
      [0, 1],
      [6, 7],
    ]);

    const dcResults = scoreFuzzySearch("dc", items);
    expect(dcResults).toHaveLength(1);
    expect(dcResults[0].item.id).toBe("2");
    expect(dcResults[0].matches.title).toEqual([
      [0, 1],
      [12, 13],
    ]);
  });

  it("ranks exact > prefix > word-boundary > substring > subsequence", () => {
    const items: SearchItem[] = [
      { id: "subseq", title: "a_c_a_r_t", subtitle: "Subsequence only" },
      { id: "substr", title: "Mycartography", subtitle: "Mid-word match" },
      { id: "boundary", title: "Shopping Cart", subtitle: "Word boundary" },
      { id: "prefix", title: "Cartographer", subtitle: "Prefix match" },
      { id: "exact", title: "Cart", subtitle: "Exact match" },
    ];

    const ranked = scoreFuzzySearch("cart", items);
    expect(ranked.map((r) => r.item.id)).toEqual([
      "exact",
      "prefix",
      "boundary",
      "substr",
      "subseq",
    ]);
    expect(ranked[0].matches.title).toEqual([[0, 4]]);
    expect(ranked[1].matches.title).toEqual([[0, 4]]);
    expect(ranked[2].matches.title).toEqual([[9, 13]]);
    expect(ranked[3].matches.title).toEqual([[2, 6]]);
  });

  it("prioritizes title matches over subtitle, badge, and description matches", () => {
    const items: SearchItem[] = [
      {
        id: "desc",
        title: "System Notes",
        subtitle: "Architecture overview",
        description: "Deep dive into telemetry pipelines",
      },
      {
        id: "badge",
        title: "Metrics Board",
        subtitle: "Live gauges",
        badge: "Telemetry",
      },
      {
        id: "subtitle",
        title: "Runtime Monitor",
        subtitle: "Telemetry stream viewer",
      },
      {
        id: "title",
        title: "Telemetry",
        subtitle: "Observability hub",
      },
    ];

    const ranked = scoreFuzzySearch("telemetry", items);
    expect(ranked.map((r) => r.item.id)).toEqual([
      "title",
      "subtitle",
      "badge",
      "desc",
    ]);
    expect(ranked[0].matches.title).toEqual([[0, 9]]);
    expect(ranked[1].matches.title).toEqual([]);
    expect(ranked[1].matches.subtitle).toEqual([[0, 9]]);
  });
});

describe("getClosestSearchItems", () => {
  const items: SearchItem[] = [
    {
      id: "arcade",
      title: "Arcade",
      subtitle: "Interactive 60 FPS browser games",
      tags: ["games", "canvas"],
    },
    {
      id: "blog",
      title: "Blog",
      subtitle: "Engineering writing and dispatches",
      tags: ["articles", "notes"],
    },
    {
      id: "work",
      title: "Work",
      subtitle: "Selected software projects",
      tags: ["portfolio", "projects"],
    },
    {
      id: "contact",
      title: "Contact",
      subtitle: "Say hi and connect",
      tags: ["email", "form"],
    },
  ];

  it("returns up to limit closest items for typo queries", () => {
    const matches = getClosestSearchItems("arcde", items, 3);
    expect(matches).toHaveLength(3);
    expect(matches[0].id).toBe("arcade");
  });

  it("handles empty inputs and custom limits safely", () => {
    expect(getClosestSearchItems("anything", [], 3)).toEqual([]);
    expect(getClosestSearchItems("blog", items, 0)).toEqual([]);
    expect(getClosestSearchItems("", items, 2)).toHaveLength(2);
  });
});
