import type { Dir } from "./maze/maze";

export type Action = "up" | "down" | "left" | "right" | "sonar" | "ink" | "confirm" | "back" | "pause" | "mute";

const DIR_KEYS: Record<string, Dir> = {
  ArrowUp: "up",
  ArrowDown: "down",
  ArrowLeft: "left",
  ArrowRight: "right",
  KeyW: "up",
  KeyS: "down",
  KeyA: "left",
  KeyD: "right",
};

export class Input {
  private down = new Set<string>();
  private dirOrder: Dir[] = [];
  private queue: Action[] = [];

  constructor(target: Window = window) {
    target.addEventListener("keydown", (e) => this.onDown(e));
    target.addEventListener("keyup", (e) => this.onUp(e));
    // Release everything if focus is lost so keys don't stick.
    target.addEventListener("blur", () => {
      this.down.clear();
      this.dirOrder = [];
    });
  }

  private onDown(e: KeyboardEvent) {
    const code = e.code;
    if (code in DIR_KEYS || ["Space", "Enter", "Escape", "KeyP", "KeyM", "ShiftLeft", "ShiftRight"].includes(code)) {
      e.preventDefault();
    }
    if (e.repeat) return;
    this.down.add(code);

    const dir = DIR_KEYS[code];
    if (dir) {
      this.dirOrder = this.dirOrder.filter((d) => d !== dir);
      this.dirOrder.push(dir);
      this.queue.push(dir as Action);
    }
    switch (code) {
      case "Space":
        this.queue.push("sonar");
        this.queue.push("confirm");
        break;
      case "Enter":
        this.queue.push("confirm");
        break;
      case "ShiftLeft":
      case "ShiftRight":
        this.queue.push("ink");
        break;
      case "Escape":
        this.queue.push("back");
        this.queue.push("pause");
        break;
      case "KeyP":
        this.queue.push("pause");
        break;
      case "KeyM":
        this.queue.push("mute");
        break;
    }
  }

  private onUp(e: KeyboardEvent) {
    this.down.delete(e.code);
  }

  private dirHeld(dir: Dir): boolean {
    for (const [code, d] of Object.entries(DIR_KEYS)) if (d === dir && this.down.has(code)) return true;
    return false;
  }

  /** The most recently pressed movement direction still held, else "none". */
  desiredDir(): Dir {
    for (let i = this.dirOrder.length - 1; i >= 0; i--) {
      if (this.dirHeld(this.dirOrder[i])) return this.dirOrder[i];
    }
    return "none";
  }

  /** Drain and return the edge-triggered actions since the last call. */
  drain(): Action[] {
    const q = this.queue;
    this.queue = [];
    return q;
  }
}
