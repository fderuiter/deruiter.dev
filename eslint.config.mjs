import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";
import jsxA11y from "eslint-plugin-jsx-a11y";
import reactHooks from "eslint-plugin-react-hooks";

// Flat config replaces, never merges, a rule's options when a later block that
// matches the same file sets the rule again. A block that sets
// no-restricted-syntax must restate every restriction it means to keep, so the
// shared ones are named here and spread into each block (#1119, #1123).
const nestedMathRestriction = {
  selector:
    "CallExpression[callee.object.name='Math'][callee.property.name=/^(min|max)$/] CallExpression[callee.object.name='Math'][callee.property.name=/^(min|max)$/]",
  message:
    "Do not use inline nested Math.min or Math.max. Use clamp() from @/lib/utils or lerp() from lib/game-utils.ts instead.",
};

const processEnvRestriction = {
  selector: "MemberExpression[object.name='process'][property.name='env']",
  message:
    "Direct access to process.env is forbidden in application modules. Access configuration exclusively through validated schema exports in '@/lib/env'.",
};

const clipboardRestriction = {
  selector:
    "MemberExpression[object.name='navigator'][property.name='clipboard']",
  message:
    "Do not access navigator.clipboard directly. Use copyToClipboard from @/lib/clipboard, useClipboard hook from @/hooks/useClipboard, or <CopyButton /> component instead.",
};

const vibrateRestriction = {
  object: "navigator",
  property: "vibrate",
  message:
    "Do not call navigator.vibrate directly. Use triggerHaptic from @/lib/haptics, which handles SSR, unsupported browsers and permission errors.",
};

const storageMessage =
  "Do not access Web Storage directly. Use safeGetItem, safeSetItem, safeGetRawItem, safeSetRawItem or safeRemoveItem from @/lib/safe-storage, or the usePersistentState hook from @/hooks/usePersistentState, which handle SSR, blocked storage and quota errors.";

const storagePropertyRestrictions = ["window", "globalThis"].flatMap((object) =>
  ["localStorage", "sessionStorage"].map((property) => ({
    object,
    property,
    message: storageMessage,
  }))
);

const storageGlobalRestrictions = ["localStorage", "sessionStorage"].map(
  (name) => ({ name, message: storageMessage })
);

// Files where direct Web Storage access is deliberate (#1631). Add a file here
// only when lib/safe-storage genuinely cannot be used, with its reason:
//   lib/safe-storage.ts        the wrapper itself.
//   lib/garmin/engine.ts       also bundled alone into .next/standalone-engine/garmin-engine.js
//                              as a browser IIFE (scripts/build-standalone-engine.ts);
//                              lib/safe-storage pulls in the logger, Sentry and
//                              Next.js code that bundle cannot resolve (#1633).
//   components/patrol/MedicalDisclaimerBanner.tsx
//                              the dismissal is per browser session by design,
//                              and lib/safe-storage wraps localStorage only.
//   components/study-data/handoff-storage.ts
//                              the CRF Studio handoff lives in one tab by design
//                              (#2595), and lib/safe-storage wraps localStorage
//                              only.
//   lib/clinical-study-context.ts
//                              the study picked on /clinical and /study-data is
//                              kept for one tab by design (#3157), and
//                              lib/safe-storage wraps localStorage only.
// app/layout.tsx needs no entry: its pre-hydration font-mode script reads
// localStorage inside a string literal, which these rules do not inspect.
const storageExemptFiles = [
  "lib/safe-storage.ts",
  "lib/garmin/engine.ts",
  "components/patrol/MedicalDisclaimerBanner.tsx",
  "components/study-data/handoff-storage.ts",
  "lib/clinical-study-context.ts",
];

const storageUnrestrictedFiles = storageExemptFiles;

// The files that implement what the global restrictions point callers to.
// lib/utils/number-format.ts holds clamp() itself; lib/arcade/utils.ts and lib/game-utils.ts re-export it.
const restrictedSyntaxHelperFiles = [
  "lib/game-utils.ts",
  "lib/arcade/utils.ts",
  "lib/utils/number-format.ts",
  "components/providers/AudioProvider.tsx",
  "lib/clipboard.ts",
];

