# Family Grocery List: spec

What the app should do, as agreed on 2026-12-04.

## Status

The app is in use. Stores and notes are built.

## People and access

- Adults only, on Android with Google Chrome.
- Only approved Google accounts can see or change the list. Others see
  "Not on the list yet".
- Every approved person can do everything, including adding and deleting items
  and categories. There are no roles.

## Stores

- Two stores: Costco and a regular grocery store.
- Shown as tabs: **All / Costco / Grocery**. A store tab shows only what can be
  bought there.
- Each item is Costco, Grocery or Either. Either is the default.
- Either items show on both store tabs. Checking one off clears it from both.
- The app remembers the store last used for an item and fills it in next time.
  It can still be changed.
- Adding from a store tab uses that store, unless the item has a remembered one.
  In that case the remembered store is used and the app says so on screen.
- "Remove checked items" and "Uncheck all" only affect the items shown on the
  current tab.
- Items added before stores existed count as Either.
- Both stores share one category order. Separate orders may be considered after
  a few shopping trips.

## Notes

- Each item has one optional note, for quantity or brand.
- The same item with different notes gets separate lines, each checked off
  separately.
- When adding an item again, earlier name and note combinations are suggested
  and can be picked with a tap. Picking one fills in the name and note; Add puts
  it on the list. Anything already on the list is not suggested.
- Each name and note combination remembers its own store and category. A new
  note starts with the ones remembered for that name.

## Shopping

- Checked items stay until someone removes them. There is no automatic clearing
  and no separate staples list.
- Opening the app and checking items off with no signal is essential.

## Order of work

1. Check reliability: privacy, sign-in and offline use.
2. Add stores (built), then notes (built).
3. Invite everyone (done).

### Reliability checks

- [x] An approved account can sign in.
- [x] An unapproved account sees "Not on the list yet".
- [x] The database refuses reads from someone who isn't signed in.
- [x] Offline, on an Android phone (passed 2026-12-04):
  1. Open the app while online and add a few items.
  2. Turn on airplane mode and make sure Wi-Fi is off.
  3. Fully close the app and reopen it. The list still appears.
  4. Check off an item, close and reopen. It is still checked.
  5. Turn airplane mode off. The change appears on a second device.
