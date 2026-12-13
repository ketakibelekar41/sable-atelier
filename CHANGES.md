Drop these files into the project (same paths), then apply the small edits below.

NEW / REPLACED FILES
- src/world/Tools.js                 (replace whole file)
- scripts/optimize-tools.mjs         (new)
- public/models/tools/*.glb          (optimised: 1.6 MB -> 248 KB)
- assets-src/tools/*.glb             (originals)

EDITS
1) package.json  -> scripts:   "optimize:tools": "node scripts/optimize-tools.mjs"
2) src/main.js   -> replace     const tools = new Tools();
                    with        const tools = await Tools.create();
3) src/world/House.js -> in the tree loop change
       box.min.x < 3.8   to   box.min.x < 8.6          (clears foliage in front of the door too)
4) src/style.css -> #scroller { height: 1250vh; ... }
5) src/story/story.js -> replace the KEYS entries from `p: 0.66` to the end with the block in the chat,
   the 'arrival' chapter body, and the chapter `at` values (0.735, 0.815, 0.915, 0.975);
   change both  seg(p, 0.64, 0.7, 'none')  and  interior: seg(p, 0.64, 0.71, 'none')  to  seg(p, 0.66, 0.72, 'none')
