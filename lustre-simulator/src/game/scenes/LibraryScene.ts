import * as Phaser from 'phaser';
import { EventBus } from '../EventBus';
import { SimulationManager } from '../simulation/SimulationManager';
import { DEFAULT_CONFIG } from '../simulation/types';
import type { SimulationConfig, Selection } from '../simulation/types';
import type { Visitor } from '../simulation/Visitor';

const C = { ink: 0x2f312c, darkWood: 0x70472f, wood: 0x9d633d, woodLight: 0xc18551,
  floor: 0xe7c997, plank: 0xd9b781, cream: 0xffedc6, teal: 0x2d7775, gold: 0xdca943 };

export class LibraryScene extends Phaser.Scene {
  private manager = new SimulationManager(DEFAULT_CONFIG);
  private people = new Map<number, Phaser.GameObjects.Container>();
  private unsubscribe: (() => void)[] = [];
  private statClock = 0;
  private lookupLines?: Phaser.GameObjects.Graphics;

  constructor() { super('LibraryScene'); }

  create(): void {
    this.drawWorld();
    this.unsubscribe = [
      EventBus.on('settings', (config) => this.setConfig(config)),
      EventBus.on('command', (command) => {
        if (command === 'start') { this.manager = new SimulationManager(this.manager.config); this.people.clear(); this.drawWorld(); this.manager.start(); }
        if (command === 'pause') this.manager.pause();
        if (command === 'resume') this.manager.resume();
        if (command === 'reset') { this.manager = new SimulationManager(this.manager.config); this.people.clear(); this.drawWorld(); }
        this.publish();
      }),
    ];
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => this.unsubscribe.forEach(off => off()));
    this.publish();
  }

  update(_time: number, delta: number): void {
    const before = this.manager.status;
    this.manager.tick(delta / 1000 * this.manager.config.speed);
    this.renderPeople();
    this.renderLookups();
    this.statClock += delta;
    if (this.statClock > 160 || before !== this.manager.status) { this.statClock = 0; this.publish(); }
  }

  private setConfig(config: SimulationConfig): void {
    const current = this.manager.config;
    if (current.mode === config.mode && current.visitors === config.visitors && current.librarians === config.librarians && current.shelves === config.shelves) {
      this.manager.config = config;
      this.publish();
      return;
    }
    this.manager = new SimulationManager(config); this.people.clear(); this.drawWorld(); this.publish();
  }
  private publish(): void {
    EventBus.emit('stats', this.manager.getStats());
    EventBus.emit('status', this.manager.status);
  }

  private drawWorld(): void {
    this.children.removeAll(true);
    this.people.clear();
    const g = this.add.graphics();
    g.fillStyle(C.floor).fillRect(0, 0, 1100, 610);
    for (let y = 84; y < 610; y += 26) {
      g.lineStyle(2, C.plank, 0.35).lineBetween(0, y, 1100, y);
      for (let x = (Math.floor(y / 26) % 2) * 64; x < 1100; x += 128)
        g.lineStyle(2, C.plank, 0.3).lineBetween(x, y, x, y + 26);
    }
    g.fillStyle(0x3d4944).fillRect(0, 0, 1100, 75);
    g.fillStyle(0x61726b).fillRect(0, 75, 1100, 8);
    g.fillStyle(0x7d9e92).fillRect(0, 82, 1100, 3);
    this.label(28, 20, 'THE LIBRARY FLOOR', 24, '#fff0cb', true);
    this.label(30, 51, 'WATCH REQUESTS TRAVEL THROUGH THE NETWORK', 11, '#b7d5c8', true);
    // The lighter paths stay visible beneath moving visitors.
    g.fillStyle(0xf6dfb2, 0.78).fillRect(44, 512, 1020, 47);
    g.fillStyle(0xf6dfb2, 0.58).fillRect(95, 304, 965, 48);
    g.fillStyle(0xf6dfb2, 0.55).fillRect(95, 304, 50, 240);
    g.lineStyle(2, 0xc9a773, 0.65);
    for (let x = 48; x < 1060; x += 28) g.lineBetween(x, 536, x + 13, 536);
    for (let x = 145; x < 1050; x += 28) g.lineBetween(x, 328, x + 13, 328);
    this.label(45, 569, 'ENTRANCE', 12, '#785634', true);
    this.label(1001, 569, 'EXIT', 12, '#785634', true);
    this.label(472, 569, this.manager.config.mode === 'lustre' ? 'LNET  /  LIBRARY PATHWAYS' : 'LIBRARY PATHWAYS', 12, '#785634', true);
    this.clickable(495, 537, 355, 38, { kind: 'pathway', title: 'Library pathways', lustre: 'Lustre Networking (LNet)',
      description: 'LNet carries location requests and file data between clients and Lustre servers.' });
    this.drawPlants(g);
    this.drawBook(g);
    if (this.manager.config.mode === 'lustre') {
      this.drawAdmin(g);
      this.drawCatalogue(g);
      for (const librarian of this.manager.librarians) this.drawLibrarian(g, librarian.id, librarian.position.x, librarian.position.y);
      this.label(145, 104, 'METADATA DESK', 14, '#555543', true);
    } else {
      this.label(145, 104, 'ONE SHARED ACCESS POINT', 14, '#555543', true);
      this.label(146, 128, 'Every visitor joins the same queue.', 12, '#746752');
    }
    this.manager.shelves.forEach(shelf => this.drawShelf(g, shelf.id, shelf.position.x, shelf.position.y));
    this.lookupLines = this.add.graphics().setDepth(10);
    this.label(675, 104, this.manager.config.mode === 'lustre' ? 'DISTRIBUTED BOOKSHELVES' : 'SINGLE BOOKSHELF', 14, '#555543', true);
    this.label(677, 126, this.manager.config.mode === 'lustre' ? 'Visitors collect books directly.' : 'One visitor at a time.', 12, '#746752');
    g.lineStyle(4, 0x8a6040).strokeRect(0, 0, 1100, 610);
  }

  private label(x: number, y: number, text: string, size: number, color: string, bold = false): Phaser.GameObjects.Text {
    return this.add.text(x, y, text, { fontFamily: 'Arial, sans-serif', fontSize: `${size}px`, color,
      fontStyle: bold ? 'bold' : 'normal' }).setDepth(3);
  }
  private clickable(x: number, y: number, width: number, height: number, selection: Selection): void {
    this.add.zone(x, y, width, height).setInteractive({ useHandCursor: true })
      .on('pointerdown', () => EventBus.emit('selection', selection));
  }
  private drawPlants(g: Phaser.GameObjects.Graphics): void {
    for (const [x, y] of [[36, 135], [1055, 135], [35, 448], [1055, 444]]) {
      g.fillStyle(0x9b613e).fillRect(x - 10, y + 10, 20, 15);
      g.fillStyle(0x366b50).fillRect(x - 15, y, 12, 15).fillRect(x + 3, y - 4, 12, 18).fillRect(x - 5, y - 14, 12, 20);
      g.fillStyle(0x5a9663).fillRect(x - 7, y - 17, 7, 10);
    }
  }
  private drawBook(g: Phaser.GameObjects.Graphics): void {
    g.fillStyle(0x75523b).fillRect(518, 398, 52, 42);
    g.fillStyle(0xbc654d).fillRect(522, 402, 22, 34);
    g.fillStyle(0xeed7a5).fillRect(546, 402, 20, 34);
    g.lineStyle(2, 0x8d5a40).lineBetween(545, 403, 545, 436);
    this.label(518, 446, 'BOOK / FILE', 11, '#594532', true);
    this.clickable(544, 420, 54, 44, { kind: 'book', title: 'A book', lustre: 'File contents',
      description: 'The book represents the bytes inside a file. After receiving its location, a client retrieves these bytes directly from storage.' });
  }
  private drawAdmin(g: Phaser.GameObjects.Graphics): void {
    g.fillStyle(0x604532).fillRect(65, 166, 78, 62);
    g.fillStyle(0x9f7149).fillRect(70, 168, 68, 52);
    g.fillStyle(0xd6bd87).fillRect(89, 180, 30, 27);
    g.fillStyle(0x72948a).fillRect(94, 185, 20, 14);
    this.label(69, 236, 'ADMIN', 11, '#594532', true);
    this.clickable(105, 198, 80, 70, { kind: 'administration', title: 'Library administration', lustre: 'Management Server (MGS)',
      description: 'The MGS holds the configuration that lets Lustre clients discover the filesystem. It does not serve each book request.' });
  }
  private drawCatalogue(g: Phaser.GameObjects.Graphics): void {
    g.fillStyle(0x51433a).fillRect(453, 158, 62, 63);
    g.fillStyle(0x9b6841).fillRect(457, 161, 54, 56);
    for (let i = 0; i < 4; i++) {
      g.fillStyle(0xe7ce96).fillRect(464, 166 + i * 12, 40, 9);
      g.fillStyle(0x8b6048).fillRect(468, 169 + i * 12, 22, 2);
    }
    this.label(460, 230, 'CATALOGUE', 11, '#594532', true);
    this.clickable(484, 190, 68, 72, { kind: 'catalogue', title: 'The catalogue', lustre: 'Metadata Target (MDT)',
      description: 'The MDT stores file names, permissions, and locations. The librarian consults it to tell a visitor which bookshelf holds the book.' });
  }
  private drawLibrarian(g: Phaser.GameObjects.Graphics, id: number, x: number, y: number): void {
    g.fillStyle(0x704b33).fillRect(x - 29, y + 10, 58, 32);
    g.fillStyle(0xba8153).fillRect(x - 29, y + 8, 58, 22);
    g.fillStyle(0xead3a1).fillRect(x - 16, y + 11, 22, 15);
    g.fillStyle(0x3f7669).fillRect(x - 10, y - 8, 20, 24);
    g.fillStyle(0xe0aa7f).fillRect(x - 8, y - 16, 16, 15);
    g.fillStyle(0x44392e).fillRect(x - 9, y - 18, 18, 5);
    this.label(x - 24, y + 50, `MDS ${id + 1}`, 11, '#594532', true);
    this.clickable(x, y + 8, 62, 75, { kind: 'librarian', title: `Librarian ${id + 1}`, lustre: 'Metadata Server (MDS)',
      description: 'The MDS answers location requests using the catalogue. After receiving the location, visitors walk to an OST and retrieve book contents themselves.' });
  }
  private drawShelf(g: Phaser.GameObjects.Graphics, id: number, x: number, y: number): void {
    g.fillStyle(0x6a432d).fillRect(x - 45, y - 26, 90, 78);
    g.fillStyle(0xbd8150).fillRect(x - 42, y - 24, 84, 69);
    for (let row = 0; row < 3; row++) {
      g.fillStyle(0x684630).fillRect(x - 39, y - 19 + row * 20, 78, 17);
      for (let book = 0; book < 10; book++) {
        const colors = [0x467b72, 0xb7664c, 0xd5ad5c, 0x766b85, 0x77925e];
        g.fillStyle(colors[(book + row + id) % colors.length]).fillRect(x - 36 + book * 7, y - 17 + row * 20, 5, 14);
      }
      g.fillStyle(0xd29b61).fillRect(x - 43, y - 3 + row * 20, 86, 5);
    }
    this.label(x - 29, y + 60, this.manager.config.mode === 'lustre' ? `OST ${id + 1}` : 'ONE SHELF', 12, '#594532', true);
    this.clickable(x, y + 10, 96, 91, { kind: 'bookshelf', title: this.manager.config.mode === 'lustre' ? `Bookshelf ${id + 1}` : 'Single bookshelf',
      lustre: this.manager.config.mode === 'lustre' ? 'Object Storage Target (OST)' : 'Conventional storage',
      description: this.manager.config.mode === 'lustre'
        ? 'This OST stores book contents. Visitors retrieve them directly. Separate OSTs can serve visitors at the same time.'
        : 'Every visitor must use this one shelf. Its queue grows while another visitor is retrieving a book.' });
  }

  private renderPeople(): void {
    for (const visitor of this.manager.visitors) {
      if (visitor.state === 'served') { this.people.get(visitor.id)?.setVisible(false); continue; }
      let person = this.people.get(visitor.id);
      if (!person) { person = this.createPerson(visitor); this.people.set(visitor.id, person); }
      const bob = visitor.travelling ? Math.sin(this.manager.elapsed * 18 + visitor.id) * 1.5 : 0;
      person.setPosition(Math.round(visitor.x), Math.round(visitor.y + bob));
      person.setDepth(20 + visitor.y / 1000);
    }
  }
  private renderLookups(): void {
    const lines = this.lookupLines;
    if (!lines) return;
    lines.clear();
    if (this.manager.status !== 'running') return;
    for (const librarian of this.manager.librarians) {
      if (!librarian.active || librarian.active.travelling) continue;
      const from = librarian.position.x + 25;
      const to = 453;
      lines.lineStyle(3, 0x4a9d84, 0.8).lineBetween(from, 190, to, 190);
      const pulse = from + ((this.manager.elapsed * 80) % Math.max(1, to - from));
      lines.fillStyle(0xf8ebbc).fillCircle(pulse, 190, 5);
    }
  }
  private createPerson(visitor: Visitor): Phaser.GameObjects.Container {
    const bodyColors = [0x477d78, 0xb36b58, 0x667b9c, 0x948067, 0x79945c];
    const g = this.add.graphics();
    g.fillStyle(0x70583c, 0.25).fillEllipse(0, 11, 17, 7);
    g.fillStyle(bodyColors[visitor.id % bodyColors.length]).fillRect(-7, -3, 14, 15);
    g.fillStyle(0xe5b589).fillRect(-5, -10, 10, 10);
    g.fillStyle(0x493b32).fillRect(-6, -12, 12, 4);
    g.fillStyle(0x354a49).fillRect(-7, 11, 5, 4).fillRect(2, 11, 5, 4);
    g.fillStyle(0xf4d37d).fillRect(7, 0, 4, 8);
    const container = this.add.container(visitor.x, visitor.y, [g]);
    container.setSize(22, 28).setInteractive({ useHandCursor: true });
    container.on('pointerdown', () => EventBus.emit('selection', { kind: 'visitor', title: `Visitor ${visitor.id + 1}`, lustre: 'Client / compute node',
      description: `This visitor is ${visitor.state.replace(/([A-Z])/g, ' $1').toLowerCase()}. ${this.manager.config.mode === 'lustre'
        ? 'Clients ask the MDS where data lives, then fetch file contents directly from an OST.'
        : 'In this conventional example, every client waits for the same storage resource.'}` }));
    return container;
  }
}
