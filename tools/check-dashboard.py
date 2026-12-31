"""Verify files and summarize bench-dashboard.mjs runs after timing stops."""
from concurrent.futures import ThreadPoolExecutor
from tempfile import TemporaryDirectory
import hashlib
import io
import json
import math
from pathlib import Path
import re
from statistics import median
import subprocess
import sys

import numpy as np
from PIL import Image


def require(ok, reason):
    if not ok:
        raise ValueError(reason)


def check_image(image, data):
    require(image.size == (1200, 840), "wrong paper size")
    pixels = np.asarray(image.convert("RGB"), dtype=np.int16)

    def count(x, y, radius, color):
        x, y = round(x), round(y)
        area = pixels[y-radius:y+radius+1, x-radius:x+radius+1]
        return int((np.abs(area - color).max(axis=2) < 38).sum())

    for i, score in enumerate(data["scores"]):
        require(count(150 + 80*i, 769 - 2.4*score, 5, [55, 67, 219]) >= 10, f"line point {i}")
    for i, score in enumerate(data["skills"].values()):
        angle = i * 2 * math.pi / 5
        x = 965 + 1.05 * score * math.sin(angle)
        y = 298 - 1.05 * score * math.cos(angle)
        require(count(x, y, 10, [0, 96, 253]) >= 5, f"radar vertex {i}")
    green = count(578, 282, 118, [9, 146, 103])
    orange = count(578, 282, 118, [229, 129, 36])
    done, pending = [s["value"] for s in data["segments"]]
    require(green + orange > 14000 and abs(green/(green+orange) - done/(done+pending)) < .01,
            "doughnut segments")


def check_pdf(file, data):
    text = subprocess.check_output(["pdftotext", "-layout", file, "-"], encoding="utf-8")
    pages = text.rstrip().split("\f")
    require(len(pages) == 3, "page count")
    for i, page in enumerate(pages):
        require(re.findall(r"RUN-\d+", page) == [data["version"]], f"report ID page {i+1}")
        if i:
            expected = data["rows"][(i-1)*20:i*20]
            require(re.findall(r"(Q\d+-\d+)\s+(\d+)", page) == [(row, row[-2:]) for row in expected],
                    f"table page {i+1}")
    done = data["segments"][0]["value"]
    require("Báo cáo học tập" in pages[0] and f"{done} / {done+30} bài đã hoàn thành" in pages[0],
            "title or total")
    cover = subprocess.check_output(["pdftoppm", "-scale-to", "1200", "-singlefile", file])
    check_image(Image.open(io.BytesIO(cover)), data)



def expected_data(max_id):
    host = Path(__file__).parent / "tasks"
    return json.loads(subprocess.check_output(["node", "--input-type=module", "-e",
        "import {reportData} from './dashboard.mjs'; console.log(JSON.stringify(" +
        "Array.from({length:" + str(max_id+1) + "}, (_,i)=>reportData(i))))"], cwd=host))


def validate_sustained(folder, meta):
    def records(name):
        return [json.loads(row) for row in (folder / (name + ".jsonl")).read_text().splitlines()]

    jobs, memory, durations = [records(name) for name in ("jobs", "memory", "duration")]
    require([row["engine"] for row in durations] == ["cyclops", "headlessshell"], "missing browser")
    data = expected_data(max(row["id"] for row in jobs))
    stats, failures = [], []
    for run in durations:
        engine, n = run["engine"], run["n"]
        require(n == meta["levels"][0] and run["wall"] >= meta["seconds"] * 1000, "incomplete test")
        series = [row for row in memory if row["engine"] == engine]
        rows = [row for row in jobs if row["engine"] == engine]
        require(len(rows) == run["count"] + run["failed"], "missing jobs")
        for lane in range(n):
            ids = [row["id"] for row in rows if row["lane"] == lane]
            require(ids and ids == list(range(lane+1, ids[-1]+1, n)), "missing or duplicate revision")

        def verify(row):
            try:
                require("error" not in row, row.get("error"))
                file = folder / f"{engine}-{row['id']}.pdf"
                require(hashlib.sha256(file.read_bytes()).hexdigest() == row["sha256"], "checksum")
                check_pdf(file, data[row["id"]])
            except Exception as error:
                return [engine, row["id"], str(error)]

        with ThreadPoolExecutor(max_workers=5) as pool:
            errors = [e for e in pool.map(verify, rows) if e]
        failures.extend(errors)
        bad = {e[1] for e in errors}
        good = [row for row in rows if row["id"] not in bad]
        stats_row = dict(**run, verified=len(good), invalid=len(errors),
                         verifiedPerSecond=round(len(good)*1000/run["wall"], 2))
        if good:
            for key in ("total", "load", "pdfMs", "bytes"):
                values = sorted(row[key] for row in good)
                stats_row[key] = dict(median=round(median(values), 1), p95=values[math.ceil(.95*len(values))-1],
                                      p99=values[math.ceil(.99*len(values))-1])
        period = min(10000, run["wall"]/3)
        for key, samples in (("first", [s for s in series if s["at"] <= period]),
                             ("last", [s for s in series if s["at"] >= run["wall"]-period])):
            stats_row[key+"MiB"] = round(median(s["rss"] for s in samples)/1048576, 1) if samples else None
        stats_row["peakMiB"] = round(max(s["rss"] for s in series)/1048576, 1)
        # Replacing tabs can remove completed Chromium processes from the sample.
        # Endpoint subtraction loses their CPU time, so omit it for both engines.
        if not meta.get("recycle"):
            stats_row["browserCpuSeconds"] = round(series[-1]["cpu"] - series[0]["cpu"], 2)
        stats.append(stats_row)
        print(stats_row, flush=True)
    save(folder, stats, failures)


