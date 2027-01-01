import { describe, expect, it } from 'vitest';
import {
  computeBridgePath,
  computeLiquidFrame,
  createRestingLiquidState,
  DEFAULT_LIQUID_TIMING,
  redirectLiquidAnimation,
  type TabRect,
} from '@/features/workspace/liquidNavMath';

const TABS: Record<string, TabRect> = {
  request: { x: 4, width: 84 },
  analysis: { x: 90, width: 86 },
  questions: { x: 178, width: 96 },
  checklist: { x: 276, width: 90 },
  brief: { x: 368, width: 66 },
  readiness: { x: 436, width: 98 },
  history: { x: 536, width: 80 },
};

const PILL_H = 38;
const PAD = 14;
const PAD_Y = 18;

describe('Gooey liquid glass navigation math & 5-phase morphing', () => {
  it('Phase 1 (resting): aligns both lobes identically with no active bridge', () => {
    const resting = createRestingLiquidState(TABS.request!);
    const frame = computeLiquidFrame(resting, 0, PILL_H, PAD, PAD_Y);

    expect(frame.done).toBe(true);
    expect(frame.leadPill.x).toBeCloseTo(PAD + TABS.request!.x, 2);
    expect(frame.leadPill.width).toBeCloseTo(TABS.request!.width, 2);
    expect(frame.trailPill.x).toBeCloseTo(PAD + TABS.request!.x, 2);
    expect(frame.trailPill.width).toBeCloseTo(TABS.request!.width, 2);
    expect(frame.bridgePath).toBe('');
    expect(frame.bridgeNeckHeight).toBeNull();
  });

  it('Phases 2–5 (adjacent tab): stretches lead ahead of delayed trail with curved Bézier bridge and merges cleanly', () => {
    const start = createRestingLiquidState(TABS.request!);
    const anim = redirectLiquidAnimation(start, TABS.analysis!, 1000);

    // Phase 2 (100ms elapsed, before trailing delay): lead moves while trail stays anchored
    const phase2 = computeLiquidFrame(anim, 1100, PILL_H, PAD, PAD_Y);
    expect(phase2.done).toBe(false);
    expect(phase2.leadPill.x).toBeGreaterThan(PAD + TABS.request!.x + 5);
    expect(phase2.trailPill.x).toBeCloseTo(PAD + TABS.request!.x, 1);

    // Phase 3 (260ms elapsed): clear stretching with inward-curving cubic Bézier bridge
    const phase3 = computeLiquidFrame(anim, 1260, PILL_H, PAD, PAD_Y);
    expect(phase3.done).toBe(false);
    expect(phase3.bridgePath).toContain('C ');
    expect(phase3.bridgeNeckHeight).not.toBeNull();
    expect(phase3.bridgeNeckHeight!).toBeLessThan(PILL_H);
    expect(phase3.bridgeNeckHeight!).toBeGreaterThanOrEqual(11);

    // Phase 4 (480ms elapsed): leading lobe settled near target while trailing lobe catches up
    const phase4 = computeLiquidFrame(anim, 1480, PILL_H, PAD, PAD_Y);
    expect(phase4.done).toBe(false);
    expect(phase4.trailPill.x).toBeGreaterThan(PAD + TABS.request!.x + 15);

    // Phase 5 (after total duration ~680ms): merged cleanly into target tab pill
    const totalEnd =
      1000 + DEFAULT_LIQUID_TIMING.trailDelay + DEFAULT_LIQUID_TIMING.trailDuration + 60;
    const phase5 = computeLiquidFrame(anim, totalEnd, PILL_H, PAD, PAD_Y);
    expect(phase5.done).toBe(true);
    expect(phase5.leadPill.x).toBeCloseTo(PAD + TABS.analysis!.x, 2);
    expect(phase5.leadPill.width).toBeCloseTo(TABS.analysis!.width, 2);
    expect(phase5.trailPill.x).toBeCloseTo(PAD + TABS.analysis!.x, 2);
    expect(phase5.trailPill.width).toBeCloseTo(TABS.analysis!.width, 2);
    expect(phase5.bridgePath).toBe('');
  });

  it('distant jump (Request -> History): maintains continuous concave bridge that never disconnects', () => {
    const start = createRestingLiquidState(TABS.request!);
    const anim = redirectLiquidAnimation(start, TABS.history!, 2000);

    // Sample throughout peak stretching window
    let minObservedNeck = Infinity;
    for (let dt = 120; dt <= 520; dt += 40) {
      const frame = computeLiquidFrame(anim, 2000 + dt, PILL_H, PAD, PAD_Y);
      expect(frame.bridgePath).toContain('C ');
      expect(frame.bridgeNeckHeight).not.toBeNull();
      minObservedNeck = Math.min(minObservedNeck, frame.bridgeNeckHeight!);
      // Guaranteed unbroken minimum neck thickness >= 11px before 4.5px Gaussian blur
      expect(frame.bridgeNeckHeight!).toBeGreaterThanOrEqual(11);
    }
    // Clearly pinched inward compared to 38px pill height
    expect(minObservedNeck).toBeLessThan(PILL_H * 0.45);

    // Settles cleanly on History
    const settled = computeLiquidFrame(anim, 2800, PILL_H, PAD, PAD_Y);
    expect(settled.done).toBe(true);
    expect(settled.leadPill.x).toBeCloseTo(PAD + TABS.history!.x, 2);
    expect(settled.leadPill.width).toBeCloseTo(TABS.history!.width, 2);
  });

  it('mid-flight rapid redirection continues smoothly from live coordinates without snapping', () => {
    const start = createRestingLiquidState(TABS.request!);
    const goingRight = redirectLiquidAnimation(start, TABS.history!, 0);

    // At t = 220ms mid-flight, user reverses and clicks Analysis
    const beforeRedirect = computeLiquidFrame(goingRight, 220, PILL_H, PAD, PAD_Y);
    const redirected = redirectLiquidAnimation(goingRight, TABS.analysis!, 220);
    const atRedirect = computeLiquidFrame(redirected, 220, PILL_H, PAD, PAD_Y);

    // Live lobe coordinates at the exact instant of redirection remain 100% continuous (0.00px jump)
    const beforeXs = [beforeRedirect.leadPill.x, beforeRedirect.trailPill.x].sort(
      (a, b) => a - b
    );
    const afterXs = [atRedirect.leadPill.x, atRedirect.trailPill.x].sort(
      (a, b) => a - b
    );
    expect(afterXs[0]!).toBeCloseTo(beforeXs[0]!, 2);
    expect(afterXs[1]!).toBeCloseTo(beforeXs[1]!, 2);
    expect(atRedirect.bridgePath).toBe(beforeRedirect.bridgePath);

    // Finishes cleanly on Analysis
    const settled = computeLiquidFrame(redirected, 1000, PILL_H, PAD, PAD_Y);
    expect(settled.done).toBe(true);
    expect(settled.leadPill.x).toBeCloseTo(PAD + TABS.analysis!.x, 2);
    expect(settled.trailPill.x).toBeCloseTo(PAD + TABS.analysis!.x, 2);
  });

  it('computeBridgePath produces symmetric closed cubic Bézier contours', () => {
    const bridge = computeBridgePath(
      { x: 20, y: 18, width: 70, height: 38, rx: 19 },
      { x: 220, y: 18, width: 74, height: 38, rx: 19 }
    );
    expect(bridge.d.startsWith('M ')).toBe(true);
    expect(bridge.d.endsWith('Z')).toBe(true);
    // 4 cubic Bézier segments: upper-left, upper-right, lower-right, lower-left
    expect(bridge.d.match(/C /g)?.length).toBe(4);
    expect(bridge.neckHeight).toBeGreaterThanOrEqual(11);
    expect(bridge.neckHeight).toBeLessThan(20);
  });
});
