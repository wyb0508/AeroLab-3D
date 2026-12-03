"""Extract wall-cell Cp and integrate streamlines in the final volume velocity field."""

import gzip
import itertools
import json

import numpy as np
import vtk
from vtk.util.numpy_support import vtk_to_numpy


def export_fields(root, job_id, manifest, iteration):
    marker = root / "case.foam"
    marker.touch()
    reader = vtk.vtkOpenFOAMReader()
    reader.SetFileName(str(marker))
    reader.SetCreateCellToPoint(False)
    reader.UpdateInformation()
    times = reader.GetTimeValues()
    if times is None or iteration not in vtk_to_numpy(times):
        raise ValueError("最终场时间与求解迭代不匹配")
    reader.EnableAllPatchArrays()
    reader.EnableAllCellArrays()
    reader.UpdateTimeStep(float(iteration))
    data = reader.GetOutput()
    internal = None
    pts, tris, coefficients = [], [], []
    patches = {p["name"] for p in manifest["patches"]}
    visited = set()
    speed = manifest["setup"]["boundary"]["windKmh"] / 3.6
    point_offset = 0
    it = data.NewIterator()
    it.VisitOnlyLeavesOn()
    it.InitTraversal()
    while not it.IsDoneWithTraversal():
        block = it.GetCurrentDataObject()
        info = it.GetCurrentMetaData()
        name = info.Get(vtk.vtkCompositeDataSet.NAME()) if info else ""
        if name == "internalMesh":
            internal = block
        elif name in patches and block.GetNumberOfCells():
            filt = vtk.vtkTriangleFilter()
            filt.SetInputData(block)
            filt.Update()
            surface = filt.GetOutput()
            points = vtk_to_numpy(surface.GetPoints().GetData())
            faces = vtk_to_numpy(surface.GetPolys().GetConnectivityArray()).reshape(
                -1, 3
            )
            p = vtk_to_numpy(surface.GetCellData().GetArray("p")).reshape(-1)
            if len(p) != len(faces):
                raise ValueError("壁面压力与面元数量不一致")
            pts.append(points)
            tris.append(faces + point_offset)
            coefficients.append(
                2 * p / speed**2
            )  # kinematic gauge pressure at wall; outlet reference = 0
            point_offset += len(points)
            visited.add(name)
        it.GoToNextItem()
    if internal is None or not pts or visited != patches:
        raise ValueError(
            "求解网格缺少壁面分区或体网格：" + ", ".join(sorted(patches - visited))
        )
    cp = np.concatenate(coefficients)
    if not np.isfinite(cp).all():
        raise ValueError("求解压力含有非有限值")
    c2p = vtk.vtkCellDataToPointData()
    c2p.SetInputData(internal)
    c2p.Update()
    grid = c2p.GetOutput()
    grid.GetPointData().SetActiveVectors("U")
    seeds = vtk.vtkPoints()
    yaw = np.deg2rad(manifest["setup"]["boundary"]["yawDeg"])
    for y in [0.05, 0.16, 0.36, 0.62, 0.93, 1.22]:
        for z in np.linspace(-1.35, 1.35, 17):
            seeds.InsertNextPoint(-1.6, y, z - 1.6 * np.tan(yaw))
    source = vtk.vtkPolyData()
    source.SetPoints(seeds)
    trace = vtk.vtkStreamTracer()
    trace.SetInputData(grid)
    trace.SetSourceData(source)
    trace.SetIntegratorTypeToRungeKutta4()
    trace.SetIntegrationDirectionToForward()
    trace.SetIntegrationStepUnit(vtk.vtkStreamTracer.LENGTH_UNIT)
    trace.SetInitialIntegrationStep(0.045)
    trace.SetMaximumPropagation(manifest["setup"]["vehicle"]["wheelbaseM"] + 4.2)
    trace.SetMaximumNumberOfSteps(800)
    trace.SetTerminalSpeed(1e-5)
    trace.Update()
    flow = trace.GetOutput()
    lines = []
    if flow.GetNumberOfLines():
        xyz = vtk_to_numpy(flow.GetPoints().GetData())
        vel = vtk_to_numpy(flow.GetPointData().GetArray("U"))
        packed = np.column_stack([xyz, np.linalg.norm(vel, axis=1)])
        lineset = flow.GetLines()
        offsets = vtk_to_numpy(lineset.GetOffsetsArray())
        indices = vtk_to_numpy(lineset.GetConnectivityArray())
        lines = [
            packed[indices[a:b]].round(5).ravel().tolist()
            for a, b in itertools.pairwise(offsets)
            if b - a > 1
        ]
    if not lines:
        raise ValueError("无法从最终 U 场积分出流线")
    report = {
        "jobId": job_id,
        "geometrySha256": manifest["sha256"],
        "setup": manifest["setup"],
        "iteration": iteration,
        "cpRange": [float(cp.min()), float(cp.max())],
        "points": np.concatenate(pts).astype(float).round(6).ravel().tolist(),
        "triangles": np.concatenate(tris).ravel().tolist(),
        "cp": cp.astype(float).round(6).tolist(),
        "lines": lines,
    }
    temp = root / "fields.tmp.gz"
    with gzip.open(temp, "wt", compresslevel=5) as f:
        json.dump(report, f, allow_nan=False, separators=(",", ":"))
    temp.replace(root / "fields.json.gz")
    return len(cp), len(lines)
