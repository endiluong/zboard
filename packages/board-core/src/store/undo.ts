export type UndoStep = () => void | Promise<void>;

export interface Undo {
  /** A step is a function that puts things back. The app decides what is one step. The answer takes it off again, for a change that is gone by itself. */
  push(step: UndoStep): () => void;
  /**
   * Runs the newest step and answers true, or false when there is none. A step that fails rejects, and is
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
      return () => {
        const at = steps.lastIndexOf(step);
        if (at >= 0) steps.splice(at, 1);
      };
    },
    async undo() {
      const step = steps.pop();
      if (!step) return false;
      await step();
      return true;
    },
    size: () => steps.length,
    clear: () => void (steps.length = 0),
  };
}
