import json, math
import numpy as np
import torch
from PIL import Image, ImageDraw, ImageOps
from aiohttp import web
from server import PromptServer
import folder_paths

# parent -> child, parents always come first
BONES = [(1,0),(1,2),(2,3),(3,4),(1,5),(5,6),(6,7),(1,8),(8,9),(9,10),
         (1,11),(11,12),(12,13),(0,14),(14,16),(0,15),(15,17)]
COLORS = [(255,0,0),(255,85,0),(255,170,0),(255,255,0),(170,255,0),(85,255,0),
          (0,255,0),(0,255,85),(0,255,170),(0,255,255),(0,170,255),(0,85,255),
          (0,0,255),(85,0,255),(170,0,255),(255,0,255),(255,0,170),(255,0,85)]
_detector = None

def load(name):
    img = Image.open(folder_paths.get_annotated_filepath(name))
    return ImageOps.exif_transpose(img).convert("RGB")

def detect(img):
    """Largest person as 18 pixel points (None = not found)."""
    global _detector
    if _detector is None:
        from controlnet_aux import OpenposeDetector
        _detector = OpenposeDetector.from_pretrained("lllyasviel/Annotators")
    poses = _detector.detect_poses(np.array(img))
    people = [[None if k is None else (k.x * img.width, k.y * img.height)
               for k in p.body.keypoints] for p in poses]
    if not people:
        raise ValueError("no person found")
    def area(p):
        xs, ys = zip(*[q for q in p if q])
        return (max(xs) - min(xs)) * (max(ys) - min(ys))
    return max(people, key=area)

def retarget(src, ref):
    """Reference bone directions + source bone lengths."""
    ratios = [math.dist(src[a], src[b]) / math.dist(ref[a], ref[b])
              for a, b in BONES
              if src[a] and src[b] and ref[a] and ref[b] and math.dist(ref[a], ref[b]) > 1]
    scale = float(np.median(ratios)) if ratios else 1.0
    if not src[1] or not ref[1]:
        raise ValueError("neck/shoulders must be visible in both images")
    out = [None] * 18
    out[1] = src[1]
    for a, b in BONES:
        if not (out[a] and ref[a] and ref[b]):
            continue
        dx, dy = ref[b][0] - ref[a][0], ref[b][1] - ref[a][1]
        ref_len = math.hypot(dx, dy) or 1.0
        length = math.dist(src[a], src[b]) if src[a] and src[b] else ref_len * scale
        out[b] = (out[a][0] + dx / ref_len * length, out[a][1] + dy / ref_len * length)
    return out

@PromptServer.instance.routes.post("/pose_transfer/scan")
async def scan(request):
    try:
        data = await request.json()
        src_img = load(data["source"])
        pts = retarget(detect(src_img), detect(load(data["reference"])))
        w, h = src_img.size
        joints = [{"x": p[0] / w, "y": p[1] / h, "on": True} if p
                  else {"x": 0.05 + i * 0.05, "y": 0.05, "on": False}
                  for i, p in enumerate(pts)]
        return web.json_response({"joints": joints})
    except Exception as e:
        return web.json_response({"error": str(e)}, status=400)

def render(joints, w, h):
    canvas = Image.new("RGB", (w, h), "black")
    d = ImageDraw.Draw(canvas)
    r = max(3, round(min(w, h) / 120))
    pts = [(j["x"] * w, j["y"] * h) if j["on"] else None for j in joints]
    for i, (a, b) in enumerate(BONES):
        if pts[a] and pts[b]:
            d.line([pts[a], pts[b]], fill=tuple(int(c * .6) for c in COLORS[i]), width=r * 2)
    for i, p in enumerate(pts):
        if p:
            d.ellipse([p[0]-r, p[1]-r, p[0]+r, p[1]+r], fill=COLORS[i])
    return canvas

def tensor(img):
    return torch.from_numpy(np.array(img).astype(np.float32) / 255.0)[None,]

class BelalPose:
    CATEGORY = "BelalPose"
    RETURN_TYPES = ("IMAGE", "IMAGE", "STRING")
    RETURN_NAMES = ("source", "pose", "prompt")
    FUNCTION = "run"

    @classmethod
    def INPUT_TYPES(cls):
        return {"required": {"pose_data": ("STRING", {"default": ""})},
                "optional": {"extra_prompt": ("STRING", {"multiline": True, "default": ""})}}

    def run(self, pose_data, extra_prompt=""):
        if not pose_data:
            raise ValueError("Upload both images and press Scan first")
        data = json.loads(pose_data)
        if not data.get("joints"):
            raise ValueError("Press Scan first")
        src = load(data["source"])
        prompt = ("Change the pose of the person in the first image to match the pose skeleton "
                  "in the second image. Keep the same face, hair, clothing, body proportions, "
                  "background, lighting and art style. Do not draw the skeleton. " + extra_prompt).strip()
        return (tensor(src), tensor(render(data["joints"], *src.size)), prompt)

NODE_CLASS_MAPPINGS = {"BelalPose": BelalPose}
NODE_DISPLAY_NAME_MAPPINGS = {"BelalPose": "Belal Pose (Ideogram 4.6)"}
WEB_DIRECTORY = "./web"
