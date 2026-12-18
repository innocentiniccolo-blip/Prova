/* Grafici del cruscotto (Chart.js servito in locale). */
(function () {
  const el = document.getElementById('dati-grafici');
  if (!el || !window.Chart) return;
  const d = JSON.parse(el.textContent);
  const css = getComputedStyle(document.documentElement);
  const colore = (k) => css.getPropertyValue(`--c-${k}`).trim();
  // Ordine fisso dei colori per le commesse: il colore segue la posizione nella legenda della torta
  const PALETTE = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647'];
  const euro = new Intl.NumberFormat('it-IT', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0, useGrouping: 'always' });
  const euro2 = new Intl.NumberFormat('it-IT', { style: 'currency', currency: 'EUR', useGrouping: 'always' });
  const corto = (t) => (t.length > 26 ? `${t.slice(0, 25)}…` : t);
  Chart.defaults.font.family = "'Barlow', system-ui, sans-serif";
  Chart.defaults.font.size = 13;
  Chart.defaults.color = '#4A5866';

  new Chart(document.getElementById('grafico-mensile'), {
    data: {
      labels: d.mesi,
      datasets: [
        ...d.serie.map((s) => ({ type: 'bar', label: s.etichetta, data: s.dati, backgroundColor: colore(s.chiave), stack: 'costi',
          borderColor: '#fff', borderWidth: { top: 2 }, borderSkipped: false, borderRadius: 0, maxBarThickness: 38 })),
        { type: 'line', label: 'Fatturato', data: d.ricavi, borderColor: '#1E2B38', backgroundColor: '#1E2B38', borderWidth: 2,
          borderDash: [6, 4], pointRadius: 4, pointHoverRadius: 6, tension: 0 },
      ],
    },
    options: {
      maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      scales: {
        x: { stacked: true, grid: { display: false } },
        y: { stacked: true, beginAtZero: true, grid: { color: '#E6EAED' }, border: { display: false }, ticks: { callback: (v) => euro.format(v) } },
      },
      plugins: {
        legend: { position: 'bottom', labels: { usePointStyle: true, boxWidth: 10 } },
        tooltip: { callbacks: { label: (c) => ` ${c.dataset.label}: ${euro2.format(c.parsed.y)}` } },
      },
    },
  });

  function torta(id, voci, colori) {
    const tela = document.getElementById(id);
    if (!voci.length) { tela.parentElement.innerHTML = '<p class="muto">Nessun costo nel periodo.</p>'; return; }
    const tot = voci.reduce((s, v) => s + v.valore, 0);
    new Chart(tela, {
      type: 'doughnut',
      data: { labels: voci.map((v) => v.etichetta), datasets: [{ data: voci.map((v) => v.valore), backgroundColor: colori, borderColor: '#fff', borderWidth: 2 }] },
      options: {
        maintainAspectRatio: false, cutout: '55%',
        plugins: {
          legend: { position: 'right', labels: { usePointStyle: true, boxWidth: 10,
            generateLabels: (ch) => Chart.overrides.doughnut.plugins.legend.labels.generateLabels(ch).map((l, i) => ({ ...l, text: `${corto(l.text)}  ${euro.format(voci[i].valore)}` })) } },
          tooltip: { callbacks: { title: (it) => voci[it[0].dataIndex].etichetta, label: (c) => ` ${euro2.format(c.parsed)} (${(c.parsed / tot * 100).toFixed(1).replace('.', ',')}%)` } },
        },
      },
    });
  }
  torta('torta-categorie', d.categorie, d.categorie.map((c) => colore(c.chiave)));
  torta('torta-commesse', d.commesse, d.commesse.map((c, i) => (c.etichetta === 'Non ripartiti' ? '#9AA5AF' : PALETTE[i % PALETTE.length])));
})();
