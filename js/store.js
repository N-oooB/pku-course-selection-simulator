/* 选课状态：已选课表 + 备选清单，存 localStorage，变化时通知界面刷新。
   同时维护「某门课与已选课表是否冲突」的缓存，供列表筛选和课表标红使用。 */
(function (global) {
  'use strict';

  var CP = global.CP;
  var KEY = 'course-planner:v1';

  var sel = new Set();
  var wish = new Set();
  var listeners = [];
  var version = 0;

  /* selConf: 任意课程 id -> 与已选课表冲突的 [{other, conf}]（遍历全部课程，含已选自身以外的组合）
     wishConf: 备选课程 id -> 与其他备选课程冲突的 [{other, conf}] */
  var selConf = new Map();
  var wishConf = new Map();

  function load() {
    try {
      var raw = global.localStorage.getItem(KEY);
      if (!raw) return;
      var obj = JSON.parse(raw);
      (obj.sel || []).forEach(function (id) { if (CP.courses[id]) sel.add(id); });
      (obj.wish || []).forEach(function (id) { if (CP.courses[id]) wish.add(id); });
    } catch (e) {
      /* 存储被禁用或数据损坏时按空课表启动，不影响使用 */
    }
  }

  function save() {
    try {
      global.localStorage.setItem(KEY, JSON.stringify({
        sel: Array.from(sel), wish: Array.from(wish)
      }));
    } catch (e) { /* 隐私模式等场景下写不进去，忽略 */ }
  }

  function recomputeConflicts() {
    selConf = new Map();
    var selList = Array.from(sel).map(function (id) { return CP.courses[id]; });
    CP.courses.forEach(function (c) {
      for (var i = 0; i < selList.length; i++) {
        var other = selList[i];
        if (other.id === c.id) continue;
        var conf = CP.conflict(c, other);
        if (!conf) continue;
        if (!selConf.has(c.id)) selConf.set(c.id, []);
        selConf.get(c.id).push({ other: other, conf: conf });
      }
    });

    wishConf = new Map();
    var wishList = Array.from(wish).map(function (id) { return CP.courses[id]; });
    for (var i = 0; i < wishList.length; i++) {
      for (var j = i + 1; j < wishList.length; j++) {
        var conf2 = CP.conflict(wishList[i], wishList[j]);
        if (!conf2) continue;
        if (!wishConf.has(wishList[i].id)) wishConf.set(wishList[i].id, []);
        if (!wishConf.has(wishList[j].id)) wishConf.set(wishList[j].id, []);
        wishConf.get(wishList[i].id).push({ other: wishList[j], conf: conf2 });
        wishConf.get(wishList[j].id).push({ other: wishList[i], conf: conf2 });
      }
    }
  }

  function emit() {
    version++;
    save();
    recomputeConflicts();
    listeners.forEach(function (fn) { fn(); });
  }

  CP.store = {
    on: function (fn) { listeners.push(fn); },
    version: function () { return version; },

    isSel: function (id) { return sel.has(id); },
    isWish: function (id) { return wish.has(id); },
    selIds: function () { return Array.from(sel).sort(function (a, b) { return a - b; }); },
    wishIds: function () { return Array.from(wish).sort(function (a, b) { return a - b; }); },
    selCourses: function () { return CP.store.selIds().map(function (id) { return CP.courses[id]; }); },
    wishCourses: function () { return CP.store.wishIds().map(function (id) { return CP.courses[id]; }); },

    /* 加退课表。加的时候不拦冲突，只把冲突结果返回给界面去提示 */
    toggleSel: function (id) {
      var added = !sel.has(id);
      if (added) { sel.add(id); wish.delete(id); } else { sel.delete(id); }
      emit();
      return added;
    },
    toggleWish: function (id) {
      var added = !wish.has(id);
      if (added) { wish.add(id); sel.delete(id); } else { wish.delete(id); }
      emit();
      return added;
    },
    clearSel: function () { sel.clear(); emit(); },
    clearWish: function () { wish.clear(); emit(); },
    replaceAll: function (newSel, newWish) {
      sel = new Set(newSel);
      wish = new Set(newWish);
      emit();
    },

    conflictsWithSel: function (id) { return selConf.get(id) || []; },
    conflictsInWish: function (id) { return wishConf.get(id) || []; },

    credits: function (ids) {
      return ids.reduce(function (sum, id) { return sum + CP.courses[id].credit; }, 0);
    },
    shareUrl: function () {
      var base = global.location.href.split('#')[0];
      return base + CP.encodeShare(sel, wish);
    },

    init: function () { load(); recomputeConflicts(); }
  };
})(window);
