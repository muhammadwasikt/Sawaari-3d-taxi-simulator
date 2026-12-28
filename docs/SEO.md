# Search se log kaise aayenge

**Koi bhi rank ka wada nahi kar sakta.** Site nayi hai aur "Sawari" naam abhi koi search nahi karta. Is note mein likha hai ke kya bana hai, kya dekhna hai, aur kab kya karna hai.

## Kaunsa safha kis search ke liye hai

| Search | Safha |
| --- | --- |
| taxi simulator online, free 3D taxi game, taxi game no download | Start page `/` |
| (game khud, title menu) | `/play` |
| tuk tuk driving game, rickshaw game online | `/tuk-tuk.html` |
| offline taxi game, driving game for slow phone | `/phones-and-offline.html` |
| driving game with steering wheel, tilt driving game | `/controls.html` |
| driving game real city map | `/cities.html` |
| New York / London / Tokyo / Cairo taxi game | `/city-new-york.html`, `/city-london.html`, `/city-tokyo.html`, `/city-cairo.html` |
| driving game with traffic rules, police | `/traffic-rules.html` |
| taxi rules Tokyo, London taxi fare | `/taxi-rules.html` |
| taxi game cars, best car | `/vehicles.html` |
| how to play taxi simulator, earn money taxi game | `/how-to-play.html`, `/earn-more.html` |
| openstreetmap 3D city, three.js city | `/making-of.html` |

"Taxi simulator" jaise bare alfaz par CrazyGames jaisi bari sites hain. Pehle chhoti searches se log aayenge, jaise "tokyo taxi game" ya "tuk tuk driving game online".

## Kya bana hua hai

- `/` ab ek halka parhne wala safha hai (`site/landing.ts`), game `/play` par hai. Purane links (`/?city=...`) aur installed app khud game par jate hain.
- Har guide shuru mein do teen jumlon mein seedha jawab deti hai. Google aur ChatGPT jaise tools aisa jawab aasani se utha lete hain.
- Jahan 3D nahi chalta (aksar Google ka robot bhi), wahan ab "Loading" ki jagah poora safha dikhta hai.
- `sitemap.xml` mein tasveerein aur video bhi hain.
- `llms.txt` aur `llms-full.txt` AI tools ke liye hain. Yeh pakki baat nahi ke har AI tool inhein parhta hai.
- Har safhe ki apni tasveer hai jo WhatsApp ya X par link bhejne se dikhti hai.
- FAQ ka data safhon mein hai. Hamari maloomat mein Google ab yeh box zyada tar sirf sarkari aur sehat ki sites ko dikhata hai, is liye us ki umeed na rakhein.

## Live hone ke din

1. **Search Console** (`search.google.com/search-console`) mein site jorein. Sitemaps mein `sitemap.xml` likhein.
2. "URL inspection" mein start page, `/tuk-tuk.html` aur `/city-tokyo.html` dalein aur "Request indexing" dabayein.
3. **Bing Webmaster Tools** mein site jorein. Search Console se import ho jati hai.
4. IndexNow (Bing waghera ko khabar): computer par project ke folder mein
   `node scripts/indexnow.mjs https://www.playsawari.online` chalayein. Pehle sirf list dikhegi. `--send` lagane se bhejta hai. Sirf tab chalayein jab safhe badlein. Google IndexNow istemal nahi karta.

## Search Console kaise parhein

- **Pages:** kitne safhe Google ne rakhe. "Discovered, not indexed" ka matlab: Google ko pata hai, abhi rakha nahi.
- **Performance:** *Impressions* = kitni dafa dikhe. *Clicks* = kitne aaye. *Position* = ausat number.
- **Queries:** log asal mein kya likhte hain. Yeh sab se qeemti list hai.

## 2, 4 aur 8 hafte baad

**2 hafte:** dekhein ke start page aur kuch guides index hui hain ya nahi. Clicks ki fikar na karein. Agar kuch bhi index nahi hua to URL inspection ka screenshot bhejein.

**4 hafte:** Queries dekhein. Jis safhe ki impressions hain magar clicks nahi, us ka title behtar karna hai. Jo safha index nahi hua, us ko doosre safhon se link chahiye, ya us mein nayi baat nahi.

**8 hafte:** jo searches 8 se 20 number par hain, un ke safhon mein behtar jawab likhein. Jin searches ka hamare paas safha nahi magar game jawab deti hai, wahan naya safha ban sakta hai. Jo safha kisi kaam ka nahi, usay doosre mein mila dein.

## Kya na karein

- Links na khareedein. Nakli reviews na likhein.
- Ek hi safha das shehron ke naam se na banayein.
- Tareekh sirf tab badlein jab matan badle (`site/pages.ts`, `updated`).

Sab se zyada farq doosri sites ke asli links se parta hai. Us ke liye [LAUNCH_KIT.md](LAUNCH_KIT.md) dekhein.
