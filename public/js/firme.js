'use strict';
// Elaborati da approvare: la casella di una richiesta si attiva solo dopo aver aperto tutti i suoi file.
// Il controllo vero è sul server (che registra ogni apertura); qui si aggiorna solo la pagina senza ricaricarla.
document.querySelectorAll('[data-richiesta]').forEach((richiesta) => {
  const casella = richiesta.querySelector('input[name="richieste"]');
  const nota = richiesta.querySelector('[data-nota-apri]');
  const aggiorna = () => {
    const mancano = richiesta.querySelectorAll('[data-file].da-aprire').length;
    if (casella) casella.disabled = mancano > 0;
    if (nota) nota.hidden = mancano === 0;
  };
  richiesta.querySelectorAll('[data-apri]').forEach((link) => {
    link.addEventListener('click', () => {
      const riga = link.closest('[data-file]');
      riga.classList.remove('da-aprire');
      riga.classList.add('aperto');
      riga.querySelector('[data-stato]').textContent = '✓ aperto ora';
      aggiorna();
    });
  });
  aggiorna();
});
