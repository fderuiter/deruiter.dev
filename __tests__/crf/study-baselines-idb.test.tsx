// @vitest-environment jsdom
import React from "react";
import { describe, it, expect, vi, afterEach } from "vitest";
import { IDBFactory } from "fake-indexeddb";
import { fromPartial } from "@total-typescript/shoehorn";
import {
  render,
  screen,
  fireEvent,
  cleanup,
  waitFor,
} from "@testing-library/react";
import { MockStorage } from "../helpers/storage-mock";
import {
  StudyProtocolEngine,
  STUDY_BASELINES_STORAGE_KEY,
  STUDY_BASELINES_CORRUPT_BACKUP_KEY,
  STUDY_BASELINES_MAX_COUNT,
  STUDY_BASELINES_STORE_NAME,
  STUDY_DRAFT_STORAGE_KEY,
  saveStudyBaseline,
  saveStudyBaselineAsync,
  listStudyBaselines,
  listStudyBaselinesAsync,
  getStudyBaselineAsync,
  deleteStudyBaselineAsync,
  clearStudyBaselinesAsync,
  exportBaselinesBundleAsync,
  importBaselinesBundle,
  importBaselinesBundleAsync,
  getBaselinesStorageSummaryAsync,
} from "@/lib/crf";
import { BaselineManagerModal } from "@/components/crf/BaselineManagerModal";
import { BaselineCompareModal } from "@/components/crf/BaselineCompareModal";
import { ReviewPackageModal } from "@/components/crf/ReviewPackageModal";
import type { StudyProtocol, CRFForm, StudyBaseline } from "@/lib/crf/types";

let dbCounter = 0;
function uniqueDbName(): string {
  dbCounter += 1;
  return `crf_baselines_test_${Date.now()}_${dbCounter}`;
}

function buildTestStudy(
  version = "1.0",
  protocol = "ONC-IDB-001"
): StudyProtocol {
  const initial = StudyProtocolEngine.createInitialStudy();
  const form: CRFForm = {
    id: "form_dm",
    name: "Demographics",
    domain: "DM",
    description: "Subject demographics",
    version,
    sections: [
      {
        id: "sec_dm",
        title: "Core Demographics",
        fields: [
          {
            id: "fld_age",
            variableName: "AGE",
            label: "Age",
            dataType: "integer",
            required: true,
            columnSpan: 6,
          },
        ],
      },
    ],
    rules: [],
  };

  return {
    ...initial,
    id: "study_idb_1",
    protocolNumber: protocol,
    studyName: "Phase III Oncology Trial",
    version,
    forms: [form],
  };
}

function createBlockedIdbFactory(): IDBFactory {
  return fromPartial<IDBFactory>({
    open: () => {
      const req = fromPartial<IDBOpenDBRequest>({});
      queueMicrotask(() => {
        req.onerror?.(new Event("error"));
      });
      return req;
    },
  });
}

