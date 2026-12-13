"""
StreamHub's colour icons: the original icon itself (resources/icon.png and the phone icons),
recoloured pixel by pixel, so every colour has exactly the original's shape, size, glow and
margins. Hue is turned from the original's blue to each colour's (keeping each pixel's offset
from that blue, its saturation and its brightness); Silver takes most of the colour out, and
Daylight keeps the blue bubble on a light background.

  python3 scripts/app-icons/recolour.py      (needs Pillow and numpy)

Writes color-<id>.png for desktop (resources/app-icons/mac 512 px, win 256 px; Settings
thumbnails 192 px) and phones (full 1024 px, thumb 192 px, android 432 px).
"""
import os
import numpy as np
from PIL import Image

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..')
BLUE = 214.6  # the original's hue (degrees)
# How much of each pixel's hue offset from that blue is kept (the bars are a little more cyan than
# the bubble: kept whole, Ember's bars would turn red).
SPREAD = 0.3

# id: (hue, saturation ×, brightness ×)
COLOURS = {
    'ember': (14, 1.0, 1.0),
    'toxic': (145, 1.0, 1.0),
    'amethyst': (268, 1.0, 1.0),
    'gold': (44, 1.0, 1.0),
    'sakura': (333, 0.85, 1.0),
    'silver': (BLUE, 0.12, 1.0),
    'arctic': (190, 1.0, 1.0),
    'daylight': None,
}


def rgb_to_hsv(rgb):
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    mx, mn = rgb.max(-1), rgb.min(-1)
    d = mx - mn
    h = np.zeros_like(mx)
    nz = d > 1e-9
    rm = nz & (mx == r)
    gm = nz & (mx == g) & ~rm
    bm = nz & ~rm & ~gm
    h[rm] = ((g - b)[rm] / d[rm]) % 6
    h[gm] = (b - r)[gm] / d[gm] + 2
    h[bm] = (r - g)[bm] / d[bm] + 4
    s = np.where(mx > 1e-9, d / np.maximum(mx, 1e-9), 0)
    return h * 60, s, mx


def hsv_to_rgb(h, s, v):
    h = (h % 360) / 60
    i = np.floor(h).astype(int) % 6
    f = h - np.floor(h)
    p, q, t = v * (1 - s), v * (1 - s * f), v * (1 - s * (1 - f))
    out = np.stack([np.choose(i, [v, q, p, p, t, v]), np.choose(i, [t, v, v, q, p, p]), np.choose(i, [p, p, t, v, v, q])], -1)
    return np.clip(out, 0, 1)


