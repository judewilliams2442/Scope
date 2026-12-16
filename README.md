# Scope
*Understand the policy. Decide what works for you.*
A Chrome extension that analyzes the privacy policy or Terms of Service open in your browser and
presents the available findings in plain language, with supporting excerpts where available.

The standalone privacy policy is in `privacy.html`. Ensure the Netlify publish directory includes
this file and its referenced logo and font assets before publishing its URL.

## Run it (2 minutes)

1. Chrome → `chrome://extensions` → turn on **Developer mode** (top right).
2. **Load unpacked** → pick this folder.
3. Use a current Chrome version. Open a site's privacy policy or Terms of Service, click the Scope extension, select the matching
summary type, and press **Analyze this page**.

Open `popup.html?demo=1` in a plain tab for a canned UI preview that does not make an API request.

## How it works

- `popup.js` grabs the open page's visible text **only when you press the button**. A toolbar
  click uses temporary `activeTab` access; if Scope opened automatically, Analyze requests
  permission for only that site. That optional permission remains until you revoke it in Chrome.
  The extension does not inspect page text in the background.
- The extension watches browser tab navigation and attempts to open the popup automatically when
  the active tab URL or title looks like a privacy policy or Terms of Service. Detection is
  heuristic; Chrome may restrict service-worker-triggered popup opening, so the extension can
  also be opened normally from the toolbar.
- `TermsOfService.js` provides the matching Terms of Service analyzer. The popup toggle switches
  between privacy-policy topics and terms-specific topics; the same backend validates exact
  supporting excerpts for either document type.
- `settings.js` manages the summary-preference controls and saved choices. `popup.html` loads it
  before `popup.js`, which uses the `ScopeSettings` API when preparing and filtering analysis.
- The popup's **Settings** button opens a separate preferences view, with a **Back** button to
  return to the main page. Analysis results stay hidden until the user presses **Analyze this page**,
  then remain available when the popup is reopened for the same page.
- The **Privacy overview** panel includes a general paragraph summary, separate from the
  category-specific bullet points and findings.
- `popup.js` reads the visible page text only after the user presses Analyze, then sends it to
  the `/api/fineprint` function on your own configured Netlify site. It never sends policy text
  to the old harness service, never calls Mistral directly, and never contains the Mistral API key.
- `netlify/functions/fineprint.mjs` validates the request, checks the configured model context,
  sends one chat-completions request to Mistral with the policy and only the selected categories,
  validates its JSON, and rejects supporting quotes that cannot be matched to the submitted text.
  Quote matching tolerates equivalent Unicode punctuation and whitespace, but returns the exact
  excerpt from the submitted text. It does not store policy text or results.
- The extension saves privacy and Terms analyses and source text in `chrome.storage.local` so
  closing the popup does not discard the result. A service worker clears both per-tab caches on
  navigation or tab close. Results are restored only when the page text and selected topics still
  match the saved analysis.
- The backend returns one evidence-backed finding or a not-found result for each requested
  category. If the model skips a category, the backend checks the policy for category terms and
  supplies a finding with an exact excerpt when it finds one; only topics with no supporting
  terms receive a not-found result. The popup validates the response again and displays only
  quotes found in the extracted page text. These checks do not guarantee that AI explanations
  are correct.
- The complete policy and selected categories are sent in one chat-completions request; text is
  not chunked or truncated. Policies larger than 100,000 UTF-8 bytes or estimated to exceed the
  configured model's context are rejected with an error.

### Summary preferences

Open **Settings** to independently include or exclude summary topics. Privacy Policy settings
cover location tracking, AI data training, personal information collection, third-party sharing,
targeted advertising, and retention/deletion. Terms of Service settings cover account termination,
payments, user-content licenses, dispute resolution, warranties and liability, governing law, and
changes to terms. All topics are on for new users. Choices are stored as booleans in
`chrome.storage.local`; missing fields default to on while existing fields are preserved. The
popup also migrates the earlier saved priority list.

The model is instructed to include only enabled topics in the overview and category findings. The
complete page text is still sent to the backend and Mistral so the selected topics can be found;
preferences do not limit what text is transmitted. If every category is off, Scope opens Settings
and does not send the policy.

### Backend setup and deployment

The backend runs on Netlify Functions and uses Node.js 20 or newer. Install the Netlify CLI
(`npm.cmd install -g netlify-cli` from PowerShell) for local development.