const applicationModuleFiles = [
  "app/**/*.{ts,tsx,js,jsx}",
  "lib/**/*.{ts,tsx,js,jsx}",
  "components/**/*.{ts,tsx,js,jsx}",
  "hooks/**/*.{ts,tsx,js,jsx}",
];

const envExemptFiles = [
  "lib/env.ts",
  "lib/client-env.ts",
  "lib/dx/**",
  "app/generated/**",
];

const dxRestrictedImportPaths = [
  {
    name: "@/lib/dx",
    message:
      "@/lib/dx is for Node scripts and CLIs only and must never be imported from app/, components/, or hooks/.",
  },
];

const dxRestrictedImportPatterns = [
  {
    group: ["@/lib/dx/*", "**/lib/dx", "**/lib/dx/**"],
    message:
      "lib/dx is for Node scripts and CLIs only and must never be imported from app/, components/, or hooks/.",
  },
];

const arcadeGameFiles = [
  "app/arcade/**/*.{ts,tsx,js,jsx}",
  "components/arcade/**/*.{ts,tsx,js,jsx}",
  "components/clinical-trial-chaos/**/*.{ts,tsx,js,jsx}",
  "components/ClinicalTrialChaos.tsx",
  "components/for-better-or-bulk/**/*.{ts,tsx,js,jsx}",
  "components/garmin-watch/**/*.{ts,tsx,js,jsx}",
  "components/GarminWatchSimulator.tsx",
  "components/laser-loon/**/*.{ts,tsx,js,jsx}",
  "components/LaserLoon.tsx",
  "components/patty-drive-thru/**/*.{ts,tsx,js,jsx}",
  "components/protocol-drift/**/*.{ts,tsx,js,jsx}",
  "components/QuasiPerfectPuzzler/**/*.{ts,tsx,js,jsx}",
  "components/retro-labyrinth/**/*.{ts,tsx,js,jsx}",
  "components/study-director/**/*.{ts,tsx,js,jsx}",
  "components/study-director-world/**/*.{ts,tsx,js,jsx}",
  "components/trial-and-error/**/*.{ts,tsx,js,jsx}",
  "components/working-with-duck/**/*.{ts,tsx,js,jsx}",
];

const arcadeReducedMotionExemptFiles = [
  "components/arcade/PlayCabinet.tsx",
  "hooks/useArcadeFx.ts",
  "hooks/useArcadeCalmMotion.ts",
  "lib/arcade/polish/policy.ts",
];

