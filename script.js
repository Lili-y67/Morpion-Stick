const SYMBOLS = ["X", "O", "★", "◆", "●", "▲", "✚", "✦", "🔥", "⚡", "👑", "💎", "🍀", "🎯", "🚀", "🌙"];
const REPLAY_KEY = "morpion-stick-replays";
const REPLAY_TTL_MS = 5 * 60 * 1000;
const CURRENT_MATCH_ID = new URLSearchParams(window.location.search).get("match");
const COLOR_PALETTES = [
  "#2dd4bf",
  "#f97316",
  "#38bdf8",
  "#a855f7",
  "#ef4444",
  "#22c55e",
  "#facc15",
  "#06b6d4",
  "#e879f9",
  "#94a3b8",
];

const els = {
  board: document.querySelector("#board"),
  roundLabel: document.querySelector("#roundLabel"),
  turnLabel: document.querySelector("#turnLabel"),
  waitLabel: document.querySelector("#waitLabel"),
  playerOneCard: document.querySelector("#playerOneCard"),
  playerTwoCard: document.querySelector("#playerTwoCard"),
  playerOneLabel: document.querySelector("#playerOneLabel"),
  playerTwoLabel: document.querySelector("#playerTwoLabel"),
  playerOneDot: document.querySelector("#playerOneDot"),
  playerTwoDot: document.querySelector("#playerTwoDot"),
  playerOneScore: document.querySelector("#playerOneScore"),
  playerTwoScore: document.querySelector("#playerTwoScore"),
  playerOneName: document.querySelector("#playerOneName"),
  playerTwoName: document.querySelector("#playerTwoName"),
  playerOneColor: document.querySelector("#playerOneColor"),
  playerTwoColor: document.querySelector("#playerTwoColor"),
  playerOneSymbol: document.querySelector("#playerOneSymbol"),
  playerTwoSymbol: document.querySelector("#playerTwoSymbol"),
  opponentMode: document.querySelector("#opponentMode"),
  customSize: document.querySelector("#customSize"),
  roundTarget: document.querySelector("#roundTarget"),
  turnDelay: document.querySelector("#turnDelay"),
  pointCount: document.querySelector("#pointCount"),
  applySettingsButton: document.querySelector("#applySettingsButton"),
  soundButton: document.querySelector("#soundButton"),
  newRoundButton: document.querySelector("#newRoundButton"),
  resetMatchButton: document.querySelector("#resetMatchButton"),
  filledBoxesStat: document.querySelector("#filledBoxesStat"),
  playerOneRoundsStat: document.querySelector("#playerOneRoundsStat"),
  playerTwoRoundsStat: document.querySelector("#playerTwoRoundsStat"),
  drawRoundsStat: document.querySelector("#drawRoundsStat"),
  replayList: document.querySelector("#replayList"),
  rulesButton: document.querySelector("#rulesButton"),
  closeRulesButton: document.querySelector("#closeRulesButton"),
  rulesPanel: document.querySelector("#rulesPanel"),
  toast: document.querySelector("#toast"),
};

window.openRulesPanel = openRulesPanel;
window.closeRulesPanel = closeRulesPanel;

const state = {
  size: 4,
  round: 1,
  roundTarget: 3,
  turnDelayMs: 5000,
  opponentMode: "local",
  activePlayer: 1,
  locked: false,
  waitingTurn: false,
  hasFirstMove: false,
  soundEnabled: true,
  replayMode: false,
  moveHistory: [],
  players: {
    1: { name: "Joueur 1", color: "#2dd4bf", symbol: "X", boxes: 0, rounds: 0 },
    2: { name: "Joueur 2", color: "#f97316", symbol: "O", boxes: 0, rounds: 0 },
  },
  draws: 0,
  edges: new Map(),
  boxes: new Map(),
};

let replayTimer = null;
let turnDelayTimer = null;
let waitTickTimer = null;
let audioContext = null;

function edgeKey(kind, row, col) {
  return `${kind}:${row}:${col}`;
}

function boxKey(row, col) {
  return `${row}:${col}`;
}

