"""Create synthetic byte-size boundary PDFs; the limit is explicit, not policy.

The source PDF stays valid; harmless trailing whitespace sets exact byte lengths.
Generated files belong in ignored tmp/, not in the public Git history.
"""
import argparse
from pathlib import Path


def make(source, destination, limit):
    data = source.read_bytes()
    if limit - 1 < len(data):
        raise ValueError('limit must exceed source PDF length')
    destination.mkdir(parents=True, exist_ok=True)
    result = []
    for label, size in [('below', limit - 1), ('at', limit), ('above', limit + 1)]:
        path = destination / f'boundary-{label}.pdf'
        path.write_bytes(data + b' ' * (size - len(data)))
        result.append((str(path), path.stat().st_size))
    return result


if __name__ == '__main__':
    p = argparse.ArgumentParser()
    p.add_argument('--limit-bytes', required=True, type=int)
    p.add_argument('--source', type=Path, default=Path('fixtures/week-01/pdf/structures.pdf'))
    p.add_argument('--out', type=Path, default=Path('tmp/week1-boundaries'))
    a = p.parse_args()
    print(make(a.source, a.out, a.limit_bytes))
