# أناقة المسلم — landing page

Single landing page for the **pack of 6 perfumes, 30 ml each, 2900 DA** sold by
أناقة المسلم (clothing store in Theniet El Had, Tissemsilt —
[facebook.com/muslim.anaka](https://www.facebook.com/muslim.anaka)).

Live: https://yousoft.site/pack-parfumes-6-1/ (repo `dzstoredzd/pack-parfumes-6-1`)

Plain HTML/CSS/JS in `index.html`, no build step. GitHub Pages serves the `main`
branch; yousoft.site is the custom domain of the `dzstoredzd.github.io` user site,
so this project site shows under `yousoft.site/pack-parfumes-6-1/` (the repo name
is the link: renaming the repo changes the link, and the old one stops working).

## How orders work

The buyer picks wilaya and commune from ZR Express's own list (with ZR's home
delivery price for that commune), the number of packs, name and phone. The
total is 2900 x packs + delivery, cash on delivery.

The form posts to the Supabase Edge Function `order`
(`supabase/functions/order/index.ts`, project `anaket-el-muslim`,
`ehwtoknthnbmvwkxojra`, account younestech38, Verify JWT off). For each order it:

1. saves it in `public.orders` (`supabase/orders.sql`; closed to the public);
2. creates a home-delivery parcel in ZR Express (same ZR account as Doukkany),
   state "Commande reçue": confirm with the buyer by phone, then move it to
   "prêt à expédier" in ZR;
3. sends a Telegram message to the owner through @anaket_el_muslim_bot.

The same phone again within 30 minutes makes no second parcel (one short
Telegram note). Communes without ZR home delivery still reach Telegram, with a
note to add the parcel by hand. Open the page with `?test=1` for a test order:
saved and sent to Telegram marked TEST, never sent to ZR.

Secrets (Supabase > Edge Functions > Secrets, copy in the local `.env`, which
git ignores): `ZR_API_KEY`, `ZR_TENANT_ID`, `TELEGRAM_BOT_TOKEN`,
`TELEGRAM_CHAT_ID`. **The ZR key expires on 4 December 2027** (shared with
Doukkany): make a new one in ZR (API Rest > Token API) and update both projects.

Deploy a change to the function: Supabase dashboard > Edge Functions > order >
Code (the Supabase CLI on this PC is signed in to another account).

## Editing

- Price: `PRICE` in the page script and in the function, plus the texts that say 2900 (title, price box,
  bottom bar, `<title>`).
- Photos and video come from the shop's own clips in `videos/` (kept out of git,
  too big): `assets/pack.jpg` (hero, all 6 bottles), `assets/p1.jpg`…`p6.jpg`
  (one bottle each, same order as the cards), `assets/ad.mp4` (the 9:16 ad from
  `videos/output/`, made smaller for phones: 540x960, ~2 MB) and its poster
  `assets/ad.jpg`.
- The 6 scents, left to right in the video: blue Bleu de Chanel, orange
  Stronger With You, yellow Invictus, red Le Male Elixir, black Dior Sauvage,
  brown Azzaro Wanted. Their texts are the `.scent` cards in `index.html`.
- Logo: `assets/logo.png` (taken from the Facebook page).
