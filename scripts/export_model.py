"""Convert the dart-sense YOLOv8 weights to ONNX for the browser.

Usage: python scripts/export_model.py path/to/weights.pt public/model/darts.onnx
Needs: pip install ultralytics onnx onnxslim

The .pt file is a pickle, so it is loaded with weights_only=True and an explicit
allowlist: anything outside these known classes raises instead of executing.
"""
import collections
import os
import sys

os.environ.setdefault("YOLO_OFFLINE", "true")

import onnx
import onnxslim
import torch
from torch import nn
from ultralytics.nn.modules import block, conv, head
from ultralytics.nn.tasks import DetectionModel
from ultralytics.utils import IterableSimpleNamespace
from ultralytics.utils.loss import BboxLoss, v8DetectionLoss
from ultralytics.utils.tal import TaskAlignedAssigner

SIZE = 800  # the size the model was trained at
EXPECTED = {0: "20", 1: "3", 2: "11", 3: "6", 4: "dart", 5: "9", 6: "15"}
ALLOWED = [
    set, collections.OrderedDict, torch.Size, torch.device,
    nn.SiLU, nn.BatchNorm2d, nn.ModuleList, nn.Sequential, nn.Conv2d,
    nn.BCEWithLogitsLoss, nn.MaxPool2d, nn.Upsample,
    block.Bottleneck, block.C2f, block.DFL, block.SPPF, conv.Concat, conv.Conv,
    head.Detect, DetectionModel, IterableSimpleNamespace,
    BboxLoss, v8DetectionLoss, TaskAlignedAssigner,
]


def main(src: str, dst: str) -> None:
    with torch.serialization.safe_globals(ALLOWED):
        ckpt = torch.load(src, map_location="cpu", weights_only=True)
    model = (ckpt.get("ema") or ckpt["model"]).float().eval()
    print("classes:", model.names, "| trained at:", ckpt.get("train_args", {}).get("imgsz"))
    if dict(model.names) != EXPECTED:
        sys.exit(f"unexpected classes, src/detect.ts assumes {EXPECTED}")
    model.criterion = None
    model.fuse(verbose=False)
    for m in model.modules():
        if isinstance(m, head.Detect):
            m.export, m.format, m.dynamic = True, "onnx", False
        elif isinstance(m, block.C2f):
            m.forward = m.forward_split
    x = torch.zeros(1, 3, SIZE, SIZE)
    model(x)
    os.makedirs(os.path.dirname(dst) or ".", exist_ok=True)
    torch.onnx.export(model, x, dst, opset_version=17, dynamo=False,
                      input_names=["images"], output_names=["output"])
    onnx.save(onnxslim.slim(onnx.load(dst)), dst)
    print("wrote", dst, os.path.getsize(dst), "bytes")


if __name__ == "__main__":
    main(*sys.argv[1:3])
