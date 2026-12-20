# mini-akane-bot (VF)

Le bot seul, version française (sans le site de déploiement).

## Lancer
```
npm install
OWNER_NUMBER=33612345678 node index.js
```
`OWNER_NUMBER` = le numéro qui héberge le bot, format international, sans + ni espaces.
Le code de jumelage affiché dans la console est toujours `AKANEMD9` (`PAIR_CODE` en haut de `index.js`).
Entre-le dans WhatsApp, rubrique « Appareils connectés ». Pour un QR code à la place : `PAIR_METHOD=qr`.

## Images (thème Aqua oshino)
Dans `themes.json`, colle des liens https directs :
- `image` : menu et réponses aux commandes

Un lien direct ouvre l'image elle-même (il finit souvent par .jpg ou .png). Redémarre le bot après modification.
