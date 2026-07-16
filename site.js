(function () {
  const nav = document.querySelector("[data-site-nav]");
  const loginForm = document.querySelector("[data-login-form]");
  const profileRoot = document.querySelector("[data-profile-root]");
  const playersRoot = document.querySelector("[data-players-root]");
  const leaderboardRoot = document.querySelector("[data-leaderboard-root]");
  const homeRoot = document.querySelector("[data-home-root]");
  const queueStatus = document.querySelector("[data-queue-status]");
  const queueMessage = document.querySelector("[data-queue-message]");
  const homeUser = document.querySelector("[data-home-user]");
  const matchBanner = document.querySelector("[data-match-banner]");
  let queuePollTimer = null;

  async function api(path, options = {}) {
    const response = await fetch(path, {
      headers: { "Content-Type": "application/json", ...(options.headers || {}) },
      ...options,
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(data.error || "Erreur serveur.");
    }
    return data;
  }

  function statLine(label, value) {
    return `<article><span>${label}</span><strong>${value}</strong></article>`;
  }

  function playerCard(player, rank = null) {
    const stats = player.stats || {};
    const custom = player.customization || {};
    const avatar = avatarMarkup(player);
    return `
      <article class="directory-card" style="--card-color: ${custom.color || "#00f5ff"}">
        <div class="directory-rank">${rank ? `#${rank}` : avatar}</div>
        <div>
          <h3>${escapeHtml(player.username)} <span class="status-pill ${player.online ? "online" : "offline"}">${player.online ? "Online" : "Offline"}</span></h3>
          <p>${escapeHtml(custom.title || "Local arcade player")}</p>
          <span>${stats.elo || 1000} Elo · ${stats.matchesWon || 0} parties gagnées · ${stats.roundsWon || 0} manches · ${stats.pointsWon || stats.boxesCaptured || 0} points</span>
        </div>
      </article>
    `;
  }

  function avatarMarkup(user) {
    const custom = user?.customization || {};
    if (custom.avatar) {
      return `<img class="avatar-img" src="${escapeHtml(custom.avatar)}" alt="">`;
    }
    return `<span>${escapeHtml(custom.symbol || user?.username?.slice(0, 1) || "X")}</span>`;
  }

  function escapeHtml(value) {
    return String(value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#039;");
  }

  async function renderNav() {
    if (!nav) return;
    try {
      const { user } = await api("/api/me");
      nav.innerHTML = `
        <a href="/">Accueil</a>
        <a href="/players.html">Joueurs</a>
        <a href="/leaderboard.html">Leaderboard</a>
        ${user ? `<a href="/profile.html">Profil</a><button type="button" data-logout>Déconnexion</button>` : `<a href="/login.html">Login</a>`}
      `;
      nav.querySelector("[data-logout]")?.addEventListener("click", async () => {
        await api("/api/auth/logout", { method: "POST" });
        window.location.href = "/";
      });
    } catch {
      nav.innerHTML = `
        <a href="/">Accueil</a>
        <a href="/players.html">Joueurs</a>
        <a href="/leaderboard.html">Leaderboard</a>
        <a href="/login.html">Login</a>
      `;
    }
  }

  function setupLogin() {
    if (!loginForm) return;
    const message = document.querySelector("[data-login-message]");
    loginForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      const action = event.submitter?.dataset.action || "login";
      const form = new FormData(loginForm);
      try {
        await api(`/api/auth/${action}`, {
          method: "POST",
          body: JSON.stringify({
            username: form.get("username"),
            password: form.get("password"),
          }),
        });
        window.location.href = "/profile.html";
      } catch (error) {
        message.textContent = error.message;
      }
    });

    document.querySelector("[data-discord-login]")?.addEventListener("click", async () => {
      try {
        await api("/api/auth/discord");
      } catch (error) {
        message.textContent = error.message;
      }
    });
  }

  async function renderProfile() {
    if (!profileRoot) return;
    const { user, eloHistory = [] } = await api("/api/me");
    if (!user) {
      profileRoot.innerHTML = `
        <section class="rules-card">
          <h1>Profil <span>joueur</span></h1>
          <p class="page-copy">Connecte-toi pour garder tes stats et ta customisation.</p>
          <a class="panel-link" href="/login.html">Se connecter</a>
        </section>
      `;
      return;
    }

    const stats = user.stats || {};
    const custom = user.customization || {};
    profileRoot.innerHTML = `
      <section class="profile-hero-card">
        <div class="profile-cover" style="--profile-color: ${custom.color || "#2dd4bf"}">
          <div class="profile-avatar">
            ${avatarMarkup(user)}
            <span class="profile-status ${user.online ? "online" : "offline"}"></span>
          </div>
          <div>
            <p class="eyebrow">Player profile</p>
            <h1>${escapeHtml(user.username)} <span>${escapeHtml(custom.symbol || "X")}</span></h1>
            <p class="page-copy">${escapeHtml(custom.title || "Local arcade player")} · ${user.online ? "En ligne" : "Hors ligne"}</p>
          </div>
          <div class="elo-badge">
            <span>Elo</span>
            <strong>${stats.elo || 1000}</strong>
          </div>
        </div>

        <div class="profile-layout">
          <div class="profile-main">
            <div class="stats-grid profile-stats">
              ${statLine("Parties jouées", stats.matchesPlayed || 0)}
              ${statLine("Parties gagnées", stats.matchesWon || 0)}
              ${statLine("Manches gagnées", stats.roundsWon || 0)}
              ${statLine("Points gagnés", stats.pointsWon || stats.boxesCaptured || 0)}
              ${statLine("Peak Elo", stats.peakElo || stats.elo || 1000)}
            </div>
            <section class="elo-panel">
              <div class="leaderboard-title">
                <h2>Courbe Elo</h2>
                <span class="replay-expiry">${eloHistory.length} points</span>
              </div>
              ${renderEloChart(eloHistory)}
            </section>
          </div>
          <form class="profile-form profile-custom-panel" data-custom-form>
            <h2>Custom</h2>
            <label class="field"><span>Couleur favorite</span><input name="color" type="color" value="${custom.color || "#2dd4bf"}"></label>
            <label class="field"><span>Symbole</span><input name="symbol" maxlength="4" value="${escapeHtml(custom.symbol || "X")}"></label>
            <label class="field"><span>Titre profil</span><input name="title" maxlength="40" value="${escapeHtml(custom.title || "Local arcade player")}"></label>
            <label class="field"><span>Avatar URL</span><input name="avatar" maxlength="300" value="${escapeHtml(custom.avatar || "")}" placeholder="https://..."></label>
            <button class="primary" type="submit">Sauver la custom</button>
          </form>
        </div>
      </section>
    `;

    profileRoot.querySelector("[data-custom-form]").addEventListener("submit", async (event) => {
      event.preventDefault();
      const form = new FormData(event.currentTarget);
      await api("/api/me/customization", {
        method: "PATCH",
        body: JSON.stringify({
          color: form.get("color"),
          symbol: form.get("symbol"),
          title: form.get("title"),
          avatar: form.get("avatar"),
        }),
      });
      renderProfile();
    });
  }

  function renderEloChart(points) {
    const safePoints = Array.isArray(points) && points.length ? points : [{ elo: 1000 }, { elo: 1000 }];
    const values = safePoints.map((point) => Number(point.elo) || 1000);
    const min = Math.min(...values) - 24;
    const max = Math.max(...values) + 24;
    const range = Math.max(1, max - min);
    const width = 520;
    const height = 180;
    const coords = values.map((value, index) => {
      const x = values.length === 1 ? width / 2 : (index / (values.length - 1)) * width;
      const y = height - ((value - min) / range) * height;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    });
    const last = values[values.length - 1];
    return `
      <div class="elo-chart">
        <svg viewBox="0 0 ${width} ${height}" role="img" aria-label="Courbe Elo">
          <polyline class="elo-grid-line" points="0,${height - 28} ${width},${height - 28}"></polyline>
          <polyline class="elo-line" points="${coords.join(" ")}"></polyline>
          ${coords.map((coord) => `<circle class="elo-dot" cx="${coord.split(",")[0]}" cy="${coord.split(",")[1]}" r="4"></circle>`).join("")}
        </svg>
        <strong>${last} Elo</strong>
      </div>
    `;
  }

  async function renderPlayers() {
    if (!playersRoot) return;
    const { players } = await api("/api/players");
    playersRoot.innerHTML = players.length
      ? players.map((player) => playerCard(player)).join("")
      : `<p class="page-copy">Aucun joueur local pour l’instant.</p>`;
  }

  async function renderLeaderboard() {
    if (!leaderboardRoot) return;
    const { players } = await api("/api/leaderboard");
    leaderboardRoot.innerHTML = players.length
      ? players.map((player, index) => playerCard(player, index + 1)).join("")
      : `<div class="leaderboard-placeholder"><strong>Classement en attente</strong><p>Connecte-toi et termine des matchs pour alimenter le leaderboard local.</p></div>`;
  }

  function renderQueueStatus(queue) {
    if (!queueStatus) return;
    const waiting = queue.waiting || [];
    const currentUserId = queue.user?.id;
    const isWaiting = waiting.some((player) => player.id === currentUserId);
    const match = queue.activeMatch;

    if (match) {
      queueStatus.innerHTML = `
        <strong>Match trouvé</strong>
        <span>${escapeHtml(match.players.map((player) => player.username).join(" vs "))}</span>
        <a class="panel-link" href="/game.html?match=${encodeURIComponent(match.id)}">Entrer dans la game</a>
      `;
      return;
    }

    queueStatus.innerHTML = `
      <strong>${waiting.length} joueur${waiting.length > 1 ? "s" : ""} en attente</strong>
      <span>${isWaiting ? "Tu es dans la queue. On attend un adversaire." : "Rejoins la queue pour lancer une partie online."}</span>
      ${waiting.length ? `<small>${waiting.map((player) => escapeHtml(player.username)).join(" · ")}</small>` : ""}
    `;
  }

  async function refreshQueue() {
    if (!homeRoot) return;
    try {
      const queue = await api("/api/queue/status");
      renderQueueStatus(queue);
      renderHomeUser(queue.user);
      if (queue.activeMatch) {
        window.location.href = `/game.html?match=${encodeURIComponent(queue.activeMatch.id)}`;
      }
    } catch (error) {
      if (queueStatus) {
        queueStatus.innerHTML = `<strong>Queue indisponible</strong><span>${escapeHtml(error.message)}</span>`;
      }
    }
  }

  function renderHomeUser(user) {
    if (!homeUser) return;
    if (!user) {
      homeUser.innerHTML = `
        <h2>Profil joueur</h2>
        <p class="leaderboard-note">Connecte-toi pour sauvegarder ton Elo, tes stats et ta customisation.</p>
        <a class="panel-link" href="/login.html">Se connecter</a>
      `;
      return;
    }
    const stats = user.stats || {};
    const custom = user.customization || {};
    homeUser.innerHTML = `
      <div class="leaderboard-title">
        <div>
          <h2>${escapeHtml(user.username)}</h2>
          <p class="leaderboard-note">${escapeHtml(custom.title || "Local arcade player")}</p>
        </div>
        <span class="profile-orb mini-orb" style="--profile-color: ${custom.color || "#2dd4bf"}"></span>
      </div>
      <div class="mini-stats">
        <span>${stats.elo || 1000} Elo</span>
        <span>${stats.matchesWon || 0} victoires</span>
        <span>${stats.pointsWon || stats.boxesCaptured || 0} points</span>
      </div>
    `;
  }

  function setupQueue() {
    if (!homeRoot) return;
    document.querySelector("[data-queue-join]")?.addEventListener("click", async () => {
      try {
        const queue = await api("/api/queue/join", { method: "POST" });
        queueMessage.textContent = queue.activeMatch ? "Match trouvé." : "Tu es dans la queue.";
        renderQueueStatus(queue);
        if (queue.activeMatch) {
          window.location.href = `/game.html?match=${encodeURIComponent(queue.activeMatch.id)}`;
        }
      } catch (error) {
        queueMessage.innerHTML = `${escapeHtml(error.message)} <a href="/login.html">Login</a>`;
      }
    });

    document.querySelector("[data-queue-cancel]")?.addEventListener("click", async () => {
      try {
        const queue = await api("/api/queue/leave", { method: "POST" });
        queueMessage.textContent = "Queue quittée.";
        renderQueueStatus(queue);
      } catch (error) {
        queueMessage.textContent = error.message;
      }
    });

    refreshQueue();
    queuePollTimer = window.setInterval(refreshQueue, 2500);
    window.addEventListener("pagehide", () => window.clearInterval(queuePollTimer));
  }

  async function setupGameBanner() {
    if (!matchBanner) return;
    const matchId = new URLSearchParams(window.location.search).get("match");
    if (!matchId) {
      matchBanner.hidden = false;
      return;
    }
    try {
      const { match } = await api(`/api/matches/${encodeURIComponent(matchId)}`);
      matchBanner.hidden = false;
      matchBanner.innerHTML = `
        <strong>Match online préparé</strong>
        <span>${escapeHtml(match.players.map((player) => `${player.username} (${player.elo} Elo)`).join(" vs "))}</span>
      `;
    } catch {
      matchBanner.hidden = false;
      matchBanner.innerHTML = `
        <strong>Match introuvable</strong>
        <span>Retourne dans la queue pour lancer une nouvelle game.</span>
      `;
    }
  }

  renderNav();
  setupLogin();
  setupQueue();
  setupGameBanner();
  renderProfile().catch(() => {});
  renderPlayers().catch(() => {});
  renderLeaderboard().catch(() => {});
})();
