# Cardfolio

A personal member card wallet. Design cards from screenshots of store apps, then add them to Apple Wallet.

## Put it online (free)

1. Create a public repository on GitHub and upload every file in this folder (not the folder itself).
2. Settings > Pages > Deploy from a branch > `main` / `(root)` > Save.
3. Open `https://<username>.github.io/<repo>/` in Safari, tap Share > Add to Home Screen.

To update: upload the changed files and bump `cardfolio-v1` in `sw.js`.

## Brand

Lilac (`#B79DE8`) on aubergine (`#0F0B14`), with plum, mint, peach, cream and coral from the logo. Open `brand.html` for the full guide. Design tokens live at the top of `styles.css`.

## Apple Wallet (free)

Tap Add to Apple Wallet on a card. Cardfolio sends the design to a small relay (`worker/worker.js`, a free Cloudflare Worker), which asks the free walletmcppass.com service to sign it. Safari then shows Apple's Add to Apple Wallet screen.

Limits: about 30 passes a day, while the service is free in beta. The card's text, barcode and logo pass through the service, which deletes the pass file after an hour. Banners aren't included in Wallet passes.

If the relay isn't set up, Add to Apple Wallet falls back to a guide for Wallet's own Create a Pass (iOS 27).

## Without barcode

Add a card > Choose a store > **Without barcode** gives you a blank card for things you only show, never scan: logo or card name top left, a hairline, a banner, three items where you set both the label and the text, and images at the bottom. Pick **Three images** (one large, two small, bottom right) or **One big image** that fills the whole bottom, so you can upload exactly what you want there. Tap any part of the card to change it.

What carries over to Apple Wallet: colors, logo or card name, the top right item, the three items with their labels, and the banner (Wallet shows it on store cards before iOS 26; iOS 26 and later leave it out). No barcode is added.

What stays in Cardfolio: the bottom images, on the classic card. Apple Wallet store cards have no place for images at the bottom.

**Poster (iOS 27, experimental):** tap the bottom images and set In Apple Wallet to Poster. Cardfolio then draws the banner and bottom images into one picture (345 x 505 pt) that Wallet shows behind the pass, with the three items on top. Wallet decides where the text goes, so it may sit over part of an image; try it and adjust. iPhones before iOS 27 get the classic card instead, without the images.

To make your own blank layout, copy the `Without barcode` entry at the top of `templates.js` and change the colors and sample text. `layout: "starter"` is what turns on the divider, banner and bottom images and leaves out the barcode.

## Logos

The files in `logos/` are example logos used only to recognise and style cards in this personal, non-commercial hobby app. All logos and brand names are trademarks of their respective owners. No rights to them are claimed, and the project is not affiliated with or endorsed by any of these companies.

## Files

- `index.html`: app shell
- `styles.css`: design system (tokens at the top) and layout
- `app.js`: screens and flows
- `core.js`: storage, image tools (crop, background removal, colors) and barcodes
- `templates.js`: store list, easy to extend
- `sw.js`: offline support
- `worker/worker.js`: the signing relay (deploy on Cloudflare Workers, free plan)
- `logo.svg`, `mark.svg`: app icon and mark
- `brand.html`: brand guide
- `logos/`: example store logos (trademarks of their owners)
