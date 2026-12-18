# أناقة المسلم — landing page

Single landing page for the **pack of 6 perfumes, 30 ml each, 2900 DA** sold by
أناقة المسلم (clothing store in Theniet El Had, Ain Defla —
[facebook.com/muslim.anaka](https://www.facebook.com/muslim.anaka)).

Live: https://yousoft.site/anaket-el-muslim/

Plain HTML/CSS/JS in `index.html`, no build step. GitHub Pages serves the `main`
branch; yousoft.site is the custom domain of the `dzstoredzd.github.io` user site,
so this project site shows under `yousoft.site/anaket-el-muslim/`.

## How orders work

The buyer fills name, phone, wilaya, commune and the number of packs. The page
checks the phone (10 digits, 05/06/07), then opens WhatsApp with the order
already written, sent to the store number (`WA_NUMBER` in the script,
`213559942876`). Delivery price is not on the page: it is confirmed by phone.

## Editing

- Price: `PRICE` in the script, plus the texts that say 2900 (title, price box,
  bottom bar, `<title>`).
- Product photo: the hero is a drawn SVG of 6 bottles. Put a real photo in
  `assets/pack.jpg` and replace the `<svg>` inside `.visual` with
  `<img src="assets/pack.jpg" alt="باقة 6 عطور 30 مل">`.
- Logo: `assets/logo.png` (taken from the Facebook page).
