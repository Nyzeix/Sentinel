# Sentinel

Application locale pour Home Assistant OS. Sentinel mesure la disponibilité Internet depuis la machine qui héberge Home Assistant et conserve un bilan de la minute précédant chaque clic sur **Je viens de laguer**.

La vue présente les dernières 24 heures, la latence sur 5 min, 1 h ou 24 h, les sondes et le journal. Le thème suit le réglage clair ou sombre du système. Les captures utilisent des données fictives.

[Thème clair](docs/light.png) · [Mobile sombre](docs/mobile.png) · [Mobile clair](docs/mobile-light.png)

![Tableau de bord Sentinel avec données de démonstration](docs/sentinel.png)

## Installer depuis un Mac

Le dépôt est privé. Utilise le dossier des applications locales de HAOS pour que le Pi puisse construire Sentinel sans identifiants GitHub.

1. Si tu as déjà le projet sur le Mac, ouvre le sous-dossier [sentinel](sentinel). Sinon, connecte-toi à GitHub, [télécharge le projet](https://github.com/Nyzeix/Sentinel/archive/refs/heads/main.zip) et décompresse-le.
2. Dans Home Assistant, ouvre **Paramètres → Applications → Installer une application**. Si tu n’as pas encore accès aux fichiers des applications locales, installe **Samba share**. Définis ses identifiants, vérifie que le partage `local_apps` est activé et démarre Samba. Garde tes autres partages existants. Sur une ancienne version, le même partage s’appelle `addons`.
3. Sur le même réseau local, dans le Finder, appuie sur **⌘ K**. Saisis `smb://ADRESSE_DU_PI/local_apps` en remplaçant le nom d’hôte par celui que tu utilises pour Home Assistant, sans `http://` ni numéro de port. Connecte-toi avec les identifiants Samba.
4. Copie **le dossier `sentinel` complet** à la racine du partage. Vérifie que le chemin obtenu est `local_apps/sentinel/config.yaml`. Le `Dockerfile` et le dossier `web` doivent être à côté de ce fichier. Évite de copier tout le dépôt ou de créer un second niveau `sentinel/sentinel`.
5. Retourne dans **Installer une application → ⋮ → Rechercher des mises à jour**. Rafraîchis la page. Sous **Applications locales**, ouvre **Sentinel → Installer**. La première construction télécharge l’image Python et les utilitaires de ping. Elle nécessite Internet.
6. Dans **Configuration**, renseigne si possible l’IPv4 de ta box. Enregistre, puis active **Démarrer au lancement** et **Afficher dans la barre latérale**. Clique sur **Démarrer**, puis sur **Ouvrir l’interface web**.
7. Attends une minute. Vérifie que les deux sondes Internet et le DNS répondent et que la durée mesurée augmente. Clique sur **Je viens de laguer**, déplie le signalement, puis recharge la page. La ligne doit rester dans le journal.

Si tu utilises déjà Terminal & SSH ou Studio Code Server avec accès au dossier des applications locales, tu peux y déposer directement le même dossier. Le partage Samba reste facultatif. Aucun jeton GitHub n’est requis sur le Pi.

[Guide officiel des applications locales](https://contributors.home-assistant.io/apps/first-app/) · [Partage Samba officiel](https://github.com/home-assistant/apps/blob/master/samba/DOCS.md) · [Paramètres, indicateurs et dépannage](sentinel/DOCS.md)

## Vérifier le projet

Les tests de calcul fonctionnent avec Python 3.9 ou supérieur. L’image embarque Python 3.13 et cible ARM64 et x86-64.

```sh
python3 -B -m unittest discover -s tests -v
docker build -t sentinel-local:1.1.0 sentinel
docker run --rm -i --cap-add=NET_RAW sentinel-local:1.1.0 python - < tests/docker_smoke.py
```

Le test Docker utilise un répertoire de données vierge, contacte les cibles par défaut et vérifie le refus d’un accès hors Ingress. Il simule ensuite le proxy sur la boucle locale et relance le service pour vérifier le journal. Aucun port n’est publié.

Pour afficher une démonstration isolée, lance `python3 -B tests/preview.py` et ouvre l’adresse locale affichée. Les données sont fictives et disparaissent à l’arrêt. Pour les tests de l’interface, installe Playwright et Chromium pour Node.js, puis exécute `node tests/browser.cjs`. Un dossier de destination facultatif en argument permet d’enregistrer les captures.

## Mettre à jour

Sauvegarde Sentinel dans HAOS et vérifie que la sauvegarde est disponible. Garde une copie de l’ancienne version des sources sur le Mac. Remplace les sources du dossier local par la nouvelle version, vérifie le numéro dans `config.yaml`, recherche les mises à jour et lance celle de Sentinel. Pour revenir en arrière, rétablis les sources correspondantes et restaure la sauvegarde de l’application. Les mises à jour d’une installation locale demandent cette copie manuelle.

## Polices

L’application sert localement les versions latines variables de [Space Grotesk](https://fontsource.org/fonts/space-grotesk) et de [JetBrains Mono](https://fontsource.org/fonts/jetbrains-mono), issues des paquets Fontsource 6.0.2. Les licences SIL OFL 1.1 accompagnent les polices dans [web/fonts](sentinel/web/fonts).
