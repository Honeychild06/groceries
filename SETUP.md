# Setting up your family grocery list

About 15 minutes, all free. You need a Google account and your GitHub account.

## 1. Create a Firebase project

1. Go to <https://console.firebase.google.com> and sign in with Google.
2. Click **Create a project**, name it (for example `family-groceries`), and click through.
   You can turn **off** Google Analytics; the app doesn't use it.

## 2. Turn on Google sign-in

1. In the left menu: **Build → Authentication → Get started**.
2. On the **Sign-in method** tab, choose **Google**, switch it **on**, pick a support email, and **Save**.

## 3. Create the database

1. Left menu: **Build → Firestore Database → Create database**.
2. Pick a location near you and choose **Start in production mode**.
3. Open the **Rules** tab. Replace everything there with the contents of
   [`firestore.rules`](firestore.rules), put your family's Gmail addresses in the
   list (lowercase, in quotes, separated by commas), and click **Publish**.

   Only those accounts can open the list. Anyone else who signs in sees
   "Not on the list yet".

## 4. Connect the app to Firebase

1. Click the gear ⚙️ next to **Project Overview → Project settings**.
2. Under **Your apps**, click the web icon **`</>`**, give it a nickname, and **Register app**
   (leave "Firebase Hosting" unticked).
3. Firebase shows a `firebaseConfig = { ... }` block. Copy the values into
   [`firebase-config.js`](firebase-config.js), replacing the placeholders.

These values are safe to put in a public repo; they only say which project to talk to.
The rules from step 3 are what keep the list private.

## 5. Put it on GitHub Pages

1. Copy all the files in this folder into your GitHub repo (keep the `icons` folder).
2. In the repo on GitHub: **Settings → Pages**. Under **Build and deployment**,
   choose **Deploy from a branch**, pick `main` and `/ (root)`, and **Save**.
3. After a minute, the page shows your address, like
   `https://YOUR-USERNAME.github.io/REPO-NAME/`.

## 6. Allow that address to sign in

1. Back in Firebase: **Authentication → Settings → Authorized domains → Add domain**.
2. Add `YOUR-USERNAME.github.io` (just the domain, no `https://` and no repo name).

## 7. Share it with the family

Send everyone the link. On their phone:

- **iPhone (Safari):** open the link → Share button → **Add to Home Screen**.
- **Android (Chrome):** open the link → ⋮ menu → **Add to Home screen** / **Install app**.

Then tap the new icon and **Sign in with Google**. The first person to open it
gets the starter categories (Produce, Bakery, Deli, Dairy, Snacks, and so on).

## Everyday use

- **Tap an item** to check it off; tap again to uncheck.
- **Add** with the bar at the bottom. The category is picked for you (it learns
  from what your family has added before); change it if it's wrong.
- **All / Costco / Grocery** at the top shows everything, or only what you can
  buy at that store. Items marked *Either store* show on both.
- **⋯ next to an item** to rename it, change its category or store, or delete it.
- **Tap a category name** to fold it away.
- **Your picture (top right)** → *Clear checked items* after a shopping trip
  (on a store tab, only that tab's items), or *Manage categories* to add, rename, reorder, or remove categories.

## Adding or removing a family member

Edit the email list in Firebase → Firestore Database → **Rules**, then **Publish**.

## Trying it without Firebase

Until `firebase-config.js` has your real settings, the app runs in **demo mode**:
it works, but the list stays on that one device. Handy for a quick look.
To preview on your computer, run this in the folder and open <http://localhost:8000>:

```
python -m http.server 8000
```
