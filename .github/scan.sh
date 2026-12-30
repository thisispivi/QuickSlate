#!/usr/bin/env bash
set -euo pipefail

scanner=aquasec/trivy:0.77.0@sha256:6c905f47039ccead7e05e9c452b9a880e02d5a410d7eb6b70fa71fd9f7f54a36
work=$(mktemp -d)
trap 'rm -f "$work/image.tar"' EXIT
docker save "$1" -o "$work/image.tar"
scan() {
  docker run --rm -v "$work:/scan" -v "$PWD:/repo:ro" "$scanner" "$@" \
    --cache-dir /scan/cache --scanners vuln --severity HIGH,CRITICAL --ignore-unfixed --exit-code 1
}
status=0
scan fs --include-dev-deps /repo || status=1
scan image --input /scan/image.tar || status=1
exit "$status"
