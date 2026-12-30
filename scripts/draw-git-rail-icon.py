"""Draw the 2.5D Git rail icon to match the existing blue rail set."""

from PIL import Image, ImageDraw, ImageFilter

OUT = r"C:\Codeing\DedsiAiDesktop\src\assets\rail\git.png"
SCALE = 4
SIZE = 128 * SCALE


def rgba(rgb, a=255):
    return (*rgb, a)


BLUE = (36, 128, 250)
BLUE_DEEP = (14, 82, 198)
BLUE_LIGHT = (132, 196, 255)
OUTLINE = (8, 58, 158)
ORANGE = (244, 160, 58)
ORANGE_DEEP = (206, 112, 24)
ORANGE_LIGHT = (255, 206, 120)


def blob(draw, box, fill):
    draw.ellipse(box, fill=fill)


def capsule(draw, a, b, width, fill):
    draw.line([a, b], fill=fill, width=width)
    r = width // 2
    for x, y in (a, b):
        draw.ellipse((x - r, y - r, x + r, y + r), fill=fill)


def main():
    img = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    s = SCALE
    stem = ((48 * s, 34 * s), (48 * s, 96 * s))
    bend = [(48 * s, 64 * s), (68 * s, 64 * s), (84 * s, 52 * s)]
    nodes = [(48 * s, 34 * s), (48 * s, 96 * s), (86 * s, 50 * s)]
    radius = 18 * s
    bar = 16 * s

    def paint(target, grow, shift, fills):
        d = ImageDraw.Draw(target)
        dx, dy = shift
        capsule(d, (stem[0][0] + dx, stem[0][1] + dy), (stem[1][0] + dx, stem[1][1] + dy), bar + grow, fills["bar"])
        pts = [(x + dx, y + dy) for x, y in bend]
        d.line(pts, fill=fills["bar"], width=bar + grow, joint="curve")
        for x, y in pts:
            blob(d, (x - (bar + grow) // 2, y - (bar + grow) // 2, x + (bar + grow) // 2, y + (bar + grow) // 2), fills["bar"])
        for i, (x, y) in enumerate(nodes):
            r = radius + grow // 2
            blob(d, (x + dx - r, y + dy - r, x + dx + r, y + dy + r), fills["node"][i])

    outline = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    paint(outline, 7 * s, (0, 0), {"bar": rgba(OUTLINE), "node": [rgba(OUTLINE)] * 3})
    img.alpha_composite(outline)

    shade = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    paint(shade, 0, (2 * s, 3 * s), {"bar": rgba(BLUE_DEEP), "node": [rgba(BLUE_DEEP), rgba(BLUE_DEEP), rgba(ORANGE_DEEP)]})
    img.alpha_composite(shade)

    body = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    paint(body, 0, (0, 0), {"bar": rgba(BLUE), "node": [rgba(BLUE), rgba(BLUE), rgba(ORANGE)]})
    img.alpha_composite(body)

    gloss = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    g = ImageDraw.Draw(gloss)
    g.line([(48 * s, 42 * s), (48 * s, 78 * s)], fill=rgba(BLUE_LIGHT, 180), width=4 * s)
    for i, (x, y) in enumerate(nodes):
        light = ORANGE_LIGHT if i == 2 else BLUE_LIGHT
        g.ellipse((x - 11 * s, y - 13 * s, x + 6 * s, y + 2 * s), fill=rgba(light, 210))
        g.ellipse((x - 7 * s, y - 11 * s, x - 1 * s, y - 5 * s), fill=(255, 255, 255, 220))
    img.alpha_composite(gloss)

    img = img.filter(ImageFilter.GaussianBlur(radius=1.1))
    img = img.resize((128, 128), Image.Resampling.LANCZOS)
    img.save(OUT)
    print(OUT)


if __name__ == "__main__":
    main()