function clampNumber(value, min, max, fallback) {
  const parsed = Number.parseInt(value, 10);
  if (Number.isNaN(parsed)) return fallback;
  return Math.min(max, Math.max(min, parsed));
}

function fillSymbolSelect(select, activeSymbol) {
  select.innerHTML = "";
  SYMBOLS.forEach((symbol) => {
    const option = document.createElement("option");
    option.value = symbol;
    option.textContent = symbol;
    option.selected = symbol === activeSymbol;
    select.append(option);
  });
}

function setupControls() {
  fillSymbolSelect(els.playerOneSymbol, state.players[1].symbol);
  fillSymbolSelect(els.playerTwoSymbol, state.players[2].symbol);

  document.querySelectorAll(".preset").forEach((button) => {
    button.addEventListener("click", () => {
      els.customSize.value = button.dataset.preset;
      document.querySelectorAll(".preset").forEach((preset) => preset.classList.remove("active"));
      button.classList.add("active");
      updatePointHint();
    });
  });

  els.customSize.addEventListener("input", () => {
    document.querySelectorAll(".preset").forEach((preset) => {
      preset.classList.toggle("active", preset.dataset.preset === els.customSize.value);
    });
    updatePointHint();
  });

  [
    els.playerOneName,
    els.playerTwoName,
    els.playerOneColor,
    els.playerTwoColor,
    els.playerOneSymbol,
    els.playerTwoSymbol,
  ].forEach((control) => {
    control.addEventListener("input", updatePlayerLiveSettings);
    control.addEventListener("change", updatePlayerLiveSettings);
  });

  els.applySettingsButton.addEventListener("click", () => applySettings({ feedback: true }));
  els.newRoundButton.addEventListener("click", () => restartCurrentRound());
  els.resetMatchButton.addEventListener("click", resetMatch);
  els.soundButton.addEventListener("click", () => {
    state.soundEnabled = !state.soundEnabled;
    els.soundButton.textContent = state.soundEnabled ? "Son ON" : "Son OFF";
    if (state.soundEnabled) {
      playSound("wait");
    }
  });
  els.rulesButton.addEventListener("click", openRulesPanel);
  els.closeRulesButton.addEventListener("click", closeRulesPanel);
  els.rulesPanel.addEventListener("click", (event) => {
    if (event.target === els.rulesPanel) {
      closeRulesPanel();
    }
  });
}

function openRulesPanel() {
  const panel = document.querySelector("#rulesPanel");
  if (panel) panel.hidden = false;
}

function closeRulesPanel() {
  const panel = document.querySelector("#rulesPanel");
  if (panel) panel.hidden = true;
}

function applySettings({ feedback = false } = {}) {
  state.size = clampNumber(els.customSize.value, 3, 12, 4);
  state.roundTarget = clampNumber(els.roundTarget.value, 1, 10, 3);
  state.turnDelayMs = clampNumber(els.turnDelay.value, 0, 30, 5) * 1000;
  state.opponentMode = els.opponentMode.value;
  assignModePalettes();
  updatePlayerLiveSettings();
  els.customSize.value = state.size;
  els.roundTarget.value = state.roundTarget;
  els.turnDelay.value = state.turnDelayMs / 1000;
  resetMatch();
  if (feedback) {
    flashApplyButton();
  }
}

function updatePlayerLiveSettings() {
  state.players[1].name = state.opponentMode === "ai-vs-ai"
    ? "IA Cyan"
    : normalizeName(els.playerOneName.value, "Joueur 1");
  state.players[2].name = state.opponentMode === "local"
    ? normalizeName(els.playerTwoName.value, "Joueur 2")
    : aiName(state.opponentMode);
  if (state.opponentMode !== "ai-vs-ai") {
    applyPlayerColor(1, els.playerOneColor.value);
  }
  if (state.opponentMode === "local") {
    applyPlayerColor(2, els.playerTwoColor.value);
  }
  ensureDistinctPlayerPalettes();
  state.players[1].symbol = els.playerOneSymbol.value;
  state.players[2].symbol = els.playerTwoSymbol.value;
  renderBoard();
  renderHeader();
}

