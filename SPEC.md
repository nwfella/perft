# SPEC — PERFT

*A chess engine in one HTML file whose central claim is a number you can check: the legal-move count of the position in front of you.*

## 1. Product

A single-page web app at `nwfella.github.io/perft` with two things on screen at once:

1. **Play** — a full-rules chess board (castling, en passant, promotion, checkmate, stalemate, threefold, fifty-move, insufficient material) against a real alpha-beta engine running in a Web Worker.
2. **Perft gate** — a panel that counts every legal move sequence from the current position (or a preset test position) to depth N and compares the count to the published reference number, row by row, PASS/FAIL, live in the browser.

The engine is written from scratch: no libraries, no chess.js, no Stockfish, no WASM blob, no network. One `index.html`, zero dependencies, no build step, works over `file://`.

## 2. Why this is worth a portfolio slot

- **Correctness is externally anchored.** Perft counts are published and immutable (start position depth 5 = 4,865,609; Kiwipete depth 4 = 4,085,603). A single move-generation bug — a missing en-passant capture, castling through check, a pin ignored — changes the number and the page turns red in front of the visitor. Nothing here is self-graded.
- **The gate is the demo.** Visitors can run the same perft tables the build was gated against, on the page, in their own browser, and watch nodes/sec tick up.
- **Two audiences at once.** Chess players get a playable opponent with a live eval bar; engineers get a perft table, node counts, principal variation and a "how it works" that respects them.

## 3. Engine requirements

### 3.1 Rules (FIDE)

- 8×8 board, 0x88 mailbox representation (128 bytes), piece codes `type | colour<<3`, `WHITE=0`, `BLACK=1`.
- Move = one 32-bit int: `from | to<<7 | promoType<<14 | flag<<17`; flags: quiet, double push, king-side castle, queen-side castle, capture, en-passant capture.
- Pseudo-legal generation, then a make/unmake legality filter (own king not attacked after the move).
- State in `Position`: board, side, castling rights (4 bits), en-passant square, halfmove clock, fullmove number, both king squares, incremental Zobrist hash (two 32-bit words), history of position hashes for repetition.
- `make(m)` / `unmake(m)` must restore *every* field bit-for-bit, including the hash.

### 3.2 Perft

- `perft(depth)` = number of legal move sequences of exactly `depth` plies from the position.
- Published suite shipped as `Core.PERFT_SUITE` (name, FEN, expected counts per depth, max depth for the browser):

| position | FEN | d1 | d2 | d3 | d4 | d5 |
|---|---|---|---|---|---|---|
| Initial | `rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1` | 20 | 400 | 8902 | 197281 | 4865609 |
| Kiwipete | `r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1` | 48 | 2039 | 97862 | 4085603 | — |
| Endgame | `8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1` | 14 | 191 | 2812 | 43238 | 674624 |
| Promotions | `r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq - 0 1` | 6 | 264 | 9467 | 422333 | 15833292 |
| Position 5 | `rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ - 1 8` | 44 | 1486 | 62379 | 2103487 | — |
| Position 6 | `r4rk1/1pp1qppp/p1np1n2/2b1p1B1/2B1P1b1/P1NP1N2/1PP1QPPP/R4RK1 w - - 0 10` | 46 | 2079 | 89890 | 3894594 | — |

- Browser cap (`maxDepth`) is chosen so the heaviest preset finishes in a few seconds on a laptop; the deeper rows live in the Node gate.

### 3.3 Search

- Negamax + alpha-beta + iterative deepening, PVS null-window at non-first moves, transposition table (1<<19 entries, 64-bit key verify, exact/lower/upper flags), quiescence search (captures + promotions; full evasions when in check), MVV-LVA, killer moves, history heuristic, triangular PV.
- Evaluation: material + piece-square tables (simplified-eval set), king middle/endgame tables switched at non-pawn material < 2400, bishop pair, doubled pawns. Score in centipawns, mate scores `±(30000 − ply)`.
- Draw rules inside search: fifty-move (`halfmove ≥ 100`), repetition (`repCount ≥ 2` below the root), insufficient material. At the root the UI declares threefold at `repCount ≥ 3`.
- Deterministic `searchDepth(fen, depth)` (no clock, no RNG) for tests; `searchBest(pos, {maxDepth, timeMs, onInfo})` for play. No `Math.random` anywhere in the core.
- Strength levels: Novice (depth 2, random choice among root moves within 120 cp), Club (depth 3), Expert (1 200 ms), Maximum (3 000 ms).

### 3.4 Notation and state

- Full SAN generation with disambiguation and `+`/`#`; UCI conversion (`e2e4`, `e7e8q`); FEN parse/serialise round-trip; `loadFen` rejects malformed input with a message, never a crash.

## 4. Interface

