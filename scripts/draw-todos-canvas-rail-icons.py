"""Draw 2.5D Todos and Canvas rail icons matching the existing blue/orange rail set."""

from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
OUT_DIR = ROOT / "src" / "assets" / "rail"

SCALE = 4
SIZE = 128 * SCALE

BLUE = (36, 128, 250)
BLUE_DEEP = (14, 82, 198)
BLUE_LIGHT = (132, 196, 255)
OUTLINE = (8, 58, 158)
ORANGE = (244, 160, 58)
ORANGE_DEEP = (206, 112, 24)
ORANGE_LIGHT = (255, 206, 120)
WHITE = (255, 255, 255)


def rgba(rgb, a=255):
    return (*rgb, a)


def add_shadow(img: Image.Image) -> Image.Image:
    s = SCALE
    alpha = img.split()[3]
    shadow = Image.new("RGBA", img.size, (0, 0, 0, 0))
    shadow.paste(Image.new("RGBA", img.size, (12, 28, 64, 52)), (0, 3 * s), mask=alpha)
    shadow = shadow.filter(ImageFilter.GaussianBlur(radius=3.5 * s))
    out = Image.new("RGBA", img.size, (0, 0, 0, 0))
    out.alpha_composite(shadow)
    out.alpha_composite(img)
    return out


def draw_todos():
    s = SCALE
    img = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))

    box = (20 * s, 24 * s, 102 * s, 110 * s)
    r = 16 * s
    clip = (43 * s, 13 * s, 79 * s, 31 * s)
    clip_r = 7 * s
    bcx, bcy, br = 92 * s, 88 * s, 22 * s

    def paint_card(target, grow, shift, body_fill, clip_fill):
        d = ImageDraw.Draw(target)
        dx, dy = shift
        d.rounded_rectangle(
            (box[0] + dx - grow, box[1] + dy - grow, box[2] + dx + grow, box[3] + dy + grow),
            radius=r + grow,
            fill=body_fill,
        )
        d.rounded_rectangle(
            (clip[0] + dx - grow, clip[1] + dy - grow, clip[2] + dx + grow, clip[3] + dy + grow),
            radius=clip_r + grow,
            fill=clip_fill,
        )

    outline = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    paint_card(outline, 4 * s, (0, 0), rgba(OUTLINE), rgba(OUTLINE))
    img.alpha_composite(outline)

    shade = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    paint_card(shade, 0, (2 * s, 3 * s), rgba(BLUE_DEEP), rgba(ORANGE_DEEP))
    img.alpha_composite(shade)

    body = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    paint_card(body, 0, (0, 0), rgba(BLUE), rgba(ORANGE))
    img.alpha_composite(body)

    detail = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    d = ImageDraw.Draw(detail)
    d.rounded_rectangle((27 * s, 33 * s, 56 * s, 39 * s), radius=3 * s, fill=rgba(BLUE_LIGHT, 200))
    d.rounded_rectangle((49 * s, 17 * s, 73 * s, 22 * s), radius=2 * s, fill=rgba(ORANGE_LIGHT, 220))

    for ry, end_x in zip([50, 68, 86], [88, 78, 64]):
        d.rounded_rectangle((31 * s, (ry - 4) * s, 40 * s, (ry + 5) * s), radius=2 * s, fill=rgba(WHITE, 245))
        d.rounded_rectangle((46 * s, (ry - 3) * s, end_x * s, (ry + 4) * s), radius=3 * s, fill=rgba(WHITE, 245))
    img.alpha_composite(detail)

    badge = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    bd = ImageDraw.Draw(badge)
    bd.ellipse((bcx - br - 3 * s, bcy - br - 3 * s, bcx + br + 3 * s, bcy + br + 3 * s), fill=rgba(OUTLINE))
    bd.ellipse((bcx - br + 1 * s, bcy - br + 2 * s, bcx + br + 1 * s, bcy + br + 2 * s), fill=rgba(ORANGE_DEEP))
    bd.ellipse((bcx - br, bcy - br, bcx + br, bcy + br), fill=rgba(ORANGE))
    img.alpha_composite(badge)

    badge_gloss = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    bg = ImageDraw.Draw(badge_gloss)
    bg.ellipse((bcx - 13 * s, bcy - 15 * s, bcx + 7 * s, bcy - 3 * s), fill=rgba(ORANGE_LIGHT, 170))
    check_pts = [(bcx - 9 * s, bcy), (bcx - 2 * s, bcy + 7 * s), (bcx + 10 * s, bcy - 7 * s)]
    bg.line(check_pts, fill=rgba(WHITE), width=5 * s, joint="curve")
    for x, y in check_pts:
        rr = int(2.5 * s)
        bg.ellipse((x - rr, y - rr, x + rr, y + rr), fill=rgba(WHITE))
    img.alpha_composite(badge_gloss)

    img = add_shadow(img).resize((128, 128), Image.Resampling.LANCZOS)
    out = OUT_DIR / "todos.png"
    img.save(out)
    print(out)


def draw_canvas():
    s = SCALE
    img = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))

    def diamond(cx, cy, rx, ry):
        return [(cx, cy - ry), (cx + rx, cy), (cx, cy + ry), (cx - rx, cy)]

    def paint_layer(cy, fill, deep, light, is_top=False):
        cx = 64 * s
        rx = 44 * s
        ry = 22 * s
        thick = 7 * s
        out_w = 4 * s

        layer = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
        d = ImageDraw.Draw(layer)
        pts_top = diamond(cx, cy, rx, ry)
        for dy in range(0, thick + 1, s):
            pts = diamond(cx, cy + dy, rx + out_w, ry + int(out_w * 0.65))
            d.polygon(pts, fill=rgba(OUTLINE))
        for dy in range(thick, 0, -s):
            d.polygon(diamond(cx, cy + dy, rx, ry), fill=rgba(deep))
        d.polygon(pts_top, fill=rgba(fill))

        hl = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
        hd = ImageDraw.Draw(hl)
        hd.polygon(
            [
                (cx, cy - ry + 4 * s),
                (cx - rx + 12 * s, cy - 1 * s),
                (cx - rx + 20 * s, cy + 2 * s),
                (cx, cy - ry + 10 * s),
            ],
            fill=rgba(light, 210),
        )
        if is_top:
            hd.polygon(
                [
                    (cx + 2 * s, cy - ry + 6 * s),
                    (cx + rx - 18 * s, cy - 2 * s),
                    (cx + rx - 24 * s, cy + 1 * s),
                    (cx + 2 * s, cy - ry + 11 * s),
                ],
                fill=rgba(WHITE, 90),
            )
        layer.alpha_composite(hl)
        return layer

    img.alpha_composite(paint_layer(84 * s, BLUE, BLUE_DEEP, BLUE_LIGHT, is_top=False))
    img.alpha_composite(paint_layer(62 * s, BLUE, BLUE_DEEP, BLUE_LIGHT, is_top=False))
    img.alpha_composite(paint_layer(40 * s, ORANGE, ORANGE_DEEP, ORANGE_LIGHT, is_top=True))

    img = add_shadow(img).resize((128, 128), Image.Resampling.LANCZOS)
    out = OUT_DIR / "canvas.png"
    img.save(out)
    print(out)


if __name__ == "__main__":
    draw_todos()
    draw_canvas()
