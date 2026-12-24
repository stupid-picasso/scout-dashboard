#!/usr/bin/env python3
"""Writes sprites/<name>.webp (quality 85, or lossless where that is not smaller than the PNG) next to every sprites/<name>.png that lacks one. --force redoes all. PNGs are never changed."""
import glob, os, sys
from PIL import Image

SPRITE_DIR = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'sprites')


def make_webp(png, force=False):
    out = png[:-4] + '.webp'
    if force or not os.path.exists(out):
        img = Image.open(png).convert('RGBA')
        img.save(out, 'WEBP', quality=85, method=6)
        if os.path.getsize(out) >= os.path.getsize(png):
            img.save(out, 'WEBP', lossless=True, quality=100, method=6)


if __name__ == '__main__':
    for p in glob.glob(os.path.join(SPRITE_DIR, '*.png')):
        make_webp(p, '--force' in sys.argv)
