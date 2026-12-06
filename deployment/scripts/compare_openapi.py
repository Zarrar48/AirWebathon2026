#!/usr/bin/env python3
"""Compare the checked-in contract (contracts/openapi.yaml) with the OpenAPI document the running API generates.

Usage (API running in Development, which exposes /openapi/v1.json):
    python deployment/scripts/compare_openapi.py [--runtime http://localhost:5080/openapi/v1.json] [--contract contracts/openapi.yaml]

Compares operations (method + path), operationId, parameters (query/path/header, $refs resolved) and the 2xx response codes.
Request-body presence is reported as a note, because the checked-in contract declares an optional `{}` body on six body-less POSTs
that the generator omits (documented in docs/BACKEND.md). Exit code 1 on any other difference. Needs PyYAML (pip install pyyaml).
"""
import argparse
import json
import sys
import urllib.request

import yaml

METHODS = ("get", "post", "put", "delete", "patch")
KNOWN_BODYLESS_POSTS = {
    ("POST", "/api/v1/appointments/{id}/complete"),
    ("POST", "/api/v1/appointments/{id}/no-show"),
    ("POST", "/api/v1/auth/logout"),
    ("POST", "/api/v1/public/offers/{token}/accept"),
    ("POST", "/api/v1/public/offers/{token}/decline"),
    ("POST", "/api/v1/waitlist/{id}/withdraw"),
    # multipart body read by hand (size ceiling, nosniff-safe errors); the contract declares it, the generator cannot see it
    ("PUT", "/api/v1/business/logo"),
}


def resolve(doc, node):
    while isinstance(node, dict) and "$ref" in node:
        target = doc
        for part in node["$ref"].lstrip("#/").split("/"):
            target = target[part]
        node = target
    return node


def operations(doc, prefix):
    result = {}
    for path, item in doc["paths"].items():
        for method, op in item.items():
            if method not in METHODS:
                continue
            params = set()
            for p in list(item.get("parameters", [])) + list(op.get("parameters", [])):
                p = resolve(doc, p)
                params.add((p["in"], p["name"]))
            result[(method.upper(), prefix + path)] = (op, params)
    return result


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--runtime", default="http://localhost:5080/openapi/v1.json")
    ap.add_argument("--contract", default="contracts/openapi.yaml")
    args = ap.parse_args()

    with urllib.request.urlopen(args.runtime, timeout=15) as resp:
        runtime = json.load(resp)
    with open(args.contract, encoding="utf-8") as f:
        contract = yaml.safe_load(f)

    base = contract["servers"][0]["url"]
    prefix = "/" + base.split("://", 1)[-1].split("/", 1)[1] if "/" in base.split("://", 1)[-1] else ""
    r = operations(runtime, "")
    c = operations(contract, prefix)

    problems = []
    for key in sorted(set(r) - set(c)):
        problems.append(f"only in runtime: {key}")
    for key in sorted(set(c) - set(r)):
        problems.append(f"only in contract: {key}")
    notes = []
    for key in sorted(set(r) & set(c)):
        (ro, rp), (co, cp) = r[key], c[key]
        if ro.get("operationId") != co.get("operationId"):
            problems.append(f"{key}: operationId runtime={ro.get('operationId')} contract={co.get('operationId')}")
        if rp != cp:
            problems.append(f"{key}: parameters runtime-only={sorted(rp - cp)} contract-only={sorted(cp - rp)}")
        r2 = {s for s in ro.get("responses", {}) if s.startswith("2")}
        c2 = {s for s in co.get("responses", {}) if s.startswith("2")}
        if r2 != c2:
            problems.append(f"{key}: 2xx runtime={sorted(r2)} contract={sorted(c2)}")
        if ("requestBody" in ro) != ("requestBody" in co):
            (notes if key in KNOWN_BODYLESS_POSTS else problems).append(f"{key}: requestBody runtime={'requestBody' in ro} contract={'requestBody' in co}")

    print(f"runtime operations: {len(r)}, contract operations: {len(c)}")
    for n in notes:
        print("note (known):", n)
    if problems:
        print("DIFFERENCES:")
        for p in problems:
            print(" -", p)
        return 1
    print("OK: operations, operationIds, parameters and success codes match.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
