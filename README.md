# أناقة المسلم — landing page

Single landing page for the **pack of 6 perfumes, 30 ml each, 2900 DA** sold by
أناقة المسلم (clothing store in Theniet El Had, Tissemsilt —
[facebook.com/muslim.anaka](https://www.facebook.com/muslim.anaka)).

Live: https://yousoft.site/anaket-el-muslim/pack-parfumes-6-1/

Plain HTML/CSS/JS in `pack-parfumes-6-1/index.html` (its photos in
`pack-parfumes-6-1/assets/`), no build step. The root `index.html` only sends
visitors on to that page; a next product page goes in its own folder. GitHub Pages serves the `main`
branch; yousoft.site is the custom domain of the `dzstoredzd.github.io` user site,
so this project site shows under `yousoft.site/anaket-el-muslim/` (the repo name
is part of the link: renaming the repo breaks every link).

## How orders work

The buyer picks a wilaya from ZR Express's own list, then **home** delivery (a
commune, ZR's home price for it) or a **ZR office** (stop desk: one of ZR's
pickup-point hubs in that wilaya, ZR's pickup-point price, usually lower), the
number of packs, name and phone. The total is 2900 x packs + delivery, cash on
delivery. The delivery price is ZR's rounded down to the hundred (580 -> 500;
`roundDown` in the function): the shop pays the difference. 52 of the 54 wilayas ZR serves have an office.

The form posts to the Supabase Edge Function `order`
(`supabase/functions/order/index.ts`, project `anaket-el-muslim`,
`ehwtoknthnbmvwkxojra`, account younestech38, Verify JWT off). For each order it:

1. saves it in `public.orders` (`supabase/orders.sql`; closed to the public);
2. creates a parcel in ZR Express (same ZR account as Doukkany): `deliveryType`
   `home`, or `pickup-point` with the office's `hubId` (columns `delivery_type`,
   `desk_id`, `desk` in `orders`),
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
- Photo: `pack-parfumes-6-1/assets/pack.jpg` (hero, all 6 bottles), taken from the
  shop's own clips in `videos/` (kept out of git, too big). No video on the page.
- The 6 scents are the `.scent` cards in `pack-parfumes-6-1/index.html`: Bleu de
  Chanel, Stronger With You, Invictus, Le Male Elixir, Dior Sauvage, Azzaro
  Wanted. The cards don't name bottle colours on purpose: the bottles may change.
- Logo: `pack-parfumes-6-1/assets/logo.png` (taken from the Facebook page).
