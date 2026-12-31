# NextRep

A dark, premium React Native fitness and gym companion: teach, track, analyze, motivate, and sync seamlessly to the cloud.

NextRep is a **coach in your pocket** with an exercise knowledge base, supported exercise media, flexible workout templates, a drag-and-drop custom workout builder, live workout notifications, progress analytics, body measurements, CSV import/export, and offline-first Supabase cloud sync.

---

## Key Features

- **Exercise Library & Guides** — Searchable by muscle, equipment, and difficulty, with form steps, media, and target-muscle heatmaps.
- **Templates & Smart Recommendations** — Curated goal-based templates, a smart today-workout hero, and contextual "Your Next Move" cards (weight targets follow the app's `kg`/`lbs` setting).
- **Unified Workout Builder** — Browse the library through filter chips with cropped muscle heatmaps, add/swap/edit exercises, reorder added exercises with press-and-hold drag, block duplicates within a plan, and keep the library anchored while adding. Adds stay in sync with your plans and cloud storage.
- **Drag & Drop Routine Ordering** — Press and hold a plan in **My Plans** to reorder it; the order persists locally and to `workout_plans.sort_order`, with accessible Move up/down actions.
- **Active Workout** — Set logging (weight, reps, RPE, notes), rest timers, plate calculator, pause/resume, completion guards, and live native notifications updated in place.
- **Progress Analytics** — Muscle heatmap, estimated 1RM trends, volume by muscle, consistency streaks, body measurements, and PR detection.
- **Cloud Sync & Auth** — Email/password and Google OAuth, cloud-backed profile and settings (including weight unit), offline mutation queue, and account isolation on sign-out.
- **Motion** — Subtle first-visit entrance feedback per screen; revisits stay static, and a cold restart resets the experience.
- **Extras** — CSV import/export, dynamic accent themes, and in-app update prompts on Play Store builds.

---

## Tech Stack

- **React Native 0.86** + **Expo SDK 57** (Android, iOS, Web)
- **TypeScript** (strict mode)
- **expo-router**, **Zustand** + `AsyncStorage`, **Supabase** (PostgreSQL, Auth, RLS, Storage)
- **react-native-svg** + **react-native-body-highlighter**, **lucide-react-native**
- **expo-notifications**, **expo-image**, **jest-expo**

---

## Project Structure

```
src/
├── app/                  # expo-router screens (tabs, auth, workout, builder, settings, ...)
├── components/           # Shared UI, cards, drag lists, muscle maps, share card, progress views
├── data/                 # Exercise catalog, media mappings, demo seed data
├── lib/                  # Pure logic: stats, sync, auth, notifications, units, ordering, CSV
├── motion/               # First-visit motion session and animation helpers
├── store/                # useStore (persisted app data) and useAuth (session lifecycle)
├── theme/                # Colors, gradients, typography, spacing
└── types.ts              # Domain models
```

---

## Setup & Development

Create `.env` at the project root (never commit it):

```env
EXPO_PUBLIC_SUPABASE_URL=https://<your-project-ref>.supabase.co
EXPO_PUBLIC_SUPABASE_ANON_KEY=<your-anon-key>
EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID=<your-google-web-client-id>
```

For EAS builds, use EAS Secrets with the same names.

```bash
npm install
npm start          # Expo dev server (Metro on :8081)
npm run android
npm run ios
npm run web

npm run typecheck  # tsc --noEmit
npm run lint       # expo lint
npm test           # jest test suite
```

---

## Supabase Configuration

1. **Auth → Providers → Email** — enable Email (and Confirm email for production); minimum password length 8.
2. **Auth → URL Configuration** — set Site URL and add every redirect URL the app uses:
   - `nextrep://auth/callback`
   - `nextrep://auth/reset-password`
   - `https://<your-web-domain>/auth/callback`
   - `https://<your-web-domain>/auth/reset-password`
   - `http://localhost:8081/auth/callback` and `http://localhost:8081/auth/reset-password`
3. **Google OAuth** — create Web + Android (+ iOS if needed) OAuth clients in Google Cloud. Web authorized redirect URI: `https://<project-ref>.supabase.co/auth/v1/callback`. Android package: `com.nextrep.fitnesstracker`; register the SHA-1 used by Play App Signing as well as local/debug and EAS preview builds.

Email confirmation and password reset links redirect back into the app via the `nextrep://` scheme; if a redirect URL is missing in Supabase, links fall back to the Site URL.

---

## Database Migrations

```bash
npx supabase db push   # apply pending migrations to the remote project
```

- Migrations live in `supabase/migrations/` and run in timestamp order.
- `20261001000001_plan_sort_order.sql` adds `workout_plans.sort_order` for My Plans ordering.
- Every exercise in `src/data/exercises.ts` must be seeded into `public.exercises`/`exercise_aliases`; the `db-seed-integrity` test enforces this parity.

---

## Android Builds

```bash
npm run check:android  # local production JavaScript and asset export
npm run build:apk      # EAS internal preview APK
npm run build:play     # EAS production AAB for Google Play
```

Both builds use the shared Expo source and package `com.nextrep.fitnesstracker`.
The generated local `android/` directory is ignored and can contain stale package IDs
or debug signing. Use the production EAS profile for Play releases.

Before rollout, verify the package, upload key, version code, and production environment
in EAS and Play Console. Test an upgrade through the Play internal track with saved plans,
then test a fresh account, sign-in, the onboarding suggestion, workout logging, and
native motion with Android animation settings enabled and disabled.
