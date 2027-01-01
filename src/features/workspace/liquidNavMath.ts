/**
 * Pure geometry and time-based interpolation helpers for BriefReady's
 * SVG gooey liquid glass navigation indicator.
 *
 * Implements a 5-phase viscous liquid morph:
 *   1. Resting state        — single smooth rounded indicator
 *   2. Leading movement     — leading lobe departs while trailing lobe stays anchored
 *   3. Liquid stretching    — two connected lobes joined by an inward-curving Bézier bridge
 *   4. Trailing movement    — trailing lobe follows with dynamic bridge thickness/curvature
 *   5. Liquid merging       — both lobes coalesce smoothly into the newly selected pill
 *
 * Supports mid-flight redirection from live coordinates with zero snapping.
 */

export interface TabRect {
  x: number;
  width: number;
}

export interface MassSegment {
  from: TabRect;
  to: TabRect;
  startTime: number;
  delay: number;
  duration: number;
}

export interface LiquidAnimationState {
  lead: MassSegment;
  trail: MassSegment;
  /** Direction of travel: 1 = rightward, -1 = leftward, 0 = resting. */
  direction: -1 | 0 | 1;
}

export interface PillShape {
  x: number;
  y: number;
  width: number;
  height: number;
  rx: number;
}

export interface LiquidFrame {
  trailPill: PillShape;
  leadPill: PillShape;
  bridgePath: string;
  /** Minimum vertical thickness (px) of the connecting liquid bridge, or null when merged. */
  bridgeNeckHeight: number | null;
  done: boolean;
}

export interface LiquidTimingConfig {
  leadDuration: number;
  trailDelay: number;
  trailDuration: number;
}

export const DEFAULT_LIQUID_TIMING: LiquidTimingConfig = {
  leadDuration: 430,
  trailDelay: 160,
  trailDuration: 500,
};

function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/**
 * Analytical cubic-bezier(x1, y1, x2, y2) solver via Newton-Raphson with
 * bisection fallback. Produces smooth, organic viscous motion with zero bounce.
 */
export function cubicBezierEase(
  t: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number
): number {
  if (t <= 0) return 0;
  if (t >= 1) return 1;

  const sampleX = (u: number) =>
    ((3 * x1 - 3 * x2 + 1) * u + (3 * x2 - 6 * x1)) * u * u + 3 * x1 * u;
  const sampleDX = (u: number) =>
    (3 * (3 * x1 - 3 * x2 + 1) * u + 2 * (3 * x2 - 6 * x1)) * u + 3 * x1;
  const sampleY = (u: number) =>
    ((3 * y1 - 3 * y2 + 1) * u + (3 * y2 - 6 * y1)) * u * u + 3 * y1 * u;

  let u = t;
  for (let i = 0; i < 6; i++) {
    const dx = sampleX(u) - t;
    if (Math.abs(dx) < 1e-6) break;
    const slope = sampleDX(u);
    if (Math.abs(slope) < 1e-6) break;
    u -= dx / slope;
  }

  if (u < 0 || u > 1 || Math.abs(sampleX(u) - t) > 1e-4) {
    let lo = 0;
    let hi = 1;
    u = t;
    for (let i = 0; i < 12; i++) {
      const mid = (lo + hi) * 0.5;
      if (sampleX(mid) < t) lo = mid;
      else hi = mid;
      u = mid;
    }
  }

  return clamp(sampleY(u), 0, 1);
}

/** Leading lobe: taut, responsive departure with calm, zero-bounce settle. */
export function easeLead(t: number): number {
  return cubicBezierEase(t, 0.22, 0.08, 0.14, 1.0);
}

/** Trailing lobe: sticky viscous hold followed by a crisper elastic pull into merge. */
export function easeTrail(t: number): number {
  return cubicBezierEase(t, 0.38, 0.04, 0.14, 1.0);
}

