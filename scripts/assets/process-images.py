"""Prepare generated artwork for the web: trims, resizes and converts to WebP into assets/img.
   uv run --with pillow python scripts/assets/process-images.py"""
from PIL import Image, ImageChops, ImageFilter
import os
SRC, DST = "assets/gen", "assets/img"
os.makedirs(DST, exist_ok=True)

def trim_white(im, thresh=238, pad=0.04):
    rgb = im.convert("RGB")
    bg = Image.new("RGB", rgb.size, (255, 255, 255))
    diff = ImageChops.difference(rgb, bg).convert("L").point(lambda v: 255 if v > 255 - thresh else 0)
    box = diff.getbbox() or (0, 0, *rgb.size)
    w, h = box[2] - box[0], box[3] - box[1]
    p = int(max(w, h) * pad)
    return rgb.crop((max(0, box[0] - p), max(0, box[1] - p), min(rgb.width, box[2] + p), min(rgb.height, box[3] + p)))

def fit(im, size):
    im = im.copy(); im.thumbnail((size, size), Image.LANCZOS); return im

def save(im, name, q=86):
    path = f"{DST}/{name}.webp"; im.save(path, "WEBP", quality=q, method=6)
    print(path, im.size, os.path.getsize(path) >> 10, "KB")

for n in ["tile-bird", "flower-plum", "flower-orchid", "flower-chrysanthemum", "flower-bamboo",
          "season-spring", "season-summer", "season-autumn", "season-winter"]:
    save(fit(trim_white(Image.open(f"{SRC}/{n}.png")), 640), n, 90)
for n in ["crane", "fox", "tiger", "tortoise", "redpanda", "owl", "cat", "rabbit"]:
    save(fit(Image.open(f"{SRC}/portrait-{n}.png").convert("RGB"), 512), f"portrait-{n}", 84)
# The people around the table, from the head to the waist: the table or a fade hides the rest.
def seated(im, waist=0.9):
    im = im.convert("RGBA")
    left, top, right, _ = im.getchannel("A").point(lambda v: 255 if v > 24 else 0).getbbox()
    top = max(0, top - 14); bottom = int(im.height * waist)
    side = max(bottom - top, right - left)
    x = (left + right - side) // 2
    out = Image.new("RGBA", (side, side)); out.paste(im, (-x, side - bottom)); return out
for n in ["crane", "fox", "tiger", "tortoise", "redpanda", "owl", "cat", "rabbit", "chair"]:
    save(fit(seated(Image.open(f"{SRC}/figure-{n}.png")), 600), f"figure-{n}", 82)
save(Image.open(f"{SRC}/title-keyart.png").convert("RGB"), "title-keyart", 84)
save(fit(Image.open(f"{SRC}/backdrop.png").convert("RGB"), 1600), "backdrop", 80)
# The rooms sit behind a sharp table, so they are softened a little, as a lens would.
for n in ["teahouse", "morning", "night", "winter"]:
    save(Image.open(f"{SRC}/room-{n}.png").convert("RGB").filter(ImageFilter.GaussianBlur(1.6)), f"room-{n}", 78)
