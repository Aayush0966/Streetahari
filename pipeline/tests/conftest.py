import importlib.util
import sys
from pathlib import Path

PIPELINE_DIR = Path(__file__).resolve().parent.parent


def load_step(filename: str, name: str):
    """Import a numbered step script (e.g. 01_fetch_osm.py) as a module."""
    spec = importlib.util.spec_from_file_location(name, PIPELINE_DIR / filename)
    module = importlib.util.module_from_spec(spec)
    sys.modules[name] = module  # needed for dataclasses
    spec.loader.exec_module(module)
    return module
