import { afterEach, describe, expect, it, vi } from "vitest";
import { DEMO_301_USDM } from "@/lib/study-data/presets";
import { STUDY_LENS_RULES, runStudyLensRules } from "@/lib/study-workspace";
import { createStudyValidationHost } from "@/components/study-workspace/validation-host";
import {
  STUDY_VALIDATION_PROTOCOL_VERSION,
  parseStudyValidationCommand,
  type StudyValidationCommand,
  type StudyValidationResponse,
} from "@/components/study-workspace/validation-protocol";

const CANONICAL_MESSAGES = {
  DDF00006:
    "One or more of the window attributes (windowLabel, windowLower, windowUpper) is missing.",
  DDF00007:
    'The Timing type is "Fixed Reference" (type.code=C201358) but it does not point to only one scheduled instance - relativeToScheduledInstanceId is not missing and does not contain the same value as relativeFromScheduledInstanceId.',
  DDF00080:
    "The scheduled activity instance is in the main timeline but does not refer to an epoch.",
} as const;

function cloneDemo301() {
  return structuredClone(DEMO_301_USDM);
}

function minimalTimelineDoc(timeline: Record<string, unknown>) {
  return {
    usdmVersion: "4.0.0",
    study: {
      name: "Lens Fixture Study",
      instanceType: "Study",
      versions: [
        {
          id: "sv_1",
          instanceType: "StudyVersion",
          studyDesigns: [
            {
              id: "sd_1",
              instanceType: "InterventionalStudyDesign",
              scheduleTimelines: [timeline],
            },
          ],
        },
      ],
    },
  };
}

