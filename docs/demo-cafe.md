# Live demo: the café in 3D

`/demo` is a page of the site: Masala Mornings, our sample café, in 3D, with an owner's phone beside it. Change a price or mark a dish sold out on the phone and the TV behind the counter follows. It replaced the low-poly café on a square (D4).

## What a visitor sees

1. The café at night, lit only by the moon. The printed menu board on the wall has stickers over its prices.
2. The TV switches on, its light reaches the wall, then the lamps come up and the camera pulls back slowly.
3. The phone changes three dishes. A chilli spark flies from the button to the TV and the row wipes to its new price. The combo beside the menu shows the true total of its two dishes, and goes when either is sold out.
4. "Look at the TV" moves in close; "Turn the TV off" brings the dark café back. Dragging looks around.

## How the picture is made

The light that never changes is worked out once in Blender and stored in pictures. The light that moves is worked out in the browser.

| Technique | Where |
| --- | --- |
| Procedural modelling | `props.ts`: wall tiles, coffee beans, the glass case's edges, the fan. The rest of the set is built by script in Blender |
| PBR materials | Baked colour, normal, roughness and metal maps on `MeshStandardMaterial` (`surfaces.ts`) |
| Baked bounce light | Three light maps (`warm` lamps, `tv`, `moon`), mixed live, so the TV can light the room by itself |
| Shadow mapping | One lamp's spotlight with a 2048 shadow map (`scene.ts`); all other shadows are in the light maps |
| GPU instancing | Tiles, 1,000 coffee beans and the case edges (`props.ts`) |
| Emissive materials | The TV, the lamp bulbs and the amber strip behind the TV |
| Planar reflections | The polished counter (`reflection.ts`) |
| Volumetric light | Ray-marched cones under the lamps, plus dust and steam (`effects.ts`) |
| Motion blur | The camera's, from depth (`film.ts`), and the fan's, drawn into its blades |
| Colour grading | HDR target, bloom, tone curve, saturation, grain and vignette (`film.ts`) |

All files are in `src/components/demo/cafe`. Pure, tested logic is in `src/features/cafe`: the demo menu and its edits (`menu.ts`), how the lights come up (`lights.ts`) and what the TV shows at a given time (`tv-frame.ts`). The TV is drawn on a canvas from the same loop real TVs run.

## Rules

- **It loads after the page.** The poster is the first paint; three.js and the scene follow. The scene is about 3.0 MB on a computer and 1.5 MB on a phone, which gets half-size maps.
- **It runs only while it is on screen** and the tab is visible. If frames run slow it lowers its resolution, then drops the bloom.
- **Reduced motion:** nothing moves by itself, the camera jumps instead of gliding, and the phone still works.
- **No WebGL, or a file fails:** the lit poster stays, with a line that says so.
- **It never traps the page's scroll.** There is no zoom, and a vertical swipe on a phone scrolls the page.

## Changing the set

`layout.ts` holds the positions the browser shares with the baked room. Moving the counter, the tiles or the TV means baking again.

The bake is a chain of Blender scripts (`web_all.sh`, then `web_pack.py <folder>`). They are kept with the LinkedIn film's source in `videos/source`, which is on the founder's computer and not in git; run them from there with a Python that has Blender's `bpy`, and they write to `web/`. The models and textures are from Poly Haven (CC0); `dl.py` there downloads them. The light maps store the cube root of the light, which keeps the dark walls smooth; `surfaces.ts` turns it back.

After a visible change, capture the four posters again (`poster-dark`, `poster-lit`, each with a `-narrow` one), and name a new folder (`cafe-2`), so browsers don't mix old and new files.

## Not in scope

Sound, guests walking about, and a 3D model of a real shop.
