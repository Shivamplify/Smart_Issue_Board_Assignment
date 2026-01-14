## Smart Issue Board

A small, production-ready issue board built with **Next.js 14 (App Router) + TypeScript** on the frontend and **Firebase (Auth + Firestore)** on the backend.  
The app is designed for a single-page, focused workflow: authenticate, manage issues, and see real-time updates.

### Why this stack

- **Next.js + React + TypeScript**: Familiar, productive stack with file-based routing, built‑in optimizations, and a straightforward deployment story on Vercel.
- **Firebase Auth + Firestore**: Fully managed auth and real‑time database. It keeps the backend small for this assignment while still being production-capable.
- **Vercel hosting**: Zero-config for Next.js, easy environment variable management, and good DX.

### Running locally

1. Install dependencies:

```bash
npm install
```

2. Create a Firebase project and a Web App, then enable:

- **Authentication → Email/Password**
- **Firestore Database → Native mode**

3. Copy your Firebase web config into a new `.env.local` file in the project root using `env.local.example` as a template:

```bash
cp env.local.example .env.local
```

4. Run the dev server:

```bash
npm run dev
```

5. Open `http://localhost:3000`.

### Firestore data model

The app uses a single top-level collection:

- **Collection: `issues`**
  - `title: string` – short summary of the issue.
  - `description: string` – longer free-text description.
  - `priority: "Low" | "Medium" | "High"` – fixed enum captured as a string.
  - `status: "Open" | "In Progress" | "Done"` – fixed enum captured as a string.
  - `assignedTo: string` – human-readable assignee (email or name).
  - `createdAt: firebase.firestore.Timestamp` – server timestamp, indexed for sorting.
  - `createdBy: string` – email of the user who created the issue.

**Why this structure**

- A single flat `issues` collection keeps queries simple and scalable (no unnecessary nesting or subcollections).
- All filterable fields (status, priority) are top-level strings, which makes it easy to add Firestore composite indexes later if needed.
- `createdAt` is a server timestamp so ordering is consistent across clients.
- `createdBy` and `assignedTo` are plain strings for now; this avoids premature modeling of a full user directory and keeps the assignment focused on the board logic.

### Authentication flow

- **Sign up** (`/signup`)
  - Uses Firebase Auth `createUserWithEmailAndPassword`.
  - On success, the user is redirected to `/board`.
- **Log in** (`/login`)
  - Uses `signInWithEmailAndPassword`.
  - Errors are shown in a friendly text message (e.g. invalid credentials).
- **Session handling**
  - `firebase/useAuthState.ts` wraps `onAuthStateChanged` into a small hook that exposes `{ user, loading }`.
  - The root page (`/`) checks auth state and redirects:
    - Logged-in → `/board`
    - Logged-out → `/login`
- **Protected route**
  - `/board` listens to auth state via `useAuthState`.
  - While loading, it shows a neutral “Checking your session…” card.
  - If not authenticated, it redirects to `/login`.
  - The header shows **the current user’s email** and offers a **Log out** button (Firebase `signOut`).

### Core features

#### 1. Creating an issue

On `/board`, the left-hand card is a **Create new issue** form.

Each issue includes:

- `title` (required)
- `description`
- `priority` (`Low | Medium | High`) – select input, default `Medium`
- `status` (`Open | In Progress | Done`) – select input, default `Open`
- `assignedTo` (defaults to the current user’s email if left empty)
- `createdAt` – set via `serverTimestamp()` when writing to Firestore
- `createdBy` – `user.email` of the current user

Implementation-wise this is `addDoc(collection(db, "issues"), { ... })` in `app/board/page.tsx`.  
On success, the form is reset and Firestore’s real-time listener updates the list.

#### 2. Similar issue detection

When typing a **title** or **description**, the board continuously checks for similar existing issues:

- A small `normalize(text)` helper:
  - Lowercases text
  - Strips punctuation
  - Splits on whitespace
  - Filters out very short tokens (length ≤ 2)
- A `similarityScore(a, b)` function:
  - Converts each text into a `Set` of tokens.
  - Computes overlap as:
    - \(\text{score} = \frac{\text{overlapCount}}{\min(|A|, |B|)}\)
  - Outputs a value between 0 and 1.
- For the current in-progress issue:
  - Compute similarity against each existing issue based on **title** and **description** separately.
  - Use the **max** of those two scores per issue.
  - Keep the issues where the score is above a simple threshold (`0.5`).
  - Sort by score desc, take top 5.

**UX behavior**

- If there are matches, a yellow “Possible duplicate issues detected” panel appears under the create form.
- It lists the similar issues (title, short description, and status).
- The text explicitly says:
  - _“If this is still a different problem, you can go ahead and create it anyway.”_
