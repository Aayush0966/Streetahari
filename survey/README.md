# survey

Street-photo tagging (plan §8). Runs in the pipeline's Python environment:

```bash
cd pipeline && uv run python ../survey/extract_frames.py
```

Raw video and frames go in `survey/data/` (git-ignored). Never commit unblurred imagery.
