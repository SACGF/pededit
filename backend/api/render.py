"""The render API's bridge to Node (#38).

The SVG figure and PED reading are TypeScript (`frontend/src/io/`), so the
server runs them as a program: `frontend/src/io/render/cli.ts`, built into one
file by `npm -w frontend run build` (`frontend/vite.render.config.ts`). Each
call is `node <render_script> <mode> <options JSON>` with the input on stdin
and the answer on stdout. Exit 3 means the input was refused and stdout says
why, for the caller. See `render()` for what each failure answers.

Nothing here logs pedigree content: the input, stdout and stderr all can hold
it (names, PED IDs), so a log line has the mode and the exit code only.
"""

import json
import logging
import subprocess
from dataclasses import dataclass
from pathlib import Path

from django.conf import settings

logger = logging.getLogger(__name__)

# The exit code `cli.ts` uses for input it refuses.
REFUSED = 3

# V8's heap limit for one render, in MB. A 1 MB PED file needs well under
# 100; the limit keeps a pathological input from taking the box's memory.
NODE_HEAP_MB = 512


@dataclass
class Rendered:
    """What the program printed: the answer, or with `refused` the reasons."""

    body: bytes
    refused: bool = False

    def reasons(self):
        try:
            data = json.loads(self.body)
        except ValueError:
            return {"detail": "The input was refused."}
        return {"detail": data.get("error", "The input was refused."), "issues": data.get("issues", [])}


class RenderUnavailable(Exception):
    """Node or the built script is missing: 503."""


class RenderTimeout(Exception):
    """The render ran past `render_timeout_seconds`: 504."""


class RenderFailed(Exception):
    """The program crashed: 500."""


def available():
    return Path(settings.RENDER_SCRIPT).is_file()


def render(mode, data, options=None):
    """Run the program in `mode` on `data` (bytes). Raises RenderUnavailable,
    RenderTimeout or RenderFailed; returns Rendered, refused or not."""
    if not available():
        logger.warning("render: script not found, render API unavailable")
        raise RenderUnavailable()
    args = [
        settings.RENDER_NODE,
        f"--max-old-space-size={NODE_HEAP_MB}",
        settings.RENDER_SCRIPT,
        mode,
        json.dumps(options or {}),
    ]
    try:
        proc = subprocess.run(
            args, input=data, capture_output=True, timeout=settings.RENDER_TIMEOUT_SECONDS, check=False,
        )
    except FileNotFoundError:
        logger.warning("render: node not found, render API unavailable")
        raise RenderUnavailable()
    except subprocess.TimeoutExpired:
        # subprocess.run has killed the process.
        logger.warning("render: %s timed out", mode)
        raise RenderTimeout()
    if proc.returncode == 0:
        return Rendered(proc.stdout)
    if proc.returncode == REFUSED:
        return Rendered(proc.stdout, refused=True)
    logger.error("render: %s failed with exit code %d", mode, proc.returncode)
    raise RenderFailed()
