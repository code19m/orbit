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
10. [Check the headers and the content security policy](#10-check-the-headers-and-the-content-security-policy)
11. [Check once on a real device](#11-check-once-on-a-real-device)
12. [Day-to-day tasks](#12-day-to-day-tasks)
13. [Troubleshooting](#13-troubleshooting)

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
| reCAPTCHA assessments (App Check) | 10,000 per month, for your whole Google Cloud organization, not per project | On the 1st of each calendar month |

Sources: [Firestore quotas](https://firebase.google.com/docs/firestore/quotas), [Gemini API rate limits](https://aistudio.google.com/docs/rate-limits), [AI Logic quotas](https://firebase.google.com/docs/ai-logic/quotas), [reCAPTCHA tiers](https://docs.cloud.google.com/recaptcha/docs/compare-tiers), [reCAPTCHA billing](https://cloud.google.com/recaptcha/docs/billing-information).

What this means in practice:

- **Gemini.** The Gemini documentation does not list the free numbers for each model. It points to the [AI Studio rate limit page](https://aistudio.google.com/rate-limit), which shows your project's current limits. When you paste many items at once, Orbit drafts two at a time and retries a draft that hits a limit. A draft that fails three times waits in the Inbox with **Try again**.
- **Firestore.** Orbit reads only what a screen shows, to stay well within these limits for one person ([architecture.md §3](architecture.md#3-domain-model), "Read budget"). Exporting your data reads every document once.
- **reCAPTCHA.** App Check (see [step 6](#6-app-check)) uses one reCAPTCHA **assessment** (one check of the visitor) each time it gets a new token ([App Check with reCAPTCHA Enterprise](https://firebase.google.com/docs/app-check/web/recaptcha-enterprise-provider)): about twice every 7 days on each device you use, with the token time you set in step 6, and once for each AI request, because each AI request needs a new single-use token ([AI Logic and App Check](https://firebase.google.com/docs/ai-logic/app-check)). One person normally stays well below 10,000 a month. Without billing, reCAPTCHA refuses every assessment above 10,000 (HTTP 429) until the 1st of the next month. But a stranger who signs in can use them up in a few hours, and Orbit then most likely stops working for you too. See [App Check runs out of assessments](#app-check-runs-out-of-assessments).
- **Everyone shares one project.** If you give other people access, they use the same free limits as you.

### Your data and Google

On the free tier of the Gemini Developer API, Google may use what you send to improve its products ([Gemini API pricing](https://aistudio.google.com/docs/pricing), "Used to improve our products"). Orbit sends the text you capture, its context sentence, your *About me* text, your questions and your practice sentences. Do not capture anything private. What you say to the microphone stays on your device.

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
3. Set the token's **time to live** (TTL) to 7 days. The default is 1 hour. A device keeps its token, and Google has to check the browser again only when that token is too old, which slows the start of Orbit. With 7 days, a device you use at least every three days gets its next token in the background and never waits for it. The price: a stolen token works for longer too. Your data stays safe, as only accounts with access can read it, and AI requests use single-use tokens of their own. ([App Check with reCAPTCHA Enterprise](https://firebase.google.com/docs/app-check/web/recaptcha-enterprise-provider))
4. Keep the other settings as they are, and click **Save**. On the Spark plan, the risk threshold can only be 0.1, 0.3, 0.5, 0.7 or 0.9; the default, 0.5, is fine.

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
pnpm exec firebase deploy --only firestore,hosting
```

The deploy sends the rules and indexes (`firestore`) and the app's files (`hosting`). At the end, the CLI prints your Hosting URL.

Before it sends the app, the deploy always builds it again (`pnpm build`, which puts the app in `dist/`) and checks the build (`pnpm check:deploy`). The check stops the deploy, and names the problem, when the build would not work for real users:

- a value in `.env.local` is empty, or
- `VITE_USE_EMULATORS=true` or `VITE_AI=fake`: the app would use the local emulators or the test AI, or
- `VITE_APPCHECK_DEBUG_TOKEN` is set: the build would contain the debug token ([step 6](#optional-run-orbit-on-your-computer-against-this-project)), or
- `VITE_FIREBASE_PROJECT_ID` is not the project you deploy to (the one `pnpm exec firebase use` chose).

Nothing is sent until the check passes, not even the rules. Fix what the check names, and run the deploy again.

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

Do this once after your first deploy. The draft for an item with no kind, with three translation languages and a list of topics, has the largest answer shape that Orbit asks Gemini for. Gemini may refuse a shape it finds too complex, and only a real request shows this ([architecture.md §5](architecture.md#5-ai)).

1. In Orbit, open **Settings** > **Translations**, and add a third language. (Uzbek and Russian are there by default.) Then, under **Topics**, add a few topics for your study questions, for example `Physics`.
2. Open **Capture** (the Capture button, or ⌘K / Ctrl+K on a laptop). Type a word, for example `take off`. Leave **Kind** on **Let the AI decide**, and save.
3. Open the **Inbox**. The item shows "Writing the card", then **Ready**.
4. Open the item. The card shows translations in all three languages.

If the item shows "The AI is busy." (or another message with a clock), the first attempt failed. Orbit tries again by itself for about 5 minutes; wait.

If the item then shows "The AI could not write this card." with "The AI could not answer. Try again later.", and **Try again** fails the same way, first check [steps 5 to 7](#5-the-ai). If they are correct, find Gemini's own reason: open the browser's developer tools, then the **Network** tab, click **Try again** in Orbit, and click the failed request whose name contains `generateContent`. Copy its **Response** and report it in a [GitHub issue](https://github.com/code19m/orbit/issues). (Orbit does not write the reason to the console.)

Afterwards you can remove the third language and the topics, and discard the test item.

## 10. Check the headers and the content security policy

Do this once after your first deploy, and again after an update that changes `firebase.json`.

### Caching

Firebase Hosting sends the **headers** (extra lines in each answer) that `firebase.json` sets. Two of its rules match the files in `/assets/`: one says "never keep" (`no-cache`), the other "keep for a year" (`immutable`). Firebase says only that "matching rules are applied in the order they are defined", not which one wins when two match ([Hosting headers](https://firebase.google.com/docs/hosting/full-config#headers)). So check the answers yourself. Open `https://<hosting-domain>/`, open the browser's developer tools, and in the **Network** tab copy the address of any file under `/assets/`. Then:

```bash
curl -sI https://<hosting-domain>/assets/<file> | grep -i cache-control
curl -sI https://<hosting-domain>/ | grep -i cache-control
```

The first must say `cache-control: public, max-age=31536000, immutable`; the second `cache-control: no-cache`.

- If the first says `no-cache`, Orbit works, but loads its files again more often than it needs to.
- If the second says `immutable`, browsers may keep an old version of the page for a year and never see an update. [Open an issue](https://github.com/code19m/orbit/issues) and do not share that copy until it is fixed.

### Content security policy

A **content security policy** (CSP) tells the browser which scripts, connections, frames and images the app may use, so injected code cannot run or send your data away. Orbit sends its full policy in **report-only** mode first (the `Content-Security-Policy-Report-Only` header in `firebase.json`): the browser blocks nothing, but writes a message to the console for each thing the policy would block. Check it, then make it enforced.

The full policy is only for Orbit's own pages: every address except those under `/__/`. Firebase serves its sign-in pages there (`/__/auth/handler` and `/__/auth/iframe`). They run a script written into the page and call `www.googleapis.com`, which the full policy would block. So `firebase.json` gives `/__/` only the short policy that is already enforced (`frame-ancestors`, `base-uri`, `object-src`). Firebase does not say whether Hosting adds `firebase.json` headers to `/__/` pages at all, so step 1 checks it.

**Open Orbit only at `https://<site-id>.web.app`**, the address in `VITE_FIREBASE_AUTH_DOMAIN`. The policy accepts frames only from the address the page came from, and sign-in uses a hidden frame from the auth domain. On `<site-id>.firebaseapp.com`, that frame comes from another address, so sign-in would fail there once the policy is enforced.

1. Check which policy each kind of page gets:

   ```bash
   curl -sI https://<hosting-domain>/ | grep -i content-security
   curl -sI https://<hosting-domain>/__/auth/handler | grep -i content-security
   ```

   - The first must print two lines: `content-security-policy: frame-ancestors 'self'; base-uri 'self'; object-src 'none'` and `content-security-policy-report-only: default-src 'self'; …`.
   - The second must not print a `content-security-policy-report-only` line. It prints either nothing (Hosting adds no headers there) or only `content-security-policy: frame-ancestors 'self'; base-uri 'self'; object-src 'none'`.
   - If the second prints the report-only line, Hosting does not keep the full policy off `/__/`. Do not make the policy enforced: sign-in would break. [Open an issue](https://github.com/code19m/orbit/issues).
2. Open `https://<site-id>.web.app/` in Chrome, open the developer tools, and keep the **Console** tab open.
3. Use every part of Orbit once:
   - Sign out and sign in again. Then sign in once more with the browser's pop-ups blocked for your address, so sign-in uses the full-page redirect.
   - Tap the microphone in a field, download the speech model, and speak. Capture a word and a question. Wait for the drafts, then refine one and ask about it in the Inbox, and approve it.
   - Practise, including a card where you write a sentence. Open the Library and an item. In Settings, change the theme and export your data.
   - Turn the connection off for a few seconds, then on again.
4. Look for console messages that start with `[Report Only]`. Each one names what would be blocked and the rule (the **directive**, such as `connect-src`) that blocks it.

If there are no messages, make the policy enforced. In `firebase.json`, in the rule whose `source` is `!/__/**`, delete the `Content-Security-Policy` entry and rename the key `Content-Security-Policy-Report-Only` to `Content-Security-Policy`. Leave the rule for `/__/**` as it is. Deploy again. Then run the two commands of step 1 again: the first now prints one `content-security-policy` line that starts with `default-src`, and the second the same as before. Repeat step 3 once, to see that everything still works.

If there are messages, add the address each one names to the directive it names, in the report-only policy. Then deploy and check again. Add only Google or Firebase addresses that you can explain. If a message names no address, or you are unsure, [open an issue](https://github.com/code19m/orbit/issues) with the messages.

The policy allows the short script in `index.html`, which applies the saved theme before the first paint, by its **hash** (a fingerprint of its exact text). If you change that script, a unit test fails until you put its new hash into `firebase.json`. Another test fails if a policy that limits scripts or connections reaches the `/__/` pages.

## 11. Check once on a real device

Some things only a real phone shows. Do this once after your first deploy.

### Speaking

1. On each phone and computer you use, open Orbit in the browser you use there, and tap the microphone in the field on **Today**.
2. Click **Download**, wait for "Voice input is ready.", and tap the microphone again. The browser asks whether Orbit may use it: allow it.
3. Say a sentence in each of your languages, with a pause between them. The words must come while you speak, each in its own language. Press Escape, or empty the field, and nothing is saved.
4. Turn on airplane mode, and do step 3 again. It must work the same.

So far this was tried in Chrome only. If it does not work in your browser, [open an issue](https://github.com/code19m/orbit/issues) with the name of the browser, the device and what you see.

### Sharing on Android

When you share to Orbit from another app, Orbit saves at once only if the page has no **referrer** (the address of the page that opened it). This keeps links on websites from adding to your Inbox by themselves ([architecture.md §6](architecture.md#6-security)). Chrome on Android may give a share the sharing app as its referrer, as an `android-app://` address. Then Orbit asks **Save this to your Inbox?** for every share from that app. That is safe, but one tap more. Only a real share shows which apps do this.

1. On an Android phone, open Orbit in Chrome, sign in, and install it: Chrome's menu > **Add to home screen** > **Install**.
2. Turn on **USB debugging** on the phone (**Settings** > **Developer options**), and connect it to your computer with a cable.
3. On the computer, open `chrome://inspect/#devices` in Chrome.
4. On the phone, open a page in Chrome, tap **Share**, and choose **Orbit**.
5. On the computer, find the Orbit page under your phone and click **inspect**. In the **Console** tab, type `document.referrer` and press Enter. Note what it prints, and whether Orbit saved at once or asked first.
6. Do steps 4 and 5 again, sharing text from one other app, such as Google Keep or Messages.
7. Remove the test items from your Inbox.

If both shares saved at once and `document.referrer` printed `''` (an empty string), all is as expected. If a share asked first and the referrer starts with `android-app://`, [open an issue](https://github.com/code19m/orbit/issues) with the app's name and the referrer.

## 12. Day-to-day tasks

### Update your copy

```bash
git pull
pnpm install
pnpm exec firebase deploy --only firestore,hosting
```

Deploy `firestore` and `hosting` together, so the rules always match the app. Orbit then shows "A new version of Orbit is ready." when you next open it or come back to it, and within an hour if it stays open. Click **Reload**. Orbit never shows this during a practice session.

**Once, with the update that brings one list of topics** ([ADR 0019](decisions/0019-topics-from-one-list.md)): when a person opens the new version, Orbit moves their words to the topic *English* and deletes their other topics. This cannot be undone. To keep a copy, [export your data](#export-your-data) before you reload.

After each update, compare `.env.example` with your `.env.local`. If an update needs a new value, the deploy stops and names it ([step 8](#build-and-deploy)). A new index takes a few minutes to build after the deploy.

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

## 13. Troubleshooting

When something fails, open the browser's developer tools and read the console. Orbit writes the error that stopped a screen there, after `Orbit:`.

### Messages in Orbit

| What you see | Likely cause | Fix |
|---|---|---|
| "Orbit is not set up yet." and a list of names | These values were empty when the app was built. A production build also needs `VITE_RECAPTCHA_ENTERPRISE_SITE_KEY`. (The deploy refuses such a build, so you see this mostly with `pnpm dev`.) | Fill them in ([step 2](#copy-the-web-config-into-envlocal), [step 6](#create-the-recaptcha-key)). Then deploy again with `pnpm exec firebase deploy --only firestore,hosting` |
| "This account does not have access to this copy of Orbit." | There is no `access/<UID>` document for this account | [Give the account access](#give-yourself-access). Check that the collection is `access`, all lowercase, and that the document ID is the UID exactly. Then reload |
| The same message, though the access document is correct | The rules were not deployed, or App Check refused the request: Firestore then refuses the read in the same way | Run `pnpm exec firebase deploy --only firestore`. Check [step 6](#6-app-check): the key ID in `.env.local`, both domains on the reCAPTCHA key, the app registered in App Check. After you enforce App Check, wait up to 15 minutes. Then deploy and reload. If Orbit worked before and the AI fails too, see [App Check runs out of assessments](#app-check-runs-out-of-assessments) |
| "Could not sign in. Try again in a moment." | Google sign-in is off, the address is not an authorized domain, or the API key does not allow this website | Check [step 3](#3-sign-in-with-google) and [step 7](#7-restrict-the-api-key). Open Orbit at `https://<site-id>.web.app` |
| Google's page shows "Error 400: redirect_uri_mismatch" | The OAuth client does not list `https://<site-id>.web.app/__/auth/handler` | Add it ([step 3](#use-the-hosting-domain-as-the-auth-domain)). A change can take from 5 minutes to a few hours |
| "Could not sign in. Check your connection and try again." | The browser could not reach Google | Check your connection, then try again |
| "Orbit could not start." | Orbit could not read the account's access, often because there is no Firestore database | Check that the database exists ([step 4](#4-the-database)) |
| "Could not open this screen." or "Could not load the Library." | Often an index that is missing or still building, just after a deploy | Run `pnpm exec firebase deploy --only firestore`, wait until the **Indexes** tab shows the indexes are ready, then click **Try again** |
| "The AI could not answer. Try again later." | App Check refused the request, AI Logic is not set up, the API key does not allow the Firebase AI Logic API, or Gemini refused the request | Check [steps 5 to 7](#5-the-ai), then [step 9](#9-check-the-ai-once) |
| "The AI has reached its limit for now. Try again in a few minutes." | The per-person limit (20 a minute), or the Gemini free tier for the day, is used up | Wait. Daily limits reset at midnight Pacific time. See [What it costs](#what-it-costs) |
| "Could not reach the AI. Check your connection." | The request did not reach Google | Check your connection |
| "The AI is busy. Try again later." | Google's server had a problem, or did not answer within 60 seconds | Try again later |
| "Could not download. Check your connection and try again." under a field or in Settings | The browser reached neither `huggingface.co` nor `raw.githubusercontent.com`, where the speech models are. Some networks block them | Try again on another network. The model is needed only once |
| "Orbit cannot use the microphone. Allow it in your browser settings." | The browser, or the computer's privacy settings, do not let Orbit use the microphone | Allow it for `https://<site-id>.web.app` in the browser's site settings, and for the browser in the system's privacy settings |
| "No connection" | The device is offline, or the server cannot be reached. You can still capture, approve and practise the cards on this device ([ADR 0020](decisions/0020-keep-what-the-learner-waits-for.md)); the rest needs the internet | It goes away by itself when the connection returns, and Orbit then saves what waits. After 30 seconds with a network it offers **Reload** |
| "No connection" stays, though the internet works, or "Cannot save right now" | Firestore refuses the requests: the rules were not deployed, or App Check has no valid token | As for "This account does not have access", though the access document is correct. What you did stays on the device, and Orbit saves it once Firestore accepts it |

### Problems while deploying

| What you see | Cause | Fix |
|---|---|---|
| "This build must not be deployed:" and a list, then "hosting predeploy error" | The check after the build found a problem in `.env.local`, or the build is for another project than the one you deploy to ([step 8](#build-and-deploy)) | Fix each line of the list in `.env.local`, or choose the right project with `pnpm exec firebase use <project-id>`. Then deploy again. The deploy builds the app again by itself |
| The deploy asks for a Hosting site name ("No Hosting site detected") | The project has no Hosting site yet | Stop with Ctrl+C. Create the site as in [step 2](#register-the-web-app-and-its-hosting-site), or run `pnpm exec firebase hosting:sites:create <site-id>`. Use that site's address in `.env.local` and everywhere in this guide |
| "Invalid project selection" | The CLI is signed in with another account, or the project ID is wrong | Run `pnpm exec firebase login --reauth` and `pnpm exec firebase use <project-id>` again |
| The database was created in `nam5`, but you wanted another location | `deploy --only firestore` ran before the database was created in the console | The location cannot change. If the database is still empty and the location matters to you, start again with a new project |

### App Check runs out of assessments

**The risk.** Without billing, reCAPTCHA allows 10,000 assessments a calendar month, then refuses every request with HTTP 429 until the 1st of the next month ([reCAPTCHA billing](https://cloud.google.com/recaptcha/docs/billing-information)). App Check uses one assessment for each new token ([App Check with reCAPTCHA Enterprise](https://firebase.google.com/docs/app-check/web/recaptcha-enterprise-provider)), and each AI request takes a new single-use token, because of replay protection ([AI Logic and App Check](https://firebase.google.com/docs/ai-logic/app-check)). AI Logic does not check Orbit's allowlist ([step 5](#lower-the-per-person-ai-limit-to-20-requests-a-minute)), so a stranger who signs in on your address can send 20 AI requests a minute. At that rate, one account uses up 10,000 assessments in about 8 hours. Several accounts, or one person with several accounts, use them up faster: the limit is per user, and Google does not document how AI Logic tells one user from another.

After that, App Check most likely cannot give out new tokens. Firestore, which enforces App Check, would then refuse your requests too, and Orbit stops working for you until the 1st. Google's documentation does not say this, so it is likely, not certain.

**How to notice.**

- In Orbit: "This account does not have access to this copy of Orbit." although your `access` document is correct, and "The AI could not answer. Try again later." for every AI action.
- In the Google Cloud console, open the [Fraud Defense page](https://console.cloud.google.com/security/recaptcha) for your project. Its usage dashboard shows the assessments of the last 30 days. Look at it now and then, and soon after you see the symptoms above. Google also suggests its quota metrics and the platform logs in Cloud Logging, to look for `RESOURCE_EXHAUSTED` errors ([reCAPTCHA billing](https://cloud.google.com/recaptcha/docs/billing-information)).

**How to recover.**

1. In the Firebase console, open **Security** > **App Check** > **APIs**, open the **Cloud Firestore** row, and choose **Unenforce**. Within about 15 minutes, Orbit works again for you. The security rules and the allowlist still protect your data: only accounts with an `access` document can read or write it. The AI most likely keeps failing until the 1st.
2. On the 1st of the next month, when reCAPTCHA works again, **Enforce** Cloud Firestore again, as in [step 6](#enforce-app-check).

Keep replay protection on: Firebase recommends it, and without it a copied token could send many AI requests. A long token **time to live** ([step 6](#register-the-web-app-with-app-check)) also uses fewer assessments in normal use, as the app gets a new token at about half of it. It does not change what AI requests use. ([App Check with reCAPTCHA Enterprise](https://firebase.google.com/docs/app-check/web/recaptcha-enterprise-provider))
