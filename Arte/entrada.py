"""Dibuja las piezas de la animación de entrada: la luna del logo sin su fondo y las nubes. Deja luna-sola.png, nube1..3.png y niebla1..3.png en Arte/."""
import os, numpy as np
from PIL import Image, ImageDraw, ImageFilter
A = os.path.dirname(os.path.abspath(__file__)); im = Image.open(A + "/../App/Assets.xcassets/Marca.imageset/marca.png").convert("RGB"); W = im.width; k = W / 336
a = np.asarray(im).astype(float); lum = a.sum(2)
# La luna son los pixeles pegados a su centro sin brincos de color
from collections import deque
seen = np.zeros((W, W), bool); go = deque()
for x, y in ((80, 170), (200, 250), (145, 200), (285, 215), (195, 47)): seen[int(y * k), int(x * k)] = True; go.append((int(x * k), int(y * k)))
while go:
    x, y = go.popleft()
    for u, v in ((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)):
        if 0 <= u < W and 0 <= v < W and not seen[v, u] and np.abs(a[v, u] - a[y, x]).sum() < 14 and lum[v, u] > 300: seen[v, u] = True; go.append((u, v))
g = Image.fromarray((seen * 255).astype("uint8")).filter(ImageFilter.MaxFilter(7)).filter(ImageFilter.MinFilter(7)); seen = np.asarray(g) > 0  # sin la rayita que separa sus dos partes
m = Image.fromarray((seen * 255).astype("uint8")).resize((W * 4, W * 4), Image.BICUBIC).filter(ImageFilter.GaussianBlur(11)).point(lambda v: max(0, min(255, int((v - 104) * 9 + 128)))).resize((W, W), Image.LANCZOS)
# El color de la orilla sale de adentro, para que no quede un filo oscuro
inner = Image.new("L", (W, W), 0); inner.paste(m.point(lambda v: 255 if v == 255 else 0)); inner = inner.filter(ImageFilter.MinFilter(5)); c = a.copy(); known = np.asarray(inner) > 0
for _ in range(12):
    s = np.zeros_like(c); n = np.zeros(known.shape)
    for dy, dx in ((0, 1), (1, 0), (0, -1), (-1, 0)): r = np.roll(known, (dy, dx), (0, 1)); s += np.roll(c, (dy, dx), (0, 1)) * r[..., None]; n += r
    new = (n > 0) & ~known; c[new] = s[new] / n[new][:, None]; known |= new
moon = Image.fromarray(np.dstack([c, np.asarray(m)]).clip(0, 255).astype("uint8"), "RGBA"); moon.save(A + "/luna-sola.png", optimize=True)
rng = np.random.default_rng(7)
def noise(w, h, f):
    t = np.zeros((h, w)); amp = 1
    for o in range(5): g = rng.random((max(2, int(h * f / w) + 2), f + 2)); t += amp * np.asarray(Image.fromarray((g * 255).astype("uint8")).resize((w, h), Image.BICUBIC), float) / 255; f *= 2; amp *= .55
    return (t - t.min()) / (t.max() - t.min())
def blur(v, r):
    x = np.arange(-int(r * 3), int(r * 3) + 1); g = np.exp(-x * x / (2 * r * r)); g /= g.sum()
    v = np.apply_along_axis(lambda l: np.convolve(l, g, "same"), 0, v); return np.apply_along_axis(lambda l: np.convolve(l, g, "same"), 1, v)
def cloud(n, w, h, puffs):
    m = Image.new("L", (w, h), 0); d = ImageDraw.Draw(m)
    for x, y, r in puffs: d.ellipse([(x - r) * w, y * h - r * w, (x + r) * w, y * h + r * w], fill=255)
    base = np.asarray(m.filter(ImageFilter.GaussianBlur(w * .035)), float) / 255; soft = np.asarray(m.filter(ImageFilter.GaussianBlur(w * .06)), float) / 255; t = noise(w, h, 5)
    al = np.clip(base * 1.15 - (1 - t) * .55, 0, 1) ** .85; al = np.minimum(al, soft * 1.4); fall = np.clip(np.minimum(np.minimum(np.arange(w), np.arange(w)[::-1])[None, :] / (w * .12), np.minimum(np.arange(h), np.arange(h)[::-1])[:, None] / (h * .16)), 0, 1); al *= fall
    y = np.linspace(0, 1, h)[:, None]; light = np.clip(1.05 - y * .8 + (t - .5) * .5, 0, 1)[..., None]; col = np.array([58, 44, 104]) * (1 - light) + np.array([212, 200, 246]) * light
    Image.fromarray(np.dstack([col, al * 255]).clip(0, 255).astype("uint8"), "RGBA").save(f"{A}/nube{n}.png", optimize=True)
    # La misma nube ya hecha niebla: queda debajo y es lo último que se ve al deshacerse. Mide 1.3 veces la nube.
    W2, H2 = int(w * 1.3), int(h * 1.3); q = np.zeros((H2, W2, 4)); q[(H2 - h) // 2:(H2 - h) // 2 + h, (W2 - w) // 2:(W2 - w) // 2 + w] = np.dstack([col * al[..., None], al * 255])
    q = np.dstack([(blur(q[..., i], w * .045)) for i in range(4)]); z = q[..., 3:] / 255
    Image.fromarray(np.dstack([q[..., :3] / np.maximum(z, 1e-3), z * 255]).clip(0, 255).astype("uint8"), "RGBA").resize((320, round(320 * H2 / W2)), Image.LANCZOS).save(f"{A}/niebla{n}.png", optimize=True)
cloud(1, 720, 360, [(.3, .6, .15), (.45, .46, .19), (.62, .54, .16), (.76, .64, .1), (.18, .68, .09), (.5, .68, .17)])
cloud(2, 720, 330, [(.24, .62, .11), (.4, .56, .15), (.56, .46, .17), (.7, .56, .14), (.82, .66, .08), (.5, .68, .16)])
cloud(3, 760, 280, [(.2, .6, .1), (.36, .5, .12), (.52, .56, .13), (.68, .48, .12), (.82, .6, .09)])
for f in ("luna-sola", "nube1", "nube2", "nube3", "niebla1", "niebla2", "niebla3"): print(f, os.path.getsize(f"{A}/{f}.png"))
