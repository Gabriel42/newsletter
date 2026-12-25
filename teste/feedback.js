/* Botões e notas dos artigos. Uma avaliação aparece na hora, fica guardada neste
   aparelho e é enviada para a planilha; o agregador e as edições usam os mesmos dados. */
(function () {
  'use strict';
  var URL_PLANILHA = '';
  var K_DADOS = 'nl-fb-dados', K_FILA = 'nl-fb-fila', K_CODIGO = 'nl-fb-codigo';
  var NOTAS = ['Adorei', 'Gostei', 'Indiferente', 'Não gostei'];
  var SINAIS = [['lido', 'Lido'], ['quero_mais', 'Quero mais'], ['ja_conhecia', 'Já conhecia']];

  var memoria = {};
  function ler(k, padrao) {
    try { var t = localStorage.getItem(k); return t === null ? (k in memoria ? memoria[k] : padrao) : JSON.parse(t); }
    catch (e) { return k in memoria ? memoria[k] : padrao; }
  }
  function gravar(k, v) {
    memoria[k] = v;
    try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; }
  }

  var blocos = {}, ouvintes = [], estado = 'ok', enviando = false, denovo = false, timer = null, espera = 0;
  var recentes = {};

  function valor(id, campo) {
    var f = ler(K_FILA, {})[id];
    if (f && f.campos[campo]) return f.campos[campo].valor;
    var d = ler(K_DADOS, {})[id];
    return (d && d[campo]) || '';
  }

  function mudar(artigo, campo, v, atraso) {
    var fila = ler(K_FILA, {});
    var item = fila[artigo.id] || { campos: {} };
    item.newsletter = artigo.newsletter; item.data = artigo.data; item.titulo = artigo.titulo; item.link = artigo.link;
    var antes = item.campos[campo] ? item.campos[campo].quando : 0;
    item.campos[campo] = { valor: v, quando: Math.max(Date.now(), antes + 1) };
    fila[artigo.id] = item;
    gravar(K_FILA, fila);
    recentes[artigo.id] = true;
    pintar();
    agendar(atraso);
  }

  function agendar(ms) { clearTimeout(timer); timer = setTimeout(sincronizar, ms || 0); }

  function sincronizar() {
    if (enviando) { denovo = true; return; }
    var codigo = ler(K_CODIGO, '');
    if (!URL_PLANILHA || !codigo) { pintar(); return; }
    var fila = ler(K_FILA, {}), ids = Object.keys(fila).slice(0, 500);
    var mudancas = ids.map(function (id) {
      var i = fila[id];
      return { id: id, newsletter: i.newsletter, data: i.data, titulo: i.titulo, link: i.link, campos: i.campos };
    });
    enviando = true; estado = 'enviando'; pintar();
    var corte = window.AbortController ? new AbortController() : null;
    var limite = setTimeout(function () { if (corte) corte.abort(); }, 30000);
    // Sem cabeçalhos: assim o navegador envia direto, sem pergunta prévia, que o Apps Script não responde.
    fetch(URL_PLANILHA, { method: 'POST', body: JSON.stringify({ codigo: codigo, mudancas: mudancas }), signal: corte ? corte.signal : undefined })
      .then(function (r) { return r.json(); })
      .then(function (r) {
        if (!r.ok) {
          estado = r.erro === 'codigo' ? 'codigo' : r.erro === 'configurar' ? 'configurar' : 'falha';
          if (estado === 'codigo') gravar(K_CODIGO, '');
          return;
        }
        gravar(K_DADOS, r.artigos || {});
        var atual = ler(K_FILA, {});
        mudancas.forEach(function (m) {
          var item = atual[m.id];
          if (!item) return;
          Object.keys(m.campos).forEach(function (c) {
            if (item.campos[c] && item.campos[c].quando === m.campos[c].quando) delete item.campos[c];
          });
          if (!Object.keys(item.campos).length) delete atual[m.id];
        });
        gravar(K_FILA, atual);
        estado = 'ok'; espera = 0;
        if (Object.keys(atual).length) denovo = true;
      })
      .catch(function () { estado = 'falha'; })
      .then(function () {
        clearTimeout(limite);
        enviando = false; pintar();
        if (denovo) { denovo = false; agendar(300); }
        else if (estado === 'falha' && Object.keys(ler(K_FILA, {})).length) {
          espera = Math.min((espera || 5000) * 2, 300000); agendar(espera);
        }
      });
  }

  function el(tag, classe, texto) {
    var e = document.createElement(tag);
    if (classe) e.className = classe;
    if (texto) e.textContent = texto;
    return e;
  }

  var seq = 0;
  function montar(lugar, artigo) {
    var b = { artigo: artigo, raiz: el('div', 'fb'), notas: {}, sinais: {} };
    b.raiz.setAttribute('role', 'group');
    b.raiz.setAttribute('aria-label', 'Avaliar: ' + artigo.titulo);
    var linha = el('div', 'fb-notas');
    NOTAS.forEach(function (n) {
      var bt = el('button', '', n); bt.type = 'button';
      bt.addEventListener('click', function () { mudar(artigo, 'avaliacao', valor(artigo.id, 'avaliacao') === n ? '' : n); });
      b.notas[n] = bt; linha.appendChild(bt);
    });
    var linha2 = el('div', 'fb-sinais');
    SINAIS.forEach(function (s) {
      var bt = el('button', '', s[1]); bt.type = 'button';
      bt.addEventListener('click', function () { mudar(artigo, s[0], valor(artigo.id, s[0]) ? '' : 'sim'); });
      b.sinais[s[0]] = bt; linha2.appendChild(bt);
    });
    var rotulo = el('label', 'fb-rotulo', 'Minhas notas');
    b.texto = el('textarea'); b.texto.id = 'fb-t' + (++seq); b.texto.rows = 1; b.texto.placeholder = 'Minhas notas'; b.texto.maxLength = 20000;
    rotulo.htmlFor = b.texto.id;
    b.texto.addEventListener('input', function () { crescer(b.texto); mudar(artigo, 'notas', b.texto.value, 1200); });
    b.texto.addEventListener('blur', function () { pintar(); if (ler(K_FILA, {})[artigo.id]) agendar(0); });
    b.estado = el('p', 'fb-estado'); b.estado.setAttribute('aria-live', 'polite');
    b.entrada = el('form', 'fb-codigo'); b.entrada.hidden = true;
    var campo = el('input'); campo.type = 'password'; campo.placeholder = 'Seu código'; campo.setAttribute('aria-label', 'Seu código de acesso');
    campo.autocomplete = 'current-password';
    var ok = el('button', '', 'Entrar'); ok.type = 'submit';
    b.entrada.appendChild(campo); b.entrada.appendChild(ok);
    b.entrada.addEventListener('submit', function (ev) {
      ev.preventDefault();
      if (!campo.value.trim()) return;
      window.NLFB.entrar(campo.value.trim()); campo.value = '';
    });
    [linha, linha2, rotulo, b.texto, b.estado, b.entrada].forEach(function (x) { b.raiz.appendChild(x); });
    lugar.appendChild(b.raiz);
    (blocos[artigo.id] = (blocos[artigo.id] || []).filter(function (x) { return x.raiz.isConnected; })).push(b);
    pintarBloco(b, ler(K_FILA, {}));
    return b;
  }

  function crescer(t) { t.style.height = 'auto'; t.style.height = Math.min(t.scrollHeight + 4, 220) + 'px'; }

  function pintarBloco(b, fila) {
    var id = b.artigo.id, av = valor(id, 'avaliacao');
    NOTAS.forEach(function (n) { b.notas[n].setAttribute('aria-pressed', String(av === n)); });
    SINAIS.forEach(function (s) { b.sinais[s[0]].setAttribute('aria-pressed', String(!!valor(id, s[0]))); });
    var nota = valor(id, 'notas');
    if (b.texto.value !== nota && document.activeElement !== b.texto) { b.texto.value = nota; crescer(b.texto); }
    var pendente = !!fila[id], semCodigo = !ler(K_CODIGO, ''), msg = '';
    b.entrada.hidden = !(pendente && semCodigo && URL_PLANILHA && estado !== 'configurar');
    if (pendente) {
      if (!URL_PLANILHA) msg = 'Guardado só neste aparelho: a planilha ainda não está ligada.';
      else if (estado === 'configurar') msg = 'A planilha ainda está sem o seu código.';
      else if (semCodigo) msg = estado === 'codigo' ? 'Código incorreto. Tente de novo.' : 'Digite seu código uma vez para salvar neste aparelho.';
      else if (estado === 'falha') msg = 'Sem conexão: guardado neste aparelho, envio depois.';
      else msg = 'Salvando…';
    } else if (recentes[id]) msg = 'Salvo ✓';
    if (b.estado.textContent !== msg) b.estado.textContent = msg;
  }

  function pintar() {
    var fila = ler(K_FILA, {});
    Object.keys(blocos).forEach(function (id) { blocos[id].forEach(function (b) { pintarBloco(b, fila); }); });
    ouvintes.forEach(function (f) { f(); });
  }

  window.addEventListener('online', function () { agendar(0); });
  document.addEventListener('visibilitychange', function () { agendar(0); });
  window.addEventListener('pageshow', function (e) { if (e.persisted) agendar(0); });
  window.addEventListener('storage', function (e) { if (!e.key || e.key.indexOf('nl-fb-') === 0) pintar(); });

  window.NLFB = {
    montar: montar, valor: valor, sincronizar: sincronizar,
    aoMudar: function (f) { ouvintes.push(f); },
    conectado: function () { return !!ler(K_CODIGO, ''); },
    ligada: function () { return !!URL_PLANILHA; },
    estado: function () { return estado; },
    entrar: function (codigo) { gravar(K_CODIGO, codigo); estado = 'enviando'; agendar(0); },
    sair: function () {
      if (Object.keys(ler(K_FILA, {})).length) return false;
      gravar(K_CODIGO, ''); gravar(K_DADOS, {}); recentes = {}; pintar(); return true;
    }
  };

  /* Numa edição: um bloco por artigo, ao lado do texto quando há espaço. */
  var dados = document.getElementById('nl-artigos');
  if (dados) {
    var lista = JSON.parse(dados.textContent), lugares = [];
    lista.forEach(function (a) {
      var l = document.querySelector('[data-fb="' + a.id + '"]');
      if (l) { montar(l, a); lugares.push(l); }
    });
    var arrumar = function () {
      var z = parseFloat(getComputedStyle(document.body).zoom) || 1;
      lugares.forEach(function (l) { l.classList.remove('ao-lado'); });
      var largura = document.documentElement.clientWidth;
      if (!lugares.length || largura - lugares[0].getBoundingClientRect().right < 290 * z) return;
      lugares.forEach(function (l) { l.classList.add('ao-lado'); });
      lugares.forEach(function (l, i) {
        var fim = lugares[i + 1] ? lugares[i + 1].getBoundingClientRect().top - 36 * z : Infinity;
        if (l.firstChild.getBoundingClientRect().bottom + 12 > fim) l.classList.remove('ao-lado');
      });
    };
    arrumar();
    var t2; var depois = function () { clearTimeout(t2); t2 = setTimeout(arrumar, 150); };
    window.addEventListener('resize', depois); window.addEventListener('load', depois);
    lugares.forEach(function (l) { l.addEventListener('focusout', depois); });
  }
  agendar(0);
})();
