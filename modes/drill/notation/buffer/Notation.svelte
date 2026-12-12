<script>
  import { onDestroy, onMount } from "svelte";
  import Shell from "./kit/Shell.svelte";
  import Board from "./kit/Board.svelte";
  import { PHONE } from "./kit/layout.js";

  const { terminal, buffer, skin } = $props();
  const data = buffer.$data;

  const EMPTY = "8/8/8/8/8/8/8/8 w - - 0 1";
  const FILES = "abcdefgh";
  const HOW = {
    squares: "A square is named: click it. A square lights up: type its name, file then rank, no Enter.",
    moves: "A line is written: play it on the board, both sides. A move is played: type it as it is written, capital piece letter.",
  };
  const DRILL = { field: "drill", label: "drill", choices: [["squares", "squares"], ["moves", "moves"]] };
  const OWN = {
    squares: [{ field: "answer", label: "direction", choices: [["board", "name → square"], ["type", "square → name"], ["both", "both"]] }],
    moves: [
      { field: "material", label: "material", choices: [["piece", "one piece"], ["lines", "opening lines"]] },
      { field: "answer", label: "direction", choices: [["board", "read → play"], ["type", "see → type"], ["both", "both"]] },
      { field: "plies", label: "moves in a row", choices: [[1, "1"], [2, "2"], [4, "4"], [8, "8"]] },
    ],
  };
  const MARKS = ["N", "B", "R", "Q", "K", "x", "O-O", "O-O-O"];
  const RANKS = "12345678";
  const SHARED = [
    { field: "side", label: "board seen from", choices: [["white", "white"], ["black", "black"], ["random", "random"]] },
    { field: "coords", label: "coordinates", choices: [[false, "hidden"], [true, "shown"]] },
    { field: "seconds", label: "round", choices: [[30, "30 s"], [60, "60 s"], [0, "endless"]] },
  ];

  let busy = $state(false);
  let fault = $state(null);
  let panel = $state("drill");
  let open = $state(true);
  let strip = $state(null);
  let round = $state(null);
  let cursor = $state(0);
  let ply = $state(0);
  let typed = $state("");
  let said = $state("");
  let width = $state(1200);
  let coarse = $state(false);
  let refuted = $state(false);
  let locked = $state(false);
  let flash = $state({});
  let answered = $state([]);
  let now = $state(0);
  let shown = 0;
  let flashed = 0;
  let clock = null;

  const call = (path, input) => buffer.mode.call.drill[path]({ buffer: buffer.id, ...input });

  const guard = async (label, work) => {
    busy = true;
    try {
      const out = await work();
      fault = null;
      return out;
    } catch (error) {
      fault = `${label} · ${error.message}`;
      return null;
    } finally {
      busy = false;
    }
  };

  const ready = $derived(Boolean($data.status));
  const settings = $derived(ready ? [DRILL, ...OWN[$data.drill], ...SHARED] : []);
  const task = $derived(round && ready ? ($data.deck[cursor] ?? null) : null);
  const line = $derived(task?.kind === "line" ? task : null);
  const step = $derived(line?.plies[ply] ?? null);
  const before = $derived(!line ? EMPTY : ply === 0 ? line.initial : line.plies[ply - 1].fen);
  const fen = $derived(line?.answer === "type" && step ? step.fen : before);
  const lastMove = $derived(!line ? null : line.answer === "type" && step ? step.uci : ply > 0 ? line.plies[ply - 1].uci : null);
  const playing = $derived(Boolean(line?.answer === "board" && step && !locked));
  const touch = $derived(width < PHONE || coarse);
  const pad = $derived(!round || !ready || $data.answer === "board" ? null : $data.drill === "squares" ? "square" : "move");
  const idle = $derived(locked || task?.answer !== "type");
  const lit = $derived(task?.kind === "square" && task.answer === "type" ? task.square : null);
  const orientation = $derived(task ? task.orientation : $data.side === "black" ? "black" : "white");
  const left = $derived(!round ? "" : ((round.ends ? Math.max(0, round.ends - now) : now - round.started) / 1000).toFixed(1));
  const mean = $derived(round?.times.length ? Math.round(round.times.reduce((sum, time) => sum + time.ms, 0) / round.times.length) : 0);

  $effect(() => {
    if (task && ply >= 0) shown = performance.now();
  });

  const spoken = (text) =>
    text
      .trim()
      .replace(/[+#]/g, "")
      .replace(/0/g, "O")
      .replace(/^o-o(-o)?$/i, (castle) => castle.toUpperCase());
  const pieceOf = (san) => (san.startsWith("O") ? "O-O" : /^[NBRQK]/.test(san) ? san[0] : "P");
  const focus = (node) => node.focus();

  const hit = (key) => {
    const ms = Math.round(performance.now() - shown);
    round.right += 1;
    round.run += 1;
    round.best = Math.max(round.best, round.run);
    round.times.push({ key, ms });
    return ms;
  };
  const miss = (key) => {
    round.wrong += 1;
    round.run = 0;
    round.missed.push(key);
  };
  const tint = (tints, wait) => {
    const mine = ++flashed;
    flash = tints;
    setTimeout(() => mine === flashed && (flash = {}), wait);
  };
  const later = (effect, wait) => {
    const mine = round;
    setTimeout(() => round === mine && effect(), wait);
  };

  const next = async () => {
    typed = "";
    said = "";
    refuted = false;
    answered = [];
    ply = 0;
    locked = false;
    cursor += 1;
    if (cursor < $data.deck.length) return;
    locked = true;
    await guard("deal", () => call("deal"));
    cursor = 0;
    locked = false;
  };

  const start = async () => {
    if (busy || round || !ready) return;
    const dealt = await guard("deal", () => call("deal"));
    if (!dealt) return;
    cursor = 0;
    ply = 0;
    typed = "";
    said = "";
    refuted = false;
    answered = [];
    locked = false;
    flash = {};
    now = performance.now();
    round = { started: now, ends: dealt.seconds ? now + dealt.seconds * 1000 : null, right: 0, wrong: 0, run: 0, best: 0, times: [], missed: [] };
    if (touch) open = false;
    strip?.closest(".chess")?.focus();
  };

  const finish = async () => {
    if (!round) return;
    const ended = $state.snapshot(round);
    round = null;
    flash = {};
    await guard("finish", () => call("finish", { right: ended.right, wrong: ended.wrong, run: ended.best, times: ended.times, missed: ended.missed }));
    panel = "drill";
    open = true;
  };

  const set = (field, value) => {
    round = null;
    flash = {};
    return guard("set", () => call("set", { [field]: value }));
  };

  const found = (square) => {
    if (locked || task?.kind !== "square" || task.answer !== "board") return;
    if (square === task.square) {
      hit(square);
      tint({ [square]: "good" }, 200);
      return next();
    }
    miss(task.square);
    locked = true;
    tint({ [square]: "bad", [task.square]: "good" }, 500);
    later(next, 500);
  };

  const named = () => {
    if (typed === task.square) {
      hit(typed);
      tint({ [task.square]: "good" }, 200);
      return next();
    }
    miss(task.square);
    refuted = true;
    locked = true;
    later(next, 650);
  };

  const settle = (right) => {
    const key = pieceOf(step.san);
    const total = line.plies.length;
    if (right) answered = [...answered, hit(key)];
    else {
      miss(key);
      answered = [...answered, null];
    }
    said = "";
    ply += 1;
    if (ply < total) return;
    locked = true;
    later(next, 450);
  };

  const moved = (uci) => {
    if (!playing) return;
    if (uci.slice(0, 4) === step.uci) return settle(true);
    miss(pieceOf(step.san));
    tint({ [uci.slice(2, 4)]: "bad" }, 300);
  };

  const hear = (text) => {
    if (!step || locked) return;
    said = text;
    if (spoken(said) === spoken(step.san)) settle(true);
  };
  const given = (event) => {
    if (event.key === "Escape") return finish();
    if (event.key === "Enter" && step && said.trim()) settle(false);
  };
  const mark = (text) => hear(text.startsWith("O") ? text : said + text);

  const spell = (char) => {
    if (locked || !lit) return;
    if (char === "⌫") typed = "";
    else if (typed.length === 0 && char.length === 1 && FILES.includes(char)) typed = char;
    else if (typed.length === 1 && char.length === 1 && RANKS.includes(char)) typed += char;
    if (typed.length === 2) named();
  };

  const keys = (event) => {
    if (!round) {
      if (event.key !== " " && event.key !== "Enter") return;
      event.preventDefault();
      return start();
    }
    if (event.key === "Escape") return finish();
    spell(event.key === "Backspace" ? "⌫" : event.key.toLowerCase());
  };

  onMount(() => {
    coarse = matchMedia("(pointer: coarse)").matches;
    if (!ready) guard("open", () => call("open", { thread: buffer.thread?.id }));
    clock = setInterval(() => {
      if (!round) return;
      now = performance.now();
      if (round.ends && now >= round.ends) finish();
    }, 100);
  });
  onDestroy(() => clearInterval(clock));

  const heat = $derived.by(() => {
    if (!ready || !$data.last || $data.last.drill !== "squares") return [];
    const worst = Math.max(1, ...Object.values($data.last.pace));
    const cells = [];
    for (let rank = 7; rank >= 0; rank--) {
      for (let file = 0; file < 8; file++) {
        const square = FILES[file] + (rank + 1);
        const ms = $data.last.pace[square];
        cells.push({ square, ms, missed: $data.last.missed.includes(square), share: ms ? Math.round((ms / worst) * 100) : 0 });
      }
    }
    return cells;
  });

  const overlay = $derived.by(() => {
    if (round) return null;
    if (!ready) return { label: "drills", title: "opening", text: "", actions: [] };
    const go = { key: "go", label: $data.status === "over" ? "again" : "start", hint: "start a round · space", tone: "primary", onclick: start, disabled: busy };
    if ($data.status !== "over") return { label: "drill", title: $data.drill, text: HOW[$data.drill], actions: [go] };
    const total = $data.last.right + $data.last.wrong;
    return {
      label: `${$data.last.drill} · round over`,
      title: String($data.last.right),
      text: `${total ? Math.round(($data.last.right / total) * 100) : 0}% right · ${$data.last.mean} ms each · best run ${$data.last.run}`,
      actions: [go],
    };
  });

  const note = $derived(fault ? { by: "fault", text: fault, tone: "danger" } : null);
  const actions = $derived(
    round
      ? [{ key: "stop", icon: "■", label: "end the round", hint: "end the round · esc", onclick: finish }]
      : [{ key: "start", icon: "▶", label: "start", hint: "start a round · space", tone: "primary", onclick: start, disabled: busy || !ready }],
  );
  const panels = [{ id: "drill", label: "drill" }];
</script>

<Shell {terminal} daemon={buffer.mode.daemon} active="drill" {panels} bind:panel bind:open {note} {actions} {overlay} onkey={keys}>
  {#snippet upper()}
    <div class="strip" class:touch class:idle={!round} bind:this={strip} bind:clientWidth={width}>
      {#if task?.kind === "square" && task.answer === "board"}
        <div class="ask">{task.square}</div>
      {:else if task?.kind === "square"}
        <div class="ask" class:typed={!refuted} class:refuted>{refuted ? task.square : `${typed[0] ?? "_"}${typed[1] ?? "_"}`}</div>
      {:else if line}
        <div class="meta">{line.title}</div>
        <div class="plies">
          {#each line.plies as each, index (index)}
            {#if index < ply}
              <div class="ply done" class:missed={answered[index] == null}><b>{each.label} {each.san}</b><small>{answered[index] == null ? "missed" : `${answered[index]} ms`}</small></div>
            {:else if index > ply}
              <div class="ply later"><b>{each.label} {line.answer === "board" ? each.san : "·"}</b><small></small></div>
            {:else if line.answer === "board"}
              <div class="ply now"><b>{each.label} {each.san}</b><small></small></div>
            {:else}
              <div class="ply now">
                <b>
                  {each.label}
                  {#if coarse}<span class="said">{said || "…"}</span>{:else}{#key `${cursor}:${ply}`}<input use:focus value={said} oninput={(event) => hear(event.currentTarget.value)} onkeydown={given} autocomplete="off" autocapitalize="off" spellcheck="false" />{/key}{/if}
                </b>
                <small>{coarse ? "" : "enter gives up"}</small>
              </div>
            {/if}
          {/each}
        </div>
      {/if}
    </div>
  {/snippet}

  {#snippet board()}
    <Board {fen} {orientation} {lastMove} dests={playing ? step.dests : {}} movable={playing} coords={$data.coords === true} hint={lit} tints={flash} onsquare={found} onmove={moved} />
  {/snippet}

  {#snippet lower()}
    {#if touch && pad}
      <div class="pad">
        {#if pad === "move"}
          {#each MARKS as text (text)}<button disabled={idle} onclick={() => mark(text)}>{text}</button>{/each}
        {/if}
        {#each FILES as file (file)}<button disabled={idle} onclick={() => (pad === "move" ? mark(file) : spell(file))}>{file}</button>{/each}
        {#each RANKS as rank (rank)}<button disabled={idle} onclick={() => (pad === "move" ? mark(rank) : spell(rank))}>{rank}</button>{/each}
        {#if pad === "move"}
          <button class="wide" disabled={idle} onclick={() => hear(said.slice(0, -1))}>⌫</button>
          <button class="wide" disabled={idle || !step} onclick={() => settle(false)}>give up</button>
        {:else}
          <button class="whole" disabled={idle} onclick={() => spell("⌫")}>⌫</button>
        {/if}
      </div>
    {/if}
    <div class="tally" class:idle={!round}>
      {#if round}
        <span><b>{round.right}</b>right</span>
        <span><b>{round.wrong}</b>wrong</span>
        <span><b>{round.run}</b>in a row</span>
        <span><b>{mean}</b>ms each</span>
        <span class="clock">{left}</span>
      {/if}
    </div>
  {/snippet}

  {#snippet body()}
    <div class="settings">
    {#each settings as setting (setting.field)}
      <div class="setting">
        <span class="label">{setting.label}</span>
        <div class="segment">
          {#each setting.choices as [value, text] (text)}
            <button class:on={$data[setting.field] === value} disabled={busy} onclick={() => set(setting.field, value)}>{text}</button>
          {/each}
        </div>
      </div>
    {/each}
    </div>

    {#if ready && $data.last}
      <div class="stack">
        <span class="label">last round</span>
        <div class="prose">{$data.last.right} right · {$data.last.wrong} wrong</div>
        {#if $data.last.slowest.length}
          <div class="meta">slowest {$data.last.slowest.map((entry) => `${entry.key} ${entry.ms}`).join(" · ")}</div>
        {/if}
        {#if heat.length}
          <div class="heat">
            {#each heat as cell (cell.square)}
              <i class="cell" class:missed={cell.missed} title={cell.ms ? `${cell.square} · ${cell.ms} ms` : cell.square} style:--share="{cell.share}%"></i>
            {/each}
          </div>
          <div class="meta">brighter is slower · red was missed</div>
        {/if}
      </div>
    {/if}

    <div class="meta">space starts · esc ends · a setting ends the round · nothing is kept between rounds</div>
  {/snippet}
</Shell>

<style>
  .strip {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 5px;
    min-height: 84px;
    flex: none;
    padding: 6px 10px;
    box-sizing: border-box;
    border-bottom: 1px solid var(--b0);
  }
  .strip.idle,
  .tally.idle {
    min-height: 0;
    height: 0;
    padding: 0;
    border: none;
  }
  .settings {
    display: flex;
    flex-direction: column;
    gap: 12px;
    container-type: inline-size;
  }
  .setting {
    display: grid;
    grid-template-columns: 8.5em 1fr;
    align-items: center;
    gap: 10px;
  }
  @container (max-width: 440px) {
    .setting {
      grid-template-columns: 1fr;
      gap: 6px;
    }
  }
  .setting .label {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .ask {
    font-family: var(--code);
    font-size: var(--font-size-3xl);
    font-weight: 700;
    line-height: 1;
    letter-spacing: 0.06em;
    color: var(--t1);
  }
  .ask.typed {
    color: var(--primary);
  }
  .ask.refuted {
    color: var(--danger);
  }
  .plies {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: 5px;
    font-family: var(--code);
  }
  .ply {
    display: flex;
    flex-direction: column;
    align-items: center;
    min-width: 48px;
    padding: 3px 7px;
    border: 1px solid var(--b0);
    border-radius: 3px;
    background: var(--s2);
  }
  .ply b {
    font-size: var(--font-size-base);
    font-weight: 700;
    line-height: 1.3;
    color: var(--t1);
    white-space: nowrap;
  }
  .ply small {
    height: 12px;
    font-size: var(--font-size-xs);
    line-height: 12px;
    color: var(--t3);
  }
  .ply.done {
    opacity: 0.55;
  }
  .ply.done.missed b {
    color: var(--danger);
  }
  .ply.now {
    border-color: var(--primary);
  }
  .ply.later b {
    color: var(--t3);
  }
  .strip.touch {
    min-height: 64px;
  }
  .strip.touch .ply {
    min-width: 38px;
    padding: 2px 5px;
  }
  .strip.touch .ply b {
    font-size: var(--font-size-sm);
  }
  .ply .said {
    color: var(--primary);
  }
  .pad {
    display: grid;
    grid-template-columns: repeat(8, 1fr);
    gap: 3px;
    flex: none;
    padding: 5px 6px;
    border-top: 1px solid var(--b0);
    background: var(--s2);
  }
  .pad button {
    min-width: 0;
    height: 40px;
    padding: 0;
    border: 1px solid var(--b0);
    border-radius: 3px;
    background: var(--s1);
    color: var(--t1);
    font-family: var(--code);
    font-size: var(--font-size-sm);
    white-space: nowrap;
    touch-action: manipulation;
    cursor: pointer;
  }
  .pad button:disabled {
    opacity: 0.4;
    cursor: default;
  }
  .pad button:active {
    border-color: var(--primary);
    color: var(--primary);
  }
  .pad .wide {
    grid-column: span 4;
  }
  .pad .whole {
    grid-column: span 8;
  }
  .ply input {
    width: 6ch;
    padding: 0;
    border: none;
    outline: none;
    background: transparent;
    color: var(--primary);
    font: inherit;
    text-align: center;
  }
  .tally {
    display: flex;
    align-items: center;
    gap: 12px;
    height: 34px;
    overflow: hidden;
    white-space: nowrap;
    flex: none;
    padding: 0 10px;
    box-sizing: border-box;
    border-top: 1px solid var(--b0);
    font-family: var(--code);
    font-size: var(--font-size-sm);
    font-variant-numeric: tabular-nums;
    color: var(--t3);
  }
  .tally b {
    margin-right: 5px;
    color: var(--t1);
  }
  .tally .clock {
    margin-left: auto;
    color: var(--primary);
  }
  .heat {
    display: grid;
    grid-template-columns: repeat(8, 1fr);
    gap: 1px;
    width: 136px;
  }
  .cell {
    aspect-ratio: 1;
    background: color-mix(in srgb, var(--primary) var(--share), var(--s2));
  }
  .cell.missed {
    background: var(--danger);
  }
</style>