describe("study-workspace CDISC CORE lens rules", () => {
  it("registers DDF00006, DDF00007, and DDF00080 with canonical CORE ids and messages", () => {
    expect(
      STUDY_LENS_RULES.map((rule) => ({
        ruleId: rule.ruleId,
        coreId: rule.coreId,
        message: rule.message,
      }))
    ).toEqual([
      {
        ruleId: "DDF00006",
        coreId: "CORE-000402",
        message: CANONICAL_MESSAGES.DDF00006,
      },
      {
        ruleId: "DDF00007",
        coreId: "CORE-000403",
        message: CANONICAL_MESSAGES.DDF00007,
      },
      {
        ruleId: "DDF00080",
        coreId: "CORE-000870",
        message: CANONICAL_MESSAGES.DDF00080,
      },
    ]);
  });

  it("handles null, primitive, and empty documents without throwing", () => {
    expect(runStudyLensRules(null)).toEqual([]);
    expect(runStudyLensRules(undefined)).toEqual([]);
    expect(runStudyLensRules("not-a-document")).toEqual([]);
    expect(runStudyLensRules({})).toEqual([]);
  });

  it("passes DEMO_301_USDM with zero lens findings", () => {
    expect(runStudyLensRules(DEMO_301_USDM)).toEqual([]);
  });

  describe("DDF00006 (CORE-000402): window attributes completeness", () => {
    it("passes when all three window attributes are present or all three are absent", () => {
      const doc = minimalTimelineDoc({
        id: "tl_main",
        mainTimeline: true,
        timings: [
          {
            id: "timing_full_window",
            instanceType: "Timing",
            type: { code: "C201356", decode: "After" },
            relativeFromScheduledInstanceId: "sai_2",
            relativeToScheduledInstanceId: "sai_1",
            windowLabel: "-3/+3 days",
            windowLower: "P3D",
            windowUpper: "P3D",
          },
          {
            id: "timing_no_window",
            instanceType: "Timing",
            type: { code: "C201358", decode: "Fixed Reference" },
            relativeFromScheduledInstanceId: "sai_1",
            relativeToScheduledInstanceId: null,
            windowLabel: null,
            windowLower: null,
            windowUpper: null,
          },
        ],
      });

      expect(runStudyLensRules(doc)).toEqual([]);
    });

    it("flags timings where windowLabel, windowLower, or windowUpper is partially populated", () => {
      const doc = minimalTimelineDoc({
        id: "tl_main",
        mainTimeline: true,
        timings: [
          {
            id: "timing_missing_label",
            instanceType: "Timing",
            type: { code: "C201356", decode: "After" },
            relativeFromScheduledInstanceId: "sai_2",
            relativeToScheduledInstanceId: "sai_1",
            windowLabel: "",
            windowLower: "P3D",
            windowUpper: "P3D",
          },
          {
            id: "timing_only_lower",
            instanceType: "Timing",
            type: { code: "C201356", decode: "After" },
            relativeFromScheduledInstanceId: "sai_3",
            relativeToScheduledInstanceId: "sai_1",
            windowLower: "P5D",
          },
        ],
      });

      const findings = runStudyLensRules(doc);
      expect(findings).toEqual([
        {
          ruleId: "DDF00006",
          coreId: "CORE-000402",
          severity: "error",
          message: CANONICAL_MESSAGES.DDF00006,
          path: "study.versions.0.studyDesigns.0.scheduleTimelines.0.timings.0",
          entityId: "timing_missing_label",
          entityType: "Timing",
        },
        {
          ruleId: "DDF00006",
          coreId: "CORE-000402",
          severity: "error",
          message: CANONICAL_MESSAGES.DDF00006,
          path: "study.versions.0.studyDesigns.0.scheduleTimelines.0.timings.1",
          entityId: "timing_only_lower",
          entityType: "Timing",
        },
      ]);
    });
  });

  describe("DDF00007 (CORE-000403): Fixed Reference timing target", () => {
    it("passes for non-fixed timings, fixed references without relativeTo, and self-referencing fixed timings", () => {
      const doc = minimalTimelineDoc({
        id: "tl_main",
        mainTimeline: true,
        timings: [
          {
            id: "timing_fixed_null_to",
            instanceType: "Timing",
            type: { code: "C201358", decode: "Fixed Reference" },
            relativeFromScheduledInstanceId: "sai_1",
            relativeToScheduledInstanceId: null,
          },
          {
            id: "timing_fixed_same_to",
            instanceType: "Timing",
            type: { code: "C201358", decode: "Fixed Reference" },
            relativeFromScheduledInstanceId: "sai_1",
            relativeToScheduledInstanceId: "sai_1",
          },
          {
            id: "timing_after_diff_to",
            instanceType: "Timing",
            type: { code: "C201356", decode: "After" },
            relativeFromScheduledInstanceId: "sai_2",
            relativeToScheduledInstanceId: "sai_1",
          },
        ],
      });

      expect(runStudyLensRules(doc)).toEqual([]);
    });

    it("flags a Fixed Reference timing whose relativeToScheduledInstanceId differs from relativeFromScheduledInstanceId", () => {
      const doc = minimalTimelineDoc({
        id: "tl_main",
        mainTimeline: true,
        timings: [
          {
            id: "timing_fixed_mismatch",
            instanceType: "Timing",
            type: { code: "C201358", decode: "Fixed Reference" },
            relativeFromScheduledInstanceId: "sai_1",
            relativeToScheduledInstanceId: "sai_2",
          },
        ],
      });

      expect(runStudyLensRules(doc)).toEqual([
        {
          ruleId: "DDF00007",
          coreId: "CORE-000403",
          severity: "error",
          message: CANONICAL_MESSAGES.DDF00007,
          path: "study.versions.0.studyDesigns.0.scheduleTimelines.0.timings.0",
          entityId: "timing_fixed_mismatch",
          entityType: "Timing",
        },
      ]);
    });
  });

  describe("DDF00080 (CORE-000870): main timeline instances require epochId", () => {
    it("passes for main timeline instances with epochId, non-main timeline instances, and decision instances", () => {
      const doc = {
        usdmVersion: "4.0.0",
        study: {
          name: "Epoch Pass Fixture",
          instanceType: "Study",
          versions: [
            {
              id: "sv_1",
              instanceType: "StudyVersion",
              studyDesigns: [
                {
                  id: "sd_1",
                  instanceType: "InterventionalStudyDesign",
                  scheduleTimelines: [
                    {
                      id: "tl_main",
                      mainTimeline: true,
                      instances: [
                        {
                          id: "sai_with_epoch",
                          instanceType: "ScheduledActivityInstance",
                          epochId: "epoch_1",
                        },
                        {
                          id: "sdi_without_epoch",
                          instanceType: "ScheduledDecisionInstance",
                          epochId: null,
                        },
                      ],
                    },
                    {
                      id: "tl_secondary",
                      mainTimeline: false,
                      instances: [
                        {
                          id: "sai_secondary_no_epoch",
                          instanceType: "ScheduledActivityInstance",
                          epochId: null,
                        },
                      ],
                    },
                  ],
                },
              ],
            },
          ],
        },
      };

      expect(runStudyLensRules(doc)).toEqual([]);
    });

    it("flags ScheduledActivityInstance in a mainTimeline when epochId is missing or empty", () => {
      const doc = minimalTimelineDoc({
        id: "tl_main",
        mainTimeline: true,
        instances: [
          {
            id: "sai_null_epoch",
            instanceType: "ScheduledActivityInstance",
            epochId: null,
          },
          {
            id: "sai_empty_epoch",
            instanceType: "ScheduledActivityInstance",
            epochId: "   ",
          },
        ],
      });

      expect(runStudyLensRules(doc)).toEqual([
        {
          ruleId: "DDF00080",
          coreId: "CORE-000870",
          severity: "error",
          message: CANONICAL_MESSAGES.DDF00080,
          path: "study.versions.0.studyDesigns.0.scheduleTimelines.0.instances.0",
          entityId: "sai_null_epoch",
          entityType: "ScheduledActivityInstance",
        },
        {
          ruleId: "DDF00080",
          coreId: "CORE-000870",
          severity: "error",
          message: CANONICAL_MESSAGES.DDF00080,
          path: "study.versions.0.studyDesigns.0.scheduleTimelines.0.instances.1",
          entityId: "sai_empty_epoch",
          entityType: "ScheduledActivityInstance",
        },
      ]);
    });
  });
});

