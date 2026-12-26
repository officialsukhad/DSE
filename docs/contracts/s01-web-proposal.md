# S01 web proposal

Status: agreed. Proposed by Eshan Jain, and answered by Sukhad Sahay on 26 December 2026. Later that day the client removed the parent side, so its workspace and menu entries are gone. The typed version is in `src/contracts/`.

This is the web side of the S01 contract: page addresses, wording keys, and what each page shows while loading, when empty and when something fails. It contains no code.

It rests on the ownership map and [0001 Application stack](../architecture/decisions/0001-stack.md) (Next.js App Router and next-intl), both accepted. A change to either may change this file.

## Sukhad's answers

Accepted on 26 December 2026.

| # | Question | Answer |
| --- | --- | --- |
| 1 | Does the server send wording or codes? | Codes only. The web app translates them, so an error can never appear in the wrong language. |
| 2 | Is a denied record 403 or 404? | 404 when the signed-in person may not know the record exists, such as another learner's essay. 403 when a whole workspace is refused, and when staff can see a record but may not do that action, such as support viewing an order they cannot refund. The last case has its own code, `ACTION_FORBIDDEN`. |
| 3 | One catalogue or one per role? | One, at `/courses`, the same for everyone so that it can be cached. The Student menu links to it. Ownership badges load separately and never enter a shared cache. |
| 4 | Are the error codes below the right set? | Yes, with `PAYLOAD_TOO_LARGE` added. Later stages can add their own. |
| 5 | Which permission names and test users? | Permissions are named `thing.action`, and the server checks the permission, never the workspace name. There are 12 fictional test users: one per signed-in workspace, a second student, one with two workspaces, one with none and one with an unfinished profile. |

## Addresses

Every page is `/{locale}/{workspace}/{page}`. Public pages have no workspace part.

- **Locale** is `en` or `zh-HK`, and is always present. An address without one redirects using the saved language, then the browser's language, then `en`.
- **Changing language** keeps the same page, query and position. Identifiers and slugs are the same in both languages.
- **Public pages** declare both languages as alternates. Workspace, account, cart and checkout pages are never indexed.
- **The address grants nothing.** The server checks the session and permission on every page and request.
- **Demo addresses** such as `#/3/54/0` get no redirects, because the demo was never published.

| Workspace | Address part | Demo role |
| --- | --- | --- |
| `public` | none | Public website |
| `student` | `student` | Student |
| `tutor` | `tutor` | Tutor |
| `admin` | `admin` | Super admin |
| `finance` | `finance` | Finance |
| `marketing` | `marketing` | Marketing |
| `support` | `support-desk` | Customer support |
| `content` | `content` | Content manager |
| `teachingAssistant` | `teaching-assistant` | Teaching assistant |

`support-desk` avoids confusion with public help, and `teaching-assistant` with the AI assistant. A person with several workspaces switches only between those the server returns.

### Menu destinations

The 72 destinations left from the demo's 74. The key names the destination everywhere: its icon, its wording (`nav.<key>`) and its route. For example, `refunds` in Finance is `/en/finance/refunds`.