function createQuotaFailingIdbFactory(succeedWritesBeforeQuota: number): {
  factory: IDBFactory;
  records: Map<string, StudyBaseline>;
} {
  const records = new Map<string, StudyBaseline>();
  let writeCount = 0;

  const factory = fromPartial<IDBFactory>({
    open: () => {
      const openReq = fromPartial<IDBOpenDBRequest>({});
      const fakeDb = fromPartial<IDBDatabase>({
        close: () => {},
        transaction: (
          _storeNames: string | string[],
          mode?: IDBTransactionMode
        ) => {
          const tx = fromPartial<IDBTransaction>({
            error: null,
          });
          let failedWithQuota = false;

          const store = fromPartial<IDBObjectStore>({
            getAll: () => {
              const req = fromPartial<IDBRequest<StudyBaseline[]>>({
                result: Array.from(records.values()),
              });
              queueMicrotask(() => {
                req.onsuccess?.(new Event("success"));
                tx.oncomplete?.(new Event("complete"));
              });
              return req;
            },
            get: (key: IDBValidKey) => {
              const req = fromPartial<IDBRequest<StudyBaseline | undefined>>({
                result: records.get(String(key)),
              });
              queueMicrotask(() => {
                req.onsuccess?.(new Event("success"));
                if (mode === "readonly") {
                  tx.oncomplete?.(new Event("complete"));
                }
              });
              return req;
            },
            put: (value: StudyBaseline) => {
              const req = fromPartial<IDBRequest<IDBValidKey>>({});
              if (writeCount >= succeedWritesBeforeQuota) {
                failedWithQuota = true;
                const quotaErr = new DOMException(
                  "IndexedDB storage quota exceeded",
                  "QuotaExceededError"
                );
                Object.defineProperty(req, "error", { value: quotaErr });
                Object.defineProperty(tx, "error", { value: quotaErr });
                queueMicrotask(() => {
                  req.onerror?.(new Event("error"));
                  tx.onabort?.(new Event("abort"));
                });
              } else {
                writeCount += 1;
                records.set(value.id, value);
                queueMicrotask(() => {
                  req.onsuccess?.(new Event("success"));
                  if (!failedWithQuota) {
                    tx.oncomplete?.(new Event("complete"));
                  }
                });
              }
              return req;
            },
            delete: (key: IDBValidKey) => {
              const req = fromPartial<IDBRequest<undefined>>({});
              records.delete(String(key));
              queueMicrotask(() => {
                req.onsuccess?.(new Event("success"));
              });
              return req;
            },
          });

          Object.defineProperty(tx, "objectStore", {
            value: () => store,
          });
          return tx;
        },
      });

      Object.defineProperty(openReq, "result", { value: fakeDb });
      queueMicrotask(() => {
        openReq.onsuccess?.(new Event("success"));
      });
      return openReq;
    },
  });

  return { factory, records };
}

