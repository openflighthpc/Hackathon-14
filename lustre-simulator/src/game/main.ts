import * as Phaser from 'phaser';
import { LibraryScene } from './scenes/LibraryScene';

export default function StartGame(parent: string): Phaser.Game {
  return new Phaser.Game({
    type: Phaser.AUTO,
    parent,
    width: 1100,
    height: 610,
    backgroundColor: '#e7c997',
    pixelArt: true,
    roundPixels: true,
    input: { mouse: { preventDefaultWheel: false } },
    scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH, width: 1100, height: 610 },
    scene: [LibraryScene],
  });
}
