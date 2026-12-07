#!/usr/bin/env python3
"""Bounded local search only; no requests and no modification of source evidence.

Scans regular files below /home/user except Git internals, and ZIP/GZIP containers
below evidence/ including nested ZIPs to depth four. Candidates match target names
or legacy ZIP sizes. This cannot prove absence on other hosts or in excluded formats.
"""
import gzip
import hashlib
import io
import json
import os
from pathlib import Path
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parent.parents[3]
HOME = Path('/home/user')
EVIDENCE = ROOT / 'evidence'
SIZES = {102502, 103574}
NAMES = ('cm30may2024', 'cm31may2024')
LIMIT = 64 * 1024 * 1024
MAX_DEPTH = 4
counts = dict(files=0, zip_containers=0, zip_members=0, nested_zips=0, gzip_containers=0)
hits = []
limitations = []


def candidate(name, size):
    return size in SIZES or any(n in name.lower() for n in NAMES)


def record(location, payload):
    hits.append(dict(location=location, bytes=len(payload), sha256=hashlib.sha256(payload).hexdigest()))


def archive(payload, location, depth=0):
    counts['zip_containers'] += 1
    try:
        with ZipFile(io.BytesIO(payload)) as z:
            for entry in z.infolist():
                if entry.is_dir():
                    continue
                counts['zip_members'] += 1
                nested = entry.filename.lower().endswith(('.zip', '.gz'))
                if not (candidate(entry.filename, entry.file_size) or nested):
                    continue
                label = location + '!' + entry.filename
                if entry.file_size > LIMIT:
                    limitations.append(label + ': member exceeds 64 MiB')
                    continue
                data = z.read(entry)
                if candidate(entry.filename, entry.file_size):
                    record(label, data)
                if nested and data.startswith(b'PK\x03\x04'):
                    if depth >= MAX_DEPTH:
                        limitations.append(label + ': ZIP nesting limit reached')
                    else:
                        counts['nested_zips'] += 1
                        archive(data, label, depth + 1)
                elif entry.filename.lower().endswith('.gz'):
                    limitations.append(label + ': nested gzip not inspected')
    except Exception as exc:
        limitations.append(location + ': ' + type(exc).__name__ + ': ' + str(exc))


def onerror(error):
    limitations.append('walk: ' + str(error))


for directory, dirs, files in os.walk(HOME, onerror=onerror, followlinks=False):
    dirs.sort()
    if Path(directory) == ROOT:
        dirs[:] = [d for d in dirs if d != '.git']
    for name in sorted(files):
        path = Path(directory) / name
        try:
            if path.is_symlink() or not path.is_file():
                continue
            size = path.stat().st_size
            counts['files'] += 1
            if candidate(name, size):
                record(str(path.relative_to(HOME)), path.read_bytes())
            if EVIDENCE in path.parents and path.suffix.lower() == '.zip':
                archive(path.read_bytes(), str(path.relative_to(HOME)))
            elif EVIDENCE in path.parents and path.suffix.lower() == '.gz':
                counts['gzip_containers'] += 1
                with gzip.open(path, 'rb') as stream:
                    data = stream.read(LIMIT + 1)
                if len(data) > LIMIT:
                    limitations.append(str(path.relative_to(HOME)) + ': gzip exceeds 64 MiB')
                elif candidate(name, len(data)):
                    record(str(path.relative_to(HOME)) + '!gzip', data)
        except (OSError, EOFError) as exc:
            limitations.append(str(path) + ': ' + type(exc).__name__ + ': ' + str(exc))

print(json.dumps(dict(scope='regular files under /home/user excluding repo .git and symlinks; ZIP/GZIP under evidence only',
                      limits='64 MiB per inspected archive member/gzip, nested ZIP depth 4; other formats not inspected',
                      counts=counts, hits=hits, limitations=limitations), indent=2, sort_keys=True))