const arcadeReducedMotionSyntaxRestrictions = [
  {
    selector: "Literal[value=/prefers-reduced-motion:\\s*reduce/i]",
    message:
      "Do not query prefers-reduced-motion directly in arcade game files. Use useArcadeCalmMotion() from @/hooks/useArcadeCalmMotion (or fx.calmMotion) in React components, or resolveReducedEffectsPolicy().reduced from @/lib/arcade/polish in imperative helpers.",
  },
  {
    selector: "TemplateElement[value.raw=/prefers-reduced-motion:\\s*reduce/i]",
    message:
      "Do not query prefers-reduced-motion directly in arcade game files. Use useArcadeCalmMotion() from @/hooks/useArcadeCalmMotion (or fx.calmMotion) in React components, or resolveReducedEffectsPolicy().reduced from @/lib/arcade/polish in imperative helpers.",
  },
];

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    plugins: {
      "react-hooks": reactHooks,
    },
    linterOptions: {
      reportUnusedDisableDirectives: "warn",
    },
    rules: {
      "@typescript-eslint/no-unused-vars": [
        "warn",
        {
          argsIgnorePattern: "^_",
          varsIgnorePattern: "^_",
          caughtErrorsIgnorePattern: "^_",
        },
      ],
    },
  },
  // Reuse the jsx-a11y plugin already registered by eslint-config-next/core-web-vitals
  // and enforce all 34 recommended rules at error level across JS/JSX/TS/TSX files.
  {
    files: ["**/*.{js,jsx,ts,tsx}"],
    rules: {
      ...jsxA11y.flatConfigs.recommended.rules,
    },
  },
  // Application logging goes through the StructuredLogger in lib/logger.ts,
  // which sanitizes errors and reports to Sentry (#1137, #1475). no-console sits
  // in a block of its own because flat config replaces a rule's options when a
  // later block matching the same file sets that rule again. The exemptions are
  // the places where console output is the point, or where the logger cannot
  // be used:
  //   lib/dx/**                  CLIs whose console output is their interface
  //                              (scripts/ is outside the block for the same reason).
  //   lib/logger.ts              the logger's own console sink.
  //   lib/env.ts                 the logger depends on it, so it cannot log through it.
  //   lib/build-integrity.ts     build-time stderr is deliberate.
  //   hooks/useConsoleArt.ts     the console art Easter egg.
  // client-sentry.ts and instrumentation-client.ts consume StructuredLogger safely
  // now that logger core dynamically binds Sentry telemetry SDK dispatches.
  {
    files: [
      "app/**/*.{ts,tsx,js,jsx}",
      "components/**/*.{ts,tsx,js,jsx}",
      "lib/**/*.{ts,tsx,js,jsx}",
      "hooks/**/*.{ts,tsx,js,jsx}",
      "instrumentation*.ts",
    ],
    ignores: [
      "app/generated/**",
      "lib/dx/**",
      "lib/logger.ts",
      "lib/env.ts",
      "lib/build-integrity.ts",
      "hooks/useConsoleArt.ts",
    ],
    rules: {
      "no-console": "error",
    },
  },
  // Haptics go through triggerHaptic (#1130) and Web Storage goes through
  // lib/safe-storage (#1631). These use no-restricted-properties rather than
  // no-restricted-syntax because flat config replaces a rule's options when a
  // later block matching the same file sets that rule again, so a selector added
  // to the no-restricted-syntax blocks below would be silently dropped for
  // application modules. For the same reason each of the next three blocks
  // restates every restriction that applies to its files.
  {
    files: applicationModuleFiles,
    ignores: ["lib/haptics.ts", ...storageUnrestrictedFiles],
    rules: {
      "no-restricted-properties": [
        "error",
        vibrateRestriction,
        ...storagePropertyRestrictions,
      ],
      "no-restricted-globals": ["error", ...storageGlobalRestrictions],
    },
  },
  {
    files: storageUnrestrictedFiles,
    rules: {
      "no-restricted-properties": ["error", vibrateRestriction],
    },
  },
  {
    files: ["lib/haptics.ts"],
    rules: {
      "no-restricted-properties": ["error", ...storagePropertyRestrictions],
      "no-restricted-globals": ["error", ...storageGlobalRestrictions],
    },
  },
  {
    files: ["**/*.ts", "**/*.tsx", "**/*.js", "**/*.jsx"],
    ignores: [
      ...restrictedSyntaxHelperFiles,
      "__tests__/**",
      "vitest.setup.ts",
    ],
    rules: {
      "no-restricted-syntax": [
        "error",
        nestedMathRestriction,
        clipboardRestriction,
        {
          selector:
            "JSXAttribute[name.name='style'] ObjectExpression > Property[key.type='Identifier']",
          message:
            "Unconstrained raw inline style property detected in JSX. Replace raw inline style properties with Tailwind utility classes or CSS custom variables (--*).",
        },
        {
          selector:
            "JSXAttribute[name.name='style'] ObjectExpression > Property[key.type='Literal'][key.value=/^(?!--).*/]",
          message:
            "Unconstrained raw inline style property detected in JSX. Replace raw inline style properties with Tailwind utility classes or CSS custom variables (--*).",
        },
      ],
    },
  },
  // Application modules. This block replaces the one above for these files,
  // so it restates the nested Math.min/max and navigator.clipboard
  // restrictions next to process.env. The inline-style restriction is not
  // restated yet: turning it on here needs its own call-site migration.
  {
    files: applicationModuleFiles,
    ignores: [...envExemptFiles, ...restrictedSyntaxHelperFiles],
    rules: {
      "no-restricted-syntax": [
        "error",
        nestedMathRestriction,
        clipboardRestriction,
        processEnvRestriction,
      ],
    },
  },
  // The helper files keep only the process.env restriction, as before.
  {
    files: restrictedSyntaxHelperFiles,
    rules: {
      "no-restricted-syntax": ["error", processEnvRestriction],
    },
  },
  // lib/dx re-exports Node-only CLIs and diagnostics (node:fs, node:child_process)
  // and must never enter application route, component, or hook bundles. Kept in
  // its own block so flat config never replaces no-restricted-imports elsewhere.
  {
    files: [
      "app/**/*.{ts,tsx,js,jsx}",
      "components/**/*.{ts,tsx,js,jsx}",
      "hooks/**/*.{ts,tsx,js,jsx}",
    ],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: dxRestrictedImportPaths,
          patterns: dxRestrictedImportPatterns,
        },
      ],
    },
  },
  // Arcade game components and helpers must read calm motion through the shared
  // policy (useArcadeCalmMotion / fx.calmMotion / resolveReducedEffectsPolicy)
  // rather than raw OS prefers-reduced-motion checks, so cabinet reducedEffects
  // cannot be bypassed. Because flat config replaces rule options instead of
  // merging them, existing no-restricted-syntax and no-restricted-imports
  // restrictions for these files are restated here.
  {
    files: arcadeGameFiles,
    ignores: arcadeReducedMotionExemptFiles,
    rules: {
      "no-restricted-syntax": [
        "error",
        nestedMathRestriction,
        clipboardRestriction,
        processEnvRestriction,
        ...arcadeReducedMotionSyntaxRestrictions,
      ],
      "no-restricted-imports": [
        "error",
        {
          paths: [
            ...dxRestrictedImportPaths,
            {
              name: "@/hooks/useMediaQuery",
              importNames: ["usePrefersReducedMotion"],
              message:
                "Do not import usePrefersReducedMotion directly in arcade game files. Use useArcadeCalmMotion() from @/hooks/useArcadeCalmMotion (or fx.calmMotion from useArcadeFx) so cabinet reducedEffects is honored.",
            },
          ],
          patterns: dxRestrictedImportPatterns,
        },
      ],
    },
  },
  // Playwright specs wait on state, never on the clock (#2528). A fixed sleep
  // is either wasted time or a flake on a slower runner. Wait on a web-first
  // assertion, expect.poll or toPass, or count frames with the helpers in
  // __tests__/e2e/helpers/settle.ts. The tablet kit still holds game-paced
  // sleeps that go with its split into per-game tablet specs; drop it from
  // the list then. The other blocks that set no-restricted-syntax ignore
  // __tests__/**, so nothing here is replaced.
  {
    files: ["__tests__/e2e/**/*.ts"],
    ignores: ["__tests__/e2e/tablet-kit.spec.ts"],
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector: "CallExpression[callee.property.name='waitForTimeout']",
          message:
            "Do not use waitForTimeout in e2e tests. Wait on the state it stands in for (a web-first assertion, expect.poll, toPass) or count frames with waitForAnimationFrames / waitForVisualSettle from __tests__/e2e/helpers/settle.ts.",
        },
      ],
    },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    ".vercel/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    "coverage/**",
    ".stryker-tmp/**",
    "public/*.js",
    // Agent worktrees are full second checkouts of this repository living inside
    // it. Without this, ESLint lints every file twice -- and the copies sit at
    // .claude/worktrees/<name>/... or .agents/worktrees/<name>/..., which no
    // rule-scoped ignore pattern such as "__tests__/**" matches, so test files
    // get linted under production rules.
    ".agents/**",
    ".claude/**",
  ]),
]);

export default eslintConfig;
