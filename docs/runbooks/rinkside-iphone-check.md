# The rinkside page on a real iPhone (Batch 25, G-32)

The rinkside page's offline behaviour has been checked in tests and in desktop Chrome, never on an iPhone at a rink.
This is that check. It needs the owner's iPhone, dev (`https://app.dev.bladebook.org/rinkside/`), and a dev coach
account with lessons today. About 20 minutes at home, then a visit to the rink.

Write what you see beside each step, and copy the results into `AI/batch-logs/batch-25.md`. G-32 in the root
`README.md` closes when every step behaves as described.

## At home

1. **First visit, with signal.** Open the page in Safari and log in. Today shows **Saved for use without signal**,
   saying Safari clears it after a week without a visit. Tap **Got it**; it goes.
2. **An everyday visit.** Close the tab and open the page again, with signal. No banner this time.
3. **No signal.** Turn on Airplane Mode and open the page again. It opens from the phone: Today's lessons show, with
   **No signal since …**. Tap **Present** on a lesson under way; it says it's saved on the phone.
4. **Signal back.** Turn off Airplane Mode. Within a few seconds: **Back online. 1 check-in sent.** On the coach
   website's Lessons page, that lesson shows the skater present at the time you tapped.
5. **Safari clears the page.** This stands in for Safari's own clearing after a week without a visit. Settings →
   Safari (Settings → Apps → Safari on iOS 18 and later) → Advanced → Website Data → find `bladebook.org` → delete
   it. Open the page with signal: it asks you to log in. After log-in, Today shows **Saved for use without signal**
   again.
6. **Cleared, then no signal.** Delete the website data again, turn on Airplane Mode, and open the page. Expected:
   Safari can't open it at all (ADR-014's amendment of 2026-10-13). That's why the banner says to open it with signal
   before leaving for the rink.

## At the rink

7. Open the page with signal before you go (in the car park is fine), then go in where there's no signal.
8. Record a lesson or two as usual. Check the page is readable and the buttons are easy to hit in the rink's light,
   with cold hands or gloves.
9. Walk back out to signal. The check-ins send on their own, and the website shows them.
10. Anything awkward, slow or unclear: write it down, even if it worked.
