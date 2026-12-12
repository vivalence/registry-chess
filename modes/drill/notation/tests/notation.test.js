import { specimen, mime } from "@vivalence/typology";
import paladin from "@vivalence/paladin";
import * as notation from "../notation.viva.js";
import { reach } from "../aperture/index.js";
import { mount, mountMode } from "../../../../tests/rig.js";
import { renderView } from "../../../../tests/render.js";

const ENTRY = new URL("../buffer/Notation.svelte", import.meta.url).pathname;
const START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
const CASTLE = ["g1h3", "d7d5", "g2g3", "e7e5", "f2f4", "c8h3", "f1h3", "e5f4", "e1h1", "f4g3", "h2g3"];
const SPANISH = ["e2e4", "e7e5", "g1f3", "b8c6", "f1b5", "a7a6", "b5a4", "g8f6"];

const { describe, it, expect, beforeAll, afterAll } = specimen;

describe("drill mode — the assembly", () => {
  it("P-manifest: drill/notation is SURFACED EXPOSED with a buffer and a view", () => {
    expect(notation.manifest.type).toBe("drill");
    expect([...notation.manifest.traits].sort()).toEqual(["EXPOSED", "SURFACED"]);
    expect(notation.surfaces[0].mount).toBe("buffer/Notation.svelte");
    expect(notation.buffer.fill({ data: {} }).data).toEqual({ drill: "squares", answer: "board", side: "white", coords: false, seconds: 60, material: "lines", plies: 4, status: "idle", deck: [] });
  });

  it("P-reach: a lone piece reaches what its geometry reaches", () => {
    const name = (square) => "abcdefgh"[square % 8] + (1 + (square >> 3));
    expect(reach("n", 6).map(name).sort()).toEqual(["e2", "f3", "h3"]);
    expect(reach("r", 0).length).toBe(14);
    expect(reach("b", 27).length).toBe(13);
    expect(reach("q", 27).length).toBe(27);
    expect(reach("k", 0).map(name).sort()).toEqual(["a2", "b1", "b2"]);
  });

  it("P-bundle: Notation.svelte bundles with its kit", { sanitizeResources: false, sanitizeOps: false }, async () => {
    const store = Deno.makeTempDirSync({ prefix: "chess-drill-" });
    const bundle = await paladin.bundle.directory(store).bundle({ mime: mime.dom.svelte, entry: ENTRY });
    expect(bundle.entries[0].hash).toBeTruthy();
    const code = await Deno.readTextFile(`${store}/bundle${bundle.entries[0].mount}`);
    expect(code).toContain("/engine/status");
    expect(code).toContain("--sq-light:");
    expect(code).toContain("enter gives up");
    await Deno.remove(store, { recursive: true });
  });
});

