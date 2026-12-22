"""Export the analysed demo networks for the browser-only build of the frontend.

The static demo (``VITE_DEMO=true``) has no server, so every network the demo
source can produce is analysed here with the real ``enrich`` and written to
``frontend/src/demo/networks.json``. Papers are stored once and shared by all
networks. A handful of real API answers goes to
``frontend/src/demo/api-samples.json``; the frontend tests replay them against
the browser version, so the two cannot drift apart unnoticed.

Run it from anywhere after changing the dataset or the analysis::

    python backend/scripts/export_demo_graphs.py
"""

from __future__ import annotations

import json
import tempfile
from pathlib import Path
from typing import Any

from fastapi.testclient import TestClient

from citemap_api.analysis import enrich
from citemap_api.config import Settings
from citemap_api.main import create_app
from citemap_api.sources import DemoSource

OUT = Path(__file__).resolve().parents[2] / "frontend" / "src" / "demo"
SHARED = ("title", "year", "authors", "cited_by_count", "abstract", "doi", "url", "venue")

SAMPLES = [
    "/api/search?source=demo&q=graph+layouts&limit=10",
    "/api/search?source=demo&q=Kim&limit=25",
    "/api/search?source=demo&q=d042&limit=10",
    "/api/search?source=demo&q=embeddings+similarity&limit=5",
    "/api/search?source=demo&q=&limit=3",
    "/api/search?source=demo&q=zzzz&limit=10",
    "/api/search?source=nope&q=x",
    "/api/graphs/demo/D042?limit=150",
    "/api/graphs/demo/d001?limit=20",
    "/api/graphs/demo/D042?limit=30&from_year=2005&to_year=2015",
    "/api/graphs/demo/D042?limit=150&min_citations=500",
    "/api/graphs/demo/D077?limit=10&clusters=0,2",
    "/api/graphs/demo/D077?limit=150&clusters=",
    "/api/graphs/demo/D100?limit=40&from_year=2010&min_citations=20&clusters=1",
    "/api/graphs/demo/D042/export.csv?limit=25&from_year=2000",
    "/api/graphs/demo/D042/export.json?limit=10",
    "/api/graphs/demo/D999",
    "/api/graphs/demo/abc",
    "/api/graphs/demo/D042?clusters=a",
    "/api/jobs/missing",
]


def compact(documents: dict[str, dict[str, Any]]) -> dict[str, Any]:
    papers: dict[str, dict[str, Any]] = {}
    networks: dict[str, Any] = {}
    for seed, document in documents.items():
        for node in document["nodes"]:
            papers.setdefault(node["id"], {key: node[key] for key in SHARED})
        # Nodes are already in rank order, so the rank is the position.
        position = {node["id"]: i for i, node in enumerate(document["nodes"])}
        networks[seed] = {
            "nodes": [
                [
                    node["id"],
                    node["local_citations"],
                    node["references_in_network"],
                    node["pagerank"],
                    node["cluster"],
                ]
                for node in document["nodes"]
            ],
            "links": [[position[x["source"]], position[x["target"]]] for x in document["links"]],
            "clusters": document["clusters"],
            "summary": document["summary"],
        }
    provenance = next(iter(documents.values()))["provenance"]
    return {"provenance": provenance, "papers": papers, "networks": networks}


def record_samples(seeds: list[str]) -> list[dict[str, Any]]:
    with tempfile.TemporaryDirectory() as folder:
        settings = Settings(data_dir=Path(folder), run_jobs_inline=True)
        with TestClient(create_app(settings, {"demo": DemoSource()})) as client:
            for seed in seeds:
                client.post("/api/graphs", json={"source": "demo", "seed_id": seed})
            samples = []
            for path in SAMPLES:
                response = client.get(path)
                is_json = "json" in response.headers["content-type"]
                body = response.json() if is_json else response.text
                if isinstance(body, dict):
                    body.pop("fetched_at", None)  # the only field that depends on the clock
                samples.append({"path": path, "status": response.status_code, "body": body})
    return samples


def main() -> None:
    source = DemoSource()
    seeds = [paper.id for paper in source.papers]
    data = compact({seed: enrich(source.fetch(seed)) for seed in seeds})
    data["order"] = seeds
    OUT.mkdir(parents=True, exist_ok=True)
    for name, content in (("networks", data), ("api-samples", record_samples(seeds))):
        path = OUT / f"{name}.json"
        text = json.dumps(content, ensure_ascii=False, separators=(",", ":"))
        path.write_text(text + "\n", encoding="utf-8")
        print(f"{path}: {path.stat().st_size / 1024:.0f} KB")


if __name__ == "__main__":
    main()
