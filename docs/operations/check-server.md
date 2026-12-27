# The server that runs our checks

The Linux jobs in `.github/workflows/ci.yml` run on Sukhad's own Ubuntu server, through a GitHub runner that works as root. These minutes do not count against the GitHub allowance.

The Windows check is paused while this server is tried. It cannot run on Ubuntu. To bring it back, remove the `#` before its line in `ci.yml`. It then runs on GitHub and uses the allowance, or on a Windows machine with its own runner.

The first server has 1 CPU and 1 GB of memory, so the time limits are long. Shorten them after the move to a bigger one.

## Set up once

As root, with Docker and the GitHub runner already installed:

```sh
apt-get update && apt-get install -y git gh curl
```

`gh` lets the first job see that the same files already passed. Without it, every check runs again after a merge.

A server with less than 4 GB of memory also needs 4 GB of swap, or the build runs out of memory. `free -h` shows whether it is on.

The runner must have the labels `self-hosted`, `linux` and `x64`, which GitHub's setup gives it. Each run installs Node, pnpm, the test browser and its system packages.

## Rules

- **Keep the repository private** while this runner is connected. In a public one, a stranger's pull request could run commands on the server.
- Anyone who can push a branch can run any command on the server as root. Keep nothing else on it: no live site, customer data, passwords or keys.
- Connect one runner only. The browser tests use fixed ports, so two jobs at once would break each other.
- The database listens on the server itself only, at port 55432. It is deleted after each job.

## If something goes wrong

- **Checks stay "Queued":** the runner is offline. Restart its service on the server.
- **"JavaScript heap out of memory", or a step is "Killed":** the server has too little memory. Check that the swap is on.
- **The disk is full:** `docker system prune -f` removes old containers and images. The runner's `_work` folder can be emptied while no check runs.
- **The server is gone:** put `ubuntu-latest` back in `ci.yml`, in place of `[self-hosted, linux, x64]`. That uses GitHub's minutes again.
