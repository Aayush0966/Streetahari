"""Render the client from the pose of a Street View capture and save the pair.

Each saved row of a gg.py capture run (manifest.csv) has the panorama's position and the
heading, pitch and field of view it was taken with. This script converts that pose to
scene metres, opens the dev client at ``?pose=x,z,heading,pitch,hfov``, screenshots the
canvas at the reference image's size and writes reference-over-render JPEGs to
``survey/reference/comparison-<date>/`` (git-ignored, like the captures).

    npm run dev:client            # in another terminal, serves http://localhost:5173
    python script/compare_pose.py script/landmark_streetview/run-XXXX --landmark gym_planet_oasis
    python script/compare_pose.py RUN --match 02_front_planet --match 03_wide

Reference frames stay local: they are for judging the model, never for textures.
"""

import argparse
import csv
import re
import time
from datetime import date
from pathlib import Path

from PIL import Image, ImageDraw

from gg import scene_xz

ROOT = Path(__file__).resolve().parent.parent
READY_TIMEOUT = 180


def create_driver(width, height, *, headed=False):
    from selenium import webdriver
    from selenium.webdriver.chrome.options import Options

    options = Options()
    if not headed:
        options.add_argument("--headless=new")
    # WebGL in headless Chrome: use the GPU when there is one, else SwiftShader.
    options.add_argument("--enable-unsafe-swiftshader")
    options.add_argument("--ignore-gpu-blocklist")
    options.add_argument("--use-angle=default")
    options.add_argument(f"--window-size={width},{height}")
    options.add_argument("--hide-scrollbars")
    driver = webdriver.Chrome(options=options)
    driver.execute_cdp_cmd(
        "Emulation.setDeviceMetricsOverride",
        {"width": width, "height": height, "deviceScaleFactor": 1, "mobile": False},
    )
    return driver


def pose_rows(run, landmark, matches):
    rows = []
    with (run / "manifest.csv").open(newline="", encoding="utf-8") as handle:
        for row in csv.DictReader(handle):
            if row["status"] != "saved" or not row["filename"]:
                continue
            if landmark and row.get("landmark") != landmark:
                continue
            if matches and not any(m in row["filename"] for m in matches):
                continue
            rows.append(row)
    return rows


RESOLVED_VIEW = re.compile(r"@(-?[\d.]+),(-?[\d.]+),[\d.]+a,([\d.]+)y,([\d.]+)h,([\d.]+)t")


def pose_spec(row, eye):
    """Scene pose of a saved frame. Google's resolved URL is the truth: its `y` is the
    vertical field of view (clamped to 90), `t` the tilt with 90 level."""
    match = RESOLVED_VIEW.search(row.get("resolved_url") or "")
    if match:
        lat, lon, fov, heading, tilt = map(float, match.groups())
        pitch = tilt - 90
    else:
        lat = float(row["actual_lat"] or row["requested_lat"])
        lon = float(row["actual_lon"] or row["requested_lon"])
        heading, pitch = float(row["heading"]), float(row["pitch"])
        fov = min(90.0, float(row["fov"]))
    x, z = scene_xz(lat, lon)
    return f"{x:.2f},{z:.2f},{heading:g},{pitch:g},{fov:g},{eye:g}"


def wait_ready(driver, timeout=READY_TIMEOUT):
    end = time.time() + timeout
    while time.time() < end:
        if driver.execute_script("return document.documentElement.dataset.pose") == "ready":
            return True
        time.sleep(0.5)
    return False


def render(driver, url, spec, first):
    if first:
        driver.get(f"{url}/?pose={spec}")
    else:
        driver.execute_script("window.itahariPose(arguments[0])", spec)
    if not wait_ready(driver):
        raise TimeoutError(f"client never reported data-pose=ready for {spec}")
    # Only the canvas: hide labels, HUD and panels.
    driver.execute_script(
        "document.querySelectorAll('body *').forEach(e => { if (!e.querySelector('canvas')"
        " && e.tagName !== 'CANVAS') e.style.visibility = 'hidden'; });"
    )
    time.sleep(0.4)
    canvas = driver.find_element("css selector", "canvas")
    return canvas.screenshot_as_png


def pair(reference, render_png, out, label):
    from io import BytesIO

    ref = Image.open(reference).convert("RGB")
    ren = Image.open(BytesIO(render_png)).convert("RGB").resize(ref.size)
    sheet = Image.new("RGB", (ref.width, ref.height * 2), (0, 0, 0))
    sheet.paste(ref, (0, 0))
    sheet.paste(ren, (0, ref.height))
    draw = ImageDraw.Draw(sheet)
    for y, text in ((0, f"reference  {label}"), (ref.height, "client render")):
        draw.rectangle((0, y, 9 * len(text) + 10, y + 18), fill=(0, 0, 0))
        draw.text((5, y + 3), text, fill=(255, 230, 0))
    sheet.save(out, quality=86)


def main():
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("run", type=Path, help="capture run folder holding manifest.csv")
    parser.add_argument("--landmark", help="only rows of this landmark id")
    parser.add_argument("--match", action="append", default=[], help="filename substring (repeatable)")
    parser.add_argument("--url", default="http://localhost:5173", help="dev client URL")
    parser.add_argument("--out", type=Path, help="output folder (default survey/reference/comparison-<date>)")
    parser.add_argument("--eye", type=float, default=2.5, help="camera height in metres")
    parser.add_argument("--limit", type=int, default=0, help="stop after this many frames")
    parser.add_argument("--headed", action="store_true", help="show the browser window")
    args = parser.parse_args()

    rows = pose_rows(args.run, args.landmark, args.match)
    if args.limit:
        rows = rows[: args.limit]
    if not rows:
        raise SystemExit("No saved rows match.")
    out = args.out or ROOT / "survey" / "reference" / f"comparison-{date.today().isoformat()}"
    out.mkdir(parents=True, exist_ok=True)

    first_ref = Image.open(args.run / rows[0]["filename"])
    driver = create_driver(*first_ref.size, headed=args.headed)
    try:
        for index, row in enumerate(rows):
            spec = pose_spec(row, args.eye)
            png = render(driver, args.url.rstrip("/"), spec, index == 0)
            name = Path(row["filename"]).stem
            target = out / f"{name}.jpg"
            pair(args.run / row["filename"], png, target, f"{name}  pose={spec}")
            print(target)
    finally:
        driver.quit()


if __name__ == "__main__":
    main()
