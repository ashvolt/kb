import { WORK_ITEM_STATES } from "@kbx/spec";
import type { ItemType, WorkState } from "./types.js";

export type StateMap = Partial<Record<WorkState, string>>;

export interface StateConfig {
  /** kbx state → tracker state name, for every type. */
  statusMap?: StateMap;
  /** Per-type overrides (workflows often differ per issue type). */
  typeStatusMap?: Partial<Record<ItemType, StateMap>>;
}

/**
 * Translate kbx states to tracker state names and back. Several kbx states may share one tracker state
 * (backlog and todo → "New"); going back picks the first kbx state in workflow order.
 */
export function stateMapper(defaults: { all: StateMap; byType?: Partial<Record<ItemType, StateMap>> }, cfg: StateConfig) {
  const map = (type: ItemType): StateMap => ({ ...defaults.all, ...defaults.byType?.[type], ...cfg.statusMap, ...cfg.typeStatusMap?.[type] });
  return {
    toNative: (type: ItemType, state: WorkState): string | undefined => map(type)[state],
    fromNative: (type: ItemType, native: string): WorkState | undefined => {
      const m = map(type);
      return WORK_ITEM_STATES.find((s) => m[s]?.toLowerCase() === native.toLowerCase());
    },
  };
}
