"use client";

import React from "react";
import { IntentLink } from "@/components/ui/IntentLink";
import { motion, useReducedMotion } from "framer-motion";
import { cn } from "@/lib/utils";
import { usePretextLayout } from "@/hooks/usePretextLayout";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import { AnimatedGridPattern } from "@/components/AnimatedGridPattern";
import { designManifest } from "@/lib/design-manifest";
import { CLINICAL_JOURNEY } from "@/lib/clinical-journey";
import {
  IconArrowRight,
  IconCalendar,
  IconFolderCode,
  IconStethoscope,
} from "@tabler/icons-react";

interface HeroHeadlineProps {
  text: string;
}

export const HeroHeadline: React.FC<HeroHeadlineProps> = ({ text }) => {
  const shouldReduceMotion = useReducedMotion();
  const isMobile = useMediaQuery("(max-width: 767px)");
  const { ref, height, isReady } = usePretextLayout({
    text,
    fontSize: 54,
    lineHeight: 60,
    fontFamilyVariable: "--font-heading",
    getResponsiveMetrics: (width) => {
      if (width < 450) {
        return { fontSize: 32, lineHeight: 36 };
      } else if (width < 768) {
        return { fontSize: 40, lineHeight: 46 };
      }
      return { fontSize: 54, lineHeight: 60 };
    },
  });

  const words = text.split(" ");

  const containerVariants = {
    hidden: {},
    visible: {
      transition: {
        staggerChildren: shouldReduceMotion ? 0.02 : 0.04,
      },
    },
  };

  // Transform-only entrance (#817). The words must never start at opacity 0:
  // Chromium and WebKit skip fully transparent text when scoring LCP
  // candidacy, so a fade-in swaps the already-painted static fallback for an
  // invisible layer and pushes the recorded LCP out to wherever the animation
  // settles. Translating and scaling from an opaque start keeps every frame a
  // valid paint candidate, runs on the compositor, and preserves the staggered
  // spring entrance.
  const wordVariants = {
    hidden: { y: 14, scale: 0.97 },
    visible: {
      y: 0,
      scale: 1,
      transition: { ...designManifest.motion.springs.hero, mass: 0.35 },
    },
  };

  return (
    <div
      style={{ minHeight: isReady && height ? `${height}px` : undefined }}
      className="relative w-full max-w-4xl min-h-[72px] sm:min-h-[90px] lg:min-h-[110px] mb-4 sm:mb-6 transition-[min-height] duration-250 ease-[cubic-bezier(0.16,1,0.3,1)]"
    >
      <h1
        ref={ref}
        data-pretext-layer="heading"
        className="fluid-heading-hero font-extrabold tracking-tight text-left text-white leading-tight heading-editorial w-full select-text"
      >
        {!isReady || isMobile ? (
          text
        ) : (
          <>
            {/* aria-label is prohibited on a paragraph and unreliable on
                a heading, so screen readers get a visually hidden copy. */}
            <span className="sr-only">{text}</span>
            <motion.span
              aria-hidden="true"
              variants={containerVariants}
              initial={shouldReduceMotion ? false : "hidden"}
              animate="visible"
              className="flex flex-wrap justify-start"
            >
              {words.map((word, i) => (
                <React.Fragment key={i}>
                  <motion.span
                    aria-hidden="true"
                    variants={wordVariants}
                    className="inline-block mr-[0.22em] will-change-transform text-white font-extrabold"
                  >
                    {word}
                  </motion.span>
                  {i < words.length - 1 ? " " : null}
                </React.Fragment>
              ))}
            </motion.span>
          </>
        )}
      </h1>
    </div>
  );
};

interface HeroTextProps {
  text: string;
}

