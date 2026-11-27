import { useEffect, useRef, useState } from 'react';
import { PhaserGame } from './PhaserGame';
import { EventBus } from './game/EventBus';
import { DEFAULT_CONFIG } from './game/simulation/types';
import type { ComponentKind, Selection, SimulationConfig, SimulationStats, SimulationStatus } from './game/simulation/types';

const initialStats: SimulationStats = {
  total: DEFAULT_CONFIG.visitors, arrived: 0, waiting: 0, retrieving: 0, served: 0,
  averageWait: 0, rate: 0, elapsed: 0, metadataQueue: 0, shelfQueues: [0, 0],
};

const componentGuides: { kind: ComponentKind; library: string; lustre: string; meaning: string; watch: string }[] = [
  { kind: 'visitor', library: 'Visitors', lustre: 'Clients / compute nodes',
    meaning: 'Visitors represent clients, often HPC compute nodes. A client asks where a file lives, then reads or writes its contents directly on storage.',
    watch: 'Visitors enter the library, receive directions in Lustre mode, collect a book from a shelf, and leave.' },
  { kind: 'librarian', library: 'Librarians', lustre: 'Metadata Servers (MDS)',
    meaning: 'Librarians represent metadata servers. They answer questions about file names and locations using the catalogue. They direct visitors but never carry the books.',
    watch: 'A visitor stops at a librarian for a short lookup, then walks to the assigned bookshelf alone.' },
  { kind: 'catalogue', library: 'Catalogue', lustre: 'Metadata Target (MDT)',
    meaning: 'The catalogue represents the metadata target. It holds information such as file names, permissions, and where file contents are stored.',
    watch: 'Librarians consult this shared catalogue before directing a visitor to a shelf.' },
  { kind: 'bookshelf', library: 'Bookshelves', lustre: 'Object Storage Targets (OSTs)',
    meaning: 'Bookshelves represent object storage targets, where file contents live. Clients transfer data directly with OSTs, so different targets can work in parallel.',
    watch: 'In Lustre mode, several shelves serve visitors at the same time. Conventional mode uses one shared shelf.' },
  { kind: 'book', library: 'Books', lustre: 'File contents',
    meaning: 'A book represents the data inside a file: the bytes a client wants to read or write. Finding its location is separate from moving those bytes.',
    watch: 'The visitor collects the book from a shelf rather than asking the librarian to bring it.' },
  { kind: 'administration', library: 'Library administration', lustre: 'Management Server (MGS)',
    meaning: 'The administration desk represents the management server. It provides the configuration clients and servers need to discover the filesystem.',
    watch: 'It sits in the background; it does not handle every book request or transfer books.' },
  { kind: 'pathway', library: 'Pathways', lustre: 'Lustre Networking (LNet)',
    meaning: 'The corridors represent Lustre Networking. LNet carries metadata requests and file data between clients and the Lustre servers.',
    watch: 'Visitors travel along these routes between the entrance, librarians, bookshelves, and exit.' },
];

function RangeControl({ label, value, min, max, onChange, disabled }: {
  label: string; value: number; min: number; max: number; onChange: (value: number) => void; disabled?: boolean;
}) {
  return <label className={`block ${disabled ? 'opacity-45' : ''}`}>
    <span className="mb-2 flex items-start justify-between gap-2 text-[14px] font-semibold text-[#2a4035]">
      <span className="min-w-0">{label}</span><span className="stat-number shrink-0 text-[#28664f]">{value}</span>
    </span>
    <input className="control-range" type="range" min={min} max={max} value={value} disabled={disabled}
      aria-label={label} onChange={event => onChange(Number(event.target.value))} />
  </label>;
}

function Metric({ label, value }: { label: string; value: string | number }) {
  return <div className="min-w-0 border-r border-[#e3e9df] pr-2 last:border-0">
    <div className="truncate text-[13px] font-semibold text-[#6b7b6c]" title={label}>{label}</div>
    <div className="stat-number mt-1 text-[23px] font-bold leading-none text-[#254536]">{value}</div>
  </div>;
}

