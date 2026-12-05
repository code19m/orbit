# Set up and deploy your own copy

This guide takes you from nothing to your own copy of Orbit on the internet. Each copy runs in its own Firebase project, on the free Spark plan, with no billing account.

Do the steps in order. Some steps need a value from an earlier step.

**Names in this guide.** Replace these with your own values:

- `<project-id>`: the ID of your Firebase project, for example `orbit-1a2b3`.
- `<site-id>`: the ID of your Firebase Hosting site. It is often the same as the project ID.
- `<hosting-domain>`: `<site-id>.web.app`. This is the address of your copy of Orbit.

**Console wording.** Menu names, button labels and free limits in this guide are as they were at the time of writing (December 2026). Google changes its consoles often. If a name is different, look for the closest match, and check the linked Google page.

## Contents

1. [Before you start](#1-before-you-start)
2. [Create the Firebase project and the web app](#2-create-the-firebase-project-and-the-web-app)
3. [Sign-in with Google](#3-sign-in-with-google)
4. [The database](#4-the-database)
5. [The AI](#5-the-ai)
6. [App Check](#6-app-check)
7. [Restrict the API key](#7-restrict-the-api-key)
8. [Build, deploy and give yourself access](#8-build-deploy-and-give-yourself-access)
9. [Check the AI once](#9-check-the-ai-once)
10. [Day-to-day tasks](#10-day-to-day-tasks)
11. [Troubleshooting](#11-troubleshooting)

## 1. Before you start

### What you need

- **A computer with Node.js 24** (the version in `.nvmrc`) and **Git**.
- **pnpm 10.** Node.js includes Corepack, a tool that installs the right pnpm version for you. Run `corepack enable` once.
- **A Google account.** It owns the Firebase project.
- **The Firebase CLI** (the `firebase` command-line tool). It comes with the project's dependencies, so you do not install it separately. Run it as `pnpm exec firebase`.

Get the code and install it:

```bash
git clone https://github.com/code19m/orbit.git
cd orbit
corepack enable
pnpm install
```

If you want to change the code, fork the repository on GitHub first and clone your fork.

### What it costs

Nothing. The project stays on the **Spark plan**, Firebase's no-cost plan, and has **no billing account**. When a free limit is used up, Firebase stops that product for your project until the limit resets. It cannot charge you, because the project has no billing account. ([Firebase pricing plans](https://firebase.google.com/docs/projects/billing/firebase-pricing-plans))

**Never link a billing account to this project.** Linking one moves the project to the **Blaze plan** (pay as you go) at once, and AI use would then cost money.

The free limits that matter for Orbit, at the time of writing:

| Limit | Free amount | Resets |
|---|---|---|
| Firestore document reads | 50,000 per day | Around midnight Pacific time |
| Firestore document writes | 20,000 per day | Around midnight Pacific time |
| Firestore document deletes | 20,000 per day | Around midnight Pacific time |
| Firestore stored data | 1 GiB | |
| Gemini free tier | A number of requests per minute and per day, set per model and per project | Daily limits at midnight Pacific time |
| AI requests per signed-in person | 100 per minute by default. Orbit asks you to lower it to 20 ([step 5](#5-the-ai)) | Every minute |
| reCAPTCHA assessments (App Check) | 10,000 per month | Each calendar month |

Sources: [Firestore quotas](https://firebase.google.com/docs/firestore/quotas), [Gemini API rate limits](https://aistudio.google.com/docs/rate-limits), [AI Logic quotas](https://firebase.google.com/docs/ai-logic/quotas), [reCAPTCHA tiers](https://docs.cloud.google.com/recaptcha/docs/compare-tiers).

What this means in practice:

- **Gemini.** The Gemini documentation does not list the free numbers for each model. It points to the [AI Studio rate limit page](https://aistudio.google.com/rate-limit), which shows your project's current limits. When you paste many items at once, Orbit drafts two at a time and retries a draft that hits a limit. A draft that fails three times waits in the Inbox with **Try again**.
- **Firestore.** Orbit reads only what a screen shows, to stay well within these limits for one person ([architecture.md §3](architecture.md#3-domain-model), "Read budget"). Exporting your data reads every document once.
- **reCAPTCHA.** App Check (see [step 6](#6-app-check)) uses one reCAPTCHA assessment each time it gets a new token: about twice an hour while Orbit is open, and once for each AI request. One person normally stays well below 10,000 a month. The documentation does not say what happens above this on a project without billing.
- **Everyone shares one project.** If you give other people access, they use the same free limits as you.

### Your data and Google

On the free tier of the Gemini Developer API, Google may use what you send to improve its products ([Gemini API pricing](https://aistudio.google.com/docs/pricing), "Used to improve our products"). Orbit sends the text you capture, its context sentence, your *About me* text and your voice clips. Do not capture anything private.

## 2. Create the Firebase project and the web app

### Create the project

1. Open the [Firebase console](https://console.firebase.google.com) and sign in with your Google account.
2. Create a new project. Give it a name, for example "Orbit".
3. Look at the **project ID** under the name. You can edit it now, but you cannot change it later. Write it down: this is `<project-id>`.
4. Google Analytics is optional. Orbit does not use it, so you can turn it off.
5. If the console offers a pricing plan, keep **Spark**. Do not add a billing account.
6. Click **Create project**.

([Firebase docs: add Firebase to a web app](https://firebase.google.com/docs/web/setup))

### Register the web app and its Hosting site

**Firebase Hosting** serves the app's files to the browser. Its **site** has an ID, and the ID gives you the address of your copy.

1. On the project overview page, click the **Web** icon (`</>`). If the project already has an app, click **Add app** first.
2. Enter a nickname, for example "Orbit web". Only you see it.
3. If the console offers to set up Firebase Hosting for this app (a checkbox or a question), choose yes. For the site ID, use your project ID if it is free.
4. Click **Register app**.
5. Write down the site ID: this is `<site-id>`. Your address, `<hosting-domain>`, is `<site-id>.web.app`.

Do this **before** you turn on sign-in in [step 3](#3-sign-in-with-google). The first Hosting site in a project becomes its default site. If you turn on Authentication first, Firebase creates the site by itself, and its ID may get 5 random characters added. ([Firebase docs: the default Hosting site](https://firebase.google.com/docs/hosting/default-site))

### Copy the web config into `.env.local`

The **web config** is a small set of values that tells the app which Firebase project to use. It is not secret: every browser that opens the app can read it.

1. In the Firebase console, open **Project settings** (the gear icon).
2. In the **Your apps** card, select your web app.
3. Select **Config** to see the config object. ([How to get the config object](https://support.google.com/firebase/answer/7015592))

In the `orbit` folder, copy the example file:

```bash
cp .env.example .env.local
```

Open `.env.local` and fill in:

| Line in `.env.local` | Value |
|---|---|
| `VITE_FIREBASE_API_KEY` | `apiKey` from the config |
| `VITE_FIREBASE_AUTH_DOMAIN` | `<site-id>.web.app`, **not** the `authDomain` from the config. [Step 3](#3-sign-in-with-google) explains why |
| `VITE_FIREBASE_PROJECT_ID` | `projectId` from the config |
| `VITE_FIREBASE_APP_ID` | `appId` from the config |

Leave `VITE_RECAPTCHA_ENTERPRISE_SITE_KEY` empty for now; you fill it in [step 6](#6-app-check). Keep `VITE_USE_EMULATORS=false` and `VITE_AI=firebase`.

Git ignores `.env.local`, so it stays on your computer.

### Connect the Firebase CLI

```bash
pnpm exec firebase login
pnpm exec firebase use <project-id>
```

`login` opens a browser to sign in. On a computer without a browser, use `pnpm exec firebase login --no-localhost`. `use` remembers the project for this folder on your computer; it writes nothing into the repository.

You can also print the web config with `pnpm exec firebase apps:sdkconfig web`.

## 3. Sign-in with Google

### Turn on Google sign-in

1. In the Firebase console, open **Security** > **Authentication**. Click **Get started** if you see it.
2. On the **Sign-in method** tab, choose **Google** and enable it. Choose a support email if the console asks for one.
3. Click **Save**.

([Firebase docs: Google sign-in](https://firebase.google.com/docs/auth/web/google-signin))

### Check the authorized domains

Firebase lets sign-in start only from addresses on its **authorized domains** list.

1. In **Authentication**, open the **Settings** tab, then **Authorized domains**.
2. Check that `<site-id>.web.app` and `<site-id>.firebaseapp.com` are in the list. If one is missing, click **Add domain** and add it.

Projects created after April 28, 2025 do not have `localhost` on this list, and Google advises against adding it to a project in real use. You need it only to run Orbit on your computer against this project ([see below](#optional-run-orbit-on-your-computer-against-this-project)). ([Firebase Auth FAQ](https://firebase.google.com/docs/auth/faq-and-troubleshooting))

### Use the Hosting domain as the auth domain

The **auth domain** (`VITE_FIREBASE_AUTH_DOMAIN`) is the address of a small Firebase page, `/__/auth/handler`, that finishes sign-in. In [step 2](#copy-the-web-config-into-envlocal) you set it to `<site-id>.web.app`, the same address that serves Orbit. Now tell Google that this page may receive sign-ins:

1. Open the [Google Cloud console](https://console.cloud.google.com) and select your project. A Firebase project is also a Google Cloud project, with the same ID.
2. Open **Google Auth Platform** > **Clients**. The same list is in **APIs & Services** > **Credentials**, under **OAuth 2.0 Client IDs**.
3. Open the web client that Firebase made for Google sign-in. At the time of writing it is named "Web client (auto created by Google Service)". To be sure, compare its client ID with the **Web client ID** in the Firebase console, under **Authentication** > **Sign-in method** > **Google** > **Web SDK configuration**.
4. Under **Authorized redirect URIs**, add exactly:

   ```text
   https://<site-id>.web.app/__/auth/handler
   ```

   It must start with `https://` and end with `/__/auth/handler`, with no `*`.
5. Click **Save**. Google says a change can take from 5 minutes to a few hours to work. ([Google Cloud: manage OAuth clients](https://support.google.com/cloud/answer/15549257))

**Why.** Orbit opens Google sign-in in a popup. When the browser blocks the popup, Orbit uses a full-page **redirect** instead: the page goes to Google and comes back. The redirect needs the sign-in page and the app to share browser storage. By default the sign-in page lives on `<site-id>.firebaseapp.com`, which is a different site from the app. Chrome 115 and later, Firefox 109 and later, and Safari 16.1 and later block such **third-party storage** (storage that a page from another site keeps inside your page), so the redirect would fail. When the auth domain is the app's own address, nothing is third-party, and the redirect works. Google sends a sign-in back only to an address on the client's list of **redirect URIs**, so the new address must be there. This is option 1 in Firebase's [best practices for signInWithRedirect](https://firebase.google.com/docs/auth/web/redirect-best-practices).

Always open Orbit at `https://<site-id>.web.app`. On the `firebaseapp.com` address, the redirect sign-in has the same problem.

## 4. The database

Orbit stores everything in **Cloud Firestore**, Firebase's database.

### Create the database

1. In the Firebase console, open **Databases & Storage** > **Firestore**, and click **Create database**.
2. If the console asks for an edition, choose **Standard**.
3. Choose a **location**: where Google stores your data. **You cannot change it later.** Choose one close to you:
   - A multi-region location, such as `eur3` (Europe) or `nam5` (United States), keeps working even if one Google region fails.
   - A single region, such as `europe-west1` (Belgium), writes a little faster.

   Either is fine for Orbit. If you cannot choose, the project's location was already set. ([Firestore locations](https://firebase.google.com/docs/firestore/locations))
4. For the security rules, choose **production mode**. It refuses all reads and writes until you deploy Orbit's rules in the next step. Never choose test mode: it lets anyone read and change your data.
5. Click **Create**.

([Firebase docs: Firestore quickstart](https://firebase.google.com/docs/firestore/quickstart))

### Deploy the rules and indexes

**Security rules** (`firestore.rules`) decide who may read and write each document. **Indexes** (`firestore.indexes.json`) let Firestore answer Orbit's queries.

```bash
pnpm exec firebase deploy --only firestore
```

Create the database in the console **first**. If no database exists, this command creates one by itself in `nam5` (United States), and you cannot move it later.

New indexes take a few minutes to build. The **Indexes** tab of Firestore shows when they are ready.

## 5. The AI

Orbit calls Gemini through **Firebase AI Logic**, a Google service that passes the app's requests to Gemini without putting an API key in the app. Orbit uses the **Gemini Developer API**, which has a free tier on the Spark plan. ([AI Logic pricing](https://firebase.google.com/docs/ai-logic/pricing))

### Turn on AI Logic

1. In the Firebase console, open **AI Services** > **AI Logic**, and click **Get started**.
2. When asked to choose a Gemini API provider, choose **Gemini Developer API**.
3. Follow the remaining steps. They turn on the Gemini Developer API and the Firebase AI Logic API for your project.

([Firebase docs: get started with AI Logic](https://firebase.google.com/docs/ai-logic/get-started?platform=web&api=dev))

You do not need a Gemini API key, and the setup does not give you one. Never put a Gemini API key in `.env.local` or in the code. ([AI Logic FAQ](https://firebase.google.com/docs/ai-logic/faq-and-troubleshooting))

The setup also turns on **App Check** enforcement for AI Logic; since November 2, 2026, Firebase does this for every project. AI requests therefore fail until you finish [step 6](#6-app-check). ([AI Logic and App Check](https://firebase.google.com/docs/ai-logic/app-check))

The model is set in one place, `AI_MODEL` in `src/ai/gemini.ts` (`gemini-3.5-flash-lite` at the time of writing). Firebase lists it as stable and usable without billing. ([AI Logic models](https://firebase.google.com/docs/ai-logic/models))

### Lower the per-person AI limit to 20 requests a minute

AI Logic does not check Orbit's list of allowed accounts. Anyone who signs in on your address can use your Gemini free tier, up to this limit, but cannot read or write any data. A lower limit keeps a stranger from using up your free tier quickly ([ADR 0005](decisions/0005-gemini-via-firebase-ai-logic.md)).

1. Open the [Firebase AI Logic API page](https://console.cloud.google.com/apis/library/firebasevertexai.googleapis.com) in the Google Cloud console, for your project.
2. Click **Manage**, then the **Quotas & System Limits** tab.
3. Filter the table for **Generate content requests**.
4. Select the rows it shows. At the end of a row, open the menu and choose **Edit quota**.
5. Enter `20` as the new value, click **Done**, then **Submit request**.

([Firebase docs: AI Logic quotas](https://firebase.google.com/docs/ai-logic/quotas))

## 6. App Check

**App Check** lets Firebase refuse requests that do not come from your copy of Orbit, such as a script that copied your config. In the browser it uses **reCAPTCHA Enterprise**, a Google service that checks the visitor in the background, without a puzzle.

### Create the reCAPTCHA key

1. In the Google Cloud console, open the [Fraud Defense page](https://console.cloud.google.com/security/recaptcha). Check that your project is selected at the top.
2. If Google asks you to enable the reCAPTCHA Enterprise API, enable it.
3. Create a key for the **Web** platform.
4. Add both domains: `<site-id>.web.app` and `<site-id>.firebaseapp.com`.
   - Never add `localhost`. It would let anyone run your copy from their own computer. Use a debug token instead (below).
5. Leave **Use checkbox challenge** off.
6. Copy the key's ID into `.env.local`:

   ```bash
   VITE_RECAPTCHA_ENTERPRISE_SITE_KEY=<the key ID>
   ```

([Firebase docs: App Check with reCAPTCHA Enterprise](https://firebase.google.com/docs/app-check/web/recaptcha-enterprise-provider))

### Register the web app with App Check

1. In the Firebase console, open **Security** > **App Check**, and the **Apps** tab.
2. Choose your web app, choose **reCAPTCHA Enterprise**, and paste the same key ID.
3. Keep the other settings as they are, and click **Save**. On the Spark plan, the risk threshold can only be 0.1, 0.3, 0.5, 0.7 or 0.9; the default, 0.5, is fine.

### Enforce App Check

**Enforce** means: Firebase refuses every request that has no valid App Check token. In **Security** > **App Check**, open the **APIs** tab:

- **Cloud Firestore:** open its row, click **Enforce**, and confirm. It can take up to 15 minutes to start working. ([Firebase docs: enable enforcement](https://firebase.google.com/docs/app-check/enable-enforcement?platform=web))
- **Firebase AI Logic:** it should already say **Enforced**. If it says **Unenforced**: open its row, click **Set up**, choose **Enforced** for baseline protection, then **Continue**. ([AI Logic and App Check](https://firebase.google.com/docs/ai-logic/app-check))
- **Replay protection for AI Logic:** turn it on. **Replay protection** makes each App Check token work only once, so a token copied from your browser cannot be used to send more AI requests. Orbit already asks for a new single-use ("limited-use") token for each AI request, so it works with this setting. Open the **Firebase AI Logic** row and click **Set up** below the graphs. For **Baseline protection**, choose **Enforced**, then **Continue**. For **Replay protection**, choose **Enforced**, then **Continue**, and confirm. Orbit's design ([ADR 0005](decisions/0005-gemini-via-firebase-ai-logic.md)) expects both. Google says single-use tokens can add a little delay to each request.

### Optional: run Orbit on your computer against this project

Most work on Orbit uses the local emulators and needs none of this ([CONTRIBUTING.md](../CONTRIBUTING.md#development-setup)). Do this only after [step 7](#7-restrict-the-api-key). To run `pnpm dev` against your real project:

1. **Debug token.** A **debug token** lets a browser on your computer pass App Check without reCAPTCHA. In **Security** > **App Check** > **Apps**, open the menu of your web app, choose **Manage debug tokens**, and add a token. Put it in a new file, `.env.development.local`:

   ```bash
   VITE_APPCHECK_DEBUG_TOKEN=<the debug token>
   ```

   **Only in `.env.development.local`, never in `.env.local`.** `pnpm build` reads `.env.local` and copies every `VITE_` value into the files it builds. Anyone who reads the token from your deployed copy could pass App Check. Only `pnpm dev` reads `.env.development.local`. Do not commit the token. If it leaks, delete it in the console at once. ([Firebase docs: App Check debug provider](https://firebase.google.com/docs/app-check/web/debug-provider))
2. **Authorized domain.** Add `localhost` to the authorized domains ([step 3](#check-the-authorized-domains)). Remove it when you are done.
3. **API key.** Add `http://localhost:5173/*` to the key's website restrictions ([step 7](#7-restrict-the-api-key)).

When you are done: remove `localhost` from the authorized domains, remove `http://localhost:5173/*` from the key, and delete the debug token in the console.

## 7. Restrict the API key

The **API key** in the web config is public by design: it is in the files of every copy of the app. Restricting it limits which websites may use it and which Google services it reaches. The security rules and App Check remain the real protection. ([Firebase docs: API keys](https://firebase.google.com/docs/projects/api-keys))

1. In the Google Cloud console, open **APIs & Services** > **Credentials**.
2. Under **API keys**, open the key whose value is your `VITE_FIREBASE_API_KEY`. It is usually named "Browser key (auto created by Firebase)".
3. Under **Application restrictions**, choose **Websites**. Add these two, one at a time:

   ```text
   https://<site-id>.web.app/*
   https://<site-id>.firebaseapp.com/*
   ```

4. Under **API restrictions**, choose **Restrict key**. Firebase already limits this key to Firebase services. Select the APIs below, which Firebase's API key page lists for the services Orbit uses, and remove the others:

   | API | Used for |
   |---|---|
   | Identity Toolkit API | Sign-in |
   | Token Service API | Sign-in |
   | Cloud Firestore API | The database |
   | Cloud Datastore API | The database |
   | Firebase App Check API | App Check |
   | Firebase AI Logic API | The AI |
   | Firebase Management API | All Firebase products |
   | Cloud Logging API | All Firebase products |

   You can select only APIs that are turned on in your project. If one is not in the list, skip it. **Never add** the Gemini Developer API (Generative Language API) to this key: anyone could then call Gemini with it. ([AI Logic FAQ](https://firebase.google.com/docs/ai-logic/faq-and-troubleshooting))
5. Click **Save**.

([Google Cloud docs: restrict API keys](https://docs.cloud.google.com/docs/authentication/api-keys))

## 8. Build, deploy and give yourself access

### Build and deploy

Check that `.env.local` now has all five values: the four from [step 2](#copy-the-web-config-into-envlocal) and the reCAPTCHA key from [step 6](#create-the-recaptcha-key). Then:

```bash
pnpm build
pnpm exec firebase deploy --only firestore,hosting
```

`pnpm build` puts the app in `dist/`. The deploy sends the rules and indexes (`firestore`) and the app's files (`hosting`). At the end, the CLI prints your Hosting URL.

### First sign-in

1. Open `https://<site-id>.web.app`.
2. Click **Continue with Google** and choose your account.
3. You see "This account does not have access to this copy of Orbit." This is expected. Orbit lets in only the accounts on its **allowlist** (a list of allowed accounts), and the list is still empty ([ADR 0009](decisions/0009-allowlist-access.md)).

### Give yourself access

The allowlist is the `access` collection in Firestore. Each allowed account has one document there, named by its **UID**: the ID that Firebase gives each account, a string of letters and digits.

1. **Find your UID.** In the Firebase console, open **Security** > **Authentication** > **Users**. Find the row with your email, and copy its user UID.
2. **Create the access document.** Open **Databases & Storage** > **Firestore**, the **Data** tab, and click **Start collection**.
   - Collection ID: `access`
   - Document ID: paste your UID, exactly, with no spaces.
   - Fields: the rules and the app only check that the document exists; they do not read any field. Add one field as a note for yourself, for example `name` (string) with your name.
   - Click **Save**.
3. **Reload Orbit** in the browser. You now see Today.

The rules let a signed-in account read only its own `access` document, and no one can write one from the app. Only you, in the console, can change the allowlist.

## 9. Check the AI once

Do this once after your first deploy. The draft for an item with no kind and three translation languages has the largest answer shape that Orbit asks Gemini for. Gemini may refuse a shape it finds too complex, and only a real request shows this ([architecture.md §5](architecture.md#5-ai)).

1. In Orbit, open **Settings** > **Translations**, and add a third language. (Uzbek and Russian are there by default.)
2. Open **Capture** (the Capture button, or ⌘K / Ctrl+K on a laptop). Type a word, for example `take off`. Leave **Kind** on **Let the AI decide**, and save.
3. Open the **Inbox**. The item shows "Writing the card", then **Ready**.
4. Open the item. The card shows translations in all three languages.

If the item shows "Waiting to retry", the first attempt failed. Orbit tries again by itself for about 5 minutes; wait.

If the item then shows "Could not write the card" with "The AI could not answer. Try again later.", and **Try again** fails the same way, first check [steps 5 to 7](#5-the-ai). If they are correct, find Gemini's own reason: open the browser's developer tools, then the **Network** tab, click **Try again** in Orbit, and click the failed request whose name contains `generateContent`. Copy its **Response** and report it in a [GitHub issue](https://github.com/code19m/orbit/issues). (Orbit does not write the reason to the console.)

Afterwards you can remove the third language and discard the test item.

## 10. Day-to-day tasks

### Update your copy

```bash
git pull
pnpm install
pnpm build
pnpm exec firebase deploy --only firestore,hosting
```

Deploy `firestore` and `hosting` together, so the rules always match the app. Orbit then shows "A new version of Orbit is ready." when you next open it or come back to it, and within an hour if it stays open. Click **Reload**. Orbit never shows this during a practice session.

After each update, compare `.env.example` with your `.env.local`. If an update needs a new value, Orbit shows "Orbit is not set up yet." with its name ([Troubleshooting](#11-troubleshooting)). A new index takes a few minutes to build after the deploy.

### Add another person

1. Send them your address, `https://<site-id>.web.app`. They sign in and see the no-access message.
2. In **Authentication** > **Users**, copy their UID.
3. In Firestore, open the `access` collection, click **Add document**, and create a document with their UID as its ID, the same way as [your own](#give-yourself-access).
4. They reload Orbit.

Tell them three things first:

- Their data is kept apart from yours, and the rules stop each of you from reading the other's. But as the project's owner, you can read their data in the Firebase console.
- What they capture is sent to Google's Gemini API, and on the free tier Google may use it ([Your data and Google](#your-data-and-google)).
- You all share one set of free limits.

### Remove access

1. In Firestore, open `access`, select their document, and delete it.
2. The rules then refuse their writes and new reads. The next time they open Orbit, they see the no-access message.

Their data stays under `users/<their-uid>`. To delete it as well:

```bash
pnpm exec firebase firestore:delete users/<their-uid> --recursive
```

The command asks you to confirm. Each deleted document counts toward the 20,000 deletes a day. You can also delete their account in **Authentication** > **Users**. They could still sign in again with Google and use the AI up to the per-person limit, as anyone can ([step 5](#lower-the-per-person-ai-limit-to-20-requests-a-minute)).

### Export your data

In Orbit, open **Settings** > **Your data** > **Export all data**. Orbit downloads `orbit-export-YYYY-MM-DD.json`, with your settings, topics, items, cards and reviews. Each person exports their own data. An export reads each of your documents once, which counts toward the 50,000 reads a day.

## 11. Troubleshooting

When something fails, open the browser's developer tools and read the console. Orbit writes the error that stopped a screen there, after `Orbit:`.

### Messages in Orbit

| What you see | Likely cause | Fix |
|---|---|---|
| "Orbit is not set up yet." and a list of names | These values were empty in `.env.local` when you built. A production build also needs `VITE_RECAPTCHA_ENTERPRISE_SITE_KEY` | Fill them in ([step 2](#copy-the-web-config-into-envlocal), [step 6](#create-the-recaptcha-key)). Then `pnpm build` and deploy again |
| "This account does not have access to this copy of Orbit." | There is no `access/<UID>` document for this account | [Give the account access](#give-yourself-access). Check that the collection is `access`, all lowercase, and that the document ID is the UID exactly. Then reload |
| The same message, though the access document is correct | The rules were not deployed, or App Check refused the request: Firestore then refuses the read in the same way | Run `pnpm exec firebase deploy --only firestore`. Check [step 6](#6-app-check): the key ID in `.env.local`, both domains on the reCAPTCHA key, the app registered in App Check. After you enforce App Check, wait up to 15 minutes. Then rebuild, deploy and reload |
| "Could not sign in. Try again in a moment." | Google sign-in is off, the address is not an authorized domain, or the API key does not allow this website | Check [step 3](#3-sign-in-with-google) and [step 7](#7-restrict-the-api-key). Open Orbit at `https://<site-id>.web.app` |
| Google's page shows "Error 400: redirect_uri_mismatch" | The OAuth client does not list `https://<site-id>.web.app/__/auth/handler` | Add it ([step 3](#use-the-hosting-domain-as-the-auth-domain)). A change can take from 5 minutes to a few hours |
| "Could not sign in. Check your connection and try again." | The browser could not reach Google | Check your connection, then try again |
| "Orbit could not start." | Orbit could not read the account's access: no connection, or no Firestore database | Check your connection. Check that the database exists ([step 4](#4-the-database)) |
| "This screen could not be shown." | Often an index that is missing or still building, just after a deploy | Run `pnpm exec firebase deploy --only firestore`, wait until the **Indexes** tab shows the indexes are ready, then click **Try again** |
| "The AI could not answer. Try again later." | App Check refused the request, AI Logic is not set up, the API key does not allow the Firebase AI Logic API, or Gemini refused the request | Check [steps 5 to 7](#5-the-ai), then [step 9](#9-check-the-ai-once) |
| "The AI has reached its limit for now. Try again in a few minutes." | The per-person limit (20 a minute), or the Gemini free tier for the day, is used up | Wait. Daily limits reset at midnight Pacific time. See [What it costs](#what-it-costs) |
| "Could not reach the AI. Check your connection." | The request did not reach Google | Check your connection |
| "The AI is busy. Try again later." | Google's server had a problem, or did not answer within 60 seconds | Try again later |
| "No connection. Orbit will continue when you are back online." | The device is offline. Orbit needs the internet ([ADR 0008](decisions/0008-online-only.md)) | It goes away by itself when the connection returns |

### Problems while deploying

| What you see | Cause | Fix |
|---|---|---|
| The deploy asks for a Hosting site name ("No Hosting site detected") | The project has no Hosting site yet | Stop with Ctrl+C. Create the site as in [step 2](#register-the-web-app-and-its-hosting-site), or run `pnpm exec firebase hosting:sites:create <site-id>`. Use that site's address in `.env.local` and everywhere in this guide |
| "Invalid project selection" | The CLI is signed in with another account, or the project ID is wrong | Run `pnpm exec firebase login --reauth` and `pnpm exec firebase use <project-id>` again |
| The database was created in `nam5`, but you wanted another location | `deploy --only firestore` ran before the database was created in the console | The location cannot change. If the database is still empty and the location matters to you, start again with a new project |
