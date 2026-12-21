"use client";

import React, { useState, useMemo, useSyncExternalStore } from "react";
import Image from "next/image";
import {
  IconCalendar,
  IconClock,
  IconVideo,
  IconMail,
  IconExternalLink,
  IconShieldCheck,
  IconCpu,
  IconBrain,
  IconCheck,
  IconCopy,
  IconWorld,
  IconAdjustments,
} from "@tabler/icons-react";
import { Breadcrumbs } from "@/components/ui/Breadcrumbs";
import { NextPrevNav } from "@/components/ui/NextPrevNav";
import { StatusRegion } from "@/components/ui/StatusRegion";
import { PageLayout } from "@/components/PageLayout";
import { ContactForm } from "@/components/ContactForm";
import { ARCADE_GAME_COUNT } from "@/lib/arcade";
import { FAQAccordion } from "@/components/ui/FAQAccordion";
import { SCHEDULE_FAQ } from "@/lib/faq-content";
import { useClipboard } from "@/hooks/useClipboard";

const GOOGLE_CALENDAR_URL = "https://calendar.app.google/YnR5oxos7ZTLyvUp8";
const DEFAULT_TIMEZONE = "America/Chicago";
const RECOMMENDED_MAX_TOPICS = 3;

interface SubTopic {
  id: string;
  title: string;
}

interface TopicCategory {
  id: string;
  title: string;
  description: string;
  icon: React.ReactNode;
  subtopics: SubTopic[];
}

const CONSULTATION_TOPICS: TopicCategory[] = [
  {
    id: "code-systems",
    title: "Code, Systems & Web Craft",
    description:
      "Next.js, TypeScript, canvas physics, reactive UI experiments, and open-source side projects.",
    icon: <IconCpu className="w-5 h-5 text-accent" />,
    subtopics: [
      {
        id: "code-arch",
        title: "Next.js & React 19 Architecture",
      },
      {
        id: "code-canvas",
        title: "Canvas Physics & UI Engineering",
      },
      {
        id: "code-dx",
        title: "Open-Source Tooling & DX",
      },
    ],
  },
  {
    id: "healthcare-data",
    title: "Healthcare & Clinical Data",
    description:
      "GxP eClinical systems, CDISC standards, neuroinformatics pipelines, or venting about medical software.",
    icon: <IconShieldCheck className="w-5 h-5 text-accent" />,
    subtopics: [
      {
        id: "health-eclinical",
        title: "GxP & eClinical Architecture",
      },
      {
        id: "health-cdisc",
        title: "CDISC Standards & Pipelines",
      },
      {
        id: "health-neuro",
        title: "Neuroinformatics & Med Tech",
      },
    ],
  },
  {
    id: "saying-hi",
    title: "Saying Hi & Bouncing Ideas",
    description:
      "Casual chats, side project feedback, civic tech ideas, or talking about dogs and video games.",
    icon: <IconBrain className="w-5 h-5 text-accent" />,
    subtopics: [
      {
        id: "ideas-feedback",
        title: "Side Project Strategy & Feedback",
      },
      {
        id: "ideas-civic",
        title: "Civic Tech & Open Ideas",
      },
      {
        id: "ideas-casual",
        title: "Dogs, Video Games & Casual Chat",
      },
    ],
  },
];

