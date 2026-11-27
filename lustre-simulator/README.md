# Lustre Library

An interactive explanation of the Lustre parallel filesystem using a library analogy. Built with Next.js, TypeScript, Phaser, and Tailwind CSS. All graphics are drawn procedurally in Phaser; there is no backend or asset download.

## Run locally

```bash
npm install
npm run dev
```

Open <http://localhost:8080>. For a production check, run `npm run build`.

## How the model works

- **Conventional:** all visitors wait for one bookshelf to retrieve a book.
- **Lustre:** visitors first request a location from a librarian (MDS), which consults the catalogue (MDT). The visitors then travel to their assigned bookshelves (OSTs) and collect books directly. Different OSTs can serve visitors simultaneously.
- The administration desk is the MGS; floor pathways stand for LNet.

The scene responds to typed events from the React controls. `SimulationManager` owns queues, visitor states, timing, and statistics; `LibraryScene` draws the current state. Time and throughput shown in the app are educational simulation metrics, not Lustre benchmarks.
