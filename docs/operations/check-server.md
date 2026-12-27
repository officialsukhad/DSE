# The computers that run our checks

The Linux jobs in `.github/workflows/ci.yml` run on Sukhad's own Ubuntu server, through a GitHub runner that works as root. These minutes do not count against the GitHub allowance.

The runner is `cicd-vm`, an Azure machine with Ubuntu 26.04, 2 CPUs and 8 GB of memory. It replaced the first, smaller one, `ubuntu-vm`, on 27 December 2026.

The Windows check runs on Eshan's PC, through its own runner. The PC must be on and online, or that check waits.

## Set up once

As root, with Docker and the GitHub runner already installed:

```sh
apt-get update && apt-get install -y git gh curl
```

`gh` lets the first job see that the same files already passed. Without it, every check runs again after a merge.

Use a server with at least 2 CPUs and 4 GB of memory. On 1 GB the type check and the build ran out of memory.

The runner must have the labels `self-hosted`, `linux` and `x64`, which GitHub's setup gives it. Each run installs Node, pnpm, the test browser and its system packages.

On the Windows PC, create a separate standard account for the runner, and install Git for Windows for all users. Then install the runner as a service that signs in with that account. Its labels are `self-hosted`, `Windows` and `X64`. Turn off sleep while the PC is plugged in.

## Rules

- **Keep the repository private** while this runner is connected. In a public one, a stranger's pull request could run commands on the server.
- Anyone who can push a branch can run any command on the server as root. Keep nothing else on it: no live site, customer data, passwords or keys.
- They can also run commands on the Windows PC, as the runner's account. Use a separate standard account only for the runner (`gh-runner` on Eshan's PC), and never an administrator.
- Connect one runner per computer. The browser tests use fixed ports, so two jobs at once would break each other.
- The database listens on the server itself only, at port 55432. It is deleted after each job.

## If something goes wrong

- **Checks stay "Queued":** the runner is busy or offline. Start the computer, or restart its runner service.
- **"JavaScript heap out of memory", or a step is "Killed":** the server has too little memory. Use a bigger one.
- **The disk is full:** `docker system prune -f` removes old containers and images. The runner's `_work` folder can be emptied while no check runs.
- **The server is gone:** put `ubuntu-latest` back in `ci.yml`, in place of `[self-hosted, linux, x64]`. That uses GitHub's minutes again.