def save(folder, stats, failures):
    (folder / "summary.json").write_text(json.dumps(dict(stats=stats, failures=failures), indent=2) + "\n")
    if failures:
        sys.exit(f"{len(failures)} failures. First five: {failures[:5]}")


def bitmap_digest(file):
    # Compression can change with exactly the same page pixels.
    with TemporaryDirectory() as temp:
        subprocess.run(["pdfimages", file, Path(temp)/"page"], check=True)
        images = sorted(Path(temp).glob("*.ppm"))
        require(len(images) == 3, "expected three RGB page images")
        return [hashlib.sha256(p.read_bytes()).hexdigest() for p in images]


def main(folder):
    meta = json.loads((folder / "meta.json").read_text())
    if meta.get("seconds"):
        return validate_sustained(folder, meta)
    runs = [json.loads(row) for row in (folder / "runs.jsonl").read_text().splitlines()]
    engines = [e for e in ("old", "cyclops", "headlessshell") if e in meta]
    expected = [(e, n, r+1) for e in engines for n in meta["levels"] for r in range(meta["rounds"])]
    require(sorted(expected) == sorted((row["engine"], row["n"], row["round"]) for row in runs),
            "missing or duplicated wave")
    data = expected_data(max(meta["levels"]))
    images = {}
    failures, seen, stats = [], set(), []
    controls = {}
    for row in runs:
        engine, n, r = row["engine"], row["n"], row["round"]
        require([j["id"] for j in row["jobs"]] == list(range(1, n+1)), "missing or duplicate job")
        for j in row["jobs"]:
            i = j["id"]
            try:
                require("error" not in j, j.get("error"))
                for ext in (("pdf",) if meta.get("pdfOnly") else ("png", "pdf")):
                    file = folder / f"{engine}-{n}-{r}-{i}.{ext}"
                    digest = hashlib.sha256(file.read_bytes()).hexdigest()
                    require(digest == j[ext]["sha256"], f"{ext} checksum")
                    if engine in ("old", "cyclops"):
                        key = (n, r, i, ext)
                        if ext == "png":
                            require(controls.setdefault(key, digest) == digest, "screenshot changed")
                        elif not meta.get("vector") and meta.get("rasterDpi", 192) == 192:
                            if digest not in images:
                                images[digest] = bitmap_digest(file)
                            require(controls.setdefault(key, images[digest]) == images[digest], "page pixels changed")
                    if (digest, i) not in seen:
                        if ext == "png":
                            check_image(Image.open(file), data[i])
                        else:
                            check_pdf(file, data[i])
                        seen.add((digest, i))
            except Exception as error:
                failures.append([engine, n, r, i, str(error)])
    for n in meta["levels"]:
        for engine in engines:
            group = [row for row in runs if row["n"] == n and row["engine"] == engine]
            jobs = [j for row in group for j in row["jobs"] if "error" not in j]
            summary = dict(engine=engine, n=n, attempted=n*len(group),
                           failed=sum(f[:2] == [engine, n] for f in failures))
            for field in ("wall", "peakMiB", "cpuMs", "startup"):
                summary[field] = round(median(row[field] for row in group), 1)
            for field in ("load", "pngMs", "pdfMs", "total"):
                summary[field] = round(median(j[field] for j in jobs), 1) if jobs else None
            summary["verifiedPerSecond"] = round(1000 * (summary["attempted"] - summary["failed"]) /
                                                 sum(row["wall"] for row in group), 2)
            stats.append(summary)
            print(summary)
    save(folder, stats, failures)


if __name__ == "__main__":
    main(Path(sys.argv[1]))
