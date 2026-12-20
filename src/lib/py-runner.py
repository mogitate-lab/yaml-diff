import base64
import datetime
import json
import math
import yaml

def _to_node(v):
    if v is None:
        return {"t": "null", "v": None}
    if isinstance(v, bool):
        return {"t": "bool", "v": v}
    if isinstance(v, int):
        return {"t": "int", "v": str(v)}
    if isinstance(v, float):
        if math.isnan(v):
            return {"t": "float", "v": "NaN"}
        if math.isinf(v):
            return {"t": "float", "v": "+Inf" if v > 0 else "-Inf"}
        if v == 0.0 and math.copysign(1.0, v) < 0:
            return {"t": "float", "v": "-0"}
        return {"t": "float", "v": str(v)}
    if isinstance(v, datetime.datetime):
        return {"t": "datetime", "v": v.isoformat()}
    if isinstance(v, datetime.date):
        return {"t": "date", "v": v.isoformat()}
    if isinstance(v, bytes):
        return {"t": "bytes", "v": base64.b64encode(v).decode("ascii")}
    if isinstance(v, str):
        return {"t": "str", "v": v}
    if isinstance(v, list):
        return {"t": "seq", "v": [_to_node(x) for x in v]}
    if isinstance(v, dict):
        return {"t": "map", "v": [{"k": _to_node(k), "v": _to_node(val)} for k, val in v.items()]}
    return {"t": "str", "v": str(v)}

def parse_pyyaml(src):
    if not src or not src.strip():
        return json.dumps({"ok": True, "docs": []})
    try:
        raw_docs = list(yaml.load_all(src, Loader=yaml.SafeLoader))
        docs = [_to_node(d) for d in raw_docs]
        return json.dumps({"ok": True, "docs": docs})
    except Exception as e:
        return json.dumps({"ok": False, "error": str(e).splitlines()[0]})