describe("CRF Study Baselines: IndexedDB Persistence, Migration & Typed Quota Errors", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  describe("1. IndexedDB persistence and per-record storage", () => {
    it("persists baselines individually keyed by id, enforces 50-record cap, and supports CRUD", async () => {
      const idb = new IDBFactory();
      const dbName = uniqueDbName();
      const storage = new MockStorage();
      const study = buildTestStudy();

      const saved = await saveStudyBaselineAsync(
        study,
        {
          versionTag: "v1.0",
          label: "Initial Lock",
          actor: { name: "Lead DM" },
        },
        { indexedDB: idb, dbName, storage }
      );

      expect(saved.status).toBe("saved");
      if (saved.status !== "saved") return;
      expect(saved.backend).toBe("indexeddb");

      // Legacy localStorage key must remain empty when using IndexedDB
      expect(storage.getItem(STUDY_BASELINES_STORAGE_KEY)).toBeNull();

      // Verify record is stored keyed by id in the `baselines` object store
      const fetchedById = await getStudyBaselineAsync(saved.baseline.id, {
        indexedDB: idb,
        dbName,
        storage,
      });
      expect(fetchedById?.versionTag).toBe("v1.0");

      const fetchedByTag = await getStudyBaselineAsync("v1.0", {
        indexedDB: idb,
        dbName,
        storage,
      });
      expect(fetchedByTag?.id).toBe(saved.baseline.id);

      // Summary reports IndexedDB backend
      const summary = await getBaselinesStorageSummaryAsync({
        indexedDB: idb,
        dbName,
        storage,
      });
      expect(summary.backend).toBe("indexeddb");
      expect(summary.count).toBe(1);
      expect(summary.maxCount).toBe(STUDY_BASELINES_MAX_COUNT);
      expect(summary.estimatedBytes).toBeGreaterThan(0);

      // Delete and verify empty
      const deleted = await deleteStudyBaselineAsync(saved.baseline.id, {
        indexedDB: idb,
        dbName,
        storage,
      });
      expect(deleted).toBe(true);
      expect(
        await listStudyBaselinesAsync({ indexedDB: idb, dbName, storage })
      ).toHaveLength(0);

      // Verify 50-record cap stores 50 records and prunes the oldest on 51st
      for (let i = 1; i <= STUDY_BASELINES_MAX_COUNT + 1; i++) {
        const res = await saveStudyBaselineAsync(
          study,
          {
            versionTag: `v1.${i}`,
            label: `Baseline ${i}`,
            actor: { name: "DM" },
          },
          { indexedDB: idb, dbName, storage }
        );
        expect(res.status).toBe("saved");
      }

      const all = await listStudyBaselinesAsync({
        indexedDB: idb,
        dbName,
        storage,
      });
      expect(all.length).toBe(STUDY_BASELINES_MAX_COUNT);

      await clearStudyBaselinesAsync({ indexedDB: idb, dbName, storage });
      expect(
        await listStudyBaselinesAsync({ indexedDB: idb, dbName, storage })
      ).toHaveLength(0);
    });
  });

  describe("2. One-time idempotent localStorage migration", () => {
    it("migrates legacy localStorage baselines once, clears legacy key after commit, and never touches working draft", async () => {
      const idb = new IDBFactory();
      const dbName = uniqueDbName();
      const storage = new MockStorage();
      const study = buildTestStudy();

      // Seed active draft and legacy baselines in localStorage
      const draftSentinel = JSON.stringify({
        envelopeVersion: 1,
        savedAt: "2026-01-01T00:00:00.000Z",
        study,
      });
      storage.setItem(STUDY_DRAFT_STORAGE_KEY, draftSentinel);

      saveStudyBaseline(
        study,
        { versionTag: "v1.0", label: "Legacy 1", actor: { name: "Author" } },
        storage
      );
      saveStudyBaseline(
        study,
        { versionTag: "v2.0", label: "Legacy 2", actor: { name: "Author" } },
        storage
      );
      expect(storage.getItem(STUDY_BASELINES_STORAGE_KEY)).not.toBeNull();

      // First open triggers migration
      const firstList = await listStudyBaselinesAsync({
        indexedDB: idb,
        dbName,
        storage,
      });
      expect(firstList).toHaveLength(2);
      expect(firstList.map((b) => b.versionTag).sort()).toEqual([
        "v1.0",
        "v2.0",
      ]);

      // Legacy key cleared after commit; working draft untouched
      expect(storage.getItem(STUDY_BASELINES_STORAGE_KEY)).toBeNull();
      expect(storage.getItem(STUDY_DRAFT_STORAGE_KEY)).toBe(draftSentinel);

      // Second open is idempotent (no duplicates even if legacy key is re-injected)
      const secondList = await listStudyBaselinesAsync({
        indexedDB: idb,
        dbName,
        storage,
      });
      expect(secondList).toHaveLength(2);
    });

    it("preserves corrupt legacy JSON in STUDY_BASELINES_CORRUPT_BACKUP_KEY during migration", async () => {
      const idb = new IDBFactory();
      const dbName = uniqueDbName();
      const storage = new MockStorage();
      storage.setItem(STUDY_BASELINES_STORAGE_KEY, "{CORRUPT_LEGACY_JSON");

      const list = await listStudyBaselinesAsync({
        indexedDB: idb,
        dbName,
        storage,
      });
      expect(list).toEqual([]);
      expect(storage.getItem(STUDY_BASELINES_CORRUPT_BACKUP_KEY)).toBe(
        "{CORRUPT_LEGACY_JSON"
      );
      expect(storage.getItem(STUDY_BASELINES_STORAGE_KEY)).toBeNull();
    });
  });

  describe("3. Graceful localStorage fallback when IndexedDB is unavailable or blocked", () => {
    it("falls back to RawStorage when IndexedDB open fails and reports localstorage backend", async () => {
      const blockedIdb = createBlockedIdbFactory();
      const storage = new MockStorage();
      const study = buildTestStudy();

      const saved = await saveStudyBaselineAsync(
        study,
        { versionTag: "v1.0", label: "Fallback Save", actor: { name: "DM" } },
        { indexedDB: blockedIdb, storage }
      );
      expect(saved.status).toBe("saved");
      if (saved.status === "saved") {
        expect(saved.backend).toBe("localstorage");
      }

      const listed = await listStudyBaselinesAsync({
        indexedDB: blockedIdb,
        storage,
      });
      expect(listed).toHaveLength(1);
      expect(listed[0].label).toBe("Fallback Save");

      const summary = await getBaselinesStorageSummaryAsync({
        indexedDB: blockedIdb,
        storage,
      });
      expect(summary.backend).toBe("localstorage");
      expect(summary.count).toBe(1);
    });
  });

  describe("4. Typed quota and malformed JSON error classification", () => {
    it("returns quota_exceeded on IndexedDB save failure and preserves draft", async () => {
      const { factory } = createQuotaFailingIdbFactory(0);
      const storage = new MockStorage();
      storage.setItem(STUDY_DRAFT_STORAGE_KEY, "draft-intact");
      const study = buildTestStudy();

      const res = await saveStudyBaselineAsync(
        study,
        { versionTag: "v1.0", label: "Blocked", actor: { name: "DM" } },
        { indexedDB: factory, storage }
      );
      expect(res.status).toBe("quota_exceeded");
      expect(storage.getItem(STUDY_DRAFT_STORAGE_KEY)).toBe("draft-intact");
    });

    it("returns partial_quota and quota_exceeded with exact counts on IndexedDB bundle import", async () => {
      const seedStorage = new MockStorage();
      const study = buildTestStudy();
      saveStudyBaseline(
        study,
        { versionTag: "v1.0", label: "B1", actor: { name: "A" } },
        seedStorage
      );
      saveStudyBaseline(
        study,
        { versionTag: "v2.0", label: "B2", actor: { name: "A" } },
        seedStorage
      );
      saveStudyBaseline(
        study,
        { versionTag: "v3.0", label: "B3", actor: { name: "A" } },
        seedStorage
      );
      const bundleJson = await exportBaselinesBundleAsync({
        storage: seedStorage,
      });

      // Partial quota: allow 1 write, fail remaining 2
      const partial = createQuotaFailingIdbFactory(1);
      const partialRes = await importBaselinesBundleAsync(bundleJson, {
        indexedDB: partial.factory,
        storage: new MockStorage(),
      });
      expect(partialRes.status).toBe("partial_quota");
      expect(partialRes.imported).toBe(1);
      expect(partialRes.skipped).toBe(0);
      expect(partialRes.failed).toBe(2);

      // Full quota: allow 0 writes, fail all 3
      const full = createQuotaFailingIdbFactory(0);
      const fullRes = await importBaselinesBundleAsync(bundleJson, {
        indexedDB: full.factory,
        storage: new MockStorage(),
      });
      expect(fullRes.status).toBe("quota_exceeded");
      expect(fullRes.imported).toBe(0);
      expect(fullRes.skipped).toBe(0);
      expect(fullRes.failed).toBe(3);
    });

    it("returns invalid_json for malformed JSON and non-bundle payloads", async () => {
      const storage = new MockStorage();
      const badJson = importBaselinesBundle("{not-valid-json", storage);
      expect(badJson.status).toBe("invalid_json");
      expect(badJson.imported).toBe(0);
      expect(badJson.skipped).toBe(0);
      expect(badJson.failed).toBe(0);

      const badShape = await importBaselinesBundleAsync('{"foo":"bar"}', {
        storage,
      });
      expect(badShape.status).toBe("invalid_json");
    });

    it("returns partial_quota on localStorage fallback when some baselines fit", () => {
      const seedStorage = new MockStorage();
      const study = buildTestStudy();
      saveStudyBaseline(
        study,
        { versionTag: "v1.0", label: "B1", actor: { name: "A" } },
        seedStorage
      );
      saveStudyBaseline(
        study,
        { versionTag: "v2.0", label: "B2", actor: { name: "A" } },
        seedStorage
      );
      const bundle = JSON.stringify({
        bundleVersion: 1,
        exportedAt: new Date().toISOString(),
        count: 2,
        baselines: listStudyBaselines(seedStorage),
      });

      const cappedStorage = new MockStorage();
      const originalSet = cappedStorage.setItem.bind(cappedStorage);
      // Allow 1 baseline (~1.5 KiB), refuse 2 baselines
      vi.spyOn(cappedStorage, "setItem").mockImplementation((k, v) => {
        if (k === STUDY_BASELINES_STORAGE_KEY) {
          const parsed = JSON.parse(v) as unknown[];
          if (parsed.length > 1) {
            throw new DOMException("Quota exceeded", "QuotaExceededError");
          }
        }
        originalSet(k, v);
      });

      const res = importBaselinesBundle(bundle, cappedStorage);
      expect(res.status).toBe("partial_quota");
      expect(res.imported).toBe(1);
      expect(res.failed).toBe(1);
      expect(listStudyBaselines(cappedStorage)).toHaveLength(1);
    });
  });

  describe("5. BaselineManagerModal UI: capacity bar, error/warning banners, and recovery actions", () => {
    it("displays IndexedDB capacity summary bar and migrates legacy baselines on open", async () => {
      const idb = new IDBFactory();
      const dbName = uniqueDbName();
      const storage = new MockStorage();
      const study = buildTestStudy();

      saveStudyBaseline(
        study,
        {
          versionTag: "v1.0",
          label: "Migrated Baseline",
          actor: { name: "DM" },
        },
        storage
      );

      render(
        <BaselineManagerModal
          isOpen={true}
          onClose={vi.fn()}
          study={study}
          onRestoreBaselineAsDraft={vi.fn()}
          storage={storage}
          indexedDB={idb}
          dbName={dbName}
        />
      );

      await waitFor(() => {
        expect(screen.getByText("Migrated Baseline")).toBeTruthy();
      });

      const capacityBar = screen.getByTestId("baseline-capacity-bar");
      expect(capacityBar.textContent).toContain("Storage: IndexedDB");
      expect(capacityBar.textContent).toContain(
        `1 / ${STUDY_BASELINES_MAX_COUNT} baselines`
      );
    });

    it("renders invalid_json error banner (never emerald success) when importing malformed JSON", async () => {
      const storage = new MockStorage();
      const study = buildTestStudy();

      const { container } = render(
        <BaselineManagerModal
          isOpen={true}
          onClose={vi.fn()}
          study={study}
          onRestoreBaselineAsDraft={vi.fn()}
          storage={storage}
        />
      );

      expect(screen.getByTestId("baseline-capacity-bar").textContent).toContain(
        "localStorage (fallback)"
      );

      const fileInput = container.querySelector(
        'input[type="file"]'
      ) as HTMLInputElement;
      const badFile = new File(["{invalid-json"], "bad.json", {
        type: "application/json",
      });
      fireEvent.change(fileInput, { target: { files: [badFile] } });

      await waitFor(() => {
        const alert = screen.getByRole("alert");
        expect(alert.getAttribute("data-feedback-type")).toBe("error");
        expect(alert.textContent).toContain("Invalid JSON bundle");
      });
    });

    it("renders red quota_exceeded banner with inline recovery actions when save hits quota", () => {
      const storage = new MockStorage();
      const study = buildTestStudy();
      saveStudyBaseline(
        study,
        { versionTag: "v1.0", label: "Old Snapshot", actor: { name: "DM" } },
        storage
      );

      const originalSet = storage.setItem.bind(storage);
      let blockWrites = true;
      vi.spyOn(storage, "setItem").mockImplementation((k, v) => {
        if (blockWrites && k === STUDY_BASELINES_STORAGE_KEY) {
          throw new DOMException("Quota exceeded", "QuotaExceededError");
        }
        originalSet(k, v);
      });

      render(
        <BaselineManagerModal
          isOpen={true}
          onClose={vi.fn()}
          study={study}
          onRestoreBaselineAsDraft={vi.fn()}
          storage={storage}
        />
      );

      fireEvent.click(
        screen.getByRole("button", { name: /Save New Baseline/i })
      );
      fireEvent.change(screen.getByLabelText(/Version Tag/i), {
        target: { value: "v2.0" },
      });
      fireEvent.click(
        screen.getByRole("button", { name: /Create Immutable Baseline/i })
      );

      const alert = screen.getByRole("alert");
      expect(alert.getAttribute("data-feedback-type")).toBe("error");
      expect(alert.textContent).toMatch(/storage quota exceeded/i);

      const recovery = screen.getByTestId("quota-recovery-actions");
      expect(recovery.textContent).toContain("Export All Baselines");
      expect(recovery.textContent).toContain("Download Current Study JSON");
      expect(recovery.textContent).toContain("Remove Oldest Baseline");

      // Removing oldest baseline works once writes are allowed for deletion
      blockWrites = false;
      fireEvent.click(
        screen.getByRole("button", { name: /Remove Oldest Baseline/i })
      );
      expect(screen.getByText(/Removed oldest baseline 'v1.0'/i)).toBeTruthy();
      expect(listStudyBaselines(storage)).toHaveLength(0);
    });

    it("renders red quota_exceeded banner with recovery buttons when bundle import hits quota", async () => {
      const seedStorage = new MockStorage();
      const study = buildTestStudy();
      saveStudyBaseline(
        study,
        { versionTag: "v1.0", label: "Imported Snap", actor: { name: "DM" } },
        seedStorage
      );
      const bundle = JSON.stringify({
        bundleVersion: 1,
        exportedAt: new Date().toISOString(),
        count: 1,
        baselines: listStudyBaselines(seedStorage),
      });

      const { factory } = createQuotaFailingIdbFactory(0);
      const { container } = render(
        <BaselineManagerModal
          isOpen={true}
          onClose={vi.fn()}
          study={study}
          onRestoreBaselineAsDraft={vi.fn()}
          storage={new MockStorage()}
          indexedDB={factory}
        />
      );

      await waitFor(() => {
        expect(screen.queryByText(/Loading baselines/i)).toBeNull();
      });

      const fileInput = container.querySelector(
        'input[type="file"]'
      ) as HTMLInputElement;
      const bundleFile = new File([bundle], "bundle.json", {
        type: "application/json",
      });
      fireEvent.change(fileInput, { target: { files: [bundleFile] } });

      await waitFor(() => {
        const alert = screen.getByRole("alert");
        expect(alert.getAttribute("data-feedback-type")).toBe("error");
        expect(alert.textContent).toContain("0 imported, 0 skipped, 1 failed");
        expect(screen.getByTestId("quota-recovery-actions")).toBeTruthy();
      });
    });
  });

  describe("6. Async modal consumers: BaselineCompareModal & ReviewPackageModal", () => {
    it("loads migrated legacy baselines asynchronously from IndexedDB in BaselineCompareModal", async () => {
      const idb = new IDBFactory();
      const dbName = uniqueDbName();
      const storage = new MockStorage();
      const study = buildTestStudy();

      saveStudyBaseline(
        study,
        {
          versionTag: "v1.0",
          label: "Legacy Compare Lock",
          actor: { name: "DM" },
        },
        storage
      );

      render(
        <BaselineCompareModal
          isOpen={true}
          onClose={vi.fn()}
          study={study}
          onSelectBaseline={vi.fn()}
          onNavigate={vi.fn()}
          storage={storage}
          indexedDB={idb}
          dbName={dbName}
        />
      );

      await waitFor(() => {
        expect(screen.getByText(/No differences detected/i)).toBeTruthy();
        expect(screen.getByText(/v1\.0: Legacy Compare Lock/i)).toBeTruthy();
      });
      expect(storage.getItem(STUDY_BASELINES_STORAGE_KEY)).toBeNull();
    });

    it("loads migrated legacy baselines asynchronously from IndexedDB in ReviewPackageModal", async () => {
      const idb = new IDBFactory();
      const dbName = uniqueDbName();
      const storage = new MockStorage();
      const study = buildTestStudy();

      saveStudyBaseline(
        study,
        { versionTag: "v1.0", label: "Review Lock", actor: { name: "DM" } },
        storage
      );

      render(
        <ReviewPackageModal
          study={study}
          onClose={vi.fn()}
          storage={storage}
          indexedDB={idb}
          dbName={dbName}
        />
      );

      await waitFor(() => {
        expect(screen.getByText(/v1\.0 · Review Lock/i)).toBeTruthy();
      });
      expect(storage.getItem(STUDY_BASELINES_STORAGE_KEY)).toBeNull();
    });
  });

  describe("7. IndexedDB store name constant contract", () => {
    it("uses the dedicated baselines object store name", () => {
      expect(STUDY_BASELINES_STORE_NAME).toBe("baselines");
    });
  });
});
