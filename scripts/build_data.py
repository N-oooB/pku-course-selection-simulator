#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""把教务导出的课表 xlsx 转成前端可直接 <script> 引入的 data/courses.js。

用法（在项目根目录）：
    python scripts/build_data.py [xlsx路径]

输入：data/courses-26-27-2.xlsx，第一个工作表，列依次为
    序号 课程号 课程名 开课院系 课程体系 教学班号 学分 起止周 上课时间 教师 备注 执行计划编号
输出：data/courses.js，内容为 window.COURSE_DATA = {...}；
    courses 里每门课保留原始上课时间字符串 time，同时给出解析后的
    segs = [[星期(1-7), 起始节, 结束节, 单双(0全/1单/2双)], ...]，前端据此算冲突和画课表。

换学期时把新的 xlsx 放进 data/，改下面的 SRC 文件名（或用命令行参数指定）重新跑一遍即可。
"""
import json
import re
import sys
from datetime import date
from pathlib import Path

import openpyxl

ROOT = Path(__file__).resolve().parent.parent
DEFAULT_SRC = "courses-26-27-2.xlsx"
OUT = ROOT / "data" / "courses.js"

WEEKDAY = {"一": 1, "二": 2, "三": 3, "四": 4, "五": 5, "六": 6, "日": 7}
SEG_RE = re.compile(r"^星期([一二三四五六日])\(第(\d+)节-第(\d+)节\)(?:\((单|双)\))?$")
WEEK_RE = re.compile(r"^(\d+)-(\d+)$")


def parse_time(text, where):
    """上课时间 -> [[星期, 起始节, 结束节, 单双], ...]；解析不了直接报错，避免静默丢数据。"""
    segs = []
    if text is None:
        return segs
    for part in str(text).split("；"):
        part = part.strip()
        if not part:
            continue
        m = SEG_RE.match(part)
        if not m:
            raise ValueError(f"{where}: 无法解析上课时间片段 {part!r}")
        wd = WEEKDAY[m.group(1)]
        p1, p2 = int(m.group(2)), int(m.group(3))
        if p2 < p1:
            raise ValueError(f"{where}: 节次区间倒置 {part!r}")
        segs.append([wd, p1, p2, {"单": 1, "双": 2}.get(m.group(4), 0)])
    return segs


def parse_weeks(text, where):
    m = WEEK_RE.match(str(text).strip())
    if not m:
        raise ValueError(f"{where}: 无法解析起止周 {text!r}")
    w0, w1 = int(m.group(1)), int(m.group(2))
    if w1 < w0:
        raise ValueError(f"{where}: 起止周倒置 {text!r}")
    return w0, w1


def num(value):
    """学分可能是 '2'、'1.5' 或数字；统一成 int/float。"""
    f = float(str(value).strip())
    return int(f) if f.is_integer() else f


def text(value):
    return "" if value is None else str(value).strip()


def main():
    src = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "data" / DEFAULT_SRC
    if not src.is_absolute():
        src = (Path.cwd() / src).resolve()
    wb = openpyxl.load_workbook(src, read_only=True, data_only=True)
    ws = wb.worksheets[0]
    rows = list(ws.iter_rows(values_only=True))
    header = [text(c) for c in rows[0]]
    expected = ["序号", "课程号", "课程名", "开课院系", "课程体系", "教学班号", "学分",
                "起止周", "上课时间", "教师", "备注", "执行计划编号"]
    if header[:len(expected)] != expected:
        raise SystemExit(f"表头与预期不一致：{header}")

    courses = []
    seen = set()
    for i, row in enumerate(rows[1:]):
        if row[0] is None and row[1] is None:
            continue
        where = f"第{i + 2}行 {text(row[1])}"
        w0, w1 = parse_weeks(row[7], where)
        key = (text(row[1]), text(row[5]))
        if key in seen:
            raise SystemExit(f"{where}: 课程号+教学班号重复 {key}")
        seen.add(key)
        courses.append({
            "id": len(courses),
            "no": text(row[1]),
            "name": text(row[2]),
            "dept": text(row[3]),
            "cat": text(row[4]),
            "cls": text(row[5]),
            "credit": num(row[6]),
            "w0": w0,
            "w1": w1,
            "segs": parse_time(row[8], where),
            "time": text(row[8]),
            "teacher": text(row[9]),
            "remark": text(row[10]),
            "plan": text(row[11]),
        })

    depts = sorted({c["dept"] for c in courses}, key=lambda d: -sum(1 for c in courses if c["dept"] == d))
    cats = sorted({c["cat"] for c in courses}, key=lambda c: -sum(1 for x in courses if x["cat"] == c))
    data = {
        "meta": {
            "semester": "2026-27学年第2学期",
            "source": src.name,
            "sheet": ws.title,
            "generated": date.today().isoformat(),
            "count": len(courses),
            "maxWeek": max(c["w1"] for c in courses),
            "maxPeriod": max((s[2] for c in courses for s in c["segs"]), default=12),
        },
        "depts": depts,
        "cats": cats,
        "courses": courses,
    }

    body = json.dumps(data, ensure_ascii=False, separators=(",", ":"))
    # 每门课一行，方便 diff 和肉眼核对
    body = body.replace('{"id":', '\n{"id":')
    OUT.write_text(
        "/* 本文件由 scripts/build_data.py 自动生成，请勿手改。\n"
        f"   数据来源：{src.name}（工作表「{ws.title}」） */\n"
        "window.COURSE_DATA = " + body + ";\n",
        encoding="utf-8",
    )

    with_time = sum(1 for c in courses if c["segs"])
    print(f"课程 {len(courses)} 门（有上课时间 {with_time}，待定 {len(courses) - with_time}）")
    print(f"院系 {len(depts)} 个，课程体系 {len(cats)} 类，最大周次 {data['meta']['maxWeek']}，最大节次 {data['meta']['maxPeriod']}")
    print(f"已写入 {OUT.relative_to(ROOT)}，{OUT.stat().st_size / 1024:.0f} KB")


if __name__ == "__main__":
    main()
