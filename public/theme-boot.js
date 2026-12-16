// Tema antes da primeira pintura (sem piscar): lê a última escolha
// salva; padrão claro. A preferência por usuário é sincronizada
// pelo App depois do login (src/utils/theme.ts).
// Arquivo externo (não inline) para a CSP poder ser script-src 'self'.
(function () {
  try {
    var pref = localStorage.getItem('lumen-theme');
    var dark =
      pref === 'dark' ||
      (pref === 'system' &&
        window.matchMedia('(prefers-color-scheme: dark)').matches);
    if (dark) {
      document.documentElement.classList.add('dark');
      document.documentElement.style.colorScheme = 'dark';
      var meta = document.querySelector('meta[name="theme-color"]');
      if (meta) meta.setAttribute('content', '#0C1017');
    }
  } catch (e) {}
})();