export const HeroText: React.FC<HeroTextProps> = ({ text }) => {
  const shouldReduceMotion = useReducedMotion();
  const isMobile = useMediaQuery("(max-width: 767px)");
  const { ref, height, isReady } = usePretextLayout({
    text,
    fontSize: 16,
    lineHeight: 28,
    fontFamilyVariable: "--font-sans",
    getResponsiveMetrics: (width) => {
      if (width < 640) {
        return { fontSize: 14, lineHeight: 22 };
      }
      return { fontSize: 16, lineHeight: 26 };
    },
  });

  const words = text.split(" ");

  const containerVariants = {
    hidden: {},
    visible: {
      transition: {
        staggerChildren: shouldReduceMotion ? 0.01 : 0.015,
        delayChildren: shouldReduceMotion ? 0.1 : 0.3,
      },
    },
  };

  // Transform-only entrance (#817), matching HeroHeadline. The hero intro sits
  // directly beneath the headline and is a plausible LCP candidate in its own
  // right at narrow widths, so it must not start transparent either.
  const wordVariants = {
    hidden: { y: 8, scale: 0.98 },
    visible: {
      y: 0,
      scale: 1,
      transition: { ...designManifest.motion.springs.heroBeam, mass: 0.25 },
    },
  };

  return (
    <div
      style={{ minHeight: isReady && height ? `${height}px` : undefined }}
      className="relative w-full max-w-2xl min-h-[48px] sm:min-h-[54px] mb-6 sm:mb-8 transition-[min-height] duration-200 ease-[cubic-bezier(0.16,1,0.3,1)]"
    >
      <p
        ref={ref}
        data-pretext-layer="body"
        className="text-zinc-300 fluid-body leading-relaxed text-left w-full select-text"
      >
        {!isReady || isMobile ? (
          text
        ) : (
          <>
            {/* aria-label is prohibited on a paragraph and unreliable on
                a heading, so screen readers get a visually hidden copy. */}
            <span className="sr-only">{text}</span>
            <motion.span
              aria-hidden="true"
              variants={containerVariants}
              initial={shouldReduceMotion ? false : "hidden"}
              animate="visible"
              className="flex flex-wrap justify-start"
            >
              {words.map((word, i) => (
                <React.Fragment key={i}>
                  <motion.span
                    aria-hidden="true"
                    variants={wordVariants}
                    className="inline-block mr-[0.3em] will-change-transform"
                  >
                    {word}
                  </motion.span>
                  {i < words.length - 1 ? " " : null}
                </React.Fragment>
              ))}
            </motion.span>
          </>
        )}
      </p>
    </div>
  );
};

const HeroClinicalShowcase: React.FC = () => {
  const firstStep = CLINICAL_JOURNEY[0]!;

  return (
    <aside
      data-testid="hero-clinical-showcase"
      aria-labelledby="hero-clinical-showcase-title"
      className="@container w-full min-w-0 rounded-2xl bg-[#13151a] border border-white/10 p-4 sm:p-5 shadow-2xl"
    >
      <div className="flex items-center justify-between gap-2 mb-3">
        <span className="inline-flex min-w-0 items-center gap-1.5 px-2.5 py-1 rounded-full bg-amber-500/10 border border-amber-500/25 text-[10px] font-mono font-semibold uppercase tracking-wider text-amber-300">
          <IconStethoscope
            className="w-3.5 h-3.5 text-amber-400 shrink-0"
            aria-hidden="true"
          />
          <span className="truncate">Clinical Showcase</span>
        </span>
        <span className="shrink-0 font-mono text-[10px] uppercase tracking-wider text-emerald-400">
          5 Live Steps
        </span>
      </div>

      <h2
        id="hero-clinical-showcase-title"
        className="text-base sm:text-lg font-bold tracking-[-0.02em] text-white mb-1"
      >
        One clinical study, protocol to portfolio.
      </h2>
      <p className="text-xs text-zinc-400 leading-relaxed mb-3">
        Explore synthetic USDM protocol design, CDASH forms, drift simulation,
        SDTM/ADaM lineage, and governed portfolio metrics.
      </p>

      <ol className="flex flex-col gap-1.5 mb-4">
        {CLINICAL_JOURNEY.map((step, index) => (
          <li key={step.id} className="min-w-0">
            <IntentLink
              href={step.href}
              className="group min-h-11 w-full min-w-0 flex items-center justify-between gap-2.5 rounded-xl border border-white/[0.08] bg-[#0d0e11] px-3 py-2 text-left transition-colors hover:border-amber-500/40 hover:bg-zinc-900/80 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 focus-visible:ring-offset-2 focus-visible:ring-offset-[#13151a]"
            >
              <span className="flex min-w-0 items-center gap-2.5">
                <span className="shrink-0 font-mono text-[11px] font-bold tabular-nums text-amber-400">
                  {String(index + 1).padStart(2, "0")}
                </span>
                <span className="min-w-0 flex flex-col">
                  <span className="truncate text-xs font-semibold text-zinc-100 group-hover:text-white">
                    {step.title}
                  </span>
                  <span className="truncate text-[11px] font-mono text-zinc-400">
                    {step.stage}
                  </span>
                </span>
              </span>
              <IconArrowRight
                className="w-3.5 h-3.5 shrink-0 text-zinc-500 group-hover:text-amber-400 transition-colors"
                aria-hidden="true"
              />
            </IntentLink>
          </li>
        ))}
      </ol>

      <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 pt-3 border-t border-white/[0.08]">
        <IntentLink
          href={firstStep.href}
          className="min-h-11 flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-amber-400/15 hover:bg-amber-400/25 border border-amber-400/35 px-3.5 py-2 text-xs font-mono font-bold text-amber-300 transition-colors active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 focus-visible:ring-offset-2 focus-visible:ring-offset-[#13151a]"
        >
          <span>Launch Study Studio</span>
          <IconArrowRight className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        </IntentLink>
        <IntentLink
          href="/clinical"
          className="min-h-11 inline-flex items-center justify-center gap-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 px-3.5 py-2 text-xs font-mono font-semibold text-zinc-200 hover:text-white transition-colors active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 focus-visible:ring-offset-2 focus-visible:ring-offset-[#13151a]"
        >
          <span>Full Overview</span>
        </IntentLink>
      </div>
    </aside>
  );
};

