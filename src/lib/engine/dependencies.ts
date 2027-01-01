import type {
  Decision,
  Dependency,
  EngineResult,
  Item,
  ProjectState,
  ReviewFlag,
  StateChange,
} from "@/lib/contracts";
import { validateProjectState } from "./integrity";
import { fail, ok } from "./shared";

/**
 * Detects cycles in the dependency graph using bounded 3-color DFS.
 */
export function hasDependencyCycle(
  dependencies: readonly Dependency[]
): boolean {
  const adjacency = new Map<string, string[]>();
  for (const dep of dependencies) {
    const targets = dep.effects.map((effect) => effect.targetId);
    const existing = adjacency.get(dep.triggerDecisionId);
    if (existing) {
      existing.push(...targets);
    } else {
      adjacency.set(dep.triggerDecisionId, targets);
    }
  }

  const visited = new Set<string>();
  const onStack = new Set<string>();

  const dfs = (nodeId: string): boolean => {
    if (onStack.has(nodeId)) return true;
    if (visited.has(nodeId)) return false;
    onStack.add(nodeId);
    for (const next of adjacency.get(nodeId) ?? []) {
      if (dfs(next)) return true;
    }
    onStack.delete(nodeId);
    visited.add(nodeId);
    return false;
  };

  for (const nodeId of adjacency.keys()) {
    if (dfs(nodeId)) return true;
  }
  return false;
}

/**
 * Evaluates a dependency condition against canonical option IDs.
 * Unanswered or unresolved trigger decisions never satisfy `equals` OR
 * `not-equals` conditions.
 */
export function isConditionSatisfied(
  dependency: Dependency,
  decisions: readonly Decision[]
): boolean {
  const trigger = decisions.find((d) => d.id === dependency.triggerDecisionId);
  if (!trigger || trigger.status !== "resolved" || trigger.answer === null) {
    return false;
  }
  if (trigger.answer.optionId === null) {
    return false;
  }
  const matches = trigger.answer.optionId === dependency.condition.optionId;
  return dependency.condition.operator === "equals" ? matches : !matches;
}

function validateDependencyGraph(
  state: ProjectState
): EngineResult<true> {
  const decisionMap = new Map(state.decisions.map((d) => [d.id, d]));
  const itemIds = new Set(state.items.map((i) => i.id));

  for (const dep of state.dependencies) {
    const trigger = decisionMap.get(dep.triggerDecisionId);
    if (!trigger) {
      return fail(
        "INVALID_REFERENCE",
        `Dependency "${dep.id}" references unknown trigger decision "${dep.triggerDecisionId}".`
      );
    }
    if (!trigger.options.some((opt) => opt.id === dep.condition.optionId)) {
      return fail(
        "INVALID_REFERENCE",
        `Dependency "${dep.id}" references unknown option "${dep.condition.optionId}".`
      );
    }
    for (const effect of dep.effects) {
      const exists =
        effect.targetType === "item"
          ? itemIds.has(effect.targetId)
          : decisionMap.has(effect.targetId);
      if (!exists) {
        return fail(
          "INVALID_REFERENCE",
          `Dependency "${dep.id}" effect references unknown ${effect.targetType} "${effect.targetId}".`
        );
      }
    }
  }

  if (hasDependencyCycle(state.dependencies)) {
    return fail(
      "DEPENDENCY_CYCLE",
      "Dependency graph contains a cycle and cannot be evaluated safely."
    );
  }

  return ok(true);
}

/**
 * Propagates conditional dependency rules deterministically with bounded
 * fixed-point iteration.
 *
 * Rules:
 * - Any target referenced by an `activate` effect starts off until activated.
 * - Conflicting effects resolve conservatively: `deactivate` wins over `activate`.
 * - Superseded items are never reactivated.
 * - Activating an item never promotes its `commitment` to `confirmed`.
 * - When `previousState` is supplied, newly satisfied `reopen` rules reset
 *   targeted resolved decisions to `open` (`answer: null`) and re-settle.
 * - Returns traceable `StateChange` records for every dependency-driven change.
 */
