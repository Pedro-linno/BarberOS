/* Supabase configurado em config.js → modo servidor; sem configuração (ou na demonstração) → modo local. */
(function () { var c = window.BARBEROS_CONFIG || {}, demo = false; try { demo = sessionStorage.getItem('barberos:mode') === 'demo'; } catch (e) {}
  var h = location.hostname, okHost = (c.remoteHosts || []).some(function (d) { return h === d || h.slice(-(d.length + 1)) === '.' + d; }) || /[?&]remote=1/.test(location.search);
  window.BARBEROS_REMOTE = !!(c.supabaseUrl && c.supabaseAnonKey && !demo && okHost); window.UI_SKIP_TEST = window.BARBEROS_REMOTE;
  if (window.BARBEROS_REMOTE) document.write('<script src="vendor/supabase.js"><\/script>'); })();
