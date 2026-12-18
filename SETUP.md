# Arvind's Expenses — setup guide (Google Sheets version)

Files in this folder:

| File | What it is |
|---|---|
| `index.html` | The app. This is the only file that goes on Cloudflare Pages / GitHub Pages. |
| `Code.gs` | The backend. Pasted into Apps Script inside your Google Sheet. |
| `SETUP.md` | This guide. |

Total time: about 15 minutes, done once.

---

## Part 1 — Create the Sheet (1 min)

1. Go to https://sheets.google.com → **Blank spreadsheet**.
2. Name it `Arvind Expenses` (top-left). You don't need to type anything in it — the script creates an **Expenses** tab with the headers.

## Part 2 — Paste the script (3 min)

1. In the Sheet: **Extensions → Apps Script**. A new tab opens.
2. Rename the project (top-left "Untitled project") to `Arvind Expenses backend`.
3. In `Code.gs`, select everything that's there and delete it. Open `Code.gs` from this folder in Notepad, copy **everything**, paste it in. Press **Ctrl+S**.

## Part 3 — Timezone and secret code (3 min)

1. Left side, click the **⚙ Project Settings** gear.
2. **Time zone** → choose **(GMT+05:30) India Standard Time – Kolkata** (`Asia/Kolkata`).
3. Scroll down to **Script Properties** → **Add script property**:
   - Property: `APP_CODE`
   - Value: your secret code. Make it long and not guessable, e.g. three random words and a number: `pickle-tiger-lamp-27`.
   - Click **Save script properties**.

   The code lives only here and on your phone. It is **not** in `index.html`, so putting the page online does not reveal it.

4. Go back to the **< > Editor**. In the function dropdown at the top (next to *Debug*), pick **setup** and click **Run**.
   - Google asks for permission → **Review permissions** → choose your account.
   - You'll see "Google hasn't verified this app". That's normal for your own script: **Advanced → Go to Arvind Expenses backend (unsafe) → Allow**.
   - The log at the bottom should say: `Sheet "Expenses" ready. Script timezone: Asia/Kolkata (good). APP_CODE is set.`
   - Back in the Sheet, there is now an **Expenses** tab with the 12 column headers.

## Part 4 — Deploy as a web app (2 min)

1. In Apps Script, top-right: **Deploy → New deployment**.
2. Click the ⚙ next to *Select type* → **Web app**.
3. Fill in:
   - Description: `v1`
   - **Execute as: Me**
   - **Who has access: Anyone**
4. **Deploy** → copy the **Web app URL**. It looks like
   `https://script.google.com/macros/s/AKfycb…long…/exec` — it must end in **/exec**.

"Anyone" means anyone who has the URL can *reach* the script, but every request without the right `APP_CODE` gets "Wrong code" and no data. After 20 wrong codes in 10 minutes it refuses all codes for 10 minutes.

## Part 5 — Put the URL in the app (1 min)

Open `index.html` in Notepad, find this line near the top of the `<script>` section and paste your URL:

```js
const API_URL = 'PASTE-YOUR-WEB-APP-URL-HERE';   // https://script.google.com/macros/s/.../exec
```

becomes

```js
const API_URL = 'https://script.google.com/macros/s/AKfycb…/exec';
```

Save. Don't put the code anywhere in this file.

## Part 6 — Host the page (5 min)

Upload **only `index.html`** (not `Code.gs` or this guide).

**Option A — Cloudflare Pages**

1. https://dash.cloudflare.com → **Workers & Pages** → **Create** → **Pages** tab → **Upload assets** (direct upload).
2. Project name: `arvind-expenses` → **Create project**.
3. Drag in a folder that contains just `index.html` → **Deploy site**.
4. Your app is at `https://arvind-expenses.pages.dev`.
5. To update later: open the project → **Create deployment** → upload the new `index.html`.

**Option B — GitHub Pages**

1. GitHub → **New repository** → name `arvind-expenses` → **Public** → Create.
2. **uploading an existing file** → drag in `index.html` → **Commit changes**.
3. **Settings → Pages** → Source: *Deploy from a branch* → `main`, `/ (root)` → **Save**.
4. After ~1 minute: `https://<your-github-username>.github.io/arvind-expenses/`

