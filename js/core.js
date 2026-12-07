/* 核心工具：数据整理、时间解析、冲突计算、分享链接编解码。
   全局命名空间 CP，后面几个文件都挂在这里。 */
(function (global) {
  'use strict';

  var CP = (global.CP = global.CP || {});
  var DATA = global.COURSE_DATA;
  if (!DATA) {
    document.addEventListener('DOMContentLoaded', function () {
      document.body.innerHTML =
        '<p style="padding:2em;font-family:sans-serif">没有找到 data/courses.js，请先运行 <code>python scripts/build_data.py</code>。</p>';
    });
    return;
  }

  CP.DATA = DATA;
  CP.courses = DATA.courses;
  CP.MAX_WEEK = DATA.meta.maxWeek;
  CP.WEEKDAYS = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];

  /* 北大作息：第 1-12 节的上下课时间；13 节以后课表里只有 3 门课用到，不标时间 */
  CP.PERIOD_TIME = {
    1: '08:00-08:50', 2: '09:00-09:50', 3: '10:10-11:00', 4: '11:10-12:00',
    5: '13:00-13:50', 6: '14:00-14:50', 7: '15:10-16:00', 8: '16:10-17:00',
    9: '17:10-18:00', 10: '18:40-19:30', 11: '19:40-20:30', 12: '20:40-21:30'
  };

  /* 课程体系配色：课表色块、类别标签共用一套，导出图片时也用同一套 */
  CP.CAT_COLORS = {
    '专业必修': '#2563eb', '专业任选': '#0891b2', '专业限选': '#7c3aed',
    '通选课': '#059669', '全校公选课': '#0d9488', '大学英语': '#d97706',
    '体育': '#dc2626', '思想政治': '#db2777', '军事理论': '#65a30d',
    '理科生必修': '#4f46e5', '文科生必修': '#9333ea', '实习实践': '#ea580c',
    '毕业论文/设计': '#64748b'
  };
  CP.FALLBACK_COLORS = ['#0ea5e9', '#f59e0b', '#10b981', '#ef4444', '#8b5cf6', '#14b8a6'];
  CP.catColor = function (cat) {
    if (CP.CAT_COLORS[cat]) return CP.CAT_COLORS[cat];
    var i = DATA.cats.indexOf(cat);
    return CP.FALLBACK_COLORS[(i < 0 ? 0 : i) % CP.FALLBACK_COLORS.length];
  };

  function hexToRgb(hex) {
    var n = parseInt(hex.slice(1), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  /* 与白色按 ratio 混合，ratio 越大越浅；用于色块底色 */
  CP.tint = function (hex, ratio) {
    var c = hexToRgb(hex);
    var f = function (v) { return Math.round(v + (255 - v) * ratio); };
    return 'rgb(' + f(c[0]) + ',' + f(c[1]) + ',' + f(c[2]) + ')';
  };

  /* ---------- 文本工具 ---------- */
  CP.escapeHtml = function (s) {
    return String(s).replace(/[&<>"']/g, function (ch) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
    });
  };
  /* 关键词高亮：terms 为小写关键词数组，原文里不区分大小写地包一层 <mark> */
  CP.highlight = function (text, terms) {
    var safe = CP.escapeHtml(text);
    if (!terms || !terms.length) return safe;
    var pattern = terms
      .filter(function (t) { return t; })
      .map(function (t) { return CP.escapeHtml(t).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); })
      .join('|');
    if (!pattern) return safe;
    return safe.replace(new RegExp('(' + pattern + ')', 'gi'), '<mark>$1</mark>');
  };

  /* ---------- 时间解析与占用表 ---------- */
  /* 一门课在「第 w 周 · 星期 wd · 第 p 节」是否上课，压成 18 位二进制位图（周次 1..18）。
     单双周在这里就折算进位图，所以后面判冲突只需要按位与。 */
  function occupancy(course) {
    if (course._occ) return course._occ;
    var occ = new Map();
    for (var i = 0; i < course.segs.length; i++) {
      var seg = course.segs[i], wd = seg[0], p1 = seg[1], p2 = seg[2], par = seg[3];
      for (var p = p1; p <= p2; p++) {
        var key = wd * 100 + p;
        var mask = occ.get(key) || 0;
        for (var w = course.w0; w <= course.w1; w++) {
          if (par === 1 && w % 2 === 0) continue;
          if (par === 2 && w % 2 === 1) continue;
          mask |= 1 << (w - 1);
        }
        occ.set(key, mask);
      }
    }
    course._occ = occ;
    return occ;
  }
  CP.occupancy = occupancy;

  function maskToWeeks(mask) {
    var out = [];
    for (var w = 1; w <= 31; w++) if (mask & (1 << (w - 1))) out.push(w);
    return out;
  }
  CP.maskToWeeks = maskToWeeks;

  /* 连续周次压成 "1-8" / "3" 这样的短文本 */
  CP.weeksText = function (weeks) {
    if (!weeks.length) return '';
    var parts = [], start = weeks[0], prev = weeks[0];
    for (var i = 1; i <= weeks.length; i++) {
      if (i === weeks.length || weeks[i] !== prev + 1) {
        parts.push(start === prev ? String(start) : start + '-' + prev);
        start = weeks[i];
      }
      if (i < weeks.length) prev = weeks[i];
    }
    return parts.join('、');
  };

  /* 两门课是否冲突。返回 null 或 {slots:[{wd,p,weeks}], weeks:[...]}。
     只有同星期、同节次、且周次位图有交集才算冲突；单双周错开或起止周不重叠都不算。 */
  CP.conflict = function (a, b) {
    var oa = occupancy(a), ob = occupancy(b);
    if (!oa.size || !ob.size) return null;
    var slots = [], all = 0;
    oa.forEach(function (ma, key) {
      var mb = ob.get(key);
      if (mb === undefined) return;
      var m = ma & mb;
      if (!m) return;
      all |= m;
      slots.push({ wd: Math.floor(key / 100), p: key % 100, weeks: maskToWeeks(m) });
    });
    if (!slots.length) return null;
    slots.sort(function (x, y) { return x.wd - y.wd || x.p - y.p; });
    return { slots: slots, weeks: maskToWeeks(all) };
  };

  /* 把冲突详情写成一句人话："第1-8周 周一3-4节、周三5-6节" */
  CP.conflictText = function (conf) {
    var byDay = new Map();
    conf.slots.forEach(function (s) {
      var arr = byDay.get(s.wd) || [];
      arr.push(s.p);
      byDay.set(s.wd, arr);
    });
    var parts = [];
    byDay.forEach(function (ps, wd) {
      ps.sort(function (x, y) { return x - y; });
      var runs = [], start = ps[0], prev = ps[0];
      for (var i = 1; i <= ps.length; i++) {
        if (i === ps.length || ps[i] !== prev + 1) {
          runs.push(start === prev ? String(start) : start + '-' + prev);
          start = ps[i];
        }
        if (i < ps.length) prev = ps[i];
      }
      parts.push(CP.WEEKDAYS[wd - 1] + runs.join(',') + '节');
    });
    return '第' + CP.weeksText(conf.weeks) + '周 ' + parts.join('、');
  };

  /* ---------- 展示文本 ---------- */
  CP.segText = function (seg) {
    return CP.WEEKDAYS[seg[0] - 1] + ' ' + seg[1] + '-' + seg[2] + '节' +
      (seg[3] === 1 ? '(单)' : seg[3] === 2 ? '(双)' : '');
  };
  CP.timeText = function (course) {
    if (!course.segs.length) return '时间待定';
    return course.segs.map(CP.segText).join(' / ');
  };
  CP.weekText = function (course) {
    return course.w0 === course.w1 ? '第' + course.w0 + '周' : course.w0 + '-' + course.w1 + '周';
  };
  CP.isScheduled = function (course) { return course.segs.length > 0; };

  /* 搜索用的小写拼接串，建一次就缓存 */
  CP.courses.forEach(function (c) {
    c._search = [c.no, c.name, c.dept, c.cat, c.teacher, c.remark, c.plan]
      .join(' ').toLowerCase();
  });

  /* ---------- 分享链接 ---------- */
  /* 课程 id 就是数据里的序号，用 36 进制写短一点：#s=1f,2a&w=3 */
  function packIds(set) {
    return Array.from(set).sort(function (a, b) { return a - b; })
      .map(function (id) { return id.toString(36); }).join(',');
  }
  function unpackIds(str) {
    var set = new Set();
    if (!str) return set;
    str.split(',').forEach(function (tok) {
      if (!tok) return;
      var id = parseInt(tok, 36);
      if (!isNaN(id) && id >= 0 && id < CP.courses.length) set.add(id);
    });
    return set;
  }
  CP.encodeShare = function (sel, wish) {
    var parts = [];
    if (sel.size) parts.push('s=' + packIds(sel));
    if (wish.size) parts.push('w=' + packIds(wish));
    return parts.length ? '#' + parts.join('&') : '';
  };
  CP.decodeShare = function (hash) {
    var out = { sel: new Set(), wish: new Set(), has: false };
    String(hash || '').replace(/^#/, '').split('&').forEach(function (kv) {
      var i = kv.indexOf('=');
      if (i < 0) return;
      var k = kv.slice(0, i), v = kv.slice(i + 1);
      if (k === 's') { out.sel = unpackIds(v); out.has = true; }
      if (k === 'w') { out.wish = unpackIds(v); out.has = true; }
    });
    return out;
  };
})(window);
