# Launch checklist

Go through this before inviting people you do not know well, and again after a big change. The
person who runs the site ticks the boxes.

## YouTube's player rules

From [Required Minimum Functionality](https://developers.google.com/youtube/terms/required-minimum-functionality)
and the [Developer Policies](https://developers.google.com/youtube/terms/developer-policies). Read
them again before a launch, since they change.

- [ ] The player is at least 200 × 200 pixels on the TV, in and out of full screen.
- [ ] Nothing covers the player, its ads or its branding. **One known exception:** the small box in
      the top-right corner in full screen, which also holds the join QR if the host switches that on. The
      rules forbid overlays; the owner accepted this risk.
- [ ] Ads play normally. Nothing blocks, skips or hides them.
- [ ] Videos play only through the embedded player. Nothing is downloaded or played as audio only.
- [ ] The app's name and logo do not use "YouTube" or look like YouTube's.
- [ ] `/privacy` opens, links to YouTube's Terms of Service and Google's Privacy Policy, and shows a
      way to contact you.
- [ ] Stored YouTube data is under 30 days old (open Studio and accept the refresh if it asks).

## Security

- [ ] The rules in the Firebase console match `firestore.rules` on `main`.
- [ ] The `hosts` collection lists only people you want creating parties.
- [ ] The Firebase browser key and the YouTube key are restricted to your site.
- [ ] App Check, if you use it: the TV and a phone show as **verified** in its metrics. Enforce only
      after that (see `firebase-setup.md`).

## Quotas

- [ ] Alerts are set, or you know where to look (see `firebase-setup.md`).

## On the real devices

- [ ] Ten songs on your TV without touching it after Start (`tv-test.md`).
- [ ] From the host's phone: pause, resume, and skip with and without another song queued.
- [ ] A guest joins by QR, adds a song from the library and one by link, and changes their icon.
- [ ] End the party, and check that the phone says so.
