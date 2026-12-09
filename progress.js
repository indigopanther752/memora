// progress.js — draws the mood calendar on progress.html. Needs mood.js loaded first.

(function initCalendar() {
  const grid = document.getElementById('calendar-grid');
  if (!grid) return;

  const titleEl = document.getElementById('month-title');
  const hintEl = document.getElementById('hint');
  const errorEl = document.getElementById('calendar-error');
  const legendEl = document.getElementById('legend');
  const chipEl = document.getElementById('today-chip');

  let viewYear = new Date().getFullYear();
  let viewMonth = new Date().getMonth(); 
  let renderToken = 0;                   

  legendEl.innerHTML = Object.keys(MOODS).map((m) =>
    `<span>${moodFaceSVG(m, 18)}${MOODS[m].label}</span>`
  ).join('');

  function render() {
    const now = new Date();
    const todayKey = localDateKey(now);
    const token = ++renderToken;

    chipEl.textContent = 'Today · ' + now.toLocaleDateString('en-US', { month: 'long', day: 'numeric' });

    const first = new Date(viewYear, viewMonth, 1);
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
    const leading = first.getDay();                                  
    const totalCells = Math.ceil((leading + daysInMonth) / 7) * 7;   

    const gridStart = new Date(viewYear, viewMonth, 1 - leading);    
    const gridEnd = new Date(viewYear, viewMonth, 1 - leading + totalCells - 1);

    titleEl.textContent = first.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
    const isCurrentMonth = viewYear === now.getFullYear() && viewMonth === now.getMonth();
    hintEl.textContent = isCurrentMonth
      ? 'Choose a mood on Home to update ' + now.toLocaleDateString('en-US', { month: 'long', day: 'numeric' }) + '.'
      : '';
    errorEl.textContent = '';

    // Draw the empty calendar right away
    let html = '';
    for (let i = 0; i < totalCells; i++) {
      const d = new Date(gridStart.getFullYear(), gridStart.getMonth(), gridStart.getDate() + i);
      const key = localDateKey(d);
      const outside = d.getMonth() !== viewMonth;
      const isToday = key === todayKey;
      const label = outside && d.getDate() === 1
        ? d.toLocaleDateString('en-US', { day: 'numeric', month: 'short' })   // "1 Dec"
        : d.getDate();

      html += `<div class="cell${outside ? ' outside' : ''}${isToday ? ' today' : ''}" data-date="${key}">
        <span>${label}</span>
        <span class="face"></span>
        ${isToday ? '<span class="today-label">Today</span>' : ''}
      </div>`;
    }
    grid.innerHTML = html;

    // Grab saved moods and have each face show in each day
    fetchMoods(localDateKey(gridStart), localDateKey(gridEnd)).then(({ map, error }) => {
      if (token !== renderToken) return; 
      if (error) {
        errorEl.textContent = 'Could not load your moods: ' + error.message;
        return;
      }
      Object.keys(map).forEach((key) => {
        const cell = grid.querySelector(`[data-date="${key}"] .face`);
        if (cell && MOODS[map[key]]) cell.innerHTML = moodFaceSVG(map[key], 28);
      });
    });
  }

  document.getElementById('prev-month').addEventListener('click', () => {
    viewMonth--;
    if (viewMonth < 0) { viewMonth = 11; viewYear--; }
    render();
  });
  document.getElementById('next-month').addEventListener('click', () => {
    viewMonth++;
    if (viewMonth > 11) { viewMonth = 0; viewYear++; }
    render();
  });

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') render();
  });
  window.addEventListener('focus', render);

  // When the clock passes midnight, move "Today" to the new day (and new month if needed)
  function scheduleMidnightRefresh() {
    const now = new Date();
    const nextMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 5);
    setTimeout(() => {
      const t = new Date();
      viewYear = t.getFullYear();
      viewMonth = t.getMonth();
      render();
      scheduleMidnightRefresh();
    }, nextMidnight - now);
  }

  render();
  scheduleMidnightRefresh();
})();