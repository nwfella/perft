/* PERFT — tier-2 gate: a real Chrome, driven over CDP.
   No puppeteer, no dependencies. Run: node scripts/browser_check.js [--url=...]
   Exit 0 only when every assertion passes and the console stayed clean. */
"use strict";
const path = require("path");
const fs = require("fs");
const { withPage, sleep } = require("./cdp");

const here = path.join(__dirname, "..");
const arg = process.argv.find((a) => a.startsWith("--url="));
const DEFAULT_URL = "file:///" + path.join(here, "index.html").replace(/\\/g, "/");
const URL = arg ? arg.slice(6) : DEFAULT_URL;
const SHOTS = path.join(here, "screenshots");
fs.mkdirSync(SHOTS, { recursive: true });
console.log((arg ? "GATING LIVE: " : "GATING LOCAL: ") + URL);

let pass = 0, fail = 0;
const failures = [];
function check(name, cond, detail) {
  if (cond) pass++; else { fail++; failures.push(name + (detail ? "  [" + detail + "]" : "")); }
  console.log((cond ? "ok    " : "FAIL  ") + name + (!cond && detail ? "   " + detail : ""));
}
function eq(name, a, b) { check(name, a === b, "got " + JSON.stringify(a) + " want " + JSON.stringify(b)); }

const START_FEN = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
const sqOf = (name) => "abcdefgh".indexOf(name[0]) + 16 * (+name[1] - 1);
const J = (api, body) => api.evaluate("(() => {" + body + "})()");

async function clickSq(api, name) {
  const sq = sqOf(name);
  const pt = await J(api, "const el=document.querySelector('#board .sq[data-sq=\"" + sq + "\"]'); if(!el) return null; el.scrollIntoView({block:'center'}); const r=el.getBoundingClientRect(); return {x:r.left+r.width/2, y:r.top+r.height/2};");
  if (!pt) throw new Error("no square " + name);
  await api.send("Input.dispatchMouseEvent", { type: "mousePressed", x: pt.x, y: pt.y, button: "left", clickCount: 1 });
  await api.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: pt.x, y: pt.y, button: "left", clickCount: 1 });
  await sleep(110);
}
async function clickBtn(api, id) {
  await J(api, "const el=document.getElementById('" + id + "'); if(!el) return 'missing'; el.click(); return 'ok';");
  await sleep(90);
}
async function setSelect(api, id, value) {
  await J(api, "const el=document.getElementById('" + id + "'); el.value='" + value + "'; el.dispatchEvent(new Event('change',{bubbles:true})); return el.value;");
  await sleep(80);
}
async function setFenBox(api, text) {
  await J(api, "const el=document.getElementById('fenBox'); el.focus(); el.value=" + JSON.stringify(text) + "; return true;");
}
/* Reload and wait for the app to be READY before reading anything: over a real
   network the first paint can land after any fixed sleep the harness picked. */
const READY_EXPR = "(() => { const h=window.PERFT, p=document.getElementById('perftPreset'); return !!(h && p && p.options.length >= 5 && document.querySelectorAll('#board .sq').length === 64); })()";
async function reloadReady(api, wait = 500) {
  await api.reload(wait);
  return api.poll(READY_EXPR, 20000);
}
async function waitReady(api) {
  return api.poll(READY_EXPR, 20000);
}

