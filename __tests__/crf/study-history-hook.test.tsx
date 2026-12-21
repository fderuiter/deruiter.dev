import { afterEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { fromPartial } from "@total-typescript/shoehorn";
import type { StudyProtocol } from "@/lib/crf";
import { useStudyHistory } from "@/components/crf/useStudyHistory";

const version = (n: number) =>
  fromPartial<StudyProtocol>({ studyName: `v${n}` });

function setup() {
  const initial = version(0);
  const hook = renderHook(() => useStudyHistory(() => initial));
  return { ...hook, initial };
}

afterEach(() => {
  vi.useRealTimers();
});

describe("useStudyHistory", () => {
  it("starts on the initial study with nothing to undo or redo", () => {
    const { result, initial } = setup();
    expect(result.current.study).toBe(initial);
    expect(result.current.baselineStudy).toBe(initial);
    expect(result.current.canUndo).toBe(false);
    expect(result.current.canRedo).toBe(false);
  });

  it("undoes and redoes committed edits in order", () => {
    const { result, initial } = setup();
    act(() => result.current.commit(version(1)));
    act(() => result.current.commit(version(2)));
    expect(result.current.study.studyName).toBe("v2");
    expect(result.current.canUndo).toBe(true);

    act(() => result.current.undo());
    expect(result.current.study.studyName).toBe("v1");
    act(() => result.current.undo());
    expect(result.current.study).toBe(initial);
    expect(result.current.canUndo).toBe(false);
    expect(result.current.canRedo).toBe(true);

    act(() => result.current.redo());
    expect(result.current.study.studyName).toBe("v1");
    act(() => result.current.redo());
    expect(result.current.study.studyName).toBe("v2");
    expect(result.current.canRedo).toBe(false);
  });

  it("ignores undo and redo with nothing to step to", () => {
    const { result, initial } = setup();
    act(() => result.current.undo());
    act(() => result.current.redo());
    expect(result.current.study).toBe(initial);
  });

  it("drops anything to redo once a new edit lands", () => {
    const { result } = setup();
    act(() => result.current.commit(version(1)));
    act(() => result.current.undo());
    act(() => result.current.commit(version(2)));
    expect(result.current.canRedo).toBe(false);
    act(() => result.current.redo());
    expect(result.current.study.studyName).toBe("v2");
  });

  it("keeps the last 50 versions to undo to", () => {
    const { result } = setup();
    for (let n = 1; n <= 60; n++) {
      act(() => result.current.commit(version(n)));
    }
    let steps = 0;
    while (result.current.canUndo) {
      act(() => result.current.undo());
      steps++;
    }
    expect(steps).toBe(50);
    expect(result.current.study.studyName).toBe("v10");
  });

  it("skips no-op commits when the study reference is unchanged", () => {
    const { result, initial } = setup();
    act(() => result.current.commit(initial));
    expect(result.current.canUndo).toBe(false);
    expect(result.current.study).toBe(initial);
  });

  it("coalesces 30 sequential updates with the same merge key into one undo step", () => {
    vi.useFakeTimers();
    const { result, initial } = setup();
    const prior = version(1);
    act(() => result.current.commit(prior));

    for (let i = 1; i <= 30; i++) {
      act(() => {
        vi.advanceTimersByTime(40);
        result.current.commit(
          fromPartial<StudyProtocol>({ studyName: `typed-${i}` }),
          { mergeKey: "field:f1:label" }
        );
      });
    }

    expect(result.current.study.studyName).toBe("typed-30");

    act(() => result.current.undo());
    expect(result.current.study).toBe(prior);

    act(() => result.current.undo());
    expect(result.current.study).toBe(initial);
    expect(result.current.canUndo).toBe(false);
  });

  it("starts a new undo step after closeTransaction or a different merge key", () => {
    vi.useFakeTimers();
    const { result, initial } = setup();

    act(() =>
      result.current.commit(version(1), { mergeKey: "field:f1:label" })
    );
    act(() => {
      vi.advanceTimersByTime(50);
      result.current.commit(version(2), { mergeKey: "field:f1:label" });
    });

    // Blur boundary closes the transaction.
    act(() => result.current.closeTransaction());
    act(() =>
      result.current.commit(version(3), { mergeKey: "field:f1:label" })
    );

    // Different merge key also starts a new step.
    act(() =>
      result.current.commit(version(4), { mergeKey: "field:f1:description" })
    );

    act(() => result.current.undo());
    expect(result.current.study.studyName).toBe("v3");

    act(() => result.current.undo());
    expect(result.current.study.studyName).toBe("v2");

    act(() => result.current.undo());
    expect(result.current.study).toBe(initial);
  });

  it("changes the study without an undo step through setStudy", () => {
    const { result } = setup();
    act(() => result.current.setStudy(version(5)));
    expect(result.current.study.studyName).toBe("v5");
    expect(result.current.canUndo).toBe(false);
  });

  it("replaces the study as an undoable step and a new baseline", () => {
    const { result, initial } = setup();
    const next = version(7);
    act(() => result.current.replace(next));
    expect(result.current.study).toBe(next);
    expect(result.current.baselineStudy).toBe(next);
    act(() => result.current.undo());
    expect(result.current.study).toBe(initial);
  });

  it("resets to a study with no history either way", () => {
    const { result } = setup();
    act(() => result.current.commit(version(1)));
    act(() => result.current.commit(version(2)));
    act(() => result.current.undo());
    const restored = version(9);
    act(() => result.current.reset(restored));
    expect(result.current.study).toBe(restored);
    expect(result.current.baselineStudy).toBe(restored);
    expect(result.current.canUndo).toBe(false);
    expect(result.current.canRedo).toBe(false);
  });
});
