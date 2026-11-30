# Directus → Netlify build hook

Netlify builds when you push to `master`. It does **not** know when a post
changes inside Directus, so a CMS edit can sit unpublished until the next
push. A build hook closes that gap: Directus sends an HTTP request, Netlify
queues a build.

```
Publish/edit/delete a post in Directus
        ↓  Directus Flow
Read Data (status, site_id)
        ↓
Run Script guard — blocks other sites and non-published posts
        ↓  only when site_id = chandler-family and status = published
POST https://api.netlify.com/build_hooks/<id>
        ↓
Netlify builds and deploys the site
```

## Access you need

- A Netlify account with access to this site (to create the hook).
- A Directus **admin** account. The site's static token can read `posts` but
  has no `directus_flows` permission, so it cannot create the Flow.

## 1. Create the build hook in Netlify

1. Open the site in Netlify.
2. **Site configuration → Build & deploy → Build hooks → Add build hook**.
3. Name it `Directus publish` and choose the `master` branch.
4. Copy the generated URL. It looks like:

   ```
   https://api.netlify.com/build_hooks/0123456789abcdef
   ```

Treat this URL as a secret. Anyone who has it can trigger builds (they
cannot read your content or change the site).

**Programmatic alternative** (personal access token + site ID):

```bash
curl -sS -X POST "https://api.netlify.com/api/v1/sites/$NETLIFY_SITE_ID/build_hooks" \
  -H "Authorization: Bearer $NETLIFY_AUTH_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"title":"Directus publish","branch":"master"}'
```

The response contains the hook `url`.

## 2. Verify the hook with curl

A build hook accepts `POST` and returns `200` immediately; the deploy runs
asynchronously.

```bash
HOOK="https://api.netlify.com/build_hooks/0123456789abcdef"

curl -sS -o /dev/null -w "HTTP %{http_code}\n" -X POST "$HOOK"
```

- `HTTP 200` — accepted. Check **Netlify → Deploys**; the new deploy is
  labelled as triggered by a build hook.
- `HTTP 404` / `403` — the URL is wrong or the hook was deleted.
- A `GET` returns an error; always use `POST`.

## 3. Create the Directus Flow

1. In Directus, go to **Settings → Flows → Create Flow**.
2. Name it `Trigger site build`.
3. **Trigger:** Event Hook.
   - Scope: `items` (older versions call this Activity).
   - Collections: `posts`.
   - Actions: `create`, `update`, `delete`.
4. **Operation:** Read Data — fetch the affected post so the guard can see its current fields.
   - Collection: `posts`.
   - IDs: `{{ $trigger.keys }}`.
   - Fields: `status`, `site_id`.
   - Limit: `1`.
   - Set the operation **key** to `read_post` (the guard looks for it there; it also handles other common shapes).
5. **Operation:** Run Script — paste the contents of
   [`directus/scripts/block-unpublished-webhook.js`](../directus/scripts/block-unpublished-webhook.js).
   Keep **Continue on error** off for this operation; a thrown error is what
   stops the flow before the webhook.
6. **Operation:** Webhook / Request URL.
   - Method: `POST`.
   - URL: the Netlify build hook URL.
   - Headers: `Content-Type: application/json`.
   - Body:

     ```json
     {"source":"directus","collection":"posts"}
     ```

     A static body is deliberate — template variables such as
     `{{ $trigger.event }}` can fail validation depending on the Directus
     version, and Netlify ignores the body.
7. Save and enable the Flow.

### How the guard decides

The script reads the row fetched by the Read Data step and checks, in order:

1. **No row** → allow. A deleted post can no longer be read, and the site
   should rebuild to drop it.
2. **`site_id` must equal `chandler-family`** (trimmed, case-insensitive) →
   otherwise throw, so posts from other sites never trigger this blog.
3. **`status` must equal `published`** (trimmed, case-insensitive) →
   otherwise throw.

A throw fails the Run Script operation and stops the flow, so the webhook is
never called. Both values and the required site ID are constants at the top
of the script.

**Why a script and not a Condition operation?** Directus has no per-operation
condition on the Request URL operation. The conditional construct is a
separate **Condition** operation, which evaluates a filter-style object
against `$last`. Read Data returns an array, and indexing into that array in
a Condition is not reliable across versions. Throwing from the script is the
supported way to stop a flow, and it can also distinguish a deleted post
(no row, allow) from a filtered-out one.

**Delete caveat:** if your Directus version treats a missing ID in Read Data
as an error rather than an empty result, enable **Continue on error** on the
Read Data step so the guard still runs and allows the build.

## 4. End-to-end test

1. Edit a published post in Directus and save.
2. In Netlify → Deploys, a build should start within a few seconds.
3. Once it deploys, reload the site and confirm the change.

If no build starts:

- **Directus → Settings → Flows → Trigger site build → Logs** — the webhook
  operation records the request and any error.
- Netlify → Deploys — confirm the hook URL is still listed under Build hooks.

## Notes

- The hook URL is environment-specific and secret; do not commit it. If you
  want to test locally, keep it in `.env` (already git-ignored) or export it
  in the shell.
- Every Flow-triggered run is a full rebuild. At this site's size that is
  cheap, but avoid firing on every field change if it becomes noisy.
- Pushing to `master` still deploys; the hook adds a second trigger.
