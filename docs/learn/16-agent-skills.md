# Step 16: Agent skills

## Global library

### What was built
A catalog of skills every room can install from, curated by app admins.

- **Admins** are a Cognito group, `admins`, granted like creators: `npm run grant -- <username> admins` (sign out and in
  again for the new token). `/me` says `isAdmin`, so the web shows the Library admin page only to them.
- **Browse and install**: anyone signed in lists the library and reads any version's files. A room's owner or admin
  installs a skill at a version (the latest by default), under a local name when the room already uses the name, and
  ticks which agents get it. The install is pinned; **Update** re-pins it, and a diff shows what changed between two
  versions.
- **Share to library**: a room's owner or admin asks to share the room skill's latest version. An admin sees the queue
  with each request's files and a diff against the library version it would follow, then approves (renaming it when the
  name is taken) or rejects with a reason. Deprecating hides a skill from new installs; it is never deleted.
- **Import from GitHub**: a link to a folder in a public repo becomes a draft, reviewed and approved like an uploaded zip.
- **Starter skills**: `skills-starter/` in the repo (pr-review, meeting-notes-to-tasks, csv-summary with a sandbox
  script) is put into the library after every deploy.
- Every change to a room's skills is a line in its activity log, written in the same transaction as the change.

### Things worth knowing
- **Pinning is the anti-auto-update.** A room's install item holds `{ skillId, source: "global", pinned }`, so a new
  library version never changes what a room's agents read. The room sees "Update available" and chooses. This is how
  package managers treat lock files, and how Anthropic's Skills API and AgentCore's registry treat versions.
- **Immutable versions need a writer lock.** A version's files live under `skills/<skillId>/v<n>/` and are never
  overwritten, but two admins approving at once would both compute the same next number and could overwrite each
  other's files before either transaction commits. A short lease on the catalog row (`SET writing = now + 60 s` if
  absent or expired) serializes writers; a writer that crashes only blocks that skill until the lease runs out. The
  final transaction checks `latest = :prev` too, so the version item and the pointer to it move together.
- **A request snapshots, an approval copies.** The request stores the version's file manifest, so the admin reviews
  exactly what will be published, and a version can't change under the request because versions never change.
  Approval copies the objects inside S3 (CopyObject, no bytes through the Lambda) and records the decision with a
  `status = pending` condition in the same transaction that creates the library version: two clicks can't publish twice.
- **Names stay unique by a name item.** `GLOBALSKILL#<name>` is written with `attribute_not_exists`, the standard
  single-table way to enforce a unique attribute. A second share of the same room skill becomes the next version of the
  library skill it was shared as (the catalog row remembers its source), not a clash.
- **Private content never leaves the room.** A version an agent drafted from a thread holding private content is
  marked private, and sharing it is refused.
- **Admin checks read the token.** The JWT authorizer has verified the token, so the Lambda trusts its `cognito:groups`
  claim. A group change takes effect at the next sign-in, which is the usual trade-off of claims in tokens.
- **Seeding is a deploy step, not a custom resource.** The seed Lambda carries `skills-starter/` in its bundle and is
  idempotent: it creates what's missing, adds a version when a starter's files changed, and never touches an
  admin-approved skill of the same name. The pipeline and `deploy:local` invoke it once the stack is up and fail when it
  fails. A CloudFormation custom resource would run it inside the deploy, but CDK's custom-resource Lambdas call AWS on
  port 443, which Floci doesn't serve, and a failed custom resource leaves a Floci stack it can't roll back.
- **GitHub import is one API call.** Unauthenticated GitHub API calls are limited to 60 an hour per address, shared by
  every Lambda behind the same IP. So the import lists the repo once (`git/trees/<ref>?recursive=1`), checks the folder
  against the skill limits by the listed sizes before downloading anything, and fetches the files from
  raw.githubusercontent.com, which that limit doesn't count, eight at a time with retries. A skill is at most 100 files
  and 5 MB, which fits in one invocation, so it runs inside the API call (like the zip check) rather than as a durable
  workflow that the browser would have to poll. A branch whose name has a slash can't be told apart from its folders in
  the link; use a tag or commit.
- **Least privilege.** The library Lambda may get and put objects under `skills/*` and `skill-drafts/*` only; the seed
  may only put under `skills/*`; the pipeline step may invoke only the seed function. Reaching GitHub needs no IAM.
