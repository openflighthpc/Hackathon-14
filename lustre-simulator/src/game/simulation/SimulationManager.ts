import { Bookshelf } from './Bookshelf';
import { Librarian } from './Librarian';
import { Visitor } from './Visitor';
import type { SimulationConfig, SimulationStats, SimulationStatus } from './types';

export class SimulationManager {
  readonly visitors: Visitor[] = [];
  readonly librarians: Librarian[];
  readonly shelves: Bookshelf[];
  status: SimulationStatus = 'idle'; elapsed = 0;
  private spawnClock = 0; private spawned = 0; private retrieved = 0; private served = 0; private totalWait = 0;

  constructor(public config: SimulationConfig) {
    const count = config.mode === 'lustre' ? config.librarians : 0;
    this.librarians = Array.from({ length: count }, (_, id) => new Librarian(id, { x: 170 + id * 80, y: 210 }));
    const shelfCount = config.mode === 'lustre' ? config.shelves : 1;
    this.shelves = Array.from({ length: shelfCount }, (_, id) => {
      const columns = Math.min(4, shelfCount);
      const column = id % columns; const row = Math.floor(id / columns);
      const spacing = shelfCount <= 2 ? 176 : 130;
      const start = shelfCount <= 2 ? 710 : 596;
      return new Bookshelf(id, { x: start + column * spacing, y: shelfCount <= 4 ? 225 : 175 + row * 190 });
    });
    if (config.mode === 'conventional') this.shelves[0].position = { x: 720, y: 230 };
  }

  start(): void { this.status = 'running'; this.spawn(); }
  pause(): void { if (this.status === 'running') this.status = 'paused'; }
  resume(): void { if (this.status === 'paused') this.status = 'running'; }

  tick(dt: number): void {
    if (this.status !== 'running') return;
    const step = Math.min(dt, 0.08);
    this.elapsed += step; this.spawnClock += step;
    while (this.spawned < this.config.visitors && this.spawnClock >= 0.18) { this.spawnClock -= 0.18; this.spawn(); }

    for (const visitor of this.visitors) {
      if (visitor.state === 'queueingMetadata' || visitor.state === 'queueingShelf') visitor.waitSeconds += step;
      visitor.move(step);
      if (visitor.state === 'entering' && !visitor.travelling) this.arrive(visitor);
      if (visitor.state === 'walkingToShelf' && !visitor.travelling) this.joinShelf(visitor);
      if (visitor.state === 'leaving' && !visitor.travelling) {
        visitor.state = 'served'; this.served++; this.totalWait += visitor.waitSeconds;
      }
    }

    for (const librarian of this.librarians) {
      if (!librarian.active) {
        const next = librarian.queue.dequeue();
        if (next) { librarian.active = next; next.state = 'requestingMetadata'; next.serviceRemaining = 0.6;
          next.setPath([{ x: librarian.position.x, y: librarian.position.y + 58 }]); }
      }
      const active = librarian.active;
      if (active && !active.travelling) {
        active.serviceRemaining -= step;
        if (active.serviceRemaining <= 0) {
          librarian.active = null; active.shelfId = active.id % this.shelves.length;
          const shelf = this.shelves[active.shelfId]; active.state = 'walkingToShelf';
          active.setPath([{ x: 480, y: 320 }, { x: shelf.position.x, y: 320 }, { x: shelf.position.x, y: shelf.position.y + 62 }]);
        }
      }
    }

    for (const shelf of this.shelves) {
      if (!shelf.active) {
        const next = shelf.queue.dequeue();
        if (next) { shelf.active = next; next.state = 'retrieving'; next.serviceRemaining = 2.4;
          next.setPath([{ x: shelf.position.x, y: shelf.position.y + 52 }]); }
      }
      const active = shelf.active;
      if (active && !active.travelling) {
        active.serviceRemaining -= step;
        if (active.serviceRemaining <= 0) {
          this.retrieved++;
          shelf.active = null; active.state = 'leaving';
          active.setPath([{ x: shelf.position.x, y: 530 }, { x: 1066, y: 530 }]);
        }
      }
    }
    this.updateQueueTargets();
    if (this.served === this.config.visitors) this.status = 'completed';
  }

  private spawn(): void {
    const visitor = new Visitor(this.spawned++); this.visitors.push(visitor);
    visitor.setPath([{ x: 104 + (visitor.id % 5) * 5, y: 530 }, { x: 104 + (visitor.id % 5) * 5, y: 345 }]);
  }
  private arrive(visitor: Visitor): void {
    if (this.config.mode === 'conventional') { visitor.shelfId = 0; this.joinShelf(visitor); return; }
    const librarian = [...this.librarians].sort((a, b) => a.load - b.load)[0];
    visitor.librarianId = librarian.id; visitor.state = 'queueingMetadata'; librarian.queue.enqueue(visitor);
  }
  private joinShelf(visitor: Visitor): void {
    visitor.state = 'queueingShelf'; this.shelves[visitor.shelfId].queue.enqueue(visitor);
  }
  private updateQueueTargets(): void {
    for (const librarian of this.librarians) librarian.queue.values().forEach((visitor, index) => {
      const x = librarian.position.x - 22 - Math.floor(index / 10) * 17;
      const y = librarian.position.y + 84 + (index % 10) * 19;
      if (!visitor.destination || Math.hypot(visitor.destination.x - x, visitor.destination.y - y) > 2) visitor.setPath([{ x, y }]);
    });
    for (const shelf of this.shelves) shelf.queue.values().forEach((visitor, index) => {
      const x = shelf.position.x + 48 + Math.floor(index / 9) * 18;
      const y = shelf.position.y + 65 + (index % 9) * 18;
      if (!visitor.destination || Math.hypot(visitor.destination.x - x, visitor.destination.y - y) > 2) visitor.setPath([{ x, y }]);
    });
  }
  getStats(): SimulationStats {
    return {
      total: this.config.visitors, arrived: this.spawned,
      waiting: this.visitors.filter(v => v.state === 'queueingMetadata' || v.state === 'queueingShelf').length,
      retrieving: this.visitors.filter(v => v.state === 'retrieving' && !v.travelling).length,
      served: this.served, averageWait: this.served ? this.totalWait / this.served : 0,
      rate: this.elapsed ? this.retrieved / this.elapsed : 0, elapsed: this.elapsed,
      metadataQueue: this.librarians.reduce((sum, l) => sum + l.queue.length, 0),
      shelfQueues: this.shelves.map(s => s.queue.length),
    };
  }
}
