# Sentinel

Application de surveillance réseau pour Home Assistant OS. Sentinel mesure la disponibilité Internet depuis la machine qui héberge Home Assistant et conserve un bilan de la minute précédant chaque clic sur **Je viens de laguer**.

[![Ajouter Sentinel à Home Assistant](https://my.home-assistant.io/badges/supervisor_add_addon_repository.svg)](https://my.home-assistant.io/redirect/supervisor_add_addon_repository/?repository_url=https%3A%2F%2Fgithub.com%2FNyzeix%2FSentinel)

La vue présente les dernières 24 heures, la latence sur 5 min, 1 h ou 24 h, les sondes et le journal. Le thème suit le réglage clair ou sombre du système. Les captures utilisent des données fictives.

[Thème clair](docs/light.png) · [Mobile sombre](docs/mobile.png) · [Mobile clair](docs/mobile-light.png)

![Tableau de bord Sentinel avec données de démonstration](docs/sentinel.png)

## Installer sur Home Assistant OS

1. Clique sur [Ajouter le dépôt Sentinel](https://my.home-assistant.io/redirect/supervisor_add_addon_repository/?repository_url=https%3A%2F%2Fgithub.com%2FNyzeix%2FSentinel) et confirme l’ajout. Pour le faire manuellement, ouvre **Paramètres → Applications → Installer une application → ⋮ → Dépôts**, ajoute `https://github.com/Nyzeix/Sentinel` et ferme la fenêtre.
2. Dans la boutique, cherche **Sentinel** sous le dépôt **Sentinel** puis sélectionne **Installer**. Si la liste est vide, utilise **⋮ → Rechercher des mises à jour** et actualise la page.
3. Dans **Configuration**, indique si possible l’adresse IPv4 de ta box. La valeur `off` désactive cette sonde. Les autres réglages fonctionnent indépendamment de la box.
4. Enregistre, active **Démarrer au lancement** et **Afficher dans la barre latérale**, puis clique sur **Démarrer → Ouvrir l’interface web**.
5. Vérifie que le temps de mesure augmente, que les deux cibles Internet et le DNS répondent. Après une minute, clique sur **Je viens de laguer**, puis recharge la page. Le signalement doit rester dans le journal.

Home Assistant télécharge l’image adaptée au processeur depuis [GitHub Container Registry](https://github.com/Nyzeix/Sentinel/pkgs/container/sentinel). Aucun identifiant GitHub ni partage Samba n’est nécessaire.

## Mettre à jour

Home Assistant signale les nouvelles versions du dépôt. Ouvre la fiche de Sentinel pour appliquer une mise à jour ou activer les mises à jour automatiques. Avant une opération importante, sauvegarde l’application et vérifie que la sauvegarde est disponible.

**Si tu as déjà installé Sentinel depuis le dossier local**, le dépôt crée une deuxième application avec son propre stockage. Sauvegarde l’ancienne, note ses options et arrête-la avant de démarrer la nouvelle. Ne désinstalle pas la version locale si tu souhaites conserver son historique. Les réglages et la base SQLite ne sont pas repris automatiquement. En cas de problème, arrête la nouvelle et redémarre la locale.

[Paramètres et dépannage](sentinel/DOCS.md) · [Guide des dépôts Home Assistant](https://contributors.home-assistant.io/apps/guides/repository/) · [Historique](sentinel/CHANGELOG.md)

## Vérifier le projet

Les tests de calcul fonctionnent avec Python 3.9 ou supérieur. L’image embarque Python 3.13 et cible ARM64 et x86-64.

```sh
python3 -B -m unittest discover -s tests -v
docker build -t sentinel-local:test sentinel
docker run --rm -i --cap-add=NET_RAW sentinel-local:test python - < tests/docker_smoke.py
```

Le test Docker utilise un répertoire de données vierge, contacte les cibles par défaut et vérifie le refus d’un accès hors Ingress. Il simule ensuite le proxy sur la boucle locale et relance le service pour vérifier le journal. Aucun port n’est publié.

Pour afficher une démonstration isolée, lance `python3 -B tests/preview.py` et ouvre l’adresse locale affichée. Les données sont fictives et disparaissent à l’arrêt. Pour les tests de l’interface, installe Playwright et Chromium pour Node.js, puis exécute `node tests/browser.cjs`. Un dossier de destination facultatif en argument permet d’enregistrer les captures.

## Publier une version

Pour publier, incrémente [VERSION](VERSION) au format `majeure.mineure.correctif`, décris les changements dans [CHANGELOG.md](sentinel/CHANGELOG.md) et pousse sur `main`. Laisse les champs `version` et `image` de `sentinel/config.yaml` au workflow.

[GitHub Actions](https://github.com/Nyzeix/Sentinel/actions/workflows/publish.yml) exécute les tests et démarre les deux images sur des machines natives avec des sondes de boucle locale. Une pull request ou une version inchangée ne publie rien. Pour une nouvelle version sur `main`, la tâche de publication regroupe les images testées dans `ghcr.io/nyzeix/sentinel`. Une dernière tâche télécharge anonymement les deux architectures et vérifie leurs métadonnées avant de mettre à jour le manifeste Home Assistant. Si cette vérification échoue, corrige l’accès au paquet et relance les tâches en échec.

## Polices

L’application sert localement les versions latines variables de [Space Grotesk](https://fontsource.org/fonts/space-grotesk) et de [JetBrains Mono](https://fontsource.org/fonts/jetbrains-mono), issues des paquets Fontsource 6.0.2. Les licences SIL OFL 1.1 accompagnent les polices dans [web/fonts](sentinel/web/fonts).
