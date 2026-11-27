import type { Point } from './types';
export type VisitorState = 'entering' | 'queueingMetadata' | 'requestingMetadata' | 'walkingToShelf' | 'queueingShelf' | 'retrieving' | 'leaving' | 'served';
export class Visitor {
  x = 72; y = 540; state: VisitorState = 'entering'; librarianId = 0; shelfId = 0;
  waitSeconds = 0; serviceRemaining = 0;
  private path: Point[] = [];
  constructor(public readonly id: number) { this.y += (id % 3) * 3; }
  setPath(points: Point[]): void { this.path = [...points]; }
  get destination(): Point | undefined { return this.path[0]; }
  get travelling(): boolean { return this.path.length > 0; }
  move(dt: number): void {
    let distance = dt * 112;
    while (this.path.length && distance > 0) {
      const target = this.path[0]; const dx = target.x - this.x; const dy = target.y - this.y;
      const length = Math.hypot(dx, dy);
      if (length <= distance) { this.x = target.x; this.y = target.y; distance -= length; this.path.shift(); }
      else { this.x += dx / length * distance; this.y += dy / length * distance; distance = 0; }
    }
  }
}
