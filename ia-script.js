(function () {
  function randomItem(items) {
    return items[Math.floor(Math.random() * items.length)];
  }

  function edgeKey(kind, row, col) {
    return `${kind}:${row}:${col}`;
  }

  function candidateBoxes(edge, size) {
    const candidates = edge.kind === "h"
      ? [[edge.row - 1, edge.col], [edge.row, edge.col]]
      : [[edge.row, edge.col - 1], [edge.row, edge.col]];

    return candidates.filter(([row, col]) => row >= 0 && col >= 0 && row < size - 1 && col < size - 1);
  }

  function boxEdgeKeys(row, col) {
    return [
      edgeKey("h", row, col),
      edgeKey("h", row + 1, col),
      edgeKey("v", row, col),
      edgeKey("v", row, col + 1),
    ];
  }

  function countOwnedEdges(snapshot, row, col, simulatedKey) {
    return boxEdgeKeys(row, col).filter((key) => snapshot.edges[key]?.owner || key === simulatedKey).length;
  }

  function completedByMove(snapshot, moveKey) {
    const edge = snapshot.edges[moveKey];
    if (!edge || edge.owner) return 0;
    return candidateBoxes(edge, snapshot.size).filter(([row, col]) => {
      const box = snapshot.boxes[`${row}:${col}`];
      return box && !box.owner && countOwnedEdges(snapshot, row, col, moveKey) === 4;
    }).length;
  }

  function givesOpponentBox(snapshot, moveKey) {
    const edge = snapshot.edges[moveKey];
    if (!edge || edge.owner) return true;

    return Object.values(snapshot.boxes).some((box) => {
      if (box.owner) return false;
      const closed = countOwnedEdges(snapshot, box.row, box.col, moveKey) === 4;
      if (closed) return false;
      return countOwnedEdges(snapshot, box.row, box.col, moveKey) === 3;
    });
  }

  function scoreMove(snapshot, moveKey, difficulty) {
    const closes = completedByMove(snapshot, moveKey);
    const risky = givesOpponentBox(snapshot, moveKey);
    const centerBias = centerScore(snapshot, moveKey);
    const base = closes * 120 + centerBias;

    if (difficulty === "easy") {
      return base + Math.random() * 80;
    }

    if (difficulty === "medium") {
      return base - (risky ? 34 : 0) + Math.random() * 22;
    }

    return base - (risky ? 90 : 0) + Math.random() * 8;
  }

  function centerScore(snapshot, moveKey) {
    const edge = snapshot.edges[moveKey];
    if (!edge) return 0;
    const middle = (snapshot.size - 1) / 2;
    const row = edge.kind === "h" ? edge.row : edge.row + 0.5;
    const col = edge.kind === "h" ? edge.col + 0.5 : edge.col;
    const distance = Math.abs(row - middle) + Math.abs(col - middle);
    return Math.max(0, 12 - distance);
  }

  function chooseMove(snapshot) {
    const available = Object.keys(snapshot.edges).filter((key) => !snapshot.edges[key].owner);
    if (available.length === 0) return null;

    const difficulty = snapshot.difficulty || "easy";
    const closingMoves = available.filter((key) => completedByMove(snapshot, key) > 0);

    if (difficulty !== "easy" && closingMoves.length > 0) {
      return randomItem(closingMoves);
    }

    return available
      .map((key) => ({ key, score: scoreMove(snapshot, key, difficulty) }))
      .sort((a, b) => b.score - a.score)[0].key;
  }

  window.MorpionStickAI = {
    chooseMove,
  };
}());
