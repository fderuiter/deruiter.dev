import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createStudyRepositoryClient } from "@/components/clinical/study-repository-client";
import { Explorer } from "@/components/platform/explore/Explorer";
import { GovernanceWorkspace } from "@/components/platform/governance/GovernanceWorkspace";
import * as governanceSession from "@/components/platform/governance/governance-session";
import { OperationsDashboard } from "@/components/platform/operations/OperationsDashboard";
import { PortfolioDashboard } from "@/components/platform/portfolio/PortfolioDashboard";
import * as portfolioClient from "@/components/platform/portfolio/portfolio-client";
import * as portfolioSession from "@/components/platform/portfolio/portfolio-session";
import { SqlWorkbench } from "@/components/platform/sql/SqlWorkbench";
import * as sqlDataClient from "@/components/platform/sql/sql-data-client";
import * as sqlDataSession from "@/components/platform/sql/sql-data-session";
import * as sqlEngine from "@/components/platform/sql/sql-engine";
import {
  resolvePlatformStudy,
  toPlatformStudyInput,
} from "@/components/platform/study-context";
import {
  DEFAULT_PORTFOLIO_SEED,
  buildWarehouse,
  dataContracts,
  dataProducts,
  generatePortfolio,
  workbenchQueries,
  workbenchSchema,
} from "@/lib/clinical-platform";
import {
  DEFAULT_SEED,
  DEMO_301_STUDY,
  prepareStudyHandoff,
  runPipeline,
} from "@/lib/study-data";
import { TAVR_SAVR_USDM } from "@/lib/study-workspace";
import { resetMockStorage } from "./helpers/storage-mock";