| Key | English | Traditional Chinese | Page | Workspaces |
| --- | --- | --- | --- | --- |
| `home` | Home | 首頁 | (workspace root) | All |
| `courses` | Courses | 課程 | `courses` | Public, Student, Admin |
| `digitalNotes` | Digital Notes | 電子筆記 | `notes` | Public, Student, Tutor, Content |
| `mockTests` | Mock Tests | 模擬考試 | `mock-tests` | Public, Student, Tutor |
| `ourTutors` | Our Tutors | 導師團隊 | `tutors` | Public |
| `insights` | DSE Insights | 文憑試專欄 | `insights` | Public, Content |
| `about` | About Us | 關於我們 | `about` | Public |
| `contact` | Contact | 聯絡我們 | `contact` | Public |
| `cart` | Cart | 購物車 | `cart` | Public |
| `myCourses` | My Courses | 我的課程 | `my-courses` | Student, Tutor, Teaching assistant |
| `liveClasses` | Live Classes | 直播課堂 | `live-classes` | Student, Tutor |
| `studyPlanner` | Study Planner | 溫習計劃 | `planner` | Student |
| `practice` | Practice | 練習 | `practice` | Student |
| `assignments` | Assignments | 功課 | `assignments` | Student, Tutor, Teaching assistant |
| `notebook` | My Notebook | 我的筆記 | `notebook` | Student |
| `mistakeBook` | Mistake Book | 錯題簿 | `mistakes` | Student |
| `doubtSolving` | Doubt Solving | 學習答疑 | `questions` | Student, Tutor, Teaching assistant |
| `aiTutor` | AI Tutor | AI 導師 | `ai-tutor` | Student |
| `performance` | Performance | 學習表現 | `performance` | Student, Tutor, Teaching assistant |
| `examCalendar` | Exam Calendar | 考試日曆 | `exam-calendar` | Student |
| `jupasPlanner` | JUPAS Planner | 大學聯招規劃 | `jupas` | Student |
| `savedResources` | Saved Resources | 已儲存資源 | `saved` | Student |
| `community` | Community | 學習社群 | `community` | Student |
| `purchases` | Purchases | 購買記錄 | `purchases` | Student |
| `notifications` | Notifications | 通知 | `notifications` | Student, Admin |
| `helpCentre` | Help Centre | 幫助中心 | `help` | Student, Support |
| `settings` | Settings | 設定 | `settings` | Student, Tutor |
| `writingStudio` | Writing Studio | 寫作坊 | `writing` | Student |
| `courseBuilder` | Course Builder | 建立課程 | `course-builder` | Tutor |
| `videoLibrary` | Video Library | 影片庫 | `videos` | Tutor |
| `questionBank` | Question Bank | 題庫 | `question-bank` | Tutor |
| `essayMarking` | Essay Marking | 作文批改 | `essay-marking` | Tutor, Teaching assistant |
| `students` | Students | 學生管理 | `students` | Tutor, Admin, Support, Teaching assistant |
| `announcements` | Announcements | 公告 | `announcements` | Tutor, Admin, Marketing |
| `earnings` | Earnings | 收入 | `earnings` | Tutor, Finance |
| `tutors` | Tutors | 導師管理 | `tutors` | Admin |
| `staff` | Staff | 職員管理 | `staff` | Admin |
| `categories` | Categories | 類別 | `categories` | Admin |
| `contentLibrary` | Content Library | 內容庫 | `content-library` | Admin |
| `courseApprovals` | Course Approvals | 課程審批 | `course-approvals` | Admin |
| `orders` | Orders | 訂單 | `orders` | Admin, Finance |
| `payments` | Payments | 付款 | `payments` | Admin, Finance |
| `refunds` | Refunds | 退款 | `refunds` | Admin, Finance |
| `subscriptions` | Subscriptions | 訂閱 | `subscriptions` | Admin |
| `enrolments` | Enrolments | 報讀記錄 | `enrolments` | Admin |
| `coupons` | Coupons | 優惠碼 | `coupons` | Admin, Marketing |
| `campaigns` | Campaigns | 推廣活動 | `campaigns` | Admin, Marketing |
| `banners` | Banner Management | 橫幅管理 | `banners` | Admin, Marketing, Content |
| `supportTickets` | Support Tickets | 支援工單 | `tickets` | Admin, Support |
| `analytics` | Analytics | 數據分析 | `analytics` | Admin, Marketing, Support |
| `shopifyMigration` | Shopify Migration | Shopify 資料遷移 | `shopify-migration` | Admin |
| `videoManagement` | Video Management | 影片管理 | `video-management` | Admin |
| `website` | Website Management | 網站管理 | `website` | Admin, Content |
| `permissions` | Roles & permissions | 角色及權限 | `permissions` | Admin |
| `auditLogs` | Audit Logs | 操作記錄 | `audit-logs` | Admin |
| `integrations` | Integrations | 整合 | `integrations` | Admin |
| `systemSettings` | System Settings | 系統設定 | `system-settings` | Admin |
| `attendance` | Attendance | 出席記錄 | `attendance` | Teaching assistant |
| `reports` | Reports | 報告 | `reports` | Finance |
| `resources` | Resources | 教材 | `resources` | Teaching assistant |
| `calendar` | Calendar | 日曆 | `calendar` | Tutor |
| `flashcards` | Flashcards | 溫習卡 | `flashcards` | Student |
| `certificates` | Certificates | 證書 | `certificates` | Student |
| `review` | Review | 審閱 | `review` | Content |
| `aiTeachingAssistant` | AI Teaching Assistant | AI 教學助理 | `ai-assistant` | Tutor |
| `settlement` | Settlement | 結算 | `settlement` | Finance |
| `disputes` | Disputes | 爭議 | `disputes` | Finance |
| `media` | Media | 媒體 | `media` | Content |
| `faqs` | FAQs | 常見問題 | `faqs` | Content |
| `studentDashboard` | Student Dashboard | 學生中心 | `/student` | Public |
| `upcomingBatches` | Upcoming batches | 即將開課 | `upcoming-batches` | Admin, Content |
| `studentReviews` | Student reviews | 學生評價 | `student-reviews` | Admin, Content |

