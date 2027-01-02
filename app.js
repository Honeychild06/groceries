import { firebaseConfig } from "./firebase-config.js";

const FIREBASE_VERSION = "12.6.0"; // also change it in sw.js
const DEMO = !firebaseConfig.apiKey || firebaseConfig.apiKey.startsWith("PASTE");

// ---------------------------------------------------------------------------
// Default categories and category guessing
// ---------------------------------------------------------------------------
const DEFAULT_CATEGORIES = [
  ["produce", "Produce", "🥬"],
  ["bakery", "Bakery", "🥖"],
  ["deli", "Deli", "🥪"],
  ["meat", "Meat & Seafood", "🥩"],
  ["dairy", "Dairy & Eggs", "🥛"],
  ["frozen", "Frozen", "🧊"],
  ["pantry", "Pantry", "🥫"],
  ["snacks", "Snacks", "🍿"],
  ["beverages", "Beverages", "🧃"],
  ["household", "Household", "🧻"],
  ["personal", "Personal Care", "🧴"],
  ["other", "Other", "🛒"],
];
const FALLBACK_CATEGORY = "other";
const NEW_CATEGORY = "__new__"; // the "New category…" choice in the category pickers
// Where an item can be bought. Items saved before stores existed have no store
// and count as Either.
const STORES = { either: "Either store", costco: "Costco", grocery: "Grocery" };
const DEFAULT_STORE = "either";
const storeOf = (x) => (x && Object.hasOwn(STORES, x.store) ? x.store : DEFAULT_STORE);
const escapeAttr = (s) => String(s).replace(/[&"<>]/g, (c) => `&#${c.charCodeAt(0)};`);

// First guess for items nobody has added before. After an item has been added
// once, the category it was added under is remembered and wins over this.
const GUESSES = {
  produce: "apple banana orange lemon lime grape berries strawberry strawberries blueberries raspberries avocado tomato tomatoes potato potatoes onion onions garlic lettuce spinach kale carrot carrots celery cucumber pepper peppers broccoli cauliflower mushroom mushrooms zucchini corn salad cilantro parsley basil ginger peach pear plum melon watermelon cantaloupe pineapple mango cherries herbs squash asparagus",
  bakery: "bread bagel bagels bun buns rolls croissant croissants muffin muffins tortilla tortillas pita baguette cake donut donuts pie sourdough",
  deli: "ham turkey salami pepperoni prosciutto hummus rotisserie",
  meat: "chicken beef steak pork bacon sausage sausages fish salmon shrimp tuna ground mince lamb tilapia cod",
  dairy: "milk cheese butter yogurt yoghurt eggs egg cream sour creamer cottage mozzarella cheddar parmesan",
  frozen: "frozen ice pizza waffles popsicles",
  pantry: "rice pasta spaghetti flour sugar salt oil vinegar beans soup cereal oats oatmeal sauce ketchup mustard mayo mayonnaise honey peanut jam jelly spices broth stock noodles syrup baking",
  snacks: "chips crackers cookies pretzels popcorn candy chocolate nuts granola bars",
  beverages: "water juice soda coffee tea beer wine sparkling seltzer lemonade kombucha",
  household: "paper towels toilet tissue napkins foil wrap bags detergent soap dish sponge sponges bleach cleaner trash batteries lightbulb",
  personal: "shampoo conditioner toothpaste toothbrush deodorant lotion razor razors floss vitamins sunscreen",
};
const GUESS_INDEX = new Map();
for (const [cat, words] of Object.entries(GUESSES)) for (const w of words.split(" ")) GUESS_INDEX.set(w, cat);

function guessCategory(name) {
  const words = normalize(name).split(" ").reverse(); // last word usually names the thing ("almond milk")
  for (const w of words) {
    if (GUESS_INDEX.has(w)) return GUESS_INDEX.get(w);
    if (w.endsWith("s") && GUESS_INDEX.has(w.slice(0, -1))) return GUESS_INDEX.get(w.slice(0, -1));
  }
  return null;
}

const normalize = (s) => s.trim().toLowerCase().replace(/\s+/g, " ");
const historyKey = (s) => normalize(s).replace(/[\/.#$\[\]]/g, "-").slice(0, 120) || "-";
const tidy = (s) => s.trim().replace(/\s+/g, " ");

// Each item has one optional note (quantity or brand). The same name with a
// different note is a separate line on the list.
const noteOf = (x) => (typeof x?.note === "string" ? x.note : "");
const sameLine = (x, name, note) => normalize(x.name) === normalize(name) && normalize(noteOf(x)) === normalize(note);
const withNote = (name, note) => (note ? `${name} (${note})` : name);

// ---------------------------------------------------------------------------
// Backends: Firebase (shared) and demo (this device only). Both expose
//   onUser(cb), signIn(), signOut(), newId(), subscribe(col, cb, onError), write(ops)
// where ops = [{ type: "set" | "update" | "delete", col, id, data }].
// ---------------------------------------------------------------------------
async function createFirebaseBackend() {
  const base = `https://www.gstatic.com/firebasejs/${FIREBASE_VERSION}`;
  const [{ initializeApp }, A, F] = await Promise.all([
    import(`${base}/firebase-app.js`),
    import(`${base}/firebase-auth.js`),
    import(`${base}/firebase-firestore.js`),
  ]);
  const app = initializeApp(firebaseConfig);
  // Not getAuth(): on phones it loads Google's sign-in helper at startup, which
  // can leave the app on the spinner with a weak signal. The helper is only
  // passed in when someone actually signs in.
  const auth = A.initializeAuth(app, {
    persistence: [A.indexedDBLocalPersistence, A.browserLocalPersistence],
  });
  const resolver = A.browserPopupRedirectResolver;
  // Finish a redirect sign-in, only if we started one.
  if (sessionStorage.getItem("grocery-redirect")) {
    sessionStorage.removeItem("grocery-redirect");
    A.getRedirectResult(auth, resolver).catch((e) => console.error(e));
  }
  const db = F.initializeFirestore(app, {
    localCache: F.persistentLocalCache({ tabManager: F.persistentMultipleTabManager() }),
  });

  return {
    onUser(cb) {
      A.onAuthStateChanged(auth, (u) =>
        cb(u && { uid: u.uid, name: u.displayName || u.email, email: u.email, photo: u.photoURL }));
    },
    async signIn() {
      const provider = new A.GoogleAuthProvider();
      provider.setCustomParameters({ prompt: "select_account" });
      try {
        await A.signInWithPopup(auth, provider, resolver);
      } catch (e) {
        if (e.code === "auth/popup-blocked" || e.code === "auth/operation-not-supported-in-this-environment") {
          sessionStorage.setItem("grocery-redirect", "1");
          await A.signInWithRedirect(auth, provider, resolver);
        } else throw e;
      }
    },
    signOut: () => A.signOut(auth),
    newId: () => F.doc(F.collection(db, "items")).id,
    subscribe(col, cb, onError) {
      return F.onSnapshot(F.collection(db, col),
        (snap) => cb(snap.docs.map((d) => ({ id: d.id, ...d.data() })), { fromCache: snap.metadata.fromCache }),
        onError);
    },
    write(ops) {
      const batch = F.writeBatch(db);
      for (const op of ops) {
        const ref = F.doc(db, op.col, op.id);
        if (op.type === "set") batch.set(ref, op.data, { merge: true });
        else if (op.type === "update") batch.update(ref, op.data);
        else if (op.type === "delete") batch.delete(ref);
      }
      // Resolves once the server has it; the screen updates before that,
      // so we never wait on it (it would hang while offline).
      return batch.commit();
    },
  };
}

function createDemoBackend() {
  const KEY = "grocery-demo-db";
  const load = () => JSON.parse(localStorage.getItem(KEY) || "{}");
  let data = load();
  const listeners = new Set();
  const emit = () => listeners.forEach((l) => l());
  // Other tabs on this device stay in sync, which is handy for testing.
  window.addEventListener("storage", (e) => { if (e.key === KEY) { data = load(); emit(); } });
  const user = { uid: "demo", name: "Demo User", email: "demo@example.com", photo: null };
  let userCb = () => {};
  let signedIn = localStorage.getItem("grocery-demo-signedin") === "1";

  return {
    onUser(cb) { userCb = cb; cb(signedIn ? user : null); },
    async signIn() { signedIn = true; localStorage.setItem("grocery-demo-signedin", "1"); userCb(user); },
    async signOut() { signedIn = false; localStorage.removeItem("grocery-demo-signedin"); userCb(null); },
    newId: () => Math.random().toString(36).slice(2, 12) + Date.now().toString(36),
    subscribe(col, cb) {
      const fire = () => cb(Object.entries(data[col] || {}).map(([id, v]) => ({ id, ...v })), { fromCache: false });
      listeners.add(fire);
      queueMicrotask(fire);
      return () => listeners.delete(fire);
    },
    async write(ops) {
      for (const op of ops) {
        const c = (data[op.col] ||= {});
        if (op.type === "set") c[op.id] = { ...(c[op.id] || {}), ...op.data };
        else if (op.type === "update") { if (c[op.id]) Object.assign(c[op.id], op.data); }
        else if (op.type === "delete") delete c[op.id];
      }
      localStorage.setItem(KEY, JSON.stringify(data));
      emit();
    },
  };
}

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------
let backend;
let user = null;
let categories = [];
let items = [];
// What has been added before. Each name has an entry, and so does each name and
// note together: comboKey -> { name, note, category, store, count }. A name only
// ever added with notes has a count of 0.
const history = new Map();
let unsubscribers = [];
let collapsed = new Set(JSON.parse(localStorage.getItem("grocery-collapsed") || "[]"));
let categoryTouched = false;
let storeTouched = false;
let tab = localStorage.getItem("grocery-tab"); // "all", "costco" or "grocery"; each phone keeps its own
if (tab !== "costco" && tab !== "grocery") tab = "all";
let editingId = null;

const $ = (id) => document.getElementById(id);

function showScreen(name) {
  for (const s of ["loading", "signin", "denied", "app"]) $(`screen-${s}`).hidden = s !== name;
}

let toastTimer;
function toast(message, actionLabel, action) {
  const el = $("toast");
  el.replaceChildren(document.createTextNode(message));
  if (actionLabel) {
    const b = document.createElement("button");
    b.textContent = actionLabel;
    b.onclick = () => { el.hidden = true; action(); };
    el.append(b);
  }
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el.hidden = true), actionLabel ? 5000 : 2500);
}

function save(ops) {
  Promise.resolve(backend.write(ops)).catch((e) => {
    console.error(e);
    if (e.code === "permission-denied") showDenied();
    else toast("Couldn't save that change. Please try again.");
  });
}

const sortedCategories = () =>
  [...categories].sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || a.name.localeCompare(b.name));
const categoryExists = (id) => categories.some((c) => c.id === id);
const onTab = (it) => tab === "all" || storeOf(it) === tab || storeOf(it) === "either";
const visibleItems = () => items.filter(onTab);

// ---------------------------------------------------------------------------
// Sign-in flow
// ---------------------------------------------------------------------------
function onUserChanged(u) {
  unsubscribers.forEach((fn) => fn());
  unsubscribers = [];
  user = u;
  if (!u) { showScreen("signin"); return; }

  $("menu-email").textContent = u.email;
  $("avatar-initial").textContent = (u.name || "?").trim()[0].toUpperCase();
  if (u.photo) {
    $("avatar").src = u.photo;
    $("avatar").referrerPolicy = "no-referrer";
    $("avatar").hidden = false;
    $("avatar-initial").hidden = true;
  } else {
    $("avatar").hidden = true;
    $("avatar-initial").hidden = false;
  }

  showScreen("loading");
  // A listener that reports an error is finished for good, so start a new one.
  const listen = (col, cb) => {
    let stop, timer, wait = 2000;
    const start = () => {
      stop = backend.subscribe(col, (docs, meta) => { wait = 2000; cb(docs, meta); }, (e) => {
        console.error(e);
        if (e.code === "permission-denied") { showDenied(); return; }
        toast("Lost connection to the list. Retrying…");
        timer = setTimeout(start, wait);
        wait = Math.min(wait * 2, 60000);
      });
    };
    start();
    return () => { clearTimeout(timer); stop(); };
  };
  let gotCategories = false, gotItems = false;
  const ready = () => { if (gotCategories && gotItems) { showScreen("app"); render(); } };

  unsubscribers.push(
    listen("categories", (docs, meta) => {
      categories = docs;
      if (docs.length === 0 && !meta.fromCache) seedCategories();
      gotCategories = true; ready(); renderCategorySelects(); render();
    }),
    listen("items", (docs) => {
      items = docs;
      gotItems = true; ready(); render(); renderSuggestions();
    }),
    listen("history", (docs) => {
      history.clear();
      for (const d of docs) history.set(d.id, d);
      renderSuggestions();
    }),
  );
}

function showDenied() {
  unsubscribers.forEach((fn) => fn());
  unsubscribers = [];
  $("denied-email").textContent = user?.email || "";
  showScreen("denied");
}

function seedCategories() {
  save(DEFAULT_CATEGORIES.map(([id, name, emoji], i) => ({
    type: "set", col: "categories", id, data: { name, emoji, order: i * 10 },
  })));
}

// ---------------------------------------------------------------------------
// Drag to reorder (works with touch and mouse). The row being dragged follows
// the finger and moves through the list as it goes; onEnd reads the new order
// from the page and saves it.
// ---------------------------------------------------------------------------
let dragging = false;
let renderPending = false;

function startDrag(e, el, { containers, itemSelector, scroller = null, onBegin, onEnd }) {
  if (dragging || (e.button !== undefined && e.button !== 0)) return;
  e.preventDefault();
  const pointerId = e.pointerId;
  dragging = true;

  const grabTop = el.getBoundingClientRect().top;
  onBegin?.();
  // onBegin may change the layout (e.g. folding categories); keep the row under the finger.
  const shift = el.getBoundingClientRect().top - grabTop;
  if (shift) scroller ? (scroller.scrollTop += shift) : window.scrollBy(0, shift);
  const offsetY = e.clientY - el.getBoundingClientRect().top;
  el.classList.add("dragging");
  if (navigator.vibrate) try { navigator.vibrate(15); } catch {}

  let y = e.clientY;
  let frame;

  const place = () => {
    el.style.transform = "";
    const top = el.getBoundingClientRect().top;
    el.style.transform = `translateY(${y - offsetY - top}px)`;
  };

  const reorder = () => {
    const conts = containers().filter((c) => c.offsetHeight > 0);
    if (!conts.length) return;
    // The list under the finger, or else the closest one.
    let cont = null, best = Infinity;
    for (const c of conts) {
      const r = c.getBoundingClientRect();
      const d = y < r.top ? r.top - y : y > r.bottom ? y - r.bottom : 0;
      if (d < best) { best = d; cont = c; }
    }
    const siblings = [...cont.querySelectorAll(`:scope > ${itemSelector}`)].filter((s) => s !== el);
    let before = null;
    for (const s of siblings) {
      const r = s.getBoundingClientRect();
      if (y < r.top + r.height / 2) { before = s; break; }
    }
    if (el.parentElement !== cont || el.nextElementSibling !== before) cont.insertBefore(el, before);
    place();
  };

  // Scroll when the finger is near the top or bottom edge.
  const tick = () => {
    const box = scroller ? scroller.getBoundingClientRect() : { top: 0, bottom: window.innerHeight };
    const topEdge = box.top + (scroller ? 60 : 160);
    const bottomEdge = box.bottom - (scroller ? 60 : 185);
    let dy = 0;
    if (y < topEdge) dy = -Math.min(18, (topEdge - y) / 3);
    else if (y > bottomEdge) dy = Math.min(18, (y - bottomEdge) / 3);
    if (dy) { scroller ? (scroller.scrollTop += dy) : window.scrollBy(0, dy); reorder(); }
    frame = requestAnimationFrame(tick);
  };
  frame = requestAnimationFrame(tick);

  // Listen on the whole page: the row moves around in the page while dragging,
  // and the browser stops sending finger events to an element once it moves.
  const onMove = (ev) => { if (ev.pointerId !== pointerId) return; ev.preventDefault(); y = ev.clientY; reorder(); };
  const onUp = (ev) => { if (ev.pointerId === pointerId) finish(); };
  const finish = () => {
    cancelAnimationFrame(frame);
    window.removeEventListener("pointermove", onMove);
    window.removeEventListener("pointerup", onUp);
    window.removeEventListener("pointercancel", onUp);
    window.removeEventListener("blur", finish);
    el.classList.remove("dragging");
    el.style.transform = "";
    dragging = false;
    onEnd(el);
    if (renderPending) { renderPending = false; render(); }
  };
  window.addEventListener("pointermove", onMove, { passive: false });
  window.addEventListener("pointerup", onUp);
  window.addEventListener("pointercancel", onUp);
  window.addEventListener("blur", finish);
  place();
}

// Saves a new category order. `visibleIds` may be only some categories
// (the main list hides empty ones); the rest keep their places.
function applyCategoryOrder(visibleIds) {
  const all = sortedCategories();
  const moved = new Set(visibleIds);
  const queue = visibleIds.filter(categoryExists).map((id) => categories.find((c) => c.id === id));
  let k = 0;
  writeCategoryOrder(all.map((c) => (moved.has(c.id) ? queue[k++] : c)));
}

function writeCategoryOrder(cats) {
  const ops = [];
  cats.forEach((c, i) => {
    if (c.order !== i * 10) { c.order = i * 10; ops.push({ type: "set", col: "categories", id: c.id, data: { order: c.order } }); }
  });
  if (ops.length) save(ops);
}

function finishItemDrag(li) {
  const ul = li.parentElement;
  const cat = ul.closest(".cat").dataset.cat;
  const ops = [];
  const shown = [...ul.querySelectorAll(":scope > .item")]
    .map((row) => items.find((x) => x.id === row.dataset.id)).filter(Boolean);
  // A store tab hides the other store's items; those keep their places.
  const shownSet = new Set(shown);
  const queue = [...shown];
  const all = items
    .filter((it) => shownSet.has(it) || (categoryExists(it.category) ? it.category : FALLBACK_CATEGORY) === cat)
    .sort(byListOrder)
    .map((it) => (shownSet.has(it) ? queue.shift() : it));
  all.forEach((it, i) => {
    const data = {};
    if (it.order !== i * 10) data.order = i * 10;
    if (shownSet.has(it) && it.category !== cat) data.category = cat;
    if (Object.keys(data).length) {
      Object.assign(it, data);
      ops.push({ type: "update", col: "items", id: it.id, data });
    }
  });
  if (ops.length) save(ops);
  render();
}

const GRIP = '<svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true"><circle cx="9" cy="6" r="1.7"/><circle cx="15" cy="6" r="1.7"/><circle cx="9" cy="12" r="1.7"/><circle cx="15" cy="12" r="1.7"/><circle cx="9" cy="18" r="1.7"/><circle cx="15" cy="18" r="1.7"/></svg>';

// ---------------------------------------------------------------------------
// Rendering
// ---------------------------------------------------------------------------
const CHECK_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round" style="color:var(--accent-ink)"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';

const itemOrder = (it) => it.order ?? it.createdAt ?? 0;
// Unchecked first, then in the order the family arranged them (newest last).
const byListOrder = (a, b) => (a.checked - b.checked) || (itemOrder(a) - itemOrder(b));

function render() {
  if ($("screen-app").hidden) return;
  if (dragging) { renderPending = true; return; } // don't redraw under the user's finger
  const list = $("list");
  const groups = new Map(sortedCategories().map((c) => [c.id, { cat: c, items: [] }]));
  if (!groups.has(FALLBACK_CATEGORY)) groups.set(FALLBACK_CATEGORY, { cat: { id: FALLBACK_CATEGORY, name: "Other", emoji: "🛒" }, items: [] });
  const visible = visibleItems();
  for (const it of visible) (groups.get(it.category) || groups.get(FALLBACK_CATEGORY)).items.push(it);

  const frag = document.createDocumentFragment();
  for (const { cat, items: its } of groups.values()) {
    if (!its.length) continue;
    its.sort(byListOrder);
    const left = its.filter((i) => !i.checked).length;

    const section = document.createElement("section");
    section.className = "cat" + (collapsed.has(cat.id) ? " collapsed" : "");
    section.dataset.cat = cat.id;

    const head = document.createElement("div");
    head.className = "cat-head";
    const allDone = left === 0, noneDone = left === its.length;
    head.innerHTML = `
      <button class="grip" aria-label="Drag to reorder category">${GRIP}</button>
      <button class="cat-check ${allDone ? "all" : noneDone ? "" : "some"}" role="checkbox"
              aria-checked="${allDone ? "true" : noneDone ? "false" : "mixed"}"
              aria-label="${allDone ? "Uncheck everything in" : "Check off everything in"} ${escapeAttr(cat.name)}">
        <span class="box">${CHECK_SVG}<span class="dash"></span></span>
      </button>
      <button class="cat-toggle" aria-expanded="${!collapsed.has(cat.id)}">
        <span class="emoji"></span><span class="name"></span>
        <span class="count ${left ? "" : "done"}">${left ? `${left} left` : "done ✓"}</span>
        <span class="chev">▾</span>
      </button>`;
    head.querySelector(".emoji").textContent = cat.emoji || "";
    head.querySelector(".name").textContent = cat.name;
    head.querySelector(".cat-toggle").onclick = () => toggleCollapsed(cat.id);
    head.querySelector(".cat-check").onclick = () => setCategoryChecked(cat, its, !allDone);
    head.querySelector(".grip").onpointerdown = (e) => startDrag(e, section, {
      containers: () => [$("list")],
      itemSelector: ".cat",
      // Fold every category while dragging so they're easy to move past each other.
      onBegin: () => $("list").classList.add("sorting-cats"),
      onEnd: () => {
        $("list").classList.remove("sorting-cats");
        applyCategoryOrder([...$("list").querySelectorAll(":scope > .cat")].map((s) => s.dataset.cat));
        render();
      },
    });
    section.append(head);

    const ul = document.createElement("ul");
    ul.className = "items";
    for (const it of its) {
      const li = document.createElement("li");
      li.className = "item" + (it.checked ? " checked" : "");
      li.dataset.id = it.id;
      li.innerHTML = `
        <button class="grip" aria-label="Drag to reorder">${GRIP}</button>
        <button class="item-toggle" role="checkbox" aria-checked="${!!it.checked}">
          <span class="box">${CHECK_SVG}</span>
          <span class="item-text"><span class="item-name"></span><span class="item-note" hidden></span><span class="item-by"></span></span>
          <span class="item-store" hidden></span>
        </button>
        <button class="item-more" aria-label="Edit">⋯</button>`;
      // Items can be dragged within a category or into another open category.
      li.querySelector(".grip").onpointerdown = (e) => startDrag(e, li, {
        containers: () => [...$("list").querySelectorAll(".cat:not(.collapsed) > .items")],
        itemSelector: ".item",
        onEnd: finishItemDrag,
      });
      li.querySelector(".item-name").textContent = it.name;
      li.querySelector(".item-note").textContent = noteOf(it);
      li.querySelector(".item-note").hidden = !noteOf(it);
      const firstName = (it.addedBy || "").split(" ")[0];
      li.querySelector(".item-by").textContent = firstName && firstName !== user?.name?.split(" ")[0] ? `added by ${firstName}` : "";
      // On a store tab the only thing worth pointing out is what could wait for the other store.
      const store = storeOf(it);
      const label = tab === "all" ? (store === "either" ? "" : STORES[store]) : (store === "either" ? "Either" : "");
      li.querySelector(".item-store").textContent = label;
      li.querySelector(".item-store").hidden = !label;
      li.querySelector(".item-toggle").onclick = () => toggleItem(it);
      li.querySelector(".item-more").onclick = () => openEdit(it.id);
      ul.append(li);
    }
    section.append(ul);
    frag.append(section);
  }
  list.replaceChildren(frag);

  for (const b of document.querySelectorAll("#store-tabs [data-tab]")) b.setAttribute("aria-pressed", b.dataset.tab === tab);
  const left = visible.filter((i) => !i.checked).length;
  const checked = visible.length - left;
  $("empty").hidden = visible.length > 0;
  $("empty-text").textContent = tab === "all" ? "The list is empty." : `Nothing to get at ${STORES[tab]}.`;
  $("menu-clear-where").textContent = tab === "all" ? "the list" : `the ${STORES[tab]} tab`;
  $("menu-uncheck-where").textContent = tab === "all" ? "all items" : `all items on the ${STORES[tab]} tab`;
  $("summary").textContent = !visible.length ? "Nothing on the list" : left ? `${left} to get` : "All done ✓";
  $("menu-checked-count").textContent = checked ? `(${checked})` : "";
}

function renderCategorySelects() {
  const cats = sortedCategories();
  for (const id of ["add-category", "edit-category"]) {
    const sel = $(id);
    const prev = sel.value;
    sel.replaceChildren(
      ...cats.map((c) => new Option(`${c.emoji || ""} ${c.name}`.trim(), c.id)),
      new Option("➕ New category…", NEW_CATEGORY));
    if (prev && categoryExists(prev)) sel.value = prev;
    else if (id === "add-category") sel.value = categoryExists(FALLBACK_CATEGORY) ? FALLBACK_CATEGORY : (cats[0]?.id ?? "");
    sel.dataset.prev = sel.value;
  }
  if ($("dlg-categories").open) renderCategoryEditor();
}

function setTab(next) {
  tab = next;
  localStorage.setItem("grocery-tab", tab);
  suggestStore();
  render();
  window.scrollTo(0, 0);
}

const comboKey = (name, note) => historyKey(name) + (note.trim() ? `::${historyKey(note)}` : "");
// How this name and note were last added, or else how the name was.
const remembered = (name, note) => history.get(comboKey(name, note)) || history.get(historyKey(name));

// Writes that remember an item for next time. `added` is 1 when it was added to
// the list and 0 when it was only edited.
function rememberOps({ name, note, category, store }, added) {
  const entry = (key, data, count) => ({ type: "set", col: "history", id: key, data: { ...data, category, store, count, lastUsed: Date.now() } });
  const counted = (key) => Math.max(1, (history.get(key)?.count || 0) + added);
  const nameKey = historyKey(name);
  if (!note) return [entry(nameKey, { name }, counted(nameKey))];
  const key = comboKey(name, note);
  const ops = [entry(key, { name, note }, counted(key))];
  // Without an entry of its own, the plain name follows whatever was last added with a note.
  if (!history.get(nameKey)?.count) ops.push(entry(nameKey, { name }, 0));
  return ops;
}

// The store last used for this item, or null if it has never had one.
function rememberedStore(name, note) {
  const h = remembered(name, note);
  return h && Object.hasOwn(STORES, h.store) ? h.store : null;
}

// Fills in the store next to the add box, unless someone has picked one.
function suggestStore() {
  if (storeTouched) return;
  $("add-store").value = rememberedStore($("add-name").value, $("add-note").value) || (tab === "all" ? DEFAULT_STORE : tab);
}

// Fills in the store and category for what is in the add box, unless they've been picked.
function addFieldsChanged() {
  const name = $("add-name").value;
  if (!name.trim()) $("add-note").value = ""; // the note box is hidden along with the name
  renderSuggestions();
  suggestStore();
  if (categoryTouched) return;
  const last = remembered(name, $("add-note").value);
  const cat = last?.category && categoryExists(last.category) ? last.category : guessCategory(name);
  if (cat && categoryExists(cat)) $("add-category").value = cat;
  else if (categoryExists(FALLBACK_CATEGORY)) $("add-category").value = FALLBACK_CATEGORY;
}

// Things added before that match what is being typed, leaving out what is
// already on the list. Tapping one fills in the name and note.
function renderSuggestions() {
  const name = $("add-name").value, note = $("add-note").value;
  const typed = normalize(name);
  $("add-note").hidden = !typed;
  const words = typed.split(" ");
  const matches = (h) => {
    const have = normalize(`${h.name} ${noteOf(h)}`).split(" ");
    return words.every((w) => have.some((x) => x.startsWith(w)));
  };
  const startsWith = (h) => normalize(h.name).startsWith(typed);
  const found = !typed ? [] : [...history.values()]
    .filter((h) => h.name && h.count !== 0 && matches(h) && !sameLine(h, name, note))
    .filter((h) => !items.some((i) => !i.checked && sameLine(i, h.name, noteOf(h))))
    .sort((a, b) => (startsWith(b) - startsWith(a)) || (b.count || 0) - (a.count || 0))
    .slice(0, 12);
  const row = $("add-suggestions");
  row.hidden = !found.length;
  row.replaceChildren(...found.map((h) => {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = h.name;
    if (noteOf(h)) {
      const n = document.createElement("span");
      n.className = "note";
      n.textContent = ` · ${noteOf(h)}`;
      b.append(n);
    }
    b.onmousedown = (e) => e.preventDefault(); // keeps the keyboard open
    b.onclick = () => {
      $("add-name").value = h.name;
      $("add-note").value = noteOf(h);
      addFieldsChanged();
    };
    return b;
  }));
  row.scrollLeft = 0;
}

function toggleCollapsed(id) {
  collapsed.has(id) ? collapsed.delete(id) : collapsed.add(id);
  localStorage.setItem("grocery-collapsed", JSON.stringify([...collapsed]));
  render();
}

// ---------------------------------------------------------------------------
// In-app questions. Used instead of the browser's prompt()/confirm() boxes,
// which some phone browsers and installed apps block.
// Resolves to the typed text (input: true), true (OK), or null (cancelled).
// ---------------------------------------------------------------------------
let settleOpenQuestion = null;

function ask({ title, message = "", input = false, placeholder = "", okLabel = "OK", danger = false }) {
  if (settleOpenQuestion) settleOpenQuestion(null); // only one question at a time
  return new Promise((resolve) => {
    const dlg = $("dlg-ask"), field = $("ask-input");
    // Answer straight away when a button is tapped. The dialog's "close" event
    // arrives a moment later and is only used for tapping outside / Escape; a
    // late one from an earlier question is ignored because the dialog is open again.
    let settled = false;
    const settle = (value) => {
      if (settled) return;
      settled = true;
      settleOpenQuestion = null;
      if (dlg.open) dlg.close();
      resolve(value);
    };
    settleOpenQuestion = settle;
    $("ask-title").textContent = title;
    $("ask-message").textContent = message;
    $("ask-message").hidden = !message;
    field.hidden = !input;
    field.value = "";
    field.placeholder = placeholder;
    $("ask-ok").textContent = okLabel;
    $("ask-ok").className = "btn " + (danger ? "btn-danger-solid" : "btn-primary");
    $("ask-form").onsubmit = (e) => {
      e.preventDefault();
      if (input && !field.value.trim()) { field.focus(); return; }
      settle(input ? field.value.trim() : true);
    };
    $("ask-cancel").onclick = () => settle(null);
    dlg.onclose = () => { if (!dlg.open) settle(null); };
    if (!dlg.open) dlg.showModal();
    if (input) field.focus();
  });
}

// ---------------------------------------------------------------------------
// Item actions
// ---------------------------------------------------------------------------
function toggleItem(it) {
  const checked = !it.checked;
  save([{ type: "update", col: "items", id: it.id, data: { checked, checkedBy: checked ? user.name : null, checkedAt: checked ? Date.now() : null } }]);
  if (navigator.vibrate) navigator.vibrate(10);
}

function addItem(rawName, rawNote, category, store, storePicked) {
  const name = tidy(rawName), note = tidy(rawNote);
  if (!name) return;
  const existing = items.find((i) => sameLine(i, name, note));
  const label = existing ? withNote(existing.name, noteOf(existing)) : withNote(name, note);
  const ops = [];
  // Say so when the item doesn't simply go to the store tab being looked at.
  let where = "";
  if (tab !== "all" && store !== tab) {
    const place = store === "either" ? "for either store" : `to ${STORES[store]}`;
    where = storePicked ? `Added ${label} ${place}` : `Added ${label} ${place}, like last time`;
  }
  if (existing && !existing.checked) {
    toast(onTab(existing) ? `${label} is already on the list` : `${label} is already on the ${STORES[storeOf(existing)]} list`);
    return;
  }
  if (existing) {
    ops.push({ type: "update", col: "items", id: existing.id, data: { checked: false, checkedBy: null, checkedAt: null, category, store, addedBy: user.name } });
    toast(where || `${label} is back on the list`);
  } else {
    ops.push({ type: "set", col: "items", id: backend.newId(), data: { name, note, category, store, checked: false, addedBy: user.name, createdAt: Date.now(), order: Date.now() } });
    if (where) toast(where);
  }
  save([...ops, ...rememberOps({ name, note, category, store }, 1)]);
}

function openEdit(id) {
  const it = items.find((i) => i.id === id);
  if (!it) return;
  editingId = id;
  $("edit-name").value = it.name;
  $("edit-note").value = noteOf(it);
  $("edit-category").value = categoryExists(it.category) ? it.category : FALLBACK_CATEGORY;
  $("edit-store").value = storeOf(it);
  const when = it.createdAt ? new Date(it.createdAt).toLocaleDateString(undefined, { month: "short", day: "numeric" }) : "";
  $("edit-meta").textContent = [it.addedBy && `Added by ${it.addedBy}`, when && `on ${when}`].filter(Boolean).join(" ");
  $("dlg-edit").showModal();
}

function saveEdit() {
  const it = items.find((i) => i.id === editingId);
  if (!it) return;
  const name = tidy($("edit-name").value), note = tidy($("edit-note").value);
  const category = $("edit-category").value;
  const store = $("edit-store").value;
  if (!name) return;
  save([
    { type: "update", col: "items", id: it.id, data: { name, note, category, store } },
    ...rememberOps({ name, note, category, store }, 0),
  ]);
}

function deleteItem(id) {
  const it = items.find((i) => i.id === id);
  if (!it) return;
  const { id: _, ...data } = it;
  save([{ type: "delete", col: "items", id }]);
  toast(`Deleted ${withNote(it.name, noteOf(it))}`, "Undo", () => save([{ type: "set", col: "items", id, data }]));
}

async function clearChecked() {
  const done = visibleItems().filter((i) => i.checked); // only what the current tab shows
  if (!done.length) { toast("Nothing is checked off"); return; }
  const n = `${done.length} checked item${done.length > 1 ? "s" : ""}`;
  if (!(await ask({ title: `Remove ${n}?`, message: "They'll be deleted from the list for everyone." + (tab === "all" ? "" : ` Only items on the ${STORES[tab]} tab are removed.`), okLabel: "Remove", danger: true }))) return;
  // Batches top out at 500 writes; a grocery list won't get near that, but be safe.
  for (let i = 0; i < done.length; i += 450) {
    save(done.slice(i, i + 450).map((it) => ({ type: "delete", col: "items", id: it.id })));
  }
  toast("Checked items cleared");
}

function uncheckAll() {
  const done = visibleItems().filter((i) => i.checked); // only what the current tab shows
  if (!done.length) { toast("Nothing is checked off"); return; }
  save(done.map((it) => ({ type: "update", col: "items", id: it.id, data: { checked: false, checkedBy: null, checkedAt: null } })));
}

// ---------------------------------------------------------------------------
// Category management
// ---------------------------------------------------------------------------
function renderCategoryEditor() {
  if (dragging) return; // redrawn when the drag ends
  const cats = sortedCategories();
  const ul = $("cat-editor");
  ul.replaceChildren(...cats.map((c, i) => {
    const li = document.createElement("li");
    li.dataset.cat = c.id;
    li.innerHTML = `
      <button class="grip" aria-label="Drag to reorder">${GRIP}</button>
      <input class="emoji-input" maxlength="4" aria-label="Emoji">
      <input class="name-input" aria-label="Category name">
      <button class="icon-btn" data-move="-1" aria-label="Move up">↑</button>
      <button class="icon-btn" data-move="1" aria-label="Move down">↓</button>
      <button class="icon-btn" data-del aria-label="Delete">🗑</button>`;
    const [emoji, name] = li.querySelectorAll("input");
    emoji.value = c.emoji || "";
    name.value = c.name;
    const commit = () => {
      const n = name.value.trim();
      if (!n) { name.value = c.name; return; }
      if (n !== c.name || emoji.value.trim() !== (c.emoji || ""))
        save([{ type: "set", col: "categories", id: c.id, data: { name: n, emoji: emoji.value.trim() } }]);
    };
    emoji.onchange = commit;
    name.onchange = commit;
    const [grip, up, down, del] = li.querySelectorAll("button");
    grip.onpointerdown = (e) => startDrag(e, li, {
      containers: () => [ul],
      itemSelector: "li",
      scroller: $("dlg-categories"),
      onEnd: () => {
        applyCategoryOrder([...ul.querySelectorAll(":scope > li")].map((row) => row.dataset.cat));
        renderCategoryEditor();
      },
    });
    up.disabled = i === 0;
    down.disabled = i === cats.length - 1;
    up.onclick = () => moveCategory(i, -1);
    down.onclick = () => moveCategory(i, 1);
    del.disabled = c.id === FALLBACK_CATEGORY;
    del.onclick = () => deleteCategory(c);
    return li;
  }));
}

function moveCategory(index, dir) {
  const cats = sortedCategories();
  const j = index + dir;
  if (j < 0 || j >= cats.length) return;
  [cats[index], cats[j]] = [cats[j], cats[index]];
  writeCategoryOrder(cats); // updates the local copy too, so the editor redraws right away
  renderCategoryEditor();
}

async function deleteCategory(cat) {
  const inIt = items.filter((i) => i.category === cat.id);
  const msg = inIt.length
    ? `Delete "${cat.name}"? Its ${inIt.length} item${inIt.length > 1 ? "s" : ""} will move to Other.`
    : `Delete "${cat.name}"?`;
  if (!(await ask({ title: "Delete category?", message: msg, okLabel: "Delete", danger: true }))) return;
  save([
    ...inIt.map((it) => ({ type: "update", col: "items", id: it.id, data: { category: FALLBACK_CATEGORY } })),
    { type: "delete", col: "categories", id: cat.id },
  ]);
}

function addCategory(name, emoji) {
  const maxOrder = Math.max(0, ...categories.map((c) => c.order ?? 0));
  const other = categories.find((c) => c.id === FALLBACK_CATEGORY);
  const id = backend.newId();
  const order = other ? other.order : maxOrder + 10;
  const ops = [{ type: "set", col: "categories", id, data: { name, emoji: emoji || "", order } }];
  // Keep "Other" last.
  if (other) ops.push({ type: "set", col: "categories", id: other.id, data: { order: maxOrder + 10 } });
  // Add it to our copy now so it can be picked straight away.
  if (!categories.some((c) => c.id === id)) categories.push({ id, name, emoji: emoji || "", order });
  if (other) other.order = maxOrder + 10;
  save(ops);
  renderCategorySelects();
  render();
  return id;
}

// Asks for a name and creates the category. Returns its id, or null if cancelled.
async function promptNewCategory() {
  const name = (await ask({ title: "New category", input: true, placeholder: "e.g. Baby, Pet Supplies", okLabel: "Add" })) || "";
  if (!name) return null;
  const existing = categories.find((c) => normalize(c.name) === normalize(name));
  if (existing) { toast(`${existing.name} already exists`); return existing.id; }
  const id = addCategory(name, "");
  return id;
}

// Check off (or uncheck) everything in one category, with an Undo.
function setCategoryChecked(cat, its, checked) {
  const changing = its.filter((i) => !!i.checked !== checked);
  if (!changing.length) return;
  const before = changing.map((i) => ({ id: i.id, checked: !!i.checked, checkedBy: i.checkedBy ?? null, checkedAt: i.checkedAt ?? null }));
  save(changing.map((i) => ({ type: "update", col: "items", id: i.id,
    data: { checked, checkedBy: checked ? user.name : null, checkedAt: checked ? Date.now() : null } })));
  if (navigator.vibrate) try { navigator.vibrate(10); } catch {}
  toast(`${checked ? "Checked off" : "Unchecked"} ${changing.length} in ${cat.name}`, "Undo", () =>
    save(before.map(({ id, ...data }) => ({ type: "update", col: "items", id, data }))));
}

// ---------------------------------------------------------------------------
// Wiring
// ---------------------------------------------------------------------------
function wireUp() {
  $("btn-signin").onclick = async () => {
    $("signin-error").hidden = true;
    try { await backend.signIn(); }
    catch (e) {
      if (e.code === "auth/popup-closed-by-user" || e.code === "auth/cancelled-popup-request") return;
      console.error(e);
      $("signin-error").textContent = e.code === "auth/unauthorized-domain"
        ? "This web address isn't allowed to sign in yet. Add it under Firebase → Authentication → Settings → Authorized domains."
        : "Sign-in didn't work. Please try again.";
      $("signin-error").hidden = false;
    }
  };
  $("btn-denied-signout").onclick = () => backend.signOut();

  const nameInput = $("add-name"), noteInput = $("add-note");
  for (const el of [nameInput, noteInput]) el.addEventListener("input", addFieldsChanged);
  for (const id of ["add-category", "edit-category"]) {
    const sel = $(id);
    sel.addEventListener("change", () => {
      if (sel.value === NEW_CATEGORY) {
        promptNewCategory().then((created) => {
          sel.value = created || sel.dataset.prev || FALLBACK_CATEGORY;
          sel.dataset.prev = sel.value;
        });
        if (id === "add-category") categoryTouched = true;
        return;
      }
      sel.dataset.prev = sel.value;
      if (id === "add-category") categoryTouched = true;
    });
  }
  for (const id of ["add-store", "edit-store"])
    $(id).replaceChildren(...Object.entries(STORES).map(([value, label]) => new Option(label, value)));
  $("add-store").addEventListener("change", () => { storeTouched = true; });
  suggestStore();
  for (const b of document.querySelectorAll("#store-tabs [data-tab]")) b.onclick = () => setTab(b.dataset.tab);

  $("add-form").addEventListener("submit", (e) => {
    e.preventDefault();
    addItem(nameInput.value, noteInput.value, $("add-category").value, $("add-store").value, storeTouched);
    nameInput.value = "";
    noteInput.value = "";
    categoryTouched = false;
    storeTouched = false;
    suggestStore();
    renderSuggestions();
    nameInput.focus();
  });

  $("btn-menu").onclick = () => $("dlg-menu").showModal();
  $("dlg-menu").addEventListener("click", (e) => {
    const action = e.target.closest("[data-action]")?.dataset.action;
    if (e.target === $("dlg-menu")) return $("dlg-menu").close(); // tap on backdrop
    if (!action) return;
    $("dlg-menu").close();
    if (action === "categories") { renderCategoryEditor(); $("dlg-categories").showModal(); }
    if (action === "clear") clearChecked();
    if (action === "uncheck") uncheckAll();
    if (action === "signout") backend.signOut();
  });

  $("edit-form").addEventListener("submit", () => saveEdit());
  $("btn-edit-cancel").onclick = () => $("dlg-edit").close();
  $("btn-edit-delete").onclick = () => { $("dlg-edit").close(); deleteItem(editingId); };

  $("cat-add-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const name = $("cat-add-name").value.trim();
    if (!name) return;
    addCategory(name, $("cat-add-emoji").value.trim());
    $("cat-add-name").value = "";
    $("cat-add-emoji").value = "";
  });
  // "New category" under the list: create it, then get ready to add its first item.
  $("btn-add-category").onclick = async () => {
    const id = await promptNewCategory();
    if (!id) return;
    $("add-category").value = id;
    $("add-category").dataset.prev = id;
    categoryTouched = true;
    toast("Now add the first item to it below");
    $("add-name").focus();
  };
  $("btn-cat-close").onclick = () => $("dlg-categories").close();

  // Tapping the dark area around a sheet closes it.
  for (const d of document.querySelectorAll("dialog")) {
    d.addEventListener("click", (e) => { if (e.target === d) d.close(); });
  }
}

async function main() {
  wireUp();
  $("demo-banner").hidden = !DEMO;
  try {
    backend = DEMO ? createDemoBackend() : await createFirebaseBackend();
  } catch (e) {
    console.error(e);
    showScreen("signin");
    // Signing in can't work without the Firebase code, so offer a reload instead.
    $("btn-signin").textContent = "Try again";
    $("btn-signin").onclick = () => location.reload();
    $("signin-error").textContent = "Couldn't load. Check your internet connection and try again.";
    $("signin-error").hidden = false;
    return;
  }
  backend.onUser(onUserChanged);

  if ("serviceWorker" in navigator && location.protocol !== "file:") {
    navigator.serviceWorker.register("sw.js").catch((e) => console.warn("Service worker not registered", e));
  }
}

main();
