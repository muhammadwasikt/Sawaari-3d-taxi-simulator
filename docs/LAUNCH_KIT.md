# Pehle players kaise layein

Yeh kaam aap khud apne naam se karein. Maine kahin kuch post ya register nahi kiya. Nayi site par pehle log aksar search se nahi, aisi jagahon se aate hain.

**Teen usool:** har jagah alag post likhein. Sach batayein ke game aap ki hai. Doston se vote, nakli account aur khareede hue links bilkul nahi: is se account aur site dono band ho sakte hain.

> **Tasdeeq:** yeh websites yahan se khul nahi saki. Neeche ke qawaid 23 December 2026 ko search ke khulase se liye gaye hain. **(?)** ka matlab hai: maloom nahi ya pakka nahi. Post se pehle us jagah ke rules khud parhein.

## Sab ke liye tayyar matan

**Name:** Sawari

**Short (one line):** Free 3D taxi simulator in the browser, on the real streets of New York, London, Tokyo and Cairo.

**Long:**

> Drive a taxi through four city districts built on real street maps. Take an offer, follow the arrows, stop at the kerb, and watch your passenger walk to the car and get in. Red lights, speed limits and one-way streets count, and three fines in one ride bring the police.
>
> - Four cities: Midtown Manhattan, Trafalgar Square, Shibuya, Tahrir Square
> - Nine vehicles, from a hatchback to a tuk-tuk
> - A driver's seat with working dials, mirrors and fare meter
> - Keyboard on a computer; arrows, touch wheel or tilt on a phone
> - Free, no account, works offline after the first visit
>
> The streets and building outlines are real. Shop fronts and many building heights are invented, and the ground is flat.
>
> Map data © OpenStreetMap contributors, Overture Maps Foundation.

**Tags:** `driving`, `taxi`, `simulator`, `3d`, `browser`, `singleplayer`, `city`, `tokyo`, `three-js`

**Tasveerein:** `docs/launch/`: cover 630×500 aur paanch screenshots 1280×720. **Video:** `public/promo/sawari-promo.mp4`.

## Game portals

Portals ZIP maangte hain. Us ke liye alag build tayyar hai:

```
npm install
npm run build:portal
```

Is se `sawari-portal.zip` banti hai: **9.5 MB, 93 files**, `index.html` sab se upar. Is mein service worker, AdSense aur install button nahi. Google Tag Manager is mein hai, wohi container jo site par hai (`site/tagManager.ts`), is liye itch.io par khelne wale bhi aap ke Google Analytics mein gine jate hain. Guide ke links aap ki site naye tab mein kholte hain. Map credits aur licence andar hain. Yeh ek doosri site ke frame mein, subfolder mein, aur storage band kar ke test hui hai (`node scripts/check-portal.mjs`). Kisi asli portal par nahi.

### itch.io, qadam ba qadam

Buttons ke naam yahan se dekhe nahi ja sake, thore mukhtalif ho sakte hain **(?)**.

1. itch.io par account banayein, phir **Upload new project**.
2. **Title:** `Sawari - 3D Taxi Simulator`. **Short description:** upar wali ek line.
3. **Kind of project:** HTML. **Pricing:** No payments.
4. `sawari-portal.zip` upload karein aur "This file will be played in the browser" chunein.
5. **Embed:** 1280 x 720. "Fullscreen button" aur "Mobile friendly" on karein. Mobile ke liye **Landscape**.
6. **Description:** upar wala lamba matan, aakhir mein `https://www.playsawari.online`.
7. **Genre:** Simulation. **Tags:** upar wale. Sirf woh jo waqai theek hon.
8. **Cover image:** `docs/launch/cover-630x500.png`. **Screenshots:** usi folder ki paanch tasveerein.
9. Pehle **Draft** mein apne phone aur computer par khelein. Phir **Public** karein.

### itch.io ke log Analytics mein kahan dikhte hain

