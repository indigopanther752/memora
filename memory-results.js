(function () {
  const listEl = document.getElementById('game-results-list');
  if (!listEl) return;

  const statsEl = document.getElementById('game-stats');
  const errorEl = document.getElementById('game-results-error');
  const esc = Memora.esc;

  function tone(pct) {
    if (pct >= 0.8) return { label: 'Wonderful', cls: 'good' };
    if (pct >= 0.5) return { label: 'Nice work', cls: 'ok' };
    return { label: 'Good effort', cls: 'soft' };
  }

  function render(results) {
    if (!results.length) {
      statsEl.innerHTML = '';
      listEl.innerHTML = '<div class="game-empty"><b>No games played yet.</b><span>Play the Memory Game and your scores will appear here.</span></div>';
      return;
    }

    const pcts = results.map((r) => (r.total ? r.score / r.total : 0));
    const avg = Math.round((pcts.reduce((a, b) => a + b, 0) / pcts.length) * 100);
    const best = Math.round(Math.max.apply(null, pcts) * 100);

    statsEl.innerHTML =
      '<div class="stat"><div class="stat-num">' + results.length + '</div><div class="stat-label">Games played</div></div>' +
      '<div class="stat"><div class="stat-num">' + avg + '%</div><div class="stat-label">Average score</div></div>' +
      '<div class="stat"><div class="stat-num">' + best + '%</div><div class="stat-label">Best score</div></div>';

    listEl.innerHTML = '<ul class="game-list">' + results.map((r) => {
      const pct = r.total ? r.score / r.total : 0;
      const t = tone(pct);
      return '<li class="game-row">' +
        '<div class="game-when">' + esc(Memora.formatWhen(r.played_at)) + '</div>' +
        '<div class="game-bar"><span class="' + t.cls + '" style="width:' + Math.round(pct * 100) + '%"></span></div>' +
        '<div class="game-score"><b>' + r.score + ' of ' + r.total + '</b><span>' + t.label + '</span></div>' +
      '</li>';
    }).join('') + '</ul>';
  }

  async function load() {
    errorEl.textContent = '';
    try {
      render(await Memora.listResults(30));
    } catch (err) {
      errorEl.textContent = 'Could not load your game results: ' + (err.message || err);
    }
  }

  load();
  // Refresh when coming back to this tab (e.g. after finishing a game)
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') load(); });
})();