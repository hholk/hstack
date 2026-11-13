#!/usr/bin/env python3
"""Apply hstack's mixed-media extension to the imported Animatic skill."""
import shutil
from pathlib import Path


def apply_animatic_media(skill: Path) -> None:
    source = Path(__file__).resolve().parents[1] / "curation" / "animatic"
    shutil.copytree(source, skill, dirs_exist_ok=True)
    path = skill / "SKILL.md"
    text = path.read_text().replace(
        'An **animatic** is a run of **moments**, each one still frame held while its one spoken line plays.',
        'An **animatic** is a run of narrated **moments**: real screenshots, short interaction recordings and content-driven animated infographics.',
    )
    text = text.replace('a narrated video of still frames.', 'a narrated video combining screenshots, interaction clips and animated infographics.')
    text = text.replace(
        "The repo's choice of tools lives in `docs/agents/animatic.md`, written by the `setup-animatic` skill. Read it.",
        "Read `docs/agents/animatic.md` when the repo has one; otherwise read the machine's toolchain at `~/.config/animatic/config.md`.",
    )
    text = text.replace('**No config** (or no repo):', '**Neither config exists**:')
    text = text.replace('An entry takes one of `"frame"`', 'For `"video"` and `"animation"` entries, use [mixed media](MEDIA.md). A static entry takes one of `"frame"`')
    text = text.replace('every moment on screen from its start to its end and matching its PNG', 'each static or moving moment against its source at the start, middle and end')
    pointer = 'Read [mixed media](MEDIA.md) when choosing visuals and building the video. Use actual screenshots for static UI, real recordings for UX interactions, and animated infographics to explain sourced relationships or changes.\n\n'
    if pointer not in text:
        anchor = '## 2. Gather the source\n\n'
        if anchor not in text:
            raise ValueError('Animatic source-gathering section changed; review the media extension')
        text = text.replace(anchor, anchor + pointer, 1)
    text = text.replace('node <skill>/scripts/animatic.mjs build storyboard.json', 'node <skill>/scripts/build-media.mjs storyboard.json')
    text = text.replace('Done when `build` ends with `no warnings`.', 'Done when the layout build has no warnings and mixed-media source-frame verification passes.')
    path.write_text(text)


if __name__ == '__main__':
    import sys
    apply_animatic_media(Path(sys.argv[1]).resolve())
