# Appliquer la maquette validée — Homepage MobileUnlockStore

> Instructions pour Claude Code. Dépôt : `MAMADICAMARA/MobileUnlockStore` (frontend).
> Maquette de référence (validée par le client) : https://claude.ai/artifact/CJCQCLRgZyTzYHGZvQTWFr
>
> Adapte chaque point aux composants, au framework et au système de style **existants** du projet (ne colle pas le HTML brut de la maquette). Ne change pas les textes, les prix ou les données réelles : la maquette ne donne que le **design** et le **comportement**. Travaille sur une nouvelle branche et ouvre une pull request à la fin.

---

## 1. Section « Couverture mondiale » (dans le hero, sous les boutons)

Elle **remplace la rangée de drapeaux africains** du hero.

- Un bloc arrondi (radius 16px, fond `rgba(6,214,245,0.04)`, bordure `1px rgba(6,214,245,0.12)`, padding 16px).
- En-tête du bloc : à gauche, un petit libellé « COUVERTURE MONDIALE » (11px, 600, majuscules, cyan `#06d6f5`, avec une icône globe). À droite, deux stats : **50+** pays · **12k+** clients (chiffre en 15px bold blanc, libellé en 11px gris `#64748b`).
- Visuel : l'image `couverture_mondiale` déjà présente dans le dossier `image/` à la racine du projet. Elle s'affiche en pleine largeur, ratio 540×268, `object-fit: cover` (centrée), coins arrondis 10px, opacité 1.
- **Aucun autre élément dessiné** (pas de continents, villes, satellite PCB SVG : ils ont été retirés).
- **Liaisons animées par-dessus l'image** : un SVG en surimpression (`viewBox="0 0 540 268"`, même cadre que l'image) avec 11 trajets qui partent de la puce (en haut, centre) vers les points lumineux du globe :
  - chaque trajet : fine ligne cyan `#22d3ee`, opacité 0.35, pointillés `4 6`, qui défile (animation `stroke-dashoffset` 20 → 0 en 1 s, en boucle) ;
  - un point lumineux (r 2.2, cyan clair `#a5f3fc`, 1 sur 4 en doré `#f59e0b`, avec halo) qui parcourt le trajet en 2,2 à 3,7 s, en apparaissant/disparaissant aux extrémités, décalages de départ variés ;
  - à chaque arrivée : un point fixe + un anneau qui s'agrandit (r 3 → 10) et s'efface ;
  - un halo qui pulse doucement autour de la puce (cx 270, cy 62).
  - Trajets (coordonnées du viewBox, courbes de Bézier cubiques) :
    ```
    M 227.2,74 C 227.2,120 98.9,123.8 98.9,193.8
    M 241.8,74 C 241.8,120 157.2,138.4 157.2,208.4
    M 253.5,74 C 253.5,120 204.0,118.1 204.0,188.1
    M 258.1,74 C 258.1,120 222.4,90.1 222.4,160.1
    M 263.9,74 C 263.9,120 245.4,181.4 245.4,251.4
    M 276.3,74 C 276.3,120 295.3,113.1 295.3,183.1
    M 280.5,74 C 280.5,120 311.8,172.9 311.8,242.9
    M 289.3,74 C 289.3,120 347.1,81.6 347.1,151.6
    M 299.8,74 C 299.8,120 389.2,136.5 389.2,206.5
    M 296.9,74 C 296.9,120 377.7,181.4 377.7,251.4
    M 317.6,74 C 317.6,120 460.2,143.0 460.2,213.0
    ```
  - Respecter `prefers-reduced-motion` : désactiver les animations dans ce cas.

## 2. Header sur mobile (≤ 900px)

- Bouton hamburger ☰ **à droite** de l'en-tête (logo à gauche, hamburger tout à droite).
- Les boutons **Connexion** et **Inscription** sont **masqués dans l'en-tête** sur mobile (ils sont déjà dans le menu). Rien ne change sur ordinateur.

## 3. Menu mobile (tiroir du hamburger)

