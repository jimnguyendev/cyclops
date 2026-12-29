"""Score every attempt without feeding quality checks back into the timings."""
import hashlib
import json
import os
from pathlib import Path
import statistics as stats
import subprocess
import sys
import tempfile
from functools import lru_cache

import numpy as np
from PIL import Image, ImageFilter
import tiktoken

# Use the same thresholds for all renderers. Never resize a wrong-sized output to fit.
WIDTH, HEIGHT = 900, 570
MIN_EDGE, MAX_ERROR = 0.80, 0.045
enc = tiktoken.get_encoding("o200k_base")


@lru_cache(maxsize=32)
def metrics_rgb(raw):
    canvas = Image.frombytes('RGB', (WIDTH, HEIGHT), raw)
    return edges_of(canvas)


def metrics(image):
    rgb = image.convert('RGBA')
    canvas = Image.new('RGB', image.size, 'white')
    canvas.paste(rgb, mask=rgb.getchannel('A'))
    return metrics_rgb(canvas.tobytes())


def edges_of(canvas):
    gray = canvas.convert('L')
    edges = np.asarray(gray.filter(ImageFilter.MaxFilter(3)), dtype=np.int16) - np.asarray(gray.filter(ImageFilter.MinFilter(3))) > 45
    # Chebyshev distance <= 3 px. A blank page has no edges to match.
    nearby = np.asarray(Image.fromarray(edges.astype('uint8')).filter(ImageFilter.MaxFilter(7))) != 0
    return np.asarray(canvas, dtype=np.int16), edges, nearby


def compare(image, reference):
    pixels, edges, near = image
    ref, target, around = reference
    precision = (edges & around).sum() / max(1, edges.sum())
    recall = (target & near).sum() / max(1, target.sum())
    f1 = 2 * precision * recall / max(1e-9, precision + recall)
    mae = np.abs(pixels - ref).mean() / 255
    return {'edge': float(f1), 'mae': float(mae)}


def render(file, pages):
    if file.suffix == '.png':
        with Image.open(file) as image:
            if image.format != 'PNG' or image.size != (WIDTH, HEIGHT):
                raise ValueError('invalid screenshot size or type')
            return [metrics(image)], []
    text = subprocess.check_output(['pdftotext', '-layout', str(file), '-'], timeout=10).decode().split('\f')
    if text[-1] == '':
        text.pop()
    if len(text) != len(pages):
        raise ValueError(f'{len(text)} pages, expected {len(pages)}')
    missing = [word for words, page in zip(pages, text) for word in words
               if ''.join(word.split()) not in ''.join(page.split())]
    images = []
    with tempfile.TemporaryDirectory() as tmp:
        stem = Path(tmp) / 'page'
        subprocess.run(['pdftoppm', '-r', '96', '-png', str(file), str(stem)], check=True, timeout=15)
        for page in sorted(Path(tmp).glob('page-*.png')):
            with Image.open(page) as image:
                if abs(image.width - WIDTH) > 1 or abs(image.height - HEIGHT) > 1:
                    raise ValueError('wrong PDF media size')
                images.append(metrics(image.crop((0, 0, WIDTH, HEIGHT))))
    if len(images) != len(pages):
        raise ValueError('missing raster pages')
    return images, missing


def score(folder, meta, rows):
    refs, cache = {}, {}
    for row in rows:
        if row['name'] == 'chrome' and row['round'] == 1:
            for fmt, name in row.get('files', {}).items():
                key = fmt, row['page']
                refs[key], missing = render(folder / name, meta['documents'][row['page']])
                if missing or any(not m[1].any() for m in refs[key]):
                    raise ValueError('invalid reference ' + str(key))
    for row in rows:
        row['tokens'] = sum(len(enc.encode_ordinary(s)) for s in row['observations'])
        row['passed'] = 'error' not in row
        if row['kind'] == 'agent' or not row['passed']:
            continue
        formats = ['png', 'pdf'] if row['kind'] == 'proof' else [row['kind']]
        issues = []
        row['artifacts'] = {}
        for fmt in formats:
            key = fmt, row['page']
            artifact = row['artifacts'][fmt] = {}
            try:
                file = folder / row['files'][fmt]
                digest = artifact['sha256'] = hashlib.sha256(file.read_bytes()).hexdigest()
                if (*key, digest) not in cache:
                    images, missing = render(file, meta['documents'][row['page']])
                    scores = [compare(im, ref) for im, ref in zip(images, refs[key], strict=True)]
                    cache[*key, digest] = scores, missing
                scores, missing = cache[*key, digest]
                artifact.update(quality=scores, missing=missing)
                artifact['visual'] = (min(s['edge'] for s in scores) >= MIN_EDGE and
                                      max(s['mae'] for s in scores) <= MAX_ERROR)
                if missing:
                    issues.append(fmt + ' missing text ' + ', '.join(missing))
                if not artifact['visual']:
                    issues.append(fmt + ' visual mismatch')
            except (ValueError, OSError, subprocess.SubprocessError) as exc:
                issues.append(fmt + ' ' + str(exc)[:200])
        if issues:
            row.update(passed=False, error=', '.join(issues))


def summarize(rows):
    ok = [r for r in rows if r['passed']]
    def per(key):
        return sum(r[key] for r in rows) / len(ok) if ok and all(key in r for r in rows) else None
    def median(key):
        return stats.median(r[key] for r in ok) if ok and all(key in r for r in ok) else None
    return dict(passed=len(ok), attempts=len(rows), ms=median('ms'), cpu=per('cpuMs'), rss=median('rssMB'),
                msPerSuccess=per('ms'), tokens=per('tokens'), bytes=median('bytes'),
                errors=sorted(set(r['error'] for r in rows if not r['passed'])))