export function propagateDependenciesInternal(
  state: ProjectState,
  previousState?: ProjectState
): EngineResult<{
  state: ProjectState;
  changes: StateChange[];
  warnings: string[];
  conflictFlags: ReviewFlag[];
}> {
  const graphCheck = validateDependencyGraph(state);
  if (!graphCheck.ok) return graphCheck;

  const warnings: string[] = [];
  const conflictFlags: ReviewFlag[] = [];
  const pushConflictFlag = (
    itemId: string | null,
    decisionId: string | null,
    reason: string
  ) => {
    const exists =
      state.reviewFlags.some(
        (f) => f.status === "open" && f.itemId === itemId && f.reason === reason
      ) ||
      conflictFlags.some((f) => f.itemId === itemId && f.reason === reason);
    if (!exists) {
      conflictFlags.push({
        id: `flag_dep_${itemId ?? decisionId ?? "graph"}_${conflictFlags.length + 1}`,
        itemId,
        decisionId,
        reason,
        status: "open",
        kind: "conflict",
      });
    }
  };
  const allEffects = state.dependencies.flatMap((d) => d.effects);
  const governedTargets = new Set(
    allEffects
      .filter((e) => e.action === "activate" || e.action === "deactivate")
      .map((e) => e.targetId)
  );
  const startsOff = new Set(
    allEffects.filter((e) => e.action === "activate").map((e) => e.targetId)
  );

  let decisions: Decision[] = state.decisions.map((d) => ({ ...d }));
  let offTargets = new Set<string>();
  const maxPasses = state.decisions.length + 2;

  const settle = () => {
    for (let pass = 0; pass < maxPasses; pass++) {
      const firedEffects = state.dependencies
        .filter((d) => isConditionSatisfied(d, decisions))
        .flatMap((d) => d.effects);

      const activated = new Set(
        firedEffects.filter((e) => e.action === "activate").map((e) => e.targetId)
      );
      const deactivated = new Set(
        firedEffects.filter((e) => e.action === "deactivate").map((e) => e.targetId)
      );

      for (const targetId of activated) {
        if (deactivated.has(targetId)) {
          warnings.push(
            `Conflicting dependency effects on "${targetId}": deactivate took precedence over activate.`
          );
        }
      }

      const nextOff = new Set<string>();
      for (const targetId of startsOff) {
        if (!activated.has(targetId)) {
          nextOff.add(targetId);
        }
      }
      for (const targetId of deactivated) {
        nextOff.add(targetId);
      }
      offTargets = nextOff;

      let moved = false;
      decisions = decisions.map((decision) => {
        if (!governedTargets.has(decision.id)) return decision;
        // Never reactivate a manually deactivated decision.
        if (
          decision.status === "deactivated" &&
          decision.deactivationOrigin === "manual"
        ) {
          return decision;
        }
        const shouldBeOff = offTargets.has(decision.id);
        const nextStatus: Decision["status"] = shouldBeOff
          ? "deactivated"
          : decision.status === "deactivated"
            ? decision.deactivationOrigin === "dependency" ||
              !state.dependencies.some(
                (d) =>
                  !isConditionSatisfied(d, decisions) &&
                  d.effects.some((e) => e.targetId === decision.id && e.action === "activate")
              )
              ? decision.answer !== null
                ? "resolved"
                : "open"
              : decision.status
            : decision.status;
        const nextOrigin =
          nextStatus === "deactivated"
            ? decision.deactivationOrigin ?? "dependency"
            : undefined;
        if (
          nextStatus === decision.status &&
          nextOrigin === decision.deactivationOrigin
        ) {
          return decision;
        }
        moved = true;
        if (nextOrigin === undefined) {
          const rest = { ...decision, status: nextStatus };
          delete rest.deactivationOrigin;
          return rest;
        }
        return { ...decision, status: nextStatus, deactivationOrigin: nextOrigin };
      });

      if (!moved) break;
    }
  };

  settle();

  if (previousState) {
    const newlySatisfied = state.dependencies.filter(
      (dep) =>
        isConditionSatisfied(dep, decisions) &&
        !isConditionSatisfied(dep, previousState.decisions)
    );
    const toReopen = new Set(
      newlySatisfied
        .flatMap((d) => d.effects)
        .filter((e) => e.action === "reopen")
        .map((e) => e.targetId)
    );

    if (toReopen.size > 0) {
      decisions = decisions.map((decision) => {
        if (toReopen.has(decision.id) && decision.status === "resolved") {
          return { ...decision, status: "open" as const, answer: null };
        }
        return decision;
      });
      // Re-settle because reopened decisions stop triggering downstream rules.
      settle();
    }
  }

  // Track trigger decisions that transitioned from resolved -> open in this transaction.
  const reopenedTriggerIds = new Set<string>();
  if (previousState) {
    for (const prevDec of previousState.decisions) {
      const currDec = decisions.find((d) => d.id === prevDec.id);
      if (prevDec.status === "resolved" && currDec && currDec.status === "open") {
        reopenedTriggerIds.add(prevDec.id);
      }
    }
  }

  const items: Item[] = state.items.map((item) => {
    if (!governedTargets.has(item.id)) return item;
    if (item.lifecycle === "superseded") {
      const blockingDep = state.dependencies.find(
        (dep) =>
          isConditionSatisfied(dep, decisions) &&
          dep.effects.some(
            (e) => e.targetType === "item" && e.targetId === item.id && e.action === "activate"
          )
      );
      if (blockingDep) {
        const msg = `Superseded item "${item.title}" cannot be reactivated automatically by a dependency rule.`;
        warnings.push(msg);
        pushConflictFlag(item.id, blockingDep.triggerDecisionId, msg);
      }
      return item;
    }
    // Never reactivate a manually deactivated item even when governed by a rule,
    // and surface a persistent conflict flag when a satisfied decision expects it active.
    if (item.lifecycle === "inactive" && item.deactivationOrigin === "manual") {
      const blockingDep = state.dependencies.find(
        (dep) =>
          isConditionSatisfied(dep, decisions) &&
          dep.effects.some(
            (e) => e.targetType === "item" && e.targetId === item.id && e.action === "activate"
          )
      );
      if (blockingDep) {
        const trigger = decisions.find((d) => d.id === blockingDep.triggerDecisionId);
        const msg = `Manual deactivation on "${item.title}" blocks activation required by decision "${trigger?.title ?? blockingDep.triggerDecisionId}". Reactivate manually to restore it.`;
        warnings.push(msg);
        pushConflictFlag(item.id, blockingDep.triggerDecisionId, msg);
      }
      return item;
    }
    const shouldBeOff = offTargets.has(item.id);
    // Preserve independently client-confirmed active items when an upstream
    // trigger decision reopens, persisting a conflict gate for review instead
    // of silently deactivating agreed scope.
    if (
      shouldBeOff &&
      item.lifecycle === "active" &&
      item.provenance === "client-quoted" &&
      item.commitment === "confirmed" &&
      item.reviewStatus === "reviewed" &&
      reopenedTriggerIds.size > 0
    ) {
      const triggerDep = state.dependencies.find(
        (dep) =>
          reopenedTriggerIds.has(dep.triggerDecisionId) &&
          dep.effects.some(
            (e) => e.targetType === "item" && e.targetId === item.id && e.action === "activate"
          )
      );
      if (triggerDep) {
        const trigger = decisions.find((d) => d.id === triggerDep.triggerDecisionId);
        const msg = `Upstream decision "${trigger?.title ?? triggerDep.triggerDecisionId}" reopened; independently confirmed item "${item.title}" was kept active for review.`;
        warnings.push(msg);
        pushConflictFlag(item.id, triggerDep.triggerDecisionId, msg);
        return item;
      }
    }
    const nextLifecycle: Item["lifecycle"] = shouldBeOff ? "inactive" : "active";
    const nextOrigin =
      nextLifecycle === "inactive"
        ? item.deactivationOrigin ?? "dependency"
        : undefined;
    if (
      nextLifecycle === item.lifecycle &&
      nextOrigin === item.deactivationOrigin
    ) {
      return item;
    }
    if (nextLifecycle === "inactive" && item.lifecycle === "active") {
      warnings.push(
        `Upstream decision change deactivated dependent item "${item.title}". Review scope if it was confirmed independently.`
      );
    }
    if (nextOrigin === undefined) {
      const rest = { ...item, lifecycle: nextLifecycle };
      delete rest.deactivationOrigin;
      return rest;
    }
    return { ...item, lifecycle: nextLifecycle, deactivationOrigin: nextOrigin };
  });

  // Collect traceable dependency-driven StateChange records.
  const changes: StateChange[] = [];
  for (let i = 0; i < state.items.length; i++) {
    const before = state.items[i]!;
    const after = items[i]!;
    if (
      before.lifecycle !== after.lifecycle ||
      before.deactivationOrigin !== after.deactivationOrigin
    ) {
      changes.push({
        type: "update_item",
        itemId: before.id,
        previous: {
          lifecycle: before.lifecycle,
          ...(before.deactivationOrigin !== undefined
            ? { deactivationOrigin: before.deactivationOrigin }
            : {}),
        },
        next: {
          lifecycle: after.lifecycle,
          ...(after.deactivationOrigin !== undefined
            ? { deactivationOrigin: after.deactivationOrigin }
            : {}),
        },
      });
    }
  }

  for (let i = 0; i < state.decisions.length; i++) {
    const before = state.decisions[i]!;
    const after = decisions[i]!;
    if (
      before.status !== after.status ||
      before.answer !== after.answer ||
      before.deactivationOrigin !== after.deactivationOrigin
    ) {
      if (after.status === "deactivated" && before.status !== "deactivated") {
        warnings.push(
          `Upstream decision change deactivated dependent question "${before.title}".`
        );
      }
      if (after.status === "open" && before.status === "resolved") {
        changes.push({
          type: "reopen_decision",
          decisionId: before.id,
          previousStatus: before.status,
          previousAnswer: before.answer,
          nextStatus: "open",
        });
      } else {
        changes.push({
          type: "update_decision",
          decisionId: before.id,
          previous: {
            status: before.status,
            ...(before.deactivationOrigin !== undefined
              ? { deactivationOrigin: before.deactivationOrigin }
              : {}),
          },
          next: {
            status: after.status,
            ...(after.deactivationOrigin !== undefined
              ? { deactivationOrigin: after.deactivationOrigin }
              : {}),
          },
        });
      }
    }
  }

  return ok({
    state: { ...state, items, decisions },
    changes,
    warnings: [...new Set(warnings)],
    conflictFlags,
  });
}

/**
 * Public DecisionGraph propagation API.
 * Validates the input state, evaluates dependencies non-mutatingly, and
 * returns the updated validated state.
 */
export function propagateDependencies(
  project: ProjectState
): EngineResult<ProjectState> {
  const validated = validateProjectState(project);
  if (!validated.ok) return validated;

  const propagated = propagateDependenciesInternal(validated.value);
  if (!propagated.ok) return propagated;

  return ok(propagated.value.state, [
    ...validated.warnings,
    ...propagated.value.warnings,
  ]);
}