describe("study-workspace validation protocol and shared host", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("parses valid commands and rejects malformed payloads", () => {
    const validateCommand: StudyValidationCommand = {
      protocolVersion: STUDY_VALIDATION_PROTOCOL_VERSION,
      kind: "validate",
      sequenceId: 1,
      document: {},
      debounceMs: 50,
    };
    expect(parseStudyValidationCommand(validateCommand)).toEqual(
      validateCommand
    );

    expect(
      parseStudyValidationCommand({
        protocolVersion: STUDY_VALIDATION_PROTOCOL_VERSION,
        kind: "cancel",
        sequenceId: 2,
      })
    ).toEqual({
      protocolVersion: STUDY_VALIDATION_PROTOCOL_VERSION,
      kind: "cancel",
      sequenceId: 2,
    });

    expect(parseStudyValidationCommand(null)).toBeNull();
    expect(
      parseStudyValidationCommand({
        protocolVersion: 99,
        kind: "validate",
        sequenceId: 1,
        document: {},
      })
    ).toBeNull();
    expect(
      parseStudyValidationCommand({
        protocolVersion: STUDY_VALIDATION_PROTOCOL_VERSION,
        kind: "validate",
        sequenceId: -1,
        document: {},
      })
    ).toBeNull();
  });

  it("debounces rapid edits and cancels superseded pending sequence ids", async () => {
    vi.useFakeTimers();
    const responses: StudyValidationResponse[] = [];
    const validateSchema = vi.fn(async () => [] as string[]);
    const runLens = vi.fn(() => []);
    let clock = 100;

    const host = createStudyValidationHost((r) => responses.push(r), {
      debounceMs: 150,
      now: () => {
        clock += 5;
        return clock;
      },
      validateSchema,
      runLens,
    });

    host.receive({
      protocolVersion: STUDY_VALIDATION_PROTOCOL_VERSION,
      kind: "validate",
      sequenceId: 1,
      document: { edit: 1 },
    });

    await vi.advanceTimersByTimeAsync(100);
    expect(validateSchema).not.toHaveBeenCalled();

    host.receive({
      protocolVersion: STUDY_VALIDATION_PROTOCOL_VERSION,
      kind: "validate",
      sequenceId: 2,
      document: { edit: 2 },
    });

    await vi.advanceTimersByTimeAsync(150);

    expect(validateSchema).toHaveBeenCalledTimes(1);
    expect(validateSchema).toHaveBeenCalledWith({ edit: 2 });
    expect(responses).toEqual([
      {
        protocolVersion: STUDY_VALIDATION_PROTOCOL_VERSION,
        kind: "canceled",
        sequenceId: 1,
      },
      {
        protocolVersion: STUDY_VALIDATION_PROTOCOL_VERSION,
        kind: "result",
        sequenceId: 2,
        schemaIssues: [],
        lensFindings: [],
        elapsedMs: 5,
      },
    ]);

    host.dispose();
  });

  it("drops stale in-flight validation runs when a newer sequence arrives", async () => {
    const responses: StudyValidationResponse[] = [];
    let resolveFirst: ((issues: string[]) => void) | undefined;
    let callCount = 0;

    const validateSchema = vi.fn(
      () =>
        new Promise<string[]>((resolve) => {
          callCount += 1;
          if (callCount === 1) {
            resolveFirst = resolve;
          } else {
            resolve(["second-issue"]);
          }
        })
    );

    const host = createStudyValidationHost((r) => responses.push(r), {
      debounceMs: 0,
      now: () => 42,
      validateSchema,
      runLens: () => [],
    });

    host.receive({
      protocolVersion: STUDY_VALIDATION_PROTOCOL_VERSION,
      kind: "validate",
      sequenceId: 1,
      document: { rev: 1 },
    });

    host.receive({
      protocolVersion: STUDY_VALIDATION_PROTOCOL_VERSION,
      kind: "validate",
      sequenceId: 2,
      document: { rev: 2 },
    });

    resolveFirst?.(["stale-issue"]);
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(responses).toContainEqual({
      protocolVersion: STUDY_VALIDATION_PROTOCOL_VERSION,
      kind: "canceled",
      sequenceId: 1,
    });
    expect(responses).toContainEqual({
      protocolVersion: STUDY_VALIDATION_PROTOCOL_VERSION,
      kind: "result",
      sequenceId: 2,
      schemaIssues: ["second-issue"],
      lensFindings: [],
      elapsedMs: 0,
    });

    host.dispose();
  });

  it("supports explicit cancel, out-of-order rejection, dispose, and invalid commands", async () => {
    vi.useFakeTimers();
    const responses: StudyValidationResponse[] = [];
    const validateSchema = vi.fn(async () => [] as string[]);

    const host = createStudyValidationHost((r) => responses.push(r), {
      debounceMs: 100,
      validateSchema,
      runLens: () => [],
    });

    host.receive({ bad: true, sequenceId: 7 });
    expect(responses).toEqual([
      {
        protocolVersion: STUDY_VALIDATION_PROTOCOL_VERSION,
        kind: "error",
        sequenceId: 7,
        message: "Invalid validation command.",
      },
    ]);

    host.receive({
      protocolVersion: STUDY_VALIDATION_PROTOCOL_VERSION,
      kind: "validate",
      sequenceId: 10,
      document: {},
    });
    host.receive({
      protocolVersion: STUDY_VALIDATION_PROTOCOL_VERSION,
      kind: "validate",
      sequenceId: 9,
      document: {},
    });
    host.receive({
      protocolVersion: STUDY_VALIDATION_PROTOCOL_VERSION,
      kind: "cancel",
      sequenceId: 10,
    });

    await vi.advanceTimersByTimeAsync(200);
    expect(validateSchema).not.toHaveBeenCalled();
    expect(responses.slice(1)).toEqual([
      {
        protocolVersion: STUDY_VALIDATION_PROTOCOL_VERSION,
        kind: "canceled",
        sequenceId: 9,
      },
      {
        protocolVersion: STUDY_VALIDATION_PROTOCOL_VERSION,
        kind: "canceled",
        sequenceId: 10,
      },
    ]);

    host.receive({
      protocolVersion: STUDY_VALIDATION_PROTOCOL_VERSION,
      kind: "validate",
      sequenceId: 11,
      document: {},
    });
    host.dispose();
    await vi.advanceTimersByTimeAsync(200);
    expect(validateSchema).not.toHaveBeenCalled();
  });

  it("executes directly without a Worker against DEMO_301_USDM and mutated lens violations", async () => {
    const runDirect = (document: unknown) =>
      new Promise<StudyValidationResponse>((resolve) => {
        const host = createStudyValidationHost(
          (response) => {
            host.dispose();
            resolve(response);
          },
          { debounceMs: 0 }
        );
        host.receive({
          protocolVersion: STUDY_VALIDATION_PROTOCOL_VERSION,
          kind: "validate",
          sequenceId: 1,
          document,
        });
      });

    const cleanResult = await runDirect(DEMO_301_USDM);
    expect(cleanResult.kind).toBe("result");
    if (cleanResult.kind === "result") {
      expect(cleanResult.schemaIssues).toEqual([]);
      expect(cleanResult.lensFindings).toEqual([]);
      expect(cleanResult.elapsedMs).toBeGreaterThanOrEqual(0);
    }

    const broken = cloneDemo301();
    const timeline =
      broken.study.versions![0].studyDesigns![0].scheduleTimelines![0];
    // Trigger DDF00006 (partial window), DDF00007 (Fixed Reference mismatch), DDF00080 (missing epochId)
    timeline.timings![0].windowLabel = null;
    timeline.timings![1].relativeToScheduledInstanceId = "enc_week2_sai";
    timeline.instances![0].epochId = null;

    const brokenResult = await runDirect(broken);
    expect(brokenResult.kind).toBe("result");
    if (brokenResult.kind === "result") {
      expect(brokenResult.lensFindings.map((f) => f.ruleId)).toEqual([
        "DDF00006",
        "DDF00007",
        "DDF00080",
      ]);
      expect(brokenResult.lensFindings.map((f) => f.coreId)).toEqual([
        "CORE-000402",
        "CORE-000403",
        "CORE-000870",
      ]);
    }
  });
});
