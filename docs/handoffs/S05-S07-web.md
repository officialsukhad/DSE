# S05 to S07, the pages

Branch `claude/project-thread-kmyt8e`. It stands in for `feat/s05-s07-pages`. No pull request yet.
The server is built apart. Everything here was tested against stand-ins in `e2e/support/`, never against the real server, Bunny or a real file service.

## What works

| Slice | Pages |
| --- | --- |
| E1 | Video Library and one video (upload, chapters, captions, preview). Digital Notes for tutors (upload, preview, numbered versions). Materials of each lesson in the course builder. A Super admin opens each material before approving. |

## Choices to review

- **What is new in a version of the notes** is asked beside "Finish". The server keeps `change` with the draft, but its reply does not have it, so a field in the form could not show what is saved.
- **The approver sees the kind and version of each material first**, and its title after opening it. The course holds no titles. The page counts what was opened and does not block approval.
- **An upload goes on** while the tutor looks at other pages or changes the language. It stops when the tab closes or on sign-out. Nothing about it is kept on the computer.
- **PDF pages are counted in the tutor's browser**, again for every save, because the reply does not have the number.
- **`public/pdf/`** holds the letter tables and fonts of the PDF reader, 3 MB, loaded only when a file needs them.

## Known limits

- The Bunny player and the resumable upload follow the companies' documents. Neither was tried with the real company.
- A player address that was already given can still work until it ends. That is a limit of the video company.
