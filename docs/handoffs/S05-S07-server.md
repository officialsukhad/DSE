# S05 to S07 server handoff

| Item | Value |
| --- | --- |
| Stage and owner | S05 Lessons, S06 Tests, S07 Written work, server side, Sukhad Sahay |
| Contract | `docs/contracts/s05-s07-learning.md`, with the shared commit `aa6c8c4` |
| Branch | `feat/s05-s07-server`, local only. It starts at `f5ea09c` with `staging` at `ec4af64`. |
| Pull requests | None yet. One for each stage, when Sukhad says so. |

## S1: files

`GET /learning-options`, `POST /files`, `POST /files/{id}/complete`, `GET /files/{id}` and `GET /files/{id}/content` work as agreed.

- **The way of a file:** the browser sends the bytes to an address for one file, one type and one size. `complete` copies them to a new place that no address ever wrote to, and checks that copy. So a file cannot be swapped after its check.
- **Large files go straight to storage.** On Cloudflare the whole body of a request is held in memory before our code runs. Three uploads of 25 MB at once took about 204 MB, and the limit is 128 MB. The local folder has an address on our own site, `PUT /files/{id}/bytes`, that only exists while `LOCAL_FILES_DIR` is set.
- **Who may read a file** is one database function, `app.file_access`. What uses a file is one table, `app.file_uses`.
- **Unused files** are removed 7 days after their last use, by the job that also sends emails. The record is locked against new uses first, then the bytes go, then the record.

### Choices to review

| Choice | Why |
| --- | --- |
| R2 is called with our own signing code of about 60 lines | No package was approved for it. It gives the signature of Amazon's published example. |
| A PDF must begin with `%PDF-` and have its end mark | It refuses files that broke off or were renamed. Reading more is the harmful-file checker's job. |
| 300 files an hour for each person | A tutor can send the pictures of many questions in one evening |
| A picture keeps its hidden details, such as where it was taken | Removing them needs a package. **Decide before students send pictures online.** |

### Before it works online

- An R2 bucket that is private, a key for only that bucket, and its four settings.
- A rule on the bucket that lets a browser `PUT` from our address, with the header `Content-Type`.
- A rule on the bucket that removes everything under `incoming/` after 2 days.
- A real checker for harmful files. Until there is one, production answers `FEATURE_UNAVAILABLE`.