Exceptions to the table:

- `home` reads "Overview" (概覽) in every workspace except Public and Student.
- `courses` reads "Explore Courses" (探索課程) for students. For them it links to `/courses`. In Admin it is the management page `/admin/courses`.
- `helpCentre` links to the public page `/help` for students. In Support it is the editing page `/support-desk/help`.
- `studentDashboard` appears in the public menu and opens `/student`.
- `liveClasses`, `attendance` and the Classroom page below are never built, by [record 0015](../architecture/decisions/0015-no-live-classes.md). No menu shows them.
- A menu shows a destination only once its page exists. There are no dead links in the meantime.

### Pages opened from links

| Page | Address after the locale | Who |
| --- | --- | --- |
| Course details | `/courses/{courseSlug}` | Public |
| Compare | `/compare` | Public |
| Search | `/search?q=` | Public |
| Article | `/insights/{articleSlug}` | Public |
| Policies | `/policies`, `/policies/{policy}` | Public |
| System status | `/status` | Public |
| Sign in, register, recover | `/sign-in`, `/register`, `/recover` | Signed out |
| Complete profile | `/complete-profile` | Signed in, profile incomplete |
| Checkout | `/checkout` | Signed in |
| Lesson | `/student/my-courses/{courseSlug}/lessons/{lessonId}` | Student |
| Reader | `/student/notes/{documentId}` | Student |
| Exam and results | `/student/attempts/{attemptId}`, `/student/attempts/{attemptId}/results` | Student |
| Classroom | `/student/live-classes/{classId}`, `/tutor/live-classes/{classId}` | Student, Tutor |

Identifiers are opaque and never sequential. Later stages add their own detail pages under the matching destination.

### Who can open a page

| Situation | Result |
| --- | --- |
| Signed out | Redirect to `/sign-in?next=`, then back. `next` accepts only a path on this site. |
| Profile incomplete | Redirect to `/complete-profile?next=` |
| Workspace not granted | 403 page with a link to a workspace the person has |
| Record missing, or not theirs | 404 page, identical in both cases |
| Staff can see the record but may not do that action | Stay on the page and show the `ACTION_FORBIDDEN` message |
| Session ends while typing | Stay on the page, keep the text, and ask for sign-in in place |
| Course not purchased | The course's own page with its purchase action, never the material |

## Wording

- English and Traditional Chinese live in `src/i18n/`. English defines the keys, and a missing or extra Chinese key fails the type check.
- Keys are `group.name` in camelCase and describe meaning, not position. Examples: `action.save`, `nav.refunds`, `error.timeout.title`.
- Values are plain text with named placeholders such as `{count}`. No HTML, and no sentences joined from parts.
- Dates, times and HKD amounts are formatted from data for the locale in `Asia/Hong_Kong`, never typed into wording.
- Course titles, articles and other editable content come from the server in both languages. A learner's own writing is never translated.

| Group | Holds |
| --- | --- |
| `brand` | Product name and tagline |
| `locale` | Language names and the switch label |
| `workspace` | The nine workspace names |
| `nav` | The 72 destinations and their exceptions |
| `navGroup` | Sidebar section headings |
| `action` | Buttons and links |
| `status` | Order, publishing, support and learning states |
| `subject` | The 12 subjects |
| `form` | Field help and validation |
| `state` | Loading, empty and unavailable messages |
| `error` | One title and one message per error code |
| `a11y` | Labels that only assistive technology reads |

