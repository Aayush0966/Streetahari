from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path
from typing import Any

import yaml

PIPELINE_DIR = Path(__file__).resolve().parent.parent


@dataclass(frozen=True)
class BBox:
    west: float
    south: float
    east: float
    north: float


@dataclass(frozen=True)
class Config:
    origin_lat: float
    origin_lon: float
    bbox: BBox
    raw: dict[str, Any]

    @property
    def data_dir(self) -> Path:
        return PIPELINE_DIR / self.raw["paths"]["data"]

    @property
    def out_dir(self) -> Path:
        return PIPELINE_DIR / self.raw["paths"]["out"]


def load_config(path: Path | None = None) -> Config:
    path = path or PIPELINE_DIR / "config.yaml"
    raw = yaml.safe_load(path.read_text(encoding="utf-8"))
    return Config(
        origin_lat=float(raw["origin"]["lat"]),
        origin_lon=float(raw["origin"]["lon"]),
        bbox=BBox(**{k: float(v) for k, v in raw["bbox"].items()}),
        raw=raw,
    )