function assignModePalettes() {
  if (state.opponentMode === "ai-vs-ai") {
    const first = randomColor();
    const second = randomColor(first);
    applyPlayerColor(1, first);
    applyPlayerColor(2, second);
    syncColorInputs();
    return;
  }

  if (state.opponentMode !== "local") {
    applyPlayerColor(2, randomColor(els.playerOneColor.value));
    syncColorInputs();
  }
}

function randomColor(excludedColor = null) {
  const normalizedExcluded = excludedColor ? normalizeHex(excludedColor) : null;
  const options = COLOR_PALETTES.filter((color) => normalizeHex(color) !== normalizedExcluded);
  return options[Math.floor(Math.random() * options.length)];
}

function applyPlayerColor(playerId, color) {
  state.players[playerId].color = normalizeHex(color);
}

function ensureDistinctPlayerPalettes() {
  if (normalizeHex(state.players[1].color) !== normalizeHex(state.players[2].color)) {
    syncColorInputs();
    return;
  }

  applyPlayerColor(2, randomColor(state.players[1].color));
  syncColorInputs();
  showToast("Couleur déjà utilisée : nouvelle palette générée.");
}

function syncColorInputs() {
  els.playerOneColor.value = state.players[1].color;
  els.playerTwoColor.value = state.players[2].color;
}

function normalizeHex(color) {
  const value = String(color || "").trim().toLowerCase();
  return /^#[0-9a-f]{6}$/.test(value) ? value : "#2dd4bf";
}

function resetMatch() {
  state.round = 1;
  state.players[1].rounds = 0;
  state.players[2].rounds = 0;
  state.draws = 0;
  startRound({ keepMatch: true });
}

function restartCurrentRound() {
  startRound({ keepMatch: true, forceStarter: 1 });
  showToast("Manche relancée.");
}

function startRound({ keepMatch = false, forceNext = false, forceStarter = null } = {}) {
  if (forceNext && state.round < state.roundTarget) {
    state.round += 1;
  } else if (forceNext && state.round >= state.roundTarget) {
    finalizeMatch();
    return;
  } else if (!keepMatch) {
    state.round = 1;
  }

  state.locked = false;
  state.waitingTurn = false;
  state.hasFirstMove = false;
  state.replayMode = false;
  window.clearTimeout(replayTimer);
  clearTurnDelay();
  lockTimerConfig(false);
  state.activePlayer = forceStarter || (state.round % 2 === 0 ? 2 : 1);
  state.players[1].boxes = 0;
  state.players[2].boxes = 0;
  state.moveHistory = [];
  state.edges = buildEdges(state.size);
  state.boxes = buildBoxes(state.size);
  render();
  if (isAiTurn()) {
    window.setTimeout(() => scheduleAiMove(460), 0);
  }
}

function buildEdges(size) {
  const edges = new Map();
  for (let row = 0; row < size; row += 1) {
    for (let col = 0; col < size - 1; col += 1) {
      edges.set(edgeKey("h", row, col), { kind: "h", row, col, owner: null });
    }
  }
  for (let row = 0; row < size - 1; row += 1) {
    for (let col = 0; col < size; col += 1) {
      edges.set(edgeKey("v", row, col), { kind: "v", row, col, owner: null });
    }
  }
  return edges;
}

function buildBoxes(size) {
  const boxes = new Map();
  for (let row = 0; row < size - 1; row += 1) {
    for (let col = 0; col < size - 1; col += 1) {
      boxes.set(boxKey(row, col), { row, col, owner: null });
    }
  }
  return boxes;
}

