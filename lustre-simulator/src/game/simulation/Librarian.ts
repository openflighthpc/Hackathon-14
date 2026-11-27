import { Queue } from './Queue';
import { Visitor } from './Visitor';
import type { Point } from './types';
export class Librarian {
  readonly queue = new Queue<Visitor>(); active: Visitor | null = null;
  constructor(public id: number, public position: Point) {}
  get load(): number { return this.queue.length + (this.active ? 1 : 0); }
}