describe("drill mode — rounds through the aperture", { sanitizeResources: false, sanitizeOps: false }, () => {
  let rig;
  let drill;
  let buffer;

  const catalogue = async (slug, name, moves) => {
    const replayed = await rig.call("/rules/replay", { moves });
    return rig.entities.literal.mint("opening", slug, { traits: ["CATALOGUED"], trait: { CATALOGUED: { eco: "A00", name, moves, pgn: replayed.sans.join(" "), fen: replayed.fen, plies: moves.length } } }, []);
  };

  beforeAll(async () => {
    rig = await mount();
    await catalogue("a00-amar-gambit", "Amar Gambit", CASTLE);
    await catalogue("c70-ruy-lopez", "Ruy Lopez", SPANISH);
    await catalogue("b00-kings-pawn", "King's Pawn", ["e2e4"]);
    drill = await mountMode(rig, notation);
    await drill.call("/drill/open", {});
    buffer = (await rig.entities.buffer.find({ mode: drill.row.id }, { orderBy: { createdAt: "DESC" }, limit: 1 }))[0];
  });

  afterAll(async () => rig?.close());

  it("P-open: a buffer opens idle at its settings, no deck; an emptied buffer is filled again", async () => {
    const data = await drill.call("/drill/open", {});
    expect(data).toEqual({ drill: "squares", answer: "board", side: "white", coords: false, seconds: 60, material: "lines", plies: 4, status: "idle", deck: [] });
    await rig.entities.buffer.updateOne({ id: buffer.id }, { data: {} });
    expect(await drill.call("/drill/open", { buffer: buffer.id })).toEqual(data);
    expect((await rig.entities.buffer.findOne({ id: buffer.id })).data).toEqual(data);
  });

  it("P-squares: a deal is 128 squares on the board from white, none twice in a row", async () => {
    const data = await drill.call("/drill/deal", { buffer: buffer.id });
    expect(data.status).toBe("dealt");
    expect(data.deck.length).toBe(128);
    expect(data.deck.every((task) => task.kind === "square" && task.answer === "board" && task.orientation === "white" && /^[a-h][1-8]$/.test(task.square))).toBe(true);
    expect(data.deck.some((task, index) => index > 0 && task.square === data.deck[index - 1].square)).toBe(false);
    expect(new Set(data.deck.map((task) => task.square)).size).toBeGreaterThan(32);
  });

  it("P-set: a setting lands, the round under way is dropped; both and random draw one of two per task", async () => {
    const data = await drill.call("/drill/set", { buffer: buffer.id, answer: "both", side: "random", coords: true, seconds: 30 });
    expect([data.answer, data.side, data.coords, data.seconds, data.status, data.deck]).toEqual(["both", "random", true, 30, "idle", []]);
    const dealt = await drill.call("/drill/deal", { buffer: buffer.id });
    expect(new Set(dealt.deck.map((task) => task.answer))).toEqual(new Set(["board", "type"]));
    expect(new Set(dealt.deck.map((task) => task.orientation))).toEqual(new Set(["white", "black"]));
  });

  it("P-piece: one piece on an empty board chains its moves — each ply leaves from where the last one landed, written as the piece and its square", async () => {
    await drill.call("/drill/set", { buffer: buffer.id, drill: "moves", material: "piece", plies: 8, answer: "board", side: "white" });
    const data = await drill.call("/drill/deal", { buffer: buffer.id });
    expect(data.deck.length).toBe(24);
    for (const task of data.deck) {
      expect([task.kind, task.title, task.plies.length]).toEqual(["line", "one piece, empty board", 8]);
      expect(task.initial).toMatch(/^[1-8NBRQK/]+ w - - 0 1$/);
      let from = task.plies[0].uci.slice(0, 2);
      for (const ply of task.plies) {
        expect(ply.uci.slice(0, 2)).toBe(from);
        expect(ply.san).toMatch(new RegExp(`^[NBRQK]${ply.uci.slice(2)}$`));
        expect(ply.dests[from]).toContain(ply.uci.slice(2));
        expect(ply.fen.split(" ")[0].replace(/[\d/]/g, "")).toBe(ply.san[0]);
        expect(ply.label).toBe("");
        from = ply.uci.slice(2);
      }
    }
  });

  it("P-lines: a window of a catalogued opening — every ply legal where it is played, numbered as it is written, a castle on the king's own squares", async () => {
    await drill.call("/drill/set", { buffer: buffer.id, material: "lines", plies: 8 });
    const data = await drill.call("/drill/deal", { buffer: buffer.id });
    expect(data.deck.map((task) => task.title).sort()).toEqual(["Amar Gambit", "Ruy Lopez"]);
    for (const task of data.deck) {
      let fen = task.initial;
      for (const ply of task.plies) {
        expect(ply.dests[ply.uci.slice(0, 2)]).toContain(ply.uci.slice(2, 4));
        const played = await rig.call("/rules/apply", { fen, uci: ply.uci });
        expect([played.san, played.fen]).toEqual([ply.san, ply.fen]);
        fen = ply.fen;
      }
    }
    const spanish = data.deck.find((task) => task.title === "Ruy Lopez");
    expect(spanish.initial).toBe(START);
    expect(spanish.plies.map((ply) => `${ply.label} ${ply.san}`.trim()).join(" ")).toBe("1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Ba4 Nf6");
    let castle = null;
    for (let deal = 0; deal < 40 && !castle; deal++) {
      const again = await drill.call("/drill/deal", { buffer: buffer.id });
      castle = again.deck.flatMap((task) => task.plies).find((ply) => ply.san === "O-O") ?? null;
    }
    expect(castle.uci).toBe("e1g1");
    const late = (await drill.call("/drill/set", { buffer: buffer.id, plies: 1 })) && (await drill.call("/drill/deal", { buffer: buffer.id }));
    expect(late.deck.length).toBe(3);
    expect(late.deck.every((task) => /^(\d+\.|\d+…)$/.test(task.plies[0].label))).toBe(true);
  });

  it("P-finish: a round reports its tallies; the buffer keeps the mean, the pace per key, the five slowest and what was missed — and the next round replaces it", async () => {
    const times = [
      { key: "e4", ms: 600 },
      { key: "e4", ms: 800 },
      { key: "a1", ms: 300 },
      { key: "h8", ms: 1500 },
      { key: "b7", ms: 2100 },
      { key: "c3", ms: 900 },
      { key: "d5", ms: 400 },
    ];
    await drill.call("/drill/set", { buffer: buffer.id, drill: "squares" });
    await drill.call("/drill/deal", { buffer: buffer.id });
    const data = await drill.call("/drill/finish", { buffer: buffer.id, right: 7, wrong: 3, run: 4, times, missed: ["g2", "g2", "b7"] });
    expect([data.status, data.deck]).toEqual(["over", []]);
    expect(data.last).toEqual({
      drill: "squares",
      right: 7,
      wrong: 3,
      run: 4,
      mean: 943,
      slowest: [
        { key: "b7", ms: 2100 },
        { key: "h8", ms: 1500 },
        { key: "c3", ms: 900 },
        { key: "e4", ms: 700 },
        { key: "d5", ms: 400 },
      ],
      pace: { e4: 700, a1: 300, h8: 1500, b7: 2100, c3: 900, d5: 400 },
      missed: ["g2", "b7"],
    });
    const empty = await drill.call("/drill/finish", { buffer: buffer.id, right: 0, wrong: 0, run: 0, times: [], missed: [] });
    expect(empty.last).toEqual({ drill: "squares", right: 0, wrong: 0, run: 0, mean: 0, slowest: [], pace: {}, missed: [] });
    expect(times.length).toBe(7);
  });

  it("P-cost: a deal of 24 eight-ply lines stays under a second", async () => {
    for (let copy = 0; copy < 24; copy++) await catalogue(`c70-ruy-lopez-${copy}`, `Ruy Lopez ${copy}`, SPANISH);
    await drill.call("/drill/set", { buffer: buffer.id, drill: "moves", material: "lines", plies: 8 });
    const before = performance.now();
    const data = await drill.call("/drill/deal", { buffer: buffer.id });
    const took = performance.now() - before;
    expect(data.deck.length).toBe(24);
    expect(took).toBeLessThan(1000);
  });

  it("P-render: the view server-renders an idle buffer — the nav with drills active, the start card, the settings — and a finished round's figures", async () => {
    await drill.call("/drill/set", { buffer: buffer.id, drill: "squares", answer: "board", side: "white", coords: false, seconds: 60 });
    const idle = await rig.entities.buffer.findOne({ id: buffer.id });
    const first = await renderView(ENTRY, { buffer: { id: idle.id, data: idle.data } });
    expect(first.text).toMatch(/^♞ play study riddles practice library drills engine/);
    expect(first.body).toMatch(/class="mode [^"]*\bactive\b[^"]*"[^>]*>drills</);
    expect(first.text).toMatch(/drill squares A square is named: click it\..* start/);
    expect(first.text).toMatch(/drill squares moves direction name → square square → name both board seen from white black random coordinates hidden shown round 30 s 60 s endless/);
    expect((first.body.match(/class="sq /g) ?? []).length).toBe(64);
    expect(first.body).not.toMatch(/class="coord /);
    expect(first.body).not.toMatch(/#[0-9a-fA-F]{6}\b/);
    await drill.call("/drill/finish", { buffer: buffer.id, right: 31, wrong: 2, run: 14, times: [{ key: "e4", ms: 640 }, { key: "b7", ms: 1900 }], missed: ["g2"] });
    const over = await rig.entities.buffer.findOne({ id: buffer.id });
    const second = await renderView(ENTRY, { buffer: { id: over.id, data: over.data } });
    expect(second.text).toMatch(/squares · round over 31 94% right · 1270 ms each · best run 14 again/);
    expect(second.text).toMatch(/last round 31 right · 2 wrong slowest b7 1900 · e4 640/);
    expect((second.body.match(/class="cell/g) ?? []).length).toBe(64);
    await drill.call("/drill/set", { buffer: buffer.id, drill: "moves" });
    const moves = await rig.entities.buffer.findOne({ id: buffer.id });
    const third = await renderView(ENTRY, { buffer: { id: moves.id, data: moves.data } });
    expect(third.text).toMatch(/material one piece opening lines direction read → play see → type both moves in a row 1 2 4 8 board seen from/);
  });
});