Create or use a Netlify site that you control, and deploy this repository's
`netlify/functions/fineprint.mjs` function and `netlify.toml` redirect so `/api/fineprint` reaches
the function. Set the endpoint in `api-config.js` and update `host_permissions` in `manifest.json`
to match that host. `test/extension.test.mjs` checks that the endpoint and permission stay aligned.
Configure these variables in your own Netlify site's environment settings (local `.env` values are
not deployed):

- `MISTRAL_API_KEY`: a server-side Mistral API key.
- `MISTRAL_MODEL`: an inference model available to that key, such as `ministral-3b-latest`.
- `SCOPE_ALLOWED_ORIGINS`: optional comma-separated additional extension origins. The origin
  pinned in `manifest.json` is already allowed by the function.
- `MISTRAL_CONTEXT_TOKENS`: optional override only if the Mistral model listing does not return
  `max_context_length`; set it to the model's documented context limit.

The `key` in `manifest.json` pins the extension ID, so unpacked installs on different computers
share the same origin: `chrome-extension://dfbdheagddjfckjgpjoigkknjiiccgmm`. The Netlify
function allows this origin by default; no per-computer allowlist update is needed. Before a
Chrome Web Store release, use the public key from the Web Store developer dashboard in the
manifest and update the function's built-in origin if the store ID differs.

The redirect limits requests to 10 per minute per IP and domain. Netlify's per-IP rate limit is not
a global spend cap; configure account-level usage controls and monitor Mistral usage as well.

For local Netlify development, configure `MISTRAL_API_KEY` and `MISTRAL_MODEL` in the ignored
`.env` file (use `.env.example` as a reference without overwriting an existing `.env`), then run
`netlify.cmd dev`. Add any extra origins to `SCOPE_ALLOWED_ORIGINS` only if needed. Point
`api-config.js` and the manifest host permission to your local Netlify dev URL while testing, then
restore your deployed URL.

After configuring the Netlify environment variables, link your site with `netlify.cmd link` and
deploy with `netlify.cmd deploy --prod`, or push to its linked Git branch. Reload the unpacked
extension. Never commit `.env`.

To test the deployed endpoint manually from PowerShell (this sends the file to Mistral and may
incur usage charges):

```powershell
$body = @{ policy = Get-Content .\policy.txt -Raw } | ConvertTo-Json -Compress
Invoke-RestMethod -Uri "https://your-netlify-site.netlify.app/api/fineprint" `
  -Method Post -ContentType "application/json" -Body $body
```

The backend uses Mistral's documented [chat-completions API](https://docs.mistral.ai/api/) and
Bearer API-key authentication. It requests JSON mode and uses the selected model's context limit
when supplied by Mistral. The response budget is 4,096 tokens and is included in the conservative
context preflight; Mistral remains the final authority and may reject a request at its true
context limit. There is no chunking, because partial analysis could omit important policy terms.
The model-list and analysis requests share a 50-second total timeout, leaving time within
Netlify's documented 60-second synchronous function limit. Plan-specific limits may be lower.

The endpoint is publicly reachable by design so installed extensions can use it. CORS allowlists
browser extension origins but is not authentication against non-browser callers. Before broad
distribution, configure Netlify-level rate limits or another server-side abuse control to protect
the Mistral account quota.

### Manual verification

Run all automated tests with `node --test test/*.test.mjs`. They mock Mistral and do not make paid
API requests. Then verify manually:

1. Load the unpacked extension, open its popup, and check that all privacy and Terms preferences
   are on. Change one in each group, close/reopen the popup, and confirm they remain off.
2. With a policy containing several topics, enable one category and analyze. Confirm the overview,
   findings, and unknowns stay within enabled topics. Confirm the complete page text is still
   transmitted for analysis.
3. Turn off all six and analyze. Confirm Settings opens with a message and no request is sent.
4. Repeat the preference tests in Terms mode. Close and reopen the popup and confirm the Terms
   result is restored; navigate to another page and confirm the saved result is cleared.
5. Cancel during an analysis request and confirm the request stops.
6. Test a long policy. Confirm Scope sends it whole if it fits the byte and estimated context
   limits, and shows an actionable error otherwise.
7. Confirm evidence quotes match the source text and the keyword fallback distinguishes a plain
   mention from an established practice.
8. Confirm the popup does not open for unrelated pages or inactive tabs, and that toolbar opening
   remains available.