describe("Clinical Data Platform active study propagation", () => {
  let defaultWorkbenchFixture:
    | {
        tables: ReturnType<typeof workbenchSchema>;
        queries: ReturnType<typeof workbenchQueries>;
      }
    | undefined;

  function getDefaultWorkbenchFixture() {
    if (!defaultWorkbenchFixture) {
      const warehouse = buildWarehouse(
        generatePortfolio({ seed: DEFAULT_PORTFOLIO_SEED })
      );
      const run = runPipeline(DEMO_301_STUDY, {
        seed: DEFAULT_SEED,
        nSubjects: 24,
      });
      defaultWorkbenchFixture = {
        tables: workbenchSchema(
          dataProducts(run),
          dataContracts(run),
          warehouse
        ),
        queries: workbenchQueries(warehouse.asOf),
      };
    }
    return defaultWorkbenchFixture;
  }

  beforeEach(() => {
    vi.stubGlobal("Worker", undefined);
    resetMockStorage("localStorage");
    resetMockStorage("sessionStorage");
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    cleanup();
  });

  it("replaces the default DEMO-301 slot via fromStudyDefinition when studyDefinition is supplied", () => {
    const { definition } = prepareStudyHandoff(TAVR_SAVR_USDM);
    const portfolio = generatePortfolio({
      seed: DEFAULT_PORTFOLIO_SEED,
      studyDefinition: definition,
    });
    const ids = portfolio.studies.map((s) => s.id);
    expect(ids).toContain(definition.studyId);
    expect(ids).not.toContain("DEMO-301");
    expect(ids).toContain("DEMO-302");
  });

  it("keeps DEMO-301 R1 on the fast path, derives deterministic seeds per revision, and falls back on invalid drafts", async () => {
    const repository = createStudyRepositoryClient();
    await repository.initialize();

    const defaultInput = toPlatformStudyInput(
      repository.getSnapshot().activeRecord
    );
    const defaultResolved = resolvePlatformStudy(defaultInput);
    expect(defaultResolved.isDefault).toBe(true);
    expect(defaultResolved.fallbackNotice).toBeNull();

    await repository.activateOrImportUsdm("DEV-2026-VALVE-RCT", TAVR_SAVR_USDM);
    const customInput = toPlatformStudyInput(
      repository.getSnapshot().activeRecord
    );
    const resolvedA = resolvePlatformStudy(customInput);
    const resolvedB = resolvePlatformStudy(customInput);
    expect(resolvedA.isDefault).toBe(false);
    expect(resolvedA.studyDefinition?.studyId).toBe("DEV-2026-VALVE-RCT");
    expect(resolvedA.seed).toBe(resolvedB.seed);
    expect(resolvedA.cacheKey).toBe(resolvedB.cacheKey);

    const changedRevision = resolvePlatformStudy({
      ...customInput!,
      revisionSha256: "ffffffffffffffffffffffffffffffff",
    });
    expect(changedRevision.seed).not.toBe(resolvedA.seed);

    const brokenResolved = resolvePlatformStudy({
      ...customInput!,
      usdm: { study: { versions: [] } },
    });
    expect(brokenResolved.isDefault).toBe(true);
    expect(brokenResolved.fallbackNotice).toMatch(/DEMO-301/);

    repository.dispose();
  });

  it("propagates an active workspace study into PortfolioDashboard and falls back with an alert on invalid drafts", async () => {
    const repository = createStudyRepositoryClient();
    await repository.initialize();
    await repository.activateOrImportUsdm("DEV-2026-VALVE-RCT", TAVR_SAVR_USDM);

    render(<PortfolioDashboard repository={repository} />);
    await waitFor(
      () => {
        expect(
          screen.getAllByText(/DEV-2026-VALVE-RCT/).length
        ).toBeGreaterThan(0);
      },
      { timeout: 30_000 }
    );

    // Verify accessible fallback alert when an active workspace draft is invalid.
    const baseSnapshot = repository.getSnapshot();
    const brokenRecord = {
      ...baseSnapshot.activeRecord!,
      studyId: "BROKEN-STUDY-99",
      protocolCode: "BROKEN-STUDY-99",
      workspace: {
        ...baseSnapshot.activeRecord!.workspace,
        revision: {
          ...baseSnapshot.activeRecord!.workspace.revision,
          id: "R2",
        },
        usdm: { study: { versions: [] } } as unknown as typeof TAVR_SAVR_USDM,
      },
    };
    const brokenSnapshot = {
      ...baseSnapshot,
      activeStudyId: brokenRecord.studyId,
      activeRecord: brokenRecord,
    };
    const brokenRepo = {
      ...repository,
      getSnapshot: () => brokenSnapshot,
      subscribe: () => () => {},
      initialize: async () => brokenSnapshot,
    };

    cleanup();
    render(<PortfolioDashboard repository={brokenRepo} />);

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toMatch(/DEMO-301/);

    repository.dispose();
  }, 60_000);

  it("hides study A forecast controls during a delayed switch to study B and binds forecasts to B once loaded", async () => {
    const repository = createStudyRepositoryClient();
    await repository.initialize();

    const session = portfolioSession.createPortfolioSession();
    type PortfolioDashboardResult = Awaited<
      ReturnType<
        ReturnType<typeof portfolioClient.createPortfolioClient>["dashboard"]
      >
    >;
    type PortfolioForecastResult = Awaited<
      ReturnType<
        ReturnType<typeof portfolioClient.createPortfolioClient>["forecast"]
      >
    >;

    const dashboardA = (await session.handle({
      id: 1,
      type: "dashboard",
    })) as PortfolioDashboardResult;

    const createDeferred = <T,>() => {
      let resolve!: (value: T) => void;
      let reject!: (reason?: unknown) => void;
      const promise = new Promise<T>((res, rej) => {
        resolve = res;
        reject = rej;
      });
      return { promise, resolve, reject };
    };

    const deferredDashboardB = createDeferred<PortfolioDashboardResult>();

    const dashboardSpy = vi.fn(
      (
        study?: Parameters<
          ReturnType<typeof portfolioClient.createPortfolioClient>["dashboard"]
        >[0]
      ) => {
        if (study?.studyId === "DEV-2026-VALVE-RCT") {
          return deferredDashboardB.promise;
        }
        return Promise.resolve(dashboardA);
      }
    );
    const forecastSpy = vi.fn(
      async (
        studyId: string,
        whatIf: {
          readonly countryCode: string;
          readonly sites: number;
          readonly activationDelayDays: number;
        } | null,
        study?: Parameters<
          ReturnType<typeof portfolioClient.createPortfolioClient>["forecast"]
        >[2]
      ) =>
        (await session.handle({
          id: 99,
          type: "forecast",
          studyId,
          whatIf,
          ...(study ? { study } : {}),
        })) as PortfolioForecastResult
    );

    vi.spyOn(portfolioClient, "createPortfolioClient").mockReturnValue({
      dashboard: dashboardSpy,
      forecast: forecastSpy,
      dispose: vi.fn(),
    });

    render(<PortfolioDashboard repository={repository} />);

    await waitFor(() => {
      expect(
        screen.getAllByRole("button", { name: /Run the what-if/i }).length
      ).toBeGreaterThan(0);
    });
    expect(screen.getAllByText(/DEMO-301/).length).toBeGreaterThan(0);

    // Switch from study A (DEMO-301) to study B (DEV-2026-VALVE-RCT) while B's dashboard is pending.
    await repository.activateOrImportUsdm("DEV-2026-VALVE-RCT", TAVR_SAVR_USDM);
    const studyBInput = toPlatformStudyInput(
      repository.getSnapshot().activeRecord
    );

    // Controls from A must be hidden while B is loading so they cannot submit against B.
    await waitFor(() => {
      expect(screen.getByTestId("portfolio-loading")).toBeTruthy();
      expect(
        screen.queryAllByRole("button", { name: /Run the what-if/i })
      ).toHaveLength(0);
    });
    expect(forecastSpy).not.toHaveBeenCalled();

    // Resolve B's dashboard and confirm forecasts now execute against B's study input.
    const dashboardB = (await session.handle({
      id: 2,
      type: "dashboard",
      ...(studyBInput ? { study: studyBInput } : {}),
    })) as PortfolioDashboardResult;
    deferredDashboardB.resolve(dashboardB);

    await waitFor(() => {
      expect(screen.queryByTestId("portfolio-loading")).toBeNull();
      expect(
        screen.getAllByRole("button", { name: /Run the what-if/i }).length
      ).toBeGreaterThan(0);
    });

    const firstWhatIfButton = screen.getAllByRole("button", {
      name: /Run the what-if/i,
    })[0]!;
    fireEvent.click(firstWhatIfButton);

    await waitFor(() => {
      expect(forecastSpy).toHaveBeenCalledTimes(1);
      expect(screen.getByText(/What-if applied\./i)).toBeTruthy();
    });
    expect(forecastSpy.mock.calls[0]?.[2]?.studyId).toBe("DEV-2026-VALVE-RCT");

    repository.dispose();
  }, 60_000);

  it("propagates an active workspace study into OperationsDashboard and Explorer", async () => {
    const repository = createStudyRepositoryClient();
    await repository.initialize();
    await repository.activateOrImportUsdm("DEV-2026-VALVE-RCT", TAVR_SAVR_USDM);

    const { unmount } = render(<OperationsDashboard repository={repository} />);
    await waitFor(
      () => {
        expect(
          screen.getAllByText(/DEV-2026-VALVE-RCT/).length
        ).toBeGreaterThan(0);
      },
      { timeout: 30_000 }
    );
    unmount();

    render(<Explorer repository={repository} />);
    await waitFor(
      () => {
        expect(
          screen.getAllByText(/DEV-2026-VALVE-RCT/).length
        ).toBeGreaterThan(0);
      },
      { timeout: 30_000 }
    );

    repository.dispose();
  }, 60_000);

  it("keeps SqlWorkbench on the DEMO-301 R1 fast path with zero worker calls and refreshes schema on custom studies", async () => {
    const { tables, queries } = getDefaultWorkbenchFixture();

    const sessionSpy = vi.spyOn(sqlDataSession, "createSqlDataSession");
    const repository = createStudyRepositoryClient();
    await repository.initialize();

    render(
      <SqlWorkbench tables={tables} queries={queries} repository={repository} />
    );

    // Default DEMO-301 R1 fast path does not invoke the SQL data session.
    expect(sessionSpy).not.toHaveBeenCalled();

    // Switching to a custom study triggers dynamic schema refresh via the session.
    await repository.activateOrImportUsdm("DEV-2026-VALVE-RCT", TAVR_SAVR_USDM);
    await waitFor(
      () => {
        expect(sessionSpy).toHaveBeenCalledTimes(1);
      },
      { timeout: 30_000 }
    );

    repository.dispose();
  }, 60_000);

  it("discards and disposes an in-flight SQL startup when switching from study A to study B", async () => {
    const { tables, queries } = getDefaultWorkbenchFixture();

    const createDeferred = <T,>() => {
      let resolve!: (value: T) => void;
      let reject!: (reason?: unknown) => void;
      const promise = new Promise<T>((res, rej) => {
        resolve = res;
        reject = rej;
      });
      return { promise, resolve, reject };
    };

    // Case 1: Study switches A -> B while startSqlEngine is pending.
    const deferredEngineA = createDeferred<sqlEngine.SqlEngine>();
    let capturedOnStep: ((step: sqlEngine.SqlEngineStep) => void) | undefined;
    const startEngineSpy = vi
      .spyOn(sqlEngine, "startSqlEngine")
      .mockImplementation((_load, onStep) => {
        capturedOnStep = onStep;
        return deferredEngineA.promise;
      });

    const repository = createStudyRepositoryClient();
    await repository.initialize();

    render(
      <SqlWorkbench tables={tables} queries={queries} repository={repository} />
    );

    const startButton = screen.getByRole("button", {
      name: /Start SQL engine/i,
    });
    fireEvent.click(startButton);

    await waitFor(
      () => {
        expect(startEngineSpy).toHaveBeenCalledTimes(1);
      },
      { timeout: 30_000 }
    );

    // Switch active study from A (DEMO-301) to B (DEV-2026-VALVE-RCT) while startup is pending.
    await repository.activateOrImportUsdm("DEV-2026-VALVE-RCT", TAVR_SAVR_USDM);

    await waitFor(() => {
      expect(
        screen.getByText(/Active study changed\. Start the SQL engine again/i)
      ).toBeTruthy();
    });

    // Stale progress updates from study A must not re-enter starting state.
    capturedOnStep?.("lock");
    expect(screen.queryByText(/Locking the read-only/i)).toBeNull();

    // Resolving study A's engine must immediately dispose it and never mark B ready or queryable.
    const mockEngineA: sqlEngine.SqlEngine = {
      version: "v1.4.3-study-a",
      datasets: [],
      run: vi.fn(),
      reloadDatasets: vi.fn(),
      cancel: vi.fn(),
      dispose: vi.fn(),
    };
    deferredEngineA.resolve(mockEngineA);
    await waitFor(() => {
      expect(mockEngineA.dispose).toHaveBeenCalledTimes(1);
    });

    expect(screen.queryByText(/v1\.4\.3-study-a/)).toBeNull();
    expect(
      screen
        .getByRole("button", { name: /Start SQL engine/i })
        .hasAttribute("disabled")
    ).toBe(false);
    expect(
      screen.getByRole("button", { name: /^Run$/i }).hasAttribute("disabled")
    ).toBe(false);
    expect(mockEngineA.run).not.toHaveBeenCalled();

    // Case 2: Study switches B -> A while data.load is pending and then rejects.
    cleanup();
    startEngineSpy.mockClear();
    const deferredLoadB = createDeferred<never>();
    vi.spyOn(sqlDataClient, "createSqlDataClient").mockReturnValue({
      load: () => deferredLoadB.promise,
      schema: async () => ({ tables, queries }),
      dispose: vi.fn(),
    });

    render(
      <SqlWorkbench tables={tables} queries={queries} repository={repository} />
    );

    fireEvent.click(screen.getByRole("button", { name: /Start SQL engine/i }));
    expect(screen.getByText(/Building the synthetic warehouse/i)).toBeTruthy();

    await repository.selectStudy("DEMO-301");
    await waitFor(() => {
      expect(
        screen.getByText(/Active study changed\. Start the SQL engine again/i)
      ).toBeTruthy();
    });

    deferredLoadB.reject(new Error("Obsolete study B load failure"));
    await Promise.resolve();
    await Promise.resolve();

    expect(startEngineSpy).not.toHaveBeenCalled();
    expect(screen.queryByText(/Obsolete study B load failure/)).toBeNull();
    expect(
      screen
        .getByRole("button", { name: /Start SQL engine/i })
        .hasAttribute("disabled")
    ).toBe(false);
    expect(
      screen.getByRole("button", { name: /^Run$/i }).hasAttribute("disabled")
    ).toBe(false);

    repository.dispose();
  }, 60_000);

  it("keeps GovernanceWorkspace on the DEMO-301 R1 build-time snapshot fast path and rebuilds for custom studies", async () => {
    const initialContent = governanceSession.buildGovernanceContent();
    const sessionSpy = vi.spyOn(governanceSession, "createGovernanceSession");

    const repository = createStudyRepositoryClient();
    await repository.initialize();

    render(
      <GovernanceWorkspace
        initialContent={initialContent}
        repository={repository}
      />
    );

    expect(screen.getByText(/Data catalog/i)).toBeTruthy();
    expect(sessionSpy).not.toHaveBeenCalled();

    await repository.activateOrImportUsdm("DEV-2026-VALVE-RCT", TAVR_SAVR_USDM);
    await waitFor(
      () => {
        expect(sessionSpy).toHaveBeenCalledTimes(1);
      },
      { timeout: 30_000 }
    );

    repository.dispose();
  }, 60_000);
});