export function createRestingLiquidState(rect: TabRect): LiquidAnimationState {
  const seg: MassSegment = {
    from: { ...rect },
    to: { ...rect },
    startTime: 0,
    delay: 0,
    duration: 0,
  };
  return {
    lead: { ...seg },
    trail: { ...seg },
    direction: 0,
  };
}

export function evaluateSegment(
  seg: MassSegment,
  now: number,
  easeFn: (t: number) => number
): { rect: TabRect; progress: number; done: boolean } {
  if (seg.duration <= 0) {
    return { rect: { ...seg.to }, progress: 1, done: true };
  }
  const elapsed = now - seg.startTime - seg.delay;
  if (elapsed <= 0) {
    return { rect: { ...seg.from }, progress: 0, done: false };
  }
  if (elapsed >= seg.duration) {
    return { rect: { ...seg.to }, progress: 1, done: true };
  }
  const raw = elapsed / seg.duration;
  const eased = easeFn(raw);
  return {
    rect: {
      x: lerp(seg.from.x, seg.to.x, eased),
      width: lerp(seg.from.width, seg.to.width, eased),
    },
    progress: raw,
    done: false,
  };
}

/**
 * Starts or smoothly redirects a liquid transition toward `target`.
 * If invoked mid-flight (rapid consecutive clicks), captures the live visual
 * positions of both lobes and assigns whichever lobe is closer to `target`
 * as the new leading lobe so the two liquid masses never awkwardly cross.
 */
export function redirectLiquidAnimation(
  current: LiquidAnimationState,
  target: TabRect,
  now: number,
  timing: LiquidTimingConfig = DEFAULT_LIQUID_TIMING
): LiquidAnimationState {
  const liveLead = evaluateSegment(current.lead, now, easeLead).rect;
  const liveTrail = evaluateSegment(current.trail, now, easeTrail).rect;

  const targetCenter = target.x + target.width * 0.5;
  const leadCenter = liveLead.x + liveLead.width * 0.5;
  const trailCenter = liveTrail.x + liveTrail.width * 0.5;

  const leadDist = Math.abs(targetCenter - leadCenter);
  const trailDist = Math.abs(targetCenter - trailCenter);

  // Assign the lobe already closer to the destination as the leading mass.
  const leadStart = leadDist <= trailDist ? liveLead : liveTrail;
  const trailStart = leadDist <= trailDist ? liveTrail : liveLead;

  const travelDistance = Math.abs(
    targetCenter - (trailStart.x + trailStart.width * 0.5)
  );
  // Subtle distance-adaptive timing within ~620-680ms total so adjacent and distant jumps both feel lush.
  const distanceFactor = clamp(travelDistance / 420, 0, 1);
  const leadDuration = Math.round(
    timing.leadDuration - 15 + distanceFactor * 40
  );
  const trailDelay = Math.round(timing.trailDelay - 5 + distanceFactor * 15);
  const trailDuration = Math.round(
    timing.trailDuration - 15 + distanceFactor * 25
  );

  const delta = targetCenter - (trailStart.x + trailStart.width * 0.5);
  const direction: -1 | 0 | 1 =
    Math.abs(delta) < 0.5 ? 0 : delta > 0 ? 1 : -1;

  return {
    lead: {
      from: leadStart,
      to: { ...target },
      startTime: now,
      delay: 0,
      duration: leadDuration,
    },
    trail: {
      from: trailStart,
      to: { ...target },
      startTime: now,
      delay: trailDelay,
      duration: trailDuration,
    },
    direction,
  };
}

/**
 * Generates the concave cubic-Bézier SVG path bridging two rounded liquid
 * masses `leftMass` and `rightMass`. The upper and lower curves depart
 * horizontally from each lobe's inner cap tangent, pinch smoothly inward at
 * the waist, and flare smoothly into the opposite lobe.
 *
 * Guarantees a continuous, unbroken bridge (`minNeckHalfH >= 5.5px` before
 * 4.5px Gaussian blur) so distant jumps never snap into disconnected circles.
 */
