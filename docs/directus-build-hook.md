# Directus → Netlify build hook

Netlify builds when you push to `master`. It does **not** know when a post
changes inside Directus, so a CMS edit can sit unpublished until the next
push. A build hook closes that gap: Directus sends an HTTP request, Netlify
queues a build.

```
Publish/edit a post in Directus
        ↓  Directus Flow (Event Hook, action)
Read Data — the post's current status and site_id
        ↓
Transform Payload — flatten the row into two fields
        ↓
Condition — site_id = chandler-family and status = published
        ↓  resolve only
POST https://api.netlify.com/build_hooks/<id>
        ↓
Netlify builds and deploys the site
```

The guard reads the **stored row** rather than the trigger payload. That is
deliberate: an update event only carries the fields that changed, so the
payload alone cannot tell a published post's body edit from a draft edit.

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

1. **Settings → Flows → Create Flow**. Name it `Trigger site build`.
2. **Trigger: Event Hook**
   - Type: **Action (Non-Blocking)**
   - Scope: `items.update`
   - Collections: `posts`

   `items.update` only, on purpose: update events carry `keys`, while create
   events carry `key`, and the Read Data filter below uses `keys[0]`.
3. **Operation: Read Data** (key: `read_post`)
   - Collection: `posts`
   - IDs: **leave empty**
   - Query (raw editor):

     ```json
     {
       "filter": { "id": { "_eq": "{{ $trigger.keys[0] }}" } },
       "fields": ["status", "site_id"],
       "limit": 1
     }
     ```

   - Permissions: leave on **From Trigger**
4. **Operation: Transform Payload** (key: `post_guard`)

   ```json
   {
     "status": "{{ read_post[0].status }}",
     "site_id": "{{ read_post[0].site_id }}"
   }
   ```

   This flattens the one-row array into plain fields. The Condition operation
   is unreliable against arrays, but fine against an object.
5. **Operation: Condition** (key: `is_published`)
   - Condition Rules:

     ```json
     {
       "$last": {
         "status": { "_eq": "published" },
         "site_id": { "_eq": "chandler-family" }
       }
     }
     ```

   - **Resolve** → connect to the webhook.
   - **Reject** → leave empty; the flow ends and no build runs.
6. **Operation: Webhook / Request URL**
   - Method: `POST`
   - URL: the Netlify build hook URL
   - Headers: `Content-Type: application/json`
   - Body: `{"source":"directus","collection":"posts"}`
7. Save and enable the Flow.

### Gotchas that cost time

- **Do not put the item ID in Read Data's IDs field.** With a UUID primary
  key, a serialized or unresolved value makes `validateKeys` throw
  *"You don't have permission to access this."* — a misleading error that
  looks like a role problem. The Query filter above avoids it.
- **Update events have `keys`, not `key`.** `{{ $trigger.key }}` resolves to
  `undefined` on an update and the query fails with an invalid UUID.
- **A Condition reject is logged as a validation error**, for example
  *"Validation failed for field `$last` at `status`"*. That is the guard
  working, not a crash.
- **The operation keys must match the variables.** Read Data must be keyed
  `read_post`, or the Transform resolves to empty strings and the Condition
  rejects everything.
- **Keep the chain linear**: Trigger → Read Data → Transform → Condition →
  Webhook. If the Condition is connected straight to Read Data, `$last` is
  an array and every rule fails.

### What this does not cover

- **Deletes** — deleting a published post will not rebuild the site; push or
  run a build manually.
- **Creates** — a post created directly as published is not covered by
  `items.update`. Add a second flow with scope `items.create` and
  `{{ $trigger.key }}` in the filter if you need it.

## 4. End-to-end test

1. Edit a published post and save → build starts.
2. Save a draft → no build.
3. Edit another site's post → no build.
4. Netlify → Deploys should show the expected builds.

If no build starts:

- **Flow → Logs** — check which operation rejected or errored.
- **Netlify → Deploys** — confirm the hook URL is still listed.

## Operational notes

- Flow definitions are cached **in memory**. After editing a flow, restart
  the Directus container to be sure the change is live.
- The runtime image ships no `npm`/`npx`. If `CACHE_STORE` is `redis`, clear
  with `docker exec -it <container> node /directus/cli.js cache clear`;
  otherwise only a restart clears the cache.
- The hook URL is environment-specific and secret; do not commit it. Keep it
  in `.env` (git-ignored) if you need it locally.
- Pushing to `master` still deploys; the hook adds a second trigger.
