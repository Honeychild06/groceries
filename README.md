# Family Grocery List

A shared grocery list for phones. Items are grouped by category (Produce, Deli,
Bakery, Dairy, Snacks, …), check off with a tap, and changes show up on
everyone's phone right away. Family members sign in with Google; only the
accounts you list can see or edit it.

- Hosted free on GitHub Pages; data in Firebase (free tier).
- Add to your home screen to use it like an app. Works with a weak signal.
- No build step: plain HTML, CSS and JavaScript.

**Setup:** see [SETUP.md](SETUP.md).

| File | What it is |
|---|---|
| `index.html`, `styles.css`, `app.js` | The app |
| `firebase-config.js` | Your Firebase project settings |
| `firestore.rules` | Who can access the list (paste into Firebase) |
| `sw.js`, `manifest.webmanifest`, `icons/` | Home-screen install and offline support |
