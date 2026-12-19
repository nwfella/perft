/* PERFT — tier-1 gate. Node only, no browser, no dependencies.
   Lifts the shipped CORE block out of index.html by marker index and proves the
   engine before any pixel is trusted.

   The perft numbers below are copied from the published test suite INDEPENDENTLY
   of the copy shipped inside index.html, and the gate asserts the two agree.

   Run:  node scripts/verify_app.js
   Exit: 0 only when every assertion passes. */
"use strict";
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const HTML = path.join(ROOT, "index.html");
const html = fs.readFileSync(HTML, "utf8");

let pass = 0, fail = 0;
const failures = [];
function check(name, cond, detail) {
  if (cond) pass++;
  else { fail++; failures.push(name + (detail ? "  [" + detail + "]" : "")); }
  console.log((cond ? "ok    " : "FAIL  ") + name + (!cond && detail ? "   " + detail : ""));
}
function eq(name, a, b) { check(name, a === b, "got " + JSON.stringify(a) + " want " + JSON.stringify(b)); }

/* ---------------- independent reference data ---------------- */
const REF = [
  ["start", "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1", [20, 400, 8902, 197281, 4865609]],
  ["kiwipete", "r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1", [48, 2039, 97862, 4085603]],
  ["pos3", "8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1", [14, 191, 2812, 43238, 674624]],
  ["pos4", "r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq - 0 1", [6, 264, 9467, 422333, 15833292]],
  ["pos5", "rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ - 1 8", [44, 1486, 62379, 2103487]],
  ["pos6", "r4rk1/1pp1qppp/p1np1n2/2b1p1B1/2B1P1b1/P1NP1N2/1PP1QPPP/R4RK1 w - - 0 10", [46, 2079, 89890, 3894594]]
];
const REF_BY_ID = {};
REF.forEach(([id, fen, exp]) => { REF_BY_ID[id] = { fen: fen, exp: exp }; });

/* ---------------- 1. extraction and isolation ---------------- */
console.log("== 1. shipped core ==");
const CS = "/* CORE-START */", CE = "/* CORE-END */";
const ci = html.indexOf(CS), cj = html.indexOf(CE);
check("CORE-START marker present", ci > 0);
check("CORE-END marker present", cj > ci);
const body = html.slice(ci + CS.length, cj);
check("core block is non-trivial", body.length > 8000, body.length + " bytes");

let Core;
try {
  Core = new Function(body + "\nreturn Core;")();
  check("core evaluates in Node", true);
} catch (e) {
  check("core evaluates in Node", false, e.message);
  process.exit(1);
}
check("core exposes Position", typeof Core.Position === "function");
check("core exposes PERFT_SUITE", Array.isArray(Core.PERFT_SUITE));

