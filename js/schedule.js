/* 我的课表：周视图网格、学分统计、已选/备选清单、导出图片与打印。
   网格排版先算成一份「模型」（每天有哪些块、每块占几列），DOM 和导出图片都读这份模型，
   保证屏幕上看到的和导出的 PNG 一致。 */
(function (global) {
  'use strict';

  var CP = global.CP;
  var ROW_H = 54;
  var view = { week: null };   // null 表示「全部周」总览
  var lastModel = null;

  /* ---------- 模型 ---------- */
  function buildModel(ids, week) {
    var days = [];
    for (var wd = 1; wd <= 7; wd++) days.push({ wd: wd, blocks: [] });
    var maxPeriod = 12;

    ids.forEach(function (id) {
      var c = CP.courses[id];
      c.segs.forEach(function (seg) {
        var wd = seg[0], p1 = seg[1], p2 = seg[2], par = seg[3];
        if (week !== null) {
          if (week < c.w0 || week > c.w1) return;
          if (par === 1 && week % 2 === 0) return;
          if (par === 2 && week % 2 === 1) return;
        }
        if (p2 > maxPeriod) maxPeriod = p2;
        days[wd - 1].blocks.push({ course: c, wd: wd, p1: p1, p2: p2, par: par, col: 0, ncols: 1 });
      });
    });

    days.forEach(function (day) {
      var blocks = day.blocks;
      blocks.sort(function (a, b) { return a.p1 - b.p1 || b.p2 - a.p2 || a.course.id - b.course.id; });
      /* 贪心分列：能放进已有列就放，放不下就新开一列 */
      var colEnds = [];
      blocks.forEach(function (b) {
        var placed = -1;
        for (var i = 0; i < colEnds.length; i++) {
          if (colEnds[i] < b.p1) { placed = i; colEnds[i] = b.p2; break; }
        }
        if (placed < 0) { placed = colEnds.length; colEnds.push(b.p2); }
        b.col = placed;
      });
      /* 相邻重叠的块合成一组，组内均分宽度，组与组之间互不影响 */
      var i = 0;
      while (i < blocks.length) {
        var cluster = [], end = blocks[i].p2, maxCol = 0, j = i;
        while (j < blocks.length && blocks[j].p1 <= end) {
          cluster.push(blocks[j]);
          end = Math.max(end, blocks[j].p2);
          maxCol = Math.max(maxCol, blocks[j].col);
          j++;
        }
        cluster.forEach(function (b) { b.ncols = maxCol + 1; });
        i = j;
      }
      /* 标出真正冲突的块：同一节次且周次有交集 */
      blocks.forEach(function (b) {
        b.conflicts = [];
        CP.store.conflictsWithSel(b.course.id).forEach(function (entry) {
          entry.conf.slots.forEach(function (s) {
            if (s.wd !== b.wd || s.p < b.p1 || s.p > b.p2) return;
            if (week !== null && s.weeks.indexOf(week) < 0) return;
            b.conflicts.push(entry.other.name);
          });
        });
      });
    });

    return { days: days, rows: maxPeriod, week: week };
  }

  function blockSubtitle(b, week) {
    var c = b.course, parts = [];
    if (c.teacher) parts.push(c.teacher);
    if (week === null) {
      if (b.par === 1) parts.push('单周');
      else if (b.par === 2) parts.push('双周');
      if (c.w0 !== 1 || c.w1 !== CP.DATA.meta.maxWeek) parts.push(CP.weekText(c));
    }
    return parts.join(' · ');
  }

  /* ---------- DOM 渲染 ---------- */
  function blockHtml(b, week) {
    var c = b.course, color = CP.catColor(c.cat);
    var top = (b.p1 - 1) * ROW_H + 2;
    var height = (b.p2 - b.p1 + 1) * ROW_H - 4;
    var w = 100 / b.ncols, left = b.col * w;
    var sub = blockSubtitle(b, week);
    var title = c.name + '\n' + CP.timeText(c) + ' · ' + CP.weekText(c) +
      (c.teacher ? '\n' + c.teacher : '') + (c.remark ? '\n' + c.remark : '') +
      (b.conflicts.length ? '\n⚠ 与《' + b.conflicts.join('》《') + '》冲突' : '');
    return '<button type="button" class="tt-block' + (b.conflicts.length ? ' is-conflict' : '') + '"' +
      ' data-id="' + c.id + '"' +
      ' title="' + CP.escapeHtml(title) + '"' +
      ' style="--c:' + color + ';--bg:' + CP.tint(color, 0.86) +
      ';top:' + top + 'px;height:' + height + 'px;left:calc(' + left + '% + 2px);width:calc(' + w + '% - 4px)">' +
      '<span class="tt-name">' + CP.escapeHtml(c.name) + '</span>' +
      (sub ? '<span class="tt-sub">' + CP.escapeHtml(sub) + '</span>' : '') +
      '</button>';
  }

  function renderGrid() {
    var model = buildModel(CP.store.selIds(), view.week);
    lastModel = model;
    var html = '<div class="tt" style="--rows:' + model.rows + ';--row-h:' + ROW_H + 'px">';
    html += '<div class="tt-head"><div class="tt-corner">节次</div>';
    CP.WEEKDAYS.forEach(function (name) { html += '<div class="tt-dayname">' + name + '</div>'; });
    html += '</div><div class="tt-body"><div class="tt-periods">';
    for (var p = 1; p <= model.rows; p++) {
      html += '<div class="tt-period"><b>' + p + '</b>' +
        (CP.PERIOD_TIME[p] ? '<span>' + CP.PERIOD_TIME[p] + '</span>' : '') + '</div>';
    }
    html += '</div>';
    model.days.forEach(function (day) {
      html += '<div class="tt-daycol">' + day.blocks.map(function (b) {
        return blockHtml(b, view.week);
      }).join('') + '</div>';
    });
    html += '</div></div>';
    document.getElementById('tt-wrap').innerHTML = html;
  }

  function renderWeekBar() {
    var html = '<button type="button" class="chip' + (view.week === null ? ' is-active' : '') +
      '" data-week="all">全部周</button>';
    for (var w = 1; w <= CP.MAX_WEEK; w++) {
      html += '<button type="button" class="chip' + (view.week === w ? ' is-active' : '') +
        '" data-week="' + w + '">' + w + '</button>';
    }
    document.getElementById('week-bar').innerHTML = html;
  }

  function renderStats() {
    var sel = CP.store.selCourses();
    var wish = CP.store.wishCourses();
    var credit = sel.reduce(function (s, c) { return s + c.credit; }, 0);
    var wishCredit = wish.reduce(function (s, c) { return s + c.credit; }, 0);

    var byCat = new Map();
    sel.forEach(function (c) {
      var e = byCat.get(c.cat) || { n: 0, credit: 0 };
      e.n++; e.credit += c.credit;
      byCat.set(c.cat, e);
    });
    var cats = Array.from(byCat.entries()).sort(function (a, b) { return b[1].credit - a[1].credit; });
    var bar = cats.map(function (kv) {
      var color = CP.catColor(kv[0]);
      var pct = credit ? (kv[1].credit / credit * 100) : 0;
      return '<span class="bar-seg" style="--c:' + color + ';width:' + pct.toFixed(2) + '%" title="' +
        CP.escapeHtml(kv[0] + ' ' + kv[1].n + ' 门 ' + kv[1].credit + ' 学分') + '"></span>';
    }).join('');
    var legend = cats.map(function (kv) {
      return '<span class="legend-item"><i style="--c:' + CP.catColor(kv[0]) + '"></i>' +
        CP.escapeHtml(kv[0]) + ' ' + kv[1].credit + ' 学分</span>';
    }).join('');

    var conflicts = sel.filter(function (c) { return CP.store.conflictsWithSel(c.id).length; });

    document.getElementById('stats').innerHTML =
      '<div class="stat"><span class="stat-num">' + sel.length + '</span><span class="stat-label">已选课程</span></div>' +
      '<div class="stat"><span class="stat-num">' + credit + '</span><span class="stat-label">总学分</span></div>' +
      '<div class="stat"><span class="stat-num">' + wish.length + '</span><span class="stat-label">备选（' + wishCredit + ' 学分）</span></div>' +
      '<div class="stat' + (conflicts.length ? ' is-danger' : '') + '"><span class="stat-num">' + conflicts.length +
      '</span><span class="stat-label">时间冲突</span></div>' +
      '<div class="stat is-wide"><div class="bar">' + (bar || '<span class="bar-empty"></span>') + '</div>' +
      '<div class="legend">' + (legend || '<span class="legend-item is-muted">选课后这里会显示学分构成</span>') + '</div></div>';
  }

  function courseRowHtml(c, mode) {
    var color = CP.catColor(c.cat);
    var conf = CP.store.conflictsWithSel(c.id);
    var wishConf = CP.store.conflictsInWish(c.id);
    var warn = '';
    if (conf.length) {
      warn += '<div class="conflict"><span class="conflict-tag">与已选冲突</span>《' +
        CP.escapeHtml(conf[0].other.name) + '》<span class="conflict-when">' +
        CP.conflictText(conf[0].conf) + '</span>' + (conf.length > 1 ? '<span class="conflict-more">等 ' + conf.length + ' 门</span>' : '') + '</div>';
    }
    if (mode === 'wish' && wishConf.length) {
      warn += '<div class="conflict is-soft"><span class="conflict-tag">备选之间冲突</span>《' +
        CP.escapeHtml(wishConf[0].other.name) + '》<span class="conflict-when">' +
        CP.conflictText(wishConf[0].conf) + '</span></div>';
    }
    var actions = mode === 'wish'
      ? '<button type="button" class="btn is-primary" data-act="to-sel" data-id="' + c.id + '">转入课表</button>' +
        '<button type="button" class="btn is-ghost" data-act="wish" data-id="' + c.id + '">移除</button>'
      : '<button type="button" class="btn is-ghost" data-act="sel" data-id="' + c.id + '">退课</button>';
    return '<div class="row" data-id="' + c.id + '">' +
      '<div class="row-main">' +
        '<div class="row-title"><button type="button" class="link" data-act="detail" data-id="' + c.id + '">' +
          CP.escapeHtml(c.name) + '</button>' +
          '<span class="tag" style="--c:' + color + '">' + CP.escapeHtml(c.cat) + '</span></div>' +
        '<div class="row-meta">' + CP.escapeHtml(c.no) + ' · ' + CP.escapeHtml(c.cls) + ' 班 · ' +
          CP.escapeHtml(c.dept) + ' · ' + c.credit + ' 学分' +
          (c.teacher ? ' · ' + CP.escapeHtml(c.teacher) : '') + '</div>' +
        '<div class="row-time' + (c.segs.length ? '' : ' is-tbd') + '">' +
          CP.escapeHtml(CP.timeText(c)) + ' · ' + CP.weekText(c) + '</div>' + warn +
      '</div>' +
      '<div class="row-actions">' + actions + '</div>' +
    '</div>';
  }

  function renderLists() {
    var sel = CP.store.selCourses();
    var wish = CP.store.wishCourses();
    var tbd = sel.filter(function (c) { return !c.segs.length; });

    document.getElementById('sel-list').innerHTML = sel.length
      ? sel.map(function (c) { return courseRowHtml(c, 'sel'); }).join('')
      : '<p class="empty-hint">课表还是空的。到「选课浏览」里搜课，点「加入课表」。</p>';
    document.getElementById('sel-count').textContent = sel.length + ' 门';

    document.getElementById('tbd-box').innerHTML = tbd.length
      ? '<div class="notice"><b>时间待定</b>：' +
        tbd.map(function (c) { return CP.escapeHtml(c.name); }).join('、') +
        '。这类课不参与冲突判定，上课时间看备注或等院系通知。</div>'
      : '';

    document.getElementById('wish-list').innerHTML = wish.length
      ? wish.map(function (c) { return courseRowHtml(c, 'wish'); }).join('')
      : '<p class="empty-hint">备选清单是空的。拿不准的课先放进备选，不占课表位置，想好了再一键转入。</p>';
    document.getElementById('wish-count').textContent = wish.length + ' 门';
  }

  function renderAll() {
    renderWeekBar();
    renderGrid();
    renderStats();
    renderLists();
  }

  /* ---------- 导出图片 ---------- */
  function wrapText(ctx, text, maxWidth, maxLines) {
    var lines = [], line = '';
    for (var i = 0; i < text.length; i++) {
      var ch = text[i];
      if (ctx.measureText(line + ch).width > maxWidth && line) {
        lines.push(line);
        if (lines.length === maxLines) {
          var last = lines[maxLines - 1];
          while (last.length > 1 && ctx.measureText(last + '…').width > maxWidth) last = last.slice(0, -1);
          lines[maxLines - 1] = last + '…';
          return lines;
        }
        line = ch;
      } else {
        line += ch;
      }
    }
    if (line) lines.push(line);
    return lines;
  }

  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function drawSchedule(model) {
    var scale = 2;
    var W = 1500, pad = 36, leftW = 104, headH = 44, rowH = 60;
    var colW = (W - pad * 2 - leftW) / 7;
    var top = pad + 62;
    var H = top + headH + model.rows * rowH + pad + 34;

    var canvas = document.createElement('canvas');
    canvas.width = W * scale;
    canvas.height = H * scale;
    var ctx = canvas.getContext('2d');
    ctx.scale(scale, scale);
    var FONT = '-apple-system, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif';

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, W, H);

    var sel = CP.store.selCourses();
    var credit = sel.reduce(function (s, c) { return s + c.credit; }, 0);
    ctx.fillStyle = '#1c2024';
    ctx.font = '600 26px ' + FONT;
    ctx.textBaseline = 'top';
    ctx.fillText('我的课表 · ' + CP.DATA.meta.semester, pad, pad);
    ctx.fillStyle = '#5b6470';
    ctx.font = '400 15px ' + FONT;
    ctx.fillText((model.week === null ? '全部周总览' : '第 ' + model.week + ' 周') +
      ' · 共 ' + sel.length + ' 门 ' + credit + ' 学分', pad, pad + 38);

    var gridTop = top + headH;
    ctx.fillStyle = '#f6f7f9';
    ctx.fillRect(pad, top, W - pad * 2, headH);
    ctx.fillStyle = '#1c2024';
    ctx.font = '600 15px ' + FONT;
    ctx.textAlign = 'center';
    CP.WEEKDAYS.forEach(function (name, i) {
      ctx.fillText(name, pad + leftW + colW * (i + 0.5), top + 14);
    });
    ctx.textAlign = 'left';

    for (var p = 1; p <= model.rows; p++) {
      var y = gridTop + (p - 1) * rowH;
      ctx.strokeStyle = '#e3e6ea';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(pad, y);
      ctx.lineTo(W - pad, y);
      ctx.stroke();
      ctx.fillStyle = '#1c2024';
      ctx.font = '600 14px ' + FONT;
      ctx.fillText('第 ' + p + ' 节', pad + 4, y + 12);
      if (CP.PERIOD_TIME[p]) {
        ctx.fillStyle = '#8a93a0';
        ctx.font = '400 12px ' + FONT;
        ctx.fillText(CP.PERIOD_TIME[p], pad + 4, y + 32);
      }
    }
    ctx.strokeStyle = '#e3e6ea';
    ctx.beginPath();
    ctx.moveTo(pad, gridTop + model.rows * rowH);
    ctx.lineTo(W - pad, gridTop + model.rows * rowH);
    ctx.stroke();

    model.days.forEach(function (day, di) {
      var x0 = pad + leftW + colW * di;
      day.blocks.forEach(function (b) {
        var c = b.course;
        var color = b.conflicts.length ? '#d92d20' : CP.catColor(c.cat);
        var bw = colW / b.ncols;
        var x = x0 + b.col * bw + 3;
        var y = gridTop + (b.p1 - 1) * rowH + 3;
        var w = bw - 6;
        var h = (b.p2 - b.p1 + 1) * rowH - 6;

        ctx.fillStyle = CP.tint(color, 0.86);
        roundRect(ctx, x, y, w, h, 8);
        ctx.fill();
        ctx.fillStyle = color;
        roundRect(ctx, x, y, 4, h, 2);
        ctx.fill();
        if (b.conflicts.length) {
          ctx.strokeStyle = '#d92d20';
          ctx.lineWidth = 1.5;
          roundRect(ctx, x + 0.75, y + 0.75, w - 1.5, h - 1.5, 8);
          ctx.stroke();
        }

        ctx.fillStyle = '#1c2024';
        ctx.font = '600 13px ' + FONT;
        var maxLines = Math.max(1, Math.floor((h - 10) / 17));
        var nameLines = wrapText(ctx, c.name, w - 16, Math.min(maxLines, 3));
        nameLines.forEach(function (line, i) { ctx.fillText(line, x + 11, y + 8 + i * 17); });
        var used = nameLines.length * 17;
        if (h - used > 34) {
          ctx.fillStyle = '#5b6470';
          ctx.font = '400 11.5px ' + FONT;
          var subLines = wrapText(ctx, blockSubtitle(b, model.week), w - 16, 2);
          subLines.forEach(function (line, i) { ctx.fillText(line, x + 11, y + 10 + used + i * 15); });
        }
      });
    });

    ctx.fillStyle = '#8a93a0';
    ctx.font = '400 12px ' + FONT;
    ctx.fillText('由北大选课模拟生成 · ' + new Date().toLocaleDateString('zh-CN'), pad, H - pad - 10);
    return canvas;
  }

  function exportPng() {
    if (!CP.store.selIds().length) {
      CP.toast('课表还是空的，先加几门课再导出', 'warn');
      return;
    }
    var model = lastModel || buildModel(CP.store.selIds(), view.week);
    var canvas = drawSchedule(model);
    canvas.toBlob(function (blob) {
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url;
      a.download = '我的课表-' + CP.DATA.meta.semester + (view.week === null ? '' : '-第' + view.week + '周') + '.png';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
      CP.toast('图片已导出');
    }, 'image/png');
  }

  function printSchedule() {
    if (!CP.store.selIds().length) {
      CP.toast('课表还是空的，先加几门课再打印', 'warn');
      return;
    }
    CP.showTab('schedule');
    setTimeout(function () { global.print(); }, 80);
  }

  function copyShareLink() {
    var url = CP.store.shareUrl();
    var done = function () {
      CP.toast('分享链接已复制，' + CP.store.selIds().length + ' 门已选 + ' +
        CP.store.wishIds().length + ' 门备选');
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(url).then(done, fallback);
    } else {
      fallback();
    }
    function fallback() {
      var ta = document.createElement('textarea');
      ta.value = url;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try { document.execCommand('copy'); done(); } catch (e) { CP.toast('复制失败，请手动复制地址栏链接', 'warn'); }
      ta.remove();
    }
  }

  function init() {
    document.getElementById('week-bar').addEventListener('click', function (e) {
      var b = e.target.closest('button[data-week]');
      if (!b) return;
      view.week = b.dataset.week === 'all' ? null : parseInt(b.dataset.week, 10);
      renderWeekBar();
      renderGrid();
    });
    document.getElementById('tt-wrap').addEventListener('click', function (e) {
      var b = e.target.closest('.tt-block');
      if (b) CP.openDetail(parseInt(b.dataset.id, 10));
    });
    document.getElementById('btn-export').addEventListener('click', exportPng);
    document.getElementById('btn-print').addEventListener('click', printSchedule);
    document.getElementById('btn-share').addEventListener('click', copyShareLink);
    document.getElementById('btn-clear').addEventListener('click', function () {
      if (!CP.store.selIds().length) return;
      if (global.confirm('确定清空已选课表？备选清单不受影响。')) {
        CP.store.clearSel();
        CP.toast('课表已清空');
      }
    });

    ['sel-list', 'wish-list'].forEach(function (id) {
      document.getElementById(id).addEventListener('click', function (e) {
        var b = e.target.closest('button[data-act]');
        if (!b) return;
        var cid = parseInt(b.dataset.id, 10);
        if (b.dataset.act === 'detail') CP.openDetail(cid);
        else if (b.dataset.act === 'sel') CP.actions.toggleSel(cid);
        else if (b.dataset.act === 'wish') CP.actions.toggleWish(cid);
        else if (b.dataset.act === 'to-sel') CP.actions.moveWishToSel(cid);
      });
    });

    CP.store.on(renderAll);
    renderAll();
  }

  CP.schedule = { init: init, refresh: renderAll, buildModel: buildModel, drawCanvas: drawSchedule };
})(window);
