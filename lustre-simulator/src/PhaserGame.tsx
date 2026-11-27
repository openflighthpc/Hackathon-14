import { useEffect, useRef } from 'react';
import StartGame from './game/main';

export function PhaserGame() {
  const game = useRef<Phaser.Game | null>(null);
  useEffect(() => {
    game.current = StartGame('library-game');
    return () => { game.current?.destroy(true); game.current = null; };
  }, []);
  return <div id="library-game" className="h-full w-full" aria-label="Interactive library simulation" />;
}