- **Page title:** `Sawari 3D Taxi Simulator (itch.io)`. Analytics mein Reports, Engagement, Pages and screens **(?)**.
- **Hostname:** site ke log `www.playsawari.online` par, itch.io ke log `html-classic.itch.zone` par, agar game ka frame wahi pata istemal kare **(?)**.
- **itch.io se site par aane wale:** Source `itch.io`, campaign `game_page`.
- Tag Manager mein `platform` naam ka data layer variable bhi milta hai, us ki value `itch.io` hai. Chahein to us se alag dimension bana sakte hain.
- Ginti sirf tab hoti hai jab container mein Google Analytics ka tag chalu ho. Europe, UK aur Switzerland mein storage shuru se band hai, is liye wahan ke number kam honge. Ad blocker wale log nahi gine jate.

Doosre portal ke liye: `PORTAL_NAME=newgrounds.com npm run build:portal`. Naam title, `platform` aur links mein khud lag jata hai.

Naya version aaye to dobara `npm run build:portal` chala kar purani ZIP badal dein. Portal par progress site wale progress se alag rehta hai.

| Portal | Kya maangta hai | Mera mashwara |
| --- | --- | --- |
| [itch.io](https://itch.io/docs/creators/html5) | ZIP, andar `index.html`. Zyada se zyada 1,000 files, 500 MB, ek file 200 MB. Cover image ke baghair search mein nahi aata. Ghalat tags mana hain | **Pehle yahan.** Sirf bahar ka link wala page [shayad list na ho](https://itch.io/t/708156/on-itchio-is-it-okay-to-post-a-game-that-is-primarily-a-link-to-an-external-site), is liye ZIP ke sath jayein |
| [CrazyGames](https://docs.crazygames.com/requirements/technical/) | Pehla download 50 MB tak, mobile home page ke liye 20 MB tak; 1,500 files; relative raaste; 4 GB RAM wale Chromebook par theek chale; SDK | ZIP 11.4 MB, kholne par 19.2 MB: size theek. Portal ZIP nahi leta: ZIP khol kar andar ki files upload karein. SDK laga hua hai. Form mein "Progress save" par "Yes, using the Data Module from the CrazyGames SDK" chunein, LocalStorage nahi. Portal ke QA tool se aazmana baqi hai |
| [Newgrounds](https://www.newgrounds.com/wiki/help-information/content-submission/games-and-movies) | ZIP, `index.html` sab se upar. Size ki hadd (?) | itch.io ke baad aasan |
| Game Jolt | ZIP, `index.html` sab se upar. Baqi (?) | itch.io ke baad aasan |
| [Playgama](https://playgama.com/blog/business-faqs/how-do-i-publish-a-game-on/) | Apna SDK "Playgama Bridge", phir developer console | Baad mein. Kai portals par bhejta hai; contract parhein |
| [Poki](https://developers.poki.com/guide/what-we-look-for) | Khud chunta hai; phone aur computer dono. Doosri sites ke mutabiq web par **exclusive** maangta hai (?) | Exclusive ho to apni site band karni par sakti hai. **Abhi nahi** |

Portal par ads portal ke hote hain. Koi bhi exclusive contract sign karne se pehle parhein.

## Reddit

Pehle kuch din aam user ki tarah hissa lein. Naye account ki post aksar hat jati hai. Ek waqt mein ek jagah post karein aur har comment ka jawab dein.

**r/WebGames**: qaida (?): seedha game ka link, title game ke naam se shuru, na download na signup. Yahi hamari game hai.

> Sawari - drive a taxi on the real street plans of New York, London, Tokyo and Cairo

Pehla comment:

> I made this. It's a taxi game where the one-way streets are the real ones, so getting lost in Cairo is part of it. Runs on phones too, but I'd like to know on which ones it stutters. No account, no ads in the game.

**r/playmygame**: qaida (?): muft aur khelne ke qabil, seedha link, mahine mein ek post.

> **Sawari, a browser taxi game on real city maps. Is the first ride clear enough?**
>
> You pick people up and drop them off in four cities. I would like feedback on three things: did you understand what to do in the first two minutes, does the steering feel right on your device, and did anything look broken? Device and browser would help me a lot.

**r/IndieGaming**: qawaid par do sources alag baat kehte hain (?). Post se pehle sidebar dekhein. Link ke bajaye chhoti video dalein.

> **My passengers walk to the car, open the door and sit down. It took far longer than the driving.**

**r/threejs, r/webdev, r/openstreetmap**: qawaid nahi mil sake (?). Moderator se pehle poochhein. r/gamedev par apni game ki promotion mana hai.

## Three.js forum

[Showcase](https://discourse.threejs.org/t/about-the-showcase-category/25) khaas is ke liye hai. Moderator pehle manzoori deta hai.

> **Sawari: four city districts built in the browser from a 400 KB street plan**
>
> A taxi game with Three.js and Rapier. Each city is a square of about 1.1 km from Overture Maps and OpenStreetMap data. The browser gets only streets and outlines and builds houses, lanes and signals from them. Grouping the street furniture brought Tokyo from about 1,800 draw calls down to 440. How it works: https://www.playsawari.online/making-of.html

## OpenStreetMap

Wiki par [Games](https://wiki.openstreetmap.org/wiki/Games) ka safha OSM par bani games ki list hai. Pehle us ke Talk page par poochhein. Wahan aisi games pasand ki jati hain jin ki dekh bhaal hoti rahe.

> Sawari is a free browser taxi game on street and building data from OpenStreetMap (via Overture Maps). Credit is on every page and in the game, and the city files are available under the ODbL. Would it fit the list of games?

## Hacker News: Show HN

[Rules](https://news.ycombinator.com/showhn.html): cheez aisi ho jo log foran aazma sakein, aur doston se vote maangna mana hai. [AI se likha ya sanwara hua matan bhi mana hai](https://news.ycombinator.com/newsguidelines.html). Is liye yahan **matan aap khud apne alfaz mein likhein**. Angrezi perfect hona zaroori nahi. Sirf title ka khayal:

`Show HN: Taxi game in the browser on real street maps`

Yeh baatein apne alfaz mein likh sakte hain: shuru kyun kiya, naqshe se shehar kaise banta hai, kya mushkil tha, kya abhi kharab hai. Agar koi poochhe ke AI tools istemal hue, to seedha sach batayein. Din mein kuch ghante jawab dene ke liye khali rakhein.

## YouTube Shorts aur TikTok: das khayal

Khari video (9:16), 10 se 25 second. Game mein H dabane se horn, C se view badalta hai.

1. Tokyo, raat, barish, driver ki seat se. Koi baat nahi, sirf awaaz.
2. "This street is one-way in real life too." Cairo, ghalat rukh, phir jurmana.
3. Passenger chal kar aata hai, darwaza kholta hai, baithta hai.
4. Tuk-tuk aur sports coupe ek hi signal se: pehle 20 meter kaun aage?
5. London: "Everyone who drives on the right makes this mistake."
6. Teen jurmane, phir police. Kitni der bach sakte hain?
7. Phone ko steering ki tarah ghumate hue aap ke haath aur screen.
8. Naqsha, phir wahi mor game mein (map credit likhein).
9. Ek hi trip: achhi driving aur buri driving, aakhir mein dono bill.
10. "What should I add next?" Do cheezein dikhayein, log comment mein chunein.

Har video ke neeche: `Free in the browser: playsawari.online`. Aisa music lein jis ki ijazat ho.

## Chaar hafte

| Hafta | Kaam |
| --- | --- |
| 1 | Apne aur doston ke 5 phones par test. Search Console aur Bing. 2 Shorts. Jo toota ho pehle woh theek |
| 2 | r/playmygame par feedback post. itch.io (ZIP ke sath). 3 Shorts |
| 3 | r/WebGames. Three.js forum. OSM Talk page par sawal. 3 Shorts |
| 4 | Show HN (mangal se jumerat). Analytics dekhein: kahan se log aaye aur ruke? Wahi jagah dobara |

Umeed asal rakhein: kai posts par kuch nahi hoga. Ek achhi post bhi pehle sau players la sakti hai, magar yeh bhi pakka nahi.
