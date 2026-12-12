import { v, Vector } from "@vivalence/typology";

const BUFFER = v.string().desc('The drill buffer\'s id. Example: "01JQ…".');
const FILES = "abcdefgh";
const ROLES = ["n", "b", "r", "q", "k"];
const STEPS = {
  n: [[1, 2], [2, 1], [2, -1], [1, -2], [-1, -2], [-2, -1], [-2, 1], [-1, 2]],
  k: [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]],
};
const RAYS = {
  r: [[1, 0], [0, 1], [-1, 0], [0, -1]],
  b: [[1, 1], [-1, 1], [-1, -1], [1, -1]],
  q: [[1, 0], [0, 1], [-1, 0], [0, -1], [1, 1], [-1, 1], [-1, -1], [1, -1]],
};
const SQUARES = 128;
const LINES = 24;

const domain = (ctx, door, path, input) => ctx.call[door][path]({ ...ctx, input, output: undefined });

const load = async (ctx, id) => {
  const buffer = await ctx.entities.buffer.findOneOrFail({ id });
  return { buffer, data: ctx.mode.module.buffer.fill({ data: { ...buffer.data } }).data };
};

const save = async (ctx, buffer, data) => {
  await ctx.entities.buffer.updateOne({ id: buffer.id }, { data });
  return data;
};

const pick = (list) => list[Math.floor(Math.random() * list.length)];
const name = (square) => FILES[square % 8] + (1 + (square >> 3));
const inside = (file, rank) => file >= 0 && file < 8 && rank >= 0 && rank < 8;

export const reach = (role, square) => {
  const found = [];
  const file = square % 8;
  const rank = square >> 3;
  for (const [across, up] of STEPS[role] ?? []) if (inside(file + across, rank + up)) found.push((rank + up) * 8 + file + across);
  for (const [across, up] of RAYS[role] ?? []) for (let x = file + across, y = rank + up; inside(x, y); x += across, y += up) found.push(y * 8 + x);
  return found;
};

const lone = (role, square) => {
  const rows = [];
  for (let rank = 7; rank >= 0; rank--) rows.push(rank === square >> 3 ? [square % 8, role.toUpperCase(), 7 - (square % 8)].filter(Boolean).join("") : "8");
  return `${rows.join("/")} w - - 0 1`;
};

const label = (ply, index) => {
  if (ply % 2 === 0) return `${ply / 2 + 1}.`;
  return index === 0 ? `${(ply + 1) / 2}…` : "";
};

const castled = (ply) => {
  if (!ply.san.startsWith("O-O")) return ply.uci;
  return `${ply.uci.slice(0, 2)}${ply.san.startsWith("O-O-O") ? "c" : "g"}${ply.uci[1]}`;
};

const asked = (data) => ({
  answer: data.answer === "both" ? pick(["board", "type"]) : data.answer,
  orientation: data.side === "random" ? pick(["white", "black"]) : data.side,
});

const squares = (data) => {
  const deck = [];
  while (deck.length < SQUARES) {
    const square = name(Math.floor(Math.random() * 64));
    if (square !== deck.at(-1)?.square) deck.push({ kind: "square", ...asked(data), square });
  }
  return deck;
};

const chain = (data) => {
  const role = pick(ROLES);
  const start = Math.floor(Math.random() * 64);
  const plies = [];
  let square = start;
  for (let index = 0; index < data.plies; index++) {
    const targets = reach(role, square);
    const to = pick(targets);
    plies.push({
      uci: name(square) + name(to),
      san: role.toUpperCase() + name(to),
      label: "",
      fen: lone(role, to),
      dests: { [name(square)]: targets.map(name) },
    });
    square = to;
  }
  return { kind: "line", ...asked(data), title: "one piece, empty board", initial: lone(role, start), plies };
};

const window = async (ctx, data, moves, title) => {
  const offset = Math.floor(Math.random() * (moves.length - data.plies + 1));
  const lead = await domain(ctx, "rules", "replay", { moves: moves.slice(0, offset) });
  const played = await domain(ctx, "rules", "replay", { fen: lead.fen, moves: moves.slice(offset, offset + data.plies) });
  const plies = [];
  let fen = lead.fen;
  for (const [index, ply] of played.plies.entries()) {
    const legal = await domain(ctx, "rules", "legal", { fen });
    plies.push({ uci: castled(ply), san: ply.san, label: label(offset + index, index), fen: ply.fen, dests: legal.dests });
    fen = ply.fen;
  }
  return { kind: "line", ...asked(data), title, initial: lead.fen, plies };
};

