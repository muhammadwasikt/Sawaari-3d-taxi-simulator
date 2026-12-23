# AdSense: dobara "Resubmit" karne se pehle

Yeh note owner ke liye hai. Yahan se kisi AdSense account mein kuch nahi kiya gaya. **Approval ki guarantee koi nahi de sakta**, kyunke Google apni wajah poori nahi batata.

## 1. Sab se pehle: sirf ek account

Google ka qaida hai ke **ek publisher ka sirf ek AdSense account** ho. Aap ka doosre e-mail par bhi account hai. Yeh inkaar ki apni wajah ho sakti hai.

1. Faisla karein ke kaunsa account rakhna hai.
2. Doosra account band karein.
3. Phir rakhe hue account mein sign in kar ke dekhein ke duplicate ka masla khatam hua.

Agar aap **doosra** account rakhte hain to publisher ID badlega. Tab:

- Vercel mein `VITE_ADSENSE_CLIENT` badlein (`ca-pub-...`) aur dobara deploy karein. Har safhe ka meta tag aur `ads.txt` khud badal jate hain.
- `public/ads.txt` mein bhi wahi number likhein. Yeh sirf tab kaam aati hai jab setting khali ho.

Aur kahin yeh number nahi likha.

## 2. Kya badla hai

| Pehle (live site) | Ab (is branch par) |
| --- | --- |
| Taqreeban 2,600 alfaz, kai safhe bohat chhote | Taqreeban 12,000 alfaz, 20 safhe, har ek alag |
| Contact page nahi | Contact page hai |
| Ghalat address par bhi 200 | Asli 404 |
| Meta tag sirf JavaScript se | Meta tag har safhe ke pehle HTML mein |
| Game ke andar ad ki jagah | Game mein koi ad nahi |

Safhon ke tables game ke asal data se bante hain. `features.html` aur `promo.html` doosre safhon mein mil gaye hain, purane address khud agay bhej dete hain.

## 3. Resubmit se pehle yeh karein

1. **Yeh branch live karein.** Google live site dekhta hai. Abhi wahan purana version hai.
2. Vercel mein yeh settings dekhein:
   - `VITE_SITE_URL` = `https://www.playsawari.online`
   - `VITE_ADSENSE_CLIENT` = aap ka `ca-pub-...`
   - `VITE_SUPPORT_EMAIL` = woh e-mail jo aap waqai parhte hain
   - `VITE_ADSENSE_MENU_SLOT` aur `VITE_ADSENSE_SUMMARY_SLOT` ab kaam nahi aate. Hata dein.
3. Browser mein kholein: `/ads.txt`, `/guide.html`, `/contact.html`, `/privacy.html`, `/sitemap.xml`.
4. **Safhe khud parhein.** Yeh aap ke naam se shaya honge. Jo baat ghalat lage, badlein.
5. Google Search Console mein `sitemap.xml` bhejein aur kuch din dein, taake Google naye safhe dekh le.
6. AdSense mein "Auto ads" **band** rakhein. Warna Google khud kahin bhi ad laga sakta hai.
7. Ab Resubmit karein. Review ke dauran site ko band na karein.

## 4. Jo sirf aap bata ya bhar sakte hain

- Kya e-mail address sahi hai aur aap jawab dete hain?
- Google Tag Manager mein kaunse tags chal rahe hain? Privacy page Google Analytics ka zikr "misal" ke taur par karta hai. Agar aur tags hain to likhna zaroori hai.
- Feedback kitni der rakhte hain? Privacy page abhi koi muddat nahi batata.
- Apna sheher, mulk ya company likhna chahte hain? Kuch mulkon mein qanoon maangta hai. Hum ne kuch nahi ghara.
- Terms aur Privacy ko kisi qanoon jaan ne wale ne nahi dekha.

## 5. Approval ke baad

1. AdSense mein **Privacy & messaging** kholein aur European regulations message banayein. EEA, UK aur Switzerland ke liye Google ki manzoor-shuda consent tool zaroori hai. Hum ne koi apna nakli consent box nahi banaya.
2. Google ki settings mein Consent Mode bhi on karein. Site par Europe ke liye tracking pehle se band hai, jab tak koi haan na kahe.
3. Ek display ad unit banayein aur uska number Vercel mein `VITE_ADSENSE_ARTICLE_SLOT` mein dalein.
4. Bas itna hota hai: lambe articles ke neeche **ek** ad, "Advertisement" likha hua. Contact, Privacy, FAQ aur game mein koi ad nahi.

Game ke andar ad na lagayein. Google ka mashwara hai ke ad game se kam az kam 150 pixel door ho, aur ghalti se click par account band ho sakta hai.

## 6. vercel.app wala address

Wahi safhe vercel.app par bhi khulte hain. Har safha batata hai ke asal address `www.playsawari.online` hai, is liye yeh bara masla nahi. Behtar yeh hai ke Vercel mein Settings, Domains par production wale vercel.app address ko `www.playsawari.online` par redirect kar dein. Hamein us address ka naam project mein nahi mila, is liye code mein nahi kiya.

## Yeh baatein kahan se hain

Google ke safhe is kaam ke mahaul se khul nahi sake. Yeh baatein search ke nateejon mein un safhon ke khulase se hain. Resubmit se pehle khud dekh lein:

- [Ek se zyada account](https://support.google.com/adsense/answer/9729)
- [Account approve nahi hua](https://support.google.com/adsense/answer/81904)
- [Site ko AdSense se jorna](https://support.google.com/adsense/answer/7584263)
- [Privacy page mein kya ho](https://support.google.com/adsense/answer/1348695)
- [Ad kahan lagayein](https://support.google.com/adsense/answer/1346295) aur [game wale safhe](https://support.google.com/adsense/answer/2768340)
- [Europe mein consent](https://support.google.com/adsense/answer/13554116)
