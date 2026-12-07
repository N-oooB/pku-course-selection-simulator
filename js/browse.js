/* 选课浏览：搜索 + 多维筛选 + 结果列表（分页）。
   筛选条件互相独立计数：院系、类别旁边的数字是「其他条件都满足时」还剩多少门，
   所以勾选之前就能看出筛下去还剩什么。 */
(function (global) {
  'use strict';

  var CP = global.CP;
  var courses = CP.courses;

  var state = {
    terms: [],
    depts: new Set(),
    cats: new Set(),
    conflict: 'all',   // all | free | conflict
    credits: new Set(),
    days: new Set(),
    status: 'all',     // all | none | sel | wish
    sort: 'default',
    page: 1,
    pageSize: 40
  };

  var CREDIT_BUCKETS = (function () {
    var vals = Array.from(new Set(courses.map(function (c) { return c.credit; })))
      .filter(function (v) { return v < 4; })
      .sort(function (a, b) { return a - b; });
    var out = vals.map(function (v) { return { key: String(v), label: String(v), test: function (x) { return x === v; } }; });
    out.push({ key: '4+', label: '4 及以上', test: function (x) { return x >= 4; } });
    return out;
  })();

  function creditBucketOf(credit) {
    for (var i = 0; i < CREDIT_BUCKETS.length; i++) {
      if (CREDIT_BUCKETS[i].key !== '4+' && CREDIT_BUCKETS[i].test(credit)) return CREDIT_BUCKETS[i].key;
    }
    return '4+';
  }

  function courseDays(c) {
    var set = new Set();
    c.segs.forEach(function (s) { set.add(s[0]); });
    return set;
  }

  /* except：算分面计数时忽略的那一维 */
  function matches(c, except) {
    if (except !== 'q' && state.terms.length) {
      for (var i = 0; i < state.terms.length; i++) {
        if (c._search.indexOf(state.terms[i]) < 0) return false;
      }
    }
    if (except !== 'depts' && state.depts.size && !state.depts.has(c.dept)) return false;
    if (except !== 'cats' && state.cats.size && !state.cats.has(c.cat)) return false;
    if (except !== 'conflict' && state.conflict !== 'all') {
      var has = CP.store.conflictsWithSel(c.id).length > 0;
      if (state.conflict === 'free' && has) return false;
      if (state.conflict === 'conflict' && !has) return false;
    }
    if (except !== 'credits' && state.credits.size && !state.credits.has(creditBucketOf(c.credit))) return false;
    if (except !== 'days' && state.days.size) {
      var ds = courseDays(c), hit = false;
      state.days.forEach(function (d) { if (ds.has(d)) hit = true; });
      if (!hit) return false;
    }
    if (except !== 'status' && state.status !== 'all') {
      var isSel = CP.store.isSel(c.id), isWish = CP.store.isWish(c.id);
      if (state.status === 'sel' && !isSel) return false;
      if (state.status === 'wish' && !isWish) return false;
      if (state.status === 'none' && (isSel || isWish)) return false;
    }
    return true;
  }

  function compare(a, b) {
    switch (state.sort) {
      case 'credit-desc': return b.credit - a.credit || a.id - b.id;
      case 'credit-asc': return a.credit - b.credit || a.id - b.id;
      case 'name': return a.name.localeCompare(b.name, 'zh-CN') || a.id - b.id;
      case 'no': return a.no.localeCompare(b.no) || a.id - b.id;
      default: return a.id - b.id;
    }
  }

  /* ---------- 渲染：筛选控件 ---------- */
  function chipHtml(label, key, active, count) {
    return '<button type="button" class="chip' + (active ? ' is-active' : '') + '" data-key="' + key + '">' +
      '<span>' + label + '</span>' +
      (count === undefined ? '' : '<i>' + count + '</i>') +
      '</button>';
  }

  function renderCatChips() {
    var counts = new Map();
    courses.forEach(function (c) {
      if (matches(c, 'cats')) counts.set(c.cat, (counts.get(c.cat) || 0) + 1);
    });
    var html = CP.DATA.cats.map(function (cat) {
      return chipHtml(CP.escapeHtml(cat), cat, state.cats.has(cat), counts.get(cat) || 0);
    }).join('');
    document.getElementById('cat-chips').innerHTML = html;
  }

  function renderDeptDropdown() {
    var counts = new Map();
    courses.forEach(function (c) {
      if (matches(c, 'depts')) counts.set(c.dept, (counts.get(c.dept) || 0) + 1);
    });
    var box = document.getElementById('dept-list');
    var filter = (document.getElementById('dept-search').value || '').trim().toLowerCase();
    var html = '';
    CP.DATA.depts.forEach(function (dept) {
      if (filter && dept.toLowerCase().indexOf(filter) < 0) return;
      var n = counts.get(dept) || 0;
      html += '<label class="opt' + (n ? '' : ' is-zero') + '">' +
        '<input type="checkbox" value="' + CP.escapeHtml(dept) + '"' +
        (state.depts.has(dept) ? ' checked' : '') + '>' +
        '<span class="opt-name">' + CP.escapeHtml(dept) + '</span>' +
        '<span class="opt-num">' + n + '</span></label>';
    });
    box.innerHTML = html || '<p class="empty-hint">没有匹配的院系</p>';
    var btn = document.getElementById('dept-btn');
    btn.querySelector('.dd-value').textContent = state.depts.size
      ? '已选 ' + state.depts.size + ' 个院系' : '全部院系';
    btn.classList.toggle('is-active', state.depts.size > 0);
  }

  function renderSimpleChips() {
    var creditHtml = CREDIT_BUCKETS.map(function (b) {
      return chipHtml(b.label, b.key, state.credits.has(b.key));
    }).join('');
    document.getElementById('credit-chips').innerHTML = creditHtml;

    var dayHtml = CP.WEEKDAYS.map(function (name, i) {
      return chipHtml(name.replace('周', ''), String(i + 1), state.days.has(i + 1));
    }).join('');
    document.getElementById('day-chips').innerHTML = dayHtml;

    var statuses = [['all', '全部'], ['none', '未选'], ['sel', '已选'], ['wish', '备选']];
    document.getElementById('status-chips').innerHTML = statuses.map(function (s) {
      return chipHtml(s[1], s[0], state.status === s[0]);
    }).join('');

    document.querySelectorAll('#conflict-seg button').forEach(function (b) {
      b.classList.toggle('is-active', b.dataset.key === state.conflict);
    });
  }

  /* ---------- 渲染：课程卡片 ---------- */
  function conflictHtml(c) {
    var out = '';
    var selConf = CP.store.conflictsWithSel(c.id);
    if (selConf.length) {
      var first = selConf[0];
      out += '<div class="conflict">' +
        '<span class="conflict-tag">与已选冲突</span>' +
        '《' + CP.highlight(first.other.name, state.terms) + '》' +
        '<span class="conflict-when">' + CP.conflictText(first.conf) + '</span>' +
        (selConf.length > 1 ? '<span class="conflict-more">等 ' + selConf.length + ' 门</span>' : '') +
        '</div>';
    }
    var wishConf = CP.store.conflictsInWish(c.id);
    if (wishConf.length && !CP.store.isSel(c.id)) {
      out += '<div class="conflict is-soft">' +
        '<span class="conflict-tag">备选之间冲突</span>' +
        '《' + CP.escapeHtml(wishConf[0].other.name) + '》' +
        '<span class="conflict-when">' + CP.conflictText(wishConf[0].conf) + '</span>' +
        '</div>';
    }
    return out;
  }

  function cardHtml(c) {
    var color = CP.catColor(c.cat);
    var isSel = CP.store.isSel(c.id), isWish = CP.store.isWish(c.id);
    var t = state.terms;
    var remark = c.remark
      ? '<p class="card-remark">' + CP.highlight(c.remark, t) + '</p>'
      : '';
    return '<article class="card' + (isSel ? ' is-sel' : '') + (isWish ? ' is-wish' : '') + '" data-id="' + c.id + '">' +
      '<div class="card-body">' +
        '<div class="card-head">' +
          '<h3 class="card-title"><button type="button" class="link" data-act="detail">' +
            CP.highlight(c.name, t) + '</button></h3>' +
          '<span class="tag" style="--c:' + color + '">' + CP.highlight(c.cat, t) + '</span>' +
          (isSel ? '<span class="tag is-sel">已选</span>' : '') +
          (isWish ? '<span class="tag is-wish">备选</span>' : '') +
        '</div>' +
        '<div class="card-meta">' +
          '<span>' + CP.highlight(c.no, t) + ' · ' + CP.escapeHtml(c.cls) + ' 班</span>' +
          '<span>' + CP.highlight(c.dept, t) + '</span>' +
          '<span>' + c.credit + ' 学分</span>' +
          (c.teacher ? '<span>' + CP.highlight(c.teacher, t) + '</span>' : '') +
        '</div>' +
        '<div class="card-time' + (c.segs.length ? '' : ' is-tbd') + '">' +
          CP.highlight(CP.timeText(c), t) +
          '<span class="card-week">' + CP.weekText(c) + '</span>' +
        '</div>' +
        remark + conflictHtml(c) +
      '</div>' +
      '<div class="card-actions">' +
        '<button type="button" class="btn' + (isSel ? ' is-on' : ' is-primary') + '" data-act="sel">' +
          (isSel ? '已在课表' : '加入课表') + '</button>' +
        '<button type="button" class="btn' + (isWish ? ' is-on' : '') + '" data-act="wish">' +
          (isWish ? '已在备选' : '加入备选') + '</button>' +
        '<button type="button" class="btn is-ghost" data-act="detail">详情</button>' +
      '</div>' +
    '</article>';
  }

  function pagerHtml(total, pages) {
    if (pages <= 1) return '';
    var p = state.page;
    var nums = [];
    var push = function (n) { nums.push(n); };
    push(1);
    for (var i = p - 2; i <= p + 2; i++) if (i > 1 && i < pages) push(i);
    if (pages > 1) push(pages);
    nums = nums.filter(function (n, idx) { return idx === 0 || n !== nums[idx - 1]; });
    var html = '<button type="button" class="btn is-ghost" data-page="' + (p - 1) + '"' + (p === 1 ? ' disabled' : '') + '>上一页</button>';
    var prev = 0;
    nums.forEach(function (n) {
      if (prev && n - prev > 1) html += '<span class="pager-gap">…</span>';
      html += '<button type="button" class="btn is-page' + (n === p ? ' is-on' : '') + '" data-page="' + n + '">' + n + '</button>';
      prev = n;
    });
    html += '<button type="button" class="btn is-ghost" data-page="' + (p + 1) + '"' + (p === pages ? ' disabled' : '') + '>下一页</button>';
    return html;
  }

  function renderList() {
    var result = courses.filter(function (c) { return matches(c, null); });
    result.sort(compare);
    var total = result.length;
    var pages = Math.max(1, Math.ceil(total / state.pageSize));
    if (state.page > pages) state.page = pages;
    var start = (state.page - 1) * state.pageSize;
    var slice = result.slice(start, start + state.pageSize);

    document.getElementById('result-count').innerHTML = total
      ? '共 <b>' + total + '</b> 门课' + (total > state.pageSize
        ? '，当前第 ' + (start + 1) + '–' + (start + slice.length) + ' 门' : '')
      : '没有符合条件的课程';
    document.getElementById('list').innerHTML = slice.length
      ? slice.map(cardHtml).join('')
      : '<div class="empty"><p>没有符合条件的课程</p>' +
        '<button type="button" class="btn" data-act="reset">清空筛选条件</button></div>';
    document.getElementById('pager').innerHTML = pagerHtml(total, pages);
  }

  function renderAll() {
    renderCatChips();
    renderDeptDropdown();
    renderSimpleChips();
    renderList();
  }

  function resetFilters() {
    state.terms = [];
    state.depts = new Set();
    state.cats = new Set();
    state.conflict = 'all';
    state.credits = new Set();
    state.days = new Set();
    state.status = 'all';
    state.sort = 'default';
    state.page = 1;
    document.getElementById('q').value = '';
    document.getElementById('sort').value = 'default';
    renderAll();
  }

  function toggleSet(set, key) {
    if (set.has(key)) set.delete(key); else set.add(key);
    state.page = 1;
  }

  function init() {
    var q = document.getElementById('q');
    var timer = null;
    q.addEventListener('input', function () {
      clearTimeout(timer);
      timer = setTimeout(function () {
        state.terms = q.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
        state.page = 1;
        renderAll();
      }, 120);
    });

    document.getElementById('cat-chips').addEventListener('click', function (e) {
      var b = e.target.closest('button.chip');
      if (!b) return;
      toggleSet(state.cats, b.dataset.key);
      renderAll();
    });
    document.getElementById('credit-chips').addEventListener('click', function (e) {
      var b = e.target.closest('button.chip');
      if (!b) return;
      toggleSet(state.credits, b.dataset.key);
      renderAll();
    });
    document.getElementById('day-chips').addEventListener('click', function (e) {
      var b = e.target.closest('button.chip');
      if (!b) return;
      toggleSet(state.days, parseInt(b.dataset.key, 10));
      renderAll();
    });
    document.getElementById('status-chips').addEventListener('click', function (e) {
      var b = e.target.closest('button.chip');
      if (!b) return;
      state.status = b.dataset.key;
      state.page = 1;
      renderAll();
    });
    document.getElementById('conflict-seg').addEventListener('click', function (e) {
      var b = e.target.closest('button');
      if (!b) return;
      state.conflict = b.dataset.key;
      state.page = 1;
      renderAll();
    });
    document.getElementById('sort').addEventListener('change', function (e) {
      state.sort = e.target.value;
      state.page = 1;
      renderList();
    });
    document.getElementById('reset').addEventListener('click', resetFilters);

    /* 院系下拉 */
    var dd = document.getElementById('dept-dd');
    var ddBtn = document.getElementById('dept-btn');
    /* 侧栏是带滚动的容器，下拉面板会被它裁掉；窗口矮的时候按剩余高度收窄列表，保证院系都能滚到 */
    function fitDeptList() {
      if (!dd.classList.contains('is-open')) return;
      var filters = document.querySelector('.filters');
      var panel = dd.querySelector('.dd-panel');
      var list = document.getElementById('dept-list');
      var pr = panel.getBoundingClientRect();
      var bottom = Math.min(filters.getBoundingClientRect().bottom, global.innerHeight);
      var chrome = pr.height - list.getBoundingClientRect().height;
      list.style.maxHeight = Math.max(120, Math.min(260, bottom - pr.top - chrome - 12)) + 'px';
    }
    ddBtn.addEventListener('click', function (e) {
      e.stopPropagation();
      var open = dd.classList.toggle('is-open');
      if (open) {
        document.getElementById('dept-search').focus();
        fitDeptList();
      }
    });
    global.addEventListener('resize', fitDeptList);
    dd.querySelector('.dd-panel').addEventListener('click', function (e) { e.stopPropagation(); });
    document.addEventListener('click', function () { dd.classList.remove('is-open'); });
    document.getElementById('dept-search').addEventListener('input', renderDeptDropdown);
    document.getElementById('dept-list').addEventListener('change', function (e) {
      var cb = e.target;
      if (cb.type !== 'checkbox') return;
      if (cb.checked) state.depts.add(cb.value); else state.depts.delete(cb.value);
      state.page = 1;
      renderAll();
    });
    dd.querySelector('[data-act="all"]').addEventListener('click', function () {
      CP.DATA.depts.forEach(function (d) { state.depts.add(d); });
      state.page = 1;
      renderAll();
    });
    dd.querySelector('[data-act="none"]').addEventListener('click', function () {
      state.depts.clear();
      state.page = 1;
      renderAll();
    });

    /* 列表与分页的事件委托 */
    document.getElementById('list').addEventListener('click', function (e) {
      var btn = e.target.closest('button[data-act]');
      if (!btn) return;
      if (btn.dataset.act === 'reset') { resetFilters(); return; }
      var id = parseInt(btn.closest('.card').dataset.id, 10);
      if (btn.dataset.act === 'detail') CP.openDetail(id);
      else if (btn.dataset.act === 'sel') CP.actions.toggleSel(id);
      else if (btn.dataset.act === 'wish') CP.actions.toggleWish(id);
    });
    document.getElementById('pager').addEventListener('click', function (e) {
      var b = e.target.closest('button[data-page]');
      if (!b || b.disabled) return;
      state.page = parseInt(b.dataset.page, 10);
      renderList();
      document.getElementById('view-browse').scrollIntoView({ behavior: 'smooth', block: 'start' });
    });

    CP.store.on(function () {
      /* 选课变化只影响冲突提示和「已选/备选」状态，重画当前页即可 */
      renderAll();
    });

    renderAll();
  }

  CP.browse = { init: init, refresh: renderAll };
})(window);