export function computeBridgePath(
  leftMass: PillShape,
  rightMass: PillShape
): { d: string; neckHeight: number | null } {
  const leftCenter = leftMass.x + leftMass.width * 0.5;
  const rightCenter = rightMass.x + rightMass.width * 0.5;
  const centerDist = rightCenter - leftCenter;

  if (centerDist < 1) {
    return { d: '', neckHeight: null };
  }

  const leftTop = leftMass.y;
  const leftBot = leftMass.y + leftMass.height;
  const rightTop = rightMass.y;
  const rightBot = rightMass.y + rightMass.height;

  const leftR = leftMass.height * 0.5;
  const rightR = rightMass.height * 0.5;
  const baseH = Math.max(leftMass.height, rightMass.height);
  const baseR = baseH * 0.5;
  const cy = (leftTop + leftBot + rightTop + rightBot) * 0.25;

  // Inner cap centers where each rounded capsule's horizontal edges end.
  const x1 = Math.max(leftMass.x + leftR, leftMass.x + leftMass.width - leftR);
  const x2 = Math.min(
    rightMass.x + rightMass.width - rightR,
    rightMass.x + rightR
  );

  // When the two capsules still overlap strongly, join their centers smoothly.
  if (x2 <= x1 + 1) {
    const overlapLeft = Math.min(leftCenter, rightCenter);
    const overlapRight = Math.max(leftCenter, rightCenter);
    const midX = (overlapLeft + overlapRight) * 0.5;
    const slightPinch = clamp(centerDist / (baseH * 3.5), 0, 0.22);
    const neckHalfH = baseR * (1 - slightPinch);
    const topY = Math.min(leftTop, rightTop);
    const botY = Math.max(leftBot, rightBot);
    const halfD = (overlapRight - overlapLeft) * 0.5;
    const c = halfD * 0.55;

    const d = [
      `M ${overlapLeft.toFixed(2)} ${topY.toFixed(2)}`,
      `C ${(overlapLeft + c).toFixed(2)} ${topY.toFixed(2)}, ${(midX - c).toFixed(2)} ${(cy - neckHalfH).toFixed(2)}, ${midX.toFixed(2)} ${(cy - neckHalfH).toFixed(2)}`,
      `C ${(midX + c).toFixed(2)} ${(cy - neckHalfH).toFixed(2)}, ${(overlapRight - c).toFixed(2)} ${topY.toFixed(2)}, ${overlapRight.toFixed(2)} ${topY.toFixed(2)}`,
      `L ${overlapRight.toFixed(2)} ${botY.toFixed(2)}`,
      `C ${(overlapRight - c).toFixed(2)} ${botY.toFixed(2)}, ${(midX + c).toFixed(2)} ${(cy + neckHalfH).toFixed(2)}, ${midX.toFixed(2)} ${(cy + neckHalfH).toFixed(2)}`,
      `C ${(midX - c).toFixed(2)} ${(cy + neckHalfH).toFixed(2)}, ${(overlapLeft + c).toFixed(2)} ${botY.toFixed(2)}, ${overlapLeft.toFixed(2)} ${botY.toFixed(2)}`,
      'Z',
    ].join(' ');

    return { d, neckHeight: neckHalfH * 2 };
  }

  const dSpan = x2 - x1;
  const halfD = dSpan * 0.5;
  const midX = (x1 + x2) * 0.5;

  // Exponential pinch creates an unmistakable concave liquid meniscus on both
  // adjacent and distant jumps while preserving a >= 11px unbroken bridge.
  const minNeckHalfH = Math.max(5.5, baseH * 0.145);
  const pinch = 1 - Math.exp(-dSpan / (baseH * 1.25));
  const neckHalfH = baseR - (baseR - minNeckHalfH) * pinch;

  const neckTopY = cy - neckHalfH;
  const neckBotY = cy + neckHalfH;

  // Restrained shoulder handle + wide waist handle gives crisp surface-tension
  // fillets at both droplets tapering into a graceful curved liquid filament.
  const shoulderHandle = Math.min(halfD * 0.48, baseH * 1.05);
  const waistHandle = halfD * 0.58;

  const d = [
    `M ${x1.toFixed(2)} ${leftTop.toFixed(2)}`,
    `C ${(x1 + shoulderHandle).toFixed(2)} ${leftTop.toFixed(2)}, ${(midX - waistHandle).toFixed(2)} ${neckTopY.toFixed(2)}, ${midX.toFixed(2)} ${neckTopY.toFixed(2)}`,
    `C ${(midX + waistHandle).toFixed(2)} ${neckTopY.toFixed(2)}, ${(x2 - shoulderHandle).toFixed(2)} ${rightTop.toFixed(2)}, ${x2.toFixed(2)} ${rightTop.toFixed(2)}`,
    `L ${x2.toFixed(2)} ${rightBot.toFixed(2)}`,
    `C ${(x2 - shoulderHandle).toFixed(2)} ${rightBot.toFixed(2)}, ${(midX + waistHandle).toFixed(2)} ${neckBotY.toFixed(2)}, ${midX.toFixed(2)} ${neckBotY.toFixed(2)}`,
    `C ${(midX - waistHandle).toFixed(2)} ${neckBotY.toFixed(2)}, ${(x1 + shoulderHandle).toFixed(2)} ${leftBot.toFixed(2)}, ${x1.toFixed(2)} ${leftBot.toFixed(2)}`,
    'Z',
  ].join(' ');

  return { d, neckHeight: neckHalfH * 2 };
}

