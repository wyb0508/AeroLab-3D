import math
import os
import re
import subprocess

from case import write_case
from fields import export_fields

NUM = r"[-+\d.eE]+"


def command(root, args, observe=lambda line: None):
    last = []
    with (root / ("log." + args[0])).open("w") as log:
        with subprocess.Popen(
            ["stdbuf", "-oL", "-eL", *args],
            cwd=root,
            env={**os.environ, "PWD": str(root)},
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            text=True,
            errors="replace",
        ) as proc:
            try:
                for line in proc.stdout:
                    log.write(line)
                    stripped = line.strip()
                    if stripped:
                        last = (last + [stripped])[-18:]
                        observe(stripped)
            except BaseException:
                proc.kill()
                raise
        if proc.returncode:
            raise RuntimeError(
                args[0]
                + " 退出 "
                + str(proc.returncode)
                + " · "
                + " ".join(last)[:1400]
            )


def solve(root, job_id, m, update):
    def phase(name, text, progress, **data):
        update(
            {"type": "phase", "phase": name, "progress": progress},
            phase=name,
            detail=text,
            progress=progress,
            **data,
        )

    phase("meshing", "导出装配分区，生成背景网格", 0.02)
    write_case(root, m)
    command(root, ["blockMesh"])
    phase("meshing", "snappyHexMesh · 表面细化", 0.09)
    stages = {
        "Snapping phase": (0.29, "贴合赛车壁面"),
        "Removing unreachable parts": (0.21, "移除实体内部单元"),
    }

    def mesh_log(line):
        for term in list(stages):
            if term in line:
                percent, stage = stages.pop(term)
                phase("meshing", "snappyHexMesh · " + stage, percent)

    command(root, ["snappyHexMesh", "-overwrite"], mesh_log)
    phase("meshing", "checkMesh · 检查网格拓扑与质量", 0.34)
    command(root, ["checkMesh"])
    checks = (root / "log.checkMesh").read_text()
    if "Mesh OK." not in checks:
        raise ValueError(
            "checkMesh 未通过 · "
            + " ".join(
                l.strip() for l in checks.splitlines() if "***" in l or "Failed" in l
            )[:720]
        )
    cells = int(re.search(r"\bcells:\s+(\d+)", checks).group(1))
    phase("solving", "simpleFoam · 稳态不可压缩 RANS / k–ω SST", 0.4, cells=cells)
    command(root, ["potentialFoam", "-initialiseUBCs", "-noFunctionObjects"])
    iteration = 0
    converged = False
    residuals = {}
    coeffs = {}

    def sample():
        if not iteration or not residuals:
            return
        event = {
            "type": "iteration",
            "sample": {
                "iteration": iteration,
                "residuals": {
                    k: residuals.get(k)
                    for k in (
                        "momentumX",
                        "momentumY",
                        "momentumZ",
                        "continuity",
                        "p",
                        "k",
                        "omega",
                    )
                },
                "normalization": "方程曲线为每步首次线性求解的初始归一化残差；连续性为最后一次 sum local 误差",
                "clDown": coeffs.get("Cl"),
                "cd": coeffs.get("Cd"),
            },
        }
        update(
            event,
            iteration=iteration,
            progress=0.4 + 0.53 * iteration / m["maxIterations"],
        )

    def solver_log(line):
        nonlocal iteration, converged
        clock = re.fullmatch(r"Time = (\d+)", line)
        if clock:
            sample()
            iteration = int(clock[1])
            residuals.clear()
            coeffs.clear()
        momentum = re.search(
            r"Solving for U([xyz]), Initial residual = (" + NUM + ")", line
        )
        if momentum:
            residuals["momentum" + momentum[1].upper()] = float(momentum[2])
        scalar = re.search(
            r"Solving for (p|k|omega), Initial residual = (" + NUM + ")", line
        )
        if scalar:
            residuals.setdefault(scalar[1], float(scalar[2]))
        continuity = re.search(r"continuity errors : sum local = (" + NUM + ")", line)
        if continuity:
            residuals["continuity"] = float(continuity[1])
        coeff = re.match(r"(Cl|Cd)\s*[:=]\s*(" + NUM + ")", line)
        if coeff:
            coeffs[coeff[1]] = float(coeff[2])
        if "solution converged" in line.lower():
            converged = True
        if any(
            not math.isfinite(x) or abs(x) > 1e9
            for x in [*residuals.values(), *coeffs.values()]
        ):
            raise ValueError("simpleFoam 数值发散")

    command(root, ["simpleFoam"], solver_log)
    sample()
    if (
        not iteration
        or not (root / str(iteration) / "p").exists()
        or not (root / str(iteration) / "U").exists()
    ):
        raise ValueError("未生成最终迭代的 p / U 场")
    phase("postprocessing", "提取壁面 Cp，从最终速度场积分流线", 0.95)
    faces, lines = export_fields(root, job_id, m, iteration)
    stop = "满足 SIMPLE 残差阈值" if converged else "达到迭代上限，未收敛"
    phase(
        "succeeded",
        f"{stop} · {faces:,} 个壁面三角形 · {lines} 条流线",
        1,
        converged=converged,
    )