(async () => {
  console.log("== tier 2: real browser ==");

  await withPage({ url: URL, width: 1280, height: 1000, dpr: 1, mobile: false, waitMs: 1500 }, async (api) => {
    console.log("     launch attempt: " + api.attempt);
    eq("gate ran on the first launch attempt (no silent retry)", api.attempt, 1);

    /* start from a clean save: the live site may carry one across runs */
    await J(api, "try{localStorage.removeItem('perft.v1');localStorage.removeItem('perft.theme');}catch(e){} return true;");
    const ready1 = await reloadReady(api);
    check("app boots and becomes ready after the reload", ready1 === true);

    /* ---------------- boot ---------------- */
    const boot = await J(api, "const P=window.PERFT; if(!P) return {hook:false}; return {hook:true, state:P.state(), dom:P.dom(), title:document.title, presets:[...document.getElementById('perftPreset').options].map(o=>o.value), levels:[...document.getElementById('selLevel').options].map(o=>o.value), themes:[...document.getElementById('selTheme').options].map(o=>o.value)};");
    check("page boots with the PERFT hook", boot.hook === true);
    eq("title is PERFT", /PERFT/.test(boot.title), true);
    check("no console errors or exceptions at boot", api.errors.length === 0, api.errors.join(" | "));
    eq("board renders 64 squares", boot.dom.squares, 64);
    eq("board renders 32 pieces", boot.dom.pieces, 32);
    eq("fresh profile starts at the initial position", boot.state.fen, START_FEN);
    eq("status reads Your move", boot.dom.status, "Your move");
    check("sub-line names the side and level", /White/.test(boot.dom.sub) && /Club/.test(boot.dom.sub), boot.dom.sub);
    eq("undo disabled with no moves", boot.dom.undoDisabled, true);
    eq("eval starts level at 0.00", boot.dom.evalText, "0.00");
    eq("eval bar starts at 50%", boot.dom.evalWidth, "50%");
    eq("promotion bar is hidden at boot", boot.dom.promoHidden, true);
    eq("level select shows level 2", boot.dom.levelValue, "2");
    eq("four engine levels offered", boot.levels.join(","), "1,2,3,4");
    check("perft presets include the four standard positions and the current-position option",
      ["start", "kiwipete", "pos3", "pos4", "pos5", "pos6", "current"].every((v) => boot.presets.indexOf(v) >= 0), boot.presets.join(","));
    eq("FEN box shows the live position", boot.dom.fenBox, START_FEN);
    eq("fresh boot uses the Midnight theme", boot.dom.theme, "midnight");
    eq("theme select shows Midnight", boot.dom.themeValue, "midnight");
    eq("five themes offered", boot.themes.join(","), "midnight,day,amber,slate,contrast");
    eq("theme-color meta matches Midnight", boot.dom.metaColor, "#0d1015");
    eq("first DOM square is a8 when not flipped", await J(api, "return +document.querySelector('#board .sq').dataset.sq;"), 112);

    /* hidden elements must really be invisible */
    const hiddenAudit = await J(api, "const bad=[]; document.querySelectorAll('[hidden]').forEach(el=>{const r=el.getBoundingClientRect(); if(r.width||r.height) bad.push(el.id||el.tagName);}); return {bad, n:document.querySelectorAll('[hidden]').length};");
    check("there is a hidden control to audit", hiddenAudit.n >= 1, String(hiddenAudit.n));
    eq("every [hidden] element has zero size", hiddenAudit.bad.length, 0);

    /* ---------------- play: real mouse clicks on the board ---------------- */
    console.log("\n-- playing as White --");
    await clickSq(api, "e2");
    const sel = await J(api, "const d=window.PERFT.dom(); return {selected:d.selected, targets:d.targets, status:d.status};");
    eq("clicking e2 selects the square", sel.selected, 1);
    eq("e2 shows its two pawn targets", sel.targets, 2);
    eq("selecting does not change the status", sel.status, "Your move");

    await clickSq(api, "e4");
    eq("clicking e4 plays the move", await J(api, "return window.PERFT.state().moves[0];"), "e2e4");
    const replied = await api.poll("(() => { const s=window.PERFT.state(); return !s.thinking && s.moves.length>=2; })()", 9000);
    check("engine replies to e4", replied === true);
    const after1 = await J(api, "const s=window.PERFT.state(), d=window.PERFT.dom(); return {moves:s.moves, sans:s.sans, side:s.side, thinking:s.thinking, fen:s.fen, status:d.status, sub:d.sub, movesDom:d.moves, fenBox:d.fenBox, pieces:d.pieces, evalText:d.evalText, evalWidth:d.evalWidth, roDepth:d.roDepth, roNodes:d.roNodes, roNps:d.roNps, roTime:d.roTime, roPv:d.roPv, lastMove:d.lastMove, undoDisabled:d.undoDisabled, lastSquares:document.querySelectorAll('#board .sq.last').length, e4:document.querySelector('#board .sq[data-sq=\"52\"]').innerHTML, e2:document.querySelector('#board .sq[data-sq=\"20\"]').innerHTML, sel:document.querySelectorAll('#board .sq.sel').length};");
    eq("two plies on the board after the reply", after1.moves.length, 2);
    eq("first SAN is e4", after1.sans[0], "e4");
    check("engine reply has a SAN", /^[a-hNBRQKO]/.test(after1.sans[1] || ""), after1.sans[1]);
    eq("move list shows both plies", after1.movesDom.join("|"), after1.sans.join("|"));
    eq("FEN box matches the live position", after1.fenBox, after1.fen);
    eq("it is White's (the human's) turn again", after1.side, 0);
    eq("status back to Your move", after1.status, "Your move");
    eq("no selection highlight left", after1.sel, 0);
    eq("32 pieces still on the board", after1.pieces, 32);
    check("e4 holds a white pawn glyph", /class="piece w"/.test(after1.e4) && /\u265F/.test(after1.e4) || /&#9819;|♟/.test(after1.e4), after1.e4.slice(0, 80));
    check("e2 is empty", !/class="piece/.test(after1.e2), after1.e2.slice(0, 80));
    eq("two squares carry the last-move highlight", after1.lastSquares, 2);
    check("last-move highlight is the engine's move", after1.lastMove && after1.lastMove.to !== 52 || after1.lastMove && after1.lastMove.from !== 20, JSON.stringify(after1.lastMove));
    check("engine reported a depth >= 1", /^[1-9]\d*$/.test(after1.roDepth), after1.roDepth);
    check("engine reported a node count", /^[1-9][\d,]*$/.test(after1.roNodes), after1.roNodes);
    check("engine reported nps", /^[\d.]+[kM]?$/.test(after1.roNps) && after1.roNps !== "0", after1.roNps);
    check("engine reported time", /^\d+\.\ds$/.test(after1.roTime), after1.roTime);
    check("PV is rendered in SAN", after1.roPv !== "–" && after1.roPv.length >= 2, after1.roPv);
    check("eval text is a signed score or mate", /^([+-]?\d+\.\d\d|[+-]M\d+)$/.test(after1.evalText), after1.evalText);
    const pct1 = parseFloat(after1.evalWidth);
    check("eval bar width is a percentage", pct1 >= 0 && pct1 <= 100, after1.evalWidth);
    eq("undo is enabled once moves exist", after1.undoDisabled, false);

    /* ---------------- streaming info at level 3 ---------------- */
    console.log("\n-- interest: live info while thinking --");
    await setSelect(api, "selLevel", "3");
    eq("level select changes state", await J(api, "return window.PERFT.state().level;"), 3);
    await clickBtn(api, "btnUndo");
    const und0 = await J(api, "const s=window.PERFT.state(), d=window.PERFT.dom(); return {moves:s.moves.length, fen:s.fen, undoDisabled:d.undoDisabled, status:d.status, pieces:d.pieces};");
    eq("undo returns to the start position", und0.fen, START_FEN);
    eq("undo clears the move list state", und0.moves, 0);
    eq("undo disables itself at move zero", und0.undoDisabled, true);
    eq("board is whole again", und0.pieces, 32);

    await clickSq(api, "d2");
    await clickSq(api, "d4");
    const depthSeen = await api.poll("(() => { const s=window.PERFT.state(); return s.thinking && s.info && s.info.depth >= 1 ? s.info.depth : 0; })()", 5000);
    check("info messages stream while the engine thinks", depthSeen >= 1, "depth " + depthSeen);
    const done3 = await api.poll("(() => { const s=window.PERFT.state(); return !s.thinking && s.moves.length>=2; })()", 9000);
    check("level-3 engine replies", done3 === true);
    const after3 = await J(api, "const s=window.PERFT.state(), d=window.PERFT.dom(); return {moves:s.moves, roDepth:d.roDepth, roNodes:d.roNodes, roPv:d.roPv, thinking:s.thinking};");
    check("level-3 search reached depth >= 2", +after3.roDepth >= 2, after3.roDepth);
    check("level-3 PV rendered", after3.roPv !== "–", after3.roPv);
    await setSelect(api, "selLevel", "2");

    /* ---------------- new game as Black ---------------- */
    console.log("\n-- playing as Black --");
    await clickBtn(api, "btnNewBlack");
    const firstMove = await api.poll("(() => { const s=window.PERFT.state(); return !s.thinking && s.moves.length===1; })()", 9000);
    check("engine opens when the human plays Black", firstMove === true);
    const b1 = await J(api, "const s=window.PERFT.state(), d=window.PERFT.dom(); return {human:s.human, side:s.side, status:d.status, sub:d.sub, fen:s.fen, lastMove:d.lastMove, lastSq:document.querySelector('#board .sq[data-sq=\"'+(window.PERFT.dom().lastMove && window.PERFT.dom().lastMove.to)+'\"]').className};");
    eq("human colour is Black", b1.human, 1);
    eq("it is Black's turn", b1.side, 1);
    eq("status reads Your move", b1.status, "Your move");
    check("sub-line says Black", /Black/.test(b1.sub), b1.sub);
    check("the engine's opening move is highlighted", /last/.test(b1.lastSq), b1.lastSq);

    await clickSq(api, "e7");
    eq("black e7 selectable", await J(api, "return window.PERFT.dom().targets;"), 2);
    await clickSq(api, "e5");
    eq("clicking e5 plays black's pawn", await J(api, "return window.PERFT.state().moves[1];"), "e7e5");
    const b2 = await api.poll("(() => { const s=window.PERFT.state(); return !s.thinking && s.moves.length>=3; })()", 9000);
    check("engine answers as White", b2 === true);
    const afterB = await J(api, "const s=window.PERFT.state(), d=window.PERFT.dom(); return {moves:s.moves.length, side:s.side, status:d.status, thinking:s.thinking};");
    eq("three plies played", afterB.moves, 3);
    eq("Black to move again", afterB.side, 1);
    eq("status Your move", afterB.status, "Your move");

    await clickBtn(api, "btnUndo");
    const undB = await J(api, "const s=window.PERFT.state(), d=window.PERFT.dom(); return {moves:s.moves.length, side:s.side, thinking:s.thinking, status:d.status, human:s.human};");
    eq("undo as Black leaves the engine's opening move", undB.moves, 1);
    eq("Black to move after undo", undB.side, 1);
    eq("undo does not start a search", undB.thinking, false);
    eq("status still Your move", undB.status, "Your move");

    /* ---------------- flip ---------------- */
    await clickBtn(api, "btnFlip");
    eq("flip puts h1 first", await J(api, "return +document.querySelector('#board .sq').dataset.sq;"), 7);
    eq("flip state is on", await J(api, "return window.PERFT.state().flipped;"), true);
    await clickBtn(api, "btnFlip");
    eq("flipping back puts a8 first", await J(api, "return +document.querySelector('#board .sq').dataset.sq;"), 112);
    eq("flip state is off", await J(api, "return window.PERFT.state().flipped;"), false);

    /* ---------------- FEN load: refusal then acceptance ---------------- */
    console.log("\n-- FEN box --");
    const fenBefore = await J(api, "return window.PERFT.state().fen;");
    await setFenBox(api, "this is not a fen");
    await clickBtn(api, "btnLoadFen");
    const badFen = await J(api, "return {msg:window.PERFT.dom().fenMsg, fen:window.PERFT.state().fen};");
    check("invalid FEN is refused with a visible message", /Not a valid FEN/.test(badFen.msg), badFen.msg);
    eq("invalid FEN leaves the position untouched", badFen.fen, fenBefore);
    check("refusing a FEN does not throw", api.errors.length === 0, api.errors.join(" | "));

    const MATE1 = "6k1/5ppp/8/8/8/5PPP/8/R6K w - - 0 1";
    await clickBtn(api, "btnNewWhite");
    await api.poll("(() => { return !window.PERFT.state().thinking; })()", 4000);
    await setFenBox(api, MATE1);
    await clickBtn(api, "btnLoadFen");
    const loaded = await J(api, "const s=window.PERFT.state(), d=window.PERFT.dom(); return {fen:s.fen, moves:s.moves.length, msg:d.fenMsg, status:d.status, undoDisabled:d.undoDisabled, result:s.result, pieces:d.pieces};");
    eq("valid FEN loads", loaded.fen, MATE1);
    eq("loading a FEN starts a fresh move list", loaded.moves, 0);
    eq("load is acknowledged", loaded.msg, "Loaded position.");
    eq("status Your move after load", loaded.status, "Your move");
    eq("position loaded correctly (9 pieces)", loaded.pieces, 9);
    eq("no result yet", loaded.result, null);

    await clickSq(api, "a1");
    eq("rook a1 selectable in the loaded position", await J(api, "return window.PERFT.dom().selected;"), 1);
    await clickSq(api, "a8");
    await sleep(150);
    const mate = await J(api, "const s=window.PERFT.state(), d=window.PERFT.dom(); return {result:s.result, status:d.status, sub:d.sub, sans:s.sans, moves:s.moves, chk:document.querySelectorAll('#board .sq.chk').length, kingSq:document.querySelector('#board .sq[data-sq=\"118\"]').className, thinking:s.thinking};");
    check("Ra8 is delivered and scored mate in 1", mate.sans[0] === "Ra8#", mate.sans.join(" "));
    eq("result kind is mate", mate.result && mate.result.kind, "mate");
    eq("winner is White", mate.result && mate.result.winner, 0);
    eq("status announces checkmate", mate.status, "Checkmate — White wins");
    eq("sub-line says you win", mate.sub, "You win.");
    check("mated king square is flagged", /chk/.test(mate.kingSq), mate.kingSq);
    eq("mate does not leave a search running", mate.thinking, false);

    await clickSq(api, "h2");
    eq("clicks are ignored after game over", await J(api, "return window.PERFT.state().moves.length;"), 1);
    eq("no selection after game over", await J(api, "return window.PERFT.dom().selected;"), 0);

    await clickBtn(api, "btnUndo");
    const undMate = await J(api, "const s=window.PERFT.state(), d=window.PERFT.dom(); return {result:s.result, fen:s.fen, status:d.status};");
    eq("undo after mate clears the result", undMate.result, null);
    eq("undo after mate restores the loaded position", undMate.fen, MATE1);
    eq("status back to Your move", undMate.status, "Your move");

    /* ---------------- promotion picker ---------------- */
    console.log("\n-- promotion --");
    const PROMO = "4k3/2P5/8/8/8/8/1p6/4K3 w - - 0 1";
    await setFenBox(api, PROMO);
    await clickBtn(api, "btnLoadFen");
    await clickSq(api, "c7");
    await clickSq(api, "c8");
    const promoOpen = await J(api, "const d=window.PERFT.dom(); return {hidden:d.promoHidden, moves:window.PERFT.state().moves.length, buttons:document.querySelectorAll('#promoBar button[data-promo]').length};");
    eq("promotion opens the promotion bar", promoOpen.hidden, false);
    eq("promotion does not commit a move by itself", promoOpen.moves, 0);
    eq("four promotion choices offered", promoOpen.buttons, 4);
    await J(api, "document.querySelector('#promoBar button[data-promo=\"2\"]').click(); return true;");
    await sleep(120);
    const afterPromo = await J(api, "const s=window.PERFT.state(), d=window.PERFT.dom(); return {moves:s.moves, sans:s.sans, hidden:d.promoHidden, c8:document.querySelector('#board .sq[data-sq=\"114\"]').innerHTML};");
    eq("under-promotion to knight is played as chosen", afterPromo.moves[0], "c7c8n");
    check("SAN records the under-promotion", /^c8=N/.test(afterPromo.sans[0] || ""), afterPromo.sans[0]);
    eq("promotion bar closes after the choice", afterPromo.hidden, true);
    check("c8 holds a white knight glyph", /class="piece w"/.test(afterPromo.c8) && (/\u265E/.test(afterPromo.c8) || /♞/.test(afterPromo.c8)), afterPromo.c8.slice(0, 90));
    const replyPromo = await api.poll("(() => { const s=window.PERFT.state(); return !s.thinking && s.moves.length>=2; })()", 9000);
    check("engine replies after promotion", replyPromo === true);

    /* ---------------- perft panel: the real buttons ---------------- */
    console.log("\n-- perft panel --");
    await clickBtn(api, "btnNewWhite");
    await api.poll("(() => { return !window.PERFT.state().thinking; })()", 4000);
    await setSelect(api, "perftPreset", "start");
    await setSelect(api, "perftDepth", "3");
    const disNow = await J(api, "const b=document.getElementById('btnPerft'); b.click(); return b.disabled;");
    check("run button disables the moment counting starts", disNow === true);
    const pDone = await api.poll("(() => { const d=window.PERFT.dom(); return !d.btnPerftDisabled && d.perftRows.length>=3; })()", 20000);
    check("start-position perft completes in the browser", pDone === true);
    const pStart = await J(api, "const d=window.PERFT.dom(); return {rows:d.perftRows, status:d.perftStatus};");
    eq("start perft returns three rows", pStart.rows.length, 3);
    eq("start d1 expected/counted/PASS", pStart.rows[0].depth + "/" + pStart.rows[0].expected + "/" + pStart.rows[0].got + "/" + pStart.rows[0].verdict, "1/20/20/PASS");
    eq("start d2 expected/counted/PASS", pStart.rows[1].depth + "/" + pStart.rows[1].expected + "/" + pStart.rows[1].got + "/" + pStart.rows[1].verdict, "2/400/400/PASS");
    eq("start d3 expected/counted/PASS", pStart.rows[2].depth + "/" + pStart.rows[2].expected + "/" + pStart.rows[2].got + "/" + pStart.rows[2].verdict, "3/8902/8902/PASS");
    check("start summary says all PASS with a node total", /all PASS/.test(pStart.status) && /9,322/.test(pStart.status), pStart.status);

    await setSelect(api, "perftPreset", "kiwipete");
    await setSelect(api, "perftDepth", "2");
    await clickBtn(api, "btnPerft");
    await api.poll("(() => { const d=window.PERFT.dom(); return !d.btnPerftDisabled && d.perftRows.length>=2 && d.perftRows[0].depth==='1'; })()", 20000);
    const pK = await J(api, "const d=window.PERFT.dom(); return {rows:d.perftRows, status:d.perftStatus};");
    eq("kiwipete d1 = 48 PASS", pK.rows[0].expected + "/" + pK.rows[0].got + "/" + pK.rows[0].verdict, "48/48/PASS");
    eq("kiwipete d2 = 2039 PASS", pK.rows[1].expected + "/" + pK.rows[1].got + "/" + pK.rows[1].verdict, "2039/2039/PASS");
    check("kiwipete summary says all PASS", /all PASS/.test(pK.status), pK.status);

    await setSelect(api, "perftPreset", "current");
    await setSelect(api, "perftDepth", "2");
    await clickBtn(api, "btnPerft");
    await api.poll("(() => { const d=window.PERFT.dom(); return !d.btnPerftDisabled && d.perftRows.length>=2 && d.perftRows[0].depth==='1'; })()", 20000);
    const pC = await J(api, "const d=window.PERFT.dom(); return {rows:d.perftRows, status:d.perftStatus};");
    eq("current-position mode counts d1 = 20", pC.rows[0].got + "/" + pC.rows[0].verdict + "/" + pC.rows[0].expected, "20/COUNTED/");
    eq("current-position mode counts d2 = 400", pC.rows[1].got + "/" + pC.rows[1].verdict, "400/COUNTED");
    check("current-position summary says counted", /counted/.test(pC.status), pC.status);

    /* depth options follow the preset (kiwipete has no 5-ply option here) */
    await setSelect(api, "perftPreset", "kiwipete");
    const kOpts = await J(api, "return [...document.getElementById('perftDepth').options].map(o=>o.value).join(',');");
    eq("kiwipete depth options stop at 4", kOpts, "1,2,3,4");
    await setSelect(api, "perftPreset", "current");
    const cOpts = await J(api, "return [...document.getElementById('perftDepth').options].map(o=>o.value).join(',');");
    eq("current-position depth options stop at 4", cOpts, "1,2,3,4");

    /* ---------------- persistence ---------------- */
    console.log("\n-- persistence --");
    await clickBtn(api, "btnNewWhite");
    await api.poll("(() => { return !window.PERFT.state().thinking; })()", 4000);
    await clickSq(api, "e2");
    await clickSq(api, "e4");
    const savedOk = await api.poll("(() => { const s=window.PERFT.state(); return !s.thinking && s.moves.length>=2; })()", 9000);
    check("game ready to be persisted", savedOk === true);
    const beforeReload = await J(api, "const s=window.PERFT.state(); return {moves:s.moves, fen:s.fen, sans:s.sans};");
    await reloadReady(api, 400);
    const afterReload = await J(api, "const s=window.PERFT.state(), d=window.PERFT.dom(); return {moves:s.moves, fen:s.fen, sans:s.sans, movesDom:d.moves, pieces:d.pieces, status:d.status, thinking:s.thinking, human:s.human, msg:d.fenMsg, undoDisabled:d.undoDisabled};");
    eq("reload restores the move list", JSON.stringify(afterReload.moves), JSON.stringify(beforeReload.moves));
    eq("reload restores the position", afterReload.fen, beforeReload.fen);
    eq("reload restores the rendered moves", JSON.stringify(afterReload.movesDom), JSON.stringify(beforeReload.sans));
    eq("reloaded board has 32 pieces", afterReload.pieces, 32);
    eq("reload does not launch a search (human to move)", afterReload.thinking, false);
    eq("status Your move after reload", afterReload.status, "Your move");
    eq("undo enabled after reload", afterReload.undoDisabled, false);
    check("restore is acknowledged in the FEN card", /Restored/.test(afterReload.msg), afterReload.msg);

    /* corrupt save is ignored, loudly in state, silently in the console */
    await J(api, "localStorage.setItem('perft.v1', '{not json'); return true;");
    await reloadReady(api, 400);
    const corrupt = await J(api, "const s=window.PERFT.state(), d=window.PERFT.dom(); return {fen:s.fen, moves:s.moves.length, pieces:d.pieces, errors:0};");
    eq("corrupt save boots to the initial position", corrupt.fen, START_FEN);
    eq("corrupt save leaves no moves", corrupt.moves, 0);
    eq("corrupt save still renders 32 pieces", corrupt.pieces, 32);
    check("corrupt save logs nothing", api.errors.length === 0, api.errors.join(" | "));

    await J(api, "localStorage.setItem('perft.v1', JSON.stringify({v:1,startFen:'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',moves:['e2e5','b1c3'],human:0,level:2,flipped:false})); return true;");
    await reloadReady(api, 400);
    const illegalSave = await J(api, "const s=window.PERFT.state(); return {fen:s.fen, moves:s.moves.length};");
    eq("a save containing an illegal move is rejected", illegalSave.fen, START_FEN);
    eq("rejected save leaves no moves", illegalSave.moves, 0);

    /* ---------------- colour themes ---------------- */
    console.log("\n-- colour themes --");
    const THEME_META = [
      ["midnight", "Midnight", "#0d1015", "dark"],
      ["day", "Daylight", "#f3efe4", "light"],
      ["amber", "Amber (low blue)", "#120d06", "dark"],
      ["slate", "Slate blue", "#0b1220", "dark"],
      ["contrast", "High contrast", "#000000", "dark"]
    ];
    function parseColor(css) {
      if (!css) return null;
      const m = String(css).match(/rgba?\(([^)]+)\)/);
      if (m) { const p = m[1].split(",").map((x) => parseFloat(x)); return [p[0], p[1], p[2]]; }
      const h = String(css).trim().replace("#", "");
      if (/^[0-9a-fA-F]{6}$/.test(h)) return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
      return null;
    }
    function relLum(css) {
      const c = parseColor(css);
      if (!c) return null;
      const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
      return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]);
    }
    function contrastOf(a, b) {
      const la = relLum(a), lb = relLum(b);
      if (la === null || lb === null) return 0;
      const hi = Math.max(la, lb), lo = Math.min(la, lb);
      return (hi + 0.05) / (lo + 0.05);
    }
    const palette = {};
    for (const [id, label, meta, scheme] of THEME_META) {
      await setSelect(api, "selTheme", id);
      await sleep(140);
      const pal = await J(api, "const rs=getComputedStyle(document.documentElement); const cs=getComputedStyle(document.body); const card=document.querySelector('.side .card'); const muted=document.getElementById('perftStatus'); const pv=document.getElementById('roPv'); const btn=document.getElementById('btnNewWhite'); const lt=document.querySelector('#board .sq.lt'); const dk=document.querySelector('#board .sq.dk'); const wp=document.querySelector('#board .piece.w'); const bp=document.querySelector('#board .piece.b'); const g=(n)=>rs.getPropertyValue(n).trim(); return {attr:document.documentElement.getAttribute('data-theme'), scheme:rs.colorScheme, bg:cs.backgroundColor, ink:cs.color, card:getComputedStyle(card).backgroundColor, muted:getComputedStyle(muted).color, accent2:getComputedStyle(pv).color, btnBg:getComputedStyle(btn).backgroundColor, btnFg:getComputedStyle(btn).color, lt:getComputedStyle(lt).backgroundColor, dk:getComputedStyle(dk).backgroundColor, pw:getComputedStyle(wp).color, pws:getComputedStyle(wp).webkitTextStrokeColor, pb:getComputedStyle(bp).color, meta:document.querySelector('meta[name=\"theme-color\"]').content, sel:document.getElementById('selTheme').value, good:g('--good'), bad:g('--bad'), warm:{bg:g('--bg'),card:g('--card'),ink:g('--ink'),muted:g('--muted'),accent:g('--accent'),accent2:g('--accent2'),lt:g('--lt'),dk:g('--dk'),pw:g('--piece-w')}};");
      eq(label + ": data-theme applied", pal.attr, id);
      eq(label + ": select shows the theme", pal.sel, id);
      eq(label + ": color-scheme", pal.scheme, scheme);
      eq(label + ": theme-color meta follows", pal.meta, meta);
      check(label + ": body text on page >= 7:1", contrastOf(pal.ink, pal.bg) >= 7, contrastOf(pal.ink, pal.bg).toFixed(2));
      check(label + ": muted text on card >= 4.5:1", contrastOf(pal.muted, pal.card) >= 4.5, contrastOf(pal.muted, pal.card).toFixed(2));
      check(label + ": PV accent on card >= 4.5:1", contrastOf(pal.accent2, pal.card) >= 4.5, contrastOf(pal.accent2, pal.card).toFixed(2));
      check(label + ": primary button label on accent >= 4.5:1", contrastOf(pal.btnFg, pal.btnBg) >= 4.5, contrastOf(pal.btnFg, pal.btnBg).toFixed(2));
      check(label + ": PASS colour on card >= 4.5:1", contrastOf(pal.good, pal.card) >= 4.5, contrastOf(pal.good, pal.card).toFixed(2));
      check(label + ": FAIL colour on card >= 4.5:1", contrastOf(pal.bad, pal.card) >= 4.5, contrastOf(pal.bad, pal.card).toFixed(2));
      check(label + ": light and dark squares distinct >= 1.9:1", contrastOf(pal.lt, pal.dk) >= 1.9, contrastOf(pal.lt, pal.dk).toFixed(2));
      check(label + ": white and black pieces distinct >= 7:1", contrastOf(pal.pw, pal.pb) >= 7, contrastOf(pal.pw, pal.pb).toFixed(2));
      check(label + ": white piece outline on fill >= 4.5:1", contrastOf(pal.pws, pal.pw) >= 4.5, contrastOf(pal.pws, pal.pw).toFixed(2));
      if (id === "amber") {
        const warmOk = ["bg", "card", "ink", "muted", "accent", "accent2", "lt", "dk", "pw"].every((k) => {
          const c = parseColor(pal.warm[k]);
          return c && c[2] < c[0];
        });
        check("Amber (low blue): every surface and ink keeps blue below red", warmOk, JSON.stringify(pal.warm));
        check("Amber (low blue): page is darker than Daylight", relLum(pal.bg) < relLum(palette.day || "#ffffff"), String(relLum(pal.bg)));
      }
      palette[id] = pal.bg;
    }
    eq("all five themes paint a different page background", new Set(Object.values(palette)).size, 5);
    check("Daylight is the light theme (page luminance > 0.5)", relLum(palette.day) > 0.5, String(relLum(palette.day)));

    /* switching theme mid-game must not touch the game; the choice must survive reload */
    await setSelect(api, "selTheme", "amber");
    await clickBtn(api, "btnNewWhite");
    await api.poll("(() => { return !window.PERFT.state().thinking; })()", 4000);
    await clickSq(api, "e2");
    await clickSq(api, "e4");
    const themeReply = await api.poll("(() => { const s=window.PERFT.state(); return !s.thinking && s.moves.length>=2; })()", 9000);
    check("game runs normally with Amber active", themeReply === true);
    const midGame = await J(api, "const s=window.PERFT.state(), d=window.PERFT.dom(); return {fen:s.fen, moves:s.moves, sans:s.sans, pieces:d.pieces, theme:d.theme};");
    await setSelect(api, "selTheme", "day");
    await sleep(150);
    const afterSwitch = await J(api, "const s=window.PERFT.state(), d=window.PERFT.dom(); return {fen:s.fen, moves:s.moves, sans:s.sans, pieces:d.pieces, theme:d.theme, thinking:s.thinking, saved:localStorage.getItem('perft.theme')};");
    eq("switching theme leaves the position alone", afterSwitch.fen, midGame.fen);
    eq("switching theme leaves the move list alone", JSON.stringify(afterSwitch.moves), JSON.stringify(midGame.moves));
    eq("switching theme leaves the board whole (32 pieces)", afterSwitch.pieces, 32);
    eq("switching theme does not start a search", afterSwitch.thinking, false);
    eq("theme choice is written to its own storage key", afterSwitch.saved, "day");

    await reloadReady(api, 400);
    const afterThemeReload = await J(api, "const s=window.PERFT.state(), d=window.PERFT.dom(); return {fen:s.fen, moves:s.moves, sans:s.sans, theme:d.theme, themeValue:d.themeValue, meta:d.metaColor, movesDom:d.moves};");
    eq("Daylight survives a reload", afterThemeReload.theme, "day");
    eq("theme select shows Daylight after reload", afterThemeReload.themeValue, "day");
    eq("theme-color meta is Daylight after reload", afterThemeReload.meta, "#f3efe4");
    eq("game still restored alongside the theme", afterThemeReload.fen, midGame.fen);
    eq("moves still restored alongside the theme", JSON.stringify(afterThemeReload.moves), JSON.stringify(midGame.moves));
    eq("move list still rendered alongside the theme", JSON.stringify(afterThemeReload.movesDom), JSON.stringify(midGame.sans));

    await J(api, "localStorage.setItem('perft.theme', 'neon'); return true;");
    await reloadReady(api, 400);
    const bogus = await J(api, "const d=window.PERFT.dom(); return {theme:d.theme, themeValue:d.themeValue, meta:d.metaColor};");
    eq("an unknown saved theme falls back to Midnight", bogus.theme, "midnight");
    eq("select shows Midnight after the bogus theme", bogus.themeValue, "midnight");
    eq("theme-color meta falls back too", bogus.meta, "#0d1015");
    check("a bogus theme logs nothing", api.errors.length === 0, api.errors.join(" | "));

    /* ---------------- responsive ---------------- */
    console.log("\n-- responsive --");
    await J(api, "localStorage.removeItem('perft.v1'); localStorage.removeItem('perft.theme'); return true;");
    await reloadReady(api, 400);
    const sizes = [[1500, 1000, 1], [1024, 900, 1], [768, 1000, 1], [390, 844, 2], [320, 700, 2]];
    for (const [w, h, dpr] of sizes) {
      await api.send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: dpr, mobile: false });
      await sleep(260);
      const m = await J(api, "const iw=window.innerWidth, de=document.documentElement; const bad=[]; document.querySelectorAll('header *, main *, footer *').forEach(el=>{ if (el.closest('.tablewrap')) return; const r=el.getBoundingClientRect(); if (!r.width||!r.height) return; const cs=getComputedStyle(el); if (cs.visibility==='hidden'||cs.display==='none') return; if (r.right>iw+1||r.left<-1) bad.push(el.tagName+'.'+String(el.className).slice(0,22)+'@'+Math.round(r.left)+'-'+Math.round(r.right)); }); const b=document.getElementById('board').getBoundingClientRect(); const sqs=[...document.querySelectorAll('#board .sq')].map(s=>s.getBoundingClientRect()); const bw=sqs[0].width, bh=sqs[0].height; const row0=sqs.filter(s=>Math.abs(s.top-sqs[0].top)<1).length; const col0=sqs.filter(s=>Math.abs(s.left-sqs[0].left)<1).length; const wrap=document.querySelector('.wrap'); const cols=getComputedStyle(wrap).gridTemplateColumns.split(' ').filter(x=>x && x!=='0px').length; return {iw, sw:de.scrollWidth, bad:bad.slice(0,6), nbad:bad.length, boardW:Math.round(b.width), boardH:Math.round(b.height), sqW:Math.round(bw), sqH:Math.round(bh), row0, col0, cols, boardOverflow:Math.round(b.right) > iw+1};");
      eq(w + "px: viewport really is " + w, m.iw, w);
      check(w + "px: no horizontal page scroll", m.sw <= m.iw + 1, m.sw + " vs " + m.iw);
      check(w + "px: nothing renders past the viewport edge", m.nbad === 0, m.bad.join(" | "));
      check(w + "px: board is square and inside the viewport", Math.abs(m.boardW - m.boardH) <= 2 && !m.boardOverflow, m.boardW + "x" + m.boardH);
      eq(w + "px: board rows are 8 squares wide", m.row0, 8);
      eq(w + "px: board columns are 8 squares tall", m.col0, 8);
      check(w + "px: squares are square", Math.abs(m.sqW - m.sqH) <= 2, m.sqW + "x" + m.sqH);
      if (w >= 1024) eq(w + "px: two-column layout", m.cols, 2);
      if (w <= 768) eq(w + "px: single-column layout", m.cols, 1);
    }
    await api.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: false });
    await sleep(300);

    /* ---------------- screenshots for visual review ---------------- */
    await api.send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 1000, deviceScaleFactor: 1, mobile: false });
    await sleep(300);
    await clickBtn(api, "btnNewWhite");
    await api.poll("(() => { return !window.PERFT.state().thinking; })()", 4000);
    await clickSq(api, "e2");
    await clickSq(api, "e4");
    await api.poll("(() => { const s=window.PERFT.state(); return !s.thinking && s.moves.length>=2; })()", 9000);
    await setSelect(api, "perftPreset", "start");
    await setSelect(api, "perftDepth", "4");
    await clickBtn(api, "btnPerft");
    await api.poll("(() => { const d=window.PERFT.dom(); return !d.btnPerftDisabled && d.perftRows.length>=4; })()", 30000);
    await sleep(250);
    await api.screenshot(path.join(SHOTS, "desktop.png"), { fullPage: false });
    await api.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: false });
    await sleep(320);
    await api.screenshot(path.join(SHOTS, "phone.png"), { fullPage: true });
    const phoneTitle = await J(api, "return document.title;");
    check("phone screenshot page is the real app", /PERFT/.test(phoneTitle), phoneTitle);
    await api.send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 1000, deviceScaleFactor: 1, mobile: false });
    await sleep(200);
    await api.screenshot(path.join(SHOTS, "desktop-full.png"), { fullPage: true });

    eq("perft(4) on the shipped page = 197,281", await J(api, "const r=window.PERFT.dom().perftRows; return r[3] ? r[3].got + '/' + r[3].verdict : 'none';"), "197281/PASS");

    /* one frame per theme, same mid-game + perft(4) state */
    for (const [id] of THEME_META) {
      await setSelect(api, "selTheme", id);
      await sleep(260);
      eq("screenshot frame is in theme: " + id, await J(api, "return document.documentElement.getAttribute('data-theme');"), id);
      await api.screenshot(path.join(SHOTS, "theme-" + id + ".png"), { fullPage: false });
    }
    await setSelect(api, "selTheme", "day");
    await api.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: false });
    await sleep(320);
    await api.screenshot(path.join(SHOTS, "phone-day.png"), { fullPage: true });
    await api.send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 1000, deviceScaleFactor: 1, mobile: false });
    await sleep(200);
    await setSelect(api, "selTheme", "midnight");
    eq("theme is restored to Midnight after the captures", await J(api, "return window.PERFT.dom().theme;"), "midnight");

    eq("console stayed clean for the whole session", api.errors.length, 0);
    if (api.errors.length) console.log("     errors: " + api.errors.join("\n            "));
  });

  console.log("\n== result ==");
  console.log(pass + " passed, " + fail + " failed");
  if (fail) { console.log("failures:\n - " + failures.join("\n - ")); process.exit(1); }
  console.log("GREEN");
})().catch((e) => { console.error("harness error: " + (e && e.stack || e)); process.exit(1); });