## Loading, empty and error states

Every page and panel that loads data handles all of these. A panel fails on its own without replacing the rest of the page.

| State | When | What the person sees | Next step |
| --- | --- | --- | --- |
| Loading | First load | Placeholder with the size of the real content, announced once as busy | None needed |
| Slow | Still loading after 10 seconds | The placeholder stays, with "This is taking longer than usual." | Try again |
| Refreshing | New data for content already shown | The old content stays, marked busy | None needed |
| Empty, nothing yet | The list has never had an item | What will appear here | The action that adds the first item, if they may do it |
| Empty, no match | Search or filters exclude everything | "No results found", with the search text kept | Clear filters |
| Unavailable | The feature or its provider is not switched on | A plain statement that it is not available | Another route, such as Contact |
| Error | The request failed | The title and message for its code, and the request ID | Try again, only where the table below allows it |
| Offline | The browser has no connection | A notice, with typed text kept | Retries on reconnection for reads only |

An empty result is a successful response with an empty list, never a 404. A placeholder always ends in content, an empty state or an error.

### Error response

Body of every failed `/api/v1` request:

```json
{
  "error": {
    "code": "VALIDATION_FAILED",
    "requestId": "req_example",
    "retryable": false,
    "retryAfterSeconds": null,
    "fields": [{ "path": "phone", "code": "INVALID_FORMAT" }]
  }
}
```

`fields` is empty unless the code is `VALIDATION_FAILED`. A field error also carries the limits its wording needs: `min` for `TOO_SHORT`, `max` for `TOO_LONG`, and both for `OUT_OF_RANGE`. No response carries stack traces, query text or provider messages.

| Code | HTTP | Wording key | English title | Traditional Chinese title | Try again |
| --- | --- | --- | --- | --- | --- |
| `UNAUTHENTICATED` | 401 | `error.unauthenticated` | Please sign in again | 請重新登入 | After sign-in |
| `PROFILE_INCOMPLETE` | 403 | `error.profileIncomplete` | Complete your profile | 請先完成個人資料 | After completion |
| `FORBIDDEN` | 403 | `error.forbidden` | You don't have access to this page | 你沒有權限瀏覽此頁面 | No |
| `ACTION_FORBIDDEN` | 403 | `error.actionForbidden` | You can't do this | 你沒有權限執行此操作 | No |
| `NOT_FOUND` | 404 | `error.notFound` | We can't find that page | 找不到此頁面 | No |
| `VALIDATION_FAILED` | 422 | `error.validationFailed` | Check the highlighted fields | 請檢查標示的欄位 | After correction |
| `CONFLICT` | 409 | `error.conflict` | This has changed since you opened it | 內容已有更新 | After reloading |
| `RATE_LIMITED` | 429 | `error.rateLimited` | Too many attempts | 嘗試次數過多 | After `retryAfterSeconds` |
| `FEATURE_UNAVAILABLE` | 503 | `error.featureUnavailable` | This isn't available yet | 此功能暫未開放 | No |
| `PROVIDER_UNAVAILABLE` | 503 | `error.providerUnavailable` | This service isn't responding | 服務暫時未能回應 | Yes |
| `TIMEOUT` | 504 | `error.timeout` | This took too long | 處理時間過長 | Yes |
| `PAYLOAD_TOO_LARGE` | 413 | `error.payloadTooLarge` | This is too large to send | 內容過大，無法傳送 | After making it smaller |
| `INTERNAL` | 500 | `error.internal` | Something went wrong | 發生錯誤 | Yes |
| none, browser only | none | `error.offline` | You're offline | 你目前離線 | On reconnection |

Field codes needed first: `REQUIRED`, `INVALID_FORMAT`, `TOO_SHORT`, `TOO_LONG`, `OUT_OF_RANGE` and `ALREADY_USED`. Sign-in and recovery never use `ALREADY_USED`, because it would reveal who has an account.

**Retrying a write.** After a timeout or lost connection the web app does not know whether the write succeeded. It says so, and Try again resends the same idempotency key. An unknown code is shown as `INTERNAL`.

## Not covered

Field names, database shape and provider behaviour. Later stages propose their own contracts. Permission names are in [permissions.md](permissions.md), and test users in `tests/support/test-users.ts`.