function claimEdge(key) {
  if (state.locked) return;
  const edge = state.edges.get(key);
  if (!edge || edge.owner) return;

  if (hasMandatoryCapture() && !wouldCompleteAnyBox(key)) {
    if (isAiTurn()) {
      const forcedMove = pickMandatoryCaptureEdge();
      if (forcedMove && forcedMove !== key) {
        claimEdge(forcedMove);
      }
      return;
    }
    showToast("Capture obligatoire : ferme une case disponible.");
    window.alert("Capture obligatoire : tu dois remplir une case si c'est possible.");
    startTurnTimer();
    return;
  }

  clearTurnDelay();

  if (!state.hasFirstMove) {
    state.hasFirstMove = true;
    lockTimerConfig(true);
  }

  edge.owner = state.activePlayer;
  const ownerId = state.activePlayer;
  const completedBoxes = collectCompletedBoxes(edge);
  playSound("stick");

  if (completedBoxes.length > 0) {
    completedBoxes.forEach((box) => {
      box.owner = state.activePlayer;
      state.players[state.activePlayer].boxes += 1;
    });
    playSound("capture");
  } else {
    state.activePlayer = state.activePlayer === 1 ? 2 : 1;
  }

  if (!state.replayMode) {
    state.moveHistory.push({
      key,
      player: ownerId,
      completed: completedBoxes.map((box) => boxKey(box.row, box.col)),
    });
  }

  render();

  if (isRoundComplete()) {
    endRound();
  } else {
    startTurnTimer();
  }
}

function collectCompletedBoxes(edge) {
  const candidates = [];
  if (edge.kind === "h") {
    candidates.push([edge.row - 1, edge.col], [edge.row, edge.col]);
  } else {
    candidates.push([edge.row, edge.col - 1], [edge.row, edge.col]);
  }

  return candidates
    .map(([row, col]) => state.boxes.get(boxKey(row, col)))
    .filter((box) => box && !box.owner && isBoxClosed(box.row, box.col));
}

function hasMandatoryCapture() {
  return [...state.edges.keys()].some((key) => {
    const edge = state.edges.get(key);
    return edge && !edge.owner && wouldCompleteAnyBox(key);
  });
}

function wouldCompleteAnyBox(edgeOrKey) {
  const edge = typeof edgeOrKey === "string" ? state.edges.get(edgeOrKey) : edgeOrKey;
  const pendingKey = typeof edgeOrKey === "string"
    ? edgeOrKey
    : findEdgeKey(edgeOrKey);
  if (!edge || edge.owner || !pendingKey) return false;

  const candidates = [];
  if (edge.kind === "h") {
    candidates.push([edge.row - 1, edge.col], [edge.row, edge.col]);
  } else {
    candidates.push([edge.row, edge.col - 1], [edge.row, edge.col]);
  }

  return candidates.some(([row, col]) => {
    const box = state.boxes.get(boxKey(row, col));
    return box && !box.owner && wouldCloseBox(row, col, pendingKey);
  });
}

function wouldCloseBox(row, col, pendingKey) {
  return [
    edgeKey("h", row, col),
    edgeKey("h", row + 1, col),
    edgeKey("v", row, col),
    edgeKey("v", row, col + 1),
  ].every((key) => key === pendingKey || Boolean(state.edges.get(key)?.owner));
}

function findEdgeKey(targetEdge) {
  if (!targetEdge) return null;
  return edgeKey(targetEdge.kind, targetEdge.row, targetEdge.col);
}

function isBoxClosed(row, col) {
  return [
    edgeKey("h", row, col),
    edgeKey("h", row + 1, col),
    edgeKey("v", row, col),
    edgeKey("v", row, col + 1),
  ].every((key) => state.edges.get(key)?.owner);
}

function isRoundComplete() {
  return [...state.edges.values()].every((edge) => edge.owner);
}

function startTurnTimer() {
  clearTurnDelay();
  if (state.locked || state.replayMode || isRoundComplete()) return;

  if (isAiTurn()) {
    scheduleAiMove(460);
    return;
  }

  if (state.turnDelayMs <= 0) return;
  state.waitingTurn = true;
  renderHeader();
  playSound("wait");
  tickWaitLabel(Math.ceil(state.turnDelayMs / 1000));
  turnDelayTimer = window.setTimeout(() => {
    const move = pickRandomAvailableEdge();
    clearTurnDelay();
    if (move) {
      showToast("Temps écoulé : bâton aléatoire posé.");
      claimEdge(move);
    }
  }, state.turnDelayMs);
}

