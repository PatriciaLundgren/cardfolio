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

## Starter layout

Add a card > Choose a store > **Starter layout** gives you a blank card in this layout: logo top left, a hairline, three titled items (name, member number and a third one), then one large and two small images at the bottom right and the barcode. Tap any part of the card to fill it in. Colors, logo and fields all work like any other card.

What carries over to Apple Wallet: colors, logo (or store name), the top right item, the three titled items, the barcode and the notes on the back. Wallet's store card layout is fixed (logo, header, one large item, a row of smaller ones, barcode), which is why the starter is built on it, so your pass looks like the preview.

What stays in Cardfolio: the three images at the bottom right. Wallet store cards have no slot for extra images, and the strip image they do have isn't shown on iOS 26 and later. The Create a Pass route on iOS 27 starts from a picture of the card, so it may be a way to get the images in there; that isn't tested yet.

To make your own starter, copy the `Starter layout` entry at the top of `templates.js` and change the colors and sample text. `layout: "starter"` is what turns on the divider and the image slots.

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
