import logging
from pathlib import Path
from typing import Any

import numpy as np
import trimesh

logger = logging.getLogger(__name__)


def _scene_to_single_mesh(loaded: trimesh.Scene | trimesh.Trimesh) -> trimesh.Trimesh:
    if isinstance(loaded, trimesh.Trimesh):
        return loaded.copy()
    geometries = [
        geom.copy()
        for geom in loaded.geometry.values()
        if isinstance(geom, trimesh.Trimesh) and len(geom.vertices) > 0
    ]
    if not geometries:
        raise ValueError("Generated 3D file contains no mesh geometry")
    if len(geometries) == 1:
        return geometries[0]
    return trimesh.util.concatenate(geometries)


def process_and_export_mesh(
    source_glb_path: Path,
    output_dir: Path,
    estimated_dimensions_cm: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Repair geometry, normalize & scale for 3D printing, and export GLB, OBJ, and STL."""
    output_dir.mkdir(parents=True, exist_ok=True)

    loaded = trimesh.load(source_glb_path, force="scene")
    glb_out = output_dir / "model.glb"
    obj_out = output_dir / "model.obj"
    stl_out = output_dir / "model.stl"

    # Keep textured scene as GLB (copy or re-export cleanly)
    if source_glb_path.resolve() != glb_out.resolve():
        loaded.export(glb_out, file_type="glb")

    mesh = _scene_to_single_mesh(loaded)

    # Clean & repair mesh for 3D printing
    mesh.process(validate=True)
    try:
        trimesh.repair.fill_holes(mesh)
        trimesh.repair.fix_normals(mesh)
    except Exception as exc:
        logger.debug("Non-fatal mesh repair notice: %s", exc)

    # Center XY and rest bottom on Z=0 for slicer compatibility
    bounds = mesh.bounds
    center_xy = [(bounds[0][0] + bounds[1][0]) / 2.0, (bounds[0][1] + bounds[1][1]) / 2.0, bounds[0][2]]
    mesh.apply_translation([-center_xy[0], -center_xy[1], -center_xy[2]])

    # Scale to real-world millimeters for STL export based on estimated_dimensions_cm
    extents = mesh.extents
    max_extent = float(np.max(extents)) if len(extents) == 3 else 1.0
    if max_extent <= 0:
        max_extent = 1.0

    target_max_cm = 12.0
    if estimated_dimensions_cm:
        try:
            vals = [
                float(estimated_dimensions_cm.get("width", 0)),
                float(estimated_dimensions_cm.get("height", 0)),
                float(estimated_dimensions_cm.get("depth", 0)),
            ]
            if max(vals) > 0:
                target_max_cm = max(vals)
        except (TypeError, ValueError):
            pass

    # Export OBJ at normalized studio scale
    mesh.export(obj_out, file_type="obj")

    # Scale printable STL in millimeters (1 cm = 10 mm)
    stl_mesh = mesh.copy()
    scale_mm = (target_max_cm * 10.0) / max_extent
    stl_mesh.apply_scale(scale_mm)
    stl_mesh.export(stl_out, file_type="stl")

    cm_extents = stl_mesh.extents / 10.0
    volume_cm3 = 0.0
    try:
        if stl_mesh.is_watertight:
            volume_cm3 = abs(float(stl_mesh.volume)) / 1000.0
    except Exception:
        volume_cm3 = 0.0

    return {
        "glb_path": str(glb_out),
        "obj_path": str(obj_out),
        "stl_path": str(stl_out),
        "mesh_stats": {
            "vertices": int(len(mesh.vertices)),
            "faces": int(len(mesh.faces)),
            "is_watertight": bool(stl_mesh.is_watertight),
            "bounding_box_cm": {
                "width": round(float(cm_extents[0]), 2),
                "height": round(float(cm_extents[2]), 2),
                "depth": round(float(cm_extents[1]), 2),
            },
            "volume_cm3": round(volume_cm3, 2),
            "file_sizes_kb": {
                "glb": round(glb_out.stat().st_size / 1024, 1),
                "obj": round(obj_out.stat().st_size / 1024, 1),
                "stl": round(stl_out.stat().st_size / 1024, 1),
            },
        },
    }