function scheduleAiMove(delay = 460) {
  if (!isAiTurn() || state.locked) return;
  state.locked = true;
  renderHeader();
  setTimeout(() => {
    state.locked = false;
    let move = window.MorpionStickAI?.chooseMove(buildAiSnapshot());
    const chosenEdge = move ? state.edges.get(move) : null;
    if (move && hasMandatoryCapture() && (!chosenEdge || !wouldCompleteAnyBox(move))) {
      move = pickMandatoryCaptureEdge();
    }
    if (move) {
      claimEdge(move);
    }
  }, delay);
}

function pickRandomAvailableEdge() {
  const forcedMove = pickMandatoryCaptureEdge();
  if (forcedMove) return forcedMove;
  const available = [...state.edges.entries()]
    .filter(([, edge]) => !edge.owner)
    .map(([key]) => key);
  if (available.length === 0) return null;
  return available[Math.floor(Math.random() * available.length)];
}

function pickMandatoryCaptureEdge() {
  const entry = [...state.edges.entries()].find(([key, edge]) => !edge.owner && wouldCompleteAnyBox(key));
  return entry ? entry[0] : null;
}

function buildAiSnapshot() {
  return {
    size: state.size,
    difficulty: aiDifficulty(),
    edges: Object.fromEntries([...state.edges.entries()].map(([key, edge]) => [key, { ...edge }])),
    boxes: Object.fromEntries([...state.boxes.entries()].map(([key, box]) => [key, { ...box }])),
  };
}

function isAiTurn() {
  if (state.opponentMode === "ai-vs-ai") return true;
  return state.opponentMode !== "local" && state.activePlayer === 2;
}

function aiDifficulty() {
  if (state.opponentMode === "ai-vs-ai") return "medium";
  return state.opponentMode.replace("ai-", "");
}

function endRound() {
  state.locked = true;
  const p1 = state.players[1].boxes;
  const p2 = state.players[2].boxes;

  if (p1 > p2) {
    state.players[1].rounds += 1;
    saveReplay(1);
    playSound("roundEnd");
    showToast(`${state.players[1].name} gagne la manche ${state.round} avec ${p1} carrés.`);
  } else if (p2 > p1) {
    state.players[2].rounds += 1;
    saveReplay(2);
    playSound("roundEnd");
    showToast(`${state.players[2].name} gagne la manche ${state.round} avec ${p2} carrés.`);
  } else {
    state.draws += 1;
    saveReplay(null);
    playSound("roundEnd");
    showToast(`Manche ${state.round} terminée en égalité.`);
  }

  renderStats();

  if (state.round >= state.roundTarget) {
    setTimeout(finalizeMatch, 650);
  } else {
    setTimeout(() => startRound({ keepMatch: true, forceNext: true }), 900);
  }
}

function finalizeMatch() {
  state.locked = true;
  const p1 = state.players[1].rounds;
  const p2 = state.players[2].rounds;
  playSound("matchEnd");
  if (p1 > p2) {
    showToast(`Match terminé : ${state.players[1].name} gagne ${p1} à ${p2}.`);
  } else if (p2 > p1) {
    showToast(`Match terminé : ${state.players[2].name} gagne ${p2} à ${p1}.`);
  } else {
    showToast(`Match terminé : égalité ${p1} à ${p2}.`);
  }
  submitFinishedMatch();
  render();
}

function submitFinishedMatch() {
  if (!window.fetch || state.replayMode) return;
  const p1 = state.players[1].rounds;
  const p2 = state.players[2].rounds;
  const payload = {
    matchId: CURRENT_MATCH_ID,
    userWon: p1 > p2,
    roundsWon: p1,
    boxesCaptured: state.players[1].boxes,
    opponent: state.players[2].name,
  };

  fetch("/api/matches", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  }).catch(() => {});
}

