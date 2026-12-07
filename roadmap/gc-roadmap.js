/* =====================================================================
   GrooveClass — gc-roadmap.js
   Gerador de trilha de estudos por REGRAS (determinístico e explicável).
   Entrada e saída seguem $defs.roadmap de catalogo.schema.json, para o
   backend poder rodar a mesma função (Node) e salvar o resultado.
   ===================================================================== */
(function (root) {
  'use strict';

  function gerar(cat, e) {
    var entrada = {
      instrumento: e.instrumento, nivelAtual: +e.nivelAtual, nivelAlvo: Math.max(+e.nivelAtual, +e.nivelAlvo || +e.nivelAtual + 1),
      estilos: (e.estilos || []).slice(0, 3), foco: e.foco || 'equilibrado', minutosSemana: Math.max(30, +e.minutosSemana || 180),
      prazoSemanas: e.prazoSemanas ? +e.prazoSemanas : null, concluidos: e.concluidos || [], incluir: e.incluir || []
    };
    entrada.nivelAlvo = Math.min(5, entrada.nivelAlvo);
    var avisos = [];
    var mods = cat.modulos.filter(function (m) { return m.instrumentos.indexOf(entrada.instrumento) >= 0 && m.status !== 'arquivado' && m.status !== 'rascunho'; });
    var porId = {}; mods.forEach(function (m) { porId[m.id] = m; });
    var concl = {}; entrada.concluidos.forEach(function (id) { concl[id] = 1; });
    // abaixo do nível atual, assume-se que o aluno domina os FUNDAMENTOS; módulos de estilo
    // de níveis anteriores não são assumidos (quem vem do rock não sabe o galope do metal).
    function conhecido(m) { return !!concl[m.id] || (m.nivel < entrada.nivelAtual && m.estilos.length === 0); }
    function cruza(a, b) { return a.some(function (x) { return b.indexOf(x) >= 0; }); }

    /* 1. seleção por nível, estilo e foco */
    var sel = {}, motivo = {};
    mods.forEach(function (m) {
      if (conhecido(m) || m.nivel > entrada.nivelAlvo || m.nivel < entrada.nivelAtual) return;
      if (m.estilos.length === 0) {
        if (m.essencial) { sel[m.id] = 1; motivo[m.id] = 'Fundamento do nível ' + m.nivel; }
        else if (entrada.foco !== 'tocar-logo') { sel[m.id] = 1; motivo[m.id] = entrada.foco === 'base-solida' ? 'Base sólida: complemento do nível ' + m.nivel : 'Complemento do nível ' + m.nivel; }
      } else if (cruza(m.estilos, entrada.estilos)) {
        sel[m.id] = 1; motivo[m.id] = 'Estilo: ' + m.estilos.filter(function (s) { return entrada.estilos.indexOf(s) >= 0; }).map(nomeEstilo).join(', ');
      }
    });
    entrada.incluir.forEach(function (id) { if (porId[id] && !sel[id]) { sel[id] = 1; motivo[id] = 'Revisão: você marcou que ainda não domina'; } });
    function nomeEstilo(id) { var s = cat.estilos.filter(function (x) { return x.id === id; })[0]; return s ? s.nome : id; }

    /* 2. fecho de pré-requisitos (puxa o que falta, mesmo de outro estilo) */
    var revisar = {};
    var fila = Object.keys(sel);
    while (fila.length) {
      var id = fila.shift(), m = porId[id];
      m.preRequisitos.forEach(function (p) {
        var pm = porId[p]; if (!pm) { avisos.push('Pré-requisito "' + p + '" não existe para este instrumento.'); return; }
        if (conhecido(pm)) { if (!concl[p]) revisar[p] = 1; return; }
        if (!sel[p]) { sel[p] = 1; motivo[p] = 'Pré-requisito de "' + m.titulo + '"' + (pm.nivel < entrada.nivelAtual ? ' (nível anterior: marque como concluído se já domina)' : ''); fila.push(p); }
      });
    }

    /* 3. ordenação topológica com prioridade (nível, foco, ordem do catálogo) */
    var ids = Object.keys(sel), grau = {}, filhos = {};
    ids.forEach(function (id) { grau[id] = 0; filhos[id] = []; });
    ids.forEach(function (id) { porId[id].preRequisitos.forEach(function (p) { if (sel[p]) { grau[id]++; filhos[p].push(id); } }); });
    function prio(id) {
      var m = porId[id], p = m.nivel * 10000 + m.ordem;
      if (entrada.foco === 'tocar-logo' && m.estilos.length) p -= 5000;     // estilo antes, dentro do que os pré-requisitos deixam
      if (entrada.foco === 'base-solida' && m.estilos.length) p += 3000;
      return p;
    }
    var prontos = ids.filter(function (id) { return grau[id] === 0; }), ordem = [];
    while (prontos.length) {
      prontos.sort(function (a, b) { return prio(a) - prio(b); });
      var cur = prontos.shift(); ordem.push(cur);
      filhos[cur].forEach(function (f) { if (--grau[f] === 0) prontos.push(f); });
    }
    if (ordem.length !== ids.length) avisos.push('Ciclo de pré-requisitos no catálogo: ' + ids.filter(function (i) { return ordem.indexOf(i) < 0; }).join(', '));

    /* 4. calendário */
    var semanal = entrada.minutosSemana, acum = 0, itens = [], marcos = [], nivelAnt = null;
    ordem.forEach(function (id) {
      var m = porId[id], carga = m.duracao.conteudoMin + m.duracao.praticaRecomendadaMin;
      if (m.nivel > nivelAnt && nivelAnt !== null && nivelAnt >= entrada.nivelAtual) marcos.push({ antesDe: id, nivel: nivelAnt, semana: Math.max(1, Math.ceil(acum / semanal)) });
      nivelAnt = Math.max(nivelAnt || 0, m.nivel);
      var ini = Math.floor(acum / semanal) + 1; acum += carga; var fim = Math.max(ini, Math.ceil(acum / semanal));
      itens.push({ moduloId: id, semanaInicio: ini, semanaFim: fim, motivo: motivo[id], planejado: m.status === 'planejado' || undefined });
    });
    if (nivelAnt !== null) marcos.push({ antesDe: null, nivel: nivelAnt, semana: Math.ceil(acum / semanal) });
    var semanas = Math.ceil(acum / semanal), horas = Math.round(acum / 6) / 10;

    if (!itens.length) avisos.push('Nada a estudar com esses filtros: suba o nível alvo ou escolha um estilo.');
    if (entrada.estilos.length === 0) avisos.push('Sem estilo escolhido, a trilha traz só fundamentos. Escolha ao menos um para ter repertório.');
    if (semanal < 90) avisos.push('Menos de 1h30 por semana deixa o progresso lento. 15 minutos por dia rendem mais do que 2 horas no domingo.');
    if (entrada.prazoSemanas && semanas > entrada.prazoSemanas) {
      var precisa = Math.ceil(acum / entrada.prazoSemanas / 30) * 30;
      avisos.push('Não cabe em ' + entrada.prazoSemanas + ' semanas: são ' + semanas + '. Para caber, estude cerca de ' + fmtMin(precisa) + ' por semana, ou tire um estilo' + (entrada.foco !== 'tocar-logo' ? ', ou use o foco "Tocar logo"' : '') + '.');
    }
    var plan = itens.filter(function (i) { return i.planejado; }).length;
    if (plan) avisos.push(plan + ' módulo(s) ainda em produção: entram na trilha, mas só liberam quando forem publicados.');
    var nivelEstilo = {};
    entrada.estilos.forEach(function (s) {
      var tem = mods.filter(function (m) { return m.estilos.indexOf(s) >= 0 && m.nivel <= entrada.nivelAlvo && m.nivel >= entrada.nivelAtual; }).length;
      if (!tem) avisos.push('O catálogo ainda não tem módulos de ' + nomeEstilo(s) + ' entre os níveis ' + entrada.nivelAtual + ' e ' + entrada.nivelAlvo + '.');
    });

    return {
      entrada: entrada, geradoEm: new Date().toISOString(), catalogoVersao: cat.versao,
      itens: itens,
      resumo: { semanas: semanas, horas: horas, modulos: itens.length, avisos: avisos },
      // extras de apresentação (não persistidos)
      _marcos: marcos, _revisar: Object.keys(revisar), _rotina: rotina(semanal, entrada)
    };
  }

  function rotina(min, e) {
    var dias = min <= 120 ? 4 : min <= 300 ? 5 : 6, porDia = Math.round(min / dias);
    var partes = [
      ['Aquecimento com metrônomo', 0.15], ['Módulo da semana', 0.5],
      [e.estilos.length ? 'Tocar junto no estilo' : 'Tocar junto (playback)', 0.25], ['Revisão e ouvido', 0.10]
    ];
    return { dias: dias, minutosDia: porDia, blocos: partes.map(function (p) { return { nome: p[0], minutos: Math.max(2, Math.round(porDia * p[1])) }; }) };
  }
  function fmtMin(m) { var h = Math.floor(m / 60), r = m % 60; return (h ? h + ' h' : '') + (r ? (h ? ' ' : '') + r + ' min' : ''); }

  /* Nivelamento rápido: cada "sim" consecutivo sobe um nível. */
  var NIVELAMENTO = [
    'Você afina o baixo sozinho e toca a tônica seguindo uma cifra, sem parar?',
    'Você toca colcheias junto com a bateria e conhece os arpejos maior e menor?',
    'Você toca semicolcheias com ghost notes e arpejos com sétima?',
    'Você lê partitura à primeira vista e usa modos em linhas e solos?'
  ];
  function nivelPorRespostas(r) { var n = 1; for (var i = 0; i < r.length; i++) { if (r[i]) n++; else break; } return Math.min(5, n); }

  var API = { gerar: gerar, fmtMin: fmtMin, NIVELAMENTO: NIVELAMENTO, nivelPorRespostas: nivelPorRespostas };
  if (typeof module !== 'undefined' && module.exports) module.exports = API; else root.GCRoadmap = API;
})(typeof window !== 'undefined' ? window : this);
