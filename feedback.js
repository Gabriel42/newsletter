/* Botões e notas dos artigos. Uma avaliação aparece na hora, fica guardada neste
   aparelho e é enviada para a planilha; o agregador e as edições usam os mesmos dados. */
(function () {
  'use strict';
  var URL_PLANILHA = 'https://script.google.com/macros/s/AKfycbzVH4MOrEn6Qd2hAOGRghQn_4Ey7Faq6x5fUC0fojjLQ-313S_N9VagicYShaEbb3wC/exec';
  var K_DADOS = 'nl-fb-dados', K_FILA = 'nl-fb-fila', K_CODIGO = 'nl-fb-codigo';
  // Artigo sem nenhuma destas marcas conta como indiferente.
  var NOTAS = ['Adorei', 'Gostei', 'Não gostei'];
  var SINAIS = [['lido', 'Lido'], ['quero_mais', 'Quero mais'], ['ja_conhecia', 'Já conhecia']];

  // Ícones de 24 x 24, só traço. O nome continua em aria-label e title.
  var ICONES = {
    'Adorei': 'M12 20s-7.5-4.6-7.5-10A4.2 4.2 0 0 1 12 7.6 4.2 4.2 0 0 1 19.5 10c0 5.4-7.5 10-7.5 10z',
    'Gostei': 'M7 11l4-7c1.5 0 2.4 1 2.1 2.5L12.5 10H18a2 2 0 0 1 2 2.3l-1 6A2 2 0 0 1 17 20H7zM7 11H4v9h3',
    'Não gostei': 'M17 13l-4 7c-1.5 0-2.4-1-2.1-2.5L11.5 14H6a2 2 0 0 1-2-2.3l1-6A2 2 0 0 1 7 4h10zM17 13h3V4h-3',
    'Lido': 'M4.5 12.5l5 5L19.5 7',
    'Quero mais': 'M12 5v14M5 12h14',
    'Já conhecia': 'M4 12a8 8 0 1 0 2.5-5.8L4 8.5M4 4v4.5h4.5M12 8v4.5l3 1.8',
    'Minhas notas': 'M4 20l1-4.5L16 4.5l3.5 3.5L8.5 19zM13.5 7l3.5 3.5'
  };
  function icone(nome) {
    var ns = 'http://www.w3.org/2000/svg', s = document.createElementNS(ns, 'svg'), p = document.createElementNS(ns, 'path');
    s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true');
    p.setAttribute('d', ICONES[nome]); s.appendChild(p);
    return s;
  }
  function botao(nome, aoClicar) {
    var bt = document.createElement('button');
    bt.type = 'button'; bt.title = nome; bt.setAttribute('aria-label', nome);
    bt.appendChild(icone(nome)); bt.addEventListener('click', aoClicar);
    return bt;
  }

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
    var v = guardado(id, campo);
    // O antigo botão Indiferente equivale a não marcar nada.
    return campo === 'avaliacao' && NOTAS.indexOf(v) < 0 ? '' : v;
  }
  function guardado(id, campo) {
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
  // Com compacto, a caixa de notas abre pelo lápis; já fica aberta se houver uma nota.
  function montar(lugar, artigo, compacto) {
    var b = { artigo: artigo, raiz: el('div', 'fb'), notas: {}, sinais: {} };
    b.raiz.setAttribute('role', 'group');
    b.raiz.setAttribute('aria-label', 'Avaliar: ' + artigo.titulo);
    var linha = el('div', 'fb-notas');
    NOTAS.forEach(function (n) {
      var bt = botao(n, function () { b.ultimo = n; mudar(artigo, 'avaliacao', valor(artigo.id, 'avaliacao') === n ? '' : n); });
      b.notas[n] = bt; linha.appendChild(bt);
    });
    var linha2 = el('div', 'fb-sinais');
    SINAIS.forEach(function (s) {
      var bt = botao(s[1], function () { b.ultimo = s[1]; mudar(artigo, s[0], valor(artigo.id, s[0]) ? '' : 'sim'); });
      b.sinais[s[0]] = bt; linha2.appendChild(bt);
    });
    var rotulo = el('label', 'fb-rotulo', 'Minhas notas');
    b.texto = el('textarea'); b.texto.id = 'fb-t' + (++seq); b.texto.rows = 1; b.texto.placeholder = 'Minhas notas'; b.texto.maxLength = 20000;
    rotulo.htmlFor = b.texto.id;
    b.texto.addEventListener('input', function () { crescer(b.texto); mudar(artigo, 'notas', b.texto.value, 1200); });
    b.texto.addEventListener('blur', function () { pintar(); if (ler(K_FILA, {})[artigo.id]) agendar(0); });
    b.texto.addEventListener('input', function () { b.ultimo = 'Minhas notas'; });
    if (compacto) {
      b.raiz.classList.add('compacto');
      b.lapis = botao('Minhas notas', function () { abrir(b, b.texto.hidden); if (!b.texto.hidden) b.texto.focus(); });
      linha2.appendChild(b.lapis); abrir(b, false);
    }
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

  function abrir(b, sim) {
    b.texto.hidden = !sim; b.lapis.setAttribute('aria-expanded', String(sim));
    if (sim) crescer(b.texto);
  }

  // A caixa acompanha o texto até o limite; depois disso, a nota rola dentro dela.
  // Ao lado do artigo, o limite é o espaço até o próximo bloco (ver arrumar).
  var LIMITE = 400;
  function crescer(t) {
    if (t.hidden) return;
    t.style.height = 'auto';
    t.style.height = Math.min(t.scrollHeight + 4, t.limite || LIMITE) + 'px';
  }
  window.addEventListener('resize', function () {
    Object.keys(blocos).forEach(function (id) { blocos[id].forEach(function (b) { crescer(b.texto); }); });
  });

  function pintarBloco(b, fila) {
    var id = b.artigo.id, av = valor(id, 'avaliacao');
    NOTAS.forEach(function (n) { b.notas[n].setAttribute('aria-pressed', String(av === n)); });
    SINAIS.forEach(function (s) { b.sinais[s[0]].setAttribute('aria-pressed', String(!!valor(id, s[0]))); });
    var nota = valor(id, 'notas');
    if (b.texto.value !== nota && document.activeElement !== b.texto) {
      b.texto.value = nota;
      if (b.lapis && nota) abrir(b, true); else crescer(b.texto);
    }
    if (b.lapis) b.lapis.classList.toggle('tem', !!nota);
    var pendente = !!fila[id], semCodigo = !ler(K_CODIGO, ''), msg = '';
    b.entrada.hidden = !(pendente && semCodigo && URL_PLANILHA && estado !== 'configurar');
    if (pendente) {
      if (!URL_PLANILHA) msg = 'Guardado só neste aparelho.';
      else if (estado === 'configurar') msg = 'A planilha ainda está sem o seu código.';
      else if (semCodigo) msg = estado === 'codigo' ? 'Código incorreto. Tente de novo.' : 'Digite seu código uma vez para salvar neste aparelho.';
      else if (estado === 'falha') msg = 'Sem conexão: guardado neste aparelho, envio depois.';
      else msg = 'Salvando…';
    } else if (recentes[id]) msg = 'Salvo ✓';
    // Diz o nome do ícone tocado, já que no telefone não há dica ao passar o mouse.
    if (msg && b.ultimo && b.entrada.hidden) msg = b.ultimo + ' · ' + msg;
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
    montar: montar, valor: valor, icone: icone, nomes: Object.keys(ICONES), sincronizar: sincronizar,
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
    // O tamanho da nota nunca muda o lugar dos botões: o lugar é escolhido com a
    // caixa de uma linha, e só depois ela cresce até onde houver espaço.
    var arrumar = function () {
      var z = parseFloat(getComputedStyle(document.body).zoom) || 1;
      var caixas = lugares.map(function (l) { return l.querySelector('textarea'); });
      lugares.forEach(function (l) { l.classList.remove('ao-lado'); });
      caixas.forEach(function (t) { t.limite = 0; });
      var margem = lugares.length ? (document.documentElement.clientWidth - lugares[0].getBoundingClientRect().right) / z : 0;
      lugares.forEach(function (l) { l.style.setProperty('--fb-largura', Math.min(400, margem - 50) + 'px'); });
      if (margem >= 290) {
        caixas.forEach(function (t) { t.style.height = 'auto'; });
        lugares.forEach(function (l) { l.classList.add('ao-lado'); });
        lugares.forEach(function (l, i) {
          var fim = lugares[i + 1] ? lugares[i + 1].getBoundingClientRect().top - 36 * z : Infinity;
          var sobra = fim - l.firstChild.getBoundingClientRect().bottom - 12;
          if (sobra < 0) { l.classList.remove('ao-lado'); return; }
          // Guarda o lugar da linha "Salvo", que aparece embaixo da caixa.
          if (l.querySelector('.fb-estado').textContent === '') sobra -= 32 * z;
          caixas[i].limite = Math.min(LIMITE, caixas[i].offsetHeight + Math.max(0, sobra / z));
        });
      }
      caixas.forEach(crescer);
    };
    arrumar();
    var t2; var depois = function () { clearTimeout(t2); t2 = setTimeout(arrumar, 150); };
    window.addEventListener('resize', depois); window.addEventListener('load', depois);
    document.addEventListener('toggle', depois, true); // abrir ou fechar as fontes muda o espaço
    lugares.forEach(function (l) { l.addEventListener('focusout', depois); });
  }
  agendar(0);
})();