Use a **separate repo** from Sunny and Vinni's app. (Both apps can sit on the same `github.io` address without clashing — this one stores everything under its own `ae_…` keys.)

## Part 7 — On your phone (1 min)

1. Open the link in Chrome (Android) or Safari (iPhone).
2. Enter your secret code once → **Unlock**. It's remembered on this phone.
3. Add to home screen: Chrome ⋮ → **Add to Home screen** / Safari Share → **Add to Home Screen**.

---

## Using the app

- **Add:** amount → **Groceries / Shopping / Misc** → *Submit expense*.
  - **Shopping:** type is optional; tap a chip (Clothes, Gold, Personal, Electronics, plus ones you use) or type your own.
  - **Misc:** "What is it for?" is required. Chips learn from what you enter most and most recently.
  - **Date:** defaults to today; tap to pick an earlier date. Future dates are blocked.
- Entries appear **immediately**. The orange card shows:
  - **Saving…** — sending to the Sheet in the background
  - **Offline · N waiting** — no internet (or Google busy); it keeps retrying and syncs by itself when you're back
  - **All changes saved** — everything is in the Sheet
- The app opens instantly from the copy saved on the phone, then quietly refreshes from the Sheet.
- **Summary:** tap a category (e.g. *Groceries · Total ₹900*) to open or close its list.
- **Edit (✎) / Delete (🗑)** on any entry.
- **New month:** on the 1st the page starts fresh at ₹0 (even if it was left open). Nothing is lost.
- **CSV:** *Download December (CSV)* for this month; earlier months under *Previous months*.
- **🔒 Lock:** forgets the code and the saved copy on this phone. You'll need the code to open it again. If it warns about unsynced changes, wait for "All changes saved" first.

## Where the data lives

Your Sheet → **Expenses** tab:

| Column | Meaning |
|---|---|
| `id` | Unique ID of this row (made by the phone, so a retried save never creates a duplicate). |
| `group_id` | Same for every version of one expense. |
| `version` | 1 for the original, 2, 3… after each edit. |
| `date`, `amount`, `category`, `detail` | The expense. `detail` = Shopping type or Misc description. |
| `created_at` | When this row was written (India time). |
| `edited` = **Y** | An old version that was replaced; `edited_at` says when. The new version is the row with the same `group_id` and the next `version`. |
| `deleted` = **Y** | Removed from the app but kept; `deleted_at` says when. |

The app shows only rows where `edited = N` and `deleted = N`.
It's fine to read, sort or filter the sheet, or add charts on another tab. Avoid editing rows by hand; if you must, don't change `id` or `group_id`, and keep `date` as `YYYY-MM-DD`.

## Changing things later

- **Change the code:** Apps Script → Project Settings → Script Properties → edit `APP_CODE`. The phone will say the saved code no longer works and ask for the new one; unsynced changes are kept and sync after you enter it.
- **Changed `Code.gs`?** Saving is not enough. **Deploy → Manage deployments → ✎ (edit) → Version: New version → Deploy.** The URL stays the same, so `index.html` doesn't change. (Don't use *New deployment* — that makes a new URL.)

## Troubleshooting

| Problem | Fix |
|---|---|
| "Paste your Web app URL into index.html first" | Part 5 wasn't done in the file you uploaded. |
| "Unexpected reply from Google" | Deployment access isn't **Anyone**, or the URL isn't the `/exec` one. Redo Part 4 and paste the new URL. |
| "Could not reach Google" on the code screen | No internet, or the URL has a typo. |
| "APP_CODE is not set in Script Properties" | Part 3 step 3 — check the property name is exactly `APP_CODE`. |
| "Too many wrong codes" | Wait 10 minutes, then enter the right code. |
| Stuck on "Offline · N waiting" with internet on | Open the Web app URL in a browser: it should say "Home Expenses backend is running". If it asks you to sign in or shows an error, redo Part 4. In Apps Script → **Executions** you can see errors. |
| Dates in the sheet look like `18/12/2026` | Someone typed into the sheet by hand; the app still reads them correctly. |
