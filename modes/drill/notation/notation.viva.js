import { v, mime } from "@vivalence/typology";

export { aperture } from "./aperture/index.js";

export const manifest = {
  type: "drill",
  slug: "notation",
  name: "Drills",
  description:
    "Reps for calling the board by its letters and numbers. Squares: a name to click, a lit square to type. Moves: a written " +
    "line to play, a played move to type — one piece on an empty board, or a window of a catalogued opening. Every answer is " +
    "timed; nothing is kept between rounds.",
  version: "0.1.0",
  traits: ["SURFACED", "EXPOSED"],
};

export const DRILLS = ["squares", "moves"];
export const ANSWERS = ["board", "type", "both"];
export const SIDES = ["white", "black", "random"];
export const MATERIALS = ["piece", "lines"];
export const PLIES = [1, 2, 4, 8];
export const SECONDS = [30, 60, 0];

export const SQUARE = v.object({
  kind: v.const("square"),
  answer: v.enum(["board", "type"]).desc('Where the answer is given: clicked on the board, or typed. Example: "board".'),
  orientation: v.enum(["white", "black"]).desc('The side the board is seen from. Example: "white".'),
  square: v.string().desc('The square asked for. Example: "e4".'),
});

export const LINE = v.object({
  kind: v.const("line"),
  answer: v.enum(["board", "type"]).desc('Where the answer is given: played on the board, or typed as SAN. Example: "type".'),
  orientation: v.enum(["white", "black"]).desc('The side the board is seen from. Example: "black".'),
  title: v.string().desc('What the line is. Example: "Ruy Lopez".'),
  initial: v.string().desc('The position before the first ply, as FEN. Example: "8/8/8/8/8/5N2/8/8 w - - 0 1".'),
  plies: v.array(
    v.object({
      uci: v.string().desc('The move, as UCI — a castle is the king\'s own two squares. Example: "e1g1".'),
      san: v.string().desc('The move as it is written. Example: "O-O".'),
      label: v.string().desc('The move number in front of it, where one is written. Example: "5.".'),
      fen: v.string().desc("The position after the move, as FEN."),
      dests: v.record(v.string(), v.array(v.string())).desc('Legal destinations per from-square before the move. Example: { g1: ["f3", "h3"] }.'),
    }),
  ),
});

export const buffer = v
  .buffer({
    data: {
      drill: v.enum(DRILLS).default("squares").desc('Which drill the buffer runs. Example: "moves".'),
      answer: v.enum(ANSWERS).default("board").desc('Answer on the board, typed, or a mix of both. Example: "both".'),
      side: v.enum(SIDES).default("white").desc('The side the board is seen from; random draws one per task. Example: "random".'),
      coords: v.boolean().default(false).desc("Whether the board prints its coordinates. Example: false."),
      seconds: v.enum(SECONDS).default(60).desc("How long a round runs; 0 runs until it is ended. Example: 30."),
      material: v.enum(MATERIALS).default("lines").desc('What the moves drill plays: one piece on an empty board, or opening lines. Example: "piece".'),
      plies: v.enum(PLIES).default(4).desc("How many moves in a row one task asks for. Example: 8."),
      status: v.enum(["idle", "dealt", "over"]).default("idle").desc('Example: "dealt".'),
      deck: v.array(v.union([SQUARE, LINE])).default([]).desc("The tasks dealt for the round, in the order they are asked."),
      last: v
        .object({
          drill: v.enum(DRILLS),
          right: v.integer(),
          wrong: v.integer(),
          run: v.integer().desc("The longest run of right answers. Example: 12."),
          mean: v.integer().desc("Milliseconds per right answer. Example: 840."),
          slowest: v.array(v.object({ key: v.string(), ms: v.integer() })).desc('The five slowest keys. Example: [{ key: "b7", ms: 1900 }].'),
          pace: v.record(v.string(), v.integer()).desc('Mean milliseconds per key — a square, or a piece letter. Example: { e4: 610, N: 1200 }.'),
          missed: v.array(v.string()).desc('The keys answered wrong. Example: ["g2"].'),
        })
        .optional()
        .desc("The round that just ended. The next round replaces it; nothing else is kept."),
    },
  })
  .desc('Rounds of timed reps. /drill/set picks the drill, /drill/deal deals a deck, /drill/finish reports the round. Example: /drill/set { buffer: "01JQ…", drill: "moves", plies: 2 }.');

export const surfaces = [
  { slug: "notation", mount: "buffer/Notation.svelte", mime: mime.dom.svelte },
];
