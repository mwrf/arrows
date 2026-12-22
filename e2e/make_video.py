"""Build a test video of darts landing, from two dart-sense sample photos.

Usage: python e2e/make_video.py path/to/dart-sense e2e/out/board.y4m [light] [size]
`light` below 1 dims the room, e.g. 0.1 for a tenth of the light.
`size` puts the board off centre in a 1080 x 1920 picture, that fraction of its width.
Needs: pip install opencv-python numpy

Both photos share one camera position. Each photo fills in the board behind the
other's darts, giving an empty board and single darts to paste on one at a time.
"""
import os
import sys

import cv2
import numpy as np

FPS = 5
src, dst = sys.argv[1:3]
light = float(sys.argv[3]) if len(sys.argv) > 3 else 1
size = float(sys.argv[4]) if len(sys.argv) > 4 else None
W, H_OUT = (1080, 1920) if size else (800, 800)
read = lambda n: cv2.imread(f"{src}/data/darts/images/small_sample/1054_171023_{n}.png").astype(np.float32)
a, b = read("48"), read("53")


def labels(n):
    rows = np.loadtxt(f"{src}/data/darts/labels/small_sample/1054_171023_{n}.txt")
    return {int(r[0]): r[1:3] * 800 for r in rows if r[0] != 4}, [r[1:3] * 800 for r in rows if r[0] == 4]


(pa, ta), (pb, tb) = labels("48"), labels("53")
keys = sorted(set(pa) & set(pb))
H, _ = cv2.findHomography(np.array([pb[k] for k in keys]), np.array([pa[k] for k in keys]))
b = cv2.warpPerspective(b, H, (800, 800), borderMode=cv2.BORDER_REPLICATE)
tb = [(H @ [*t, 1])[:2] / (H @ [*t, 1])[2] for t in tb]


# Where each dart's flight is centred, in the order the darts are labelled.
FLIGHTS = {48: [(768, 254), (515, 265), (402, 478)], 53: [(690, 348), (650, 335)]}


def mask(tip, flight):
    tip, flight = np.array(tip), np.array(flight, float)
    m = np.zeros((800, 800), np.float32)
    cv2.line(m, tuple(int(v) for v in tip), tuple(int(v) for v in flight), 1, 20)
    cv2.circle(m, tuple(int(v) for v in tip), 14, 1, -1)
    cv2.circle(m, tuple(int(v) for v in flight), 50, 1, -1)
    return cv2.GaussianBlur(m, (5, 5), 0)[..., None]


ma = [mask(t, f) for t, f in zip(ta, FLIGHTS[48])]
mb = [mask(t, f) for t, f in zip(tb, FLIGHTS[53])]
empty = a.copy()
for m in ma:
    empty = empty * (1 - m) + b * m
darts_a = [lambda im, m=m: im * (1 - m) + a * m for m in ma]
darts_b = [lambda im, m=m: im * (1 - m) + b * m for m in mb]

scenes = []  # (image, seconds, arm covering the board?)


def turn(darts):
    im = empty
    for d in darts:
        im = d(im)
        scenes.append((im, 5, False))
    scenes.append((im, 3, True))
    scenes.append((empty, 7, False))


scenes.append((empty, 14, False))
turn(darts_a)
turn(darts_b)
scenes.append((empty, 8, False))

os.makedirs(os.path.dirname(dst), exist_ok=True)
rng = np.random.default_rng(1)
with open(dst, "wb") as f:
    f.write(f"YUV4MPEG2 W{W} H{H_OUT} F{FPS}:1 Ip A1:1 C420jpeg\n".encode())
    for im, seconds, arm in scenes:
        for i in range(int(seconds * FPS)):
            fr = im.copy()
            if arm:
                x = 150 + (i * 97) % 300
                cv2.rectangle(fr, (x, 60), (x + 420, 800), (70, 90, 120), -1)
            if size:
                n = int(W * size)
                wall = np.full((H_OUT, W, 3), 90.0)
                y, x = (H_OUT - n) // 2 + 90, (W - n) // 2 + 130
                wall[y:y + n, x:x + n] = cv2.resize(fr, (n, n), interpolation=cv2.INTER_AREA)
                fr = wall
            fr = 255 * (np.clip(fr / 255, 0, 1) ** 2.2 * light) ** (1 / 2.2) + rng.normal(0, 3, fr.shape)
            yuv = cv2.cvtColor(np.clip(fr, 0, 255).astype(np.uint8), cv2.COLOR_BGR2YUV_I420)
            f.write(b"FRAME\n" + yuv.tobytes())
cv2.imwrite(dst + ".png", np.hstack([empty, scenes[3][0], scenes[7][0]]))
