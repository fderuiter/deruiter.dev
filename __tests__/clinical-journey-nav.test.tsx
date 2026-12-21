import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { ClinicalJourneyHighlight } from "@/components/clinical-journey/ClinicalJourneyHighlight";
import { ClinicalJourneyNav } from "@/components/clinical-journey/ClinicalJourneyNav";
import { CLINICAL_JOURNEY, RELATED_GAMES } from "@/lib/clinical-journey";

afterEach(cleanup);

const LIVE = new Set([
  ...CLINICAL_JOURNEY.map((step) => step.href),
  ...RELATED_GAMES.map((game) => game.href),
]);

function internalLinks(container: HTMLElement): string[] {
  return [...container.querySelectorAll("a")]
    .map((link) => link.getAttribute("href") ?? "")
    .filter((href) => href.startsWith("/"));
}

describe("clinical journey navigation", () => {
  it("marks the current step and links the steps either side", () => {
    render(<ClinicalJourneyNav path="/study-data" />);
    const nav = screen.getByRole("navigation", {
      name: "Clinical data journey",
    });
    expect(within(nav).getByText(/step 4 of 5/)).toBeTruthy();
    const current = nav.querySelector('[aria-current="step"]');
    expect(current?.textContent).toBe(
      "4. Tabulate and analyse: Study Data Pipeline"
    );
    expect(
      within(nav)
        .getByRole("link", {
          name: "← Previous step: Trial Data Pipeline Simulator",
        })
        .getAttribute("href")
    ).toBe("/clinical/pipeline-simulator");
    expect(
      within(nav)
        .getByRole("link", { name: "Next step: Clinical Data Platform →" })
        .getAttribute("href")
    ).toBe("/platform");
    expect(within(nav).getByText(/Evidence: Synthetic data\./)).toBeTruthy();
  });

  it("gives every link a name and only links pages that exist", () => {
    for (const path of [...LIVE, "/case-studies/crf-xl"]) {
      const { container, unmount } = render(<ClinicalJourneyNav path={path} />);
      for (const link of container.querySelectorAll("a"))
        expect(link.textContent?.trim().length, path).toBeGreaterThan(0);
      for (const href of internalLinks(container))
        expect(
          LIVE.has(href) || href.startsWith("/case-studies/"),
          `${path} links ${href}`
        ).toBe(true);
      unmount();
    }
  });

  it("starts with no previous step and ends with no next step", () => {
    const { unmount } = render(<ClinicalJourneyNav path="/study-studio" />);
    expect(screen.queryByText(/Previous step/)).toBeNull();
    expect(
      screen.getByText(/Next step: Case report form designer \(CRF Studio\)/)
    ).toBeTruthy();
    unmount();
    render(<ClinicalJourneyNav path="/platform" />);
    expect(screen.queryByText(/Next step/)).toBeNull();
    expect(
      screen.getByRole("link", {
        name: "← Previous step: Study Data Pipeline",
      })
    ).toBeTruthy();
  });

  it("shows planned work as plain text without GitHub issue links", () => {
    render(<ClinicalJourneyNav path="/platform" />);
    expect(
      screen.getByText(
        "Planned: Modernizing a clinical data platform: a case study"
      ).tagName
    ).toBe("SPAN");
    expect(screen.queryByRole("link", { name: /issue #/i })).toBeNull();
  });

  it("lists the related case studies of Fred's own projects on a step", () => {
    render(<ClinicalJourneyNav path="/crf" />);
    expect(
      screen
        .getByRole("link", { name: "CRF.xl case study" })
        .getAttribute("href")
    ).toBe("/case-studies/crf-xl");
    expect(screen.getAllByText(/Fred's own project/).length).toBe(2);
  });

  it("lists Clinical Trial Chaos on the pipeline simulator, labelled a game", () => {
    render(<ClinicalJourneyNav path="/clinical/pipeline-simulator" />);
    expect(
      screen
        .getByRole("link", { name: "Clinical Trial Chaos" })
        .getAttribute("href")
    ).toBe("/arcade/clinical-chaos");
    expect(
      screen.getByText(/^\(Arcade game\): Sort clinical data/)
    ).toBeTruthy();
  });

  it("shows the game on its step only, not on other steps or case studies", () => {
    for (const path of [
      "/crf",
      "/study-data",
      "/case-studies/cadence-clinical",
    ]) {
      const { unmount } = render(<ClinicalJourneyNav path={path} />);
      expect(
        screen.queryByRole("link", { name: "Clinical Trial Chaos" }),
        path
      ).toBeNull();
      unmount();
    }
  });

  it("on a related case study, points to the demo for its step", () => {
    const { container } = render(
      <ClinicalJourneyNav path="/case-studies/clinical-data-mapper" />
    );
    expect(container.querySelector('[aria-current="step"]')).toBeNull();
    expect(screen.getByText(/related to step 4/)).toBeTruthy();
    expect(screen.getByText(/real code, not the synthetic demo/)).toBeTruthy();
    expect(
      screen
        .getByRole("link", { name: "Study Data Pipeline" })
        .getAttribute("href")
    ).toBe("/study-data");
    expect(
      screen.queryByRole("link", { name: /Clinical Data Mapper case study/ })
    ).toBeNull();
  });

  it("folds on phones behind a button that names its state (#2896)", () => {
    render(<ClinicalJourneyNav path="/study-data" />);
    const toggle = screen.getByRole("button", { name: /All steps/ });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(toggle.className).toContain("sm:hidden");
    const controlledIds = (toggle.getAttribute("aria-controls") ?? "")
      .trim()
      .split(/\s+/);
    expect(controlledIds).toHaveLength(2);
    const [steps, details] = controlledIds.map((id) =>
      document.getElementById(id)
    );
    expect(steps?.tagName).toBe("OL");
    expect(steps?.className).toContain("hidden sm:flex");
    expect(details?.className).toContain("hidden sm:block");
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(steps?.className).not.toContain("hidden");
    expect(details?.className).not.toContain("hidden");
  });

  it("keeps a workbench's panel folded at every width when compact", () => {
    render(<ClinicalJourneyNav path="/crf" variant="compact" />);
    const toggle = screen.getByRole("button", { name: /About this step/ });
    expect(toggle.className).not.toContain("sm:hidden");
    const controlledIds = (toggle.getAttribute("aria-controls") ?? "")
      .trim()
      .split(/\s+/);
    expect(controlledIds).toHaveLength(2);
    const [steps, details] = controlledIds.map((id) =>
      document.getElementById(id)
    );
    expect(steps?.tagName).toBe("OL");
    expect(steps?.className).toContain("hidden sm:flex");
    expect(details?.className.split(" ")).toContain("hidden");
    expect(details?.className).not.toContain("sm:block");
    // The step names stay whole for assistive technology.
    const current = document.querySelector('[aria-current="step"]');
    expect(current?.textContent).toBe(
      "2. Collect: Case report form designer (CRF Studio)"
    );
    expect(
      screen.getByRole("link", {
        name: "Next step: Trial Data Pipeline Simulator →",
      })
    ).toBeTruthy();
  });

  it("keeps the step list visible from sm up when compact and extraDetails are both set", () => {
    render(
      <ClinicalJourneyNav
        path="/study-studio"
        variant="compact"
        extraDetails={<p>Workbench overview details.</p>}
      />
    );
    const toggle = screen.getByRole("button", { name: /About this step/ });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    const controlledIds = (toggle.getAttribute("aria-controls") ?? "")
      .trim()
      .split(/\s+/);
    expect(controlledIds).toHaveLength(2);
    const [steps, details] = controlledIds.map((id) =>
      document.getElementById(id)
    );
    expect(steps?.tagName).toBe("OL");
    expect(steps?.className).toContain("hidden sm:flex");
    expect(details?.className.split(" ")).toContain("hidden");
    expect(details?.className).not.toContain("sm:block");
    expect(details?.textContent).toContain("Workbench overview details.");

    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(steps?.className.split(" ")).toContain("flex");
    expect(details?.className.split(" ")).toContain("block");
  });

  it("lists no planned item whose issue is closed (#2615)", () => {
    render(<ClinicalJourneyNav path="/crf" />);
    expect(screen.queryByText(/issue #2615/)).toBeNull();
  });

  it("renders nothing off the journey", () => {
    const { container } = render(<ClinicalJourneyNav path="/neuro" />);
    expect(container.innerHTML).toBe("");
  });
});

describe("clinical journey highlight", () => {
  it("links every step and starts at Clinical Study Studio, at the given heading level", () => {
    const { container } = render(<ClinicalJourneyHighlight headingLevel={2} />);
    expect(
      screen.getByRole("heading", {
        level: 2,
        name: "Follow one study from protocol to portfolio.",
      })
    ).toBeTruthy();
    expect(internalLinks(container)).toEqual([
      ...CLINICAL_JOURNEY.map((step) => step.href),
      "/study-studio",
    ]);
    expect(
      screen.getByRole("link", {
        name: "Start the journey at Clinical Study Studio",
      })
    ).toBeTruthy();
  });

  it("can sit under a section heading", () => {
    render(<ClinicalJourneyHighlight headingLevel={3} />);
    expect(screen.getByRole("heading", { level: 3 })).toBeTruthy();
  });
});