interface HeroProps {
  className?: string;
}

export const Hero: React.FC<HeroProps> = ({ className }) => {
  const shouldReduceMotion = useReducedMotion();
  const headline = "Hi, I’m Fred. I make complicated things usable.";
  const introText =
    "My background is in clinical research. I build software for the fiddly parts: messy data, complicated forms, and rules that need to hold up. I also made a loon shoot lasers. There’s room for both.";

  return (
    <section
      id="hero"
      className={cn(
        "section-isolate relative min-h-0 lg:min-h-[min(44rem,calc(100dvh-2rem))] w-full flex flex-col justify-center items-center overflow-hidden bg-[#0d0e11] px-4 sm:px-6 md:px-8 lg:px-12 pt-24 pb-12 sm:pt-28 sm:pb-14 lg:pt-28 lg:pb-16",
        className
      )}
    >
      {/* 1. Precision Grid Background with Radial Mask */}
      <div className="absolute inset-0 z-0 opacity-25 [mask-image:radial-gradient(ellipse_75%_65%_at_50%_45%,#000_65%,transparent_100%)] pointer-events-none">
        <AnimatedGridPattern
          numSquares={35}
          maxOpacity={0.12}
          duration={5}
          repeatDelay={1}
          className="fill-amber-500/15 stroke-white/10"
        />
      </div>

      {/* 2. Architectural Blueprint Corner Cues (desktop) */}
      <div className="hidden lg:flex absolute top-20 left-12 items-center gap-2 text-[10px] font-mono text-zinc-600 select-none">
        <span className="text-amber-500/60">[+]</span>
        <span>CLINICAL DATA / SOFTWARE / SIDE QUESTS</span>
      </div>
      <div className="hidden lg:flex absolute top-20 right-12 items-center gap-2 text-[10px] font-mono text-zinc-600 select-none">
        <span>LOC: Minneapolis</span>
        <span className="text-amber-500/60">[+]</span>
      </div>

      {/* 3. Hero Split Grid Container */}
      <div className="relative z-10 w-full max-w-6xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-center">
        {/* Left Column: Editorial Statement & Actions */}
        <div className="lg:col-span-7 min-w-0 flex flex-col items-start text-left">
          {/* Micro Brand Identifier. Every entrance below keeps the same
              `initial` on the server and the client and only drops its
              duration to 0 under reduced motion, so hydration matches (#2893).
              They move without fading, like the headline: `opacity: 0` in the
              server HTML hides the page's main links until its JavaScript has
              loaded, and for good if it never does. */}
          <motion.div
            initial={{ y: -8 }}
            animate={{ y: 0 }}
            transition={
              shouldReduceMotion
                ? { duration: 0 }
                : { duration: 0.5, ease: "easeOut" }
            }
            className="inline-flex items-center gap-2 px-3 py-1 mb-4 sm:mb-5 text-[10px] sm:text-xs font-mono font-semibold tracking-[0.15em] uppercase text-amber-300 bg-amber-500/10 border border-amber-500/25 rounded-full"
          >
            <span className="w-1.5 h-1.5 rounded-full bg-amber-400" />
            <span>FREDERICK DE RUITER / SOFTWARE &amp; SYSTEMS</span>
          </motion.div>

          {/* Dynamic Staggered Pretext-powered Title */}
          <HeroHeadline text={headline} />

          {/* Dynamic Pretext-powered Description */}
          <HeroText text={introText} />

          {/* CTA Action Group */}
          <motion.div
            initial={{ y: 16 }}
            animate={{ y: 0 }}
            transition={
              shouldReduceMotion
                ? { duration: 0 }
                : {
                    delay: 0.5,
                    duration: 0.6,
                    ...designManifest.motion.springs.smooth,
                  }
            }
            className="w-full flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center justify-start gap-3 mt-1"
          >
            {/* Primary Action: Clinical Showcase */}
            <IntentLink
              href="/clinical"
              className="w-full sm:w-auto min-h-[48px] inline-flex items-center justify-center gap-2 px-6 py-3 text-xs sm:text-sm font-mono font-bold text-black bg-amber-400 hover:bg-amber-300 rounded-xl transition-all duration-200 hover:scale-[1.02] active:scale-[0.98] shadow-lg shadow-amber-500/10 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 focus-visible:ring-offset-2 focus-visible:ring-offset-[#0d0e11]"
            >
              <span>Explore Clinical Showcase</span>
              <IconArrowRight className="w-4 h-4 shrink-0" aria-hidden="true" />
            </IntentLink>

            {/* Secondary Actions: Consulting Office Hours & Case Studies */}
            <div className="grid grid-cols-1 xs:grid-cols-2 gap-2.5 w-full sm:w-auto sm:flex sm:flex-row sm:gap-3">
              <IntentLink
                href="/schedule"
                className="min-h-[44px] inline-flex items-center justify-center gap-2 px-4 sm:px-5 py-3 text-xs font-mono font-semibold text-zinc-200 hover:text-white bg-white/5 hover:bg-white/10 border border-white/10 rounded-xl transition-all duration-200 active:scale-[0.98] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 focus-visible:ring-offset-2 focus-visible:ring-offset-[#0d0e11]"
              >
                <IconCalendar
                  className="w-4 h-4 text-amber-400 shrink-0"
                  aria-hidden="true"
                />
                <span className="truncate">Book Office Hours</span>
              </IntentLink>
              <a
                href="#case-studies"
                className="min-h-[44px] inline-flex items-center justify-center gap-2 px-4 sm:px-5 py-3 text-xs font-mono font-semibold text-zinc-300 hover:text-white bg-white/5 hover:bg-white/10 border border-white/10 rounded-xl transition-all duration-200 active:scale-[0.98] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 focus-visible:ring-offset-2 focus-visible:ring-offset-[#0d0e11]"
              >
                <IconFolderCode
                  className="w-4 h-4 text-zinc-400 shrink-0"
                  aria-hidden="true"
                />
                <span className="truncate">Selected Case Studies</span>
              </a>
            </div>
          </motion.div>

          {/* Micro Invariant Telemetry Badges */}
          <div className="mt-6 pt-5 border-t border-white/5 w-full flex flex-wrap items-center justify-start gap-4 sm:gap-6 text-[10px] font-mono text-zinc-400 select-none">
            <span className="flex items-center gap-1.5">
              <span className="w-1.5 h-1.5 rounded-full bg-amber-400" />
              <span>CLINICAL OPERATIONS EXPERIENCE</span>
            </span>
            <IntentLink
              href="/case-studies/designing-for-my-brother"
              className="flex items-center gap-1.5 hover:text-amber-300 transition-colors"
            >
              <span className="w-1.5 h-1.5 rounded-full bg-amber-400" />
              <span>ACCESSIBILITY: FOR MY BROTHER ↗</span>
            </IntentLink>
            <span className="flex items-center gap-1.5">
              <span className="w-1.5 h-1.5 rounded-full bg-amber-400" />
              <span>SOURCE ON GITHUB</span>
            </span>
          </div>
        </div>

        {/* Right Column: Compact Clinical Journey Showcase */}
        <motion.div
          initial={{ y: 20 }}
          animate={{ y: 0 }}
          transition={
            shouldReduceMotion
              ? { duration: 0 }
              : {
                  delay: 0.4,
                  duration: 0.7,
                  ...designManifest.motion.springs.smooth,
                }
          }
          className="lg:col-span-5 min-w-0 w-full"
        >
          <HeroClinicalShowcase />
        </motion.div>
      </div>
    </section>
  );
};
