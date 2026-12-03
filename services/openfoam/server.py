"""Loopback Docker gateway. Each accepted job owns its case directory and contiguous event log."""

import hashlib
import json
import logging
import os
import shutil
import sqlite3
import uuid
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
from datetime import UTC, datetime
from pathlib import Path

from case import validate
from flask import Flask, jsonify, request, send_file
from waitress import serve
from worker import solve

app = Flask(__name__)
app.config["MAX_CONTENT_LENGTH"] = 25 * 1024 * 1024
store = Path(os.environ.get("AEROLAB_DATA", "/data"))
store.mkdir(exist_ok=True)
executor = ThreadPoolExecutor(max_workers=1)


def now():
    return datetime.now(UTC).isoformat()


def db():
    return sqlite3.connect(store / "jobs.sqlite", timeout=15)


with closing(db()) as conn:
    conn.executescript("""
    PRAGMA journal_mode=WAL;
    CREATE TABLE IF NOT EXISTS jobs (id TEXT PRIMARY KEY, token TEXT UNIQUE, digest TEXT, state TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS events (job TEXT, seq INTEGER, body TEXT, PRIMARY KEY(job,seq));
    """)


def persist(job, event, **changes):
    with closing(db()) as c, c:
        c.execute("BEGIN IMMEDIATE")
        state = json.loads(
            c.execute("SELECT state FROM jobs WHERE id=?", (job,)).fetchone()[0]
        )
        seq = state["latestSeq"] + 1
        event = dict(event, jobId=job, seq=seq, at=now())
        state.update(changes, latestSeq=seq, updatedAt=event["at"])
        c.execute(
            "INSERT INTO events VALUES(?,?,?)",
            (job, seq, json.dumps(event, allow_nan=False)),
        )
        c.execute(
            "UPDATE jobs SET state=? WHERE id=?",
            (json.dumps(state, allow_nan=False), job),
        )


def run(job):
    root = store / job
    try:
        solve(
            root,
            job,
            json.loads((root / "input.json").read_text()),
            lambda e, **v: persist(job, e, **v),
        )
    except Exception as e:
        logging.getLogger(__name__).exception("Job %s failed", job)
        fault = {"code": "INTERNAL", "message": str(e)[:1600], "retryable": False}
        persist(
            job,
            {"type": "error", "fault": fault},
            phase="failed",
            fault=fault,
            detail=fault["message"],
            progress=None,
        )


def fault(code, message, status):
    return jsonify(error={"code": code, "message": message, "retryable": False}), status


@app.get("/api/v1/health")
def health():
    return jsonify(engine="openfoam", release="v1912", ready=True)


@app.post("/api/v1/local-jobs")
def submit():
    try:
        token = str(uuid.UUID(request.headers["Idempotency-Key"]))
        raw = request.files["surface"].read()
        manifest = json.loads(request.form["case"])
        triangles = validate(manifest, raw)
        sha = hashlib.sha256(raw).hexdigest()
        if sha != manifest["sha256"]:
            raise ValueError("几何 SHA-256 不匹配")
        body = json.dumps(manifest, sort_keys=True, allow_nan=False)
        digest = hashlib.sha256(body.encode()).hexdigest()
    except (ValueError, TypeError, KeyError, IndexError, OverflowError) as e:
        return fault("INVALID_INPUT", str(e), 400)
    with closing(db()) as c, c:
        c.execute("BEGIN IMMEDIATE")
        old = c.execute(
            "SELECT state,digest FROM jobs WHERE token=?", (token,)
        ).fetchone()
        if old:
            return (
                (jsonify(json.loads(old[0])), 200)
                if old[1] == digest
                else fault("IDEMPOTENCY_CONFLICT", "提交标识已使用", 409)
            )
        pending = c.execute(
            "SELECT COUNT(*) FROM jobs WHERE json_extract(state,'$.phase') NOT IN ('succeeded','failed','cancelled')"
        ).fetchone()[0]
        if pending >= 4:
            return fault("INVALID_STATE", "本地队列已满，请等待当前作业完成", 409)
        job = uuid.uuid4().hex
        state = {
            "id": job,
            "phase": "queued",
            "solver": "openfoam",
            "progress": 0,
            "latestSeq": 0,
            "createdAt": now(),
            "updatedAt": now(),
            "detail": "等待计算节点",
            "quality": manifest["quality"],
            "maxIterations": manifest["maxIterations"],
            "triangleCount": triangles,
            "geometrySha256": sha,
        }
        root = store / job
        root.mkdir()
        try:
            (root / "input.json").write_text(body)
            (root / "surface.stl").write_bytes(raw)
            c.execute(
                "INSERT INTO jobs VALUES(?,?,?,?)",
                (job, token, digest, json.dumps(state)),
            )
        except Exception:
            shutil.rmtree(root)
            raise
    executor.submit(run, job)
    return jsonify(state), 202


def lookup(job):
    with closing(db()) as c:
        row = c.execute("SELECT state FROM jobs WHERE id=?", (job,)).fetchone()
        return json.loads(row[0]) if row else None


@app.get("/api/v1/local-jobs/latest")
def latest():
    with closing(db()) as c:
        row = c.execute("SELECT state FROM jobs ORDER BY rowid DESC LIMIT 1").fetchone()
        return jsonify(json.loads(row[0]) if row else None)


@app.get("/api/v1/jobs/<job>")
def status(job):
    s = lookup(job)
    return jsonify(s) if s else fault("NOT_FOUND", "找不到作业", 404)


@app.get("/api/v1/jobs/<job>/events")
def events(job):
    if not lookup(job):
        return fault("NOT_FOUND", "找不到作业", 404)
    try:
        after = int(request.args.get("afterSeq", 0))
        limit = int(request.args.get("limit", 512))
        if after < 0 or not 1 <= limit <= 2048:
            raise ValueError()
    except ValueError:
        return fault("INVALID_INPUT", "无效事件游标", 400)
    with closing(db()) as c:
        rows = c.execute(
            "SELECT body FROM events WHERE job=? AND seq>? ORDER BY seq LIMIT ?",
            (job, after, limit + 1),
        ).fetchall()
    items = [json.loads(row[0]) for row in rows[:limit]]
    return jsonify(
        items=items,
        nextAfterSeq=items[-1]["seq"] if items else after,
        hasMore=len(rows) > limit,
    )


@app.get("/api/v1/jobs/<job>/fields")
def fields(job):
    s = lookup(job)
    if not s:
        return fault("NOT_FOUND", "找不到作业", 404)
    if s["phase"] != "succeeded":
        return fault("INVALID_STATE", "作业尚无可用场数据", 409)
    response = send_file(
        store / job / "fields.json.gz", mimetype="application/json", conditional=False
    )
    response.headers["Content-Encoding"] = "gzip"
    return response


if __name__ == "__main__":
    with closing(db()) as c:
        states = [
            json.loads(row[0])
            for row in c.execute("SELECT state FROM jobs ORDER BY rowid")
        ]
    for s in states:
        if s["phase"] == "queued":
            executor.submit(run, s["id"])
        elif s["phase"] not in ("succeeded", "failed", "cancelled"):
            f = {
                "code": "SOLVER_UNAVAILABLE",
                "message": "后端重启中断了计算，请重新提交。",
                "retryable": True,
            }
            persist(
                s["id"],
                {"type": "error", "fault": f},
                phase="failed",
                detail=f["message"],
                fault=f,
                progress=None,
            )
    serve(
        app,
        host="0.0.0.0",
        port=8042,
        max_request_body_size=25 * 1024 * 1024,
        threads=6,
    )
