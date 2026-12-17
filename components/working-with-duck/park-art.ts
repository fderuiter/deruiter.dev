/**
 * Working With Duck Dog Park art: a cached grass playfield with deterministic
 * turf accents and wooden border, procedural vector dogs, golden bones,
 * striped agility hurdles, an illustrated handler, and a ball or frisbee with
 * an arcing ground shadow. Zero OS emoji glyphs appear on the canvas.
 */
import { clamp, gameFont } from "@/lib/game-utils";
import { mulberry32Stream } from "@/lib/utils/prng";
import {
  CANVAS_HEIGHT,
  CANVAS_WIDTH,
  type ParkBone,
  type ParkFriend,
  type ParkHurdle,
  type WorkingWithDuckState,
} from "@/lib/working-with-duck-engine";
import { drawHalloweenPark } from "./halloween-art";
import type { DuckSceneRig } from "./duck-rig";
import { drawDuck, prefersReducedMotion } from "./office-art";
import { drawHeartGlyph, drawParticles } from "./particles-art";

type Ctx = CanvasRenderingContext2D;

function ellipse(ctx: Ctx, x: number, y: number, rx: number, ry: number): void {
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
}

function roundRect(
  ctx: Ctx,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

function paintParkGround(g: Ctx): void {
  // Base lawn
  g.fillStyle = "#14532d";
  g.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);

  // Subtle mowed turf bands
  g.fillStyle = "rgba(22, 101, 52, 0.42)";
  const bandWidth = 64;
  for (let x = 0; x < CANVAS_WIDTH; x += bandWidth * 2) {
    g.fillRect(x, 0, bandWidth, CANVAS_HEIGHT);
  }

  // Deterministic seeded turf tufts and clover flecks
  const rnd = mulberry32Stream(409);
  g.strokeStyle = "#166534";
  g.lineWidth = 2;
  g.lineCap = "round";
  for (let gx = 32; gx < CANVAS_WIDTH - 24; gx += 48) {
    for (let gy = 38; gy < CANVAS_HEIGHT - 24; gy += 56) {
      const ox = (rnd() - 0.5) * 18;
      const oy = (rnd() - 0.5) * 18;
      const x = gx + ox;
      const y = gy + oy;
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x - 4, y - 8);
      g.moveTo(x, y);
      g.lineTo(x + 4, y - 10);
      g.stroke();

      if (rnd() > 0.72) {
        g.fillStyle = "rgba(134, 239, 172, 0.22)";
        ellipse(g, x + 9, y - 3, 2.2, 1.8);
        g.fill();
      }
    }
  }
  g.lineCap = "butt";

  // Wooden park perimeter fence & dirt border trim
  g.strokeStyle = "rgba(120, 53, 15, 0.45)";
  g.lineWidth = 10;
  g.strokeRect(5, 5, CANVAS_WIDTH - 10, CANVAS_HEIGHT - 10);

  g.strokeStyle = "#92400e";
  g.lineWidth = 3;
  g.strokeRect(10, 10, CANVAS_WIDTH - 20, CANVAS_HEIGHT - 20);

  // Corner and perimeter fence posts
  g.fillStyle = "#b45309";
  g.strokeStyle = "#451a03";
  g.lineWidth = 1.5;
  for (let px = 10; px <= CANVAS_WIDTH - 10; px += 98) {
    for (const py of [10, CANVAS_HEIGHT - 10]) {
      roundRect(g, px - 4, py - 4, 8, 8, 2);
      g.fill();
      g.stroke();
    }
  }
  for (let py = 10; py <= CANVAS_HEIGHT - 10; py += 96) {
    for (const px of [10, CANVAS_WIDTH - 10]) {
      roundRect(g, px - 4, py - 4, 8, 8, 2);
      g.fill();
      g.stroke();
    }
  }
}

let parkGroundCache: { scale: number; canvas: HTMLCanvasElement } | null = null;

