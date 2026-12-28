import {
  EMPTY_BOWL_LEVEL,
  type WorkingWithDuckState,
} from "@/lib/working-with-duck";

/**
 * The advice for whatever Duck needs right now, most urgent first. It reads
 * the state, so every sprint and the endless mode name the same answer to the
 * same trouble.
 *
 * @param state - The game state.
 * @param touch - Whether the cabinet is played by touch, which has no keys.
 * @returns The tip, or null when nothing is wrong.
 */
export function duckTroubleTip(
  state: WorkingWithDuckState,
  touch: boolean
): string | null {
  const { duck, officeStations } = state;
  if (
    duck.state === "SNIFFING_POTTY" ||
    state.carriedFrom?.state === "SNIFFING_POTTY" ||
    (state.bladder > 80 && duck.state !== "SNEAKY_CHEW")
  ) {
    return touch
      ? "Duck needs to go! Drag Duck over to the Back Door!"
      : "Duck needs to go! Drag Duck to the Back Door, or move him there with the arrow keys and press Enter!";
  }
  if (duck.state === "DRAGGED") {
    return touch
      ? "You can't work with Duck in your arms. Let go to put him down."
      : "You can't work with Duck in your arms. Let go, or press Enter, to put him down.";
  }
  if (duck.state === "SNEAKY_CHEW") {
    return touch
      ? "Duck is eyeing your work! Tap Duck, Kong or Drop It to save it!"
      : "Duck is eyeing your work! Drop a Kong (2) or Call Drop It (E) to save it!";
  }
  if (duck.state === "ZOOMIES") {
    return touch
      ? "Zoomies! Tap Sit to settle him."
      : "Zoomies! Call Sit (Q) to settle him.";
  }
  if (duck.state === "THE_FLOP") {
    return touch
      ? "Duck flopped on his back! Rub his belly, or tap Rub belly."
      : "Duck flopped on his back! Move your cursor back & forth over his belly, or hold C.";
  }
  if (duck.state === "NO_TAKE_THROW") {
    return touch
      ? "Duck caught the ball! Tap Treat to trade, or tap Drop It!"
      : "Duck caught the ball! Press (4) to trade a treat or (E) for Drop It!";
  }
  if (state.indoorPuddles.length > 0) {
    return touch
      ? "A puddle slows your work. Rub it, or tap Mop up."
      : "A puddle slows your work. Rub it with the cursor, or hold C to mop up.";
  }
  if (
    Math.min(officeStations.waterLevel, officeStations.foodLevel) <=
    EMPTY_BOWL_LEVEL
  ) {
    return touch
      ? "A bowl is empty. Tap it to fill it before Duck wants it."
      : "A bowl is empty. Click it or press C to fill it before Duck wants it.";
  }
  if (state.excitement > 80) {
    return touch
      ? "Excitement is high! Tap Sit or take a Dog Park trip!"
      : "Excitement is high! Call Sit (Q) or take a Dog Park trip!";
  }
  return null;
}