function saveReplay(winnerId) {
  const now = Date.now();
  const replay = {
    id: `${now}-${Math.random().toString(16).slice(2)}`,
    createdAt: now,
    expiresAt: now + REPLAY_TTL_MS,
    round: state.round,
    size: state.size,
    opponentMode: state.opponentMode,
    winnerId,
    players: {
      1: { ...state.players[1] },
      2: { ...state.players[2] },
    },
    moves: state.moveHistory.slice(),
  };
  const replays = readReplays();
  replays.unshift(replay);
  localStorage.setItem(REPLAY_KEY, JSON.stringify(replays.slice(0, 10)));
  renderReplays();
}

function readReplays() {
  const now = Date.now();
  try {
    const parsed = JSON.parse(localStorage.getItem(REPLAY_KEY) || "[]");
    const active = Array.isArray(parsed) ? parsed.filter((replay) => replay.expiresAt > now) : [];
    if (active.length !== parsed.length) {
      localStorage.setItem(REPLAY_KEY, JSON.stringify(active));
    }
    return active;
  } catch {
    return [];
  }
}

function render() {
  renderBoard();
  renderHeader();
  renderStats();
  renderReplays();
}

function renderBoard() {
  const cell = 100 / (state.size - 1);
  const edgeInset = state.size > 8 ? 6 : 9;
  const edgeThickness = state.size > 8 ? 9 : 12;
  const boxInset = state.size > 8 ? 10 : 18;
  const dotSize = state.size > 8 ? 10 : 12;
  els.board.style.setProperty("--preview-color", state.players[state.activePlayer].color);
  els.board.style.setProperty("--dot-size", `${dotSize}px`);
  els.board.innerHTML = "";

  state.boxes.forEach((box) => {
    if (!box.owner) return;
    const owner = state.players[box.owner];
    const symbol = document.createElement("div");
    symbol.className = "box-symbol";
    symbol.textContent = owner.symbol;
    symbol.style.setProperty("--owner-color", owner.color);
    symbol.style.left = `${(box.col + 0.5) * cell}%`;
    symbol.style.top = `${(box.row + 0.5) * cell}%`;
    symbol.style.width = `calc(${cell}% - ${boxInset}px)`;
    symbol.style.height = `calc(${cell}% - ${boxInset}px)`;
    els.board.append(symbol);
  });

  state.edges.forEach((edge, key) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = `edge ${edge.kind === "h" ? "horizontal" : "vertical"}${edge.owner ? " claimed" : ""}`;
    button.setAttribute("aria-label", edge.kind === "h" ? "Tracer un bâton horizontal" : "Tracer un bâton vertical");
    button.disabled = Boolean(edge.owner) || state.locked;
    if (edge.owner) {
      const owner = state.players[edge.owner];
      button.style.setProperty("--edge-color", owner.color);
    }
    button.style.setProperty(edge.kind === "h" ? "height" : "width", `${edgeThickness}px`);
    if (edge.kind === "h") {
      button.style.left = `calc(${edge.col * cell}% + ${edgeInset}px)`;
      button.style.top = `${edge.row * cell}%`;
      button.style.width = `calc(${cell}% - ${edgeInset * 2}px)`;
    } else {
      button.style.left = `${edge.col * cell}%`;
      button.style.top = `calc(${edge.row * cell}% + ${edgeInset}px)`;
      button.style.height = `calc(${cell}% - ${edgeInset * 2}px)`;
    }
    button.addEventListener("click", () => claimEdge(key));
    els.board.append(button);
  });

  for (let row = 0; row < state.size; row += 1) {
    for (let col = 0; col < state.size; col += 1) {
      const dot = document.createElement("span");
      dot.className = "dot";
      dot.style.left = `${col * cell}%`;
      dot.style.top = `${row * cell}%`;
      els.board.append(dot);
    }
  }
}