function getParkGround(scale: number): HTMLCanvasElement | null {
  if (parkGroundCache?.scale === scale) return parkGroundCache.canvas;
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(CANVAS_WIDTH * scale);
  canvas.height = Math.round(CANVAS_HEIGHT * scale);
  const g = canvas.getContext("2d");
  // Partial 2D contexts (headless test harnesses) fall back to a flat lawn.
  if (!g || typeof g.clip !== "function") return null;
  g.scale(scale, scale);
  paintParkGround(g);
  parkGroundCache = { scale, canvas };
  return canvas;
}

function drawMudPuddle(ctx: Ctx, x: number, y: number, radius: number): void {
  ctx.fillStyle = "#78350f";
  ctx.strokeStyle = "#451a03";
  ctx.lineWidth = 3;
  ellipse(ctx, x, y, radius * 1.3, radius);
  ctx.fill();
  ctx.stroke();

  // Secondary inner sheen & edge droplets
  ctx.fillStyle = "#92400e";
  ellipse(ctx, x - 5, y - 4, radius * 0.7, radius * 0.5);
  ctx.fill();
  ctx.fillStyle = "rgba(254, 243, 199, 0.16)";
  ellipse(
    ctx,
    x - radius * 0.45,
    y - radius * 0.35,
    radius * 0.28,
    radius * 0.14
  );
  ctx.fill();

  ctx.fillStyle = "#78350f";
  ellipse(ctx, x + radius * 1.25, y - radius * 0.35, 5, 4);
  ctx.fill();
  ellipse(ctx, x - radius * 1.15, y + radius * 0.45, 4, 3);
  ctx.fill();

  ctx.fillStyle = "#fde68a";
  ctx.font = gameFont(10, "bold");
  ctx.textAlign = "center";
  ctx.fillText("MUD PUDDLE!", x, y + 4);
}

function drawHurdle(ctx: Ctx, hurdle: ParkHurdle): void {
  const left = hurdle.x - hurdle.width / 2;
  const top = hurdle.y - hurdle.height / 2;
  const accent = hurdle.cleared ? "#15803d" : "#ea580c";

  ctx.save();
  // Ground shadow
  ctx.fillStyle = "rgba(0, 0, 0, 0.25)";
  ellipse(ctx, hurdle.x + 2, top + hurdle.height + 3, hurdle.width * 0.52, 5);
  ctx.fill();

  // Left and right support bases
  ctx.fillStyle = "#e4e4e7";
  ctx.strokeStyle = "#27272a";
  ctx.lineWidth = 1.5;
  roundRect(ctx, left - 4, top + hurdle.height - 4, 10, 6, 2);
  ctx.fill();
  ctx.stroke();
  roundRect(ctx, left + hurdle.width - 6, top + hurdle.height - 4, 10, 6, 2);
  ctx.fill();
  ctx.stroke();

  // Vertical side uprights
  roundRect(ctx, left - 2, top - 2, 6, hurdle.height + 2, 2);
  ctx.fill();
  ctx.stroke();
  roundRect(ctx, left + hurdle.width - 4, top - 2, 6, hurdle.height + 2, 2);
  ctx.fill();
  ctx.stroke();

  // Striped agility crossbar
  const barH = clamp(hurdle.height * 0.45, 10, 16);
  const barY = top + (hurdle.height - barH) * 0.35;
  ctx.fillStyle = "#ffffff";
  roundRect(ctx, left, barY, hurdle.width, barH, 3);
  ctx.fill();

  ctx.fillStyle = accent;
  const stripeW = 8;
  for (let sx = left + 2; sx < left + hurdle.width - 4; sx += stripeW * 2) {
    const w = Math.min(stripeW, left + hurdle.width - sx - 1);
    if (w > 0) {
      ctx.fillRect(sx, barY + 1, w, barH - 2);
    }
  }

  ctx.strokeStyle = "#18181b";
  ctx.lineWidth = 1.5;
  roundRect(ctx, left, barY, hurdle.width, barH, 3);
  ctx.stroke();

  ctx.fillStyle = "#ffffff";
  ctx.font = gameFont(9, "bold");
  ctx.textAlign = "center";
  ctx.fillText(hurdle.cleared ? "CLEARED" : "JUMP (SPACE)", hurdle.x, top - 7);
  ctx.restore();
}