- The **Create issue** button is **not blocked**; the user can still submit.

**Why this approach**

- It’s deterministic, fast, and runs fully on the client without external AI APIs.
- Token overlap on normalized text is easy to understand and reason about.
- Using a max of title/description similarity works well when either field is strong enough on its own.
- Threshold `0.5` is intentionally conservative: we surface only moderately similar issues instead of overwhelming the user.

If this were a real production system, the next evolution step could be:

- Precompute and store embeddings for titles/descriptions using a small model.
- Use cosine similarity with a vector index for more robust semantic matches.

#### 3. Issue list, sorting, and filters

The right-hand side of `/board` shows **All issues**, with:

- **Default sorting**: Firestore query uses `orderBy("createdAt", "desc")`, so newest first.
- **Filters**:
  - Select for **Status**: `All | Open | In Progress | Done`
  - Select for **Priority**: `All | Low | Medium | High`
- These filters are handled in-memory on the client (`filteredIssues`) for simplicity.
- Because the Firestore listener is real-time, new issues or status changes show almost immediately.

#### 4. Status transition rule

Business rule:

- **An issue cannot move directly from `Open` → `Done`.**

Implementation in `app/board/page.tsx`:

- The status is changed via a `<select>` on each issue card.
- `handleStatusChange(issue, nextStatus)`:
  - If `issue.status === "Open"` and `nextStatus === "Done"`, it **does not** call Firestore.
  - Instead, it shows a friendly, human-readable message:
    - _“Issues must pass through "In Progress" before they can be marked as "Done".”_
  - For any other transition, it calls `updateDoc(doc(db, "issues", issue.id), { status: nextStatus })`.

This keeps the rule close to the UI where the user is acting, and could later be backed by security rules if needed.

### Error handling and loading states

- **Auth state**:
  - While the auth state is unknown, `/board` shows “Checking your session...” on a neutral card.
- **Create issue**:
  - Shows a `"Creating..."` label while the request is in-flight.
  - On failure, shows a red error string with a generic fallback if the error is not an `Error` instance.
  - The **Create** button is disabled when the title is empty to prevent empty issues.
- **Status change**:
  - On invalid transition, shows a clear rule explanation.
  - On Firestore failure, surfaces an error message.
- **Auth forms**:
  - Login/Signup show inline errors if Firebase throws (wrong credentials, weak password, etc.).

### Deployment to Vercel

1. Push the code to a public GitHub repository.
2. In Vercel:
   - **New Project** → Import the GitHub repo.
   - Framework preset should auto-detect **Next.js**.
3. Set **Environment Variables** in the Vercel project settings:

   - `NEXT_PUBLIC_FIREBASE_API_KEY`
   - `NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN`
   - `NEXT_PUBLIC_FIREBASE_PROJECT_ID`
   - `NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET`
   - `NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID`
   - `NEXT_PUBLIC_FIREBASE_APP_ID`

4. Deploy.

No Firebase secrets are hardcoded; everything sensitive lives in environment variables.

### What was confusing or challenging

- **Simulated Next.js scaffolding:** In this environment I couldn’t run `create-next-app`, so the Next.js + TypeScript setup (config files, app structure) is hand-written. In a real workflow, I would always start from the official generator to avoid small config drift.
- **Similarity without ML:** The assignment asks for “intelligent” similarity but also to keep things simple and explainable. I opted for token overlap instead of calling out to AI or embedding APIs to avoid over-engineering and external dependencies.
- **Status rule placement:** There are multiple possible layers (UI, server, Firestore rules). For this scoped app, implementing it in the UI is pragmatic, but in production I’d also encode it into Firestore security rules or a backend function.

### What I’d improve with more time

- **Better similarity detection UX**
  - Add a dedicated modal to compare side-by-side with existing issues.
  - Allow direct navigation from a suggested duplicate to its detail view.
- **Issue detail + comments**
  - Separate issue detail pages (e.g., `/issues/[id]`) with comments, activity history, and change logs.
  - Introduce soft deletion / archiving.
- **Role-based permissions**
  - Basic roles: Admin, Maintainer, Reporter.
  - Restrict who can close issues or change assignees.
- **More robust data validation**
  - Client-side schema validation (e.g. Zod) before writing to Firestore.
  - Firestore security rules enforcing field shapes, allowed values, and status transitions.
- **UI polish**
  - Use a component library or utility CSS (e.g. Tailwind) for faster design.
  - Add responsive tweaks, keyboard shortcuts, and inline editing for titles/descriptions.

