(function () {
  const nav = document.querySelector("[data-site-nav]");
  const loginForm = document.querySelector("[data-login-form]");
  const profileRoot = document.querySelector("[data-profile-root]");
  const playersRoot = document.querySelector("[data-players-root]");
  const leaderboardRoot = document.querySelector("[data-leaderboard-root]");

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
    return `
      <article class="directory-card" style="--card-color: ${custom.color || "#00f5ff"}">
        <div class="directory-rank">${rank ? `#${rank}` : custom.symbol || "X"}</div>
        <div>
          <h3>${escapeHtml(player.username)}</h3>
          <p>${escapeHtml(custom.title || "Local arcade player")}</p>
          <span>${stats.elo || 1000} Elo · ${stats.matchesWon || 0} victoires · ${stats.boxesCaptured || 0} carrés</span>
        </div>
      </article>
    `;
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
        <a href="/">Game</a>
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
        <a href="/">Game</a>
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
    const { user } = await api("/api/me");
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
      <section class="rules-card profile-card">
        <div class="page-heading">
          <div>
            <p class="eyebrow">Player profile</p>
            <h1>${escapeHtml(user.username)} <span>${escapeHtml(custom.symbol || "X")}</span></h1>
            <p class="page-copy">${escapeHtml(custom.title || "Local arcade player")}</p>
          </div>
          <span class="profile-orb" style="--profile-color: ${custom.color || "#2dd4bf"}"></span>
        </div>
        <div class="stats-grid profile-stats">
          ${statLine("Matchs", stats.matchesPlayed || 0)}
          ${statLine("Victoires", stats.matchesWon || 0)}
          ${statLine("Manches", stats.roundsWon || 0)}
          ${statLine("Carrés", stats.boxesCaptured || 0)}
          ${statLine("Elo local", stats.elo || 1000)}
        </div>
        <form class="profile-form" data-custom-form>
          <label class="field"><span>Couleur favorite</span><input name="color" type="color" value="${custom.color || "#2dd4bf"}"></label>
          <label class="field"><span>Symbole</span><input name="symbol" maxlength="4" value="${escapeHtml(custom.symbol || "X")}"></label>
          <label class="field"><span>Titre profil</span><input name="title" maxlength="40" value="${escapeHtml(custom.title || "Local arcade player")}"></label>
          <button class="primary" type="submit">Sauver la custom</button>
        </form>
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
        }),
      });
      renderProfile();
    });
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

  renderNav();
  setupLogin();
  renderProfile().catch(() => {});
  renderPlayers().catch(() => {});
  renderLeaderboard().catch(() => {});
})();