const FALLBACK_TIMEZONES: readonly string[] = [
  "America/New_York",
  "America/Chicago",
  "America/Denver",
  "America/Los_Angeles",
  "America/Anchorage",
  "America/Toronto",
  "America/Vancouver",
  "America/Mexico_City",
  "America/Bogota",
  "America/Sao_Paulo",
  "America/Argentina/Buenos_Aires",
  "Europe/London",
  "Europe/Dublin",
  "Europe/Lisbon",
  "Europe/Paris",
  "Europe/Berlin",
  "Europe/Amsterdam",
  "Europe/Madrid",
  "Europe/Rome",
  "Europe/Zurich",
  "Europe/Stockholm",
  "Europe/Warsaw",
  "Europe/Athens",
  "Europe/Helsinki",
  "Europe/Istanbul",
  "Asia/Dubai",
  "Asia/Kolkata",
  "Asia/Bangkok",
  "Asia/Singapore",
  "Asia/Hong_Kong",
  "Asia/Shanghai",
  "Asia/Taipei",
  "Asia/Seoul",
  "Asia/Tokyo",
  "Australia/Perth",
  "Australia/Adelaide",
  "Australia/Sydney",
  "Australia/Melbourne",
  "Pacific/Auckland",
  "Pacific/Honolulu",
  "Africa/Cairo",
  "Africa/Johannesburg",
  "Africa/Lagos",
  "Africa/Nairobi",
  "Africa/Casablanca",
  "UTC",
];

const REGION_ORDER = [
  "America",
  "Europe",
  "Asia",
  "Pacific",
  "Australia",
  "Africa",
  "Atlantic",
  "Indian",
  "Antarctica",
  "Arctic",
  "UTC",
  "Other",
] as const;

interface TimeZoneGroup {
  region: string;
  zones: string[];
}

function getSupportedTimeZones(): string[] {
  try {
    const intlWithSupportedValues = Intl as typeof Intl & {
      supportedValuesOf?: (key: string) => string[];
    };
    if (typeof intlWithSupportedValues.supportedValuesOf === "function") {
      const zones = intlWithSupportedValues
        .supportedValuesOf("timeZone")
        .filter((tz): tz is string => typeof tz === "string" && tz.length > 0);
      if (zones.length > 0) {
        return zones.includes("UTC") ? zones : [...zones, "UTC"];
      }
    }
  } catch {
    // Fall back to curated global list when Intl.supportedValuesOf is unavailable.
  }
  return [...FALLBACK_TIMEZONES];
}

function getTimeZoneRegion(timeZone: string): string {
  if (timeZone === "UTC" || timeZone === "Etc/UTC" || timeZone === "Etc/GMT") {
    return "UTC";
  }
  const slashIndex = timeZone.indexOf("/");
  if (slashIndex === -1) {
    return "Other";
  }
  return timeZone.slice(0, slashIndex);
}

function formatTimeZoneLabel(timeZone: string): string {
  return timeZone.replace(/_/g, " ");
}

function buildTimeZoneGroups(
  supportedZones: string[],
  ensuredZones: string[]
): TimeZoneGroup[] {
  const uniqueZones = new Set<string>(supportedZones);
  for (const tz of ensuredZones) {
    if (tz) {
      uniqueZones.add(tz);
    }
  }

  const grouped = new Map<string, string[]>();
  for (const tz of uniqueZones) {
    const region = getTimeZoneRegion(tz);
    const list = grouped.get(region) ?? [];
    list.push(tz);
    grouped.set(region, list);
  }

  const regionRank = (region: string): number => {
    const idx = REGION_ORDER.indexOf(region as (typeof REGION_ORDER)[number]);
    return idx === -1 ? REGION_ORDER.length : idx;
  };

  return Array.from(grouped.entries())
    .sort(([a], [b]) => {
      const rankDiff = regionRank(a) - regionRank(b);
      return rankDiff !== 0 ? rankDiff : a.localeCompare(b);
    })
    .map(([region, zones]) => ({
      region,
      zones: zones.sort((a, b) => a.localeCompare(b)),
    }));
}

const emptySubscribe = () => () => {};

function getBrowserTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || DEFAULT_TIMEZONE;
  } catch {
    return DEFAULT_TIMEZONE;
  }
}

function getServerTimeZone(): string {
  return DEFAULT_TIMEZONE;
}

