export type SimulationMode = 'lustre' | 'conventional';
export type SimulationStatus = 'idle' | 'running' | 'paused' | 'completed';
export interface SimulationConfig {
  mode: SimulationMode;
  visitors: number;
  librarians: number;
  shelves: number;
  speed: 1 | 2 | 4;
}
export const DEFAULT_CONFIG: SimulationConfig = { mode: 'lustre', visitors: 36, librarians: 1, shelves: 2, speed: 1 };
export interface Point { x: number; y: number }
export interface SimulationStats {
  total: number; arrived: number; waiting: number; retrieving: number; served: number;
  averageWait: number; rate: number; elapsed: number; metadataQueue: number; shelfQueues: number[];
}
export type ComponentKind = 'visitor' | 'librarian' | 'catalogue' | 'bookshelf' | 'book' | 'administration' | 'pathway';
export interface Selection { kind: ComponentKind; title: string; lustre: string; description: string }
