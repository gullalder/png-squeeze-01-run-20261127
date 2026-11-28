# Practice validation

Tested with Node 22.21.1 on the kit's eight practice instances.

| Instance | fixed-paeth bytes | Entry bytes |
| --- | ---: | ---: |
| i001 | 25,099 | 12,496 |
| i002 | 59,994 | 60,788 |
| i003 | 107,297 | 109,132 |
| i004 | 159,860 | 114,909 |
| i005 | 30,157 | 16,553 |
| i006 | 203,550 | 185,443 |
| i007 | 78,176 | 78,290 |
| i008 | 44,018 | 28,425 |
| Total | 708,151 | 606,036 |

The entry saves 14.42% overall. The unmodified kit scorer reports 646,389 points versus the house baseline's 420,399; both answer all eight instances and pass.

Each output was decoded using the kit's own `program/scorer/checker/png.mjs` and its entire RGBA buffer compared against the decoded input, including all colour channels beneath transparent pixels. All eight comparisons were exact.

Two complete entry runs produced byte-identical directory trees (`diff -r` exited 0). Bash `time` measured 3.263 seconds for the first run and 3.203 seconds for the second, with 3.166 seconds of user CPU for the second. The encoder processes instances sequentially with bounded filter work, one adaptive deflate per image and one additional unfiltered candidate only for palette images. It never reads a clock.

Practice outputs and scorer artifacts are outside the entry repository. The entry uses only Node built-ins and ships no kit code, image data, or dependencies.
