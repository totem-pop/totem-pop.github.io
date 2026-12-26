# Totem Pop

A free Minecraft fan page. Six PvP players fight in 3D, each in their own style.

Open it through any static server, for example `python3 -m http.server`. There is no build step.

- `models.js`: the player, items, shield and end crystal, built to the game's own sizes, texture layout and hand poses
- `fight.js`: movement, hits, particles and the six styles
- `roster.js`: the players
- `main.js`: camera, scrolling, health bars and the fight picker
- `mc/`: textures from Minecraft: Java Edition 1.21.11
- `skins/`: the players' own skins, from their Minecraft accounts, December 2026
- `lib/three.js`: three.js 0.188 (MIT), trimmed to the parts used here

Not an official Minecraft product. Not approved by or associated with Mojang or Microsoft.
