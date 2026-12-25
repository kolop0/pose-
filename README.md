# Belal Pose (Ideogram 4.6)

ComfyUI node: scan the pose of a reference image, fit it to the source body, edit it by hand.

## Install
Copy this folder to `ComfyUI/custom_nodes/`, run `pip install controlnet_aux`, restart.
Needs ComfyUI 0.48.0 or newer for Ideogram 4.6.

## Wiring (in the official Ideogram 4.6 edit template)
1. `source` -> the image being edited (first reference).
2. `pose` -> VAE Encode -> a second Set Reference Latent node, chained after the first.
3. `prompt` -> the text prompt input.

## Roadmap
- [x] Scan and manual pose editing
- [ ] Animation keyframes
- [ ] Skin
