/** Puts something back, now or in a promise. The answer `false`: there was nothing left to put back. */
export type UndoStep = () => void | false | Promise<void | false>;

export interface Undo {
  /** A step is a function that puts things back. The app decides what is one step. */
  push(step: UndoStep): void;
  /**
   * Runs the newest step and answers true, or false when there is none. A step that answers false doesn't count: the
   * one before it runs then. A step that fails rejects, and is
   * gone: the app reloads the board then, so running it again later would undo from the wrong state.
   */
  undo(): Promise<boolean>;
  size(): number;
  clear(): void;
}

export function createUndo(limit: number): Undo {
  if (!(limit >= 0)) throw new RangeError(`undoLimit ${limit} must be 0 or more`);
  const steps: UndoStep[] = [];
  return {
    push(step) {
      steps.push(step);
      if (steps.length > limit) steps.shift();
    },
    async undo() {
      for (let step = steps.pop(); step; step = steps.pop()) if ((await step()) !== false) return true;
      return false;
    },
    size: () => steps.length,
    clear: () => void (steps.length = 0),
  };
}
