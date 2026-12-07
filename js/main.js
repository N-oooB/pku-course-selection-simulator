/* 入口：标签页切换、课程详情弹窗、提示条、加退课动作、主题、分享链接导入。 */
(function (global) {
  'use strict';

  var CP = global.CP;
  var THEME_KEY = 'course-planner:theme';
  var detailId = null;
  var lastFocus = null;

  /* ---------- 提示条 ---------- */
  var toastTimer = null;
  CP.toast = function (msg, kind) {
    var el = document.getElementById('toast');
    el.textContent = msg;
    el.className = 'toast is-shown' + (kind ? ' is-' + kind : '');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.className = 'toast'; }, 3200);
  };

  /* ---------- 标签页 ---------- */
  CP.showTab = function (name) {
    document.querySelectorAll('.tab').forEach(function (t) {
      var on = t.dataset.tab === name;
      t.classList.toggle('is-active', on);
      t.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    document.querySelectorAll('.view').forEach(function (v) {
      v.classList.toggle('is-active', v.id === 'view-' + name);
    });
    if (name === 'schedule') CP.schedule.refresh();
    else CP.browse.refresh();
  };

  /* ---------- 加退课 ---------- */
  CP.actions = {
    toggleSel: function (id) {
      var c = CP.courses[id];
      if (CP.store.toggleSel(id)) {
        var conf = CP.store.conflictsWithSel(id);
        if (conf.length) {
          CP.toast('已加入课表，但与《' + conf[0].other.name + '》冲突：' + CP.conflictText(conf[0].conf), 'warn');
        } else {
          CP.toast('已加入课表：' + c.name);
        }
      } else {
        CP.toast('已从课表移除：' + c.name);
      }
    },
    toggleWish: function (id) {
      var c = CP.courses[id];
      if (CP.store.toggleWish(id)) {
        var conf = CP.store.conflictsInWish(id);
        CP.toast(conf.length
          ? '已加入备选，但与备选里的《' + conf[0].other.name + '》冲突'
          : '已加入备选：' + c.name, conf.length ? 'warn' : '');
      } else {
        CP.toast('已从备选移除：' + c.name);
      }
    },
    moveWishToSel: function (id) {
      if (CP.store.isSel(id)) return;
      CP.store.toggleSel(id);
      var conf = CP.store.conflictsWithSel(id);
      CP.toast(conf.length
        ? '已转入课表，但与《' + conf[0].other.name + '》冲突：' + CP.conflictText(conf[0].conf)
        : '已转入课表：' + CP.courses[id].name, conf.length ? 'warn' : '');
    }
  };

  /* ---------- 课程详情 ---------- */
  function detailHtml(c) {
    var color = CP.catColor(c.cat);
    var isSel = CP.store.isSel(c.id), isWish = CP.store.isWish(c.id);
    var conf = CP.store.conflictsWithSel(c.id);
    var wishConf = CP.store.conflictsInWish(c.id);

    var esc = CP.escapeHtml;
    var rows = [
      ['课程号', esc(c.no)],
      ['教学班号', esc(c.cls) + ' 班'],
      ['开课院系', esc(c.dept)],
      ['课程体系', esc(c.cat)],
      ['学分', esc(c.credit)],
      ['起止周', esc(CP.weekText(c)) + '（第 ' + c.w0 + '–' + c.w1 + ' 周）'],
      ['上课时间', esc(CP.timeText(c)) +
        (c.time ? '<span class="raw">原表：' + esc(c.time) + '</span>' : '')],
      ['教师', c.teacher ? esc(c.teacher) : '—'],
      ['备注', c.remark ? esc(c.remark) : '—'],
      ['执行计划编号', c.plan ? esc(c.plan) : '—']
    ];
    var table = rows.map(function (r) {
      return '<div class="kv"><span class="k">' + r[0] + '</span><span class="v">' + r[1] + '</span></div>';
    }).join('');

    var conflictHtml = '';
    if (conf.length) {
      conflictHtml += '<div class="conflict"><span class="conflict-tag">与已选冲突</span>' +
        conf.map(function (e) {
          return '<div>《' + CP.escapeHtml(e.other.name) + '》<span class="conflict-when">' +
            CP.conflictText(e.conf) + '</span></div>';
        }).join('') + '</div>';
    }
    if (wishConf.length && !isSel) {
      conflictHtml += '<div class="conflict is-soft"><span class="conflict-tag">备选之间冲突</span>' +
        wishConf.map(function (e) {
          return '<div>《' + CP.escapeHtml(e.other.name) + '》<span class="conflict-when">' +
            CP.conflictText(e.conf) + '</span></div>';
        }).join('') + '</div>';
    }

    return '<div class="modal-head">' +
        '<div><h2 id="modal-title">' + CP.escapeHtml(c.name) + '</h2>' +
        '<div class="modal-tags"><span class="tag" style="--c:' + color + '">' + CP.escapeHtml(c.cat) + '</span>' +
        (isSel ? '<span class="tag is-sel">已选</span>' : '') +
        (isWish ? '<span class="tag is-wish">备选</span>' : '') + '</div></div>' +
        '<button type="button" class="icon-btn" data-act="close" aria-label="关闭">✕</button>' +
      '</div>' +
      '<div class="modal-body">' + conflictHtml + '<div class="kv-list">' + table + '</div></div>' +
      '<div class="modal-foot">' +
        '<button type="button" class="btn' + (isSel ? ' is-on' : ' is-primary') + '" data-act="sel">' +
          (isSel ? '从课表移除' : '加入课表') + '</button>' +
        '<button type="button" class="btn' + (isWish ? ' is-on' : '') + '" data-act="wish">' +
          (isWish ? '从备选移除' : '加入备选') + '</button>' +
      '</div>';
  }

  function renderDetail() {
    if (detailId === null) return;
    document.getElementById('modal-box').innerHTML = detailHtml(CP.courses[detailId]);
  }

  CP.openDetail = function (id) {
    detailId = id;
    lastFocus = document.activeElement;
    renderDetail();
    var modal = document.getElementById('modal');
    modal.hidden = false;
    document.body.classList.add('is-locked');
    var closeBtn = modal.querySelector('[data-act="close"]');
    if (closeBtn) closeBtn.focus();
  };

  function closeDetail() {
    if (detailId === null) return;
    detailId = null;
    document.getElementById('modal').hidden = true;
    document.body.classList.remove('is-locked');
    if (lastFocus && lastFocus.focus) lastFocus.focus();
  }

  /* ---------- 主题 ---------- */
  function applyTheme(theme) {
    if (theme === 'dark' || theme === 'light') {
      document.documentElement.setAttribute('data-theme', theme);
    } else {
      document.documentElement.removeAttribute('data-theme');
    }
  }

  function currentTheme() {
    var saved = null;
    try { saved = global.localStorage.getItem(THEME_KEY); } catch (e) { /* 忽略 */ }
    if (saved) return saved;
    return global.matchMedia && global.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }

  /* ---------- 顶栏统计 ---------- */
  function renderHeader() {
    var sel = CP.store.selIds();
    var credit = CP.store.credits(sel);
    document.getElementById('head-stat').innerHTML =
      '已选 <b>' + sel.length + '</b> 门 · <b>' + credit + '</b> 学分';
    document.getElementById('tab-badge').textContent = sel.length;
  }

  function init() {
    CP.store.init();

    document.getElementById('semester').textContent =
      CP.DATA.meta.semester + ' · ' + CP.DATA.meta.count + ' 门课';

    /* 分享链接优先：#s=已选&w=备选，导入后清掉 hash，避免之后改动被链接覆盖 */
    var shared = CP.decodeShare(global.location.hash);
    if (shared.has) {
      CP.store.replaceAll(shared.sel, shared.wish);
      try {
        global.history.replaceState(null, '', global.location.pathname + global.location.search);
      } catch (e) { /* file:// 下个别浏览器不允许，忽略 */ }
      CP.toast('已从分享链接导入：' + shared.sel.size + ' 门已选、' + shared.wish.size + ' 门备选');
    }

    applyTheme(currentTheme());

    document.querySelector('.tabs').addEventListener('click', function (e) {
      var t = e.target.closest('.tab');
      if (t) CP.showTab(t.dataset.tab);
    });
    document.getElementById('theme-btn').addEventListener('click', function () {
      var next = currentTheme() === 'dark' ? 'light' : 'dark';
      try { global.localStorage.setItem(THEME_KEY, next); } catch (e) { /* 忽略 */ }
      applyTheme(next);
    });

    var modal = document.getElementById('modal');
    modal.addEventListener('click', function (e) {
      if (e.target === modal) { closeDetail(); return; }
      var b = e.target.closest('button[data-act]');
      if (!b) return;
      var act = b.dataset.act;
      if (act === 'close') closeDetail();
      else if (act === 'sel') CP.actions.toggleSel(detailId);
      else if (act === 'wish') CP.actions.toggleWish(detailId);
    });

    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') { closeDetail(); return; }
      if (e.key === '/' && !/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName)) {
        e.preventDefault();
        CP.showTab('browse');
        document.getElementById('q').focus();
      }
    });

    CP.store.on(function () {
      renderHeader();
      renderDetail();
    });

    CP.browse.init();
    CP.schedule.init();
    renderHeader();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})(window);