def batch_summary(meta, rows):
    tabs = meta['tabs']
    lines = [f'# {tabs} simultaneous shipment lookups', '',
             '| Browser | Verified orders | Full batches | Median batch ms | Wall ms/order | CPU ms/order | Footprint MB |',
             '|---|---:|---:|---:|---:|---:|---:|']
    summary = {}
    for name in meta['versions']:
        runs = [r for r in rows if r['name'] == name]
        if sorted(r['round'] for r in runs) != list(range(1, meta['rounds'] + 1)):
            raise ValueError('incomplete batch for ' + name)
        count = sum(r.get('completed', 0) for r in runs)
        full = [r for r in runs if r.get('completed') == tabs]
        def per(k):
            return sum(r[k] for r in runs) / count if count and all(k in r for r in runs) else None
        def med(k):
            return stats.median(r[k] for r in full) if full and all(k in r for r in full) else None
        costs = dict(batchMs=med('ms'), msPerOrder=per('ms'), cpuPerOrder=per('cpuMs'), footprintMB=med('footprintMB'))
        summary[name] = dict(passed=count, attempts=len(runs)*tabs, full=len(full), **costs)
        cells = [name, f"{count}/{len(runs)*tabs}", f"{len(full)}/{len(runs)}"]
        cells.extend('—' if v is None else f'{v:.1f}' for v in costs.values())
        lines.append('| ' + ' | '.join(cells) + ' |')
    return lines, summary


def costs(lines, summary, kind):
    # Illustrative rates, never a quote from a provider.
    cpu = float(os.getenv('CPU_HOUR', '0.04'))
    token = float(os.getenv('INPUT_MILLION', '1'))
    lines.extend([f'## Scenario per 1,000 verified {kind} tasks', '',
                  f'Assume {cpu:g} USD per core-hour and {token:g} USD per million new observation tokens. '
                  'No model was invoked. This excludes the rest of the prompt, tool calls, output tokens, memory and network.', '',
                  '| Browser | Observation USD | CPU USD | Sum USD |', '|---|---:|---:|---:|'])
    for name, result in summary.items():
        row = result['total']
        if row['cpu'] is None or row['tokens'] is None:
            continue
        machine = row['cpu'] * cpu / 3600
        context = row['tokens'] * token / 1000
        row['scenarioPerThousand'] = dict(cpu=machine, observations=context, total=context + machine)
        lines.append(f'| {name} | {context:.5f} | {machine:.5f} | {context+machine:.5f} |')


def report(folder):
    data = json.loads((folder / 'attempts.json').read_text())
    rows, meta = data['rows'], data['meta']
    if meta.get('tabs', 1) > 1:
        lines, summary = batch_summary(meta, rows)
        return save(folder, data, lines, summary)
    score(folder, meta, rows)
    lines = ['# Browser task results', '', 'Cold browser, one task at a time. The rows include every measured attempt.', '']
    summary = {}
    for kind in meta['kinds']:
        family = [r for r in rows if r['kind'] == kind]
        pages = list(dict.fromkeys(r['page'] for r in family))
        if not pages:
            raise ValueError('no measurements for ' + kind)
        lines.extend(['## ' + kind.upper(), '', '| Browser | Passed | ms/success | CPU ms/success | Median final RSS MB | ' +
                      ('Input tokens/success' if kind == 'agent' else 'Median output KB') + ' | ' + ' | '.join(pages) + ' |',
                      '|---|' + '---:|' * (5 + len(pages))])
        summary[kind] = {}
        for name in meta['versions']:
            runs = [r for r in family if r['name'] == name]
            total = summarize(runs)
            cells = [name, f"{total['passed']}/{total['attempts']}"]
            def fmt(n):
                return '—' if n is None else f'{n:.1f}'
            cells.extend(fmt(total[k]) for k in ['msPerSuccess', 'cpu', 'rss'])
            cells.append(fmt(total['tokens'] if kind == 'agent' else total['bytes'] / 1000 if total['bytes'] else None))
            parts = {}
            for page in pages:
                sample = [r for r in runs if r['page'] == page]
                if sorted(r['round'] for r in sample) != list(range(1, meta['rounds']+1)):
                    raise ValueError(f'incomplete {kind}/{name}/{page}')
                parts[page] = part = summarize(sample)
                cells.append(fmt(part['ms']) if part['passed'] == part['attempts'] else f"{part['passed']}/{part['attempts']} ok")
            lines.append('| ' + ' | '.join(cells) + ' |')
            summary[kind][name] = dict(total=total, pages=parts)
        if kind in ('proof', 'pdf'):
            lines.extend(['', 'PDFs passing the visual check alone', ''])
            for name in meta['versions']:
                runs = [r for r in family if r['name'] == name]
                visual = sum(bool(r.get('artifacts', {}).get('pdf', {}).get('visual')) for r in runs)
                summary[kind][name]['visualPDFs'] = visual
                lines.append(f"- {name} {visual}/{len(runs)}")
        lines.extend(['', 'Task columns show median wall milliseconds for complete cells. Failures contribute to per-success costs.', ''])
        for name, item in summary[kind].items():
            for page, part in item['pages'].items():
                if part['errors']:
                    lines.append(f"- {name} / {page} — " + ' / '.join(part['errors']))
        lines.append('')
    for kind in ('agent', 'proof'):
        if kind in summary:
            costs(lines, summary[kind], kind)
    save(folder, data, lines, summary)


def save(folder, data, lines, summary):
    (folder / 'results.json').write_text(json.dumps(dict(**data, summary=summary), ensure_ascii=False))
    (folder / 'results.md').write_text('\n'.join(lines).strip() + '\n')
    print('\n'.join(lines))


if __name__ == '__main__':
    report(Path(sys.argv[1]))