def bubble_mask(s, v, rim_v):
    """The bubble, rim and all (for Daylight): what the bright rim encloses, with soft edges."""
    from PIL import ImageDraw, ImageFilter
    n = s.shape[0]
    k = max(3, n // 100 * 2 + 1)  # closes gaps in the rim (its highlight is nearly white), then gives the size back
    rim = Image.fromarray(((s > 0.15) & (v > rim_v)).astype(np.uint8) * 255).filter(ImageFilter.MaxFilter(k))
    outside = rim.copy()
    ImageDraw.floodfill(outside, (0, 0), 128)
    inside = Image.fromarray(((np.asarray(outside) != 128) * 255).astype(np.uint8)).filter(ImageFilter.MinFilter(k))
    # Smoothed (small steps where the rim's brightness varies are rounded off), then anti-aliased.
    smooth = inside.filter(ImageFilter.GaussianBlur(n / 60)).point(lambda x: 255 if x >= 128 else 0)
    return np.asarray(smooth.filter(ImageFilter.GaussianBlur(n / 700))).astype(float) / 255


def recolour(img, colour, rim_v=0.7):
    a = np.asarray(img.convert('RGBA')).astype(float) / 255
    rgb, alpha = a[..., :3], a[..., 3:]
    h, s, v = rgb_to_hsv(rgb)
    if colour is None:  # Daylight: the blue bubble as it is, on a light background
        n = rgb.shape[0]
        y, x = np.mgrid[0:n, 0:n] / (n - 1)
        t = ((x + y) / 2)[..., None]
        light = (1 - t) * np.array([1.0, 1.0, 1.0]) + t * np.array([0xDF, 0xE5, 0xEE]) / 255
        # A clean cut-out along the bubble's bright rim: the original's dark background just
        # outside the glass would otherwise show as a dark fringe on the light one.
        bubble = bubble_mask(s, v, rim_v)[..., None]
        out = light * (1 - bubble) + rgb * bubble
    else:
        hue, sat, val = colour
        out = hsv_to_rgb(hue + ((h - BLUE + 180) % 360 - 180) * SPREAD, np.clip(s * sat, 0, 1), np.clip(v * val, 0, 1))
    return Image.fromarray((np.concatenate([out, alpha], -1) * 255 + 0.5).astype(np.uint8))


def save(img, path, size, mode):
    img.resize((size, size), Image.LANCZOS).convert(mode).save(path, optimize=True)



def bubble_box(img, rim_v):
    """Where the bubble is (left, top, right, bottom), from its rim."""
    a = np.asarray(img.convert('RGB')).astype(float) / 255
    _, s, v = rgb_to_hsv(a)
    m = bubble_mask(s, v, rim_v) > 0.5
    ys, xs = np.nonzero(m)
    return xs.min(), ys.min(), xs.max() + 1, ys.max() + 1


def daylight_from_desktop(desktop, target, target_rim_v):
    n = target.size[0]
    y, x = np.mgrid[0:n, 0:n] / (n - 1)
    t = ((x + y) / 2)[..., None]
    light = (1 - t) * np.array([1.0, 1.0, 1.0]) + t * np.array([0xDF, 0xE5, 0xEE]) / 255
    out = Image.fromarray((light * 255 + 0.5).astype(np.uint8)).convert('RGBA')
    a = np.asarray(desktop.convert('RGBA')).astype(float) / 255
    _, s, v = rgb_to_hsv(a[..., :3])
    cut = desktop.convert('RGBA')
    cut.putalpha(Image.fromarray((bubble_mask(s, v, 0.7) * 255).astype(np.uint8)))
    src = bubble_box(desktop, 0.7)
    dst = bubble_box(target, target_rim_v)
    piece = cut.crop(src).resize((dst[2] - dst[0], dst[3] - dst[1]), Image.LANCZOS)
    out.alpha_composite(piece, (int(dst[0]), int(dst[1])))
    return out


def main():
    p = lambda *x: os.path.join(ROOT, *x)
    desktop = Image.open(p('resources/icon.png'))
    phone = Image.open(p('mobile/assets/icon.png'))
    android = Image.open(p('mobile/assets/android-icon-foreground.png'))
    for name, colour in COLOURS.items():
        f = f'color-{name}.png'
        d = recolour(desktop, colour)
        save(d, p('resources/app-icons/mac', f), 512, 'RGBA')
        save(d, p('resources/app-icons/win', f), 256, 'RGBA')
        save(d, p('src/renderer/src/assets/app-icons', f), 192, 'RGBA')  # the Settings thumbnails are the desktop icon, smaller
        # Daylight on iPhone: the desktop's cut-out bubble too (the phone icon's rim is uneven at the
        # bottom right, which left a notch), at exactly the phone bubble's size and position.
        phone_icon = daylight_from_desktop(desktop, phone, 0.7) if colour is None else recolour(phone, colour)
        save(phone_icon, p('mobile/assets/app-icons/full', f), 1024, 'RGB')
        save(d, p('mobile/assets/app-icons/thumb', f), 192, 'RGBA')
        if colour is None:
            # Daylight on Android: the Android icon's glass has a dim, see-through outer ring that
            # can't be cut out cleanly, so the desktop's cut-out bubble goes in its place, at
            # exactly the Android bubble's size and position.
            save(daylight_from_desktop(desktop, android, 0.4), p('mobile/assets/app-icons/android', f), 432, 'RGB')
        else:
            save(recolour(android, colour), p('mobile/assets/app-icons/android', f), 432, 'RGB')
    print(f'{len(COLOURS)} colours recoloured from the original icon')


if __name__ == '__main__':
    main()
