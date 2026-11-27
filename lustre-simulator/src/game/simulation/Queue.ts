export class Queue<T> {
  private items: T[] = [];
  get length(): number { return this.items.length; }
  enqueue(item: T): void { this.items.push(item); }
  dequeue(): T | undefined { return this.items.shift(); }
  values(): readonly T[] { return this.items; }
}