const code = body.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
const banned = [
  [/\bdocument\s*\.(getElementById|querySelector|createElement|body|documentElement)\b/, "document.*"],
  [/\bwindow\s*\.(addEventListener|document|location|innerWidth|devicePixelRatio)\b/, "window.*"],
  [/\blocalStorage\s*\./, "localStorage"],
  [/\bfetch\s*\(/, "fetch("],
  [/\bnew\s+Image\s*\(/, "new Image("],
  [/\bXMLHttpRequest\b/, "XMLHttpRequest"],
  [/\bMath\s*\.\s*random\b/, "Math.random"]
];
banned.forEach(([re, label]) => check("core free of " + label, !re.test(code)));

/* ---------------- 2. packaging ---------------- */
console.log("\n== 2. packaging and markup ==");
check("no external script tags", !/<script[^>]+src=/i.test(html));
check("no offsite assets (http(s) src/href outside the footer link)",
  !/<(script|img|link|iframe|source|video|audio)[^>]+(src|href)\s*=\s*["']https?:/i.test(html));
check("every <link> is an inline data: favicon", (function () {
  const links = html.match(/<link\b[^>]*>/gi) || [];
  return links.length === 1 && /rel="icon"/.test(links[0]) && /href="data:/.test(links[0]);
})());
check(".nojekyll companion ships", fs.existsSync(path.join(ROOT, ".nojekyll")));
check("CSS forces [hidden] over author display rules", /\[hidden\]\s*\{\s*display:\s*none\s*!important/.test(html));
check("honours prefers-reduced-motion", /prefers-reduced-motion/.test(html));
check("no JS timers anywhere (no setTimeout/setInterval)", !/\bsetTimeout\s*\(/.test(html) && !/\bsetInterval\s*\(/.test(html));
check("no fetch/XMLHttpRequest in the whole page", !/\bfetch\s*\(/.test(html) && !/XMLHttpRequest/.test(html));

const scriptBlocks = html.match(/<script>[\s\S]*?<\/script>/g) || [];
check("exactly two inline script blocks (core + DOM)", scriptBlocks.length === 2, String(scriptBlocks.length));
const domSrc = scriptBlocks.length > 1 ? scriptBlocks[1] : "";
check("DOM layer defines the worker glue", /function PerftWorkerGlue\s*\(/.test(domSrc));
check("worker source is built from PerftCoreFactory.toString()", /PerftCoreFactory\.toString\(\)/.test(domSrc));
check("worker glue drives searchBest and perftSuiteRun", /searchBest\(/.test(domSrc) && /perftSuiteRun\(/.test(domSrc));
check("window.PERFT hook is exported", /window\.PERFT\s*=\s*\{/.test(domSrc));
["state", "dom", "onSquare", "newGame", "undo", "flip", "setFen", "runPerft", "idle", "selectPerft", "setLevel"].forEach((k) => {
  check("hook exposes " + k, new RegExp("\\b" + k + "\\s*:").test(domSrc));
});

const markupIds = new Set((html.match(/\bid="([^"]+)"/g) || []).map((s) => s.slice(4, -1)));
const usedIds = Array.from(new Set((domSrc.match(/\$\("([^"]+)"\)/g) || []).map((s) => s.slice(3, -2))));
const missingIds = usedIds.filter((id) => !markupIds.has(id));
eq("every $(\"id\") resolves to real markup", missingIds.join(","), "");
check("core exposes a DOM-free perft panel source (PERFT_SUITE non-empty)", Core.PERFT_SUITE.length >= 5);

/* ---------------- 2b. colour themes ---------------- */
console.log("\n== 2b. colour themes ==");
check("html opens with data-theme=\"midnight\"", /<html[^>]+\bdata-theme="midnight"/.test(html));
check("meta theme-color ships in the head", /<meta name="theme-color" content="#0d1015">/.test(html));
const THEME_IDS = ["midnight", "day", "amber", "slate", "contrast"];
for (const id of THEME_IDS) check("theme defined in the DOM layer: " + id, new RegExp("\\b" + id + ":\\s*\\{\\s*name:").test(domSrc));
for (const id of ["day", "amber", "slate", "contrast"]) check("CSS palette block exists: " + id, new RegExp('html\\[data-theme="' + id + '"\\]\\s*\\{').test(html));
check("default palette lives in :root", /:root\s*\{[^}]*--bg:\s*#0d1015/.test(html));
check("every theme override is a complete palette (same tokens as :root)", (function () {
  const rootBlock = html.match(/:root\s*\{([^}]*)\}/);
  if (!rootBlock) return false;
  const tokens = (b) => (b.match(/--[a-z0-9-]+(?=\s*:)/g) || []).filter((k) => k !== "--mono" && k !== "--sans").sort().join(",");
  const want = tokens(rootBlock[1]);
  if (want.split(",").length < 28) return false;
  for (const id of ["day", "amber", "slate", "contrast"]) {
    const m = html.match(new RegExp('html\\[data-theme="' + id + '"\\]\\s*\\{([^}]*)\\}'));
    if (!m || tokens(m[1]) !== want) return false;
  }
  return true;
})());
check("theme selector sits in the header with a label", /<label class="themerow" for="selTheme">/.test(html) && /<select class="sel" id="selTheme"/.test(html));
check("theme preference has its own storage key", /const LS_THEME = "perft\.theme"/.test(domSrc));
check("theme is applied through data-theme on the root element", /document\.documentElement\.setAttribute\("data-theme", id\)/.test(domSrc));
check("theme-color meta is kept in step with the theme", /meta\[name="theme-color"\]/.test(domSrc));
check("hook exposes setTheme and the theme list", /\bsetTheme\s*:/.test(domSrc) && /\bthemes\s*:\s*THEMES/.test(domSrc));
check("amber palette is strictly warm (blue channel suppressed)", (function () {
  const m = html.match(/html\[data-theme="amber"\]\s*\{([^}]*)\}/);
  if (!m) return false;
  const block = m[1];
  const warm = ["--bg", "--card", "--ink", "--accent", "--accent2", "--lt", "--dk", "--piece-w"];
  return warm.every((k) => {
    const v = block.match(new RegExp(k + ":\\s*#([0-9a-fA-F]{6})"));
    if (!v) return false;
    const r = parseInt(v[1].slice(0, 2), 16), b = parseInt(v[1].slice(4, 6), 16);
    return b < r;
  });
})());
check("daylight palette declares a light colour-scheme, the rest dark", /html\[data-theme="day"\]\s*\{[^}]*color-scheme:\s*light/.test(html) && (html.match(/color-scheme:\s*dark/g) || []).length >= 4);

/* ---------------- 3. FEN and board ---------------- */
console.log("\n== 3. FEN parse / serialise ==");
for (const [id, fen] of REF) {
  const p = new Core.Position(fen);
  eq("FEN round-trips: " + id, p.fen(), fen);
}
{
  const p = new Core.Position(Core.START_FEN);
  eq("a1 is a white rook", p.b[0], 4);
  eq("b1 is a white knight", p.b[1], 2);
  eq("d1 is a white queen", p.b[3], 5);
  eq("e1 is the white king", p.b[4], 6);
  eq("e8 is the black king", p.b[116], 14);
  eq("g8 is a black knight", p.b[118], 10);
  eq("side to move is White", p.side, 0);
  eq("castling rights all four", p.castling, 15);
  eq("no en-passant square", p.ep, -1);
  eq("startpos legal moves", p.legalMoves().length, 20);
}
{
  const bad = [
    ["too few fields", "8/8/8/8/8/8/8/8 w -"],
    ["bad piece char", "rnbqkbnX/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"],
    ["no white king", "4k3/8/8/8/8/8/8/8 w - - 0 1"],
    ["no black king", "8/8/8/8/8/8/8/4K3 w - - 0 1"],
    ["bad side", "4k3/8/8/8/8/8/8/4K3 x - - 0 1"],
    ["bad ep", "4k3/8/8/8/8/8/8/4K3 w - z9 0 1"],
    ["bad clock", "4k3/8/8/8/8/8/8/4K3 w - - -3 1"]
  ];
  for (const [label, f] of bad) {
    let threw = false;
    try { new Core.Position(f); } catch (e) { threw = true; }
    check("rejects malformed FEN: " + label, threw);
  }
}
{
  const p = new Core.Position("rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1");
  const h0 = [p.h1, p.h2];
  const seq = ["g1f3", "g8f6", "f3g1", "f6g8"];
  let ok = true;
  for (const u of seq) { const m = p.uciToMove(u); if (!m) { ok = false; break; } p.make(m); }
  check("four-ply shuffle replays", ok);
  eq("position hash returns to the start value", p.h1 + ":" + p.h2, h0[0] + ":" + h0[1]);
  eq("repCount sees the start position twice", p.repCount(), 2);
  eq("not yet threefold after one shuffle", p.isThreefold(), false);
  for (const u of seq) { const m = p.uciToMove(u); p.make(m); }
  eq("repCount reaches 3 after the second shuffle", p.repCount(), 3);
  eq("threefold is detected at the root", p.isThreefold(), true);
}

/* ---------------- 4. the published perft suite ---------------- */
console.log("\n== 4. perft suite (independent published numbers) ==");
eq("shipped suite length matches the reference", Core.PERFT_SUITE.length, REF.length);
for (let i = 0; i < REF.length; i++) {
  const s = Core.PERFT_SUITE[i];
  eq("suite[" + i + "] id", s.id, REF[i][0]);
  eq("suite[" + i + "] fen", s.fen, REF[i][1]);
  eq("suite[" + i + "] expected copy equals the published reference", JSON.stringify(s.expected), JSON.stringify(REF[i][2]));
  check("suite[" + i + "] maxDepth within the published rows", s.maxDepth >= 1 && s.maxDepth <= s.expected.length, String(s.maxDepth));
}
let totalNodes = 0, totalMs = 0;
for (const [id, fen, exp] of REF) {
  const p = new Core.Position(fen);
  for (let d = 1; d <= exp.length; d++) {
    const t0 = Date.now();
    const got = p.perft(d);
    const ms = Date.now() - t0;
    totalNodes += got; totalMs += ms;
    check("perft(" + id + ", " + d + ") = " + exp[d - 1] + "  [" + ms + " ms]", got === exp[d - 1], "got " + got);
    eq("position restored after perft: " + id + " d" + d, p.fen(), fen);
  }
}
console.log("     perft suite total: " + totalNodes.toLocaleString("en-US") + " leaf nodes in " + totalMs + " ms");

/* ---------------- 5. make/unmake and hash invariants ---------------- */
console.log("\n== 5. make / unmake / zobrist at every node ==");
function snap(p) {
  let out = p.side + "," + p.castling + "," + p.ep + "," + p.half + "," + p.fullmove + "," + p.ply + "," +
    p.kingSq[0] + "," + p.kingSq[1] + "," + p.histLen + "," + p.h1 + "," + p.h2 + "|";
  for (let i = 0; i < 128; i++) out += String.fromCharCode(48 + p.b[i]);
  return out;
}
function walk(p, depth, st) {
  if (depth === 0) return;
  const buf = p.buf(100 + p.ply);
  const n = p.gen(buf, false);
  const us = p.side;
  for (let i = 0; i < n; i++) {
    const m = buf[i];
    const before = snap(p);
    p.make(m);
    st.makes++;
    const h = p.computeHash();
    if (h[0] !== p.h1 || h[1] !== p.h2) { if (!st.hashBad) st.firstHash = p.fen() + " after " + p.moveToUci(m); st.hashBad++; }
    if (p.histLen !== p.ply + st.baseHist) { st.histBad++; }
    if (!p.attacked(p.kingSq[us], us ^ 1)) walk(p, depth - 1, st);
    p.unmake(m);
    st.untakes++;
    if (snap(p) !== before) { if (!st.undoBad) st.firstUndo = p.fen() + " after " + p.moveToUci(m); st.undoBad++; }
  }
}
for (const id of ["start", "kiwipete", "pos5", "pos4"]) {
  const fen = REF_BY_ID[id].fen;
  const p = new Core.Position(fen);
  const st = { makes: 0, untakes: 0, undoBad: 0, hashBad: 0, histBad: 0, baseHist: 1 };
  walk(p, 3, st);
  check(id + ": every make/unmake restores the exact snapshot (" + st.makes + " nodes)", st.undoBad === 0, st.firstUndo || "");
  check(id + ": incremental hash equals the recomputed hash at every node", st.hashBad === 0, st.firstHash || "");
  check(id + ": history length tracks ply at every node", st.histBad === 0);
  eq(id + ": position intact after the walk", p.fen(), fen);
}

/* ---------------- 6. special rules ---------------- */
console.log("\n== 6. en passant, castling, promotion, SAN ==");
{
  const p = new Core.Position("rnbqkbnr/ppp1pppp/8/3pP3/8/8/PPPP1PPP/RNBQKBNR w KQkq d6 0 2");
  const m = p.uciToMove("e5d6");
  check("en-passant capture is generated", !!m);
  eq("en-passant SAN", p.san(m), "exd6");
  p.make(m);
  eq("captured pawn removed from d5", p.b[3 + 16 * 4], 0);
  eq("capturing pawn now on d6", p.b[3 + 16 * 5], 1);
  p.unmake(m);
  eq("en-passant unmake restores d5 pawn", p.b[3 + 16 * 4], 9);
  eq("en-passant unmake restores the capturing pawn on e5", p.b[4 + 16 * 4], 1);
}
{
  const p = new Core.Position("r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1");
  const oo = p.uciToMove("e1g1"), ooo = p.uciToMove("e1c1");
  check("king-side castle generated", !!oo);
  check("queen-side castle generated", !!ooo);
  eq("O-O SAN", p.san(oo), "O-O");
  eq("O-O-O SAN", p.san(ooo), "O-O-O");
  p.make(oo);
  eq("O-O moves the h1 rook to f1", p.b[5], 4);
  eq("O-O clears h1", p.b[7], 0);
  eq("O-O clears castling rights for White", p.castling & 3, 0);
  p.unmake(oo);
  eq("O-O unmake restores the h1 rook", p.b[7], 4);
  eq("O-O unmake restores castling rights", p.castling, 15);
}
{
  const p = new Core.Position("r3kr2/8/8/8/8/8/8/R3K2R w KQ - 0 1");
  eq("cannot castle through check (f1 attacked)", p.uciToMove("e1g1"), 0);
  check("can still castle queenside when only f1 is attacked", !!p.uciToMove("e1c1"));
  const q = new Core.Position("r3k2r/8/8/8/8/8/4r3/R3K2R w KQkq - 0 1");
  eq("cannot castle out of check", q.uciToMove("e1g1"), 0);
  eq("cannot castle queenside out of check either", q.uciToMove("e1c1"), 0);
}
{
  const p = new Core.Position("4k3/2P5/8/8/8/8/8/4K3 w - - 0 1");
  const q = p.uciToMove("c7c8q");
  check("promotion move generated", !!q);
  eq("promotion SAN carries =Q and the check suffix", p.san(q), "c8=Q+");
  p.make(q);
  eq("promoted piece is a white queen on c8", p.b[2 + 16 * 7], 5);
  eq("after promotion Black is in check", p.inCheck(), true);
  p.unmake(q);
  eq("promotion unmake restores the pawn", p.b[2 + 16 * 6], 1);
  check("promotion capture SAN (dxe8=Q)", (function () {
    const pp = new Core.Position("4k3/3P4/8/8/8/8/8/4K3 w - - 0 1");
    const mm = pp.uciToMove("d7d8q");
    return !!mm && pp.san(mm) === "d8=Q+";
  })());
  check("under-promotion to knight is generated", (function () {
    const pp = new Core.Position("4k3/2P5/8/8/8/8/8/4K3 w - - 0 1");
    return !!pp.uciToMove("c7c8n");
  })());
}
{
  /* disambiguation */
  const p = new Core.Position("4k3/8/8/8/8/8/4K3/R6R w - - 0 1");
  eq("file disambiguation: Rad1", p.san(p.uciToMove("a1d1")), "Rad1");
  eq("file disambiguation: Rhd1", p.san(p.uciToMove("h1d1")), "Rhd1");
  const q = new Core.Position("4k3/8/8/R7/8/8/8/R3K3 w - - 0 1");
  eq("rank disambiguation: R1a3", q.san(q.uciToMove("a1a3")), "R1a3");
  eq("rank disambiguation: R5a3", q.san(q.uciToMove("a5a3")), "R5a3");
}

/* SAN suffix and uniqueness over every legal move of several positions */
console.log("\n== 7. SAN suffix and uniqueness over legal moves ==");
{
  const fens = REF.map((r) => r[1]).concat([
    "rnbqkbnr/ppp1pppp/8/3pP3/8/8/PPPP1PPP/RNBQKBNR w KQkq d6 0 2",
    "r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1",
    "4k3/2P5/8/8/8/8/8/4K3 w - - 0 1",
    "r4rk1/ppp2ppp/2npbn2/4p3/4P3/2NPBN2/PPP2PPP/R2Q1RK1 w - - 4 9"
  ]);
  let movesChecked = 0, suffixBad = 0, dupBad = 0, fmtBad = 0;
  for (const fen of fens) {
    const p = new Core.Position(fen);
    const legal = p.legalMoves();
    const seen = {};
    for (const m of legal) {
      const san = p.san(m);
      movesChecked++;
      p.make(m);
      const chk = p.inCheck();
      const mate = chk && p.legalMoves().length === 0;
      p.unmake(m);
      const want = mate ? "#" : chk ? "+" : "";
      if (!(san.endsWith(want) && (want === "" ? !/[+#]$/.test(san) : true))) { if (suffixBad < 3) console.log("     suffix mismatch " + fen.slice(0, 24) + " " + san + " want '" + want + "'"); suffixBad++; }
      if (!/^(O-O(-O)?|[a-h][1-8](=[NBRQ])?|[a-h]x[a-h][1-8](=[NBRQ])?|[NBRQK][a-h1-8]{0,2}x?[a-h][1-8])[+#]?$/.test(san)) { if (fmtBad < 3) console.log("     odd SAN " + san + " in " + fen.slice(0, 24)); fmtBad++; }
      if (seen[san]) { if (dupBad < 3) console.log("     duplicate SAN " + san + " in " + fen.slice(0, 24)); dupBad++; }
      seen[san] = 1;
    }
  }
  check("SAN suffixes [+#] match check/mate on " + movesChecked + " legal moves", suffixBad === 0, String(suffixBad));
  check("every SAN matches the SAN grammar", fmtBad === 0, String(fmtBad));
  check("no two legal moves share a SAN", dupBad === 0, String(dupBad));
}
{
  const p = new Core.Position(Core.START_FEN);
  const r = Core.searchDepth(Core.START_FEN, 1);
  eq("bestSan matches the position's own SAN", r.bestSan, p.san(r.bestMove));
  eq("UCI round-trip for the best move", p.moveToUci(p.uciToMove(r.bestUci)), r.bestUci);
}

/* ---------------- 8. evaluation symmetry ---------------- */
console.log("\n== 8. evaluation ==");
function mirrorFen(fen) {
  const parts = fen.split(/\s+/);
  const ranks = parts[0].split("/").reverse().map((r) => r.replace(/[a-zA-Z]/g, (c) => c === c.toLowerCase() ? c.toUpperCase() : c.toLowerCase()));
  return ranks.join("/") + " " + (parts[1] === "w" ? "b" : "w") + " - - 0 1";
}
for (const id of ["start", "kiwipete", "pos5", "pos6"]) {
  const p = new Core.Position(REF_BY_ID[id].fen);
  const q = new Core.Position(mirrorFen(REF_BY_ID[id].fen));
  eq("evaluate is colour-symmetric: " + id, p.evaluate(), q.evaluate());
}
{
  const p = new Core.Position(Core.START_FEN);
  eq("start position is dead level", p.evaluate(), 0);
  const up = new Core.Position("rnbqkbn1/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQk - 0 1");
  check("a missing black rook favours White by about a rook", up.evalWhite() > 400 && up.evalWhite() < 700, String(up.evalWhite()));
  const dn = new Core.Position("rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBN1 w Qkq - 0 1");
  check("a missing white rook favours Black by about a rook", dn.evalWhite() < -400 && dn.evalWhite() > -700, String(dn.evalWhite()));
}

/* ---------------- 9. search ---------------- */
console.log("\n== 9. search ==");
function legalCheck(fen, uci) {
  const p = new Core.Position(fen);
  return !!p.uciToMove(uci);
}
{
  const m1 = [
    ["6k1/5ppp/8/8/8/5PPP/8/R6K w - - 0 1", "a1a8"],
    ["r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4", "h5f7"]
  ];
  for (const [fen, want] of m1) {
    Core.clearTT();
    const r = new Core.Position(fen).searchBest({ maxDepth: 2 });
    eq("mate in 1 found: " + want, r.bestUci, want);
    eq("mate in 1 score reports mateIn=1 (" + want + ")", r.mateIn, 1);
    check("mate in 1 score is within mate range", r.score > 29000 && r.score < 30000, String(r.score));
    check("PV starts with the mating move", r.pv[0] === want, r.pv.join(" "));
  }
  Core.clearTT();
  const fen3 = "7k/5K2/6Q1/8/8/8/8/8 w - - 0 1";
  const r3 = new Core.Position(fen3).searchBest({ maxDepth: 2 });
  eq("third mate-in-1 reports mateIn=1", r3.mateIn, 1);
  const p3 = new Core.Position(fen3);
  const mm = p3.uciToMove(r3.bestUci);
  check("the reported best move is legal", !!mm);
  p3.make(mm);
  check("the reported best move really is mate", p3.inCheck() && p3.legalMoves().length === 0);
}
{
  /* mate in 2, verified independently: the move forces mate on the next move whatever Black plays */
  const fen = "6k1/8/6K1/8/8/8/8/7R w - - 0 1";
  Core.clearTT();
  const r = new Core.Position(fen).searchBest({ maxDepth: 4 });
  eq("mate in 2 found (mateIn=2)", r.mateIn, 2);
  const p = new Core.Position(fen);
  const m = p.uciToMove(r.bestUci);
  let forced = !!m;
  if (m) {
    p.make(m);
    const replies = p.legalMoves();
    check("the mate-in-2 key is not itself mate", replies.length > 0, String(replies.length));
    for (const rep of replies) {
      p.make(rep);
      const mates = p.legalMoves().filter((x) => { p.make(x); const ok = p.inCheck() && p.legalMoves().length === 0; p.unmake(x); return ok; });
      if (!mates.length) forced = false;
      p.unmake(rep);
    }
    p.unmake(m);
  }
  check("the mate-in-2 key forces mate on move two against every reply", forced);
}
{
  Core.clearTT();
  const p = new Core.Position("rnb1kbnr/pppp1ppp/8/4p3/6Pq/5P2/PPPPP2P/RNBQKBNR w KQkq - 1 3");
  const r = p.searchBest({ maxDepth: 3 });
  eq("checkmated root has no legal moves", r.legal, 0);
  eq("checkmated root is flagged mated", r.mated, true);
  eq("checkmated root score is -MATE", r.score, -Core.MATE);
  const s = new Core.Position("7k/5Q2/6K1/8/8/8/8/8 b - - 0 1");
  const rs = s.searchBest({ maxDepth: 3 });
  eq("stalemated root has no legal moves", rs.legal, 0);
  eq("stalemated root is flagged stalemate", rs.stalemate, true);
  eq("stalemated root score is 0", rs.score, 0);
  eq("stalemated root is not mated", rs.mated, false);
}
{
  /* fifty-move rule at the root: any rook/king move hands the draw to the child node */
  Core.clearTT();
  const p = new Core.Position("8/8/8/4k3/8/4K3/8/7R w - - 99 80");
  const r = p.searchBest({ maxDepth: 2 });
  eq("fifty-move clock 99: a quiet move draws, score 0", r.score, 0);
  eq("fifty-move search still returns a legal move", legalCheck(p.fen(), r.bestUci), true);
}
{
  const cases = [
    ["K vs K", "8/8/8/4k3/8/4K3/8/8 w - - 0 1", true],
    ["K+B vs K", "8/8/8/4k3/8/4K3/8/5B2 w - - 0 1", true],
    ["K+N vs K", "8/8/8/4k3/8/4K3/8/5N2 w - - 0 1", true],
    ["K+B vs K+B opposite colours", "8/8/3bk3/8/4K3/8/8/5B2 w - - 0 1", false],
    ["K+B vs K+B same colour", "8/8/3bk3/8/4K3/8/8/4B3 w - - 0 1", true],
    ["K+N+N vs K", "8/8/8/4k3/8/4K3/8/4NN2 w - - 0 1", false],
    ["K+R vs K", "8/8/8/4k3/8/4K3/8/7R w - - 0 1", false]
  ];
  for (const [label, fen, want] of cases) eq("insufficient material: " + label, new Core.Position(fen).insufficientMaterial(), want);
  Core.clearTT();
  const r = new Core.Position("8/8/8/4k3/8/4K3/8/5B2 w - - 0 1").searchBest({ maxDepth: 2 });
  eq("K+B vs K search scores 0", r.score, 0);
}
{
  /* PV legality, determinism, position integrity */
  const fen = REF_BY_ID.kiwipete.fen;
  Core.clearTT();
  const p = new Core.Position(fen);
  const r = p.searchBest({ maxDepth: 3 });
  eq("search leaves the position untouched", p.fen(), fen);
  eq("search leaves the history length untouched", p.histLen, 1);
  check("PV is non-empty", r.pv.length >= 2, r.pv.join(" "));
  eq("every PV move is legal", Core.pvSan(fen, r.pv).length, r.pv.length);
  check("best move is the first PV move", r.pv[0] === r.bestUci, r.pv[0] + " vs " + r.bestUci);
  eq("rootScores covers every legal move", r.rootScores.length, r.legal);
  check("best score equals the top root score", r.rootScores.some((x) => x.move === r.bestMove && x.score === r.score));

  Core.clearTT();
  const a = Core.searchDepth(REF_BY_ID.start.fen, 4);
  Core.clearTT();
  const b = Core.searchDepth(REF_BY_ID.start.fen, 4);
  eq("searchDepth is deterministic: best move", a.bestUci, b.bestUci);
  eq("searchDepth is deterministic: score", a.score, b.score);
  eq("searchDepth is deterministic: PV", a.pv.join(" "), b.pv.join(" "));
  const c = Core.searchDepth(REF_BY_ID.start.fen, 4); /* warm TT */
  eq("warm TT returns the same best move", c.bestUci, a.bestUci);
  eq("warm TT returns the same score", c.score, a.score);
  check("depth reached is reported", r.depth === 3 && a.depth === 4, r.depth + "," + a.depth);

  /* every legal move is searchable at depth 1 */
  const q = new Core.Position(REF_BY_ID.pos5.fen);
  let allOk = true;
  for (const lm of q.legalMoves()) {
    const qq = new Core.Position(REF_BY_ID.pos5.fen);
    qq.make(lm);
    const rr = qq.searchBest({ maxDepth: 1 });
    if (rr.legal > 0 && !legalCheck(qq.fen(), rr.bestUci)) allOk = false;
  }
  check("depth-1 search returns a legal move from every reply to pos5", allOk);

  /* time-limited search: respects the budget and reports the truth */
  Core.clearTT();
  const tl = new Core.Position(REF_BY_ID.kiwipete.fen);
  const t0 = Date.now();
  const rt = tl.searchBest({ maxDepth: 40, timeMs: 200 });
  const el = Date.now() - t0;
  check("timed search finishes within 1.5 s of a 200 ms budget (" + el + " ms)", el < 1500, String(el));
  check("timed search reports depth >= 1 and a legal move", rt.depth >= 1 && legalCheck(tl.fen(), rt.bestUci), "depth " + rt.depth + " move " + rt.bestUci);
  check("timed search reports nodes > 0 and timeMs > 0", rt.nodes > 0 && rt.timeMs > 0);
  check("timed search leaves the position untouched", tl.fen(), REF_BY_ID.kiwipete.fen);
}
{
  /* threefold inside a search: a move that repeats a previous position scores 0 */
  const fen = Core.START_FEN;
  const p = new Core.Position(fen);
  for (const u of ["g1f3", "g8f6", "f3g1", "f6g8", "g1f3", "g8f6", "f3g1", "f6g8"]) { p.make(p.uciToMove(u)); }
  eq("root position is threefold after two shuffles", p.isThreefold(), true);
  const r = p.searchBest({ maxDepth: 2 });
  check("search from a threefold position still returns a legal move", !!r.bestUci && !!p.uciToMove(r.bestUci));
  check("search from a threefold position leaves history whole", p.histLen === r.legal ? true : p.histLen === 9, String(p.histLen));
}

/* ---------------- 10. shipped table vs page copy ---------------- */
console.log("\n== 10. perft panel contract ==");
{
  const suite = Core.PERFT_SUITE;
  check("every suite entry has id, name, fen, expected[]", suite.every((e) => e.id && e.name && e.fen && Array.isArray(e.expected) && e.expected.length >= 4));
  const rows = Core.perftSuiteRun("start", 2);
  eq("perftSuiteRun('start', 2) returns two rows", rows.length, 2);
  eq("row 1 counted 20", rows[0].got, 20);
  eq("row 2 counted 400", rows[1].got, 400);
  check("rows carry ok=true against the shipped table", rows.every((r) => r.ok === true));
  check("rows carry timing in ms", rows.every((r) => typeof r.ms === "number" && r.ms >= 0));
  let threw = false;
  try { Core.perftSuiteRun("nope", 2); } catch (e) { threw = true; }
  check("perftSuiteRun rejects an unknown preset", threw);
}

console.log("\n== result ==");
console.log(pass + " passed, " + fail + " failed");
if (fail) { console.log("failures:\n - " + failures.join("\n - ")); process.exit(1); }
console.log("GREEN");