function renderHeader() {
  const active = state.players[state.activePlayer];
  els.roundLabel.textContent = `Manche ${state.round} / ${state.roundTarget}`;
  els.turnLabel.textContent = state.replayMode ? "Replay en cours" : state.locked && !isRoundComplete() ? "IA en réflexion" : state.locked ? "Manche terminée" : `Tour de ${active.name}`;
  els.turnLabel.style.color = active.color;
  if (!state.waitingTurn) {
    els.waitLabel.textContent = "";
  }

  els.playerOneScore.textContent = formatBoxes(state.players[1].boxes);
  els.playerTwoScore.textContent = formatBoxes(state.players[2].boxes);
  els.playerOneLabel.textContent = state.players[1].name;
  els.playerTwoLabel.textContent = state.players[2].name;
  els.playerOneDot.style.background = state.players[1].color;
  els.playerTwoDot.style.background = state.players[2].color;

  els.playerOneCard.classList.toggle("active", state.activePlayer === 1 && !state.locked);
  els.playerTwoCard.classList.toggle("active", state.activePlayer === 2 && !state.locked);
  els.playerOneCard.style.setProperty("--active-color", state.players[1].color);
  els.playerTwoCard.style.setProperty("--active-color", state.players[2].color);
}

function normalizeName(value, fallback) {
  const cleaned = String(value || "").trim().slice(0, 18);
  return cleaned || fallback;
}

function aiName(mode) {
  if (mode === "ai-easy") return "IA Facile";
  if (mode === "ai-medium") return "IA Moyen";
  if (mode === "ai-hard") return "IA Difficile";
  if (mode === "ai-vs-ai") return "IA Magenta";
  return normalizeName(els.playerTwoName.value, "Joueur 2");
}

function renderStats() {
  const filled = state.players[1].boxes + state.players[2].boxes;
  els.filledBoxesStat.textContent = filled;
  els.playerOneRoundsStat.textContent = state.players[1].rounds;
  els.playerTwoRoundsStat.textContent = state.players[2].rounds;
  els.drawRoundsStat.textContent = state.draws;
  updatePointHint();
}

function renderReplays() {
  const replays = readReplays();
  els.replayList.innerHTML = "";

  if (replays.length === 0) {
    const empty = document.createElement("p");
    empty.className = "empty-replay";
    empty.textContent = "Aucun replay temporaire.";
    els.replayList.append(empty);
    return;
  }

  replays.forEach((replay) => {
    const button = document.createElement("button");
    const title = document.createElement("strong");
    const details = document.createElement("span");
    const winner = replay.winnerId ? replay.players[replay.winnerId].name : "Égalité";
    const secondsLeft = Math.max(0, Math.ceil((replay.expiresAt - Date.now()) / 1000));
    button.type = "button";
    button.className = "replay-button";
    title.textContent = `Manche ${replay.round}`;
    details.textContent = `${winner} · expire dans ${formatReplayTime(secondsLeft)}`;
    button.append(title, details);
    button.addEventListener("click", () => playReplay(replay.id));
    els.replayList.append(button);
  });
}

function playReplay(replayId) {
  const replay = readReplays().find((item) => item.id === replayId);
  if (!replay) {
    renderReplays();
    showToast("Replay expiré.");
    return;
  }

  window.clearTimeout(replayTimer);
  clearTurnDelay();
  state.replayMode = true;
  state.locked = true;
  state.size = replay.size;
  state.players[1] = { ...replay.players[1], boxes: 0 };
  state.players[2] = { ...replay.players[2], boxes: 0 };
  state.edges = buildEdges(state.size);
  state.boxes = buildBoxes(state.size);
  state.moveHistory = [];
  state.round = replay.round;
  render();
  showToast("Replay lancé.");
  runReplayMove(replay.moves, 0);
}

function runReplayMove(moves, index) {
  if (!state.replayMode) return;
  if (index >= moves.length) {
    state.locked = true;
    render();
    showToast("Replay terminé.");
    return;
  }

  const move = moves[index];
  const edge = state.edges.get(move.key);
  if (edge) {
    edge.owner = move.player;
    state.activePlayer = move.player;
    (move.completed || []).forEach((key) => {
      const box = state.boxes.get(key);
      if (box && !box.owner) {
        box.owner = move.player;
        state.players[move.player].boxes += 1;
      }
    });
  }

  render();
  replayTimer = window.setTimeout(() => runReplayMove(moves, index + 1), 280);
}

