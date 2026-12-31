# The computers that run our checks

Every job in `.github/workflows/ci.yml` runs on GitHub's own computers: `ubuntu-latest` for Linux and `windows-latest` for Windows. Each job gets a new computer, which GitHub deletes afterwards. There is nothing for us to set up or keep on.

From 27 to 31 December 2026 the checks ran on our own computers, because the private repository had used up its free minutes. Sukhad made the repository public on 31 December 2026. GitHub's standard computers cost nothing for a public repository.

## Rules

- **Connect no computer of our own while the repository is public.** A stranger's pull request can change `ci.yml` and so run commands on any connected computer. Remove old ones under Settings, Actions, Runners, and stop the runner service on the computer itself.
- Everyone can read the code, its history, the pull requests and the logs of the checks. Keep passwords, keys and personal data out of all of them.
- Keep to the standard computers. GitHub charges for its larger ones, also in a public repository.

## If something goes wrong

- **Checks stay "Queued":** a job may ask for a computer that no longer exists. Every `runs-on` in `ci.yml` must name `ubuntu-latest` or `windows-latest`. If they do, look at [GitHub's status page](https://www.githubstatus.com).
- **An open pull request still waits for our old computers:** bring `staging` into its branch.
- **The repository becomes private again:** the checks then use the account's free minutes, and they stop when those run out. The setup of our own computers is in this file's history, before 31 December 2026.
