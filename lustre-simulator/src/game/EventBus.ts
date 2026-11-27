import type { SimulationConfig, SimulationStats, SimulationStatus, Selection } from './simulation/types';

type Events = {
  settings: SimulationConfig;
  command: 'start' | 'pause' | 'resume' | 'reset';
  stats: SimulationStats;
  status: SimulationStatus;
  selection: Selection;
};

class TypedEventBus {
  private listeners = new Map<keyof Events, Set<(payload: never) => void>>();
  on<K extends keyof Events>(event: K, callback: (payload: Events[K]) => void): () => void {
    const group = this.listeners.get(event) ?? new Set();
    group.add(callback as (payload: never) => void);
    this.listeners.set(event, group);
    return () => group.delete(callback as (payload: never) => void);
  }
  emit<K extends keyof Events>(event: K, payload: Events[K]): void {
    this.listeners.get(event)?.forEach(callback => callback(payload as never));
  }
}

export const EventBus = new TypedEventBus();
