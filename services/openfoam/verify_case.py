"""Independently compare a completed browser result with the persisted OpenFOAM case."""

import argparse
import gzip
import hashlib
import json
import sqlite3
from pathlib import Path

import numpy as np
import vtk
from vtk.util.numpy_support import vtk_to_numpy


def verify(store, job):
    with sqlite3.connect(store / "jobs.sqlite") as database:
        state = json.loads(
            database.execute("SELECT state FROM jobs WHERE id=?", (job,)).fetchone()[0]
        )
        events = [
            json.loads(row[0])
            for row in database.execute(
                "SELECT body FROM events WHERE job=? ORDER BY seq", (job,)
            )
        ]
    assert state["phase"] == "succeeded"
    assert [e["seq"] for e in events] == list(range(1, state["latestSeq"] + 1))
    root = store / job
    manifest = json.loads((root / "input.json").read_text())
    with gzip.open(root / "fields.json.gz", "rt") as f:
        field = json.load(f)
    assert field["jobId"] == job and field["setup"] == manifest["setup"]
    assert (
        field["geometrySha256"]
        == hashlib.sha256((root / "surface.stl").read_bytes()).hexdigest()
    )
    samples = [e["sample"] for e in events if e["type"] == "iteration"]
    assert [v["iteration"] for v in samples] == list(range(1, field["iteration"] + 1))
    assert "Mesh OK." in (root / "log.checkMesh").read_text()
    coeff = np.loadtxt(root / "postProcessing/aero/0/coefficient.dat", ndmin=2)
    np.testing.assert_allclose(
        coeff[-1, [0, 1, 3]],
        [field["iteration"], samples[-1]["cd"], samples[-1]["clDown"]],
        rtol=1e-6,
    )

    # Read native wall p directly at the selected time, independently of the display geometry.
    reader = vtk.vtkOpenFOAMReader()
    reader.SetFileName(str(root / "case.foam"))
    reader.UpdateInformation()
    reader.EnableAllPatchArrays()
    reader.EnableAllCellArrays()
    reader.UpdateTimeStep(field["iteration"])
    iterator = reader.GetOutput().NewIterator()
    iterator.VisitOnlyLeavesOn()
    iterator.InitTraversal()
    native = []
    names = {p["name"] for p in manifest["patches"]}
    while not iterator.IsDoneWithTraversal():
        if iterator.GetCurrentMetaData().Get(vtk.vtkCompositeDataSet.NAME()) in names:
            native.append(
                vtk_to_numpy(
                    iterator.GetCurrentDataObject().GetCellData().GetArray("p")
                )
            )
        iterator.GoToNextItem()
    p = np.concatenate(native)
    speed = manifest["setup"]["boundary"]["windKmh"] / 3.6
    np.testing.assert_allclose(
        field["cpRange"], np.array([p.min(), p.max()]) * (2 / speed**2), rtol=1e-6
    )
    pts = np.array(field["points"]).reshape(-1, 3)
    tris = np.array(field["triangles"]).reshape(-1, 3)
    assert np.isfinite(pts).all() and 0 <= tris.min() and tris.max() < len(pts)
    assert len(tris) == len(field["cp"]) and np.isfinite(field["cp"]).all()
    for line in field["lines"]:
        values = np.array(line).reshape(-1, 4)
        assert len(values) >= 2 and np.isfinite(values).all() and min(values[:, 3]) >= 0
    assert field["lines"]
    print(
        f"{job}: {state['cells']} cells, {len(samples)} iterations, {len(tris)} wall triangles, "
        f"{len(field['lines'])} streamlines; Cp {field['cpRange']}; Cd {samples[-1]['cd']}, CL↓ {samples[-1]['clDown']}"
    )


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("job")
    parser.add_argument("--data", type=Path, default=Path("/data"))
    args = parser.parse_args()
    verify(args.data, args.job)