/**
 * Computes the complete SVG frame (trailing lobe, leading lobe, and concave
 * Bézier bridge) at timestamp `now`.
 */
export function computeLiquidFrame(
  state: LiquidAnimationState,
  now: number,
  pillHeight: number,
  padX: number,
  padY: number
): LiquidFrame {
  const leadEval = evaluateSegment(state.lead, now, easeLead);
  const trailEval = evaluateSegment(state.trail, now, easeTrail);

  const leadCenter = leadEval.rect.x + leadEval.rect.width * 0.5;
  const trailCenter = trailEval.rect.x + trailEval.rect.width * 0.5;
  const spanDist = Math.abs(leadCenter - trailCenter);
  const separation = clamp(spanDist / (pillHeight * 1.5), 0, 1);

  // Pure geometry-based droplet condensation & subtle volume slimming keyed by
  // left/right spatial position (not lead/trail role), guaranteeing exact
  // 0.00px visual continuity when a rapid mid-flight click reverses direction.
  const [leftRect, rightRect, leadIsLeft] =
    leadCenter <= trailCenter
      ? [leadEval.rect, trailEval.rect, true]
      : [trailEval.rect, leadEval.rect, false];

  const lobeCondense = separation * 0.2;
  const shrinkY = separation * 1.8;
  const lobeH = pillHeight - shrinkY;
  const lobeY = padY + shrinkY * 0.5;

  const leftW = Math.max(
    lobeH * 1.02,
    leftRect.width * (1 - lobeCondense)
  );
  const leftX = leftRect.x;

  const rightW = Math.max(
    lobeH * 1.02,
    rightRect.width * (1 - lobeCondense)
  );
  const rightX = rightRect.x + (rightRect.width - rightW);

  const leftMass: PillShape = {
    x: padX + leftX,
    y: lobeY,
    width: leftW,
    height: lobeH,
    rx: lobeH * 0.5,
  };

  const rightMass: PillShape = {
    x: padX + rightX,
    y: lobeY,
    width: rightW,
    height: lobeH,
    rx: lobeH * 0.5,
  };

  const leadPill = leadIsLeft ? leftMass : rightMass;
  const trailPill = leadIsLeft ? rightMass : leftMass;

  const bridge = computeBridgePath(leftMass, rightMass);

  return {
    trailPill,
    leadPill,
    bridgePath: bridge.d,
    bridgeNeckHeight: bridge.neckHeight,
    done: leadEval.done && trailEval.done,
  };
}