function drawParkFriend(
  ctx: Ctx,
  friend: ParkFriend,
  ticks: number,
  calm: boolean
): void {
  const isCorgi = friend.breed === "corgi";
  const coat = isCorgi ? "#d97706" : "#f59e0b";
  const chest = isCorgi ? "#fef3c7" : "#fde68a";
  const earColor = isCorgi ? "#b45309" : "#d97706";
  const wag = calm ? 0 : Math.sin(ticks * 0.22 + friend.id) * 0.35;

  ctx.save();
  ctx.translate(friend.x, friend.y);

  // Ground shadow
  ctx.fillStyle = "rgba(0, 0, 0, 0.24)";
  ellipse(ctx, 1, 7, 19, 9);
  ctx.fill();

  // Tail
  ctx.save();
  ctx.translate(-14, 0);
  ctx.rotate(wag);
  ctx.fillStyle = isCorgi ? "#fef3c7" : coat;
  ellipse(ctx, isCorgi ? -2 : -5, 0, isCorgi ? 4 : 7, 3.2);
  ctx.fill();
  ctx.restore();

  // Torso
  ctx.fillStyle = coat;
  ellipse(ctx, -2, 0, isCorgi ? 15 : 14, isCorgi ? 9 : 10);
  ctx.fill();

  // Cream chest patch
  ctx.fillStyle = chest;
  ellipse(ctx, 6, 0, 7, 6.5);
  ctx.fill();

  // Head
  ctx.fillStyle = coat;
  ellipse(ctx, 11, -1, 8.5, 7.5);
  ctx.fill();

  // Ears: pointed for corgi, floppy for golden
  ctx.fillStyle = earColor;
  if (isCorgi) {
    ctx.beginPath();
    ctx.moveTo(7, -6);
    ctx.lineTo(10, -14);
    ctx.lineTo(13, -7);
    ctx.closePath();
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(11, -5);
    ctx.lineTo(16, -13);
    ctx.lineTo(17, -5);
    ctx.closePath();
    ctx.fill();
  } else {
    ellipse(ctx, 8, -7, 4, 6);
    ctx.fill();
    ellipse(ctx, 12, 6, 4, 5.5);
    ctx.fill();
  }

  // Snout, nose, and eyes
  ctx.fillStyle = chest;
  ellipse(ctx, 17, 0, 4, 3);
  ctx.fill();
  ctx.fillStyle = "#18181b";
  ellipse(ctx, 20, 0, 2, 1.6);
  ctx.fill();
  ellipse(ctx, 13.5, -3, 1.3, 1.3);
  ctx.fill();
  ellipse(ctx, 13.5, 2.5, 1.3, 1.3);
  ctx.fill();

  // Name & vector heart badge when greeted (no OS emoji)
  ctx.font = gameFont(9, "bold");
  ctx.textAlign = "center";
  if (friend.greeted) {
    ctx.fillStyle = "#fb7185";
    drawHeartGlyph(ctx, -18, 20, 8);
    ctx.fillStyle = "#4ade80";
    ctx.fillText(friend.name, 3, 23);
  } else {
    ctx.fillStyle = "#ffffff";
    ctx.fillText(friend.name, 0, 23);
  }
  ctx.restore();
}

