/* Grafik gabungan TMAT (garis), kelembapan tanah (garis), curah hujan (batang)
   satu panel dengan tiga sumbu dan garis batas ambang KPN (-40 cm dan -10 cm).
   Seret atau gulir untuk memperbesar, klik dua kali untuk kembali, arahkan
   kursor atau ketuk layar untuk membaca nilai per jam. */
(function () {
  'use strict';

  var holder = document.getElementById('data-grafik');
  var svg = document.getElementById('grafik-tmat');
  if (!holder || !svg) return;

  var rows = JSON.parse(holder.textContent);
  if (!rows.length) return;

  var NS = 'http://www.w3.org/2000/svg';
  var M = { kiri: 56, kanan: 102, atas: 22, bawah: 26 };
  var full = { t0: rows[0][0], t1: rows[rows.length - 1][0] };
  if (full.t1 <= full.t0) full.t1 = full.t0 + 3600000;
  var view = { t0: full.t0, t1: full.t1 };
  var series = { tmat: true, soil: true, rain: true };
  var drag = null;
  var hover = null;
  var geom = null;

  var BULAN = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
  var BULAN_PENUH = [
    'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
    'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'
  ];
  var fmtBagian = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  });
  var fmtAngka = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 1 });

  function bagianWib(ms) {
    var out = {};
    fmtBagian.formatToParts(new Date(ms)).forEach(function (p) {
      if (p.type !== 'literal') out[p.type] = p.value;
    });
    var idx = Number(out.month) - 1;
    return {
      hari: Number(out.day),
      bulan: BULAN[idx] || out.month,
      bulanPenuh: BULAN_PENUH[idx] || out.month,
      tahun: out.year,
      jam: out.hour + '.' + out.minute
    };
  }

  function formatJam(ms) {
    var w = bagianWib(ms);
    return w.hari + ' ' + w.bulan + ' ' + w.jam;
  }

  function formatTanggal(ms, singkat) {
    var w = bagianWib(ms);
    return singkat ? (w.hari + ' ' + w.bulan) : (w.hari + ' ' + w.bulan + ' ' + w.tahun);
  }

  function formatLengkap(ms) {
    var w = bagianWib(ms);
    return w.hari + ' ' + w.bulanPenuh + ' ' + w.tahun + ' pukul ' + w.jam + ' WIB';
  }

  function el(name, attrs, text) {
    var node = document.createElementNS(NS, name);
    for (var k in attrs) node.setAttribute(k, attrs[k]);
    if (text != null) node.textContent = text;
    return node;
  }

  function ticks(lo, hi, count) {
    var span = hi - lo;
    if (span <= 0) return [lo];
    var raw = span / count;
    var mag = Math.pow(10, Math.floor(Math.log10(raw)));
    var step = [1, 2, 2.5, 5, 10].map(function (m) { return m * mag; })
      .find(function (s) { return s >= raw; }) || raw;
    var out = [];
    for (var v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) out.push(+v.toFixed(6));
    return out;
  }

  // skala hujan disesuaikan dengan data agar batang tetap mudah terbaca
  function batasHujan(max) {
    var m = Math.max(0, max) * 1.1;
    var langkah = [5, 10, 20, 25, 50, 100, 200, 250, 500];
    for (var i = 0; i < langkah.length; i += 1) {
      if (m <= langkah[i]) return langkah[i];
    }
    return Math.ceil(m / 100) * 100;
  }

  function segmen(points, xOf, yOf, gapMs) {
    var runs = [], run = [];
    for (var i = 0; i < points.length; i += 1) {
      var p = points[i];
      if (run.length && p[0] - run[run.length - 1][0] > gapMs) { runs.push(run); run = []; }
      run.push(p);
    }
    if (run.length) runs.push(run);
    return runs.map(function (seg) {
      return seg.map(function (p, i) {
        return (i ? 'L' : 'M') + xOf(p[0]).toFixed(1) + ',' + yOf(p[1]).toFixed(1);
      }).join(' ');
    });
  }

  function draw() {
    var rect = svg.getBoundingClientRect();
    var W = Math.round(rect.width);
    var H = Math.round(rect.height);
    if (W < 160 || H < 140) return;
    svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
    while (svg.firstChild) svg.removeChild(svg.firstChild);

    var sempit = W < 480;
    var mk = sempit ? { kiri: 42, kanan: 82 } : M;
    var plotW = W - mk.kiri - mk.kanan;
    var plotH = H - M.atas - M.bawah;
    var atas = M.atas;
    var bawah = atas + plotH;
    var kiriPlot = mk.kiri;
    var kananPlot = mk.kiri + plotW;

    var jarak = 16;
    var tinggiHujan = Math.round(plotH * 0.28);
    var tinggiUtama = plotH - tinggiHujan - jarak;
    var utamaAtas = atas;
    var utamaBawah = atas + tinggiUtama;
    var hujanAtas = utamaBawah + jarak;
    var hujanBawah = bawah;

    var t0 = view.t0, t1 = view.t1;
    var xOf = function (t) { return kiriPlot + ((t - t0) / (t1 - t0)) * plotW; };
    var dalam = rows.filter(function (r) { return r[0] >= t0 - 3600000 && r[0] <= t1 + 3600000; });

    var tmatVals = dalam.map(function (r) { return r[1]; }).filter(function (v) { return typeof v === 'number'; });
    var tmatMinData = tmatVals.length ? Math.min.apply(null, tmatVals) : -45;
    var tmatLo = Math.min(-45, Math.floor(tmatMinData / 10) * 10);
    var yTmat = function (v) {
      return utamaAtas + (Math.max(tmatLo, Math.min(0, v)) / tmatLo) * tinggiUtama;
    };
    var ySoil = function (v) {
      return utamaAtas + ((100 - Math.max(0, Math.min(100, v))) / 100) * tinggiUtama;
    };
    var hujanVals = dalam.map(function (r) { return r[2]; }).filter(function (v) { return typeof v === 'number'; });
    var hujanHi = batasHujan(hujanVals.length ? Math.max.apply(null, hujanVals) : 0);
    var yHujan = function (v) {
      return hujanBawah - (Math.max(0, Math.min(hujanHi, v)) / hujanHi) * tinggiHujan;
    };

    // kisi TMAT dan sumbu kiri
    ticks(tmatLo, 0, 4).forEach(function (v) {
      var y = yTmat(v);
      svg.appendChild(el('line', { x1: kiriPlot, x2: kananPlot, y1: y.toFixed(1), y2: y.toFixed(1), class: 'g-grid' }));
      svg.appendChild(el('text', { x: kiriPlot - 6, y: (y + 4).toFixed(1), 'text-anchor': 'end', class: 'g-label' }, fmtAngka.format(v)));
    });
    svg.appendChild(el('text', {
      x: 13, y: (utamaAtas + tinggiUtama / 2).toFixed(1), 'text-anchor': 'middle', class: 'g-judul-sumbu',
      transform: 'rotate(-90 13 ' + (utamaAtas + tinggiUtama / 2).toFixed(1) + ')'
    }, 'TMAT (cm)'));

    // garis batas ambang KPN (-10 cm dangkal, -40 cm kering) di belakang kurva
    var yDangkal = null;
    var yKering = null;
    if (series.tmat) {
      yDangkal = yTmat(-10);
      svg.appendChild(el('line', {
        x1: kiriPlot, x2: kananPlot, y1: yDangkal.toFixed(1), y2: yDangkal.toFixed(1), class: 'g-batas-dangkal'
      }));

      if (tmatLo <= -40) {
        yKering = yTmat(-40);
        svg.appendChild(el('line', {
          x1: kiriPlot, x2: kananPlot, y1: yKering.toFixed(1), y2: yKering.toFixed(1), class: 'g-batas-kering'
        }));
      }
    }

    // sumbu kanan dalam: kelembapan tanah 0-100%
    if (series.soil) {
      [0, 25, 50, 75, 100].forEach(function (v) {
        var y = ySoil(v);
        svg.appendChild(el('text', { x: kananPlot + (sempit ? 4 : 6), y: (y + 4).toFixed(1), class: 'g-label' }, String(v)));
      });
      svg.appendChild(el('text', {
        x: kananPlot + (sempit ? 30 : 40), y: (utamaAtas + tinggiUtama / 2).toFixed(1),
        'text-anchor': 'middle', class: 'g-judul-sumbu',
        transform: 'rotate(-90 ' + (kananPlot + (sempit ? 30 : 40)) + ' ' + (utamaAtas + tinggiUtama / 2).toFixed(1) + ')'
      }, sempit ? 'Tanah (%)' : 'Kelembapan tanah (%)'));
    }

    // sumbu kanan luar: curah hujan (mm)
    if (series.rain) {
      ticks(0, hujanHi, 2).forEach(function (v) {
        var y = yHujan(v);
        svg.appendChild(el('line', {
          x1: kiriPlot, x2: kananPlot, y1: y.toFixed(1), y2: y.toFixed(1), class: 'g-hujan-grid'
        }));
        svg.appendChild(el('text', {
          x: kananPlot + (sempit ? 46 : 58), y: (y + 4).toFixed(1), class: 'g-label'
        }, fmtAngka.format(v)));
      });
      svg.appendChild(el('text', {
        x: kananPlot + (sempit ? 74 : 92), y: ((hujanAtas + hujanBawah) / 2).toFixed(1),
        'text-anchor': 'middle', class: 'g-judul-sumbu',
        transform: 'rotate(-90 ' + (kananPlot + (sempit ? 74 : 92)) + ' ' + ((hujanAtas + hujanBawah) / 2).toFixed(1) + ')'
      }, sempit ? 'Hujan (mm)' : 'Curah hujan (mm)'));
    } else {
      svg.appendChild(el('line', {
        x1: kiriPlot, x2: kananPlot, y1: utamaBawah.toFixed(1), y2: utamaBawah.toFixed(1), class: 'g-axis'
      }));
    }

    // sumbu waktu
    var xTicks = plotW < 260 ? 2 : (W < 520 ? 3 : 6);
    var rentangLama = (t1 - t0) > 36 * 3600000;
    for (var i = 0; i <= xTicks; i += 1) {
      var t = t0 + (i / xTicks) * (t1 - t0);
      var x = xOf(t);
      svg.appendChild(el('line', { x1: x.toFixed(1), x2: x.toFixed(1), y1: atas, y2: bawah, class: 'g-grid' }));
      var label = rentangLama ? formatTanggal(t, plotW < 420) : formatJam(t);
      var anchor = i === 0 ? 'start' : i === xTicks ? 'end' : 'middle';
      svg.appendChild(el('text', { x: x.toFixed(1), y: H - 8, 'text-anchor': anchor, class: 'g-label' }, label));
    }

    var gapMs = 90 * 60000;

    if (series.rain) {
      var stepW = plotW / Math.max(1, (t1 - t0) / 3600000);
      var bw = Math.max(2, Math.min(16, stepW * 0.7));
      dalam.forEach(function (r) {
        if (typeof r[2] !== 'number' || r[2] <= 0) return;
        var x = xOf(r[0]);
        var y = yHujan(r[2]);
        svg.appendChild(el('rect', {
          x: (x - bw / 2).toFixed(1), y: y.toFixed(1), width: bw.toFixed(1),
          height: Math.max(1, hujanBawah - y).toFixed(1), class: 'g-batang'
        }));
      });
    }

    if (series.tmat) {
      var tmatPts = dalam.filter(function (r) { return typeof r[1] === 'number'; })
        .map(function (r) { return [r[0], r[1]]; });
      segmen(tmatPts, xOf, yTmat, gapMs).forEach(function (d) {
        svg.appendChild(el('path', { d: d, class: 'g-garis g-tmat' }));
      });
    }

    if (series.soil) {
      var soilPts = dalam.filter(function (r) { return typeof r[3] === 'number'; })
        .map(function (r) { return [r[0], r[3]]; });
      segmen(soilPts, xOf, ySoil, gapMs).forEach(function (d) {
        svg.appendChild(el('path', { d: d, class: 'g-garis g-tanah' }));
      });
    }

    // label batas KPN di atas kurva agar halo putih terbaca utuh saat garis melintas
    if (yDangkal !== null) {
      svg.appendChild(el('text', {
        x: kananPlot - 4, y: (yDangkal - 4).toFixed(1), 'text-anchor': 'end',
        class: 'g-batas-teks g-batas-teks-dangkal'
      }, sempit ? '-10 dangkal' : 'Batas dangkal -10 cm'));
    }
    if (yKering !== null) {
      svg.appendChild(el('text', {
        x: kananPlot - 4, y: (yKering - 4).toFixed(1), 'text-anchor': 'end',
        class: 'g-batas-teks g-batas-teks-kering'
      }, sempit ? '-40 kering' : 'Batas kering -40 cm'));
    }

    var hit = el('rect', {
      x: kiriPlot, y: atas, width: plotW, height: plotH, fill: 'transparent', class: 'g-hit'
    });
    svg.appendChild(hit);

    geom = {
      kiri: kiriPlot, plotW: plotW, atas: atas, bawah: bawah, t0: t0, t1: t1, dalam: dalam,
      xOf: xOf, yTmat: yTmat, ySoil: ySoil, yHujan: yHujan
    };

    if (hover) gambarHover();

    var info = document.getElementById('grafik-info');
    if (info) {
      info.textContent = formatLengkap(view.t0) + ' sampai ' + formatLengkap(view.t1)
        + (view.t0 === full.t0 && view.t1 === full.t1 ? ' · seluruh rentang' : ' · diperbesar');
    }
  }

  // ---- hover dan sentuhan: garis bantu dan kotak nilai -------------------

  function indeksTerdekat(daftar, t) {
    var lo = 0, hi = daftar.length - 1;
    while (hi - lo > 1) {
      var mid = (lo + hi) >> 1;
      if (daftar[mid][0] < t) lo = mid; else hi = mid;
    }
    return Math.abs(daftar[lo][0] - t) <= Math.abs(daftar[hi][0] - t) ? lo : hi;
  }

  function gambarHover() {
    if (!geom || !hover || !geom.dalam.length) return;
    var r = geom.dalam[indeksTerdekat(geom.dalam, hover.t)];
    if (!r) return;
    var x = geom.xOf(r[0]);
    svg.appendChild(el('line', {
      x1: x.toFixed(1), x2: x.toFixed(1), y1: geom.atas, y2: geom.bawah, class: 'g-silang'
    }));
    if (series.tmat && typeof r[1] === 'number') {
      svg.appendChild(el('circle', { cx: x.toFixed(1), cy: geom.yTmat(r[1]).toFixed(1), r: 3.5, class: 'g-titik g-titik-tmat' }));
    }
    if (series.soil && typeof r[3] === 'number') {
      svg.appendChild(el('circle', { cx: x.toFixed(1), cy: geom.ySoil(r[3]).toFixed(1), r: 3.5, class: 'g-titik g-titik-tanah' }));
    }
    if (series.rain && typeof r[2] === 'number') {
      svg.appendChild(el('circle', { cx: x.toFixed(1), cy: geom.yHujan(r[2]).toFixed(1), r: 3.5, class: 'g-titik g-titik-hujan' }));
    }
    tampilTip(r, x);
  }

  function tampilTip(r, x) {
    var tip = document.getElementById('grafik-tip');
    if (!tip) return;
    var baris = ['<b>' + formatJam(r[0]) + ' WIB</b>'];
    if (series.tmat) baris.push('TMAT: ' + (typeof r[1] === 'number' ? fmtAngka.format(r[1]) + ' cm' : '–'));
    if (series.soil) baris.push('Kelembapan: ' + (typeof r[3] === 'number' ? fmtAngka.format(r[3]) + '%' : '–'));
    if (series.rain) baris.push('Hujan: ' + (typeof r[2] === 'number' ? fmtAngka.format(r[2]) + ' mm' : '–'));
    tip.innerHTML = baris.join('<br>');
    tip.hidden = false;

    var kotakSvg = svg.getBoundingClientRect();
    var kotakFig = tip.parentElement.getBoundingClientRect();
    var kiri = kotakSvg.left + x + 14;
    var lebarTip = tip.offsetWidth;
    if (kiri + lebarTip > kotakSvg.right - 6) kiri = kotakSvg.left + x - lebarTip - 14;
    if (kiri < kotakFig.left + 4) kiri = kotakFig.left + 4;
    tip.style.left = (kiri - kotakFig.left) + 'px';
    tip.style.top = (kotakSvg.top - kotakFig.top + 28) + 'px';
  }

  function sembunyiHover() {
    hover = null;
    var tip = document.getElementById('grafik-tip');
    if (tip) tip.hidden = true;
    draw();
  }

  function keTitik(clientX) {
    if (!geom) return null;
    var kotak = svg.getBoundingClientRect();
    var px = clientX - kotak.left;
    if (px < geom.kiri || px > geom.kiri + geom.plotW) return null;
    var rasio = (px - geom.kiri) / geom.plotW;
    return geom.t0 + rasio * (geom.t1 - geom.t0);
  }

  svg.addEventListener('mousemove', function (e) {
    if (drag || !geom) return;
    var t = keTitik(e.clientX);
    if (t == null) { if (hover) sembunyiHover(); return; }
    hover = { t: t };
    draw();
  });

  svg.addEventListener('mouseleave', function () {
    if (hover) sembunyiHover();
  });

  function sentuhTitik(e) {
    if (!geom || !e.touches || !e.touches.length) return;
    var t = keTitik(e.touches[0].clientX);
    if (t == null) return;
    hover = { t: t };
    draw();
  }

  svg.addEventListener('touchstart', sentuhTitik, { passive: true });
  svg.addEventListener('touchmove', sentuhTitik, { passive: true });

  // ---- zoom ---------------------------------------------------------------

  function xToTime(clientX) {
    var rect = svg.getBoundingClientRect();
    var ratio = (clientX - rect.left - geom.kiri) / geom.plotW;
    ratio = Math.max(0, Math.min(1, ratio));
    return geom.t0 + ratio * (geom.t1 - geom.t0);
  }

  svg.addEventListener('wheel', function (e) {
    if (!geom) return;
    e.preventDefault();
    var focus = xToTime(e.clientX);
    var faktor = e.deltaY > 0 ? 1.18 : 1 / 1.18;
    var span = (view.t1 - view.t0) * faktor;
    var fullSpan = full.t1 - full.t0;
    if (span >= fullSpan) { view.t0 = full.t0; view.t1 = full.t1; draw(); return; }
    if (span < 6 * 3600000) span = 6 * 3600000;
    var rasio = (focus - view.t0) / (view.t1 - view.t0);
    view.t0 = focus - rasio * span;
    view.t1 = view.t0 + span;
    if (view.t0 < full.t0) { view.t0 = full.t0; view.t1 = Math.min(full.t1, view.t0 + span); }
    if (view.t1 > full.t1) { view.t1 = full.t1; view.t0 = Math.max(full.t0, view.t1 - span); }
    draw();
  }, { passive: false });

  svg.addEventListener('mousedown', function (e) {
    if (!geom) return;
    var rect = svg.getBoundingClientRect();
    drag = { x0: e.clientX - rect.left, x1: e.clientX - rect.left };
    e.preventDefault();
  });

  window.addEventListener('mousemove', function (e) {
    if (!drag) return;
    var rect = svg.getBoundingClientRect();
    drag.x1 = Math.max(0, Math.min(rect.width, e.clientX - rect.left));
    draw();
    if (Math.abs(drag.x1 - drag.x0) > 4) {
      var kiri = Math.min(drag.x0, drag.x1);
      var lebar = Math.abs(drag.x1 - drag.x0);
      svg.appendChild(el('rect', {
        x: kiri.toFixed(1), y: geom.atas, width: lebar.toFixed(1), height: geom.bawah - geom.atas, class: 'g-pilih'
      }));
    }
  });

  window.addEventListener('mouseup', function () {
    if (!drag || !geom) return;
    var kiri = Math.min(drag.x0, drag.x1);
    var kanan = Math.max(drag.x0, drag.x1);
    drag = null;
    if (kanan - kiri < 6) { draw(); return; }
    var a = Math.max(0, Math.min(1, (kiri - geom.kiri) / geom.plotW));
    var b = Math.max(0, Math.min(1, (kanan - geom.kiri) / geom.plotW));
    var span = (geom.t1 - geom.t0) * (b - a);
    if (span < 6 * 3600000) { draw(); return; }
    view.t0 = geom.t0 + a * (geom.t1 - geom.t0);
    view.t1 = geom.t0 + b * (geom.t1 - geom.t0);
    draw();
  });

  svg.addEventListener('dblclick', function () {
    view.t0 = full.t0; view.t1 = full.t1; draw();
  });

  document.querySelectorAll('[data-serie]').forEach(function (kotak) {
    kotak.addEventListener('change', function () {
      series[kotak.dataset.serie] = kotak.checked;
      draw();
    });
  });

  var reset = document.getElementById('grafik-reset');
  if (reset) reset.addEventListener('click', function () {
    view.t0 = full.t0; view.t1 = full.t1; draw();
  });

  var tunda = null;
  window.addEventListener('resize', function () {
    clearTimeout(tunda);
    tunda = setTimeout(draw, 150);
  });

  // ---- salin gambar -------------------------------------------------------

  function token(nama, cadangan) {
    var v = getComputedStyle(document.documentElement).getPropertyValue(nama).trim();
    return v || cadangan;
  }

  function gayaEkspor() {
    var tmat = token('--seri-tmat', '#18181B');
    var tanah = token('--seri-tanah', '#A16207');
    var hujan = token('--seri-hujan', '#3B82F6');
    var hujanGaris = token('--seri-hujan-garis', '#DBEAFE');
    var kering = token('--dry', '#9A3412');
    var dangkal = token('--wet', '#1D4ED8');
    var redup = token('--muted', '#71717A');
    var garis = token('--line-soft', '#F4F4F5');
    var sumbu = token('--line', '#E4E4E7');
    var permukaan = token('--bg', '#FFFFFF');
    return ''
      + 'text{font-family:"Mona Sans",system-ui,-apple-system,"Segoe UI",sans-serif;font-size:12px}'
      + '.g-grid{stroke:' + garis + ';stroke-width:1}'
      + '.g-axis{stroke:' + sumbu + ';stroke-width:1}'
      + '.g-hujan-grid{stroke:' + hujanGaris + ';stroke-width:1;stroke-dasharray:3 4}'
      + '.g-batas-kering{stroke:' + kering + ';stroke-width:1;stroke-dasharray:4 3;opacity:.7}'
      + '.g-batas-dangkal{stroke:' + dangkal + ';stroke-width:1;stroke-dasharray:4 3;opacity:.7}'
      + '.g-batas-teks{font-size:12px;font-weight:600;paint-order:stroke;stroke:' + permukaan + ';stroke-width:3px;stroke-linejoin:round}'
      + '.g-batas-teks-kering{fill:' + kering + '}'
      + '.g-batas-teks-dangkal{fill:' + dangkal + '}'
      + '.g-label{fill:' + redup + ';font-family:"JetBrains Mono",ui-monospace,SFMono-Regular,Menlo,Consolas,monospace}'
      + '.g-judul-sumbu{fill:' + redup + ';font-weight:500}'
      + '.g-garis{fill:none;stroke-width:1.85;stroke-linejoin:round;stroke-linecap:round}'
      + '.g-tmat{stroke:' + tmat + '}'
      + '.g-tanah{stroke:' + tanah + ';stroke-width:1.35;stroke-dasharray:5 3}'
      + '.g-batang{fill:' + hujan + '}'
      + '.g-silang,.g-titik,.g-pilih{display:none}';
  }

  function buatPng(cb) {
    var kotak = svg.getBoundingClientRect();
    var W = Math.round(kotak.width), H = Math.round(kotak.height);
    var nama = ((document.getElementById('grafik-nama') || {}).textContent || '').trim();
    var rentang = ((document.getElementById('grafik-rentang') || {}).textContent || '').trim();
    var pad = 20, skala = 2;
    var tinggiKepala = 24 + 22 + 16;

    var kanvas = document.createElement('canvas');
    kanvas.width = (W + pad * 2) * skala;
    kanvas.height = (H + tinggiKepala + pad * 2) * skala;
    var ctx = kanvas.getContext('2d');
    ctx.scale(skala, skala);
    ctx.fillStyle = token('--bg', '#FFFFFF');
    ctx.fillRect(0, 0, W + pad * 2, H + tinggiKepala + pad * 2);

    ctx.fillStyle = token('--ink', '#09090B');
    ctx.font = '600 18px "Mona Sans",system-ui,-apple-system,"Segoe UI",sans-serif';
    ctx.fillText(nama, pad, pad + 20);
    ctx.fillStyle = token('--muted', '#71717A');
    ctx.font = '13px "Mona Sans",system-ui,-apple-system,"Segoe UI",sans-serif';
    ctx.fillText(rentang, pad, pad + 42);

    var klon = svg.cloneNode(true);
    klon.setAttribute('xmlns', NS);
    klon.setAttribute('width', W);
    klon.setAttribute('height', H);
    klon.querySelectorAll('.g-silang,.g-titik,.g-pilih,.g-hit').forEach(function (n) { n.remove(); });
    var gaya = document.createElementNS(NS, 'style');
    gaya.textContent = gayaEkspor();
    klon.insertBefore(gaya, klon.firstChild);

    var xml = new XMLSerializer().serializeToString(klon);
    var url = URL.createObjectURL(new Blob([xml], { type: 'image/svg+xml;charset=utf-8' }));
    var img = new Image();
    img.onload = function () {
      ctx.drawImage(img, pad, pad + tinggiKepala, W, H);
      URL.revokeObjectURL(url);
      kanvas.toBlob(function (blob) { cb(blob); }, 'image/png');
    };
    img.onerror = function () { URL.revokeObjectURL(url); cb(null); };
    img.src = url;
  }

  function beriStatus(teks) {
    var s = document.getElementById('grafik-status');
    if (s) s.textContent = teks;
  }

  function unduhPng(blob) {
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'grafik-tmat-' + new Date().toISOString().slice(0, 10) + '.png';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 4000);
  }

  var salin = document.getElementById('grafik-salin');
  if (salin) salin.addEventListener('click', function () {
    beriStatus('Menyiapkan gambar...');
    buatPng(function (blob) {
      if (!blob) { beriStatus('Gagal membuat gambar.'); return; }
      var bisaSalin = window.isSecureContext && navigator.clipboard && window.ClipboardItem;
      if (bisaSalin) {
        navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]).then(function () {
          beriStatus('Gambar tersalin. Tempel langsung di WhatsApp atau dokumen.');
        }).catch(function () {
          unduhPng(blob);
          beriStatus('Salin gambar ditolak browser, file PNG langsung diunduh.');
        });
      } else {
        unduhPng(blob);
        beriStatus('Alamat HTTP tidak mendukung salin gambar otomatis, jadi file PNG langsung diunduh.');
      }
    });
  });

  draw();
}());