export default function App() {
  const [config, setConfig] = useState<SimulationConfig>(DEFAULT_CONFIG);
  const [status, setStatus] = useState<SimulationStatus>('idle');
  const [stats, setStats] = useState<SimulationStats>(initialStats);
  const [selection, setSelection] = useState<Selection | null>(null);
  const [infoOpen, setInfoOpen] = useState(false);
  const [infoIndex, setInfoIndex] = useState(0);
  const closeGuideButton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const offStats = EventBus.on('stats', setStats);
    const offStatus = EventBus.on('status', setStatus);
    const offSelection = EventBus.on('selection', selected => {
      setSelection(selected);
      setInfoIndex(Math.max(0, componentGuides.findIndex(guide => guide.kind === selected.kind)));
      setInfoOpen(true);
    });
    return () => { offStats(); offStatus(); offSelection(); };
  }, []);

  useEffect(() => {
    if (!infoOpen) return;
    closeGuideButton.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setInfoOpen(false);
      if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
        setSelection(null);
        setInfoIndex(index => (index + (event.key === 'ArrowRight' ? 1 : -1) + componentGuides.length) % componentGuides.length);
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [infoOpen]);

  const change = (patch: Partial<SimulationConfig>) => {
    const next = { ...config, ...patch };
    setConfig(next);
    if (patch.speed === undefined) { setSelection(null); setStatus('idle'); }
    EventBus.emit('settings', next);
  };
  const command = (name: 'start' | 'pause' | 'resume' | 'reset') => {
    EventBus.emit('command', name);
    if (name === 'reset') setSelection(null);
  };
  const openGuide = () => { setSelection(null); setInfoIndex(0); setInfoOpen(true); };
  const browse = (step: number) => { setSelection(null); setInfoIndex(index => (index + step + componentGuides.length) % componentGuides.length); };
  const progress = stats.total ? Math.min(100, stats.served / stats.total * 100) : 0;
  const currentGuide = componentGuides[infoIndex];

  return <div className="app-shell">
    <header className="app-header border-b border-[#dfe7dc] bg-[#fffefa]">
      <div className="mx-auto flex h-full max-w-[1600px] items-center justify-between gap-4 px-4 lg:px-6">
        <div className="flex min-w-0 items-center gap-3">
          <span className="flex h-9 w-9 shrink-0 items-end justify-center gap-[3px] rounded-lg bg-[#285343] pb-[9px]" aria-hidden="true">
            <i className="h-4 w-[5px] rounded-sm bg-[#dbad58]" /><i className="h-5 w-[5px] rounded-sm bg-[#f5d997]" /><i className="h-3 w-[5px] rounded-sm bg-[#94b8a4]" />
          </span>
          <h1 className="display-font text-[20px] leading-none text-[#244333] sm:text-[24px]">Lustre Library</h1>
        </div>
        <button type="button" onClick={openGuide} aria-haspopup="dialog" aria-label="Explore library components"
          className="flex shrink-0 items-center gap-2 rounded-lg border border-[#d6e2d6] bg-[#edf4eb] px-3 py-2 text-[14px] font-bold text-[#34654a] hover:bg-[#e1eee1]">
          <span className="flex h-5 w-5 items-center justify-center rounded-full border border-current text-[12px]" aria-hidden="true">i</span>
          <span className="hidden sm:inline">Explore components</span><span className="sm:hidden">Guide</span>
        </button>
      </div>
    </header>

    <main className="app-main mx-auto max-w-[1600px] p-4 lg:px-6">
      <div className="workbench">
        <div className="scene-column">
          <section className="intro-panel panel flex flex-col gap-2 rounded-[16px] px-5 py-4" aria-labelledby="intro-title">
            <h2 id="intro-title" className="display-font text-[28px] leading-tight text-[#244333]">What is Lustre?</h2>
            <div className="space-y-2 text-[15px] leading-snug text-[#5d6e61]">
              <p>Lustre is a parallel file system for supercomputers. Metadata servers locate files; clients then move file contents directly to or from multiple storage targets, allowing many data transfers at once.</p>
              <p>In our library, visitors are clients, librarians are Metadata Servers (MDS), the catalogue is a Metadata Target (MDT), bookshelves are Object Storage Targets (OSTs), and books are file contents. The administration desk represents the Management Server (MGS); pathways represent Lustre Networking (LNet). Visitors get directions from a librarian, then collect books directly from shelves. <strong className="text-[#315e46]">Try both modes to see the difference.</strong></p>
            </div>
          </section>
          <section aria-label="Library simulation" className="scene-frame relative overflow-hidden rounded-[18px] border-[4px] border-[#30483a] bg-[#e7c997] shadow-[0_15px_34px_rgba(37,57,43,.13)]">
            <PhaserGame />
            <span className="pointer-events-none absolute right-3 top-3 z-10 rounded-full bg-[#fff9e8]/95 px-3 py-1.5 text-[12px] font-bold text-[#315641] shadow-sm">Click library objects to explore</span>
          </section>

          <section className="metrics-panel panel rounded-[16px] p-3" aria-labelledby="metrics-title">
            <div className="mb-2 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2"><h2 id="metrics-title" className="text-[15px] font-bold text-[#2c4738]">Live simulation metrics</h2><span className="text-[12px] text-[#8a978a]">not benchmarks</span></div>
              <span className="text-[13px] font-semibold capitalize text-[#4d795c]">{status === 'idle' ? 'Ready' : status}</span>
            </div>
            <div className="mb-3 h-[5px] overflow-hidden rounded-full bg-[#e6ede5]" role="progressbar" aria-valuenow={stats.served} aria-valuemax={stats.total} aria-valuemin={0} aria-label="Visitors served">
              <div className="h-full rounded-full bg-[#4c9b6d] transition-[width] duration-200" style={{ width: `${progress}%` }} />
            </div>
            <div className="metrics-grid grid gap-2">
              <Metric label="Total visitors" value={stats.total} />
              <Metric label="Waiting" value={stats.waiting} />
              <Metric label="Retrieving" value={stats.retrieving} />
              <Metric label="Served" value={stats.served} />
              <Metric label="Avg. wait" value={`${stats.averageWait.toFixed(1)}s`} />
              <Metric label="Books / sec" value={stats.rate.toFixed(2)} />
              <Metric label="Elapsed" value={`${stats.elapsed.toFixed(1)}s`} />
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-[#e9ede6] pt-2 text-[13px] text-[#647568]">
              <strong className="font-semibold text-[#506958]">Queue lengths</strong>
              {config.mode === 'lustre' && <span>Metadata <b className="stat-number text-[#2e6e50]">{stats.metadataQueue}</b></span>}
              {stats.shelfQueues.map((length, index) => <span key={index}>Shelf {index + 1} <b className="stat-number text-[#946942]">{length}</b></span>)}
            </div>
          </section>
        </div>

        <aside className="side-column" aria-label="Controls and guide">
          <section className="panel rounded-[16px] p-4" aria-labelledby="controls-title">
            <h2 id="controls-title" className="display-font text-[24px] leading-none text-[#263c30]">Set the scene</h2>
            <div className="mt-3 grid grid-cols-2 gap-1 rounded-lg bg-[#edf2e9] p-1" aria-label="Simulation mode">
              {(['conventional', 'lustre'] as const).map(mode => <button key={mode} type="button" onClick={() => change({ mode })} aria-pressed={config.mode === mode}
                className={`flex min-h-[44px] items-center justify-center rounded-md px-2 py-1.5 text-center text-[13px] font-bold leading-tight ${config.mode === mode ? 'bg-[#285845] text-white shadow-sm' : 'text-[#5d715f] hover:bg-white/70'}`}>
                {mode === 'lustre' ? 'Lustre' : 'Conventional file system'}
              </button>)}
            </div>
            <div className="mt-4 space-y-4">
              <RangeControl label="Visitors (Clients)" value={config.visitors} min={1} max={100} onChange={visitors => change({ visitors })} />
              <RangeControl label="Librarians (MDS = Metadata Server)" value={config.librarians} min={1} max={4} onChange={librarians => change({ librarians })} disabled={config.mode === 'conventional'} />
              <RangeControl label="Bookshelves (OSTs = Object Storage Targets)" value={config.shelves} min={1} max={8} onChange={shelves => change({ shelves })} disabled={config.mode === 'conventional'} />
            </div>
            <div className="mt-4 flex items-center gap-2"><span className="mr-auto text-[14px] font-semibold text-[#2a4035]">Speed</span>
              {([1, 2, 4] as const).map(speed => <button key={speed} type="button" onClick={() => change({ speed })} aria-pressed={config.speed === speed}
                className={`rounded-md border px-3 py-1 text-[13px] font-bold ${config.speed === speed ? 'border-[#2b6b50] bg-[#e4f0e7] text-[#256447]' : 'border-[#e1e5dc] text-[#637367] hover:bg-[#f0f3ed]'}`}>{speed}×</button>)}
            </div>
            <div className="mt-4 flex gap-2 border-t border-[#e8eae1] pt-4">
              <button type="button" onClick={() => command(status === 'running' ? 'pause' : status === 'paused' ? 'resume' : 'start')}
                className="flex-1 rounded-lg bg-[#285845] px-3 py-2.5 text-[14px] font-bold text-white hover:bg-[#1d4735]">
                {status === 'running' ? 'Pause' : status === 'paused' ? 'Resume' : status === 'completed' ? 'Run again' : 'Start simulation'}
              </button>
              <button type="button" onClick={() => command('reset')} className="rounded-lg border border-[#d7dfd5] px-4 py-2.5 text-[14px] font-semibold text-[#496352] hover:bg-[#f0f4ee]">Reset</button>
            </div>
          </section>

          <section className="guide-panel panel rounded-[16px] p-4">
            <div className="text-[12px] font-bold uppercase tracking-[.1em] text-[#799078]">Interactive guide</div>
            <h2 className="display-font mt-1 text-[23px] text-[#263c30]">Click through the library</h2>
            <p className="mt-2 text-[14px] leading-relaxed text-[#657267]">Click objects in the library to open their explanations in the centre. Switch to Lustre mode to explore the librarians, catalogue, and administration.</p>
            <button type="button" onClick={openGuide} className="mt-4 w-full rounded-lg border border-[#b8d2bc] bg-[#e8f2e8] px-3 py-2.5 text-[14px] font-bold text-[#2d6848] hover:bg-[#dbeedd]">Browse all components</button>
            <p className="mt-2 text-[13px] text-[#819083]">Use Previous and Next in the guide to see every role.</p>
          </section>
        </aside>
      </div>
    </main>

    {infoOpen && <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#17291f]/70 p-4" onMouseDown={() => setInfoOpen(false)}>
      <section role="dialog" aria-modal="true" aria-labelledby="info-title" onMouseDown={event => event.stopPropagation()}
        className="w-full max-w-[620px] max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-[20px] bg-[#fffefa] p-5 shadow-2xl sm:p-7">
        <div className="flex items-start justify-between gap-4">
          <div><div className="text-[12px] font-bold uppercase tracking-[.12em] text-[#638469]">Library component guide · {infoIndex + 1} of {componentGuides.length}</div>
            <h2 id="info-title" className="display-font mt-2 text-[34px] leading-tight text-[#244333]">{currentGuide.library}</h2>
            <p className="mt-1 text-[16px] font-bold text-[#3d7958]">{currentGuide.lustre}</p></div>
          <button ref={closeGuideButton} type="button" onClick={() => setInfoOpen(false)} aria-label="Close component guide"
            className="rounded-lg border border-[#dce5da] px-3 py-1.5 text-[19px] leading-none text-[#4a6552] hover:bg-[#eef4eb]">×</button>
        </div>
        <p className="mt-5 text-[16px] leading-relaxed text-[#4e6353]">{currentGuide.meaning}</p>
        <div className="mt-5 rounded-xl bg-[#eaf1e9] p-4 text-[15px] leading-relaxed text-[#45634c]"><strong>In the simulation:</strong> {currentGuide.watch}</div>
        {selection?.kind === currentGuide.kind && <p className="mt-4 rounded-lg border border-[#e3e9df] px-3 py-2 text-[14px] leading-relaxed text-[#647469]"><strong>You clicked {selection.title}.</strong> {selection.description}</p>}
        <div className="mt-6 flex items-center justify-between gap-3 border-t border-[#e5ebe2] pt-4">
          <button type="button" onClick={() => browse(-1)} className="rounded-lg border border-[#ceddcc] px-4 py-2 text-[14px] font-bold text-[#42664b] hover:bg-[#edf4eb]">Previous</button>
          <span className="text-center text-[12px] text-[#849184]">Use ← and → keys</span>
          <button type="button" onClick={() => browse(1)} className="rounded-lg bg-[#285845] px-4 py-2 text-[14px] font-bold text-white hover:bg-[#1d4735]">Next</button>
        </div>
      </section>
    </div>}
  </div>;
}
