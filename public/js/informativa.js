// Prima accettazione dell'informativa: la casella si abilita solo quando si arriva in fondo al testo,
// e il pulsante «Continua» solo quando la casella è spuntata. Il server ricontrolla comunque.
(function () {
  const fine = document.getElementById('fine-informativa');
  const casella = document.getElementById('accetto');
  const continua = document.getElementById('continua');
  const avviso = document.getElementById('avviso-scorri');
  if (!fine || !casella || !continua) return;

  let letta = false;
  function sbloccaCasella() {
    if (letta) return;
    letta = true;
    casella.disabled = false;
    avviso.textContent = 'Ora puoi spuntare la casella.';
  }
  function fineRaggiunta() {
    // Pagina più corta dello schermo: il fondo è già visibile, quindi l'informativa è stata letta per intero
    const r = fine.getBoundingClientRect();
    return r.top <= window.innerHeight + 4;
  }

  if ('IntersectionObserver' in window) {
    const osservatore = new IntersectionObserver((voci) => {
      if (voci.some((v) => v.isIntersecting)) { sbloccaCasella(); osservatore.disconnect(); }
    });
    osservatore.observe(fine);
  } else {
    window.addEventListener('scroll', () => { if (fineRaggiunta()) sbloccaCasella(); }, { passive: true });
  }
  if (fineRaggiunta()) sbloccaCasella();

  casella.addEventListener('change', () => { continua.disabled = !casella.checked; });
  continua.disabled = !casella.checked;
})();
