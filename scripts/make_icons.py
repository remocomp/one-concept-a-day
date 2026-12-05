"""Draws the app icon: Lumi's face with the light bulb antenna."""
from pathlib import Path
from PIL import Image, ImageDraw

out = Path(__file__).resolve().parent.parent / "app" / "icons"
out.mkdir(parents=True, exist_ok=True)
for size in (192, 512):
    S = 4  # draw large, then shrink for smooth edges
    W = size * S
    s = W / 512
    im = Image.new("RGB", (W, W), "#FFD54A")
    d = ImageDraw.Draw(im)
    d.line([(256 * s, 150 * s), (262 * s, 96 * s)], fill="#5B3FC8", width=int(16 * s))
    d.ellipse([228 * s, 56 * s, 296 * s, 124 * s], fill="#FFF3B0", outline="#E0A800", width=int(8 * s))
    d.ellipse([96 * s, 140 * s, 416 * s, 460 * s], fill="#7B61FF")
    d.ellipse([156 * s, 300 * s, 356 * s, 450 * s], fill="#A898FF")
    for cx in (200, 312):
        d.ellipse([(cx - 36) * s, 236 * s, (cx + 36) * s, 308 * s], fill="#FFFFFF")
        d.ellipse([(cx - 14) * s, 256 * s, (cx + 22) * s, 292 * s], fill="#1D1B2F")
    d.arc([216 * s, 300 * s, 296 * s, 360 * s], start=20, end=160, fill="#1D1B2F", width=int(12 * s))
    im.resize((size, size), Image.LANCZOS).save(out / f"icon-{size}.png")
print("icons written")