function drawParkBone(
  ctx: Ctx,
  bone: ParkBone,
  ticks: number,
  calm: boolean
): void {
  const ringRadius = calm ? 14 : 14 + Math.sin(ticks * 0.1) * 2;

  ctx.save();
  // Ground shadow
  ctx.fillStyle = "rgba(0, 0, 0, 0.22)";
  ellipse(ctx, bone.x + 1, bone.y + 6, 11, 4.5);
  ctx.fill();

  // Aura ring (static under reduced motion or reduced effects)
  ctx.strokeStyle = "#ca8a04";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(bone.x, bone.y, ringRadius, 0, Math.PI * 2);
  ctx.stroke();

  // Procedural golden vector bone
  ctx.translate(bone.x, bone.y);
  ctx.rotate(-0.22);
  ctx.fillStyle = "#facc15";
  ctx.strokeStyle = "#854d0e";
  ctx.lineWidth = 1.4;

  roundRect(ctx, -8, -3, 16, 6, 2);
  ctx.fill();
  ctx.stroke();

  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      ctx.beginPath();
      ctx.arc(sx * 8, sy * 3.2, 3.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  }

  // Highlight along shaft
  ctx.fillStyle = "#fef9c3";
  ctx.fillRect(-5, -1.5, 10, 1.8);
  ctx.restore();
}

function drawParkPlayer(ctx: Ctx, throwing: boolean): void {
  ctx.save();
  ctx.translate(80, 250);

  // Soft ground shadow
  ctx.fillStyle = "rgba(0, 0, 0, 0.28)";
  ellipse(ctx, 2, 16, 20, 8);
  ctx.fill();

  // Hoodie shoulders / torso
  ctx.fillStyle = "#27272a";
  ctx.strokeStyle = "#22c55e";
  ctx.lineWidth = 2;
  ellipse(ctx, 0, 2, 17, 20);
  ctx.fill();
  ctx.stroke();

  // Outstretched throwing arm
  ctx.fillStyle = "#3f3f46";
  ctx.strokeStyle = "#22c55e";
  ctx.lineWidth = 1.5;
  roundRect(ctx, 10, throwing ? -6 : 2, 14, 7, 3.5);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = "#f5d0b5";
  ellipse(ctx, 24, throwing ? -2.5 : 5.5, 4, 3.5);
  ctx.fill();

  // Head and hair
  ctx.fillStyle = "#f5d0b5";
  ellipse(ctx, 2, 0, 10, 10);
  ctx.fill();
  ctx.fillStyle = "#451a03";
  ctx.beginPath();
  ctx.arc(0, 0, 10, Math.PI * 0.55, Math.PI * 1.55);
  ctx.closePath();
  ctx.fill();

  // Crisp "YOU" pill below avatar
  ctx.fillStyle = "rgba(9, 9, 11, 0.85)";
  roundRect(ctx, -18, 22, 36, 15, 5);
  ctx.fill();
  ctx.fillStyle = "#ffffff";
  ctx.font = gameFont(9, "bold");
  ctx.textAlign = "center";
  ctx.fillText("YOU", 0, 32.5);
  ctx.restore();
}

