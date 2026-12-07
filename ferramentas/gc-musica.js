/* =====================================================================
   GrooveClass — gc-musica.js
   Núcleo compartilhado pelas ferramentas: notas, instrumentos/afinações,
   detecção de pitch (YIN) e síntese de corda (Karplus-Strong).
   Sem dependências. Funciona no navegador (window.GC) e no Node (testes).
   Para adicionar um instrumento: acrescente uma entrada em INSTRUMENTOS.
   ===================================================================== */
(function (root) {
  'use strict';

  /* ---------------- Notas ---------------- */
  var NOMES_SUST = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
  var NOMES_BEMOL = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
  var SOLFEJO = { C: 'Dó', D: 'Ré', E: 'Mi', F: 'Fá', G: 'Sol', A: 'Lá', B: 'Si' };

  function nomeParaMidi(n) {               // "E1" -> 28, "Bb2" -> 46
    var m = /^([A-G])(#|b)?(-?\d)$/.exec(n);
    if (!m) throw new Error('Nota inválida: ' + n);
    var pc = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }[m[1]];
    if (m[2] === '#') pc++; if (m[2] === 'b') pc--;
    return (parseInt(m[3], 10) + 1) * 12 + pc;
  }
  function midiParaFreq(midi, la) { return (la || 440) * Math.pow(2, (midi - 69) / 12); }
  function freqParaMidi(f, la) { return 69 + 12 * Math.log2(f / (la || 440)); }
  function classeNome(pc, opts) {
    opts = opts || {};
    var n = (opts.bemol ? NOMES_BEMOL : NOMES_SUST)[((pc % 12) + 12) % 12];
    if (opts.solfejo) { n = SOLFEJO[n[0]] + n.slice(1).replace('#', '♯').replace('b', '♭'); }
    else n = n.replace('#', '♯').replace(/^([A-G])b/, '$1♭');
    return n;
  }
  function midiNome(midi, opts) {
    return classeNome(midi % 12, opts) + (opts && opts.semOitava ? '' : (Math.floor(midi / 12) - 1));
  }

  /* ---------------- Instrumentos ----------------
     Mesmo identificador usado no catálogo de conteúdo (campo "instrumento").
     cordas: da mais grave para a mais aguda.                                  */
  var INSTRUMENTOS = {
    'baixo-eletrico-4': {
      nome: 'Baixo 4 cordas', familia: 'baixo', trastes: 20, oitavaEscrita: -12,
      afinacoes: {
        'padrao':        { nome: 'Padrão (E A D G)',        cordas: ['E1', 'A1', 'D2', 'G2'] },
        'drop-d':        { nome: 'Drop D (D A D G)',        cordas: ['D1', 'A1', 'D2', 'G2'] },
        'meio-tom':      { nome: 'Meio tom abaixo (Eb)',    cordas: ['Eb1', 'Ab1', 'Db2', 'Gb2'] },
        'um-tom':        { nome: 'Um tom abaixo (D G C F)', cordas: ['D1', 'G1', 'C2', 'F2'] }
      }
    },
    'baixo-eletrico-5': {
      nome: 'Baixo 5 cordas', familia: 'baixo', trastes: 22,
      afinacoes: {
        'padrao':  { nome: 'Padrão (B E A D G)', cordas: ['B0', 'E1', 'A1', 'D2', 'G2'] },
        'agudo':   { nome: 'Agudo (E A D G C)',  cordas: ['E1', 'A1', 'D2', 'G2', 'C3'] },
        'drop-a':  { nome: 'Drop A (A E A D G)', cordas: ['A0', 'E1', 'A1', 'D2', 'G2'] }
      }
    },
    'baixo-eletrico-6': {
      nome: 'Baixo 6 cordas', familia: 'baixo', trastes: 24,
      afinacoes: {
        'padrao': { nome: 'Padrão (B E A D G C)', cordas: ['B0', 'E1', 'A1', 'D2', 'G2', 'C3'] }
      }
    },
    /* Extensão: os mesmos componentes servem a outros instrumentos de cordas. */
    'violao-6': {
      nome: 'Violão / guitarra', familia: 'violao', trastes: 19,
      afinacoes: {
        'padrao': { nome: 'Padrão (E A D G B E)', cordas: ['E2', 'A2', 'D3', 'G3', 'B3', 'E4'] },
        'drop-d': { nome: 'Drop D', cordas: ['D2', 'A2', 'D3', 'G3', 'B3', 'E4'] }
      }
    },
    'ukulele': {
      nome: 'Ukulele (soprano/concerto)', familia: 'ukulele', trastes: 15,
      afinacoes: { 'padrao': { nome: 'Padrão (G C E A)', cordas: ['G4', 'C4', 'E4', 'A4'] } }
    }
  };

  /* ---------------- Detecção de pitch: YIN ----------------
     de Cheveigné & Kawahara (2002). Funciona mesmo quando o microfone
     do celular corta a fundamental (41 Hz no E1), porque mede o PERÍODO
     da forma de onda, que se mantém pelos harmônicos.
     buf: Float32Array; sr: taxa de amostragem.
     Retorna {freq, clareza (0..1), rms} ou null.                          */
  var _dif = null, _cmnd = null;
  function yin(buf, sr, opts) {
    opts = opts || {};
    var fMin = opts.fMin || 25, fMax = opts.fMax || 1200, limiar = opts.limiar || 0.15;
    var N = buf.length, W = Math.floor(N / 2);
    var tauMin = Math.max(2, Math.floor(sr / fMax)), tauMax = Math.min(W, Math.ceil(sr / fMin));
    var rms = 0, i, t;
    for (i = 0; i < N; i++) rms += buf[i] * buf[i];
    rms = Math.sqrt(rms / N);
    if (rms < (opts.gate || 0.006)) return { freq: 0, clareza: 0, rms: rms };
    if (!_dif || _dif.length < tauMax + 1) { _dif = new Float32Array(tauMax + 1); _cmnd = new Float32Array(tauMax + 1); }
    for (t = 1; t <= tauMax; t++) {
      var s = 0;
      for (i = 0; i < W; i++) { var d = buf[i] - buf[i + t]; s += d * d; }
      _dif[t] = s;
    }
    _cmnd[0] = 1; var acc = 0;
    for (t = 1; t <= tauMax; t++) { acc += _dif[t]; _cmnd[t] = acc ? _dif[t] * t / acc : 1; }
    var tau = -1;
    for (t = tauMin; t <= tauMax; t++) {
      if (_cmnd[t] < limiar) { while (t + 1 <= tauMax && _cmnd[t + 1] < _cmnd[t]) t++; tau = t; break; }
    }
    if (tau < 0) { // sem mínimo abaixo do limiar: pega o mínimo global, com clareza baixa
      var best = 1e9; for (t = tauMin; t <= tauMax; t++) if (_cmnd[t] < best) { best = _cmnd[t]; tau = t; }
      if (best > 0.4) return { freq: 0, clareza: 1 - best, rms: rms };
    }
    // interpolação parabólica
    var x0 = tau > 1 ? _cmnd[tau - 1] : _cmnd[tau], x2 = tau < tauMax ? _cmnd[tau + 1] : _cmnd[tau];
    var den = 2 * (2 * _cmnd[tau] - x2 - x0);
    var tauF = den ? tau + (x2 - x0) / den : tau;
    return { freq: sr / tauF, clareza: 1 - _cmnd[tau], rms: rms };
  }

  /* Leva f para a oitava mais próxima de alvo (corrige erro de oitava
     quando o usuário escolheu a corda ou toca o harmônico da 12ª casa).   */
  function dobrarOitava(f, alvo) {
    if (!f) return f;
    while (f / alvo > Math.SQRT2) f /= 2;
    while (alvo / f > Math.SQRT2) f *= 2;
    return f;
  }
  function cents(f, ref) { return 1200 * Math.log2(f / ref); }

  /* ---------------- Síntese: corda pinçada (Karplus-Strong) ---------------- */
  var _cacheKS = {};
  function bufferCorda(ctx, freq, dur, brilho) {
    var key = ctx.sampleRate + ':' + freq.toFixed(2) + ':' + dur + ':' + brilho;
    if (_cacheKS[key]) return _cacheKS[key];
    var sr = ctx.sampleRate, n = Math.floor(sr * dur), b = ctx.createBuffer(1, n, sr), d = b.getChannelData(0);
    var P = sr / freq, Pi = Math.floor(P), frac = P - Pi, line = new Float32Array(Pi + 2);
    var seed = 1234567; function rnd() { seed = (seed * 16807) % 2147483647; return seed / 2147483647 * 2 - 1; }
    // excitação: ruído filtrado (ataque de dedo, não de palheta)
    var lp = 0, k = brilho == null ? 0.5 : brilho;
    for (var i = 0; i < line.length; i++) { lp += k * (rnd() - lp); line[i] = lp; }
    var decay = Math.min(0.9995, 0.996 + freq / 40000);
    var idx = 0, prev = 0;
    for (i = 0; i < n; i++) {
      var a = line[idx], nxt = line[(idx + 1) % (Pi + 1)];
      var v = decay * (a * (1 - frac) + nxt * frac + prev) * 0.5;
      prev = a; line[idx] = v; d[i] = a; idx = (idx + 1) % (Pi + 1);
    }
    var max = 0; for (i = 0; i < n; i++) max = Math.max(max, Math.abs(d[i]));
    for (i = 0; i < n; i++) d[i] = d[i] / (max || 1) * 0.9 * Math.min(1, (n - i) / (sr * 0.05));
    _cacheKS[key] = b; return b;
  }
  function tocarSintetizado(ctx, destino, freq, quando, dur, vol) {
    var src = ctx.createBufferSource(); src.buffer = bufferCorda(ctx, freq, Math.max(dur, 0.4), freq < 120 ? 0.35 : 0.55);
    var g = ctx.createGain(); g.gain.value = vol == null ? 0.7 : vol;
    // corpo/amplificador: corta o "chiado" do KS e encorpa o grave
    var f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = freq < 200 ? 1800 : 4000;
    src.connect(f); f.connect(g); g.connect(destino);
    var t = quando || ctx.currentTime;
    g.gain.setValueAtTime(g.gain.value, t + dur - 0.06);
    g.gain.linearRampToValueAtTime(0.0001, t + dur);
    src.start(t); src.stop(t + dur + 0.02);
    return src;
  }


  /* ---------------- Amostras gravadas de baixo (sons-baixo.js) ----------------
     Se a página carregou sons-baixo.js, notas na região do baixo tocam a amostra
     mais próxima (no máximo 6 semitons de transposição). Fora disso, ou enquanto
     as amostras decodificam, cai na síntese.                                    */
  var _amostras = typeof WeakMap !== 'undefined' ? new WeakMap() : null;
  function b64(buf) { var bin = atob(buf), u = new Uint8Array(bin.length); for (var i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u.buffer; }
  function prepararSons(ctx) {
    if (!_amostras || typeof window === 'undefined' || !window.GC_SONS_BAIXO) return Promise.resolve(false);
    var ja = _amostras.get(ctx); if (ja) return ja.pronto;
    var reg = { lista: [], pronto: null }; _amostras.set(ctx, reg);
    var S = window.GC_SONS_BAIXO;
    reg.pronto = Promise.all(Object.keys(S).map(function (k) {
      return new Promise(function (ok) {
        try { ctx.decodeAudioData(b64(S[k].mp3), function (buf) { reg.lista.push({ midi: S[k].midi, cents: S[k].cents, buf: buf }); ok(); }, function () { ok(); }); }
        catch (e) { ok(); }
      });
    })).then(function () { reg.lista.sort(function (a, b) { return a.midi - b.midi; }); return reg.lista.length > 0; });
    return reg.pronto;
  }
  function tocarNota(ctx, destino, freq, quando, dur, vol) {
    var reg = _amostras && _amostras.get(ctx), alvo = 69 + 12 * Math.log2(freq / 440), am = null;
    if (reg && reg.lista.length) {
      reg.lista.forEach(function (a) { if (!am || Math.abs(a.midi - alvo) < Math.abs(am.midi - alvo)) am = a; });
      if (Math.abs(am.midi - alvo) > 12) am = null; // até uma oitava acima da amostra mais aguda (baixo de 6 cordas)
    }
    if (!am) return tocarSintetizado(ctx, destino, freq, quando, dur, vol);
    var t = quando || ctx.currentTime, src = ctx.createBufferSource();
    src.buffer = am.buf;
    src.playbackRate.value = Math.pow(2, ((alvo - am.midi) * 100 - am.cents) / 1200);
    var f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 3200; f.Q.value = 0.4;
    var g = ctx.createGain(), v = (vol == null ? 0.7 : vol) * 1.4;
    g.gain.setValueAtTime(v, t); g.gain.setValueAtTime(v, t + Math.max(0.05, dur - 0.07)); g.gain.linearRampToValueAtTime(0.0001, t + dur);
    src.connect(f); f.connect(g); g.connect(destino);
    src.start(t, 0.025); src.stop(t + dur + 0.02);
    return src;
  }

  /* ---------------- Teoria: escalas e campo harmônico ---------------- */
  var ESCALAS = {
    'maior':          { nome: 'Maior (jônio)',      int: [0, 2, 4, 5, 7, 9, 11] },
    'menor-natural':  { nome: 'Menor natural (eólio)', int: [0, 2, 3, 5, 7, 8, 10] },
    'menor-harmonica':{ nome: 'Menor harmônica',    int: [0, 2, 3, 5, 7, 8, 11] },
    'menor-melodica': { nome: 'Menor melódica',     int: [0, 2, 3, 5, 7, 9, 11] },
    'mixolidio':      { nome: 'Mixolídio (blues/rock)', int: [0, 2, 4, 5, 7, 9, 10] },
    'dorico':         { nome: 'Dórico (funk/jazz)', int: [0, 2, 3, 5, 7, 9, 10] },
    'frigio':         { nome: 'Frígio (metal)',     int: [0, 1, 3, 5, 7, 8, 10] }
  };
  var QUALIDADES = {           // intervalos a partir da fundamental -> sufixo de cifra
    '0,4,7': '', '0,3,7': 'm', '0,3,6': '°', '0,4,8': '+',
    '0,4,7,11': '7M', '0,4,7,10': '7', '0,3,7,10': 'm7', '0,3,6,10': 'm7(b5)',
    '0,3,6,9': '°7', '0,3,7,11': 'm(7M)', '0,4,8,11': '7M(#5)'
  };
  var ROMANOS = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII'];
  function campoHarmonico(tonica, escala, tetrade) {
    var esc = ESCALAS[escala].int, out = [];
    for (var g = 0; g < 7; g++) {
      var graus = tetrade ? [0, 2, 4, 6] : [0, 2, 4];
      var notas = graus.map(function (k) { return (tonica + esc[(g + k) % 7] + (g + k >= 7 ? 12 : 0)) % 12; });
      var ints = graus.map(function (k) { var a = esc[(g + k) % 7] + (g + k >= 7 ? 12 : 0) - esc[g]; return a; });
      var q = QUALIDADES[ints.join(',')]; if (q == null) q = '?';
      var menor = ints[1] === 3, dim = ints[2] === 6;
      var rom = menor || dim ? ROMANOS[g].toLowerCase() : ROMANOS[g];
      if (dim) rom += tetrade ? (ints[3] === 10 ? 'ø' : '°7') : '°';
      else if (ints[2] === 8) rom += '+' + (tetrade ? '7M' : '');
      else if (tetrade) rom += ints[3] === 11 ? '7M' : '7';
      out.push({ grau: g, romano: rom, fundamental: (tonica + esc[g]) % 12, sufixo: q, notas: notas, intervalos: ints });
    }
    return out;
  }
  var FUNCOES = ['T', 'SD', 'T', 'SD', 'D', 'T', 'D']; // função tonal no modo maior (simplificada)

  var API = {
    NOMES_SUST: NOMES_SUST, NOMES_BEMOL: NOMES_BEMOL, nomeParaMidi: nomeParaMidi, midiParaFreq: midiParaFreq,
    freqParaMidi: freqParaMidi, midiNome: midiNome, classeNome: classeNome,
    INSTRUMENTOS: INSTRUMENTOS, yin: yin, dobrarOitava: dobrarOitava, cents: cents,
    bufferCorda: bufferCorda, tocarNota: tocarNota, tocarSintetizado: tocarSintetizado, prepararSons: prepararSons,
    ESCALAS: ESCALAS, campoHarmonico: campoHarmonico, FUNCOES: FUNCOES
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = API; else root.GC = API;
})(typeof window !== 'undefined' ? window : this);