export default function SchedulePage() {
  const [selectedSubtopics, setSelectedSubtopics] = useState<
    Record<string, boolean>
  >({});
  const detectedTimeZone = useSyncExternalStore(
    emptySubscribe,
    getBrowserTimeZone,
    getServerTimeZone
  );
  const [customTimeZone, setCustomTimeZone] = useState<string | null>(null);
  const selectedTimeZone = customTimeZone ?? detectedTimeZone;
  const [handoffStatus, setHandoffStatus] = useState<{
    tone: "success" | "warning";
    message: string;
  } | null>(null);

  const timeZoneGroups = useMemo(
    () =>
      buildTimeZoneGroups(getSupportedTimeZones(), [
        DEFAULT_TIMEZONE,
        detectedTimeZone,
        selectedTimeZone,
      ]),
    [detectedTimeZone, selectedTimeZone]
  );

  const { copy, copied } = useClipboard({
    successMessage: "Agenda summary copied to clipboard.",
  });

  const toggleSubtopic = (subtopicId: string) => {
    setSelectedSubtopics((prev) => ({
      ...prev,
      [subtopicId]: !prev[subtopicId],
    }));
  };

  const clearSelection = () => {
    setSelectedSubtopics({});
  };

  const selectedCount = useMemo(() => {
    return Object.values(selectedSubtopics).filter(Boolean).length;
  }, [selectedSubtopics]);

  const { selectedSubtopicsList, selectedCategories } = useMemo(() => {
    const list: {
      categoryTitle: string;
      subtopicTitle: string;
    }[] = [];
    const categoriesSet = new Set<string>();

    for (const category of CONSULTATION_TOPICS) {
      for (const subtopic of category.subtopics) {
        if (selectedSubtopics[subtopic.id]) {
          list.push({
            categoryTitle: category.title,
            subtopicTitle: subtopic.title,
          });
          categoriesSet.add(category.title);
        }
      }
    }

    return {
      selectedSubtopicsList: list,
      selectedCategories: Array.from(categoriesSet),
    };
  }, [selectedSubtopics]);

  const computedSubject = useMemo(() => {
    if (selectedCategories.length === 0) {
      return "30-Min General Chat";
    }
    const topicStr = selectedCategories.join(", ");
    const subject = `Chat Agenda: ${topicStr}`;
    return subject.length > 150 ? subject.slice(0, 147) + "..." : subject;
  }, [selectedCategories]);

  const computedMessage = useMemo(() => {
    if (selectedSubtopicsList.length === 0) {
      return `30-minute general chat (Timezone: ${selectedTimeZone}). Looking forward to connecting!`;
    }

    const grouped: Record<string, string[]> = {};
    for (const item of selectedSubtopicsList) {
      if (!grouped[item.categoryTitle]) {
        grouped[item.categoryTitle] = [];
      }
      grouped[item.categoryTitle].push(item.subtopicTitle);
    }

    const itemsSummary = Object.entries(grouped)
      .map(([cat, subItems]) => `- ${cat}:\n  • ${subItems.join("\n  • ")}`)
      .join("\n");

    return `30-Minute Chat Agenda (Timezone: ${selectedTimeZone}):\n${itemsSummary}\n\nLooking forward to discussing these focus areas!`;
  }, [selectedSubtopicsList, selectedTimeZone]);

  const handleCopyAndOpenCalendar = async () => {
    const copiedOk = await copy(computedMessage);
    let openRequested = false;
    try {
      // Per the HTML Living Standard, window.open with "noopener,noreferrer"
      // always returns null even when the new tab opens cleanly.
      window.open(GOOGLE_CALENDAR_URL, "_blank", "noopener,noreferrer");
      openRequested = true;
    } catch {
      openRequested = false;
    }

    if (copiedOk && openRequested) {
      setHandoffStatus({
        tone: "success",
        message:
          "Agenda copied and Google Calendar opening in a new tab. Paste your agenda into the booking description, or use the direct Google Calendar link below if your browser blocked the new tab.",
      });
    } else if (!copiedOk && openRequested) {
      setHandoffStatus({
        tone: "warning",
        message:
          "Google Calendar opening in a new tab, but clipboard access failed. Copy your agenda from the form below, and use the direct Google Calendar link below if the new tab was blocked.",
      });
    } else if (copiedOk && !openRequested) {
      setHandoffStatus({
        tone: "warning",
        message:
          "Agenda copied, but your browser blocked opening the new tab. Use the direct Google Calendar link below.",
      });
    } else {
      setHandoffStatus({
        tone: "warning",
        message:
          "Clipboard access failed and your browser blocked opening the new tab. Use the direct Google Calendar link below or send your agenda via the form.",
      });
    }
  };

  const handleCopyAgendaOnly = async () => {
    const copiedOk = await copy(computedMessage);
    if (copiedOk) {
      setHandoffStatus({
        tone: "success",
        message:
          "Agenda copied to your clipboard. Paste it into the Google Calendar booking description.",
      });
    } else {
      setHandoffStatus({
        tone: "warning",
        message:
          "Clipboard access failed. You can still copy the pre-filled agenda from the message form below.",
      });
    }
  };

  return (
    <PageLayout
      variant="standard"
      className="bg-zinc-950 text-foreground relative overflow-hidden"
    >
      <div className="max-w-5xl mx-auto flex flex-col items-center relative z-10 w-full">
        {/* Navigation Breadcrumb */}
        <div className="w-full flex items-center justify-between mb-8 gap-4 flex-wrap">
          <Breadcrumbs path="/schedule" />
          <div className="flex items-center gap-2 text-xs font-mono text-accent bg-accent/10 border border-accent/20 px-3 py-1 rounded-full">
            <span className="w-1.5 h-1.5 rounded-full bg-accent motion-safe:animate-pulse" />
            <span>Choose a time</span>
          </div>
        </div>

        {/* Hero Header */}
        <div className="text-center max-w-3xl mb-12">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-zinc-900 border border-zinc-800 text-xs font-mono text-zinc-300 mb-4">
            <IconCalendar className="w-3.5 h-3.5 text-accent" />
            <span>30 minutes on Google Meet</span>
          </div>
          <h1 className="type-display font-mono text-white mb-4">
            Say Hi &amp; Book a Chat
          </h1>
          <p className="text-sm sm:text-base text-zinc-400 font-sans leading-relaxed">
            Let’s spend half an hour talking about what you’re working on.
            Customize your meeting agenda below or send a pre-filled note
            directly.
          </p>
        </div>

        {/* Host & Co-Pilot Greeting Card */}
        <div className="w-full max-w-2xl mb-10 p-4 sm:p-5 rounded-2xl bg-zinc-900/40 border border-zinc-800/80 flex flex-col sm:flex-row items-center gap-5 shadow-lg">
          <div className="relative w-24 h-24 sm:w-28 sm:h-28 rounded-2xl overflow-hidden border border-white/10 shrink-0 bg-black/60 shadow-md">
            <Image
              src="/images/bio/fred-duck-shoulder.jpg"
              alt="Frederick de Ruiter smiling warmly with his canine co-pilot Duck resting his chin over Fred's shoulder"
              fill
              sizes="112px"
              className="object-cover"
            />
          </div>
          <div className="text-center sm:text-left flex-1 min-w-0">
            <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2 mb-1">
              <span className="font-mono text-sm font-bold text-white">
                Frederick de Ruiter
              </span>
              <span className="text-xs font-mono text-zinc-400">
                • Canine Co-Pilot Duck
              </span>
            </div>
            <p className="text-xs text-zinc-300 leading-relaxed font-sans mb-2">
              Clinical software engineering, distributed systems, web
              experiments, and talking about dogs and video games.
            </p>
            <div className="flex items-center justify-center sm:justify-start gap-3 text-[11px] font-mono text-accent">
              <span>● Based in Minnesota</span>
              <span className="text-zinc-400" aria-hidden="true">
                /
              </span>
              <span>● Google Meet</span>
              <span className="text-zinc-400" aria-hidden="true">
                /
              </span>
              <span>● 30-min chat</span>
            </div>
          </div>
        </div>

        {/* Interactive Agenda Customizer Header */}
        <div className="w-full flex flex-col md:flex-row items-start md:items-center justify-between mb-6 gap-4 border-b border-zinc-800/80 pb-4">
          <div>
            <div className="flex items-center gap-2 mb-1">
              <IconAdjustments className="w-4 h-4 text-accent" />
              <h2 className="text-lg font-mono font-bold text-white">
                Interactive Agenda Customizer
              </h2>
            </div>
            <p className="text-xs text-zinc-400">
              Pick up to 3 focus topics to guide our 30-minute chat.
            </p>
          </div>

          {/* Timezone Selector Badge */}
          <div className="flex max-w-full min-w-0 items-center gap-2 bg-zinc-900 border border-zinc-800 px-3 py-1.5 rounded-xl text-xs font-mono text-zinc-300">
            <IconWorld className="w-4 h-4 text-accent shrink-0" />
            <span className="text-zinc-400 shrink-0">Time Zone:</span>
            <select
              aria-label="Select Timezone"
              value={selectedTimeZone}
              onChange={(e) => setCustomTimeZone(e.target.value)}
              className="min-w-0 max-w-full truncate bg-transparent text-white font-bold focus:outline-none cursor-pointer text-xs"
            >
              {timeZoneGroups.map((group) => (
                <optgroup
                  key={group.region}
                  label={group.region}
                  className="bg-zinc-900 text-zinc-400"
                >
                  {group.zones.map((tz) => (
                    <option
                      key={tz}
                      value={tz}
                      className="bg-zinc-900 text-white"
                    >
                      {formatTimeZoneLabel(tz)}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </div>
        </div>

        {/* Feature Highlights Grid with Interactive Sub-Topics */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 w-full mb-8">
          {CONSULTATION_TOPICS.map((category) => {
            const categorySubtopicIds = category.subtopics.map((s) => s.id);
            const categorySelectedCount = categorySubtopicIds.filter(
              (id) => selectedSubtopics[id]
            ).length;
            const isCategorySelected = categorySelectedCount > 0;

            return (
              <div
                key={category.id}
                className={`p-5 rounded-2xl border transition-all flex flex-col justify-between ${
                  isCategorySelected
                    ? "bg-zinc-900/60 border-accent/50"
                    : "bg-zinc-900/30 border-zinc-800/80 hover:border-zinc-700"
                }`}
              >
                <div>
                  <div className="flex items-center justify-between mb-3">
                    <div className="p-2.5 rounded-xl bg-zinc-950 border border-zinc-800/80">
                      {category.icon}
                    </div>
                    <span
                      className={`text-[11px] font-mono px-2.5 py-1 rounded-lg border ${
                        isCategorySelected
                          ? "bg-accent/15 border-accent/40 text-accent"
                          : "bg-zinc-950 border-zinc-800 text-zinc-400"
                      }`}
                    >
                      {categorySelectedCount}/{category.subtopics.length}{" "}
                      selected
                    </span>
                  </div>

                  <h3 className="text-sm font-mono font-bold text-white mb-1.5">
                    {category.title}
                  </h3>
                  <p className="text-xs text-zinc-400 leading-relaxed mb-4">
                    {category.description}
                  </p>
                </div>

                {/* Subtopic Items */}
                <div className="space-y-2 pt-3 border-t border-zinc-800/50">
                  {category.subtopics.map((subtopic) => {
                    const active = !!selectedSubtopics[subtopic.id];
                    return (
                      <button
                        key={subtopic.id}
                        type="button"
                        onClick={() => toggleSubtopic(subtopic.id)}
                        aria-pressed={active}
                        className={`w-full flex items-center gap-2 p-2.5 rounded-xl text-left text-xs font-mono transition-all cursor-pointer border ${
                          active
                            ? "bg-accent/15 border-accent/40 text-white"
                            : "bg-zinc-950/60 border-zinc-800/60 text-zinc-400 hover:text-zinc-200 hover:border-zinc-700"
                        }`}
                      >
                        <span
                          className={`w-3.5 h-3.5 rounded border flex items-center justify-center shrink-0 transition-colors ${
                            active
                              ? "bg-accent border-accent text-zinc-950"
                              : "border-zinc-700 bg-transparent"
                          }`}
                        >
                          {active && (
                            <IconCheck className="w-2.5 h-2.5 stroke-[3]" />
                          )}
                        </span>
                        <span className="truncate min-w-0">
                          {subtopic.title}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>

        {/* Agenda Real-time Summary Banner */}
        <div className="w-full mb-10 p-5 rounded-2xl bg-zinc-900/40 border border-zinc-800 flex flex-col gap-3">
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
            <StatusRegion variant="status" className="space-y-1 min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-mono uppercase tracking-wider text-zinc-400">
                  Agenda Summary
                </span>
                <span className="text-xs font-mono text-accent bg-accent/10 border border-accent/20 px-2 py-0.5 rounded-full">
                  {selectedCount > 0
                    ? `${selectedCount} topic${selectedCount === 1 ? "" : "s"} selected`
                    : "Default 30-min settings"}
                </span>
              </div>
              <p className="text-sm font-mono font-bold text-white break-words">
                {computedSubject}
              </p>
            </StatusRegion>

            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              {selectedCount > 0 && (
                <button
                  type="button"
                  onClick={clearSelection}
                  className="text-xs font-mono px-3 py-1.5 rounded-xl bg-zinc-950 border border-zinc-800 text-zinc-300 hover:text-white hover:border-zinc-600 transition-colors cursor-pointer"
                >
                  Clear selection
                </button>
              )}
              <div className="flex items-center gap-1.5 text-xs font-mono text-amber-400 bg-amber-400/10 border border-amber-400/20 px-3 py-1.5 rounded-xl">
                <IconClock className="w-4 h-4" />
                <span>30-min Google Meet</span>
              </div>
            </div>
          </div>

          <StatusRegion
            variant="status"
            className="pt-3 border-t border-zinc-800/80 text-xs font-sans text-amber-300/90 leading-relaxed"
          >
            {selectedCount > RECOMMENDED_MAX_TOPICS
              ? "A 30-minute call works best with 1 to 3 focus topics. You can trim your list for a tighter chat or share broader notes in the message form below."
              : null}
          </StatusRegion>
        </div>

        {/* Interactive Booking Action Card */}
        <div className="w-full p-8 md:p-12 rounded-3xl bg-zinc-900/30 border border-zinc-800/80 hover:border-accent/40 transition-all shadow-2xl relative overflow-hidden flex flex-col items-center text-center mb-12">
          <div className="w-16 h-16 rounded-2xl bg-accent/10 border border-accent/30 flex items-center justify-center mb-6 text-accent">
            <IconCalendar className="w-8 h-8" />
          </div>

          <h2 className="text-2xl sm:text-3xl font-extrabold font-mono text-white mb-3 tracking-tight">
            Find a time that works
          </h2>
          <p className="text-sm text-zinc-400 max-w-xl mb-8 leading-relaxed font-sans">
            Copy your customized agenda and open Google Calendar in one click,
            then paste the summary into the booking description.
          </p>

          <div className="w-full max-w-xl flex flex-col items-center gap-4">
            <div className="w-full flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-3">
              <button
                type="button"
                onClick={handleCopyAndOpenCalendar}
                className="flex-1 inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-xl bg-accent text-zinc-950 font-mono font-bold text-xs hover:bg-amber-400 active:scale-[0.98] transition-all duration-200 cursor-pointer shadow-lg"
              >
                <IconCalendar className="w-4 h-4 shrink-0" />
                <span>Copy agenda &amp; open calendar</span>
                <IconExternalLink className="w-3.5 h-3.5 shrink-0" />
              </button>

              <button
                type="button"
                onClick={handleCopyAgendaOnly}
                className={`inline-flex items-center justify-center gap-2 px-4 py-3.5 rounded-xl font-mono font-bold text-xs transition-all duration-200 cursor-pointer border active:scale-[0.98] ${
                  copied
                    ? "bg-emerald-500/20 border-emerald-500/50 text-emerald-300"
                    : "bg-zinc-900 border-zinc-700 text-zinc-200 hover:text-white hover:border-accent/50 hover:bg-zinc-800"
                }`}
              >
                {copied ? (
                  <>
                    <IconCheck className="w-4 h-4 text-emerald-400 shrink-0" />
                    <span>Agenda copied</span>
                  </>
                ) : (
                  <>
                    <IconCopy className="w-4 h-4 text-accent shrink-0" />
                    <span>Copy agenda only</span>
                  </>
                )}
              </button>
            </div>

            <a
              href={GOOGLE_CALENDAR_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 text-xs font-mono text-zinc-300 hover:text-accent underline underline-offset-4 decoration-zinc-700 hover:decoration-accent transition-colors"
            >
              <span>Open Google Calendar directly</span>
              <IconExternalLink className="w-3.5 h-3.5" />
            </a>

            <StatusRegion
              variant="status"
              className={`w-full text-xs font-sans leading-relaxed ${
                handoffStatus
                  ? handoffStatus.tone === "success"
                    ? "px-4 py-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-300"
                    : "px-4 py-2.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-300"
                  : ""
              }`}
            >
              {handoffStatus ? handoffStatus.message : null}
            </StatusRegion>
          </div>

          {/* Booking Specs Pills */}
          <div className="mt-10 pt-8 border-t border-zinc-800/60 w-full flex flex-wrap items-center justify-center gap-6 text-xs font-mono text-zinc-400">
            <span className="flex items-center gap-2">
              <IconClock className="w-4 h-4 text-accent" />
              <span>30-Minute Session</span>
            </span>
            <span className="flex items-center gap-2">
              <IconVideo className="w-4 h-4 text-accent" />
              <span>Google Meet</span>
            </span>
            <span className="flex items-center gap-2">
              <IconMail className="w-4 h-4 text-accent" />
              <span>Email Confirmation</span>
            </span>
          </div>
        </div>

        {/* Direct Contact Alternative Endpoints with Pre-filled Agenda */}
        <div className="mt-4 pt-8 border-t border-zinc-900/80 w-full flex flex-col items-center text-center">
          <p className="text-xs font-mono text-zinc-400 uppercase tracking-widest mb-4">
            Prefer direct email or messaging?
          </p>
          <div className="flex flex-wrap items-center justify-center gap-4 mb-8">
            <a
              href="https://www.linkedin.com/in/frederick-de-ruiter-88012467/"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-zinc-900/60 border border-zinc-800 text-xs font-mono text-zinc-300 hover:text-accent hover:border-accent/40 transition-colors"
            >
              <IconCheck className="w-4 h-4 text-accent" />
              <span>LinkedIn Profile</span>
              <IconExternalLink className="w-3.5 h-3.5 text-zinc-400" />
            </a>
          </div>

          <div className="w-full max-w-2xl text-left">
            <ContactForm
              draftKey="portfolio_contact_form_draft_schedule"
              initialIntent="collaboration"
              initialSubject={computedSubject}
              initialMessage={computedMessage}
            />
          </div>
        </div>

        <FAQAccordion
          items={SCHEDULE_FAQ}
          pageUrl="/schedule"
          className="mt-12 mb-4"
        />

        {/* Sequential Next / Prev Flow */}
        <NextPrevNav
          prev={{
            title: "Architectural Archetype Simulator",
            href: "/simulator",
            label: "Systems Tool",
            tag: "Incident Commander",
          }}
          next={{
            title: "Arcade Games Hub",
            href: "/arcade",
            label: "Interactive Labs",
            tag: `${ARCADE_GAME_COUNT} Playable Games`,
          }}
          backToHub={{
            title: "Return to Portfolio",
            href: "/",
          }}
        />
      </div>
    </PageLayout>
  );
}