function drawThrownBallOrFrisbee(
  ctx: Ctx,
  state: WorkingWithDuckState,
  calm: boolean
): void {
  const park = state.parkState;
  const speed = Math.hypot(park.ballVx, park.ballVy);
  const isThrown = park.status === "thrown";
  const arcHeight = isThrown
    ? park.mode === "frisbee"
      ? clamp(speed * 1.6, 3, 20)
      : clamp(speed * 2.2, 2, 28)
    : 0;

  // Arcing ground shadow shrinks and softens as height rises
  const shadowScale = clamp(1 - arcHeight / 64, 0.55, 1);
  const shadowAlpha = clamp(0.32 - arcHeight * 0.005, 0.14, 0.32);
  ctx.save();
  ctx.fillStyle = `rgba(0, 0, 0, ${shadowAlpha.toFixed(2)})`;
  ellipse(
    ctx,
    park.ballX,
    park.ballY + 7,
    (park.mode === "frisbee" ? 14 : 10) * shadowScale,
    (park.mode === "frisbee" ? 5 : 4.5) * shadowScale
  );
  ctx.fill();

  const drawY = park.ballY - arcHeight;
  if (park.mode === "frisbee") {
    ctx.translate(park.ballX, drawY);
    if (!calm && isThrown) {
      ctx.rotate(state.ticks * 0.25);
    }
    ctx.fillStyle = "#ef4444";
    ellipse(ctx, 0, 0, 14, 6);
    ctx.fill();
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Inner concentric frisbee ridge
    ctx.strokeStyle = "#fecaca";
    ctx.lineWidth = 1;
    ellipse(ctx, 0, 0, 8.5, 3.2);
    ctx.stroke();
  } else {
    ctx.fillStyle = "#84cc16";
    ctx.beginPath();
    ctx.arc(park.ballX, drawY, 10, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#3f6212";
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Tennis ball seam curves
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(park.ballX - 7, drawY, 7, -0.7, 0.7);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(park.ballX + 7, drawY, 7, Math.PI - 0.7, Math.PI + 0.7);
    ctx.stroke();

    // Specular highlight
    ctx.fillStyle = "rgba(255, 255, 255, 0.4)";
    ellipse(ctx, park.ballX - 3, drawY - 3.5, 2.5, 1.8);
    ctx.fill();
  }
  ctx.restore();
}

/**
 * Paints the Dog Park minigame for one frame: cached lawn ground, puddles,
 * striped agility hurdles, illustrated park friends, golden bones, player
 * handler, arcing ball or frisbee, Duck, shared particles, and status banner.
 */
export function drawDogParkScene(
  ctx: Ctx,
  state: WorkingWithDuckState,
  aimParkStart: { x: number; y: number } | null = null,
  scale = 1,
  touchHints = false,
  halloween = false,
  reducedEffects = false,
  rig?: DuckSceneRig
): void {
  const park = state.parkState;
  const calm = prefersReducedMotion() || reducedEffects;

  // Cached grass, turf accents, and park border
  const ground =
    typeof ctx.drawImage === "function" ? getParkGround(scale) : null;
  if (ground) {
    ctx.drawImage(ground, 0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
  } else {
    ctx.fillStyle = "#14532d";
    ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
  }

  // Halloween pumpkin patch along the bottom edge (#2737)
  if (halloween) {
    drawHalloweenPark(ctx, state.ticks, calm);
  }

  // Mud puddles
  park.puddles.forEach((puddle) => {
    drawMudPuddle(ctx, puddle.x, puddle.y, puddle.radius);
  });

  // Agility hurdles
  park.hurdles.forEach((hurdle) => {
    drawHurdle(ctx, hurdle);
  });

  // Friendly dog NPCs
  park.friends.forEach((friend) => {
    drawParkFriend(ctx, friend, state.ticks, calm);
  });

  // Golden bonus bones
  park.bones.forEach((bone) => {
    if (!bone.collected) {
      drawParkBone(ctx, bone, state.ticks, calm);
    }
  });

  // Player handler at left side
  drawParkPlayer(ctx, park.status === "thrown");

  // Thrown ball or frisbee with arcing ground shadow
  if (park.status === "thrown" || park.status === "retrieving") {
    drawThrownBallOrFrisbee(ctx, state, calm);
  }

  // Aim line when aiming
  if (park.status === "aim" && aimParkStart) {
    ctx.strokeStyle = "#a3e635";
    ctx.lineWidth = 3;
    ctx.setLineDash([6, 6]);
    ctx.beginPath();
    ctx.moveTo(90, 250);
    ctx.lineTo(aimParkStart.x, aimParkStart.y);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  // Duck in park: keep ground contact shadow anchored at park.duckY while body arcs by jumpHeight
  const jumpHeight = Math.max(0, park.jumpHeight || 0);
  drawDuck(
    ctx,
    {
      x: park.duckX,
      y: park.duckY,
      angle: park.duckAngle,
      state: park.status === "retrieving" ? "FETCHING_BALL" : "IDLE_ROAM",
      isCarryingBall: park.status === "retrieving",
    },
    {
      ticks: state.ticks,
      accessory: state.activeAccessory,
      isMuddy: park.status === "muddy",
      jumpHeight,
      animState: rig?.parkDuck,
      isBarking: state.soundCueQueue?.includes("bark") ?? false,
      reducedMotion: calm,
    }
  );

  // Shared particle renderer (bones, mud splashes, stars, hearts, etc.)
  drawParticles(ctx, state.particles, { reduced: calm });

  // Park instructions overlay (zero OS emoji glyphs)
  ctx.fillStyle = "rgba(0, 0, 0, 0.75)";
  ctx.fillRect(CANVAS_WIDTH / 2 - 220, 15, 440, 52);
  ctx.strokeStyle = "#22c55e";
  ctx.lineWidth = 1.5;
  ctx.strokeRect(CANVAS_WIDTH / 2 - 220, 15, 440, 52);

  ctx.fillStyle = "#ffffff";
  ctx.font = gameFont(11, "bold");
  ctx.textAlign = "center";
  if (park.status === "aim") {
    // The banner names the keys as well as the mouse (#2158).
    ctx.fillText(
      touchHints
        ? "Drag on the field and let go to throw!"
        : "Press Space, or drag on the field, to throw!",
      CANVAS_WIDTH / 2,
      34
    );
    ctx.fillText(
      "Duck will sprint across to fetch & jump obstacles",
      CANVAS_WIDTH / 2,
      50
    );
  } else if (park.status === "thrown" || park.status === "retrieving") {
    ctx.fillStyle = "#facc15";
    ctx.fillText(
      touchHints
        ? `Steer Duck (drag) · Tap Jump for hurdles · Bones: ${park.bonesCollected}/3`
        : `Steer Duck (Mouse, W or Arrows) · Jump (Space) · Bones: ${park.bonesCollected}/3`,
      CANVAS_WIDTH / 2,
      34
    );
    ctx.fillText(
      "Dodge mud puddles, jump hurdles & greet park friends!",
      CANVAS_WIDTH / 2,
      50
    );
  } else if (park.status === "success") {
    ctx.fillStyle = "#4ade80";
    // Praise matches what happened: a short lob that collects nothing gets
    // a neutral line, not "Perfect Fetch" (#1942).
    const playedOut = park.bonesCollected > 0 || park.hurdlesCleared > 0;
    if (!playedOut) ctx.fillStyle = "#e4e4e7";
    ctx.fillText(
      playedOut
        ? `Great Fetch! Duck brought the ball back with ${park.bonesCollected} ${park.bonesCollected === 1 ? "bone" : "bones"}!`
        : "Ball's back. Throw it further to reach the bones and hurdles.",
      CANVAS_WIDTH / 2,
      34
    );
    ctx.fillText(
      "Click 'Return to Office' for 30s Tired Puppy Buff",
      CANVAS_WIDTH / 2,
      50
    );
  } else if (park.status === "muddy") {
    ctx.fillStyle = "#f87171";
    ctx.fillText(
      "Duck splashed in mud! Needs a quick bath in the Washroom!",
      CANVAS_WIDTH / 2,
      34
    );
    ctx.fillText(
      "Click 'Return to Office' to wash in Bathtub",
      CANVAS_WIDTH / 2,
      50
    );
  }

  // Render floating alerts (e.g. cone bone scoops) in the park too
  for (const alert of state.floatingAlerts) {
    ctx.save();
    ctx.globalAlpha = alert.alpha;
    ctx.fillStyle = alert.color;
    ctx.font = gameFont(12, "bold");
    ctx.textAlign = "center";
    ctx.shadowColor = "#000000";
    ctx.shadowBlur = 6;
    ctx.fillText(alert.text, alert.x, alert.y);
    ctx.restore();
  }
}
