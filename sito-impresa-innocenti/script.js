/* Impresa Lorenzo Innocenti: codice comune a tutte le pagine */
(function () {
  // Menu su telefono
  var btn = document.querySelector('.menu-btn');
  var nav = document.getElementById('menu');
  if (btn && nav) {
    btn.addEventListener('click', function () {
      var aperto = nav.classList.toggle('aperto');
      btn.setAttribute('aria-expanded', aperto);
    });
  }

  // Mappa Google caricata solo su richiesta
  var carica = document.getElementById('carica-mappa');
  if (carica) {
    carica.addEventListener('click', function () {
      document.getElementById('mappa').innerHTML =
        '<iframe title="Impresa Lorenzo Innocenti su Google Maps" loading="lazy" referrerpolicy="no-referrer-when-downgrade" ' +
        'src="https://www.google.com/maps?q=Imbiancature+Innocenti+Lorenzo,+Via+delle+Case+Nuove+20,+52026+Castelfranco+Piandisc%C3%B2+AR&output=embed"></iframe>';
    });
  }

  // Campioni di colore nel disegno del cappotto
  document.querySelectorAll('.campioni button').forEach(function (b) {
    b.addEventListener('click', function () {
      document.documentElement.style.setProperty('--fin', b.dataset.c);
      document.querySelectorAll('.campioni button').forEach(function (x) { x.setAttribute('aria-pressed', x === b); });
    });
  });

  // Galleria foto
  var NOMI = { interni: 'Interni', facciate: 'Facciate', cappotto: 'Cappotto termico', condomini: 'Condomìni' };
  var FOTO = (window.FOTO || []).map(function (f) {
    return { file: f.file, testo: f.testo || '', servizi: [].concat(f.servizio || []) };
  });
  var ICONA = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="10" r="2"/><path d="M21 16l-5-5-9 8"/></svg>';

  document.querySelectorAll('.galleria-box').forEach(function (box) {
    var servizio = box.dataset.servizio || '';
    var quanti = parseInt(box.dataset.segnaposto || '6', 10);
    var lista = box.querySelector('.galleria');
    var dialog = document.getElementById('lightbox');
    var visibili = [];

    function disegna(filtro) {
      visibili = FOTO.filter(function (f) { return !filtro || f.servizi.indexOf(filtro) > -1; });
      lista.innerHTML = '';
      if (!visibili.length) {
        for (var i = 0; i < quanti; i++) {
          lista.insertAdjacentHTML('beforeend', '<li><div class="segnaposto"><div>' + ICONA + 'Foto in arrivo</div></div></li>');
        }
        return;
      }
      visibili.forEach(function (f, i) {
        var li = document.createElement('li');
        li.innerHTML = '<button type="button"><img loading="lazy" width="640" height="480" alt=""><span class="didascalia"></span></button>';
        var img = li.querySelector('img');
        img.src = 'foto/piccole/' + f.file;
        img.alt = f.testo;
        li.querySelector('.didascalia').textContent = f.testo;
        li.querySelector('button').addEventListener('click', function () { apri(i); });
        lista.appendChild(li);
      });
    }

    var pos = 0;
    function mostra() {
      var f = visibili[pos];
      dialog.querySelector('img').src = 'foto/' + f.file;
      dialog.querySelector('img').alt = f.testo;
      dialog.querySelector('figcaption').textContent = f.testo;
    }
    function apri(i) {
      if (!dialog || !dialog.showModal) return;
      pos = i; mostra(); dialog.showModal();
      dialog.dataset.box = servizio;
      dialog._avanti = function (d) { pos = (pos + d + visibili.length) % visibili.length; mostra(); };
    }

    // Filtri (solo dove ci sono i pulsanti, cioè nella home)
    var filtri = box.querySelector('.filtri');
    if (filtri) {
      filtri.querySelectorAll('button').forEach(function (b) {
        b.addEventListener('click', function () {
          filtri.querySelectorAll('button').forEach(function (x) { x.setAttribute('aria-pressed', x === b); });
          disegna(b.dataset.filtro);
        });
      });
      // nasconde i filtri finché non ci sono foto
      if (!FOTO.length) filtri.hidden = true;
    }
    disegna(servizio);
  });

  var lb = document.getElementById('lightbox');
  if (lb) {
    lb.querySelector('.prec').addEventListener('click', function () { lb._avanti && lb._avanti(-1); });
    lb.querySelector('.succ').addEventListener('click', function () { lb._avanti && lb._avanti(1); });
    lb.querySelector('.chiudi').addEventListener('click', function () { lb.close(); });
    lb.addEventListener('click', function (e) { if (e.target === lb) lb.close(); });
    lb.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowLeft') lb._avanti && lb._avanti(-1);
      if (e.key === 'ArrowRight') lb._avanti && lb._avanti(1);
    });
  }
})();
