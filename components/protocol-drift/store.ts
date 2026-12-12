/**
 * Thin compatibility wrapper around {@link useProtocolDriftSession} (#3171).
 * Delegates all engine state and commands to the headless session while
 * keeping workbench-local UI fields (inspector selection/expansion and
 * tap-to-wire state) so existing callers continue working unchanged.
 */
import { create } from "zustand";
import {
  MAX_TOKENS,
  SESSION_DATA_KEYS,
  isAwaitingLock,
  isTracerComplete,
  pickSessionData,
  useProtocolDriftSession,
  type Notice,
  type ProtocolDriftSession,
  type ProtocolDriftSessionData,
} from "./useProtocolDriftSession";

export { MAX_TOKENS, isAwaitingLock, isTracerComplete, type Notice };

/** What the inspector is looking at. */
interface InspectorSelection {
  issueId: string | null;
  submissionId: string | null;
}

/** Workbench-local UI state kept outside the headless session. */
interface WorkbenchUiState {
  selection: InspectorSelection;
  inspectorExpanded: boolean;
  /** Desktop: the player folded the docked inspector to its title bar (#2274). */
  inspectorCollapsed: boolean;
  /**
   * Tap-to-wire on the touch cabinet (#2045): the chip a wire starts from, and
   * the open list of valid output-to-input pairs when a tap has more than one.
   */
  wireFrom: string | null;
  wireSheet: { source: string; target: string } | null;

  select: (selection: Partial<InspectorSelection>) => void;
  setInspectorExpanded: (expanded: boolean) => void;
  setInspectorCollapsed: (collapsed: boolean) => void;
  setWireFrom: (nodeId: string | null) => void;
  setWireSheet: (sheet: { source: string; target: string } | null) => void;
}

/** Everything the workbench reads and the actions it calls. */
type ProtocolDriftState = ProtocolDriftSession & WorkbenchUiState;

function initialWorkbenchUiState() {
  return {
    selection: { issueId: null, submissionId: null } as InspectorSelection,
    inspectorExpanded: false,
    inspectorCollapsed: false,
    wireFrom: null as string | null,
    wireSheet: null as { source: string; target: string } | null,
  };
}

/** The workbench store hook. Thin compatibility wrapper over {@link useProtocolDriftSession}. */
export const useProtocolDriftStore = create<ProtocolDriftState>()((set) => ({
  ...pickSessionData(useProtocolDriftSession.getState()),
  ...initialWorkbenchUiState(),

  init: async (scenario, seed, schedule) => {
    set(initialWorkbenchUiState());
    await useProtocolDriftSession.getState().init(scenario, seed, schedule);
  },
  dispose: () => {
    useProtocolDriftSession.getState().dispose();
    set(initialWorkbenchUiState());
  },
  command: (command) => useProtocolDriftSession.getState().command(command),
  acceptBrief: (scenario) =>
    useProtocolDriftSession.getState().acceptBrief(scenario),
  togglePause: () => useProtocolDriftSession.getState().togglePause(),
  setSpeed: (speed) => useProtocolDriftSession.getState().setSpeed(speed),
  step: () => useProtocolDriftSession.getState().step(),
  tick: (realMs) => useProtocolDriftSession.getState().tick(realMs),
  skipToNextEvent: () => useProtocolDriftSession.getState().skipToNextEvent(),
  validate: () => useProtocolDriftSession.getState().validate(),
  publish: () => useProtocolDriftSession.getState().publish(),
  loadTemplate: (graph) =>
    useProtocolDriftSession.getState().loadTemplate(graph),
  addChip: (kind, position) =>
    useProtocolDriftSession.getState().addChip(kind, position),
  commitCanvasEdit: () => useProtocolDriftSession.getState().commitCanvasEdit(),
  setNodes: (nodes) => useProtocolDriftSession.getState().setNodes(nodes),
  setEdges: (edges) => useProtocolDriftSession.getState().setEdges(edges),
  connect: (connection) =>
    useProtocolDriftSession.getState().connect(connection),
  removeSelection: (nodeIds, edgeIds) =>
    useProtocolDriftSession.getState().removeSelection(nodeIds, edgeIds),
  notify: (tone, text) => useProtocolDriftSession.getState().notify(tone, text),
  dismissWave: () => useProtocolDriftSession.getState().dismissWave(),
  clearNotice: (id) => useProtocolDriftSession.getState().clearNotice(id),
  dismissMemo: () => useProtocolDriftSession.getState().dismissMemo(),
  sendQuery: (issueId, evidenceLinked, message) =>
    useProtocolDriftSession
      .getState()
      .sendQuery(issueId, evidenceLinked, message),
  requestLock: () => useProtocolDriftSession.getState().requestLock(),
  returnToWorkbench: () =>
    useProtocolDriftSession.getState().returnToWorkbench(),
  confirmLock: () => useProtocolDriftSession.getState().confirmLock(),
  exportSave: () => useProtocolDriftSession.getState().exportSave(),
  importSave: (text) => useProtocolDriftSession.getState().importSave(text),
  exportDatasets: () => useProtocolDriftSession.getState().exportDatasets(),
  restoreSave: async (save) => {
    const ok = await useProtocolDriftSession.getState().restoreSave(save);
    if (ok) set(initialWorkbenchUiState());
    return ok;
  },

  select: (selection) =>
    set((state) => ({ selection: { ...state.selection, ...selection } })),
  setInspectorExpanded: (expanded) => set({ inspectorExpanded: expanded }),
  setInspectorCollapsed: (collapsed) => set({ inspectorCollapsed: collapsed }),
  setWireFrom: (nodeId) => set({ wireFrom: nodeId, wireSheet: null }),
  setWireSheet: (sheet) => set({ wireSheet: sheet }),
}));

const rawSetState = useProtocolDriftStore.setState;

// Keep the compatibility wrapper synchronized with every session update.
useProtocolDriftSession.subscribe((sessionState) => {
  rawSetState(pickSessionData(sessionState));
});

// Forward session-field updates written via `useProtocolDriftStore.setState`
// (such as in tests) so the session remains the single source of truth.
const wrappedSetState: typeof useProtocolDriftStore.setState = (
  partial,
  replace
) => {
  if (replace === true) {
    rawSetState(
      partial as
        | ProtocolDriftState
        | ((state: ProtocolDriftState) => ProtocolDriftState),
      true
    );
    return;
  }
  const resolved =
    typeof partial === "function"
      ? partial(useProtocolDriftStore.getState())
      : partial;
  const sessionPatch: Partial<ProtocolDriftSessionData> = {};
  const uiPatch: Partial<ProtocolDriftState> = {};
  let hasSession = false;
  let hasUi = false;
  for (const [key, value] of Object.entries(resolved)) {
    if (SESSION_DATA_KEYS.has(key)) {
      (sessionPatch as Record<string, unknown>)[key] = value;
      hasSession = true;
    } else {
      (uiPatch as Record<string, unknown>)[key] = value;
      hasUi = true;
    }
  }
  if (hasSession) useProtocolDriftSession.setState(sessionPatch);
  if (hasUi) rawSetState(uiPatch);
};

useProtocolDriftStore.setState = wrappedSetState;