- Le tiroir s'ouvre **depuis la droite vers la gauche** (ancré à droite, `translateX(100%)` → `0`, transition 0,28 s `cubic-bezier(0.4,0,0.2,1)`, bordure à gauche). Il se ferme en repartant vers la droite.
- Fond assombri flouté derrière ; clic sur le fond = fermeture.
- **Scroll de la page bloqué** tant que le menu est ouvert (iOS compris : fixer le body avec `position: fixed; top: -scrollY`, puis restaurer la position à la fermeture). Le menu lui-même reste scrollable (`overscroll-behavior: contain`).
- Contenu pour un visiteur **non connecté** : section « Services » (IMEI, Serveur, Location & Remote, Crédits), puis langue / thème / devise, puis Connexion et Inscription. La section **« Navigation » (Accueil, FAQ, Contact) ne s'affiche que si l'utilisateur est connecté.**

## 4. Hero sur mobile (≤ 768px) — design uniquement, contenu inchangé

- Hero dans un bloc arrondi (radius 20px, padding 24px 16px 28px) : fond `radial-gradient(ellipse 90% 55% at 50% 0%, rgba(59,130,246,0.28), transparent 70%)` sur `linear-gradient(180deg, #0b1a3a, #071126 60%, #060b18)`, bordure `1px rgba(96,165,250,0.15)`.
- **Cartes de services en éventail en haut** (hauteur ~210px) :
  - carte centrale au premier plan, **fond clair** `#f8fafc`, largeur ~140px, titre en `#0f172a`, vitesse en vert `#16a34a`, prix dans une pastille verte (`rgba(22,163,74,0.12)` / `#15803d`). Elle continue de tourner automatiquement entre les outils ;
  - deux cartes sombres plus petites (~128px) derrière, inclinées : gauche `rotate(-8deg)`, droite `rotate(8deg)`, décalées de ~26px vers le bas, prix dans une pastille bleue.
- Titre aligné à gauche, 30px, fin du titre en doré (inchangé). Sous-titre 14px.
- Bouton principal **pleine largeur**, dégradé doré `linear-gradient(90deg, #f59e0b, #fcd34d)`, radius 14px, padding 16px.
- Bouton secondaire (« Voir les services ») transformé en **simple lien bleu `#60a5fa` souligné, centré** sous le bouton principal.

## 5. Section « Services les plus commandés »

- Le slider **défile automatiquement** : une carte toutes les 3 s (pas = largeur d'une carte + gap), retour au début une fois arrivé au bout.
- **Pause** au survol souris et au toucher (reprise 4 s après le toucher), pause quand on clique une flèche (reprise après 5 s), pas de défilement quand l'onglet est masqué.

## 6. Nouvelle section « Services nouvellement ajoutés » (juste sous la précédente)

- Même design de cartes et même slider (flèches + défilement automatique, toutes les 3,5 s pour ne pas être synchronisé avec le premier).
- Titre « Services nouvellement ajoutés », sous-titre « Les derniers services disponibles sur la plateforme ».
- Chaque carte : badge vert **« Nouveau »** en haut à droite (`rgba(34,197,94,0.95)`, 9px, majuscules) ; dans le pied de carte, à la place du nombre de commandes, la date d'ajout en vert `#4ade80` (« Ajouté il y a 2 j », « il y a 1 sem »…), prix à droite.
- **Données réelles** : les services les plus récemment ajoutés, triés par date de création décroissante (les exemples de la maquette sont fictifs).

---

## À ne pas reprendre de la maquette
- La bannière jaune « MOCKUP DE VALIDATION » en haut et la ligne « MOCKUP · … » en bas.
- Les noms, prix et compteurs d'exemple.

## Vérifications avant la PR
- Tester en 375px, 768px et desktop : header, tiroir (ouverture à droite, scroll bloqué), hero mobile, sliders automatiques.
- Vérifier que l'image `couverture_mondiale` se charge et que les points d'arrivée animés tombent sur les points lumineux du globe.
- Build et lint du projet sans erreur.