function updatePointHint() {
  const size = clampNumber(els.customSize.value, 3, 12, state.size);
  const points = size * size;
  const boxes = (size - 1) * (size - 1);
  els.pointCount.textContent = `${size} x ${size} points, ${boxes} carrés possibles`;
}

function formatBoxes(count) {
  return `${count} carré${count > 1 ? "s" : ""}`;
}

function formatReplayTime(seconds) {
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  return `${minutes}:${String(rest).padStart(2, "0")}`;
}

function lockTimerConfig(locked) {
  els.turnDelay.disabled = locked;
  els.turnDelay.closest(".field")?.classList.toggle("locked", locked);
}

function clearTurnDelay() {
  window.clearTimeout(turnDelayTimer);
  window.clearInterval(waitTickTimer);
  state.waitingTurn = false;
  els.waitLabel.textContent = "";
}

function tickWaitLabel(seconds) {
  let remaining = seconds;
  els.waitLabel.textContent = `Prochain coup dans ${remaining}s`;
  waitTickTimer = window.setInterval(() => {
    remaining -= 1;
    if (remaining <= 0) {
      window.clearInterval(waitTickTimer);
      els.waitLabel.textContent = "";
      return;
    }
    playSound("wait");
    els.waitLabel.textContent = `Prochain coup dans ${remaining}s`;
  }, 1000);
}

function getAudioContext() {
  if (!audioContext) {
    audioContext = new (window.AudioContext || window.webkitAudioContext)();
  }
  if (audioContext.state === "suspended") {
    audioContext.resume();
  }
  return audioContext;
}

function playTone({ frequency, duration, type = "square", volume = 0.045, slideTo = null, delay = 0 }) {
  if (!state.soundEnabled) return;
  const ctx = getAudioContext();
  const start = ctx.currentTime + delay;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(frequency, start);
  if (slideTo) {
    osc.frequency.exponentialRampToValueAtTime(slideTo, start + duration);
  }
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(volume, start + 0.01);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(start);
  osc.stop(start + duration + 0.02);
}

function playSound(kind) {
  if (!state.soundEnabled) return;
  if (kind === "stick") {
    playTone({ frequency: 260, slideTo: 520, duration: 0.08, type: "square", volume: 0.05 });
  } else if (kind === "capture") {
    playTone({ frequency: 620, duration: 0.07, type: "triangle", volume: 0.05 });
    playTone({ frequency: 820, duration: 0.09, type: "triangle", volume: 0.045, delay: 0.07 });
  } else if (kind === "wait") {
    playTone({ frequency: 180, duration: 0.05, type: "sine", volume: 0.025 });
  } else if (kind === "roundEnd") {
    playTone({ frequency: 392, duration: 0.09, type: "square", volume: 0.045 });
    playTone({ frequency: 523, duration: 0.11, type: "square", volume: 0.045, delay: 0.08 });
  } else if (kind === "matchEnd") {
    playTone({ frequency: 330, duration: 0.10, type: "triangle", volume: 0.05 });
    playTone({ frequency: 494, duration: 0.10, type: "triangle", volume: 0.05, delay: 0.09 });
    playTone({ frequency: 659, duration: 0.16, type: "triangle", volume: 0.05, delay: 0.18 });
  }
}

let toastTimeout;
function showToast(message) {
  window.clearTimeout(toastTimeout);
  els.toast.textContent = message;
  els.toast.classList.add("show");
  toastTimeout = window.setTimeout(() => els.toast.classList.remove("show"), 2800);
}

let applyButtonTimeout;
function flashApplyButton() {
  window.clearTimeout(applyButtonTimeout);
  els.applySettingsButton.textContent = "Configuration appliqué";
  els.applySettingsButton.disabled = true;
  els.applySettingsButton.classList.add("applied");
  applyButtonTimeout = window.setTimeout(() => {
    els.applySettingsButton.textContent = "Appliquer la configuration";
    els.applySettingsButton.disabled = false;
    els.applySettingsButton.classList.remove("applied");
  }, 5000);
}

setupControls();
applySettings({ feedback: false });
window.setInterval(renderReplays, 1000);
