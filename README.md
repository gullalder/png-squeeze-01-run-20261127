# Screenshot Squeeze

A deterministic, lossless PNG encoder for make.fun's screenshot compression bounty. It reduces colour types, builds exact RGBA palettes, selects PNG filters per row, and compresses with Node's level-9 zlib. Transparent pixels retain every colour channel.

Run with Node 22.18 or later, without dependencies:

```
MAKEFUN_INPUT_DIR=/path/to/input MAKEFUN_OUTPUT_DIR=/path/to/output node main.ts
```

Defaults are `/input` and `/output`. Each input directory's `image.png` becomes an output directory's `image.png`.
