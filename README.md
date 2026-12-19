# PERFT

A complete chess engine in one HTML file. Play it — or run the gate on the page: it counts every legal move tree from a position and checks the total against the published number.

One file, zero dependencies, no build step, no network. Open `index.html`.

![PERFT](screenshots/desktop.png)

*Five themes: Midnight (default), Daylight, Amber (low blue), Slate blue, High contrast — see `screenshots/theme-*.png`.*

## What is on the page

- **A playable board.** Full rules: castling, en passant, under-promotion, checkmate, stalemate, threefold repetition, fifty-move rule, insufficient material. You play White or Black; the engine answers from a Web Worker.
- **An engine readout you can audit.** Depth, nodes, nodes/sec, time, a signed evaluation (or `M3` for mate in three), the principal variation in SAN, and an eval bar. Novice, Club, Expert and Maximum levels.
- **The perft panel.** Pick a standard test position and a depth, press Run, and the browser counts the whole legal move tree from scratch — in the same worker and with the same move generator the opponent uses — then compares each row with the published count: PASS or FAIL.
- **Five colour themes.** Midnight (default dark), Daylight (paper light), Amber (blue-light-sensitive: every surface and ink is strictly warm, blue channel below red), Slate blue (cool dark), High contrast (pure black/white/yellow with outlined pieces). Picked from the header, saved under its own key, applied through `data-theme` on `<html>`, mirrored into `<meta name="theme-color">`; readability is measured by the gate (text ≥ 7:1, muted/PV/PASS/FAIL/buttons ≥ 4.5:1, light vs dark squares ≥ 1.9:1, white vs black pieces ≥ 7:1, piece outline vs fill ≥ 4.5:1 — for every theme).
- **FEN, undo, flip, new game.** Saved to `localStorage`; a corrupt save is ignored rather than crashing the page.

## Perft: why the numbers are the point

`perft(n)` is the number of legal move sequences of exactly `n` plies from a position. It is the standard correctness test for a chess move generator because it is brutally sensitive: one missing en-passant capture, one castle through check, one ignored pin, and the count is wrong.

| position | d1 | d2 | d3 | d4 | d5 |
|---|---|---|---|---|---|
| Initial | 20 | 400 | 8,902 | 197,281 | 4,865,609 |
| Kiwipete | 48 | 2,039 | 97,862 | 4,085,603 | — |
| Endgame | 14 | 191 | 2,812 | 43,238 | 674,624 |
| Promotions | 6 | 264 | 9,467 | 422,333 | 15,833,292 |
| Position 5 | 44 | 1,486 | 62,379 | 2,103,487 | — |
| Position 6 | 46 | 2,079 | 89,890 | 3,894,594 | — |

The shipped page carries those rows (dashes are beyond the browser cap — the Node gate runs the full set). A visitor can reproduce the whole table in Chrome in a few seconds per position.

## The engine

- **Board:** 0x88 mailbox (`Int8Array(128)`), piece code `type | colour << 3`, moves packed into one 32-bit int (`from | to<<7 | promo<<14 | flag<<17`).
- **Move generation:** pseudo-legal generation + make/unmake legality filter. Incremental 64-bit Zobrist hash (two 32-bit words); the gate re-derives the hash from scratch at every node and requires a match.
- **Search:** iterative deepening negamax, alpha-beta, PVS null-window searches, quiescence search (captures and promotions; full evasions in check), transposition table (2^19 entries, key-verified), MVV-LVA, killer moves, history heuristic, PV rebuilt by walking the table.
- **Evaluation:** material + piece-square tables, king safety table switching to the endgame set under 2,400 points of non-pawn material, bishop pair, doubled pawns. Centipawns, mate score `±(30000 − ply)`.
- **Draws:** fifty-move, repetition and insufficient material inside the search; threefold declared at the root by the UI.
- **Worker:** built at runtime from `PerftCoreFactory.toString()` inside a `Blob` — the identical core text that the Node gate lifts out of the page. No build step, no second copy to drift.

## Gates

```bash
node scripts/verify_app.js       # 284 assertions: perft suite, make/unmake, hash, SAN, search, theme palettes
node scripts/browser_check.js    # 274 assertions: real Chrome over CDP, what rendered
```

`verify_app.js` lifts the shipped `CORE` block out of `index.html` between markers and runs it in a bare Node sandbox. It keeps its **own** copy of the published perft numbers and asserts the page's table equals it, then:

- runs the full suite (32,398,010 leaf nodes) to d5 for Initial, Endgame and Promotions, and d4 for Kiwipete, Position 5 and 6;
- walks every node of four 3-ply trees checking that `unmake` restores the exact snapshot (board, side, castling, ep, clocks, king squares, history, hash) and that the incremental hash equals the recomputed one;
- checks en passant, castling through / out of check, under-promotion, SAN disambiguation (`Rad1`, `R1a3`), `+`/`#` suffixes on all 282 legal moves of the test set and SAN uniqueness;
- proves the search: two mate-in-1s plus a third, an independently verified forced mate-in-2, checkmate and stalemate roots, fifty-move and insufficient-material draws, PV legality, colour-symmetric evaluation, determinism with a cold and a warm transposition table, and that a timed search respects its budget.

`browser_check.js` drives headless Chrome over the DevTools Protocol and clicks squares with real mouse events: select e2 (2 targets) → e4 → the engine replies; live info streams at level 3; new game as Black; undo; flip; FEN refusal (visible message, position untouched) then loading a mate-in-1 and playing `Ra8#`; the promotion picker (under-promote to knight); the perft panel through its real selects and button — Initial d1–d4 and Kiwipete d1–d2 PASS, current-position mode COUNTED; reload persistence and two rejected saves; cycles every theme and computes WCAG contrast ratios from the live computed colours (and that Amber keeps blue below red), checks theme persistence across reload, fallback for a bogus saved theme, and that switching mid-game leaves the position untouched; and no horizontal overflow or non-square board at 1500 / 1024 / 768 / 390 / 320 px. Console must stay clean for the whole session. Screenshots for every theme are captured into `screenshots/`.

## Files

| path | what |
|---|---|
| `index.html` | the whole app: core engine, worker glue, UI |
| `scripts/verify_app.js` | tier-1 gate over the shipped core |
| `scripts/browser_check.js` | tier-2 gate in a real browser |
| `scripts/cdp.js` | minimal CDP driver, no dependencies |
| `SPEC.md` | design spec and acceptance criteria |
| `screenshots/` | desktop, phone and one frame per theme, captured by the gate run |

## Licence

MIT — see `LICENSE`.
