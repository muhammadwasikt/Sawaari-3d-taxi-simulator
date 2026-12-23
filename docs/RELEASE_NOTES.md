# Sawari ka naya version: owner ke liye notes

Branch: `claude/realistic-3d-upgrade`. Yeh abhi live nahi hai. `main` ko kisi ne nahi chheda.

## Kya badla

- **Shehr:** New York, London, Tokyo aur Cairo ab asli street maps par hain. Khirkiyan, balcony, dukanein aur seerhiyan 3D hain.
- **Gaariyan:** 9 gaariyan naye andaaz mein. Traffic mein bus, truck, motorcycle, cycle, ambulance aur Cairo mein rickshaw.
- **Andar ka view:** driver ki seat se chalayein. Meter, sheeshay, wiper aur horn kaam karte hain.
- **Steering:** arrows, wheel ya phone ghuma kar. Settings mein sensitivity bhi hai.
- **Sawaari:** gaari tak aati hai, darwaza kholti hai, baithti hai, utarti hai aur paise deti hai.
- **Accident:** ambulance aur police sarak se aati hain, khaali jagah par rukti hain, aur sab log nazar aate hain.
- **Tasveer:** ab har quality par saaf kinare aur asli saaye hain. Rang bhi zinda hain.
- **Traffic rules:** laal batti, speed limit aur sahi side. Pehle warning, phir chhota jurmana. Achhi driving par bonus. Settings mein "Warnings only" bhi hai.
- **Speed:** New York aur London mein mph, Tokyo aur Cairo mein km/h.
- **Petrol:** ab khatam hota hai. Pause menu mein "Fill up" se bharein. Paise na hon to thora muft milta hai.
- **Pause:** pause mein ride ka waqt aur offer ruk jate hain. Phone par doosri app kholein to game khud pause hota hai.
- **Menu aur garage:** sab screens naye. Chhote aur bare phone par ek jaisi tarteeb.
- **Sirf landscape:** phone khara ho to bhi tasveer lamba rukh dikhati hai. Phone ki screen khud nahi ghoomti.
- **VR:** nikal diya gaya hai.
- **Install:** Chrome ka apna install message aata hai. iPhone par Share, phir Add to Home Screen.
- **Slow phone:** game khud quality kam ya zyada karta hai.
- **Damage:** ab sirf asli takkar se hota hai. Sab gaariyan ek dafa muft theek.
- **Loading:** ab sirf ek loading screen hai, din ki roshan tasveer ke saath. Bar shuru se aakhir tak aage hi barhti hai, phir seedha menu.
- **Loading:** menu ab foran aata hai, shehar us ke peeche banta hai.
- **Search:** naye titles, seedhe jawab, tuk-tuk aur asli taxi qawaid ke safhe. Dekhein `docs/SEO.md` aur `docs/LAUNCH_KIT.md`.
- **Jahan 3D nahi chalta:** ab "Loading" par atakne ki jagah ek poora safha aata hai.
- **Website ke safhe:** 22 safhe: har shehar ki guide, sab gaariyan, kiraya, traffic rules, controls, contact waghera.
- **AdSense:** Resubmit se pehle `docs/ADSENSE.md` zaroor parhein. Sab se aham: ek shakhs ka sirf ek AdSense account ho.
- **Ads:** game ke andar koi ad nahi.

## Aap ke bataye hue masle

1. **"Drop-off par sawaari utarti nazar nahi aati."** Theek hai. Pehle screen par koi bhi touch scene kaat deta tha. Ab sirf Skip button se katega.
2. **"Poora shehar safed ho jata hai, baar baar."** Hum ne is ki kai mumkin wajahen theek ki hain. Raat ko lamp ki safed dhund bhi khatam hai. Lekin aap ka phone hamare paas nahi, is liye pakka nahi keh sakte. **Aap dekh kar batayein.**
3. **"Gaari ke aar paar sarak nazar aati hai."** Theek hai. Ab bonnet aur dashboard ke beech gaari band hai.
4. **"Do alag loading screens."** Theek hai. Ab ek hi hai, roshan aur saaf.
5. **"Screen baar baar ghoomti hai."** Wajah yeh thi ke game har tap par phone ko landscape par lock karta tha. Ab game screen ko kabhi nahi ghumata. Guide, Privacy aur Terms bhi game ke andar khulte hain. Back gesture pehle safha band karta hai, phir menu, phir game pause karta hai. Nikalne ke liye do dafa back karein.
6. **Sheeshay par safed ghere:** khatam. Ab sirf bari takkar ke baad baareek daraar aati hai.

### Agar shehar phir safed ho
Address ke aakhir mein `?debug=1` lagayein. Neeche chhoti si likhai aayegi. Jab safed ho, foran screenshot le kar bhejein.

## Asli phone par yeh zaroor try karein

1. Kya game smooth chalta hai? Nayi tasveer phone se **zyada kaam leti hai**, aur hum ne asli phone par speed naap nahi ki. Agar ruk ruk kar chale to Settings, Graphics mein "Lowest" chunein aur hamein batayein.
2. Tokyo mein andar ka view, din aur raat: shehar safed to nahi hota?
3. Tilt steering: phone dayein ghumayein to gaari dayein jaye.
4. Wheel steering, andar ke view mein bhi. Beech mein tap karein to horn baje.
5. Sab awaazein. **Abhi tak kisi ne nahi suni.**
6. Phone khara rakh kar Guide, Privacy aur Settings kholein, phir back karein. Tasveer hamesha landscape rahe aur screen na ghoome. Phone ulta pakrein to tasveer bhi ulat jaye. Doosri app khol kar wapas bhi aayein.
7. Install karein, internet band karein, phir kholein.
8. Drop-off par sawaari ka utarna, bahar aur andar dono view se.
9. iPhone par Safari mein bhi khol kar dekhein.

## Purane players

- Paise, level, gaariyan aur settings mehfooz rehti hain. Test kiya hai.
- Naya version tab aata hai jab player game ke sab tab band kar ke dobara kholay.

## Licences aur credits

| Cheez | Licence | Aap ko kya karna hai |
| --- | --- | --- |
| Shehron ke maps (OpenStreetMap, Overture) | ODbL 1.0 | Credit game mein likha hai. Isay **na hatayein**. Map files isi licence par khuli rehni chahiyen. |
| Log (MakeHuman) | CC0 | Kuch nahi |
| Sarak aur deewar ki photos (Poly Haven) | CC0 | Kuch nahi |
| Likhai ka font (Barlow Condensed) | SIL OFL 1.1 | Font alag se na bechein |
| Gaariyan, buildings, awaazein | Is game ke liye banayi gayin | Kuch nahi |

Poori list: `docs/ASSET_LICENSES.md`.

## Wapas jaana ho to

- **Abhi:** kuch nahi karna. Live game `main` se chalta hai aur `main` wahi purana hai (`2d9e02c`).
- **Merge ke baad:** Vercel mein purani deployment kholein aur "Instant Rollback" dabayein. Ya GitHub par merge ko "Revert" karein.
- Rollback ke baad bhi player ka purana save game mein rahega. Is ulte raaste ka alag test nahi hua.

## Jo abhi baqi hai

- Yeh game pehle se bohat behtar hai, lekin **bilkul asli photo jaisa nahi**.
- Parked gaariyan aur mashhoor imaratein nahi hain.
- Pahaar, dhalaan aur tunnel nahi hain.
- Poori imaandar list: `docs/AUDIT.md`.