- Header: `PERFT` wordmark, a theme select on the right (Midnight, Daylight, Amber · low blue, Slate blue, High contrast), + one-line claim.
- **Themes.** All colours are CSS custom properties on `:root` (Midnight default); each extra theme is one `html[data-theme="…"]` block that overrides the complete palette. Applied via `data-theme` on `<html>`, mirrored into `<meta name="theme-color">`, persisted under `perft.theme` (unknown values fall back to Midnight). Amber is the blue-light-sensitive theme: every surface and ink keeps its blue channel below red. Gate thresholds per theme: body text ≥ 7:1, muted text / PV accent / button label / PASS / FAIL on card ≥ 4.5:1, light vs dark squares ≥ 1.9:1, white vs black pieces ≥ 7:1, piece outline on fill ≥ 4.5:1.
- Left column: the board (8×8 DOM grid, solid Unicode glyphs, CSS-coloured per side; light/dark squares; selected, legal-target, last-move and check highlights), status line (`aria-live`), controls: **New as White**, **New as Black**, **Undo**, **Flip**, level select.
- Right column: eval card (bar, signed score or `M3`, depth / nodes / nps / ms, PV in SAN), moves card (SAN move list, current move highlighted), FEN card (load / copy), **Perft gate card** (preset select, depth select, Run, result table with expected / got / ms / PASS-FAIL, note explaining what perft proves).
- Responsive: two columns ≥ 1000 px, one column below; board never exceeds viewport; no horizontal overflow at 320 px. `prefers-reduced-motion` disables transitions. `[hidden] { display:none !important }`.
- Persistence: game (start FEN, UCI move list, human colour, level, flipped board) in `localStorage` under `perft.v1`; restored on reload; invalid save ignored.

## 5. Packaging and gates

- Files: `index.html`, `README.md`, `LICENSE` (MIT), `SPEC.md`, `.nojekyll`, `package.json` (`verify`, `verify:browser`, `verify:all`), `scripts/verify_app.js` (tier 1, Node), `scripts/browser_check.js` + `scripts/cdp.js` (tier 2, headless Chrome over CDP), `screenshots/` (desktop, phone, one frame per theme).
- Core lives between `/* CORE-START */` and `/* CORE-END */` as `function PerftCoreFactory() {…}` + `const Core = PerftCoreFactory();`. The worker is built from `PerftCoreFactory.toString()` in a Blob — the same code path in Node, page and worker.
- Tier-1 gate (`scripts/verify_app.js`) asserts, with its own independent copy of the published perft numbers:
  - markers, DOM-free core, no external assets, no timers requirement N/A, `[hidden]` rule, reduced-motion rule, `.nojekyll` present;
  - FEN round-trip, initial placement, piece codes;
  - full perft suite (startpos to d5, Kiwipete to d4, Endgame to d5, Promotions to d4, Pos5 to d4, Pos6 to d4);
  - make/unmake + hash invariants at *every* node of perft(2) trees for startpos, Kiwipete and Pos5 (snapshot equality, incremental hash == recomputed hash);
  - SAN cases (quiet, capture, disambiguation, castling, en passant, promotion, mate suffix), UCI round-trip;
  - search: mate-in-1 (several), mate-in-2, stalemate, forced draw, threefold and fifty-move at root, insufficient material, legal PV, determinism, eval colour symmetry;
  - static UI checks: every `$("id")` exists in markup, hook exported, no `Math.random` in core.
- Tier-2 gate (`scripts/browser_check.js`, `--url=` gates live): boots clean, no console errors, click-move by real DOM events (`e2`→`e4`), engine replies (poll), move list and FEN and board agree with the core, eval readout moves, undo and new-game, perft panel for **Initial d1–d3** and **Kiwipete d1–d2** renders PASS rows with the exact numbers, FEN load rejects garbage with a visible message, persistence across reload, responsive 1500/1024/768/390/320 with `innerWidth` check and zero offenders, screenshots (desktop, mid-game, phone) for visual review.

## 6. Non-goals

- No accounts, no server, no analytics, no external assets, no network at runtime.
- No opening book, no endgame tablebases, no PGN import/export UI (FEN only).
- Not an engine-strength claim: the page reports what it searched (depth, nodes, nps), never an Elo rating it cannot measure.
- No history/undo across engine-vs-engine mode; no clocks.

## 7. Acceptance criteria

1. All published perft rows listed in §3.2 match exactly in the Node gate.
2. Every make/unmake leaves board, state and hash unchanged across the gated perft trees.
3. Search finds every mate-in-1 and mate-in-2 in the gate's set, and returns legal PVs.
4. `node scripts/verify_app.js` exits 0; `node scripts/browser_check.js` exits 0 with a clean console.
5. Perft panel reproduces Initial d3 = 8902 and Kiwipete d2 = 2039 in the real browser.
6. No horizontal overflow at 1500 / 1024 / 768 / 390 / 320 px.
7. Reload restores the game; corrupt save is ignored.
8. Every theme passes its contrast thresholds in the live browser, survives a reload, falls back to Midnight when unknown, and switching it mid-game never changes the position.
9. Deployed bytes equal the gated `index.html` (loaded with `node scripts/browser_check.js --url=https://nwfella.github.io/perft/`).
