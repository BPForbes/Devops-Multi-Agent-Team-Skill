<!-- docs-new: sandbox (the container every seat builds, tests and scans in) -->
# Sandbox

Every build, test and scan a seat runs goes through the container below, not the host. Generated from `services.json` (`sandboxPolicy`) and `languages.json` (`sandboxImage`). The MCP server and the installer only *print* these commands; a human or a seat with approval runs them.

## Defaults

- engine `docker` (fallbacks: podman, lima, multipass, host-with-human-approval)
- network `none`; read-only root; user `65532:65532`; all capabilities dropped; no-new-privileges
- pids 512, memory 2g, cpus 2; tmpfs /tmp:rw,noexec,nosuid,size=512m
- worktree mounted `rw` at `/work`, project `ro` at `/project`
- host environment is not passed through; names containing KEY, TOKEN, SECRET, PASSWORD, CREDENTIAL are refused even if listed

## Phases

- `deps`: network `bridge` — dependency install only; lockfile must be present; then run tests with network none
- `build`: network `none`
- `test`: network `none`
- `scan`: network `none`
- `browser`: network `none` — UI smoke runs against a local server inside the sandbox

## Never

- `--privileged`
- `--cap-add`
- `--pid=host`
- `--network=host`
- `-v /var/run/docker.sock`
- `-v /:/`
- `--device`
- `--security-opt seccomp=unconfined`

- A seat runs build, test and scan commands in the sandbox, not on the host.
- A language whose sandboxImage is null runs on the host only with the human's OK, and the report says so.
- Hardware-in-the-loop, GPU and GUI work is NOT RUN in the sandbox.

## Per language

### JavaScript

Image: `node:22-slim`. Pin it by digest in your project before relying on it.

```text
# deps (network on)
docker run --rm --init --network bridge --read-only --cap-drop ALL --security-opt no-new-privileges --pids-limit 512 --memory 2g --cpus 2 --user 65532:65532 --tmpfs /tmp:rw,noexec,nosuid,size=512m -e HOME=/tmp -v /path/to/worktree:/work:rw -w /work node:22-slim sh -c '<dependency install command>'

# build / test / scan (network off)
docker run --rm --init --network none --read-only --cap-drop ALL --security-opt no-new-privileges --pids-limit 512 --memory 2g --cpus 2 --user 65532:65532 --tmpfs /tmp:rw,noexec,nosuid,size=512m -e HOME=/tmp -v /path/to/worktree:/work:rw -w /work node:22-slim sh -c '<one validate command>'
```

### TypeScript

Image: `node:22-slim`. Pin it by digest in your project before relying on it.

```text
# deps (network on)
docker run --rm --init --network bridge --read-only --cap-drop ALL --security-opt no-new-privileges --pids-limit 512 --memory 2g --cpus 2 --user 65532:65532 --tmpfs /tmp:rw,noexec,nosuid,size=512m -e HOME=/tmp -v /path/to/worktree:/work:rw -w /work node:22-slim sh -c '<dependency install command>'

# build / test / scan (network off)
docker run --rm --init --network none --read-only --cap-drop ALL --security-opt no-new-privileges --pids-limit 512 --memory 2g --cpus 2 --user 65532:65532 --tmpfs /tmp:rw,noexec,nosuid,size=512m -e HOME=/tmp -v /path/to/worktree:/work:rw -w /work node:22-slim sh -c '<one validate command>'
```

### Shell (bash/sh)

Image: `koalaman/shellcheck-alpine:stable`. Pin it by digest in your project before relying on it.

```text
# deps (network on)
docker run --rm --init --network bridge --read-only --cap-drop ALL --security-opt no-new-privileges --pids-limit 512 --memory 2g --cpus 2 --user 65532:65532 --tmpfs /tmp:rw,noexec,nosuid,size=512m -e HOME=/tmp -v /path/to/worktree:/work:rw -w /work koalaman/shellcheck-alpine:stable sh -c '<dependency install command>'

# build / test / scan (network off)
docker run --rm --init --network none --read-only --cap-drop ALL --security-opt no-new-privileges --pids-limit 512 --memory 2g --cpus 2 --user 65532:65532 --tmpfs /tmp:rw,noexec,nosuid,size=512m -e HOME=/tmp -v /path/to/worktree:/work:rw -w /work koalaman/shellcheck-alpine:stable sh -c '<one validate command>'
```

### CI workflows (GitHub Actions, Buildkite, GitLab)

Image: `rhysd/actionlint:1.7.1`. Pin it by digest in your project before relying on it.

```text
# deps (network on)
docker run --rm --init --network bridge --read-only --cap-drop ALL --security-opt no-new-privileges --pids-limit 512 --memory 2g --cpus 2 --user 65532:65532 --tmpfs /tmp:rw,noexec,nosuid,size=512m -e HOME=/tmp -v /path/to/worktree:/work:rw -w /work rhysd/actionlint:1.7.1 sh -c '<dependency install command>'

# build / test / scan (network off)
docker run --rm --init --network none --read-only --cap-drop ALL --security-opt no-new-privileges --pids-limit 512 --memory 2g --cpus 2 --user 65532:65532 --tmpfs /tmp:rw,noexec,nosuid,size=512m -e HOME=/tmp -v /path/to/worktree:/work:rw -w /work rhysd/actionlint:1.7.1 sh -c '<one validate command>'
```
