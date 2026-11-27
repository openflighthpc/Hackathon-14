import { Queue } from './Queue';
import { Visitor } from './Visitor';
import type { Point } from './types';
export class Bookshelf {
  readonly queue = new Queue<Visitor>(); active: Visitor | null = null;
  constructor(public id: number, public position: Point) {}
}