const lines = async (ctx, data) => {
  const openings = await ctx.entities.literal.lines({ plies: data.plies }, { limit: LINES });
  if (!openings.length) throw new Error(`[drill] no catalogued opening runs ${data.plies} plies — is @chess/topography/openings kernelled?`);
  const deck = [];
  for (const opening of openings) deck.push(await window(ctx, data, opening.trait.CATALOGUED.moves, opening.trait.CATALOGUED.name));
  return deck;
};

const pieces = (data) => {
  const deck = [];
  while (deck.length < LINES) deck.push(chain(data));
  return deck;
};

const DEAL = {
  squares: (ctx, data) => squares(data),
  moves: (ctx, data) => (data.material === "lines" ? lines(ctx, data) : pieces(data)),
};

const summary = (data, input) => {
  const groups = {};
  for (const time of input.times) (groups[time.key] ??= []).push(time.ms);
  const pace = {};
  for (const [key, group] of Object.entries(groups)) pace[key] = Math.round(group.reduce((sum, ms) => sum + ms, 0) / group.length);
  const total = input.times.reduce((sum, time) => sum + time.ms, 0);
  return {
    drill: data.drill,
    right: input.right,
    wrong: input.wrong,
    run: input.run,
    mean: input.times.length ? Math.round(total / input.times.length) : 0,
    slowest: Object.entries(pace)
      .map(([key, ms]) => ({ key, ms }))
      .sort((slow, fast) => fast.ms - slow.ms)
      .slice(0, 5),
    pace,
    missed: [...new Set(input.missed)],
  };
};

export const aperture = new Vector();

aperture
  .branch("/drill")
  .open(
    {
      nature: "/open",
      valence: 'Open a drill buffer, idle, at its settings; with a buffer, that buffer filled with what it lacks. Example: { thread: "01JQ…" }.',
      input: v.object({ buffer: BUFFER.optional(), thread: v.string().optional() }),
    },
    async (ctx) => {
      if (ctx.input.buffer) {
        const { buffer, data } = await load(ctx, ctx.input.buffer);
        return save(ctx, buffer, data);
      }
      const thread = ctx.input.thread ?? ctx.thread?.id;
      const buffer = await ctx.mode.buffer({ data: {}, ...(thread && { thread }) });
      await ctx.entities.em.flush();
      return { ...buffer.data };
    },
  )
  .open(
    {
      nature: "/set",
      valence: 'Change the drill\'s settings. A round under way is dropped: the deck empties, the buffer is idle. Example: { buffer: "01JQ…", drill: "moves", material: "piece", plies: 2 }.',
      input: v.object({
        buffer: BUFFER,
        drill: v.enum(["squares", "moves"]).optional(),
        answer: v.enum(["board", "type", "both"]).optional(),
        side: v.enum(["white", "black", "random"]).optional(),
        coords: v.boolean().optional(),
        seconds: v.enum([30, 60, 0]).optional(),
        material: v.enum(["piece", "lines"]).optional(),
        plies: v.enum([1, 2, 4, 8]).optional(),
      }),
    },
    async (ctx) => {
      const { buffer, data } = await load(ctx, ctx.input.buffer);
      for (const field of ["drill", "answer", "side", "coords", "seconds", "material", "plies"]) {
        if (ctx.input[field] !== undefined) data[field] = ctx.input[field];
      }
      data.deck = [];
      data.status = "idle";
      return save(ctx, buffer, data);
    },
  )
  .open(
    {
      nature: "/deal",
      valence: 'Deal a deck for the buffer\'s settings: 128 squares, or 24 lines. A round that outruns its deck asks again. Example: { buffer: "01JQ…" }.',
      input: v.object({ buffer: BUFFER }),
    },
    async (ctx) => {
      const { buffer, data } = await load(ctx, ctx.input.buffer);
      data.deck = await DEAL[data.drill](ctx, data);
      data.status = "dealt";
      return save(ctx, buffer, data);
    },
  )
  .open(
    {
      nature: "/finish",
      valence:
        "Report a round the view timed: the tallies, one time per right answer, the keys missed. The buffer keeps its figures as `last` until " +
        'the next round. Example: { buffer: "01JQ…", right: 31, wrong: 2, run: 14, times: [{ key: "e4", ms: 640 }], missed: ["b7"] }.',
      input: v.object({
        buffer: BUFFER,
        right: v.integer(),
        wrong: v.integer(),
        run: v.integer(),
        times: v.array(v.object({ key: v.string(), ms: v.integer() })),
        missed: v.array(v.string()),
      }),
    },
    async (ctx) => {
      const { buffer, data } = await load(ctx, ctx.input.buffer);
      data.last = summary(data, ctx.input);
      data.deck = [];
      data.status = "over";
      return save(ctx, buffer, data);
    },
  );
