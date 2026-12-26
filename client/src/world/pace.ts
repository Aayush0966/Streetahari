/**
 * Screens that refresh 120 to 240 times a second ask for as many pictures. A laptop that tries
 * runs hot, slows itself down and then stutters. This draws every second or third time instead,
 * evenly, at 60 to 90 pictures a second; an ordinary screen gets every one of its 60.
 */
export class Pace {
  private last = -Infinity;
  private before = -1;
  private readonly gaps: number[] = [];
  /** Milliseconds between two refreshes of the screen. */
  private refresh = 1000 / 60;

  /** Whether to draw for the refresh at `now` (ms). */
  due(now: number): boolean {
    const gap = now - this.before;
    this.before = now;
    if (gap > 1 && gap < 100) {
      this.gaps.push(gap);
      if (this.gaps.length === 30) {
        // Refreshes missed under load make some gaps longer, never shorter.
        // While the city is built nearly all of them can be long: that is no slow screen, and
        // taken for one it would cost every other picture as soon as the building is done.
        this.refresh = Math.min(1000 / 60, this.gaps.sort((a, b) => a - b)[8]!);
        this.gaps.length = 0;
      }
    }
    const every = Math.max(1, Math.floor(1000 / this.refresh / 58));
    if (now - this.last < (every - 0.5) * this.refresh) return false;
    this.last = now;
    return true;
  }
}
