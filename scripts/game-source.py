#!/usr/bin/env python3
"""Prepare the frontend from a verified official Gardendless release."""
import argparse
import hashlib
import json
import re
import shutil
import subprocess
import sys
import tarfile
import tempfile
import urllib.request
import zipfile
from pathlib import Path


DESKTOP = {
    'version': '0.16.31',
    'archive': 'https://github.com/Gzh0821/pvzg_site/releases/download/0.16.31/pvzge-0.16.31.zip',
    'digest': 'sha256:5494ff25dd02ac96112772297dfe258ae653adbf3e291d25486a9e917d4137ae',
    'browser_image': 'gaozih/pvzge@sha256:d21f2943325906971c7b2a19a87dc89285728b511e237f4edc54bfcd2d12dbfa',
    'browser_layer': 'sha256:9885712b461afd674ed92691e8231dd2591b1e97c277ffbfe0dd1f26e1e8fd99',
    'extractor': 'https://github.com/Mas0nShi/tauri-dumper/releases/download/v0.2.2/tauri-dumper-x86_64-unknown-linux-gnu.tar.gz',
    'extractor_digest': 'sha256:229411d45f625537e43f42536da8f2900cb757a2e9b05fab60437f9cc7b2f659',
}
BROWSER_SCRIPTS = {
    'tmpPatch.js': 'sha256:453ef639dea942fbc26f8385fa96c9c80d1221442fbe215a77ba010d2df8f926',
    'game-screenshot.js': 'sha256:8a5a92a77a95b333bc6ac2ad4104bdd97b1942694878f4cf613a3da20a36ccd0',
}


def resolve():
    return DESKTOP.copy()


def verify_digest(path, expected):
    with path.open('rb') as stream:
        actual = 'sha256:' + hashlib.file_digest(stream, 'sha256').hexdigest()
    if actual != expected:
        raise ValueError(f'Checksum mismatch for {path.name}')


def download(url, path, digest):
    request = urllib.request.Request(url, headers={'User-Agent': 'Gardendless-Android'})
    with urllib.request.urlopen(request, timeout=60) as response, path.open('wb') as output:
        shutil.copyfileobj(response, output, 1024 * 1024)
    verify_digest(path, digest)


def extract_browser_scripts(destination):
    token_url = 'https://auth.docker.io/token?service=registry.docker.io&scope=repository:gaozih/pvzge:pull'
    layer_url = 'https://registry-1.docker.io/v2/gaozih/pvzge/blobs/' + DESKTOP['browser_layer']
    prefix = 'usr/share/nginx/html/'
    with urllib.request.urlopen(token_url, timeout=30) as response:
        token = json.load(response)['token']
    request = urllib.request.Request(layer_url)
    request.add_unredirected_header('Authorization', 'Bearer ' + token)
    pending = BROWSER_SCRIPTS.copy()
    with urllib.request.urlopen(request, timeout=60) as response, tarfile.open(fileobj=response, mode='r|gz') as layer:
        for entry in layer:
            path = entry.name.removeprefix('./')
            if not path.startswith(prefix):
                continue
            name = path.removeprefix(prefix)
            if name not in pending or not entry.isfile() or entry.size > 1024 * 1024:
                continue
            target = destination / name
            with layer.extractfile(entry) as source, target.open('wb') as output:
                shutil.copyfileobj(source, output)
            verify_digest(target, pending.pop(name))
            if not pending:
                return
    raise ValueError('Pinned web scripts missing: ' + ', '.join(pending))


def prepare_desktop(root, browser):
    info = json.loads((root / 'app-info.json').read_text(encoding='utf-8'))
    version = info.get('Version')
    if version != DESKTOP['version']:
        raise ValueError(f'Unexpected desktop game version: {version}')
    index = root / 'index.html'
    html = index.read_text(encoding='utf-8')
    title = '<title>Cocos Creator | PvZ2_Gardendless</title>'
    entry = '<script type="module"'
    if html.count(title) != 1 or html.count(entry) != 1:
        raise ValueError('Unrecognized desktop HTML bootstrap')
    for name in BROWSER_SCRIPTS:
        shutil.copyfile(browser / name, root / name)
    # The desktop bundle still starts Cocos itself. Supply the official web APIs first.
    html = html.replace(title, f'<title>PvZ2 Gardendless | {version}</title>')
    html = html.replace(entry, '<script src="tmpPatch.js"></script>\n  ' + entry, 1)
    index.write_text(html, encoding='utf-8')
    return validate(root)


def extract(destination, local_archive=None):
    destination = destination.resolve()
    if destination.exists():
        raise FileExistsError(f'Use a new extraction directory: {destination}')
    destination.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='pvzge-source-', dir=destination.parent) as temporary:
        work = Path(temporary)
        archive = local_archive or work / 'desktop.zip'
        if local_archive:
            verify_digest(archive, DESKTOP['digest'])
        else:
            download(DESKTOP['archive'], archive, DESKTOP['digest'])
        executable = work / f"pvzge-{DESKTOP['version']}.exe"
        with zipfile.ZipFile(archive) as package, package.open(executable.name) as source, executable.open('wb') as output:
            shutil.copyfileobj(source, output, 1024 * 1024)
        if not local_archive:
            archive.unlink()
        tool_archive = work / 'extractor.tar.gz'
        tool = work / 'tauri-dumper'
        download(DESKTOP['extractor'], tool_archive, DESKTOP['extractor_digest'])
        with tarfile.open(tool_archive) as package, tool.open('wb') as output:
            binary = package.extractfile('./tauri-dumper')
            if binary is None:
                raise ValueError('Extractor executable missing')
            with binary:
                shutil.copyfileobj(binary, output)
        tool.chmod(0o700)
        root = work / 'game'
        subprocess.run([tool, 'extract', executable, '-o', root, '--quiet'], check=True, stdout=sys.stderr)
        executable.unlink()
        (root / 'tauri-dumper.manifest.json').unlink(missing_ok=True)
        extract_browser_scripts(work)
        version = prepare_desktop(root, work)
        root.rename(destination)
        return version


def validate(root):
    root = Path(root)
    for name in ('index.html', 'application.js', 'src/settings.json'):
        if not (root / name).is_file() or (root / name).stat().st_size == 0:
            raise ValueError('Game bundle missing ' + name)
    if not (root / 'assets').is_dir() or not any((root / 'assets').iterdir()):
        raise ValueError('Game assets missing')
    html = (root / 'index.html').read_text(encoding='utf-8')
    version = re.search(r'PvZ2 Gardendless[^<]*?\|\s*(\d+\.\d+\.\d+)(?:\s|<|$)', html)
    if not version:
        raise ValueError('Cannot identify bundled game version; refusing to publish')
    bootstrap = (root / 'application.js').read_text(encoding='utf-8')
    if not re.search(r'\bcc\s*=\s*engine\s*;', bootstrap):
        raise ValueError('Game engine bootstrap changed; manual compatibility review required')
    return version[1]


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    action = parser.add_mutually_exclusive_group()
    action.add_argument('--validate')
    action.add_argument('--extract', type=Path)
    parser.add_argument('--archive', type=Path, help='Use a local copy of the pinned release ZIP')
    args = parser.parse_args()
    if args.extract:
        print(extract(args.extract, args.archive))
    elif args.validate:
        print(validate(args.validate))
    else:
        print(json.dumps(resolve()))
